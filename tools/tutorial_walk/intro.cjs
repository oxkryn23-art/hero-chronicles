/**
 * intro.cjs - how smoothly a region fight's opening title flies in
 * (`walk.cjs --intro FILE`), measured from what the screen SHOWED.
 *
 * The title's fly-in is a CSS animation of transform and opacity: the
 * compositor runs it, so the page's own frames (requestAnimationFrame,
 * getComputedStyle) say nothing about it - they stop while the main thread is
 * busy, and the title may still move. What decides is whether the compositor
 * PRESENTED a frame on every display beat: Chrome's frame reporter
 * (`PipelineReporter` in a trace) says, per beat, whether the frame was
 * presented or dropped. The walk traces from the press on "Start Battle" to
 * the title's end; the page marks when the fly-in starts and ends
 * (RECORDER: performance.mark, read from the same trace).
 */

/** Put on every document the walk loads: marks the title's beats. */
const RECORDER = `(() => {
  let seen = false, going = false;
  const look = () => {
    const el = document.querySelector(".locintro");
    if (el && !seen) { seen = true; performance.mark("locintro:mount"); }
    // it starts to move: the chapter card's "in" phase (the title of 34a871d4 and before: "go")
    if (el && (el.classList.contains("in") || el.classList.contains("go")) && !going) { going = true; performance.mark("locintro:play"); }
    if (!el && going) { going = false; seen = false; performance.mark("locintro:gone"); }
  };
  new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
})();`;

/** Lean on purpose: the timeline categories over a battle's load make a trace too big to read back. */
const CATEGORIES = ["blink.user_timing", "toplevel", "benchmark", "__metadata"];
/** The events the summary reads; the rest is dropped as the trace is read. */
/** A main-thread task: "RunTask" in older Chromes, "ThreadControllerImpl::RunTask" in newer ones. */
const TASKS = new Set(["RunTask", "ThreadControllerImpl::RunTask"]);
const KEEP = new Set(["PipelineReporter", ...TASKS, "locintro:mount", "locintro:play", "locintro:gone"]);

/** The part to judge, from the moment it starts to move: its arrival (locationIntro.ts INTRO_MS - 600 ms
 *  for the whole card, 300 for the short one) and the start of its hold. */
const ARRIVE_MS = 800;
/** A main-thread task this long or longer is a long task. */
const LONG_TASK_MS = 50;

/** Start tracing (the page's CDP `send`). */
async function startTrace(send) {
  await send("Tracing.start", { transferMode: "ReturnAsStream", traceConfig: { includedCategories: CATEGORIES } });
}

/** End tracing and read it back: `waitComplete` resolves with Tracing.tracingComplete's params. */
async function stopTrace(send, waitComplete) {
  await send("Tracing.end");
  const { stream } = await waitComplete();
  const out = [];
  let rest = "";
  for (;;) {
    const r = await send("IO.read", { handle: stream, size: 1 << 20 });
    rest += r.base64Encoded ? Buffer.from(r.data, "base64").toString("utf8") : r.data;
    const lines = rest.split("\n");
    rest = lines.pop();
    for (const line of lines) keepEvent(line, out);
    if (r.eof) break;
  }
  keepEvent(rest, out);
  await send("IO.close", { handle: stream });
  return out;
}

/** One line of a streamed trace (`{"traceEvents":[` / `{event},` / `]}`): the event, if the summary reads it. Exported for the test. */
function keepEvent(line, out) {
  const t = line.trim().replace(/^\{"traceEvents":\[/, "").replace(/^,/, "").replace(/,$/, "");
  if (!t.startsWith("{")) return;
  const name = /"name":"([^"]*)"/.exec(t)?.[1];
  if (!name || !KEEP.has(name)) return;
  // the last event can share its line with the array's end: `{...}],"metadata":{...}}`
  for (let end = t.length; end > 0; end = t.lastIndexOf("]", end - 1)) {
    try { out.push(JSON.parse(t.slice(0, end))); return; } catch { /* try the next reading */ }
  }
}

/** A frame reporter event's own record (`frame_reporter` in newer Chromes, `chrome_frame_reporter` before). */
const reporterOf = (ev) => ev.args?.frame_reporter ?? ev.args?.chrome_frame_reporter ?? ev.args?.data?.chrome_frame_reporter ?? null;

