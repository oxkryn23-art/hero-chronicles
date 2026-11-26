/**
 * perf.cjs - how smoothly the game runs while the tutorial is walked
 * (`walk.cjs --perf FILE`), step by step, and what a returning player's
 * reload costs.
 *
 * The page records, from its first line of script (RECORDER):
 *  - every main-thread frame that came late: requestAnimationFrame beats more
 *    than 34 ms apart (one dropped frame at 60 Hz or worse), with the beat
 *    count, so a step's share of late frames can be read;
 *  - every long task (PerformanceObserver "longtask", 50 ms and over);
 *  - every resource the page fetched (Resource Timing, the buffer raised so
 *    nothing is dropped): its URL, bytes over the wire (`transferSize`, 0 when
 *    the browser's cache answered), body size, start and duration;
 *  - when the boot's loading cover went (`app:ready`): the first moment after
 *    the cover has shown that no `.loading` is on the page and the app's
 *    screen is - the player can press something.
 * The walk marks each tutorial step as it comes (`performance.mark("step:<id>")`),
 * and `summarize` cuts the record at those marks: per step the frames, the long
 * tasks, the requests and the bytes, and every URL that was fetched over the
 * wire more than once in the same document (a cache that did not hold).
 *
 * The record lives in `window.__perf` and dies with the document, so the walk
 * reads it (`collect`) before a reload and at the end.
 */

/** Put on every document the walk loads. */
const RECORDER = `(() => {
  const P = window.__perf = { origin: performance.timeOrigin, beats: 0, late: [], long: [], ready: null, coverSeen: false };
  try { performance.setResourceTimingBufferSize(100000); } catch {}
  let last = 0;
  const tick = (t) => {
    if (last) { P.beats++; const d = t - last; if (d > 34) P.late.push([Math.round(last), Math.round(d)]); }
    last = t; requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) P.long.push([Math.round(e.startTime), Math.round(e.duration)]); })
    .observe({ type: "longtask", buffered: true }); } catch {}
  P.covers = [];
  let covered = false;
  const look = () => {
    const cover = !!document.querySelector(".loading, #boot-splash");
    if (cover !== covered) { covered = cover; P.covers.push([Math.round(performance.now()), cover ? "up" : "gone"]); }
    if (P.ready !== null) return;
    if (cover) { P.coverSeen = true; return; }
    if (P.coverSeen && document.querySelector("#app > *, body > div > *")) { P.ready = Math.round(performance.now()); performance.mark("app:ready"); }
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true });
})();`;

/** Everything the page recorded, as plain data. */
const COLLECT = `JSON.stringify({
  origin: window.__perf ? window.__perf.origin : performance.timeOrigin,
  beats: window.__perf ? window.__perf.beats : 0,
  late: window.__perf ? window.__perf.late : [],
  long: window.__perf ? window.__perf.long : [],
  ready: window.__perf ? window.__perf.ready : null,
  covers: window.__perf ? window.__perf.covers : [],
  marks: performance.getEntriesByType("mark").filter((m) => /^step:|^app:/.test(m.name)).map((m) => [m.name, Math.round(m.startTime)]),
  nav: (() => { const n = performance.getEntriesByType("navigation")[0]; return n ? { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), transfer: n.transferSize } : null; })(),
  fcp: (() => { const p = performance.getEntriesByName("first-contentful-paint")[0]; return p ? Math.round(p.startTime) : null; })(),
  res: performance.getEntriesByType("resource").map((r) => [r.name.replace(location.origin, ""), r.transferSize, r.encodedBodySize, Math.round(r.startTime), Math.round(r.duration), r.initiatorType]),
})`;

async function mark(chrome, name) {
  await chrome.eval(`performance.mark(${JSON.stringify(name)})`).catch(() => {});
}

async function collect(chrome, label) {
  const raw = await chrome.eval(COLLECT).catch(() => null);
  return raw ? { label, ...JSON.parse(raw) } : null;
}

const round = (n) => Math.round(n);
const kb = (b) => Math.round(b / 1024);

