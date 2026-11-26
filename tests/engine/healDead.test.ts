/**
 * A heal never reaches the dead (the designer, round 3: "check that the heal
 * never goes on the dead - engine and effect"). Lena 2, Healing Light, on a
 * side with one ally down: the living are healed, the dead one is not - no
 * heal line for it, its HP stays 0 and it stays dead. And applying a heal
 * straight to a dead unit does nothing either. The effect side is
 * web/src/lib/combat/spellFx.test.ts (fxItemsFor: nothing on the dead).
 */
import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { applyHealToUnit } from "../../src/engine/apply";
import { Rng } from "../../src/engine/rng";
import { initState } from "../../src/engine/state";
import { DEFAULT_CONFIG } from "../../src/game/config";
import type { HeroConfig } from "../../src/types/entities";

const HEALING_LIGHT = DEFAULT_CONFIG.heroes.lena!.skills.find((s) => s.id === "lena.healing-light")!;

function hero(name: string): HeroConfig {
  return {
    name,
    stats: { hp: 1000, atk: 100, def: 30, spd: 100, critRate: 0, critDmg: 50, acc: 0, res: 0 },
    skills: [{ id: "basic", name: "Basic", cooldown: 0, targetType: "enemy-single", damageMultiplier: 10 }],
  };
}

describe("a heal never reaches the dead", () => {
  it("Healing Light heals every living ally and not the one who is down", () => {
    const state = initState([hero("Lena"), hero("A"), hero("B")], [hero("E")], new Rng("heal-dead"), 999);
    const [lena, alive, dead] = state.units;
    alive!.hp = 300;
    dead!.hp = 0;
    dead!.alive = false;
    lena!.hp = 500;
    resolveSkill(state, lena!, HEALING_LIGHT, lena!.id);
    const healed = state.log.filter((e) => e.type === "heal").map((e) => (e as { targetId: string }).targetId);
    expect(healed, "the living").toEqual(expect.arrayContaining([lena!.id, alive!.id]));
    expect(healed, "not the dead").not.toContain(dead!.id);
    expect([dead!.hp, dead!.alive]).toEqual([0, false]);
    expect(alive!.hp).toBeGreaterThan(300);
  });

  it("a heal applied straight to a dead unit does nothing and logs nothing", () => {
    const state = initState([hero("Lena"), hero("A")], [hero("E")], new Rng("heal-dead-2"), 999);
    const [lena, dead] = state.units;
    dead!.hp = 0;
    dead!.alive = false;
    const lines = state.log.length;
    applyHealToUnit(state, lena!, dead!, 500);
    expect([dead!.hp, dead!.alive, state.log.length]).toEqual([0, false, lines]);
  });
});
