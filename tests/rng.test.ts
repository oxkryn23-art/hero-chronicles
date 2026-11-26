import { describe, it, expect } from "vitest";
import { Rng } from "../src/engine/rng";

describe("Rng", () => {
  it("reproduces the same sequence for the same seed", () => {
    const a = new Rng("seed");
    const b = new Rng("seed");
    const seqA = Array.from({ length: 20 }, () => a.nextUint32());
    const seqB = Array.from({ length: 20 }, () => b.nextUint32());
    expect(seqA).toEqual(seqB);
  });

  it("produces different sequences for different seeds", () => {
    const a = Array.from({ length: 20 }, ((r) => () => r.nextUint32())(new Rng("x")));
    const b = Array.from({ length: 20 }, ((r) => () => r.nextUint32())(new Rng("y")));
    expect(a).not.toEqual(b);
  });

  it("distinguishes numeric and string seeds", () => {
    const n = new Rng(42).nextUint32();
    const s = new Rng("42").nextUint32();
    expect(n).not.toBe(s);
  });

  it("resumes identically from a serialized state", () => {
    const rng = new Rng("resume");
    for (let i = 0; i < 7; i++) rng.nextUint32(); // advance
    const state = rng.getState();

    const continued = Array.from({ length: 10 }, () => rng.nextUint32());
    const resumed = Array.from({ length: 10 }, ((r) => () => r.nextUint32())(Rng.fromState(state)));
    expect(resumed).toEqual(continued);
  });

  it("treats chance() edges without ambiguity", () => {
    const rng = new Rng("edges");
    expect(rng.chance(0)).toBe(false);
    expect(rng.chance(-5)).toBe(false);
    expect(rng.chance(100)).toBe(true);
    expect(rng.chance(150)).toBe(true);
  });

  it("chance() lands roughly at the requested rate", () => {
    const rng = new Rng("dist");
    let hits = 0;
    const n = 10000;
    for (let i = 0; i < n; i++) if (rng.chance(30)) hits++;
    expect(hits / n).toBeGreaterThan(0.27);
    expect(hits / n).toBeLessThan(0.33);
  });
});