/** Cut one document's record into segments at its marks; `[0, first mark)` is "load". */
function segments(doc) {
  const cuts = [["load", 0], ...doc.marks.filter(([n]) => n.startsWith("step:")).map(([n, t]) => [n.slice(5), t])];
  const out = [];
  for (let i = 0; i < cuts.length; i++) {
    const [name, from] = cuts[i];
    const to = i + 1 < cuts.length ? cuts[i + 1][1] : Infinity;
    const inSeg = (t) => t >= from && t < to;
    const late = doc.late.filter(([t]) => inSeg(t));
    const long = doc.long.filter(([t]) => inSeg(t));
    const res = doc.res.filter((r) => inSeg(r[3]));
    out.push({
      doc: doc.label, step: name,
      worstFrame: late.reduce((m, [, d]) => Math.max(m, d), 0),
      over50: late.filter(([, d]) => d > 50).length,
      over100: late.filter(([, d]) => d > 100).length,
      longTasks100: long.filter(([, d]) => d >= 100).length,
      longestTask: long.reduce((m, [, d]) => Math.max(m, d), 0),
      requests: res.length,
      wireKB: kb(res.reduce((s, r) => s + r[1], 0)),
      bodyKB: kb(res.reduce((s, r) => s + r[2], 0)),
      topLate: late.sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, d]) => `${d}@${round(t - from)}`),
    });
  }
  return out;
}

/** URLs fetched over the wire (not from cache) more than once in one document, API calls left out. */
function duplicates(doc) {
  const n = new Map();
  for (const r of doc.res) {
    if (r[0].startsWith("/api/") || r[1] === 0) continue;
    n.set(r[0], (n.get(r[0]) || 0) + 1);
  }
  return [...n].filter(([, c]) => c > 1).map(([u, c]) => `${c}x ${u}`);
}

/**
 * Every API call a document made, as "<path> @<start ms>" in the order they started (the query left
 * out) - so a route asked twice can be told from a poll's next beat.
 */
function apiCalls(doc) {
  return doc.res.filter((r) => r[0].startsWith("/api/")).sort((a, b) => a[3] - b[3]).map((r) => `${r[0].split("?")[0]} @${r[3]}`);
}

/** The largest files a document fetched over the wire. */
function heaviest(doc, k = 12) {
  return doc.res.filter((r) => r[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, k).map((r) => `${kb(r[1])} KB ${r[0]}`);
}

function summarize(docs) {
  const all = docs.filter(Boolean);
  return {
    docs: all.map((d) => ({
      label: d.label, ready: d.ready, fcp: d.fcp, nav: d.nav, covers: d.covers,
      requests: d.res.length, wireKB: kb(d.res.reduce((s, r) => s + r[1], 0)),
      fromCache: d.res.filter((r) => r[1] === 0).length,
      apiCalls: d.res.filter((r) => r[0].startsWith("/api/")).length,
      longTasks100: d.long.filter(([, x]) => x >= 100).length,
      longTaskMs: d.long.reduce((s, [, x]) => s + x, 0),
      duplicates: duplicates(d), heaviest: heaviest(d), api: apiCalls(d),
    })),
    steps: all.flatMap(segments),
  };
}

function table(sum) {
  const lines = [];
  for (const d of sum.docs) {
    lines.push(`${d.label}: ready ${d.ready ?? "-"} ms (loading cover ${(d.covers || []).map(([t, s]) => `${s}@${t}`).join(" ")}), FCP ${d.fcp ?? "-"} ms, ${d.requests} requests (${d.fromCache} from cache, ${d.apiCalls} API), ${d.wireKB} KB over the wire, long tasks >=100 ms: ${d.longTasks100} (all long tasks ${d.longTaskMs} ms)`);
    if (d.duplicates.length) lines.push(`  fetched again: ${d.duplicates.slice(0, 10).join(", ")}`);
  }
  lines.push("step | worst frame | >50 | >100 | long>=100 | longest task | req | wire KB | top late (ms@ms into step)");
  for (const s of sum.steps) {
    lines.push(`${s.doc}/${s.step} | ${s.worstFrame} | ${s.over50} | ${s.over100} | ${s.longTasks100} | ${s.longestTask} | ${s.requests} | ${s.wireKB} | ${s.topLate.join(" ")}`);
  }
  return lines.join("\n");
}

module.exports = { RECORDER, mark, collect, summarize, table, segments, duplicates, apiCalls };
