import { describe, it, expect } from "vitest";
import { createEventQueue } from "./battleEvents";

type E = { type: string; n?: number };
const ev = (n: number): E => ({ type: "damage", n });

describe("createEventQueue", () => {
  it("returns everything the first time", () => {
    const q = createEventQueue<E>();
    expect(q.consume([ev(1), ev(2)])).toEqual([ev(1), ev(2)]);
    expect(q.consumed).toBe(2);
  });

  it("returns only what was appended since the last call", () => {
    const q = createEventQueue<E>();
    const log = [ev(1), ev(2)];
    q.consume(log);
    log.push(ev(3), ev(4));
    expect(q.consume(log)).toEqual([ev(3), ev(4)]);
  });

  it("returns nothing when the log has not grown (safe on every render)", () => {
    const q = createEventQueue<E>();
    const log = [ev(1)];
    q.consume(log);
    expect(q.consume(log)).toEqual([]);
    expect(q.consume(log)).toEqual([]);
  });

  it("never re-emits an event, over many incremental steps", () => {
    const q = createEventQueue<E>();
    const log: E[] = [];
    const seen: E[] = [];
    for (let i = 0; i < 50; i++) {
      log.push(ev(i));
      if (i % 3 === 0) log.push(ev(i * 100)); // uneven growth
      seen.push(...q.consume(log));
      q.consume(log); // an extra no-op poll must add nothing
    }
    expect(seen).toEqual(log);
    expect(new Set(seen).size).toBe(seen.length); // no duplicates
  });

  it("survives a FRESH array with equal content (JSON from the server)", () => {
    // Battle.svelte gets a brand-new array of brand-new objects on every
    // response — an identity-based queue would re-emit the whole log each poll.
    const q = createEventQueue<E>();
    q.consume([ev(1), ev(2)]);
    expect(q.consume([ev(1), ev(2)])).toEqual([]);
    expect(q.consume([ev(1), ev(2), ev(3)])).toEqual([ev(3)]);
  });

  it("restarts when the log gets SHORTER (a new battle / Play Again)", () => {
    const q = createEventQueue<E>();
    q.consume([ev(1), ev(2), ev(3), ev(4)]);
    expect(q.consume([ev(9)])).toEqual([ev(9)]);
    expect(q.consumed).toBe(1);
  });

  it("reset() replays from the beginning", () => {
    const q = createEventQueue<E>();
    const log = [ev(1), ev(2)];
    q.consume(log);
    q.reset();
    expect(q.consumed).toBe(0);
    expect(q.consume(log)).toEqual(log);
  });

  it("tolerates null/undefined", () => {
    const q = createEventQueue<E>();
    expect(q.consume(null)).toEqual([]);
    expect(q.consume(undefined)).toEqual([]);
    expect(q.consumed).toBe(0);
  });
});
