/**
 * dimcheck.cjs - is the coach's dim really PAINTED around its ring?
 * (`walk.cjs --dim-check`)
 *
 * A screenshot of a pointer step that shows no dim can mean two things: the
 * dim is not on the page where it should be (something stands above the
 * coach), or the capture missed it. This tells them apart on the page itself:
 * the same frame is captured twice, with the dim and with the dim hidden, and
 * a grid of points away from the ring, the bar and the arrow is compared. A
 * point the dim covers is clearly darker in the first capture; a point where
 * something stands above the coach is not. For every point that is not, the
 * element on top there is named - what covers the dim.
 *
 * Points that are black in both captures say nothing (a dim over black is
 * black) and are left out of the count - so the same points, and four in the
 * ring's own margin round the target, are also HIT-TESTED: the coach's
 * blockers cover everything but the target, so whatever the browser finds on
 * top there that is not the coach stands above it, dark or not, and takes
 * the press meant to be stopped (the item panel's SELL, 2026-10-19).
 */

/** Columns and rows of the grid of points. */
const GRID = { cols: 16, rows: 9 };
/** How far from the ring, the bar and the arrow a point must be, in px. */
const CLEAR = 24;
/** A point is dimmed when it is at most this fraction as bright with the dim. */
const DIMMED = 0.75;
/** Brightness (0-255) under which a point is too dark to tell. */
const DARK = 18;
/** The share of points that must be dimmed for a pointer to pass. */
const MIN_SHARE = 0.9;

/**
 * The points to compare, in client px, over `box` (the coach's own box: the
 * window, or the phone's stage) and away from `avoid` (rects grown by
 * `clear`). Self-contained - it also runs in the page. Exported for the test.
 */
function gridPoints(box, avoid, grid = GRID, clear = CLEAR) {
  const out = [];
  const w = box.r - box.l, h = box.b - box.t;
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const x = Math.round(box.l + ((c + 0.5) * w) / grid.cols);
      const y = Math.round(box.t + ((r + 0.5) * h) / grid.rows);
      const near = avoid.some((a) => a && x > a.l - clear && x < a.r + clear && y > a.t - clear && y < a.b + clear);
      if (!near) out.push({ x, y });
    }
  }
  return out;
}

/**
 * What the two captures say: per point its brightness with (`a`) and without
 * (`b`) the dim. Exported for the test.
 */
function judge(samples) {
  const seen = samples.filter((s) => !s.ring && s.b > DARK);
  const bare = seen.filter((s) => s.a > s.b * DIMMED);
  const share = seen.length ? (seen.length - bare.length) / seen.length : 1;
  const over = {};
  for (const s of bare) over[s.top] = (over[s.top] ?? 0) + 1;
  const above = {};
  for (const s of samples) if (s.above) above[`${s.above}${s.ring ? " (ring)" : ""}`] = (above[`${s.above}${s.ring ? " (ring)" : ""}`] ?? 0) + 1;
  return { points: seen.length, share, ok: share >= MIN_SHARE && Object.keys(above).length === 0, over, above };
}

/**
 * The page's side of the geometry, in ONE synchronous call: where the dim, the
 * bar and the arrow are, the points, and what is on top at each - the hit
 * test must see the page the points were taken from (a window still sliding
 * in moved its button onto a point 5 px outside it between two calls).
 */
const GEO = `((grid, clear) => {
  const rect = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
  const hole = rect(".coach .dim");
  if (!hole) return null;
  const box = rect(".coach") || { l: 0, t: 0, r: innerWidth, b: innerHeight };
  const pts = (${gridPoints.toString()})(box, [hole, rect(".coach .bar"), rect(".coach .arrow")], grid, clear);
  // the ring's margin: between the target's edge and the ring, 3 px inside the ring - on
  // each side the ring has room on; a ring cut off at the screen's edge has no margin there
  // (the coach clamps it), and that point would land on the target itself
  const mx = Math.round((hole.l + hole.r) / 2), my = Math.round((hole.t + hole.b) / 2);
  if (hole.t > box.t + 1) pts.push({ x: mx, y: Math.ceil(hole.t) + 3, ring: true });
  if (hole.b < box.b - 1) pts.push({ x: mx, y: Math.floor(hole.b) - 3, ring: true });
  if (hole.l > box.l + 1) pts.push({ x: Math.ceil(hole.l) + 3, y: my, ring: true });
  if (hole.r < box.r - 1) pts.push({ x: Math.floor(hole.r) - 3, y: my, ring: true });
  const label = (e) => e.tagName.toLowerCase() + (e.classList.length ? "." + [...e.classList].slice(0, 2).join(".") : "");
  for (const p of pts) { const e = document.elementFromPoint(p.x, p.y); p.above = e && !e.closest(".coach") ? label(e) : null; }
  return { pts, hole, box };
})`;

