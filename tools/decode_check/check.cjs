/**
 * check.cjs - two claims of the client, checked in the installed Chrome (headless, real GPU):
 *
 *   node tools/decode_check/check.cjs [image ...]
 *
 * 1. web/src/lib/phaserBitmaps.ts: an image uploaded to WebGL from createImageBitmap is texel for texel
 *    the same image uploaded from an <img> with Phaser's flags (premultiplied, unflipped) - and how long
 *    texImage2D holds the main thread either way. Default images: a packed sheet as PNG and as WebP.
 * 2. web/src/lib/ui/pngEncode.ts: a painted canvas encoded to PNG in a worker decodes to the same pixels
 *    as its toDataURL.
 *
 * The page and the worker are served from this folder and web/src/lib/ui by a throwaway local server; the
 * images from web/public. Exits 1 when the PNG paths differ (a WebP's rounding is reported, not failed:
 * phaserBitmaps.ts says why it differs).
 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { launch } = require("../cdp/cdp.cjs");

const ROOT = path.resolve(__dirname, "../..");
const PUBLIC = path.join(ROOT, "web/public");
const images = process.argv.slice(2);
if (!images.length) images.push("/sprites/packed/gargoyle_front_idle.png", "/sprites/packed/gargoyle_front_idle.webp", "/sprites/packed/memfis_back_idle.png");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp" };
function serve() {
  return new Promise((ok) => {
    const s = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split("?")[0]);
      let file;
      if (u === "/page.html") file = path.join(__dirname, "page.html");
      else if (u === "/encoder.js") {
        // the worker as the game ships it, its types stripped (it has only one annotation per line)
        const src = fs.readFileSync(path.join(ROOT, "web/src/lib/ui/pngEncode.worker.ts"), "utf8")
          .replace(/^\/\/\/.*$/m, "").replace(/: MessageEvent<[^>]+>/, "").replace(/ as unknown as Worker/g, "").replace(/!\./g, ".");
        res.writeHead(200, { "content-type": "text/javascript" });
        return res.end(src);
      } else file = path.join(PUBLIC, u);
      if (!file.startsWith(PUBLIC) && !file.startsWith(__dirname)) { res.writeHead(403); return res.end(); }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
        res.end(data);
      });
    });
    s.listen(0, "127.0.0.1", () => ok(s));
  });
}

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const chrome = await launch({ width: 800, height: 600 });
  let bad = false;
  try {
    await chrome.goto(`${base}/page.html`);
    await chrome.waitFor("window.ready === true");
    for (const im of images) {
      const r = await chrome.eval(`textures(${JSON.stringify(im)})`);
      const same = r.differ === 0;
      if (!same && im.endsWith(".png")) bad = true;
      console.log(`${im} ${r.size.join("x")}: texImage2D <img> ${r.msImg} ms, bitmap ${r.msBitmap} ms; texels ${same ? "identical" : `${r.differ} of ${r.bytes} bytes differ, by at most ${r.max}`}`);
    }
    const e = await chrome.eval(`encode(${JSON.stringify(`${base}/encoder.js`)})`);
    if (e.differ) bad = true;
    console.log(`PNG in a worker vs toDataURL, ${e.size.join("x")}: ${e.differ ? `${e.differ} of ${e.bytes} bytes differ, by at most ${e.max}` : "pixels identical"}`);
  } finally {
    await chrome.close();
    server.close();
  }
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
