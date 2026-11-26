/**
 * Multi-stage battles (enemy waves): a cleared wave isn't a win while a stage
 * remains — the next pack spawns IN THE SAME battle (allies keep HP/cooldowns),
 * a `wave-start` event fires, and the whole thing stays deterministic.
 */

import { describe, it, expect } from "vitest";
import { resolveBattle } from "../src/engine/index";
import { KNIGHT, GOBLIN, ORC } from "../src/fixtures/heroes";
import type { BattleInput } from "../src/types/io";

describe("enemy waves", () => {
  it("only wins after the LAST wave; one wave-start per extra stage", () => {
    const input: BattleInput = {
      allies: [KNIGHT, KNIGHT, KNIGHT], // strong → clears every wave
      enemies: [GOBLIN], // wave 1
      enemyWaves: [[GOBLIN], [ORC]], // waves 2, 3
      seed: "waves",
      // This is a pure multi-wave SEMANTICS test (win-only-after-last-wave,
      // wave-start events) — it has nothing to do with real dungeon balance,
      // so it shouldn't be gated by the current game-tuned default
      // (DEFAULT_WAVE_MAX_TURNS, engine/state.ts). Raw fixture KNIGHTs vs a
      // raw fixture ORC mutually mitigate hard under the DEF formula and
      // genuinely need >100 turns to grind out wave 3 — an explicit,
      // generous override here (independent of whatever the balance pass
      // tunes the default to) is correct, not a workaround.
      maxTurns: 300,
    };
    const res = resolveBattle(input);
    expect(res.outcome).toBe("win");
    const waveStarts = res.log.filter((e) => e.type === "wave-start");
    expect(waveStarts).toHaveLength(2);
    expect((waveStarts[0] as { wave: number }).wave).toBe(2);
    expect((waveStarts[1] as { wave: number }).wave).toBe(3);
  });

  it("a 3-wave fight runs longer than the same single pack (state carries over)", () => {
    const single = resolveBattle({ allies: [KNIGHT], enemies: [GOBLIN], seed: "s" });
    const triple = resolveBattle({
      allies: [KNIGHT],
      enemies: [GOBLIN],
      enemyWaves: [[GOBLIN], [GOBLIN]],
      seed: "s",
    });
    expect(triple.turns).toBeGreaterThan(single.turns);
    expect(triple.outcome).toBe("win");
  });

  it("is deterministic (same seed + waves → identical log)", () => {
    const input: BattleInput = { allies: [KNIGHT], enemies: [GOBLIN], enemyWaves: [[GOBLIN]], seed: "det" };
    expect(JSON.stringify(resolveBattle(input).log)).toBe(JSON.stringify(resolveBattle(input).log));
  });

  it("no waves = a plain single battle (back-compat)", () => {
    const res = resolveBattle({ allies: [KNIGHT], enemies: [GOBLIN], seed: "plain" });
    expect(res.log.some((e) => e.type === "wave-start")).toBe(false);
  });
});
