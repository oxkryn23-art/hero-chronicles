/**
 * The element-default debuff (the designer's rules, 2026-10-05): a bare
 * "debuff" in a kit is the caster's element's own — fire burn, ice spd down,
 * wind spd down, lightning def down, water def down, light and dark one of
 * atk/spd/def down drawn per cast, earth one of def/spd down drawn per cast
 * (a stun until 2026-10-09) — with that effect's own value and duration. It is
 * read from the CASTER's element at cast time, so an elemental variant, which
 * carries its base's skills, applies its own element's debuff.
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { validateSkillEffects } from "../../src/engine/effects";
import { Rng } from "../../src/engine/rng";
import { initState, type BattleState } from "../../src/engine/state";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { buildHeroConfig } from "../../src/game/heroes";
import type { Element, HeroConfig, Skill } from "../../src/types/entities";

/** A bare "debuff, velka sance": the type, value and duration come from the element. */
const BARE_DEBUFF: Skill = {
  id: "strike", name: "Strike", cooldown: 0, targetType: "enemy-single", damageMultiplier: 50,
  effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 100, apply: "primary-target" }],
};

function hero(name: string, element?: Element): HeroConfig {
  return {
    name,
    ...(element ? { element } : {}),
    stats: { hp: 1_000_000, atk: 100, def: 30, spd: 100, critRate: 0, critDmg: 50, acc: 0, res: 0 },
    skills: [BARE_DEBUFF],
  };
}

function castBy(caster: HeroConfig, seed = "elem"): BattleState {
  const state = initState([{ ...caster, skills: [BARE_DEBUFF] }], [hero("Target")], new Rng(seed), 999);
  resolveSkill(state, state.units[0]!, BARE_DEBUFF, state.units[1]!.id);
  return state;
}

const applied = (state: BattleState) =>
  state.log.flatMap((e) => (e.type === "effect-applied" ? [{ effect: e.effect, value: e.value, duration: e.duration }] : []));

describe("element-default debuff", () => {
  it.each([
    ["fire", { effect: "dot-burn", value: 7.5, duration: 3 }],
    ["ice", { effect: "spd-down", value: 30, duration: 2 }],
    ["wind", { effect: "spd-down", value: 30, duration: 2 }],
    ["lightning", { effect: "def-down", value: 30, duration: 2 }],
    ["water", { effect: "def-down", value: 30, duration: 2 }],
  ] as const)("%s applies its own debuff, with that debuff's value and duration", (element, want) => {
    expect(applied(castBy(hero("Caster", element)))).toEqual([want]);
  });

  it.each(["light", "dark"] as const)("%s draws one of atk/spd/def down per cast", (element) => {
    const seen = new Set<string>();
    for (let s = 0; s < 60; s++) {
      const got = applied(castBy(hero("Caster", element), `${element}-${s}`));
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({ value: 30, duration: 2 });
      seen.add(got[0]!.effect);
    }
    expect(seen).toEqual(new Set(["atk-down", "spd-down", "def-down"]));
  });

  // The designer, 2026-10-09: earth's bare debuff is no longer a stun. It is
  // a draw like light's and dark's, from DEF down and SPD down, at -30 % for 2
  // turns and the spell's own chance.
  it("earth draws one of def/spd down per cast, and never stuns", () => {
    const seen = new Set<string>();
    for (let s = 0; s < 60; s++) {
      const state = castBy(hero("Caster", "earth"), `earth-${s}`);
      const got = applied(state);
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({ value: 30, duration: 2 });
      seen.add(got[0]!.effect);
      expect(state.log.some((e) => e.type === "effect-applied" && e.effect === "stun")).toBe(false);
    }
    expect(seen).toEqual(new Set(["def-down", "spd-down"]));
  });

  it("an element-neutral caster applies the effect as written", () => {
    expect(applied(castBy(hero("Caster")))).toEqual([{ effect: "def-down", value: 30, duration: 2 }]);
  });

  it("a real elemental variant applies its own element's debuff, not its base's", () => {
    // mesna is earth; thusna is his lightning variant, built from his
    // template — same skills, its own element.
    const mesna = DEFAULT_CONFIG.heroes.mesna!;
    const thusna = DEFAULT_CONFIG.heroes.thusna!;
    expect([mesna.element, thusna.element]).toEqual(["earth", "lightning"]);
    expect(["def-down", "spd-down"]).toContain(applied(castBy(buildHeroConfig(mesna, 1, 1)))[0]!.effect);
    expect(applied(castBy(buildHeroConfig(thusna, 1, 1)))[0]!.effect).toBe("def-down");
  });
});

describe("validateSkillEffects: element default", () => {
  it("rejects oneOf on an element-default effect (the element table decides it)", () => {
    const skill: Skill = {
      ...BARE_DEBUFF,
      effects: [{ ...BARE_DEBUFF.effects![0]!, oneOf: ["def-down", "atk-down"] }],
    };
    expect(validateSkillEffects(skill)).toHaveLength(1);
    expect(validateSkillEffects(BARE_DEBUFF)).toEqual([]);
  });
});
