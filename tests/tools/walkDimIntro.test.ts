/**
 * The walk's two page checks: dimcheck.cjs (is the coach's dim painted, and is
 * anything standing above the coach) and intro.cjs (did the compositor present
 * a frame on every beat of the location title's fly-in). Both need a browser to
 * run; what is judged from what they collect is checked here.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
type Sample = { x: number; y: number; ring?: boolean; a: number; b: number; top: string; above: string | null };
type Verdict = { points: number; share: number; ok: boolean; over: Record<string, number>; above: Record<string, number> };
const dim = require("../../tools/tutorial_walk/dimcheck.cjs") as {
  gridPoints: (box: { l: number; t: number; r: number; b: number }, avoid: Array<{ l: number; t: number; r: number; b: number } | null>) => Array<{ x: number; y: number }>;
  judge: (s: Sample[]) => Verdict;
  GRID: { cols: number; rows: number }; CLEAR: number; MIN_SHARE: number;
};
type IntroSummary = { ok: boolean; why?: string; beats?: number; presented?: number; dropped?: number; gapMaxMs?: number; longTasks?: number; waitMs?: number | null };
const intro = require("../../tools/tutorial_walk/intro.cjs") as {
  summarize: (events: unknown[]) => IntroSummary;
  stateOf: (ev: unknown) => string | null;
  keepEvent: (line: string, out: unknown[]) => void;
  ARRIVE_MS: number;
};
const { parseArgs } = require("../../tools/tutorial_walk/walk.cjs") as { parseArgs: (a: string[]) => { dimCheck: boolean; intro: string | null } };

describe("dimcheck.cjs", () => {
  it("samples a grid over the coach's box and keeps clear of the ring, the bar and the arrow", () => {
    const view = { l: 0, t: 0, r: 1600, b: 900 };
    const all = dim.gridPoints(view, []);
    expect(all).toHaveLength(dim.GRID.cols * dim.GRID.rows);
    const hole = { l: 700, t: 400, r: 900, b: 500 };
    const some = dim.gridPoints(view, [hole, null]);
    expect(some.length).toBeLessThan(all.length);
    for (const p of some) {
      const inside = p.x > hole.l - dim.CLEAR && p.x < hole.r + dim.CLEAR && p.y > hole.t - dim.CLEAR && p.y < hole.b + dim.CLEAR;
      expect(inside).toBe(false);
    }
  });

  it("on a phone, only over the stage: never in the bands beside it", () => {
    const stage = { l: 100, t: 0, r: 1700, b: 900 };
    for (const p of dim.gridPoints(stage, [])) {
      expect(p.x).toBeGreaterThan(stage.l);
      expect(p.x).toBeLessThan(stage.r);
    }
  });

  const pt = (a: number, b: number, extra: Partial<Sample> = {}): Sample => ({ x: 0, y: 0, a, b, top: "canvas", above: null, ...extra });

  it("passes a screen the dim darkens, leaving out points too black to tell", () => {
    const v = dim.judge([...Array(20)].map(() => pt(45, 100)).concat([pt(3, 4), pt(5, 5)]));
    expect(v).toMatchObject({ points: 20, share: 1, ok: true });
  });

  it("fails where the dim is not painted, and names what is there", () => {
    const v = dim.judge([...Array(8)].map(() => pt(45, 100)).concat([pt(100, 100, { top: "div.host" }), pt(99, 100, { top: "div.host" })]));
    expect(v.ok).toBe(false);
    expect(v.share).toBeCloseTo(0.8);
    expect(v.over).toEqual({ "div.host": 2 });
  });

  it("fails when anything stands ABOVE the coach, however dark it is (the item panel's SELL)", () => {
    const v = dim.judge([...Array(30)].map(() => pt(45, 100)).concat([
      pt(0, 0, { ring: true, above: "div.act" }),
      pt(4, 5, { above: "button.btn" }),
    ]));
    expect(v.share).toBe(1);
    expect(v.ok).toBe(false);
    expect(v.above).toEqual({ "div.act (ring)": 1, "button.btn": 1 });
  });

  it("is an option of the walk", () => {
    expect(parseArgs(["--stack", "--dim-check"]).dimCheck).toBe(true);
    expect(parseArgs(["--stack"]).dimCheck).toBe(false);
  });
});

describe("intro.cjs", () => {
  const MS = 1000;
  const mark = (name: string, ts: number) => ({ name, ph: "R", ts, pid: 1, tid: 1 });
  // the page's process is the marks' (pid 1, its main thread tid 1); the compositor reports from another thread
  const beat = (seq: number, ts: number, state: string | number, pid = 1) => ({
    name: "PipelineReporter", ph: "b", ts, pid, tid: 2,
    args: { frame_reporter: { state, frame_sequence: seq, layer_tree_host_id: 3, has_compositor_animation: true } },
  });
  const main = { name: "thread_name", ph: "M", pid: 1, tid: 1, args: { name: "CrRendererMain" } };
  const PLAY = 10_000 * MS;
  const smooth = [...Array(48)].map((_, i) => beat(i, PLAY + i * 16.7 * MS, "STATE_PRESENTED_ALL"));

  it("a fly-in presented on every beat", () => {
    const s = intro.summarize([main, mark("locintro:mount", PLAY - 120 * MS), mark("locintro:play", PLAY), ...smooth]);
    expect(s).toMatchObject({ ok: true, beats: 48, presented: 48, dropped: 0, composited: 48, longTasks: 0, waitMs: 120 });
    expect(s.gapMaxMs).toBeLessThan(20);
  });

  it("counts dropped beats and the gap they leave, and the page's long tasks under them", () => {
    const janky = smooth.map((b, i) => (i >= 10 && i < 40 ? beat(i, b.ts, 3) : b));
    const task = { name: "ThreadControllerImpl::RunTask", ph: "X", ts: PLAY + 150 * MS, dur: 500 * MS, pid: 1, tid: 1 };
    const elsewhere = { ...task, tid: 9 };
    const s = intro.summarize([main, mark("locintro:play", PLAY), ...janky, task, elsewhere]);
    expect(s).toMatchObject({ dropped: 30, presented: 18, longTasks: 1 });
    expect(s.gapMaxMs).toBeGreaterThan(500);
  });

  it("a card holding still is no gap: beats with nothing to update close it, a drop opens one", () => {
    const arrive = [...Array(18)].map((_, i) => beat(i, PLAY + i * 16.7 * MS, "STATE_PRESENTED_ALL"));
    const hold = [...Array(28)].map((_, i) => beat(100 + i, PLAY + (300 + i * 16.7) * MS, "STATE_NO_UPDATE_DESIRED"));
    const still = intro.summarize([mark("locintro:play", PLAY), ...arrive, ...hold]);
    expect(still).toMatchObject({ beats: 18, presented: 18, dropped: 0 });
    expect(still.gapMaxMs).toBeLessThan(20);
    const stalled = intro.summarize([mark("locintro:play", PLAY), ...arrive.slice(0, 6), ...arrive.slice(6, 12).map((b, i) => beat(6 + i, b.ts, "STATE_DROPPED")), ...arrive.slice(12), ...hold]);
    expect(stalled.dropped).toBe(6);
    expect(stalled.gapMaxMs).toBeGreaterThan(100);
  });

  it("only the fly-in counts: beats before it and after ARRIVE_MS are left out", () => {
    const outside = [beat(900, PLAY - 50 * MS, 3), beat(901, PLAY + (intro.ARRIVE_MS + 50) * MS, 3)];
    expect(intro.summarize([mark("locintro:play", PLAY), ...smooth, ...outside]).dropped).toBe(0);
  });

  it("only the page's own frames: the browser's UI reports frames of its own", () => {
    const ui = [...Array(20)].map((_, i) => beat(500 + i, PLAY + i * 10 * MS, "STATE_DROPPED", 7));
    expect(intro.summarize([mark("locintro:play", PLAY), ...smooth, ...ui]).dropped).toBe(0);
  });

  it("says so when the title never played", () => {
    expect(intro.summarize([main, ...smooth])).toMatchObject({ ok: false });
  });

  it("reads the state as a name or as the enum's number", () => {
    expect(intro.stateOf(beat(1, 0, "STATE_DROPPED"))).toBe("STATE_DROPPED");
    expect(intro.stateOf(beat(1, 0, 1))).toBe("STATE_PRESENTED_ALL");
    expect(intro.stateOf({ name: "x" })).toBeNull();
    expect(intro.stateOf({ args: { chrome_frame_reporter: { state: 3 } } })).toBe("STATE_DROPPED");
  });

  it("reads a streamed trace line by line, keeping only what the summary reads", () => {
    const out: Array<{ name: string; ts?: number }> = [];
    for (const line of [
      '{"traceEvents":[{"name":"RunTask","ph":"X","ts":1,"args":{"a":[1]}}',
      ',{"name":"SomethingElse","ph":"X","ts":2}',
      '{"name":"PipelineReporter","ph":"b","ts":3,"args":{"frame_reporter":{"state":1}}},',
      '{"name":"locintro:play","ph":"I","ts":4}],"metadata":{"x":[1]}}',
      "",
    ]) intro.keepEvent(line, out);
    expect(out.map((e) => e.name)).toEqual(["RunTask", "PipelineReporter", "locintro:play"]);
  });

  it("is an option of the walk", () => {
    expect(parseArgs(["--stack", "--intro", "out.json"]).intro).toBe("out.json");
  });
});
