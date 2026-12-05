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

  // ---- The night sky: the ASCII tower on one seamless sky across the page ----
  // Everything is drawn on one canvas behind the page (greyscale anti-aliasing, so
  // tiny shade characters don't get ClearType's coloured fringes). The sky itself is
  // a single smooth field: the navy of the file's sky cells, a soft glow around the
  // tower, extra stars. On top of it go the art's non-sky characters (the tower,
  // its lights, the stars in the file), placed in #art-slot. Near the art's edges
  // and at the foot of the tower they dissolve into the sky, and the whole canvas
  // fades into the page going down. There is no edge anywhere to give the art away.
  const art = window.ART;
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
    let lit = [], halo = [], litFs = 0, litDpr = 1, litW = 0, litH = 0, litCw = 0, litLh = 0, litOx = 0, litOy = 0;
    const HALO_R = 18;
    let meteors = [], nextMeteor = 0;
    const TRAIL = "█▓▓▓▒▒▒▒▒░░░░░░░░░";                    // cells around a light whose red cast comes from it
    const rows = art.rows.length, cols = art.cols;
    const LINE = 1.2, ADV = 0.6;          // line height and glyph advance, in em
    const RED = "#ff4a3d";
    const FEATHER_X = 36, FEATHER_Y = 22; // columns / rows over which the art dissolves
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
      // Phones: the text sits under the art, so the sky fades out right below it.
      const H = Math.ceil(mobile ? artBottom + window.innerHeight * 0.3 : heroBottom + window.innerHeight * 0.55);
      const ox = Math.round((sr.left + window.scrollX) / cw);
      const oy = Math.round((sr.top + window.scrollY) / lh);
      const GW = Math.ceil(W / cw), GH = Math.ceil(H / lh);

      sky.style.width = `${W}px`;
      sky.style.height = `${H}px`;
      sky.width = Math.round(W * dpr);
      sky.height = Math.round(H * dpr);
      const fadeFrom = Math.max(0, mobile ? artBottom - window.innerHeight * 0.08 : heroBottom - window.innerHeight * 0.3);
      const mask = `linear-gradient(to bottom, #000 ${fadeFrom}px, transparent ${H}px)`;
      sky.style.webkitMaskImage = mask;
      sky.style.maskImage = mask;
      glow.style.cssText = sky.style.cssText;
      glow.width = sky.width;
      glow.height = sky.height;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      // 1. The sky field: the file's navy from top to bottom, plus a glow around the tower.
      const gx0 = (ox + towerX) * cw, gy0 = (oy + towerY) * lh;
      const R = Math.max(W, H) * (mobile ? 0.55 : 0.5);
      const GLOW = [16, 22, 42], GLOW_A = 0.55;
      const skyAt = (px, py) => {
        const t = Math.min(1, Math.max(0, py / H));
        const k = GLOW_A * Math.max(0, 1 - Math.hypot(px - gx0, py - gy0) / R);
        return [0, 1, 2].map((j) => skyTop[j] + (skyBottom[j] - skyTop[j]) * t + GLOW[j] * k);
      };
      const vg = ctx.createLinearGradient(0, 0, 0, H);
      vg.addColorStop(0, `rgb(${skyTop.join(",")})`);
      vg.addColorStop(1, `rgb(${skyBottom.join(",")})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
      const rg = ctx.createRadialGradient(gx0, gy0, 0, gx0, gy0, R);
      rg.addColorStop(0, `rgba(${GLOW.join(",")},${GLOW_A})`);
      rg.addColorStop(1, `rgba(${GLOW.join(",")},0)`);
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = "source-over";

      ctx.font = `${fs}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textBaseline = "middle";

      // 2. Extra stars outside the art, mostly faint.
      for (let gy = 0; gy < GH; gy++) {
        const inRows = gy >= oy && gy < oy + rows;
        for (let gx = 0; gx < GW; gx++) {
          if (inRows && gx >= ox && gx < ox + cols) continue;
          if (hash(gx, gy) > 0.0032) continue;
          const tw = hash(gy, gx);
          const glyph = tw < 0.7 ? "░" : tw < 0.93 ? "▒" : "▓";
          const k = 0.5 + hash(gx + 7, gy) * 0.5;
          ctx.fillStyle = `rgb(${Math.round(150 * k)},${Math.round(185 * k)},${Math.round(235 * k)})`;
          ctx.fillText(glyph, gx * cw, gy * lh + lh / 2);
        }
      }

      // 3. The art's own characters (not its sky), dissolving into the sky near its edges.
      const lights = [];
      halo = [];
      const bulbs = [];
      for (let ay = 0; ay < rows; ay++) for (let x = 0; x < cols; x++) if (art.rows[ay][x] === " ") bulbs.push([x, ay]);
      for (let ay = 0; ay < rows; ay++) {
        const row = art.rows[ay];
        const py = (oy + ay) * lh + lh / 2;
        const vKeep = smooth((rows - 1 - ay) / FEATHER_Y);
        for (let x = 0; x < cols; x++) {
          const ch = row[x];
          const i = (ay * cols + x) * 4;
          if (isSky(ch, i, x, ay)) continue;
          const keep = smooth(Math.min(x, cols - 1 - x) / FEATHER_X) * vKeep;
          if (keep <= 0.02) continue;
          const px = (ox + x) * cw;
          const base = skyAt(px, py);
          const c = [0, 1, 2].map((j) => Math.round(base[j] + (colours[i + j] - base[j]) * keep));
          const rgb = `rgb(${c[0]},${c[1]},${c[2]})`;
          if (ch === " ") { lights.push([px, py]); continue; }
          // The photo's red glow around each light: the sky gets it with the red taken
          // out, and the overlay puts it back while the light is on (see pulse).
          let d = Infinity;
          for (const [bx, by] of bulbs) d = Math.min(d, Math.hypot(x - bx, (ay - by) * 2));
          const w = smooth((1 - d / HALO_R) * 2.5), red = c[0] - c[1];
          if (w > 0 && red > 12) {
            halo.push([px, py, ch, rgb]);
            const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
            // dim purple cells are red glow over the navy sky: fade them to the sky.
            // Anything else is steel (the crown, the lattice): keep it, minus the red cast.
            if (lum < 120 && c[2] > c[1] + 8) for (let j = 0; j < 3; j++) c[j] = Math.round(c[j] + (base[j] - c[j]) * w);
            else { const g = [lum * 1.04, lum, lum * 0.97]; for (let j = 0; j < 3; j++) c[j] = Math.round(c[j] + (g[j] - c[j]) * w); }
          }
          ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
          if (ch === "█") ctx.fillRect(px, py - lh / 2, cw + 0.5, lh + 0.5);   // solid steel / pole
          else ctx.fillText(ch, px, py);
        }
      }

      // 4. Blank cells are the brightest spots in the photo: the aviation lights.
      // The sky gets them as dark unlit bulbs; the overlay flashes them red (see pulse).
      ctx.fillStyle = "rgb(58,16,14)";
      for (const [px, py] of lights) ctx.fillText("█", px, py);
      lit = lights; litFs = fs; litDpr = dpr; litW = W; litH = H; litCw = cw; litLh = lh; litOx = ox; litOy = oy;
    };

    const pulse = (now) => {
      // only while the hero is on screen
      if (lit.length && window.scrollY < hero.offsetHeight) {
        const k = beacon(now);
        gctx.setTransform(litDpr, 0, 0, litDpr, 0, 0);
        gctx.clearRect(0, 0, litW, litH);
        gctx.textBaseline = "middle";
        gctx.globalAlpha = 1;

        // Now and then a meteor: an ASCII streak across the upper sky.
        if (!nextMeteor) nextMeteor = now + 2500 + Math.random() * 3000;
        if (now > nextMeteor) {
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

        if (k > 0.002) {
          gctx.font = `${litFs}px "JetBrains Mono", ui-monospace, monospace`;
          gctx.globalAlpha = k;
          gctx.shadowBlur = 0;
          for (const [px, py, ch, rgb] of halo) {
            gctx.fillStyle = rgb;
            if (ch === "█") gctx.fillRect(px, py - litLh / 2, litCw + 0.5, litLh + 0.5);
            else gctx.fillText(ch, px, py);
          }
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
      draw();
      requestAnimationFrame(pulse);
    });
    let t = 0;
    window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 100); });
  }

  // ---- The name, as block-shade ASCII ----
  // "Axel0n" is drawn in Satoshi Black on a hidden canvas, sampled on a character
  // grid and turned into the same shade characters as the tower (░▒▓█). Painted
  // white at the top fading to the tower's red at the bottom, with the 0 lit red
  // like its beacons, with a slash through the 0.
  const nameCanvas = document.getElementById("name-art");
  const nameEl = nameCanvas && nameCanvas.parentElement;
  if (nameCanvas && nameEl) {
    const TEXT = "Axel0n", ZERO_AT = 4;
    const SHADES = [" ", "░", "▒", "▓", "█"];
    const COLS = 96;                       // grid width of the whole word
    const nctx = nameCanvas.getContext("2d");
    let grid = null;                       // { cols, rows, cells: [{ x, y, ch, zero }] }

    const sample = () => {
      // Rasterise big, then measure ink per grid cell (cells are twice as tall as wide).
      const PX = 240;
      const c = document.createElement("canvas");
      const g = c.getContext("2d");
      g.font = `900 ${PX}px Satoshi, sans-serif`;
      const wAll = Math.ceil(g.measureText(TEXT).width);
      const x0 = g.measureText(TEXT.slice(0, ZERO_AT)).width;
      const x1 = g.measureText(TEXT.slice(0, ZERO_AT + 1)).width;
      const m = g.measureText(TEXT);
      const asc = Math.ceil(m.actualBoundingBoxAscent), desc = Math.ceil(m.actualBoundingBoxDescent);
      c.width = wAll + 8; c.height = asc + desc + 8;
      g.font = `900 ${PX}px Satoshi, sans-serif`;
      g.fillStyle = "#fff";
      g.textBaseline = "alphabetic";
      g.fillText(TEXT, 4, asc + 4);
      // A slash through the 0, like a programmer's zero.
      const z = g.measureText("0");
      const zh = z.actualBoundingBoxAscent;
      const zcx = 4 + (x0 + x1) / 2, zcy = asc + 4 - zh / 2;
      const dx = (x1 - x0) * 0.2, dy = zh * 0.33;
      g.strokeStyle = "#fff";
      g.lineWidth = PX * 0.085;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(zcx - dx, zcy + dy);
      g.lineTo(zcx + dx, zcy - dy);
      g.stroke();
      const data = g.getImageData(0, 0, c.width, c.height).data;

      const cell = c.width / COLS, cellH = cell * 2;
      const rowsN = Math.ceil(c.height / cellH);
      const cells = [];
      for (let y = 0; y < rowsN; y++) {
        for (let x = 0; x < COLS; x++) {
          let ink = 0, n = 0;
          for (let py = Math.floor(y * cellH); py < Math.min(c.height, (y + 1) * cellH); py += 2) {
            for (let px = Math.floor(x * cell); px < Math.min(c.width, (x + 1) * cell); px += 2) {
              ink += data[(py * c.width + px) * 4 + 3]; n++;
            }
          }
          const v = n ? ink / n / 255 : 0;
          const level = v > 0.82 ? 4 : v > 0.55 ? 3 : v > 0.3 ? 2 : v > 0.1 ? 1 : 0;
          if (!level) continue;
          const cx = (x + 0.5) * cell - 4;
          cells.push({ x, y, ch: SHADES[level], zero: cx >= x0 && cx < x1 });
        }
      }
      grid = { cols: COLS, rows: rowsN, cells };
    };

    // Each cell flickers through random glyphs, then locks; the sweep runs left to right
    // and the slashed 0 locks last, with a flash.
    const NOISE = "░▒▓█<>/\|=+*#%01";
    let t0 = 0, introDone = still;
    const lockAt = (c) => c.zero ? 1150 + c.y * 12 : (c.x / grid.cols) * 900 + hash01(c.x, c.y) * 350;
    const hash01 = (x, y) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };

    const paint = (now = performance.now()) => {
      if (!grid) return;
      const t = introDone ? Infinity : now - t0;
      const maxW = Math.min(nameEl.parentElement.clientWidth, 560);
      const fs = maxW / (grid.cols * 0.6);
      const cw = fs * 0.6, lh = fs * 1.2;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const w = grid.cols * cw, h = grid.rows * lh;
      if (nameCanvas.width !== Math.round(w * dpr)) {
        nameCanvas.style.width = `${w}px`;
        nameCanvas.style.height = `${h}px`;
        nameCanvas.width = Math.round(w * dpr);
        nameCanvas.height = Math.round(h * dpr);
      }
      nctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nctx.clearRect(0, 0, w, h);
      nctx.font = `${fs}px "JetBrains Mono", ui-monospace, monospace`;
      nctx.textBaseline = "middle";
      for (const cell of grid.cells) {
        const { x, y, zero } = cell;
        let ch = cell.ch;
        const at = t === Infinity ? 0 : lockAt(cell);
        if (t < at - 320) continue;                      // not reached yet
        if (t < at) {                                    // scrambling
          ch = NOISE[(Math.floor(t / 45) * 7 + x * 13 + y * 31) % NOISE.length];
          nctx.shadowBlur = 0;
          nctx.fillStyle = (x + y + Math.floor(t / 45)) % 5 ? "#5b2a26" : "#ff4a3d";
          nctx.fillText(ch, x * cw, y * lh + lh / 2);
          continue;
        }
        const flash = zero && t - at < 400 ? 1 - (t - at) / 400 : 0;
        const v = y / Math.max(1, grid.rows - 1);
        // white like the tower's steel, a little dimmer towards the bottom
        const r = zero ? 255 : 244 - v * 40, g = zero ? 70 + (1 - v) * 30 + flash * 150 : 241 - v * 42, b = zero ? 58 + (1 - v) * 20 + flash * 140 : 233 - v * 44;
        nctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
        if (zero) { nctx.shadowColor = "#ff4a3d"; nctx.shadowBlur = fs * (1.2 + 3 * flash); } else nctx.shadowBlur = 0;
        nctx.fillText(ch, x * cw, y * lh + lh / 2);
      }
      nctx.shadowBlur = 0;
    };

    const fontsReady = document.fonts
      ? Promise.all([
          document.fonts.load("900 100px Satoshi"),
          document.fonts.load('12px "JetBrains Mono"', "░▒▓█"),
        ]).catch(() => {})
      : Promise.resolve();
    fontsReady.then(() => {
      sample();
      t0 = performance.now();
      nameEl.classList.add("drawn");
      const loop = (now) => {
        if (now - t0 > 1700) introDone = true;
        paint(now);
        if (!introDone) requestAnimationFrame(loop);
      };
      if (still) paint(); else requestAnimationFrame(loop);
      let rt = 0;
      window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => paint(), 100); });
    });
  }

  // ---- cards fade in as they scroll into view, and each card's visual starts then ----
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // a bar of eighth-blocks, `f` of `w` cells, padded to `w`
  const bar = (f, w) => {
    const e = Math.round(Math.max(0, Math.min(1, f)) * w * 8);
    return ("█".repeat(e >> 3) + (e & 7 ? "▏▎▍▌▋▊▉"[(e & 7) - 1] : "")).padEnd(w);
  };
  // calls frame(t) with t from 0 to 1 over `ms`, then done(); reduced motion jumps to the end
  const play = (ms, frame, done) => {
    if (reduced) { frame(1); if (done) done(); return; }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      frame(t);
      if (t < 1) requestAnimationFrame(step); else if (done) done();
    };
    requestAnimationFrame(step);
  };
  // click to replay, once a run has finished
  const replayable = (el, run) => {
    const go = () => { el.classList.remove("done"); run(() => el.classList.add("done")); };
    el.addEventListener("click", () => { if (el.classList.contains("done")) go(); });
    go();
  };

  const VIZ = {
    // Implode: a race on the 190 MB corpus; bars fill at each tool's real encode speed.
    race(el) {
      const rows = [["zstd -19", 31.2, 110.8], ["zstd -22", 31.0, 350.5], ["implode", 28.0, 109.2]];
      const SPAN = 350.5, W = 22;
      replayable(el, (done) => play(7000, (t) => {
        const clock = t * SPAN;
        const lines = [`compressing 190 MB corpus   <i>${String(Math.round(clock)).padStart(3)} s</i>`, ""];
        for (const [name, size, time] of rows) {
          const p = Math.min(1, clock / time);
          const me = name === "implode";
          lines.push(`${name.padEnd(9)} <b class="bar${me ? "" : " dim"}">${bar(p * size / 31.2, W)}</b> ${(p * size).toFixed(1).padStart(4)} MB  ${
            p < 1 ? `${String(Math.round(clock)).padStart(3)} s` : `<i>${String(Math.round(time)).padStart(3)} s ✓</i>`}`);
        }
        lines.push("", t < 1 ? "" : `implode: <i>9.8% smaller, 3.2× faster</i> than -22  <u>↻</u>`);
        el.innerHTML = lines.join("\n");
      }, done));
    },

    // Voidex: the 100 test files, filled in one by one; red where Voidex won.
    waffle(el) {
      const WON = 89;
      replayable(el, (done) => play(2600, (t) => {
        const n = Math.round(t * 100);
        const lines = [];
        for (let r = 0; r < 10; r++) {
          let row = "";
          for (let c = 0; c < 10; c++) {
            const i = r * 10 + c;
            row += i >= n ? `<b class="bar dim">·</b> ` : i < WON ? `<b class="bar">■</b> ` : `<b class="bar dim">■</b> `;
          }
          const side = ["", `  <i>${String(Math.min(n, WON)).padStart(2)}</i> smaller`, "  than winrar", "",
            `  <b class="bar dim">■</b> winrar`, "  smaller or", "  equal", "", t < 1 ? "" : "  53.0 → <i>50.1 MB</i>", t < 1 ? "" : "  total  <u>↻</u>"][r];
          lines.push(row + side);
        }
        el.innerHTML = lines.join("\n");
      }, done));
    },

    // SEC: the same 5 GB recompression done two ways, looping.
    pipe(el) {
      const run = () => play(5000, (t) => {
        const gb = (t * 5).toFixed(1);
        const tick = Math.floor(t * 40);
        // the pool's four buffers fill and drain as the two threads trade them
        const pool = [0, 1, 2, 3].map((k) => (t < 1 && ((tick * 7 + k * 13) % 5) < 3 ? `<b class="bar">█</b>` : `<b class="bar dim">░</b>`)).join("");
        el.innerHTML = [
          `recompress 5 GB .tar.gz → .tar.zst  <i>${String(Math.round(t * 100)).padStart(3)}%</i>`,
          "",
          `                     temp written to disk`,
          `naive  gz ─▶ disk ─▶ zst  <b class="bar dim">${bar(t, 10)}</b> ${gb.padStart(3)} GB`,
          `sec    gz ─▶ ${pool} ─▶ zst  ${"".padEnd(10)}   <i>0 B</i>`,
          "",
          t < 1 ? "" : `<i>5 GB of writes skipped</i>`,
        ].join("\n");
      }, () => { if (!reduced) setTimeout(run, 2200); });
      run();
    },

    // Mapa: Slovakia appearing out of its 10 378 transmitter sites.
    map(el) {
      const ctx = el.getContext("2d");
      const colour = (name) => /Mobil/.test(name) ? "#6b6962" : /Rozhlas|TV/.test(name) ? "#ff4a3d" : "#7fb3d5";
      fetch("map-points.json").then((r) => r.json()).then((layers) => {
        const pts = [];
        for (const l of layers) for (const p of l.pts) pts.push([p[0], p[1], colour(l.name)]);
        // broadcast and other sites on top of the grey mobile mesh, each group in random order
        const rank = (c) => (c === "#6b6962" ? 0 : 1);
        pts.sort((a, b) => rank(a[2]) - rank(b[2]) || Math.sin(a[0] * 999 + a[1] * 7) - Math.sin(b[0] * 999 + b[1] * 7));
        const LON0 = 16.75, LON1 = 22.65, LAT0 = 47.65, LAT1 = 49.65, K = Math.cos(48.7 * Math.PI / 180);
        let drawn = 0, sx = 1, w = 0, h = 0;
        const setup = () => {
          const dpr = Math.min(window.devicePixelRatio || 1, 3);
          w = el.clientWidth; h = el.clientHeight;
          el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          sx = Math.min(w / ((LON1 - LON0) * K), h / (LAT1 - LAT0));
          drawn = 0;
        };
        const drawTo = (n) => {
          const ox = (w - (LON1 - LON0) * K * sx) / 2, oy = (h - (LAT1 - LAT0) * sx) / 2;
          for (; drawn < n; drawn++) {
            const [lon, lat, c] = pts[drawn];
            ctx.fillStyle = c;
            ctx.globalAlpha = c === "#6b6962" ? 0.7 : 1;
            const r = c === "#6b6962" ? 1 : 1.6;
            ctx.beginPath();
            ctx.arc(ox + (lon - LON0) * K * sx, oy + (LAT1 - lat) * sx, r, 0, 7);
            ctx.fill();
          }
        };
        setup();
        replayable(el, (done) => { setup(); play(3200, (t) => drawTo(Math.round(t * t * pts.length)), done); });
        let rt = 0;
        window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { setup(); drawTo(pts.length); }, 150); });
      }).catch(() => { /* the legend still says what's there */ });
    },

    // Keysnipe: chat scrolls, a key drops, it's gone in ~300 ms.
    chat(el) {
      const users = ["mira_pl", "deadpixel", "kubo07", "lennyx", "sk_gamer", "noxx", "patrik_cs", "zuzi", "hexa", "tomas_rx"];
      const says = ["gg", "lets goooo", "is the giveaway now?", "first time here", "KEKW", "that clutch tho", "W streamer",
        "o7", "key when", "lag?", "bro is cooking", "chat is fast today", "pog"];
      const keyChar = () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)];
      const key = () => [0, 1, 2].map(() => Array.from({ length: 5 }, keyChar).join("")).join("-");
      const pick = (a) => a[Math.floor(Math.random() * a.length)];
      const log = [];
      const show = () => { el.innerHTML = log.slice(-7).join("\n"); };
      const line = () => `<u>${pick(users).padEnd(10)}</u> ${pick(says)}`;
      if (reduced) {
        log.push(line(), line(), line(), line(), `<u>${"giveaway".padEnd(10)}</u> <b class="bar">${key()}</b>`, `<i>  ↳ redeemed on steam   ~300 ms ✓</i>`);
        show();
        return;
      }
      for (let i = 0; i < 6; i++) log.push(line());
      let n = 0;
      const next = () => {
        n++;
        if (n % 9 === 0) {
          log.push(`<u>${"giveaway".padEnd(10)}</u> <b class="bar">${key()}</b>`);
          show();
          setTimeout(() => { log.push(`<i>  ↳ redeemed on steam   ~300 ms ✓</i>`); show(); setTimeout(next, 2600); }, 300);
          return;
        }
        log.push(line());
        show();
        setTimeout(next, 350 + Math.random() * 650);
      };
      show();
      next();
    },
  };

  if ("IntersectionObserver" in window) {
    document.documentElement.classList.add("js");
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("in");
        io.unobserve(e.target);
        for (const v of e.target.querySelectorAll("[data-viz]")) VIZ[v.dataset.viz](v);
      }
    }, { threshold: 0.2 });
    for (const card of document.querySelectorAll(".card")) io.observe(card);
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