/** The page's side of the comparison: decode both captures, sample the points. */
const SAMPLE = `async (a, b, pts) => {
  const load = (d) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = "data:image/png;base64," + d; });
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  const px = (img) => { const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0); return g; };
  const ga = px(ia), gb = px(ib);
  // a capture is in device px: on a phone the page's 1920-wide layout is drawn into the screen's own width
  const sx = ia.width / innerWidth, sy = ia.height / innerHeight;
  const lum = (g, cx, cy) => { const x = Math.round(cx * sx), y = Math.round(cy * sy); const d = g.getImageData(x - 2, y - 2, 5, 5).data; let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; return s / (d.length / 4); };
  const name = (x, y) => { const e = document.elementsFromPoint(x, y).find((el) => !el.closest(".coach"));
    return e ? e.tagName.toLowerCase() + (e.classList.length ? "." + [...e.classList].slice(0, 2).join(".") : "") : "-"; };
  return pts.map((p) => ({ x: p.x, y: p.y, ring: !!p.ring, a: p.ring ? 0 : lum(ga, p.x, p.y), b: p.ring ? 0 : lum(gb, p.x, p.y), top: name(p.x, p.y), above: p.above }));
}`;

/**
 * Check the dim of the pointer on screen now. Resolves null when no dim is
 * drawn (a marked step, or the step is between pointers), else judge()'s
 * verdict.
 */
async function dimCheck(chrome) {
  const geo = await chrome.eval(`${GEO}(${JSON.stringify(GRID)}, ${CLEAR})`);
  if (!geo) return null;
  const { pts } = geo;
  const shot = async () => (await chrome.send("Page.captureScreenshot", { format: "png" })).data;
  const frames = `new Promise((ok) => { let n = 0; const t = setTimeout(ok, 150); const f = () => (++n >= 2 ? (clearTimeout(t), ok()) : requestAnimationFrame(f)); requestAnimationFrame(f); })`;
  const a = await shot();
  await chrome.eval(`(document.querySelector(".coach .dim").style.visibility = "hidden", ${frames})`);
  const b = await shot();
  await chrome.eval(`(() => { const d = document.querySelector(".coach .dim"); if (d) d.style.visibility = ""; })()`);
  const samples = await chrome.eval(`(${SAMPLE})(${JSON.stringify(a)}, ${JSON.stringify(b)}, ${JSON.stringify(pts)})`);
  const r = (x) => Math.round(x);
  return { ...judge(samples), where: samples.filter((p) => p.above).map((p) => `${p.above} at ${r(p.x)},${r(p.y)}`),
    hole: `${r(geo.hole.l)},${r(geo.hole.t)}-${r(geo.hole.r)},${r(geo.hole.b)}`, box: `${r(geo.box.l)},${r(geo.box.t)}-${r(geo.box.r)},${r(geo.box.b)}` };
}

/** One line for the walk's log. */
function dimLine(v) {
  const over = Object.entries(v.over).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} x${n}`).join(", ");
  const above = Object.entries(v.above ?? {}).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} x${n}`).join(", ");
  return `dim ${Math.round(v.share * 100)}% of ${v.points} points${over ? ` - not dimmed over ${over}` : ""}`
    + `${above ? ` - ABOVE THE COACH: ${above} (${(v.where ?? []).join("; ")}; ring ${v.hole} in ${v.box})` : ""}`;
}

module.exports = { dimCheck, dimLine, gridPoints, judge, GRID, CLEAR, DIMMED, DARK, MIN_SHARE };
