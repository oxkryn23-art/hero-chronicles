/**
 * The world map's load behind the running village (Start.js): one piece of work
 * at a time in the browser's idle moments, so no frame of the village carries it
 * all (tools/adventure_map/preload.cjs measures the real thing).
 */
import { describe, expect, it, vi } from "vitest";
import { nextIdle, runInIdle, type Idle } from "./idleSteps";

/** An idle queue the test runs by hand; `room` steps' worth of time in each period. */
function idleQueue() {
  const queue: Array<(d: { timeRemaining(): number }) => void> = [];
  const idle: Idle = (run) => { queue.push(run); };
  const period = (room: number) => {
    let left = room;
    queue.shift()!({ timeRemaining: () => left-- });
  };
  return { idle, queue, period };
}
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe("runInIdle", () => {
  it("runs as many steps as a period has room for, in order, and waits for the next", async () => {
    const q = idleQueue();
    const ran: number[] = [];
    const done = vi.fn();
    void runInIdle([0, 1, 2, 3].map((i) => () => { ran.push(i); }), { idle: q.idle }).then(done);
    expect(ran, "nothing before an idle moment").toEqual([]);
    q.period(1); // room for this step and one more
    expect(ran).toEqual([0, 1]);
    await flush();
    expect(done).not.toHaveBeenCalled();
    q.period(1);
    expect(ran).toEqual([0, 1, 2, 3]);
    await flush();
    expect(done).toHaveBeenCalled();
  });

  it("a page that is never idle still gets one step per callback", () => {
    const q = idleQueue();
    const ran: number[] = [];
    void runInIdle([0, 1].map((i) => () => { ran.push(i); }), { idle: q.idle });
    q.period(0);
    expect(ran).toEqual([0]);
    q.period(0);
    expect(ran).toEqual([0, 1]);
  });

  it("drops the rest once the work is no longer wanted, and still resolves", async () => {
    const q = idleQueue();
    const ran: number[] = [];
    let alive = true;
    const end = runInIdle([0, 1].map((i) => () => { ran.push(i); }), { idle: q.idle, alive: () => alive });
    q.period(0);
    alive = false;
    q.period(0);
    await end;
    expect(ran).toEqual([0]);
  });

  it("a step that throws rejects: the boot's own failure path takes it from there", async () => {
    const q = idleQueue();
    const end = runInIdle([() => { throw new Error("no"); }], { idle: q.idle });
    q.period(0);
    await expect(end).rejects.toThrow("no");
  });

  it("someone waiting: no idle moment asked for, and a macrotask between steps so frames still come", async () => {
    const q = idleQueue();
    const ran: number[] = [];
    const end = runInIdle([0, 1].map((i) => () => { ran.push(i); }), { idle: q.idle, rush: () => true });
    expect(ran, "not in the caller's own task").toEqual([]);
    await flush();
    expect(ran).toEqual([0]);
    await end;
    expect(ran).toEqual([0, 1]);
    expect(q.queue).toEqual([]);
  });

  it("the press comes while it waits for idle: from the next step on, it rushes", async () => {
    const q = idleQueue();
    const ran: number[] = [];
    let rush = false;
    const end = runInIdle([0, 1, 2].map((i) => () => { ran.push(i); }), { idle: q.idle, rush: () => rush });
    q.period(0);
    rush = true;
    q.period(0); // the moment already asked for; none after it
    await end;
    expect(ran).toEqual([0, 1, 2]);
    expect(q.queue).toEqual([]);
  });

  it("nextIdle resolves on the idle moment", async () => {
    const q = idleQueue();
    const done = vi.fn();
    void nextIdle(q.idle).then(done);
    await flush();
    expect(done).not.toHaveBeenCalled();
    q.period(0);
    await flush();
    expect(done).toHaveBeenCalled();
  });
});
