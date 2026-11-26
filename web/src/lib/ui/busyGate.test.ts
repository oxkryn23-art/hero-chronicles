/**
 * The busy gate. The rule is that a fast wait shows nothing at all — which is
 * the whole reason it exists.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createBusyGate, BUSY_DELAY_MS } from "./busyGate";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("a wait shorter than the delay", () => {
  it("never shows the indicator", () => {
    // The measured fast path is 17-58ms against a local server.
    const seen: boolean[] = [];
    const gate = createBusyGate((v) => seen.push(v));
    gate.start();
    vi.advanceTimersByTime(58);
    gate.stop();
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([false]); // only the clear, never a show
  });
});

describe("a wait longer than the delay", () => {
  it("shows the indicator, then clears it when the data lands", () => {
    const seen: boolean[] = [];
    const gate = createBusyGate((v) => seen.push(v));
    gate.start();
    vi.advanceTimersByTime(BUSY_DELAY_MS);
    expect(seen).toEqual([true]);
    gate.stop();
    expect(seen).toEqual([true, false]);
  });

  it("waits the full delay before showing anything", () => {
    const seen: boolean[] = [];
    const gate = createBusyGate((v) => seen.push(v));
    gate.start();
    vi.advanceTimersByTime(BUSY_DELAY_MS - 1);
    expect(seen).toEqual([]);
  });
});

describe("a second wait starting before the first is done", () => {
  it("does not leave the first timer running", () => {
    // Otherwise an indicator appears for a wait that has already ended.
    const seen: boolean[] = [];
    const gate = createBusyGate((v) => seen.push(v));
    gate.start();
    vi.advanceTimersByTime(100);
    gate.start(); // a new navigation before the first finished
    vi.advanceTimersByTime(100); // 200ms since the FIRST start
    expect(seen, "the first timer must not have fired").toEqual([]);
    vi.advanceTimersByTime(50);
    expect(seen).toEqual([true]);
  });

  it("stops cleanly after being shown, leaving no timer behind", () => {
    const seen: boolean[] = [];
    const gate = createBusyGate((v) => seen.push(v));
    gate.start();
    vi.advanceTimersByTime(BUSY_DELAY_MS);
    gate.stop();
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([true, false]);
  });
});

describe("the delay itself", () => {
  it("clears the fast path with room, and stays under a noticeable silence", () => {
    expect(BUSY_DELAY_MS).toBeGreaterThan(58 * 2);
    expect(BUSY_DELAY_MS).toBeLessThanOrEqual(300);
  });
});
