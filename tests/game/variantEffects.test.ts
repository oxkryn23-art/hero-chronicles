/**
 * What a variant's spells do, against its base's (the designer's rulings of
 * 2026-10-09).
 *
 * 1. EARTH'S BARE DEBUFF IS NOT A STUN. It is a draw of DEF down or SPD down,
 *    -30 % for 2 turns, at the spell's own chance - on every earth spell of
 *    every earth hero and variant, single-target and AoE alike. Until that
 *    day it was a stun, and because a bare debuff follows the caster's
 *    element, Solyn, Solflen, Solyet and Solrys stunned ALL enemies with
 *    spells whose base only weakens them.
 * 2. AN EFFECT THE BASE'S KIT WRITES OUT STAYS IN EVERY VARIANT. Only a bare
 *    debuff (`elementDefault`) takes the variant's element. memfis's Crushing
 *    Slash was the one that broke this: its guaranteed stun was written as
 *    the bare debuff, so the variants lost it. It is written as a stun now.
 *
 * Read off the live registry: a new earth row, or a new variant of memfis, is
 * covered without an edit here.
 */

import { describe, expect, it } from "vitest";
import { resolveSkill } from "../../src/engine/actions";
import { withElementDefault } from "../../src/engine/elementEffects";
import { Rng } from "../../src/engine/rng";
import { initState } from "../../src/engine/state";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { buildHeroConfig } from "../../src/game/heroes";
import { ELEMENTAL_VARIANTS } from "../../src/game/variants";
import type { HeroConfig, SkillEffect } from "../../src/types/entities";

const HEROES = DEFAULT_CONFIG.heroes;

/** A target that takes every debuff that is rolled at it: no RES, endless HP. */
const dummy = (name: string): HeroConfig => ({
  name,
  stats: { hp: 1_000_000, atk: 1, def: 30, spd: 1, critRate: 0, critDmg: 50, acc: 0, res: 0 },
  skills: [{ id: `${name}.wait`, name: "Wait", cooldown: 0, targetType: "enemy-single", damageMultiplier: 1 }],
});

/** Every effect a hero casts, with what the hero's element makes of it. */
function castEffects(id: string) {
  const t = HEROES[id]!;
  return t.skills.flatMap((s) => (s.effects ?? []).map((e) => ({ skill: s.id, written: e, cast: withElementDefault(t.element, e) })));
}

/** The effects written out in the kit, not left to the element. */
const writtenOut = (effects: SkillEffect[] | undefined) => (effects ?? []).filter((e) => !e.elementDefault);

describe("earth's bare debuff (2026-10-09)", () => {
  const earth = Object.keys(HEROES).filter((id) => HEROES[id]!.element === "earth");
  const bare = earth.flatMap((id) => castEffects(id).filter((x) => x.written.elementDefault).map((x) => ({ id, ...x })));

  it("covers single-target and AoE spells, so the checks below are not checking nothing", () => {
    expect(bare.some((x) => x.written.apply === "primary-target")).toBe(true);
    expect(bare.some((x) => x.written.apply === "all-enemies")).toBe(true);
    // the four that once stunned every enemy
    for (const id of ["solyn", "solflen", "solyet", "solrys"]) expect(bare.some((x) => x.id === id)).toBe(true);
  });

  it("is a draw of DEF or SPD down, -30 % for 2 turns, at the spell's own chance - never a stun", () => {
    const wrong = bare.filter(({ written, cast }) =>
      cast.type === "stun" ||
      JSON.stringify(cast.oneOf) !== JSON.stringify(["def-down", "spd-down"]) ||
      cast.value !== 30 || cast.duration !== 2 ||
      cast.chance !== written.chance || cast.apply !== written.apply);
    expect(wrong.map((x) => `${x.id} ${x.skill}: ${JSON.stringify(x.cast)}`)).toEqual([]);
  });

  it("in a cast, an earth variant's AoE leaves every enemy DEF or SPD down and stuns nobody", () => {
    // Solflen's Split Arrow: flena's 75 % bare debuff on all enemies.
    const solflen = buildHeroConfig(HEROES.solflen!, 1, 3);
    const arrow = solflen.skills.find((s) => s.targetType === "all-enemies")!;
    const seen = new Set<string>();
    for (let seed = 0; seed < 40; seed++) {
      const state = initState([solflen], [dummy("a"), dummy("b"), dummy("c")], new Rng(`solflen-${seed}`), 999);
      resolveSkill(state, state.units[0]!, arrow, state.units[1]!.id);
      for (const e of state.log) {
        if (e.type !== "effect-applied") continue;
        expect(e.effect).not.toBe("stun");
        seen.add(e.effect);
      }
    }
    expect(seen).toEqual(new Set(["def-down", "spd-down"]));
  });
});

describe("a variant keeps the effects its base's kit writes out (2026-10-09)", () => {
  it("every variant, every spell: the written-out effects are its base's, as written", () => {
    const drift: string[] = [];
    for (const v of ELEMENTAL_VARIANTS) {
      const base = HEROES[v.base]!.skills;
      const mine = HEROES[v.id]!.skills;
      base.forEach((s, i) => {
        if (JSON.stringify(writtenOut(mine[i]!.effects)) !== JSON.stringify(writtenOut(s.effects))) {
          drift.push(`${v.id} ${mine[i]!.id} vs ${s.id}`);
        }
      });
    }
    expect(drift).toEqual([]);
  });

  it("memfis's Crushing Slash is a sure stun on him and on all eight of his variants", () => {
    const ids = ["memfis", ...ELEMENTAL_VARIANTS.filter((v) => v.base === "memfis").map((v) => v.id)];
    expect(ids).toHaveLength(9);
    for (const id of ids) {
      const slash = HEROES[id]!.skills[2]!;
      // As the element makes it: no element turns this stun into anything else.
      const cast = (slash.effects ?? []).map((e) => withElementDefault(HEROES[id]!.element, e));
      expect(cast, id).toContainEqual({ type: "stun", duration: 1, chance: 100, apply: "primary-target" });
    }
  });

  it("in a cast, Firem's Crushing Slash stuns its target (it burned instead until 2026-10-09)", () => {
    const firem = buildHeroConfig(HEROES.embermis!, 1, 3);
    const slash = firem.skills[2]!;
    const state = initState([firem], [dummy("a")], new Rng("firem"), 999);
    resolveSkill(state, state.units[0]!, slash, state.units[1]!.id);
    const got = state.log.flatMap((e) => (e.type === "effect-applied" ? [e.effect] : []));
    expect(got).toContain("stun");
    expect(got).toContain("dot-bleed");
  });
});
