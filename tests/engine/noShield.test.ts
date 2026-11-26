/**
 * The shield is gone from the engine (the designer's call, 2026-10-05): no
 * spell grants one since the spellyCharacters.txt kits, so the mechanic is
 * removed rather than left unused. A unit carries no shield, nothing logs
 * `shield-applied`, a hit has no absorbed part, and a skill object that still
 * carries a `shield` field (an old save, a stray fixture) does nothing with it.
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { Rng } from "../../src/engine/rng";
import { initState } from "../../src/engine/state";
import type { HeroConfig, Skill } from "../../src/types/entities";

function hero(name: string): HeroConfig {
  return {
    name,
    stats: { hp: 10_000, atk: 1000, def: 30, spd: 100, critRate: 0, critDmg: 50, acc: 0, res: 0 },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 }],
  };
}

describe("no shield", () => {
  it("a unit carries no shield", () => {
    const state = initState([hero("A")], [hero("B")], new Rng("s"), 999);
    expect(Object.keys(state.units[0]!)).not.toContain("shield");
  });

  it("a skill that still names a shield grants none, and the next hit lands whole", () => {
    const state = initState([hero("A")], [hero("B")], new Rng("s"), 999);
    const [a, b] = state.units;
    const legacy = { id: "guard", name: "Guard", cooldown: 0, targetType: "self", shield: { multiplier: 30, duration: 2 } } as unknown as Skill;
    resolveSkill(state, b!, legacy, b!.id);
    expect(state.log.some((e) => (e.type as string) === "shield-applied")).toBe(false);
    const hit: Skill = { id: "hit", name: "Hit", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100 };
    resolveSkill(state, a!, hit, b!.id);
    const dmg = state.log.find((e) => e.type === "damage")!;
    expect(dmg).not.toHaveProperty("absorbed");
    expect(b!.hp).toBe(b!.maxHp - (dmg as { amount: number }).amount);
  });
});
