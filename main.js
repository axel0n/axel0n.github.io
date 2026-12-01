(() => {
  "use strict";

  // ---- The night sky: the ASCII tower, with its sky continued across the whole page ----
  // Everything is drawn on one canvas behind the page (greyscale anti-aliasing, so
  // tiny shade characters don't get ClearType's coloured fringes). The art sits in
  // #art-slot; to its left and right each row's sky carries on in the art's own
  // edge colour with extra stars, the art's edges (and the bottom of the tower)
  // dissolve into that sky, and the whole canvas fades into the page going down.
  const art = window.ART;
  const sky = document.getElementById("sky");
  const slot = document.getElementById("art-slot");
  const hero = document.querySelector(".hero");
  if (art && sky && slot && hero) {
    const ctx = sky.getContext("2d");
    const rows = art.rows.length, cols = art.cols;
    const LINE = 1.2, ADV = 0.6;          // line height and glyph advance, in em
    const RED = "#ff4a3d";
    const FEATHER_X = 40, FEATHER_Y = 48; // columns / rows over which the art blends into the sky
    const smooth = (v) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
    let colours = null;                   // one RGBA per character, from art-colors.png
    let leftEdge = [], rightEdge = [];    // average sky colour at each row's left/right edge

    const hash = (x, y) => {
      let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };

    const edgeColours = () => {
      const avg = (y, x0, x1, fallback) => {
        let r = 0, g = 0, b = 0, n = 0;
        for (let x = x0; x < x1; x++) {
          if (art.rows[y][x] !== "█") continue;
          const i = (y * cols + x) * 4;
          r += colours[i]; g += colours[i + 1]; b += colours[i + 2]; n++;
        }
        return n ? [r / n, g / n, b / n] : fallback;
      };
      let l = [8, 12, 24], r = [8, 12, 24];
      for (let y = 0; y < rows; y++) {
        l = avg(y, 0, 12, l);
        r = avg(y, cols - 12, cols, r);
        leftEdge.push(l);
        rightEdge.push(r);
      }
    };
    const css = (c, k = 1) => `rgb(${Math.round(c[0] * k)},${Math.round(c[1] * k)},${Math.round(c[2] * k)})`;

    const draw = () => {
      if (!colours) return;
      const mobile = window.innerWidth <= 820;
      const maxH = window.innerHeight * (mobile ? 0.55 : 0.94);
      const maxW = window.innerWidth * (mobile ? 0.92 : 0.55);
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
      ctx.font = `${fs}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textBaseline = "middle";



      const artL = ox * cw, artR = (ox + cols) * cw;
      const lights = [];

      for (let gy = 0; gy < GH; gy++) {
        const ay = gy - oy;                                    // row inside the art
        const cy = gy * lh + lh / 2;
        const top = gy * lh, hgt = lh + 0.5;            // full cell, no gaps between rows
        const inArt = ay >= 0 && ay < rows;

        // Sky on either side of the art (or across the full width above/below it),
        // a touch darker towards the edges of the screen.
        // Below the art the sky keeps the colour of the art's last row (no jump).
        const er = ay < 0 ? 0 : Math.min(ay, rows - 1);
        const lc = leftEdge[er], rc = rightEdge[er];
        // Darken gently with distance from the art, measured in pixels, so a narrow
        // strip at the screen edge doesn't turn into a dark band.
        const kl = 1 - 0.3 * Math.min(1, artL / 700), kr = 1 - 0.3 * Math.min(1, (W - artR) / 700);
        const gl = ctx.createLinearGradient(0, 0, Math.max(1, artL), 0);
        gl.addColorStop(0, css(lc, kl)); gl.addColorStop(1, css(lc));
        const gr = ctx.createLinearGradient(artR, 0, W, 0);
        gr.addColorStop(0, css(rc)); gr.addColorStop(1, css(rc, kr));
        if (inArt) {
          ctx.fillStyle = gl; ctx.fillRect(0, top, artL, hgt);
          ctx.fillStyle = gr; ctx.fillRect(artR, top, W - artR, hgt);
        } else {
          const full = ctx.createLinearGradient(0, 0, W, 0);
          full.addColorStop(0, css(lc, kl)); full.addColorStop(Math.max(0, artL / W), css(lc));
          full.addColorStop(Math.min(1, artR / W), css(rc)); full.addColorStop(1, css(rc, kr));
          ctx.fillStyle = full; ctx.fillRect(0, top, W, hgt);
        }

        // A few extra stars in the extended sky, mostly faint.
        for (let gx = 0; gx < GW; gx++) {
          if (inArt && gx >= ox && gx < ox + cols) continue;
          if (hash(gx, gy) > 0.0032) continue;
          const tw = hash(gy, gx);
          const glyph = tw < 0.7 ? "░" : tw < 0.93 ? "▒" : "▓";
          const k = 0.5 + hash(gx + 7, gy) * 0.5;
          ctx.fillStyle = `rgb(${Math.round(150 * k)},${Math.round(185 * k)},${Math.round(235 * k)})`;
          ctx.fillText(glyph, gx * cw, cy);
        }

        // The art itself, inside the slot.
        if (!inArt) continue;
        const row = art.rows[ay];
        // How much of the art's own colour to keep: fades out towards its left, right
        // and bottom edges, so the sky and the tower dissolve into the surrounding sky.
        const vKeep = smooth((rows - 1 - ay) / FEATHER_Y);
        for (let x = 0; x < cols; x++) {
          const ch = row[x];
          const i = (ay * cols + x) * 4;
          const t = x / (cols - 1);
          const base = [lc[0] + (rc[0] - lc[0]) * t, lc[1] + (rc[1] - lc[1]) * t, lc[2] + (rc[2] - lc[2]) * t];
          const hKeep = smooth(Math.min(x, cols - 1 - x) / FEATHER_X);
          const keep = hKeep * vKeep;
          const c = [0, 1, 2].map((j) => Math.round(base[j] + (colours[i + j] - base[j]) * keep));
          const rgb = `rgb(${c[0]},${c[1]},${c[2]})`;
          if (ch === " ") { lights.push([ox + x, gy, rgb]); continue; }
          // Plain sky is filled as a solid cell so it matches the extended sky exactly.
          // Dark shaded cells (the soft halo in the file) get the same treatment at a
          // slightly lower brightness, so the halo stays but without a jagged edge.
          const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
          if (ch === "█") {
            ctx.fillStyle = rgb;
            ctx.fillRect((ox + x) * cw, top, cw + 0.5, hgt);
          } else if (ch === "▓" && lum < 70) {
            ctx.fillStyle = `rgb(${Math.round(c[0] * 0.9)},${Math.round(c[1] * 0.9)},${Math.round(c[2] * 0.9)})`;
            ctx.fillRect((ox + x) * cw, top, cw + 0.5, hgt);
          } else {
            ctx.fillStyle = rgb;
            ctx.fillText(ch, (ox + x) * cw, cy);
          }
        }
      }

      // Blank cells are the brightest spots in the photo: the aviation lights.
      ctx.shadowColor = RED;
      ctx.shadowBlur = fs * 2.5;
      for (const [x, y, rgb] of lights) {
        ctx.fillStyle = rgb;
        ctx.fillText("█", x * cw, y * lh + lh / 2);
      }
      ctx.shadowBlur = 0;
    };

    const img = new Image();
    const fontReady = document.fonts && document.fonts.load
      ? document.fonts.load('12px "JetBrains Mono"', "░▒▓█").catch(() => {})
      : Promise.resolve();
    const imgReady = new Promise((res) => { img.onload = res; img.onerror = res; });
    img.src = "art-colors.png?v=1";
    Promise.all([fontReady, imgReady]).then(() => {
      if (!img.naturalWidth) return;
      const off = document.createElement("canvas");
      off.width = cols; off.height = rows;
      const octx = off.getContext("2d");
      octx.drawImage(img, 0, 0);
      colours = octx.getImageData(0, 0, cols, rows).data;
      edgeColours();
      draw();
    });
    let t = 0;
    window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(draw, 100); });
  }

  // ---- The name, as block-shade ASCII ----
  // "Axel0n" is drawn in Satoshi Black on a hidden canvas, sampled on a character
  // grid and turned into the same shade characters as the tower (░▒▓█). Painted
  // white at the top fading to the tower's red at the bottom, with the 0 lit red
  // like its beacons, and a highlight that sweeps across every few seconds.
  const nameCanvas = document.getElementById("name-art");
  const nameEl = nameCanvas && nameCanvas.parentElement;
  if (nameCanvas && nameEl) {
    const TEXT = "Axel0n", ZERO_AT = 4;
    const SHADES = [" ", "░", "▒", "▓", "█"];
    const COLS = 96;                       // grid width of the whole word
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const nctx = nameCanvas.getContext("2d");
    let grid = null;                       // { cols, rows, cells: [{ x, y, ch, zero }] }
    let sweep = -1, raf = 0;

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
        let r = 244 - t * 40, g = 241 - t * 42, b = 233 - t * 44;
        if (zero) { r = 255; g = 70 + (1 - t) * 30; b = 58 + (1 - t) * 20; }
        // the sweeping highlight
        if (sweep >= 0) {
          const d = Math.abs(x - y * 0.6 - sweep);
          const k = Math.max(0, 1 - d / 7) * 0.9;
          r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k;
        }
        nctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
        if (zero) { nctx.shadowColor = "#ff4a3d"; nctx.shadowBlur = fs * 1.2; } else nctx.shadowBlur = 0;
        nctx.fillText(ch, x * cw, y * lh + lh / 2);
      }
      nctx.shadowBlur = 0;
    };

    const runSweep = () => {
      if (reduce || document.hidden) return;
      const start = performance.now(), dur = 1600, from = -16, to = COLS + 16;
      const step = (now) => {
        const p = Math.min(1, (now - start) / dur);
        sweep = from + (to - from) * p;
        paint();
        if (p < 1) raf = requestAnimationFrame(step);
        else { sweep = -1; paint(); }
      };
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(step);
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
      setTimeout(runSweep, 900);
      setInterval(runSweep, 7000);
      nameEl.addEventListener("pointerenter", runSweep);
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
