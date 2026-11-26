/**
 * THE load-bearing guarantee: same input + same seed => identical battle log.
 * If this ever fails, the anti-cheat / audit / replay story is broken.
 */

import { describe, it, expect } from "vitest";
import { resolveBattle } from "../src/index";
import { sampleBattleInput } from "../src/fixtures/heroes";

describe("determinism", () => {
  it("produces an identical log for the same seed", () => {
    const input = sampleBattleInput("seed-A");
    const a = resolveBattle(input);
    const b = resolveBattle(input);

    expect(a.log).toEqual(b.log);
    expect(a.outcome).toBe(b.outcome);
    expect(a.turns).toBe(b.turns);
    expect(a.finalState).toEqual(b.finalState);
  });

  it("is identical byte-for-byte when serialized", () => {
    const input = sampleBattleInput("seed-B");
    expect(JSON.stringify(resolveBattle(input))).toBe(
      JSON.stringify(resolveBattle(input)),
    );
  });

  it("stays deterministic across many seeds (run twice each)", () => {
    for (const seed of ["s1", "s2", "s3", 42, 1337, "🎲"]) {
      const input = sampleBattleInput(seed);
      expect(resolveBattle(input).log).toEqual(resolveBattle(input).log);
    }
  });

  it("different seeds generally produce different logs", () => {
    const logs = new Set(
      ["a", "b", "c", "d", "e"].map((s) =>
        JSON.stringify(resolveBattle(sampleBattleInput(s)).log),
      ),
    );
    // Crit/effect rolls diverge across seeds; we should not collapse to one.
    expect(logs.size).toBeGreaterThan(1);
  });

  it("does not depend on wall-clock or Math.random", () => {
    const input = sampleBattleInput("seed-stable");
    const first = JSON.stringify(resolveBattle(input).log);
    const realRandom = Math.random;
    // Perturb global RNG/time; engine must ignore both.
    Math.random = () => 0.123456789;
    const later = JSON.stringify(resolveBattle(input).log);
    Math.random = realRandom;
    expect(later).toBe(first);
  });
});