/** A frame reporter event's state, as a string ("STATE_DROPPED" ...), whatever form the trace gives it in. */
function stateOf(ev) {
  const r = reporterOf(ev);
  if (!r) return null;
  const s = r.state;
  if (typeof s === "string") return s;
  return ["STATE_NO_UPDATE_DESIRED", "STATE_PRESENTED_ALL", "STATE_PRESENTED_PARTIAL", "STATE_DROPPED"][s] ?? String(s);
}

/**
 * The fly-in, judged from a trace's events (microsecond timestamps). Every
 * display beat in [play, play + ARRIVE_MS] whose frame was dropped is a stall
 * the player saw; `gapMax` is the longest time between two presented frames.
 * Exported for the test.
 */
function summarize(events) {
  const markOf = (name) => events.find((e) => e.name === name && ["R", "I", "i", "n", "b"].includes(e.ph)) ?? null;
  const playMark = markOf("locintro:play");
  const mount = markOf("locintro:mount")?.ts ?? null;
  if (!playMark) return { ok: false, why: "the title never played" };
  const play = playMark.ts;
  const from = play, to = play + ARRIVE_MS * 1000;
  // one entry per beat of the PAGE's compositor (the mark's process - the
  // browser's own UI reports frames of its own), by frame sequence; a beat
  // with nothing to update (the card holding still) is kept for the gaps
  const beats = new Map();
  for (const e of events) {
    if (e.name !== "PipelineReporter" || (e.ph !== "b" && e.ph !== "X") || e.pid !== playMark.pid) continue;
    if (e.ts < from || e.ts > to) continue;
    const st = stateOf(e);
    if (!st) continue;
    const r = reporterOf(e);
    const seq = `${r.layer_tree_host_id ?? ""}:${r.frame_sequence ?? e.ts}`;
    const prev = beats.get(seq);
    // a beat can be reported by more than one pipeline; presented wins
    if (!prev || prev.state === "STATE_DROPPED") beats.set(seq, { ts: e.ts, state: st, composited: r.has_compositor_animation === true });
  }
  const timeline = [...beats.values()].sort((a, b) => a.ts - b.ts);
  const list = timeline.filter((b) => b.state !== "STATE_NO_UPDATE_DESIRED");
  const presented = list.filter((b) => b.state !== "STATE_DROPPED");
  // The longest the screen went without a frame it wanted: between two beats
  // that were not dropped (presented, or with nothing to update).
  let gapMax = 0;
  let last = from;
  for (const b of timeline) {
    if (b.state === "STATE_DROPPED") continue;
    gapMax = Math.max(gapMax, b.ts - last);
    last = b.ts;
  }
  if (timeline.length && timeline[timeline.length - 1].state === "STATE_DROPPED") gapMax = Math.max(gapMax, to - last);
  // the page's main thread - where the marks were made: its long tasks are what can hold a frame back
  const longTasks = events.filter((e) => TASKS.has(e.name) && e.ph === "X" && e.pid === playMark.pid && e.tid === playMark.tid
    && e.dur >= LONG_TASK_MS * 1000 && e.ts + e.dur > from && e.ts < to);
  return {
    ok: true,
    waitMs: mount != null ? Math.round((play - mount) / 1000) : null,
    beats: list.length,
    presented: presented.length,
    dropped: list.length - presented.length,
    /** Beats on which the compositor itself ran an animation: the fly-in, off the main thread. */
    composited: list.filter((b) => b.composited).length,
    gapMaxMs: Math.round(gapMax / 1000),
    longTasks: longTasks.length,
    longTaskMaxMs: longTasks.length ? Math.round(Math.max(...longTasks.map((e) => e.dur)) / 1000) : 0,
  };
}

/** One line for the walk's log. */
function introLine(s) {
  if (!s.ok) return `intro: ${s.why}`;
  return `intro: fly-in ${s.presented}/${s.beats} frames presented, ${s.dropped} dropped, longest gap ${s.gapMaxMs} ms, `
    + `${s.composited} beats with a compositor animation; `
    + `${s.longTasks} long tasks under it (longest ${s.longTaskMaxMs} ms); it started ${s.waitMs} ms after it was put on the page`;
}

module.exports = { RECORDER, startTrace, stopTrace, summarize, introLine, stateOf, keepEvent, ARRIVE_MS, LONG_TASK_MS };
