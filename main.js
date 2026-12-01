(() => {
  "use strict";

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
          if (ch === " ") { lights.push([px, py, rgb]); continue; }
          ctx.fillStyle = rgb;
          if (ch === "█") ctx.fillRect(px, py - lh / 2, cw + 0.5, lh + 0.5);   // solid steel / pole
          else ctx.fillText(ch, px, py);
        }
      }

      // 4. Blank cells are the brightest spots in the photo: the aviation lights.
      ctx.shadowColor = RED;
      ctx.shadowBlur = fs * 2.5;
      for (const [px, py, rgb] of lights) {
        ctx.fillStyle = rgb;
        ctx.fillText("█", px, py);
      }
      ctx.shadowBlur = 0;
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

    const paint = () => {
      if (!grid) return;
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
      for (const { x, y, ch, zero } of grid.cells) {
        const t = y / Math.max(1, grid.rows - 1);
        // white like the tower's steel, a little dimmer towards the bottom
        const r = zero ? 255 : 244 - t * 40, g = zero ? 70 + (1 - t) * 30 : 241 - t * 42, b = zero ? 58 + (1 - t) * 20 : 233 - t * 44;
        nctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
        if (zero) { nctx.shadowColor = "#ff4a3d"; nctx.shadowBlur = fs * 1.2; } else nctx.shadowBlur = 0;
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
      paint();
      nameEl.classList.add("drawn");
      let rt = 0;
      window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(paint, 100); });
    });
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
