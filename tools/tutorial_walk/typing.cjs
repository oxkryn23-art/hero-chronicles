/**
 * typing.cjs - how smoothly the tutorial's conversation types its lines
 * (Dialogue.svelte), measured in the page a walk plays: `walk.cjs --typing FILE`.
 *
 * RECORDER runs in every document the walk loads (before the app). On every
 * animation frame it reads how many characters of the line on screen are
 * shown - what the player could see on that frame - and the box's top edge,
 * and keeps the frame's time. It also keeps the main thread's long tasks
 * (PerformanceObserver "longtask"). The walk waits for a line to finish
 * typing before it taps on, so every line is typed out on its own.
 *
 * `summarize` turns that into numbers per line and for the run:
 *   lag      how much later than its own rhythm the line finished
 *            (typewriter.ts: CHAR_MS a character, a beat after , and .).
 *   stall    the worst wait for the next character beyond what the rhythm
 *            asks at that point: what reads as the typing catching.
 *   burst    the most characters one frame added.
 *   jumps    how often the box moved while the line typed: a line growing
 *            by one row pushes a bottom-anchored box up.
 *   frame    the longest frame while a line typed.
 *
 * The rhythm is repeated here rather than imported (this is CommonJS, the
 * client is TypeScript); tests/tools/tutorialWalk.test.ts holds it against
 * web/src/lib/typewriter.ts.
 */

const CHAR_MS = 12;
const PAUSE_COMMA_MS = 90;
const PAUSE_STOP_MS = 180;
/** typewriter.ts's delayAfter. */
function delayAfter(ch) {
  if (ch === "." || ch === "!" || ch === "?" || ch === "…") return CHAR_MS + PAUSE_STOP_MS;
  if (ch === "," || ch === ";" || ch === ":") return CHAR_MS + PAUSE_COMMA_MS;
  return CHAR_MS;
}
/** When the line's `n`th character (1-based) is due, from the line's start, by its own rhythm. */
function dueAt(text, n) {
  if (n <= 0) return 0;
  let t = CHAR_MS;
  for (let i = 0; i < n - 1; i++) t += delayAfter(text[i]);
  return t;
}

/** The page side. A string, evaluated before the app in every document. */
const RECORDER = String.raw`(() => {
  if (window.__typing) return;
  const rec = { lines: [], longtasks: [] };
  window.__typing = rec;
  let cur = null, lastN = -1, lastFrame = 0;
  const shownText = (p) => {
    // what is SHOWN: everything in the paragraph but the caret and, for a
    // typewriter that lays the whole line out at once, the hidden rest
    let t = p.textContent.replace("▼", "");
    const rest = p.querySelector(".rest");
    if (rest) t = t.slice(0, t.length - rest.textContent.length);
    return t;
  };
  const frame = (now) => {
    const p = document.querySelector(".dlg .text p");
    if (!p) { cur = null; lastN = -1; }
    else {
      const text = shownText(p);
      const n = text.length;
      const box = document.querySelector(".dlg .box");
      const top = box ? Math.round(box.getBoundingClientRect().top) : 0;
      if (!cur || n < lastN) {
        cur = { start: now, frames: [], text: "" };
        rec.lines.push(cur);
      }
      // every frame while it types (its length is the frame's), then only changes
      if (n !== lastN || top !== cur.lastTop || !cur.done) cur.frames.push([Math.round(now * 10) / 10, n, top, Math.round(now - lastFrame)]);
      cur.lastTop = top;
      cur.text = text;
      // the caret shows once the line is typed out; one laid out ahead of time waits as .pending
      cur.done = !!p.querySelector(".caret:not(.pending)");
      lastN = n;
    }
    lastFrame = now;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (document.querySelector(".dlg .text p")) rec.longtasks.push([Math.round(e.startTime), Math.round(e.duration)]);
      }
    }).observe({ type: "longtask", buffered: true });
  } catch { /* no long-task timing in this browser */ }
})();`;

/**
 * One line's numbers, from its frames ([time, shown, boxTop, frameMs]).
 * Null for a line that never typed past its first character (a tap, a
 * dialogue that left at once).
 */
function lineSummary(line) {
  const f = line.frames;
  const text = line.text;
  if (!f.length || text.length < 2 || !line.done) return null;
  const start = line.start;
  let stall = 0, burst = 0, frame = 0, jumps = 0;
  let prev = null;
  for (const [t, n, top, ms] of f) {
    if (n > 0 && n < text.length) frame = Math.max(frame, ms);
    if (prev) {
      if (n > prev.n) {
        burst = Math.max(burst, n - prev.n);
        // waited from the last new character to this one, against the rhythm's own gap
        const asked = dueAt(text, n) - dueAt(text, prev.n);
        stall = Math.max(stall, t - prev.t - asked);
      }
      if (top !== prev.top && prev.n > 0) jumps += 1;
    }
    if (!prev || n !== prev.n) prev = { t, n, top };
    else prev.top = top;
  }
  const last = f.findLast((x) => x[1] === text.length) ?? f[f.length - 1];
  const took = last[0] - start;
  const due = dueAt(text, text.length);
  return { chars: text.length, due: Math.round(due), took: Math.round(took), lag: Math.round(took - due), stall: Math.round(stall), burst, jumps, frame };
}

const pct = (xs, p) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))];
};

/** The run's numbers, from `window.__typing` of every page it loaded. */
function summarize(recs) {
  const lines = recs.flatMap((r) => r.lines.map(lineSummary)).filter(Boolean);
  const longtasks = recs.flatMap((r) => r.longtasks);
  return {
    lines: lines.length,
    lagMedian: pct(lines.map((l) => l.lag), 0.5),
    lagMax: Math.max(0, ...lines.map((l) => l.lag)),
    lagRatioMedian: Math.round(pct(lines.map((l) => l.took / l.due), 0.5) * 100) / 100,
    stallMedian: pct(lines.map((l) => l.stall), 0.5),
    stallP90: pct(lines.map((l) => l.stall), 0.9),
    stallMax: Math.max(0, ...lines.map((l) => l.stall)),
    burstMax: Math.max(0, ...lines.map((l) => l.burst)),
    jumps: lines.reduce((n, l) => n + l.jumps, 0),
    linesThatJumped: lines.filter((l) => l.jumps > 0).length,
    frameMax: Math.max(0, ...lines.map((l) => l.frame)),
    longtasks: longtasks.length,
    longtaskMs: longtasks.reduce((n, [, d]) => n + d, 0),
    perLine: lines,
  };
}

module.exports = { RECORDER, summarize, lineSummary, dueAt, delayAfter, CHAR_MS, PAUSE_COMMA_MS, PAUSE_STOP_MS };
