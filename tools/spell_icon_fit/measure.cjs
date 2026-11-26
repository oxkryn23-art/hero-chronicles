/**
 * measure.cjs - the lit square of every spell icon (web/public/skills/<kit>/<spell>.png):
 * where the art lies on its file's black, as percent of the file. SpellIconArt and
 * paintSpellIcon blow each file up so that this square fills the tile
 * (web/src/lib/spellIconFit.ts): the art stops 4-10 % short of its file's edge, and
 * no two by as much.
 *
 *   node tools/spell_icon_fit/measure.cjs        prints the table for spellIconFit.ts
 *
 * A new icon: run it, paste the rows. spellIconFit.test.ts reads the files again.
 */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

/** A pixel this bright (0-255) is art; below it is the file's black and its noise. */
const LIT = 28;

/** { width, height, lum(x, y) } of an 8-bit non-interlaced RGB or RGBA PNG. */
function decodePng(buf) {
  let p = 8, width = 0, height = 0, colour = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("latin1", p + 4, p + 8), at = p + 8;
    if (type === "IHDR") {
      width = buf.readUInt32BE(at); height = buf.readUInt32BE(at + 4); colour = buf[at + 9];
      if (buf[at + 8] !== 8 || (colour !== 2 && colour !== 6) || buf[at + 12] !== 0) throw new Error("only 8-bit non-interlaced RGB or RGBA");
    } else if (type === "IDAT") idat.push(buf.subarray(at, at + len));
    p = at + len + 4;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const ch = colour === 6 ? 4 : 3, stride = width * ch;
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], from = y * (stride + 1) + 1, to = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? px[to + i - ch] : 0, b = y ? px[to + i - stride] : 0, c = i >= ch && y ? px[to + i - stride - ch] : 0;
      let v = raw[from + i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[to + i] = v & 255;
    }
  }
  return { width, height, lum: (x, y) => { const i = y * stride + x * ch; return 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; } };
}

/** [centre x, centre y, side] of the file's lit square, in percent of the file, one decimal. */
function litSquare(file) {
  const { width, height, lum } = decodePng(fs.readFileSync(file));
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (lum(x, y) > LIT) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return [50, 50, 100];
  const r = (v) => Math.round(v * 10) / 10;
  return [r(((x0 + x1 + 1) / 2 / width) * 100), r(((y0 + y1 + 1) / 2 / height) * 100), r((Math.max(x1 - x0 + 1, y1 - y0 + 1) / width) * 100)];
}

/** Every icon under `root`, as { "<kit>/<spell>": [cx, cy, side] }. */
function measureAll(root) {
  const out = {};
  for (const kit of fs.readdirSync(root).sort()) {
    const dir = path.join(root, kit);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir).sort()) if (f.endsWith(".png")) out[`${kit}/${f.slice(0, -4)}`] = litSquare(path.join(dir, f));
  }
  return out;
}

if (require.main === module) {
  const all = measureAll(path.join(__dirname, "..", "..", "web", "public", "skills"));
  for (const [k, v] of Object.entries(all)) console.log(`  "${k}": [${v.join(", ")}],`);
}
module.exports = { measureAll, litSquare, decodePng, LIT };
