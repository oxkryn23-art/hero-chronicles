import { describe, expect, it } from "vitest";
import { framesOf, specOf, type AnimName } from "../heroAnims";
import { hitTimesMs, impactFracs, IMPACT_FRAMES, SKILL_IMPACT_FRAMES, splitByHit } from "./hitTiming";
import { resolveSkill } from "../../../../src/engine/actions";
import { Rng } from "../../../../src/engine/rng";
import { initState } from "../../../../src/engine/state";
import type { HeroConfig } from "../../../../src/types/entities";

describe("IMPACT_FRAMES", () => {
  it("names only real takes, with frames inside the sheet, in order", () => {
    for (const [char, takes] of Object.entries(IMPACT_FRAMES)) {
      for (const [anim, frames] of Object.entries(takes)) {
        expect(specOf(char, anim as AnimName), `${char} ${anim}`).toBeDefined();
        const total = framesOf(char, anim as AnimName, null)!;
        expect(frames!.every((f) => f >= 0 && f < total), `${char} ${anim} out of range`).toBe(true);
        expect([...frames!].sort((a, b) => a - b), `${char} ${anim} not in order`).toEqual(frames);
      }
    }
  });
});

describe("hitTimesMs", () => {
  it("puts each hit on its measured frame when the take has one per hit", () => {
    // mesna's spell3: 2 hits on frames 24 and 43 of 60
    expect(hitTimesMs("mesna", "spell3", 2, 6000, 0.3)).toEqual([2400, 4300]);
    expect(hitTimesMs("feekin", "spell3", 4, 6000, 0.3)).toEqual([1600, 2300, 3000, 3600]);
  });

  // round 4: Longbo 3 shoots when the string is fully drawn, not at 0.3 of the take
  it("Longbo's Piercing Shot leaves the bow on frame 49 of 60, when he lets go of the full draw", () => {
    expect(hitTimesMs("longbo", "spell3", 1, 6000, 0.3)).toEqual([4900]);
    expect(hitTimesMs("emberbo", "spell3", 1, 6000, 0.3), "his elemental variants too").toEqual([4900]);
    // 2026-10-11: every shot as it leaves the bow - Longshot on f48 of 60, Arrow Rain's shot up on f20 of 41
    expect(hitTimesMs("longbo", "spell1", 1, 6000, 0.3), "Longshot as he lets go").toEqual([4800]);
    expect(hitTimesMs("longbo", "spell2", 1, 4100, 0.3)[0], "the rain's shot as he lets go").toBeCloseTo(2000, 6);
  });

  it("an elemental variant times like the base whose sheets it plays", () => {
    expect(hitTimesMs("thusna", "spell3", 2, 6000, 0.3)).toEqual(hitTimesMs("mesna", "spell3", 2, 6000, 0.3));
  });

  it("falls back to every hit at the release fraction without a matching row", () => {
    expect(hitTimesMs("flena", "spell1", 1, 1000, 0.85)).toEqual([850]);
    // mesna's spell3 row has 2 hits; a 3-hit cast on it does not match
    expect(impactFracs("mesna", "spell3", 3)).toBeNull();
    expect(hitTimesMs("mesna", "spell3", 3, 1000, 0.3)).toEqual([300, 300, 300]);
  });
});

describe("splitByHit", () => {
  const dmg = (targetId: string, hitIndex: number) => ({ type: "damage", targetId, hitIndex, amount: 1 });

  // round 4: a multi-hit spell plays all its hits, the death after the last
  it("a target the ENGINE kills on the first of three hits: every hit shows its number, the death comes with the last", () => {
    const fighter = (name: string, hp: number): HeroConfig => ({
      name,
      stats: { hp, atk: 2000, def: 30, spd: 100, critRate: 0, critDmg: 50, acc: 0, res: 0 },
      skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 }],
    });
    const state = initState([fighter("A", 9999)], [fighter("B", 300)], new Rng("split"), 999);
    resolveSkill(state, state.units[0]!, { id: "x", name: "X", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100, hits: 3 }, "enemy-0");
    const segs = splitByHit(state.log.slice(1) as unknown as Array<{ type: string } & Record<string, unknown>>);
    expect(segs.map((s) => s.map((e) => e.type))).toEqual([["damage"], ["damage"], ["damage", "unit-defeated"]]);
  });

  it("groups by hit; a death goes with the hit that killed, the rest with the last hit", () => {
    const evs = [
      dmg("e0", 0), dmg("e0", 1), { type: "unit-defeated", unitId: "e0" },
      dmg("e1", 0), dmg("e1", 1),
      { type: "heal", targetId: "a0", amount: 5 },
      { type: "effect-applied", targetId: "e1", effect: "dot-bleed" },
    ];
    const segs = splitByHit(evs);
    expect(segs.map((s) => s.map((e) => `${e.type}:${e.targetId ?? e.unitId}`))).toEqual([
      ["damage:e0", "damage:e1"],
      ["damage:e0", "unit-defeated:e0", "damage:e1", "heal:a0", "effect-applied:e1"],
    ]);
  });

  it("a killing FIRST hit takes the death with it", () => {
    const segs = splitByHit([dmg("e0", 0), { type: "unit-defeated", unitId: "e0" }, dmg("e1", 0), dmg("e1", 1)]);
    expect(segs[0]!.map((e) => e.type)).toEqual(["damage", "unit-defeated", "damage"]);
  });

  it("a beat with no damage is one segment", () => {
    expect(splitByHit([{ type: "heal", targetId: "a0" }])).toEqual([[{ type: "heal", targetId: "a0" }]]);
  });
});

// 2026-10-08: Memfis 1 and 2 share one take and land at different moments of it
describe("SKILL_IMPACT_FRAMES", () => {
  it("a skill's own frames win over its take's, a variant's as its base's; another skill of the take keeps the release", () => {
    expect(SKILL_IMPACT_FRAMES["memfis.blade-strike"]).toEqual([20]);
    expect(impactFracs("memfis", "spell2", 1, "memfis.blade-strike")).toEqual([20 / 60]);
    expect(impactFracs("memfis", "spell2", 1, "memfis.air-slash")).toEqual([45 / 60]);
    expect(impactFracs("memfis", "spell3", 1, "memfis.crushing-slash")).toEqual([33 / 60]);
    expect(hitTimesMs("memfis", "spell2", 1, 1304, 0.3, "memfis.blade-strike")[0]).toBeCloseTo((1304 * 20) / 60, 6);
    expect(hitTimesMs("memfis", "spell2", 1, 1304, 0.3)[0], "no skill: the release fraction").toBeCloseTo(1304 * 0.3, 6);
  });
});
