(() => {
  "use strict";

  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Aviation obstruction lights: all in sync, a flash about every 1.8 s, dark in between.
  const beacon = (now) => {
    if (still) return 1;
    const p = (now % 1800) / 1800;
    const on = p < 0.06 ? p / 0.06 : p < 0.38 ? 1 : p < 0.55 ? 1 - (p - 0.38) / 0.17 : 0;
    return on * on * (3 - 2 * on);
  };

  // ---- Night / sunrise switch: <html data-theme="light"> is the sunrise (set early in index.html) ----
  const root = document.documentElement;
  const isDay = () => root.dataset.theme === "light";
  // How far the sun is up, 0 (night) to 1 (sunrise). The button moves the target and the
  // pictures follow, so clicking halfway just turns the sun around.
  let daylight = isDay() ? 1 : 0;
  const followers = [];                  // called on every step of the change
  const DAWN_MS = 5200;
  let dawning = false;
  const dawn = () => {
    const goal = isDay() ? 1 : 0;
    if (still) { daylight = goal; for (const f of followers) f(); return; }
    if (dawning) return;
    dawning = true;
    let last = performance.now();
    const step = (now) => {
      const goal = isDay() ? 1 : 0, by = Math.min(50, Math.max(0, now - last)) / DAWN_MS;
      last = now;
      daylight = goal ? Math.min(1, daylight + by) : Math.max(0, daylight - by);
      for (const f of followers) f();
      if (daylight === goal) dawning = false; else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const themeButton = document.getElementById("theme");
  if (themeButton) {
    const label = () => {
      themeButton.textContent = isDay() ? "☾ night" : "☀ sunrise";
      themeButton.setAttribute("aria-label", isDay() ? "Switch to night" : "Switch to sunrise");
      document.querySelector('meta[name="theme-color"]').content = isDay() ? "#5a4a94" : "#09090b";
    };
    label();
    themeButton.addEventListener("click", () => {
      root.dataset.theme = isDay() ? "dark" : "light";
      try { localStorage.setItem("theme", root.dataset.theme); } catch { /* private mode: just not remembered */ }
      label();
      window.dispatchEvent(new Event("themechange"));
      dawn();
    });
  }

  // ---- The night sky: the ASCII tower on one seamless sky across the page ----
  // Everything is drawn on one canvas behind the page (greyscale anti-aliasing, so
  // tiny shade characters don't get ClearType's coloured fringes). The sky itself is
  // a single smooth field: the navy of the file's sky cells, a soft glow around the
  // tower, extra stars. On top of it go the art's non-sky characters (the tower,
  // its lights, the stars in the file), placed in #art-slot. Near the art's edges
  // and at the foot of the tower they dissolve into the sky, and the whole canvas
  // fades into the page going down. There is no edge anywhere to give the art away.
  const art = window.ART;
  let skyCode = "";                        // the aurora's own source, which the name is written in
  const sky = document.getElementById("sky");
  const slot = document.getElementById("art-slot");
  const hero = document.querySelector(".hero");
  if (art && sky && slot && hero) {
    const ctx = sky.getContext("2d");
    // The lights pulse on their own canvas above the sky, so the sky is drawn only once.
    const glow = document.createElement("canvas");
    glow.className = "sky";
    glow.setAttribute("aria-hidden", "true");
    sky.after(glow);
    const gctx = glow.getContext("2d");
    // Back to front: the plain sky, the sun, the aurora or the clouds, the stars, then the
    // hills and tower by night (#sky) with their sunrise version on top, then the lights.
    const layer = (place) => {
      const c = document.createElement("canvas");
      c.className = "sky";
      c.setAttribute("aria-hidden", "true");
      place(c);
      return c;
    };
    const [field, sun, aurora, stars] = [0, 1, 2, 3].map(() => layer((c) => sky.before(c)));
    const sunlit = layer((c) => sky.after(c));
    const fctx = field.getContext("2d"), actx = aurora.getContext("2d");
    let geo = null;                        // where everything landed, for paintLight
    let auroraAt = -Infinity, wasDay = false;
    let lit = [], halo = [], litFs = 0, litDpr = 1, litW = 0, litH = 0, litCw = 0, litLh = 0, litOx = 0, litOy = 0;
    const HALO_R = 18;                    // cells around a light whose red cast comes from it
    let meteors = [], nextMeteor = 0;
    const TRAIL = "█▓▓▓▒▒▒▒▒░░░░░░░░░";
    const rows = art.rows.length, cols = art.cols;
    const LINE = 1.2, ADV = 0.6;          // line height and glyph advance, in em
    const RED = "#ff4a3d";
    const FEATHER_X = 36;                 // columns over which the art dissolves
    const smooth = (v) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
    let colours = null;                   // one RGBA per character, from art-colors.png
    let skyTop, skyBottom, towerX, towerY; // sky colours and the tower's centre (in cells)
    let spans = [];                        // per row, the tower's left/right extent (in cells)

    const hash = (x, y) => {
      let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };
    const lumAt = (i) => 0.2126 * colours[i] + 0.7152 * colours[i + 1] + 0.0722 * colours[i + 2];
    // Sky cells: full blocks and the dark ▓ halo the converter left around the tower,
    // except inside the tower's outline, where dark cells are its steel and centre pole.
    const inTower = (x, y) => spans[y] && x >= spans[y][0] && x <= spans[y][1];
    // Inside the outline, plain bluish cells are still sky; dark steel is black or brown.
    const bluish = (i) => colours[i + 2] > colours[i] + 8 && lumAt(i) < 60;
    const isSky = (ch, i, x, y) =>
      (ch === "█" || (ch === "▓" && lumAt(i) < 70)) && (!inTower(x, y) || bluish(i));

    const analyse = () => {
      const median = (list) => [0, 1, 2].map((j) => list.map((c) => c[j]).sort((a, b) => a - b)[list.length >> 1]);
      const band = (y0, y1) => {
        const out = [];
        for (let y = y0; y < y1; y++) {
          for (let x = 0; x < cols; x++) {
            const i = (y * cols + x) * 4;
            if (art.rows[y][x] === "█") out.push([colours[i], colours[i + 1], colours[i + 2]]);
          }
        }
        return out.length ? median(out) : [10, 14, 28];
      };
      skyTop = band(0, Math.min(rows, 20));
      skyBottom = band(Math.max(0, rows - 20), rows);
      let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          if (lumAt((y * cols + x) * 4) > 110) { sx += x; sy += y; n++; }
        }
      }
      towerX = n ? sx / n : cols / 2;
      towerY = n ? sy / n : rows / 2;
      // The tower's outline per row: lit steel near the tower's centre line.
      spans = [];
      for (let y = 0; y < rows; y++) {
        let lo = Infinity, hi = -Infinity;
        for (let x = Math.max(0, Math.floor(towerX - 26)); x < Math.min(cols, towerX + 26); x++) {
          if (lumAt((y * cols + x) * 4) > 55) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
        }
        spans.push(hi >= lo ? [lo, hi] : null);
      }
      // Fill short gaps (dark platforms) from the rows just above and below.
      spans = spans.map((_, y) => {
        let lo = Infinity, hi = -Infinity;
        for (let k = -3; k <= 3; k++) {
          const s2 = spans[y + k];
          if (s2) { lo = Math.min(lo, s2[0]); hi = Math.max(hi, s2[1]); }
        }
        return hi >= lo ? [lo, hi] : null;
      });
    };

    // Which cells are the tower itself: non-sky cells in one big connected piece. Loose
    // specks beside it are stars, and dim purple is the lights' glow on the night sky.
    let solid = null;
    const isGlow = (i) => lumAt(i) < 95 && colours[i + 2] > colours[i + 1] + 8;
    const findSolid = () => {
      solid = new Uint8Array(rows * cols);
      const seen = new Uint8Array(rows * cols);
      const steel = (x, y) => inTower(x, y) && !isSky(art.rows[y][x], (y * cols + x) * 4, x, y) && !isGlow((y * cols + x) * 4);
      for (let start = 0; start < seen.length; start++) {
        if (seen[start] || !steel(start % cols, Math.floor(start / cols))) continue;
        const piece = [start];
        seen[start] = 1;
        for (let n = 0; n < piece.length; n++) {
          const x = piece[n] % cols, y = Math.floor(piece[n] / cols);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy, j = ny * cols + nx;
            if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || seen[j] || !steel(nx, ny)) continue;
            seen[j] = 1;
            piece.push(j);
          }
        }
        if (piece.length > 30) for (const j of piece) solid[j] = 1;
      }
    };
    const draw = () => {
      if (!colours) return;
      const mobile = window.innerWidth <= 820;
      const maxH = window.innerHeight * (mobile ? 0.55 : 0.94);
      const maxW = window.innerWidth * (mobile ? 0.96 : 0.6);
      const fs = Math.max(2, Math.min(maxH / (rows * LINE), maxW / (cols * ADV)));
      const cw = fs * ADV, lh = fs * LINE;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);

      // Reserve the art's space in the layout, then find where it landed.
      slot.style.width = `${cols * cw}px`;
      slot.style.height = `${rows * lh}px`;
      const sr = slot.getBoundingClientRect();
      const heroBottom = hero.getBoundingClientRect().bottom + window.scrollY;
      const W = document.documentElement.clientWidth;
      const artBottom = sr.bottom + window.scrollY;
      // The ground starts at the tower's feet and fades into the page going down. Phones:
      // the text sits under the art, so it is gone by then.
      const H = Math.ceil(mobile ? artBottom + 90 : heroBottom + window.innerHeight * 0.3);
      const ox = Math.round((sr.left + window.scrollX) / cw);
      const oy = Math.round((sr.top + window.scrollY) / lh);
      const GW = Math.ceil(W / cw), GH = Math.ceil(H / lh);

      sky.style.width = `${W}px`;
      sky.style.height = `${H}px`;
      sky.width = Math.round(W * dpr);
      sky.height = Math.round(H * dpr);
      const groundRow = oy + rows - (mobile ? 12 : 10);
      const fadeFrom = (groundRow + 5) * lh;
      const mask = `linear-gradient(to bottom, #000 ${fadeFrom}px, transparent ${H}px)`;
      sky.style.webkitMaskImage = mask;
      sky.style.maskImage = mask;
      sky.style.opacity = sky.style.visibility = "";           // by day it is hidden; the others must not copy that
      glow.style.cssText = sky.style.cssText;
      glow.width = sky.width;
      glow.height = sky.height;
      for (const c of [field, stars, sunlit]) {
        c.style.cssText = sky.style.cssText;
        c.width = sky.width;
        c.height = sky.height;
      }
      // the plain sky is all soft gradients: a small picture scaled up is enough
      // and it stops behind the near hill, or it would glow through the ground where that fades
      const skyEnd = `linear-gradient(to bottom, #000 ${(groundRow + 8) * lh}px, transparent ${(groundRow + 10) * lh}px)`;
      field.style.webkitMaskImage = skyEnd;
      field.style.maskImage = skyEnd;
      field.width = Math.ceil(W / 6);
      field.height = Math.ceil(H / 6);
      // One pixel per character cell, scaled up with hard edges.
      aurora.width = GW;
      aurora.height = Math.ceil(window.innerHeight * 0.6 / lh);
      aurora.style.cssText = `width:${W}px;height:${aurora.height * lh}px;image-rendering:pixelated`;
      auroraAt = -Infinity;

      const sunX = W * (mobile ? 0.24 : 0.56), sunR = Math.round((mobile ? 34 : 74) / cw);
      sun.width = sunR * 2;
      sun.height = sunR + 1;
      geo = {
        W, H, mobile, horizon: groundRow * lh, gx0: (ox + towerX) * cw, gy0: (oy + towerY) * lh,
        sunX, sunY: (groundRow - 25 - Math.round(sunR / 4)) * lh, sunR, cw, lh,
      };

      const scene = (canvas, day) => {
      const ctx = canvas.getContext("2d"), sctx = stars.getContext("2d");
      for (const c of day ? [ctx] : [ctx, sctx]) {
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.font = `${fs}px "JetBrains Mono", ui-monospace, monospace`;
        c.textBaseline = "middle";
      }

      // The hills: rolling ridges of cells, each with a lit top edge and some grain.
      const ridge = (lift, amp, seed, rgb, rim, bump, depth) => {
        const tops = [];
        for (let gx = 0; gx < GW; gx++) {
          const u = gx * cw / (mobile ? 90 : 210), near = (gx - ox - towerX) * cw / (mobile ? 70 : 170);
          const top = Math.round(groundRow - lift - bump * Math.exp(-near * near)
            + amp * (Math.sin(u * 1.1 + seed) + 0.5 * Math.sin(u * 2.7 + seed * 2)) + hash(gx, seed) * 0.9);
          tops.push(top);
          const end = Math.min(GH, top + depth);
          for (let gy = top; gy < end; gy++) {
            const c = gy === top ? rim : rgb, k = 0.9 + hash(gx, gy + seed) * 0.2;
            ctx.fillStyle = `rgb(${c[0] * k | 0},${c[1] * k | 0},${c[2] * k | 0})`;
            ctx.fillRect(gx * cw, gy * lh, cw + 0.5, lh + 0.5);
          }
        }
        if (seed > 1) plant(ctx, tops, seed, seed > 4 ? 2.8 : 1.5, cw, lh, day, (x) => Math.abs(x - ox - towerX) < 48);
      };

      // 2. Extra stars outside the art, mostly faint.
      for (let gy = 0; gy < (day ? 0 : GH); gy++) {
        const inRows = gy >= oy && gy < oy + rows;
        for (let gx = 0; gx < GW; gx++) {
          if (inRows && gx >= ox && gx < ox + cols) continue;
          if (hash(gx, gy) > 0.0032) continue;
          const tw = hash(gy, gx);
          const glyph = tw < 0.7 ? "░" : tw < 0.93 ? "▒" : "▓";
          const k = 0.5 + hash(gx + 7, gy) * 0.5;
          sctx.fillStyle = `rgb(${Math.round(150 * k)},${Math.round(185 * k)},${Math.round(235 * k)})`;
          sctx.fillText(glyph, gx * cw, gy * lh + lh / 2);
        }
      }

      // The far hills stand behind the tower, the near one covers its feet (see below).
      ridge(15, 7, 1, ...hill(0, day), 0, 70);
      ridge(6, 5.5, 4, ...hill(1, day), 0, 70);

      // 3. The art's own characters (not its sky), dissolving into the sky near its edges.
      const lights = [];
      if (!day) halo = [];
      const bulbs = [];
      for (let ay = 0; ay < rows; ay++) for (let x = 0; x < cols; x++) if (art.rows[ay][x] === " ") bulbs.push([x, ay]);
      for (let ay = 0; ay < rows; ay++) {
        const row = art.rows[ay];
        const py = (oy + ay) * lh + lh / 2;
        for (let x = 0; x < cols; x++) {
          const ch = row[x];
          const i = (ay * cols + x) * 4;
          if (isSky(ch, i, x, ay)) continue;
          const loose = ch !== " " && !solid[ay * cols + x];   // stars and night glow
          if (day && loose) continue;
          const to = loose ? sctx : ctx;
          const keep = smooth(Math.min(x, cols - 1 - x) / FEATHER_X);
          if (keep <= 0.02) continue;
          const px = (ox + x) * cw;
          const c = [colours[i], colours[i + 1], colours[i + 2]];
          let alpha = keep;
          const rgb = `rgb(${c[0]},${c[1]},${c[2]})`;
          if (ch === " ") { lights.push([px, py]); continue; }
          // The photo's red glow around each light: the sky gets it with the red taken
          // out, and the overlay puts it back while the light is on (see pulse).
          let d = Infinity;
          for (const [bx, by] of bulbs) d = Math.min(d, Math.hypot(x - bx, (ay - by) * 2));
          const w = smooth((1 - d / HALO_R) * 2.5), red = c[0] - c[1];
          if (w > 0 && red > 12) {
            const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            if (!day) halo.push([px, py, ch, rgb, lum]);
            // dim purple cells are red glow over the navy sky: fade them to the sky.
            // Anything else is steel (the crown, the lattice): keep it, minus the red cast.
            if (lum < 120 && c[2] > c[1] + 8) alpha *= 1 - w;
            else { const g = [lum * 1.04, lum, lum * 0.97]; for (let j = 0; j < 3; j++) c[j] = Math.round(c[j] + (g[j] - c[j]) * w); }
          }
          to.globalAlpha = alpha;
          to.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
          if (day && ch !== "█") {               // back the shades, or the bright sky shines through the steel
            ctx.globalAlpha = alpha * 0.8;
            ctx.fillRect(px, py - lh / 2, cw + 0.5, lh + 0.5);
            ctx.globalAlpha = alpha;
          }
          if (ch === "█") to.fillRect(px, py - lh / 2, cw + 0.5, lh + 0.5);   // solid steel / pole
          else to.fillText(ch, px, py);
        }
      }

      ctx.globalAlpha = 1;
      ridge(0, 4, 9, ...hill(2, day), 5, GH);

      // 4. Blank cells are the brightest spots in the photo: the aviation lights.
      // The sky gets them as dark unlit bulbs; the overlay flashes them red (see pulse).
      ctx.globalAlpha = 1;
      ctx.fillStyle = "rgb(58,16,14)";
      for (const [px, py] of lights) ctx.fillText("█", px, py);
      if (!day) lit = lights;
      };
      scene(sky, false);
      scene(sunlit, true);
      litFs = fs; litDpr = dpr; litW = W; litH = H; litCw = cw; litLh = lh; litOx = ox; litOy = oy;
      paintLight();
    };

    // The sky's colours, top to horizon, on the way from night to sunrise.
    const rgbs = (list) => list.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
    const FIRST_LIGHT = rgbs(["#161a3e", "#2b2459", "#56306f", "#9c4270", "#dc6252", "#ff9648"]);
    const SUNRISE = rgbs(["#5a4a94", "#a862a8", "#ee7f9b", "#ff9d7d", "#ffc27a", "#ffe3a3"]);
    const mix = (a, b, t) => a.map((v, j) => v + (b[j] - v) * t);
    const ramp = (a, b) => smooth((daylight - a) / (b - a));   // 0 to 1 while daylight goes a to b
    const show = (c, o) => { c.style.opacity = o; c.style.visibility = o > 0 ? "visible" : "hidden"; };
    // ---- Seasons: the hills' colours, the trees on them and what is in the air ----
    const season = ["winter", "spring", "summer", "fall"][Math.floor((new Date().getMonth() + 1) % 12 / 3)];
    // per season the far, middle and near hill as [ground, lit edge], at night and at sunrise
    const HILLS = {
      winter: {
        night: [[[38, 52, 84], [70, 88, 124]], [[48, 64, 94], [92, 112, 146]], [[60, 78, 108], [122, 144, 176]]],
        pink: [[[222, 158, 178], [255, 214, 196]], [[186, 128, 168], [255, 196, 188]], [[142, 106, 158], [244, 178, 186]]],
      },
      spring: {
        night: [[[24, 36, 62], [34, 50, 78]], [[18, 34, 46], [32, 56, 62]], [[15, 30, 28], [42, 74, 56]]],
        pink: [[[222, 122, 142], [255, 180, 150]], [[172, 92, 124], [248, 150, 136]], [[118, 70, 98], [238, 144, 120]]],
      },
      summer: {
        night: [[[24, 36, 62], [34, 50, 78]], [[17, 30, 46], [28, 48, 62]], [[13, 25, 30], [34, 62, 58]]],
        pink: [[[222, 122, 132], [255, 176, 140]], [[168, 84, 122], [244, 140, 128]], [[112, 58, 98], [236, 128, 112]]],
      },
      fall: {
        night: [[[28, 34, 58], [44, 50, 74]], [[30, 30, 42], [58, 50, 54]], [[28, 23, 25], [78, 54, 42]]],
        pink: [[[214, 116, 112], [255, 176, 124]], [[172, 82, 80], [250, 144, 100]], [[112, 54, 62], [238, 130, 82]]],
      },
    };
    const hill = (n, day) => HILLS[season][day ? "pink" : "night"][n];
    // a daytime colour as it looks in each light
    const inLight = (c, day) => (day ? [c[0] * 0.62 + 62, c[1] * 0.45 + 22, c[2] * 0.5 + 52] : [c[0] * 0.2 + 6, c[1] * 0.22 + 12, c[2] * 0.25 + 24]);
    const CROWNS = {
      spring: [[246, 178, 204], [252, 206, 222], [132, 186, 92]],
      summer: [[58, 112, 52], [74, 130, 58], [48, 98, 54]],
      fall: [[214, 112, 40], [186, 62, 38], [230, 164, 52]],
    };
    // trees along a ridge, `size` 1 for the near hill; `clear` says where the tower needs room
    const plant = (ctx, tops, seed, size, cw, lh, day, clear) => {
      const cell = (x, y, c, k = 1) => {
        const s = 0.88 + hash(x + 31, y + seed) * 0.24;
        ctx.fillStyle = `rgb(${inLight(c, day).map((v) => Math.min(255, v * s * k) | 0).join(",")})`;
        ctx.fillRect(x * cw, y * lh, cw + 0.5, lh + 0.5);
      };
      const step = Math.round(8 * size);
      for (let gx = step; gx < tops.length - step; gx += step) {
        const pick = hash(gx, seed * 7 + 3), grove = Math.sin(gx * 0.021 + seed * 1.7) * 0.5 + 0.5;
        if (pick > 0.2 + grove * 0.5) continue;
        const x = gx + Math.round((hash(gx, seed + 50) - 0.5) * step * 0.9);
        if (clear(x)) continue;
        const foot = tops[x] + 1 + Math.round(hash(gx, seed + 60) * 4);
        const tall = Math.round((6 + hash(gx, seed + 70) * 4) * size);
        if (hash(gx, seed + 80) < 0.38) {                      // a fir, with snow on its boughs in winter
          for (let r = 0; r <= tall; r++) {
            const half = Math.round(((r % 3) * 0.8 + r * 0.75) * 0.92);
            for (let i = -half; i <= half; i++) cell(x + i, foot - 1 - tall + r, season === "winter" && (r % 3 === 0 || r < 2) ? [232, 240, 248] : [44, 88, 66]);
          }
          for (let i = 0; i < size; i++) cell(x + i, foot, [84, 62, 48]);
          continue;
        }
        const bark = [92, 68, 54];
        const thick = Math.max(1, Math.round(size));
        for (let r = 0; r < tall * (season === "winter" ? 0.8 : 0.5); r++) {
          for (let i = 0; i < (r > tall * 0.45 ? 1 : thick); i++) cell(x + i, foot - r, bark);
        }
        if (season === "winter") {                             // bare branches
          // boughs, alternating sides, each forking once
          for (let n = 0; n < 2 + size * 1.6; n++) {
            const side = n % 2 ? 1 : -1, from = foot - Math.round(tall * (0.36 + n * 0.1)), long = Math.round(tall * (0.5 - n * 0.06));
            for (let b = 1; b <= long; b++) {
              cell(x + side * b, from - Math.floor(b * 0.6), bark);
              if (b > long * 0.5) cell(x + side * Math.round(long * 0.5 + (b - long * 0.5) * 0.4), from - Math.floor(b * 0.95), bark);
            }
          }
          continue;
        }
        const tones = CROWNS[season], tone = tones[Math.floor(hash(gx, seed + 90) * tones.length)];
        const rx = tall * 0.8, ry = tall * 0.42, cy = foot - tall * 0.72;
        for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
          for (let i = -Math.ceil(rx); i <= rx; i++) {
            const d = (i / rx) ** 2 + ((y - cy) / ry) ** 2 + (hash(x + i, y) - 0.5) * 0.35;
            // clumps of leaves, lit from the upper left
            const clump = noise((x + i) * 0.3, y * 0.6 + seed) - 0.5;
            if (d < 1) cell(x + i, y, tone, 1.04 - ((y - cy) / ry) * 0.16 - (i / rx) * 0.1 + clump * 0.34);
          }
        }
      }
    };
    // what is in the air; every speck's place follows from the time alone
    const AIR = { winter: 60, spring: 34, summer: 40, fall: 34 };
    const LEAVES = [[222, 120, 40], [190, 62, 36], [234, 172, 60]];
    const drawAir = (now) => {
      const t = now / 1000, W = litW, floor = (geo.horizon + window.innerHeight) / 2;
      gctx.shadowBlur = 0;
      for (let i = 0; i < AIR[season] * Math.min(1, W / 1400); i++) {
        const a = hash(i, 11), b = hash(i, 23), c = hash(i, 37), size = litCw * (1 + c * 1.1);
        if (season === "summer") {                             // fireflies, once it is dark
          const dark = 1 - ramp(0.05, 0.35), glow = Math.max(0, Math.sin(t * (0.7 + c) + i * 2.4)) ** 3;
          if (dark * glow < 0.03) continue;
          const x = a * W + Math.sin(t * 0.21 + i) * 46, y = geo.horizon + (b - 0.45) * window.innerHeight * 0.2 + Math.sin(t * 0.33 + i * 3) * 20;
          gctx.globalAlpha = dark * glow;
          gctx.shadowColor = "#d8ff6a";
          gctx.shadowBlur = litCw * 4;
          gctx.fillStyle = "#eaff9a";
          gctx.fillRect(x, y, litCw, litCw);
          continue;
        }
        const speed = 20 + c * 22;
        const fallen = b * floor + t * speed, y = fallen % floor;
        const x = (((a * W + t * 14 * (0.5 + b) + Math.sin(t * (0.5 + c * 0.7) + i) * 34) % W) + W) % W;
        const tone = season === "winter" ? [238, 244, 252] : season === "spring" ? [255, 196, 216] : LEAVES[i % 3];
        const bright = 0.5 + 0.5 * ramp(0, 0.6);
        gctx.globalAlpha = Math.min(1, y / 60, (floor - y) / 60) * 0.9;
        gctx.fillStyle = `rgb(${tone.map((v) => v * bright | 0).join(",")})`;
        if (season === "winter") { gctx.fillRect(x, y, size, size); continue; }
        // petals and leaves turn as they come down
        const turn = 0.35 + 0.65 * Math.abs(Math.sin(t * (1.2 + c) + i));
        gctx.fillRect(x, y, size * 2, size * 1.5 * turn);
      }
      gctx.globalAlpha = 1;
      gctx.shadowBlur = 0;
    };

    const paintLight = () => {
      const { W, H, mobile, horizon, gx0, gy0, sunX, sunY, sunR, cw, lh } = geo;
      const early = ramp(0, 0.45), late = ramp(0.4, 1), up = ramp(0.08, 0.96);
      const y = sunY + (1 - up) * sunR * cw * 2.7;            // behind the hills until it is due

      fctx.setTransform(field.width / W, 0, 0, field.height / H, 0, 0);
      const vg = fctx.createLinearGradient(0, 0, 0, horizon);
      for (let i = 0; i < 6; i++) {
        const night = mix(skyTop, skyBottom, i / 5);
        vg.addColorStop(i / 5, `rgb(${mix(mix(night, FIRST_LIGHT[i], early), SUNRISE[i], late).map(Math.round).join(",")})`);
      }
      fctx.globalCompositeOperation = "source-over";
      fctx.fillStyle = vg;
      fctx.fillRect(0, 0, W, H);
      const radial = (x, y, r, rgb, a) => {
        if (a <= 0) return;
        const g = fctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${rgb.map(Math.round).join(",")},${a})`);
        g.addColorStop(1, `rgba(${rgb.map(Math.round).join(",")},0)`);
        fctx.fillStyle = g;
        fctx.fillRect(0, 0, W, H);
      };
      const wide = W * (mobile ? 0.9 : 0.5);
      radial(sunX, Math.min(y, horizon), wide * (0.5 + 0.5 * up), mix([255, 110, 60], [255, 226, 150], late), 0.85 * ramp(0.1, 0.8));
      radial(sunX, y, sunR * cw * 2.2, mix([255, 150, 80], [255, 248, 214], late), 0.9 * ramp(0.3, 0.9));
      fctx.globalCompositeOperation = "lighter";
      radial(gx0, gy0, Math.max(W, H) * (mobile ? 0.55 : 0.5), [16, 22, 42], 0.55 * (1 - early));   // night glow at the tower

      // The disc, one pixel per cell, carried up by a transform so it glides.
      const dctx = sun.getContext("2d");
      dctx.clearRect(0, 0, sun.width, sun.height);
      dctx.fillStyle = `rgb(${mix(mix([255, 78, 44], [255, 206, 92], ramp(0.45, 0.85)), [255, 251, 232], ramp(0.75, 1)).map(Math.round).join(",")})`;
      for (let row = 0; row < sun.height; row++) {
        const dy = row * 2 - sunR, half = Math.round(Math.sqrt(Math.max(0, sunR * sunR - dy * dy)));
        dctx.fillRect(sunR - half, row, half * 2, 1);
      }
      sun.style.cssText = `width:${sun.width * cw}px;height:${sun.height * lh}px;image-rendering:pixelated;`
        + `transform:translate(${sunX - sunR * cw}px,${y - sun.height * lh / 2}px);`
        + `clip-path:inset(0 0 ${Math.max(0, y + sun.height * lh / 2 - horizon)}px 0)`;

      show(sun, daylight > 0 ? 1 : 0);
      show(aurora, daylight < 0.4 ? 1 - ramp(0, 0.4) : ramp(0.45, 1));   // the aurora goes, then the clouds come
      show(stars, 1 - ramp(0.05, 0.5));
      show(sunlit, ramp(0.2, 0.9));
      show(sky, 1 - ramp(0.9, 1));                             // stays solid under the sunlit one until that is whole
    };

    // The sunrise's clouds: long drifting banks, gold underneath, pink on top, in the same cells.
    const noise = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y), fx = smooth(x - xi), fy = smooth(y - yi);
      const top = hash(xi, yi) * (1 - fx) + hash(xi + 1, yi) * fx;
      const low = hash(xi, yi + 1) * (1 - fx) + hash(xi + 1, yi + 1) * fx;
      return top * (1 - fy) + low * fy;
    };
    const drawClouds = (now) => {
      const w = aurora.width, h = aurora.height, t = now / 1000;
      const im = actx.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        const band = smooth(y / (h * 0.15)) * smooth((h - y) / (h * 0.2)), m = y / h;
        for (let x = 0; x < w; x++) {
          const n = noise(x * 0.016 - t * 0.02, y * 0.11) * 0.6 + noise(x * 0.05 - t * 0.035, y * 0.27 + 40) * 0.28
            + noise(x * 0.14 - t * 0.05, y * 0.6 + 90) * 0.12;
          const level = Math.min(4, Math.floor(smooth((n - 0.5) * 4.5) * band * 4 + hash(x, y) * 0.9));
          if (level <= 0) continue;
          const i = (y * w + x) * 4;
          im.data[i] = 255;
          im.data[i + 1] = 176 + 50 * m;
          im.data[i + 2] = 196 - 30 * m;
          im.data[i + 3] = level * 40;
        }
      }
      actx.putImageData(im, 0, 0);
    };

    // Two slow curtains with a crisp lower edge, green fading up into violet, in the
    // same four shade levels as the characters.
    const drawAurora = (now) => {
      const w = aurora.width, h = aurora.height, t = now / 1000;
      const im = actx.createImageData(w, h);
      for (let x = 0; x < w; x++) {
        const u = x / w;
        for (const [foot, phase, gain] of [[0.56, 0, 1], [0.38, 2.4, 0.6]]) {
          const edge = h * (foot + 0.13 * Math.sin(u * 5 + phase + t * 0.11) + 0.05 * Math.sin(u * 13 - phase - t * 0.17));
          const patch = smooth(0.55 + 0.55 * Math.sin(u * 4.2 + phase * 2 - t * 0.08));
          const ray = 0.6 + 0.25 * Math.sin(u * 70 + 3 * Math.sin(u * 9 + t * 0.2) + t * 0.5) + 0.15 * Math.sin(u * 163 - t * 0.7);
          const tall = h * (0.2 + 0.14 * ray);
          for (let y = 0; y < Math.min(h, edge + 5); y++) {
            const up = edge - y;
            const v = gain * patch * ray * (up < 0 ? 1 + up / 5 : Math.exp(-up / tall)) * smooth(y / (h * 0.2));
            const level = Math.min(4, Math.floor(v * 5 + hash(x, y)));   // dithered to ░▒▓█
            if (level <= 0) continue;
            const i = (y * w + x) * 4, m = smooth(up / (h * 0.5));
            // where the curtains overlap, mix their colours by strength and add their light
            const a = level * 26, was = im.data[i + 3], k = a / (a + was);
            im.data[i] += (60 + 90 * m - im.data[i]) * k;
            im.data[i + 1] += (235 - 145 * m - im.data[i + 1]) * k;
            im.data[i + 2] += (150 + 80 * m - im.data[i + 2]) * k;
            im.data[i + 3] = Math.min(130, a + was * 0.7);
          }
        }
      }
      actx.putImageData(im, 0, 0);
    };
    skyCode = drawAurora.toString();

    const pulse = (now) => {
      // only while the hero is on screen
      if (lit.length && window.scrollY < hero.offsetHeight) {
        const day = daylight >= 0.4;
        // ~15 fps is plenty for the aurora, the clouds barely move
        if (now - auroraAt > (day ? 200 : 66) || day !== wasDay) { auroraAt = now; wasDay = day; (day ? drawClouds : drawAurora)(now); }
        const k = beacon(now);
        gctx.setTransform(litDpr, 0, 0, litDpr, 0, 0);
        gctx.clearRect(0, 0, litW, litH);
        gctx.textBaseline = "middle";
        gctx.globalAlpha = 1;

        // Now and then a meteor: an ASCII streak across the upper sky.
        if (!nextMeteor) nextMeteor = now + 2500 + Math.random() * 3000;
        if (now > nextMeteor && !daylight) {
          nextMeteor = now + 4000 + Math.random() * 8000;
          const side = Math.random() < 0.5 ? -1 : 1;           // falling left or right
          const ang = (20 + Math.random() * 20) * Math.PI / 180;
          meteors.push({
            x: litW * (side < 0 ? 0.35 + Math.random() * 0.6 : 0.05 + Math.random() * 0.6),
            y: window.innerHeight * (0.03 + Math.random() * 0.3),
            dx: side * Math.cos(ang), dy: Math.sin(ang),
            v: litW * (0.35 + Math.random() * 0.25) / 1000, // px per ms
            life: 700 + Math.random() * 500, t0: now,
          });
        }
        if (meteors.length) {
          const mfs = Math.max(6, litFs * 1.5);
          gctx.font = `${mfs}px "JetBrains Mono", ui-monospace, monospace`;
          const step = mfs * 0.6;
          gctx.shadowColor = "#cfe0ff";
          meteors = meteors.filter((m) => {
            const age = (now - m.t0) / m.life;
            if (age >= 1) return false;
            const a = Math.sin(Math.PI * age);                   // fade in, fade out
            const hx = m.x + m.dx * m.v * (now - m.t0), hy = m.y + m.dy * m.v * (now - m.t0);
            for (let i = TRAIL.length - 1; i >= 0; i--) {
              gctx.shadowBlur = i ? 0 : mfs;
              gctx.fillStyle = `rgba(215,228,255,${(a * (1 - i / TRAIL.length)).toFixed(3)})`;
              gctx.fillText(TRAIL[i], hx - m.dx * step * i, hy - m.dy * step * i);
            }
            return true;
          });
          // meteors fly behind the tower: cut its outline out of them
          gctx.shadowBlur = 0;
          gctx.globalCompositeOperation = "destination-out";
          gctx.fillStyle = "#000";
          for (let y = 0; y < rows; y++) {
            const sp = spans[y];
            if (sp) gctx.fillRect((litOx + sp[0] - 2) * litCw, (litOy + y) * litLh, (sp[1] - sp[0] + 5) * litCw, litLh + 0.5);
          }
          gctx.globalCompositeOperation = "source-over";
        }

        if (!still) drawAir(now);
        if (k > 0.002) {
          gctx.font = `${litFs}px "JetBrains Mono", ui-monospace, monospace`;
          gctx.globalAlpha = k;
          gctx.shadowBlur = 0;
          for (const [px, py, ch, rgb, lum] of halo) {
            // dim glow belongs to the night sky; on a bright one it would be a smudge
            gctx.globalAlpha = lum < 120 ? k * (1 - ramp(0, 0.15)) : k;
            gctx.fillStyle = rgb;
            if (ch === "█") gctx.fillRect(px, py - litLh / 2, litCw + 0.5, litLh + 0.5);
            else gctx.fillText(ch, px, py);
          }
          gctx.globalAlpha = k;
          gctx.shadowColor = RED;
          gctx.shadowBlur = litFs * (1.5 + 3 * k);
          gctx.fillStyle = "#ff2a1f";
          for (const [px, py] of lit) gctx.fillText("█", px, py);
          gctx.globalAlpha = 1;
        }
      }
      if (!still) requestAnimationFrame(pulse);
    };

    const img = new Image();
    const fontReady = document.fonts && document.fonts.load
      ? document.fonts.load('12px "JetBrains Mono"', "░▒▓█").catch(() => {})
      : Promise.resolve();
    const imgReady = new Promise((res) => { img.onload = res; img.onerror = res; });
    img.src = "art-colors.png?v=2";
    Promise.all([fontReady, imgReady]).then(() => {
      if (!img.naturalWidth) return;
      const off = document.createElement("canvas");
      off.width = cols; off.height = rows;
      const octx = off.getContext("2d");
      octx.drawImage(img, 0, 0);
      colours = octx.getImageData(0, 0, cols, rows).data;
      analyse();
      findSolid();
      draw();
      requestAnimationFrame(pulse);
      followers.push(() => { paintLight(); if (still) pulse(0); });
    });
    let t = 0;
    window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => { draw(); if (still) pulse(0); }, 100); });
  }

  // ---- The name, written in the code that draws the aurora ----
  // "Axel0n" is set in Satoshi Black with a slashed 0 and sampled on a character grid. The
  // grid is filled with the source of drawAurora, line by line, slowly scrolling; a light
  // moving over the rounded letters gives each character its shade.
  const nameCanvas = document.getElementById("name-art");
  const nameEl = nameCanvas && nameCanvas.parentElement;
  if (nameCanvas && nameEl) {
    const nctx = nameCanvas.getContext("2d");
    const code = (skyCode || String(window.requestAnimationFrame)).replace(/\/\/[^\n]*/g, "").replace(/\s+/g, "");
    let pics = null, grid = null;

    // the word as a picture, sharp for its shape and blurred for its relief
    const picture = (blur) => {
      const PX = 240, c = document.createElement("canvas"), g = c.getContext("2d"), font = `900 ${PX}px Satoshi, sans-serif`;
      g.font = font;
      const m = g.measureText("Axel0n"), x0 = g.measureText("Axel").width, x1 = g.measureText("Axel0").width;
      const up = m.actualBoundingBoxAscent;
      c.width = Math.ceil(m.width) + 8;
      c.height = Math.ceil(up) + 12;
      g.font = font;
      g.fillStyle = g.strokeStyle = "#fff";
      g.fillText("Axel0n", 2, up + 4);
      const cx = 2 + (x0 + x1) / 2, cy = up / 2 + 5;
      g.lineWidth = 19;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(cx - 26, cy + 52);
      g.lineTo(cx + 26, cy - 52);
      g.stroke();
      // blurred by scaling down and up again, which every browser can do
      if (blur) {
        const small = document.createElement("canvas");
        small.width = Math.round(c.width / blur);
        small.height = Math.round(c.height / blur);
        small.getContext("2d").drawImage(c, 0, 0, small.width, small.height);
        g.clearRect(0, 0, c.width, c.height);
        g.drawImage(small, 0, 0, c.width, c.height);
      }
      return { w: c.width, h: c.height, x0, x1, px: g.getImageData(0, 0, c.width, c.height).data };
    };
    const sample = (pic, cols, rows, cell) => {
      const out = [];
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          let ink = 0, n = 0;
          for (let py = Math.floor(y * cell * 2); py < Math.min(pic.h, (y + 1) * cell * 2); py += 2) {
            for (let px = Math.floor(x * cell); px < Math.min(pic.w, (x + 1) * cell); px += 2) { ink += pic.px[(py * pic.w + px) * 4 + 3]; n++; }
          }
          out.push(n ? ink / n / 255 : 0);
        }
      }
      return out;
    };
    const fit = () => {
      const phone = window.innerWidth <= 820;
      const width = window.innerWidth > 1200 ? 620 : Math.min(nameEl.parentElement.clientWidth, 560);
      const cols = phone ? 70 : 96;                 // fewer on a phone, so the code stays readable
      if (!grid || grid.cols !== cols) {
        const cell = pics[0].w / cols, rows = Math.ceil(pics[0].h / cell / 2);
        const soft = sample(pics[1], cols, rows, cell), at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : soft[y * cols + x]);
        const cells = [];
        sample(pics[0], cols, rows, cell).forEach((ink, i) => {
          if (ink < 0.35) return;
          const x = i % cols, y = Math.floor(i / cols), mid = (x + 0.5) * cell;
          cells.push({ x, y, dx: at(x - 1, y) - at(x + 1, y), dy: at(x, y - 1) - at(x, y + 1), zero: mid > pics[0].x0 && mid < pics[0].x1 });
        });
        grid = { cols, rows, cells };
      }
      grid.cw = width / cols;
      const w = width, h = grid.rows * grid.cw * 2, dpr = Math.min(window.devicePixelRatio || 1, 3);
      nameCanvas.style.width = `${w}px`;
      nameCanvas.style.height = `${h}px`;
      nameCanvas.width = Math.round(w * dpr);
      nameCanvas.height = Math.round(h * dpr);
      nctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nctx.font = `700 ${grid.cw / 0.6 * 1.08}px "JetBrains Mono", ui-monospace, monospace`;
      nctx.textBaseline = "middle";
    };

    // shade and light for the letters and for the 0, by night and at sunrise
    const NIGHT = [[[92, 112, 152], [255, 253, 246]], [[150, 46, 50], [255, 104, 84]]];
    const DAY = [[[150, 70, 108], [40, 8, 52]], [[214, 80, 80], [170, 8, 26]]];
    const INTRO_MS = 1700;
    let t0 = 0;
    const paint = (now) => {
      const { cols, rows, cw, cells } = grid;
      nctx.clearRect(0, 0, cols * cw, rows * cw * 2);
      const turn = Math.min(1, Math.max(0, (daylight - 0.45) / 0.2));   // quick, so the name never sinks into the sky
      const lx = Math.cos(now / 2600), shift = still ? 0 : Math.floor(now / 220);
      const front = still ? Infinity : (now - t0) / INTRO_MS * (cols + 16);   // the light that writes it, left to right
      for (const { x, y, dx, dy, zero } of cells) {
        const behind = front - x - y * 0.6;
        const waiting = behind < 0;
        let lum = Math.min(1, Math.max(0, 0.52 + (dx * lx - dy * 0.75) * 1.6));
        if (waiting) lum = 0; else if (behind < 10) lum += (1 - lum) * (1 - behind / 10);
        const ch = waiting ? ".,:;"[(x * 7 + y * 13) % 4] : code[(y * 131 + x + shift) % code.length];
        const [nLo, nHi] = NIGHT[+zero], [dLo, dHi] = DAY[+zero];
        const rgb = [0, 1, 2].map((j) => {
          const n = nLo[j] + (nHi[j] - nLo[j]) * lum, d = dLo[j] + (dHi[j] - dLo[j]) * lum;
          return Math.round(n + (d - n) * turn);
        });
        nctx.fillStyle = `rgb(${rgb.join(",")})`;
        nctx.fillText(ch, x * cw, (y * 2 + 1) * cw);
      }
    };

    const fontsReady = document.fonts
      ? Promise.all([document.fonts.load("900 100px Satoshi"), document.fonts.load('700 12px "JetBrains Mono"')]).catch(() => {})
      : Promise.resolve();
    fontsReady.then(() => {
      pics = [picture(0), picture(14)];
      nameEl.classList.add("drawn");
      fit();
      t0 = performance.now();
      let last = -Infinity;
      const loop = (now) => {
        // ~15 fps is enough once it is written, and only while it is on screen
        const gap = now - t0 < INTRO_MS + 300 || dawning ? 30 : 66;
        if (now - last > gap && window.scrollY < nameEl.offsetTop + nameEl.offsetHeight + 80) { last = now; paint(now); }
        requestAnimationFrame(loop);
      };
      if (still) paint(0); else requestAnimationFrame(loop);
      let rt = 0;
      window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { fit(); paint(still ? 0 : performance.now()); }, 100); });
      if (still) followers.push(() => paint(0));
    });
  }

  // ---- The work cards' visuals ----
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // calls frame(t) with t from 0 to 1 over `ms`, then done(); reduced motion jumps to the end
  const play = (ms, frame, done) => {
    if (reduced) { frame(1); if (done) done(); return; }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - t0) / ms));
      frame(t);
      if (t < 1) requestAnimationFrame(step); else if (done) done();
    };
    requestAnimationFrame(step);
  };
  const ease = (t) => { const v = Math.min(1, Math.max(0, t)); return v * v * (3 - 2 * v); };
  // A canvas that stays sharp and in the page's colours: returns paint(), which redraws it.
  const picture = (el, draw) => {
    const ctx = el.getContext("2d");
    const paint = () => {
      const w = el.clientWidth, h = el.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (!w) return;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      const css = getComputedStyle(el);
      draw(ctx, w, h, (name) => css.getPropertyValue(`--${name}`));
    };
    new ResizeObserver(paint).observe(el);
    followers.push(paint);
    return paint;
  };
  // runs frame(ms since the last one) only while the card can be seen
  const whileSeen = (el, frame) => {
    const card = el.closest(".card");
    let near = false, going = false, last = 0;
    const step = (now) => {
      if (!near) { going = false; return; }
      if (!card.inert) frame(Math.min(100, Math.max(0, now - last)));
      last = now;
      requestAnimationFrame(step);
    };
    new IntersectionObserver(([e]) => {
      near = e.isIntersecting;
      if (near && !going) { going = true; last = performance.now(); requestAnimationFrame(step); }
    }).observe(el);
  };
  const label = (ctx, text, x, y, colour, size = 14, align = "left") => {
    ctx.font = `400 ${size}px Allo, system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = colour;
    ctx.fillText(text, x, y);
  };
  const MB = (bytes) => (bytes / 1e6).toFixed(1);

  const VIZ = {
    // Implode: its 22 benchmark files, widths to scale, each crushed for as long as it really
    // took (15 times faster here). Rows of implode-bench.json: file, bytes, then bytes and
    // seconds for implode, then for zstd -22.
    crush(el) {
      fetch("implode-bench.json").then((r) => r.json()).then((files) => {
        const total = files.reduce((a, f) => a + f[1], 0);
        const tools = [["implode", 2, "red"], ["zstd -22", 4, "dim"]].map(([name, at, ink]) => ({
          name, at, ink, secs: files.reduce((a, f) => a + f[at + 1], 0),
        }));
        const longest = Math.max(...tools.map((t) => t.secs));
        let clock = longest;
        const paint = picture(el, (ctx, w, h, css) => {
          tools.forEach(({ name, at, ink, secs }, row) => {
            const top = row * h / 2, y = top + 26, tall = h / 2 - 58;
            let x = 0, start = 0, out = 0, busy = null;
            for (const f of files) {
              const done = ease((clock - start) / f[at + 1]);
              const size = f[1] + (f[at] - f[1]) * done, wide = size / total * w;
              const crushing = done > 0 && done < 1;
              ctx.fillStyle = css(done > 0 ? ink : "raw");
              ctx.globalAlpha = crushing ? 0.65 : 1;
              ctx.fillRect(x, y, Math.max(0.6, wide - (wide > 3 ? 1 : 0)), tall);
              if (crushing) busy = f;
              start += f[at + 1];
              x += wide;
              out += size;
            }
            ctx.globalAlpha = 1;
            label(ctx, name, 0, top + 16, css("fg"), 15);
            label(ctx, `${Math.min(clock, secs).toFixed(0)} s`, w, top + 16, css("dim"), 14, "right");
            label(ctx, `${MB(out)} MB`, 0, y + tall + 19, css("fg"), 14);
            if (busy) label(ctx, busy[0], w, y + tall + 19, css("dim"), 13, "right");
          });
        });
        let running = false;
        const run = () => {
          if (running) return;
          running = true;
          play(longest / 15 * 1000, (t) => { clock = t * longest; paint(); }, () => { running = false; });
        };
        el.addEventListener("click", run);
        run();
      }).catch(() => { /* the numbers are in the text beside it */ });
    },

    // Voidex: a desktop with files to drag. Near the right edge its drawer (Dropzone.tsx)
    // slides out; dropping a file there leaves a .vdx beside it. If nobody drags, it shows
    // how once.
    desk(el) {
      const zone = el.querySelector(".zone"), hand = el.querySelector(".hand"), files = [...el.querySelectorAll(".file")];
      let drag = null, touched = false;
      const inDesk = (e) => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
      const lift = (file, x, y) => {
        const ghost = file.cloneNode(true);
        ghost.classList.add("ghost");
        el.append(ghost);
        drag = { file, ghost, dx: file.offsetLeft - x, dy: file.offsetTop - y };
      };
      const move = (x, y) => {
        drag.ghost.style.left = `${x + drag.dx}px`;
        drag.ghost.style.top = `${y + drag.dy}px`;
        const b = el.getBoundingClientRect(), z = zone.getBoundingClientRect();
        el.classList.toggle("open", x > b.width * 0.48);
        el.classList.toggle("over", el.classList.contains("open") && x > b.width - zone.offsetWidth - 36
          && y > z.top - b.top - 8 && y < z.bottom - b.top + 8);
      };
      const drop = () => {
        const { file, ghost } = drag, caught = el.classList.contains("over");
        drag = null;
        ghost.classList.add(caught ? "taken" : "missed");
        if (!caught) { ghost.style.left = `${file.offsetLeft}px`; ghost.style.top = `${file.offsetTop}px`; }
        setTimeout(() => ghost.remove(), 260);
        setTimeout(() => el.classList.remove("open", "over"), caught ? 320 : 0);
        if (!caught) return;
        const made = file.nextElementSibling;
        made.classList.remove("made");
        setTimeout(() => made.classList.add("made"), 1000);
      };
      for (const file of files) {
        file.addEventListener("pointerdown", (e) => {
          if (drag) return;
          touched = true;
          file.setPointerCapture(e.pointerId);
          lift(file, ...inDesk(e));
          move(...inDesk(e));
        });
        file.addEventListener("pointermove", (e) => { if (drag && touched) move(...inDesk(e)); });
        for (const end of ["pointerup", "pointercancel"]) file.addEventListener(end, () => { if (drag && touched) drop(); });
      }
      if (reduced) { el.classList.add("open"); files[0].nextElementSibling.classList.add("made"); return; }
      // the demonstration: a pointer comes in, picks up the first file and takes it over
      const at = (x, y) => { hand.style.transform = `translate(${x}px,${y}px)`; };
      const path = (ms, a, b, also, done) => play(ms, (t) => {
        if (touched) return;
        const k = ease(t), x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k - Math.sin(Math.PI * k) * 16;
        at(x, y);
        if (also) move(x, y);
      }, () => { if (touched) hand.classList.remove("shown"); else done(); });
      setTimeout(() => {
        if (touched) return;
        const f = files[0], from = [f.offsetLeft + f.offsetWidth / 2, f.offsetTop + 26];
        const rest = [el.clientWidth * 0.46, el.clientHeight * 0.82];
        const to = [el.clientWidth - 30 - zone.offsetWidth / 2, el.clientHeight / 2 + 46];
        at(...rest);
        hand.classList.add("shown");
        path(700, rest, from, false, () => {
          lift(f, ...from);
          path(1300, from, to, true, () => setTimeout(() => {
            if (touched) return;
            drop();
            path(900, to, rest, false, () => hand.classList.remove("shown"));
          }, 450));
        });
      }, 700);
    },

    // SEC: the same archive recompressed both ways. Every grain is 50 MB of unpacked data.
    grains(el) {
      const N = 100, LONG = 9000, SHORT = 5600, G = 5, TRIP = 520, WAIT = 260;
      let clock = reduced ? LONG * 0.48 : 0;
      const paint = picture(el, (ctx, w, h, css) => {
        const mid = w / 2, lane = h / 2;
        const archive = (x, y, share, text, ink) => {
          ctx.strokeStyle = css("dim");
          ctx.strokeRect(x + 0.5, y + 0.5, 34, 44);
          ctx.fillStyle = css(ink);
          ctx.fillRect(x + 3, y + 3 + 39 * (1 - share), 29, 39 * share);
          label(ctx, text, x < mid ? x : x + 35, y + 62, css("dim"), 13, x < mid ? "left" : "right");
        };
        const fly = (k, x0, y0, x1, y1) => {
          const t = ease(k);
          ctx.fillRect(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - Math.sin(Math.PI * t) * 12, G - 1, G - 1);
        };
        const since = (from) => Math.min(1, Math.max(0, (clock - from) / TRIP));
        ["With a temp file", "With sec"].forEach((title, row) => {
          const y = row * lane + 30, base = y + 45, ink = row ? "red" : "fg";
          label(ctx, title, 0, y - 13, css("fg"), 15);
          let left = 0, landed = 0, written = 0;
          ctx.fillStyle = css(ink);
          for (let i = 0; i < N; i++) {
            const jitter = Math.sin(i * 12.9) * 9;
            // the heap's slot for this grain, or one of sec's four buffers
            const sx = row ? mid - 2 * (G + 5) + (i % 4) * (G + 5) : mid - 5 * G + (i % 10) * G;
            const sy = row ? y + 20 : base - G - Math.floor(i / 10) * G;
            const t0 = row ? i / N * (SHORT - 2 * TRIP - WAIT) : i / N * LONG * 0.42;
            const t1 = row ? t0 + TRIP + WAIT : LONG * 0.5 + (N - 1 - i) / N * LONG * 0.42;
            const a = since(t0), b = since(t1);
            if (a > 0) left++;
            if (a >= 1) written++;
            if (b >= 1) { landed++; continue; }
            if (a <= 0) continue;
            if (b > 0) fly(b, sx, sy, w - 20, y + 20 + jitter);
            else if (a < 1) fly(a, 16, y + 20 + jitter, sx, sy);
            else ctx.fillRect(sx, sy, G - 1, G - 1);
          }
          archive(0, y, 0.85 * (1 - left / N), "old.tar.gz", "raw");
          archive(w - 36, y, 0.6 * landed / N, "new.tar.zst", ink);
          label(ctx, row ? "nothing on disk" : `${(written / N * 5).toFixed(1)} GB to disk`, mid, y + 62, css(row ? "dim" : "fg"), 13, "center");
        });
      });
      paint();
      if (!reduced) whileSeen(el, (ms) => { clock = (clock + ms) % (LONG + 2500); paint(); });
    },

    // UsageRings: the widget itself is in the page; only its countdown needs running.
    widget(el) {
      const out = el.querySelector("[data-reset]"), end = Date.now() + (3 * 60 + 12) * 60000;
      const tick = () => {
        const m = Math.max(1, Math.round((end - Date.now()) / 60000));
        out.textContent = m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;   // as ResetText in the app
      };
      tick();
      setInterval(tick, 30000);
    },

    // Mapa: a signal leaves Kamzik and every site lights up as it passes. Hover reads the
    // nearest named site, a click transmits from there.
    map(el) {
      const say = el.parentElement.querySelector(".legend"), idle = say.innerHTML;
      fetch("map-points.json").then((r) => r.json()).then((layers) => {
        const K = Math.cos(48.7 * Math.PI / 180), FAR = 4.1;
        const sites = layers.flatMap((l) => l.pts.map(([lon, lat, name, info]) => ({
          x: lon * K, y: lat, name, info, ink: /Mobil/.test(l.name) ? "dim" : /Rozhlas|TV/.test(l.name) ? "red" : "other",
        }))).sort((a, b) => (a.ink !== "dim") - (b.ink !== "dim"));   // the named ones on top
        let from = { x: 17.095 * K, y: 48.183 }, reach = 0, lit = false, over = null, run = 0;
        let sx = 1, ox = 0, oy = 0;
        const paint = picture(el, (ctx, w, h, css) => {
          sx = Math.min(w / (5.9 * K), h / 2);
          ox = w / 2 - 19.7 * K * sx;
          oy = h / 2 + 48.65 * sx;
          const inks = { dim: css("dim"), red: css("red"), other: css("other") };
          for (const s of sites) {
            const behind = reach - Math.hypot(s.x - from.x, s.y - from.y);
            if (behind < 0 && !lit) continue;
            const flash = behind >= 0 && reach < FAR ? Math.max(0, 1 - behind / 0.35) : 0;   // brightest as the front passes
            const small = s.ink === "dim", r = (small ? 1.6 : 2.8) + flash * 2.2;
            ctx.globalAlpha = small ? 0.55 + 0.45 * flash : 1;
            ctx.fillStyle = inks[s.ink];
            ctx.fillRect(ox + s.x * sx - r / 2, oy - s.y * sx - r / 2, r, r);
          }
          const circle = (s, r, ink) => {
            ctx.strokeStyle = ink;
            ctx.beginPath();
            ctx.arc(ox + s.x * sx, oy - s.y * sx, r, 0, 7);
            ctx.stroke();
          };
          ctx.globalAlpha = 0.5 * (1 - reach / FAR);
          if (reach < FAR) circle(from, reach * sx, inks.red);
          ctx.globalAlpha = 1;
          if (over) circle(over, 7, css("fg"));
        });
        const transmit = () => {
          const id = ++run;
          play(3000, (t) => { if (id === run) { reach = t * FAR; paint(); } }, () => { if (id === run) lit = true; });
        };
        const read = (e) => {
          const box = el.getBoundingClientRect(), px = e.clientX - box.left, py = e.clientY - box.top;
          let best = null, near = 26;
          for (const s of sites) {
            if (!s.name) continue;
            const d = Math.hypot(ox + s.x * sx - px, oy - s.y * sx - py);
            if (d < near) { near = d; best = s; }
          }
          if (best === over) return;
          over = best;
          if (over) {
            say.textContent = over.name;
            if (over.info) {
              const i = document.createElement("em");
              i.textContent = over.info;
              say.append(i);
            }
          } else say.innerHTML = idle;
          paint();
        };
        el.addEventListener("pointermove", read);
        el.addEventListener("pointerleave", () => { over = null; say.innerHTML = idle; paint(); });
        el.addEventListener("click", (e) => { read(e); if (over) { lit = true; from = over; transmit(); } });
        transmit();
      }).catch(() => { /* the legend still says what's there */ });
    },

    // Keysnipe: its dashboard (src/ui.py) during a masked drop: the streamer hides characters
    // as ++, posts them one at a time, and it fills them in.
    snipe(el) {
      const panel = (n) => el.querySelector(`[data-panel="${n}"]`);
      const chat = panel("chat"), hits = panel("hits"), split = panel("split"), bar = panel("bar");
      const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const any = (a) => a[Math.floor(Math.random() * a.length)];
      const viewers = [["kubo07", "c"], ["noxx", "m"], ["zuzi", "y"], ["patrik_cs", "b"], ["hexa", "g"], ["lennyx", "w"]];
      const HOST = ["streamer", "host"];
      const stats = { msgs: 0, keys: 0, ok: 0 };
      const row = (box, keep, ...parts) => {
        const p = document.createElement("p");
        for (const [text, cls] of parts) {
          const s = document.createElement("span");
          s.textContent = text;
          s.className = cls || "";
          p.append(s);
        }
        box.append(p);
        while (box.children.length > keep) box.firstChild.remove();
      };
      const only = (box, text, cls) => { box.replaceChildren(); row(box, 2, [text, cls]); };
      const status = () => { bar.textContent = `msgs ${stats.msgs} │ keys ${stats.keys} │ redeemed ${stats.ok}`; };
      const says = (who, text, cls) => {
        const [user, colour] = who || any(viewers);
        row(chat, 7, [user, colour], [": "], [text, cls]);
        stats.msgs++;
        status();
      };
      const now = () => `${new Date().toLocaleTimeString("en-GB")} `;
      const drop = () => {
        const part = () => Array.from({ length: 5 }, () => any(abc)).join("");
        const key = `${part()}-${part()}-${part()}`, at = 8;             // two characters of the middle group
        const masked = `${key.slice(0, at)}++${key.slice(at + 2)}`;
        const tracking = (n) => only(split, `streamer: ${masked} (${n}/2)`, "y");
        return [
          [900, () => says(null, any(["did i miss the key", "is he still giving keys", "just got here"]))],
          [1300, () => says(HOST, "ok last one")],
          [700, () => says(null, any(["pls", "my turn", "let me get this one"]))],
          [1500, () => { says(HOST, masked, "mask"); tracking(0); }],
          [600, () => says(null, any(["++ ???", "bro", "what are the plusses"]))],
          [500, () => says(null, any(["thats evil", "good luck bots", "lol"]))],
          [1700, () => { says(HOST, key[at]); tracking(1); }],
          [1500, () => {
            says(HOST, key[at + 1]);
            tracking(2);
            stats.keys++;
            hits.replaceChildren();
            row(hits, 2, [now(), "dim"], [`[ASSEMBLED] ${key}`, "c"]);
            status();
          }],
          [300, () => {
            stats.ok++;
            row(hits, 2, [now(), "dim"], [`REDEEMED ${key}`, "g"]);
            only(split, "no masked templates", "dim");
            status();
          }],
          [1200, () => says(null, any(["already used??", "it says claimed", "gone"]))],
          [700, () => says(null, any(["how", "that was 1 second", "who"]))],
          [1600, () => says(HOST, any(["well that was fast", "ok who was that", "every time"]))],
          [4200, () => says(null, any(["next one pls", "one more", "rip"]))],
        ];
      };
      chat.replaceChildren();
      only(split, "no masked templates", "dim");
      only(hits, "no keys yet", "dim");
      let script = drop(), wait = 0;
      for (const text of ["evening", "what game is this"]) says(null, text);
      if (reduced) { for (const [, act] of script.slice(0, 9)) act(); return; }
      whileSeen(el, (ms) => {
        wait += ms;
        if (wait < script[0][0]) return;
        wait = 0;
        script.shift()[1]();
        if (!script.length) script = drop();
      });
    },
  };

  const cards = [...document.querySelectorAll(".card")];
  const reveal = (card) => {
    if (card.classList.contains("in")) return;
    card.classList.add("in");
    for (const v of card.querySelectorAll("[data-viz]")) VIZ[v.dataset.viz](v);
  };

  // ---- Tune into my work: every card is a station; near it the static dissolves into the card ----
  const tuner = document.getElementById("tuner"), stage = document.getElementById("stage");
  if (tuner && stage && "IntersectionObserver" in window) {
    document.documentElement.classList.add("js");
    const dial = document.getElementById("dial"), all = document.getElementById("show-all");
    const freq = document.getElementById("freq");
    const LO = +dial.min, HI = +dial.max;
    // the scale, with the stations' names printed on it like on an old set
    const print = (tag, f, text, cls) => {
      const el = document.createElement(tag);
      el.style.left = `${(f - LO) / (HI - LO) * 100}%`;
      el.textContent = text;
      el.className = cls;
      dial.before(el);
      return el;
    };
    for (let f = LO; f <= HI; f += 0.5) {
      print("i", f, "", f % 2 ? "" : "long");
      if (f % 2 === 0) print("span", f, f, "");
    }
    const stations = cards.map((card, i) => {
      const at = [89.4, 92.8, 96.1, 99.7, 103.2, 106.6][i], name = card.querySelector("h3").textContent;
      const label = print("button", at, name.split(" ")[0], "");
      label.type = "button";
      label.addEventListener("click", () => glide(at, 900));
      return { card, name, at, label };
    });

    const snow = document.createElement("canvas");
    snow.className = "snow";
    snow.setAttribute("aria-hidden", "true");
    stage.append(snow);
    const sctx = snow.getContext("2d");
    let signal = 0, onScreen = false, sweep = 0;

    // A character cell shows static until the signal beats its own threshold, so the card
    // comes through cell by cell.
    const drawSnow = () => {
      const w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (snow.width !== Math.round(w * dpr) || snow.height !== Math.round(h * dpr)) {
        snow.width = Math.round(w * dpr);
        snow.height = Math.round(h * dpr);
      }
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sctx.clearRect(0, 0, w, h);
      if (signal >= 1) return;
      const css = getComputedStyle(stage), CW = 7, CH = 14;
      const bg = css.getPropertyValue("--bg"), inks = ["--faint", "--faint", "--muted", "--dim"].map((v) => css.getPropertyValue(v));
      sctx.font = `11.7px ${css.getPropertyValue("--mono")}`;
      sctx.textBaseline = "middle";
      for (let y = 0; y < h / CH; y++) {
        for (let x = 0; x < w / CW; x++) {
          const own = Math.abs(Math.sin(x * 127.1 + y * 311.7) * 43758.5453) % 1;
          if (own * 0.75 + Math.random() * 0.25 < signal) continue;
          sctx.fillStyle = bg;
          sctx.fillRect(x * CW, y * CH, CW + 0.5, CH + 0.5);
          const r = Math.random();
          if (r < 0.3) continue;
          sctx.fillStyle = inks[Math.floor(Math.random() * 4)];
          sctx.fillText(r < 0.7 ? "░" : r < 0.9 ? "▒" : "▓", x * CW, y * CH + CH / 2);
        }
      }
    };
    let last = 0, humming = false;
    const hum = (now) => {
      if (!onScreen || signal >= 1 || reduced || !stage.classList.contains("tuned")) { humming = false; return; }
      if (now - last > 80) { last = now; drawSnow(); }
      requestAnimationFrame(hum);
    };

    const tune = (f) => {
      const near = stations.reduce((a, b) => (Math.abs(b.at - f) < Math.abs(a.at - f) ? b : a));
      signal = Math.min(1, Math.max(0, (1.3 - Math.abs(near.at - f)) / 1.1));
      const locked = signal >= 1;
      for (const { card, label } of stations) {
        label.classList.toggle("on", locked && card === near.card);
        card.classList.toggle("on", card === near.card);
        card.inert = card !== near.card || signal < 0.6;   // nothing hidden can be clicked or tabbed to
      }
      dial.value = f;
      freq.textContent = `${f.toFixed(1)} MHz`;
      dial.setAttribute("aria-valuetext", `${f.toFixed(1)} MHz, ${locked ? near.name : "static"}`);
      if (locked) reveal(near.card);
      drawSnow();
      if (!humming) { humming = true; requestAnimationFrame(hum); }
    };
    // glide the needle to a station; touching the dial cancels it
    const glide = (to, ms) => {
      const from = +dial.value, id = ++sweep;
      play(ms, (t) => { if (id === sweep) tune(from + (to - from) * t * t * (3 - 2 * t)); });
    };
    dial.addEventListener("input", () => { sweep++; tune(+dial.value); });
    const cardsIn = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { reveal(e.target); cardsIn.unobserve(e.target); }
    }, { threshold: 0.2 });
    all.addEventListener("click", () => {
      const tuned = stage.classList.toggle("tuned");
      tuner.hidden = freq.hidden = !tuned;
      all.textContent = tuned ? "see all of it at once" : "back to the radio";
      sweep++;
      if (tuned) { cardsIn.disconnect(); tune(+dial.value); } else {
        for (const { card } of stations) { card.inert = false; cardsIn.observe(card); }
      }
    });
    window.addEventListener("resize", () => { if (stage.classList.contains("tuned")) drawSnow(); });
    window.addEventListener("themechange", drawSnow);

    tuner.hidden = all.hidden = false;
    stage.classList.add("tuned");
    tune(LO);
    let greeted = false;
    new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      if (!onScreen) return;
      if (!greeted) { greeted = true; if (!sweep) glide(stations[0].at, 2200); }   // find the first station for them
      if (!humming) { humming = true; requestAnimationFrame(hum); }
    }, { threshold: 0.15 }).observe(stage);
  }

  // ---- copy buttons ----
  for (const button of document.querySelectorAll("[data-copy]")) {
    let timer = 0;
    button.addEventListener("click", async () => {
      const text = button.dataset.copy || "";
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.append(area);
        area.select();
        document.execCommand("copy");
        area.remove();
      }
      button.classList.add("is-copied");
      clearTimeout(timer);
      timer = setTimeout(() => button.classList.remove("is-copied"), 1400);
    });
  }

  // ---- local time in the footer ----
  const timeEl = document.getElementById("local-time");
  if (timeEl) {
    const fmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bratislava" });
    const tick = () => { timeEl.textContent = `${fmt.format(new Date())} local time`; };
    tick();
    setInterval(tick, 30000);
  }

  // ---- "pushed 3d ago" on project cards, from the public GitHub API (cached 10 min) ----
  const live = document.querySelectorAll(".live[data-repo]");
  if (live.length) {
    const KEY = "gh-repos-v1";
    const ago = (iso) => {
      const s = (Date.now() - new Date(iso).getTime()) / 1000;
      if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
      if (s < 86400) return `${Math.round(s / 3600)}h ago`;
      if (s < 86400 * 60) return `${Math.round(s / 86400)}d ago`;
      return `${Math.round(s / (86400 * 30))}mo ago`;
    };
    const load = async () => {
      try {
        const c = JSON.parse(sessionStorage.getItem(KEY) || "null");
        if (c && Date.now() - c.at < 600000) return c.data;
      } catch { /* ignore */ }
      const r = await fetch("https://api.github.com/users/axel0n/repos?per_page=100");
      if (!r.ok) throw new Error(String(r.status));
      const data = Object.fromEntries((await r.json()).map((x) => [x.name.toLowerCase(), { pushed: x.pushed_at, stars: x.stargazers_count }]));
      try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data })); } catch { /* ignore */ }
      return data;
    };
    load().then((repos) => {
      for (const el of live) {
        const r = repos[el.dataset.repo.toLowerCase()];
        if (r) el.textContent = `pushed ${ago(r.pushed)}${r.stars ? ` · ★${r.stars}` : ""}`;
      }
    }).catch(() => { /* labels just stay empty */ });
  }
})();
