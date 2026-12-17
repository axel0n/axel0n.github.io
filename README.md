# axel0n.me

Personal site. Plain HTML/CSS/JS, hosted on Vercel at https://axel0n.me.

- `index.html` content
- `styles.css` layout and type
- `art.js` the radio tower ASCII art, characters unchanged, cropped to the tower
- `art-colors.png` one pixel per character, the colour of that spot in the original photo
- `main.js` draws the sky in layers: sky field (and the sun), aurora or clouds, stars + hills + tower, then the blinking lights and meteors
- The ☀/☾ button switches night and sunrise (`<html data-theme>`, remembered in localStorage; colours in `styles.css`)
- "Tune into my work": each `.card` is a station on the dial; a new card needs a frequency in the `stations` list in `main.js`
- `map-points.json` is built from the mapa-vysielacov data; `implode-bench.json` from `docs/assets/bench.json` in the implode repo (file, bytes, then bytes and seconds for implode and for zstd -22)
- `main.js` writes the name "Axel0n" in the source code of `drawAurora` (read at runtime), shaded by a slowly moving light
- Small labels and numbers are in Allo (OFL, see `fonts/Allo-OFL.txt`)
- Text is set in Satoshi (Fontshare); `fonts/` has JetBrains Mono for the ASCII and charts (OFL, see `fonts/OFL.txt`)
