/**
 * Each element's own debuff — what a bare "debuff" in a kit means (the
 * designer's rules, 2026-10-05, spellyCharacters.txt): fire burn, ice spd
 * down, earth one of def/spd down drawn per cast, wind spd down, lightning
 * def down, water def down, light and dark one of atk/spd/def down drawn per
 * cast. Each comes with that effect's own value and duration: stat debuffs
 * -30 % for 2 turns, DoTs 7.5 % of max HP for 3 turns.
 *
 * EARTH IS NOT A STUN (the designer, 2026-10-09; ENGINE_VERSION 12). It was
 * until then, and because a bare debuff follows the CASTER's element, every
 * earth variant turned its base's bare debuff into a stun - on all enemies
 * wherever the base's debuff was AoE (Solyn's Blessing, Solflen's Split
 * Arrow, Solyet's and Solrys's AoEs), a hard crowd control no base kit has.
 * A stun a kit means to have is written as a stun, not as `elementDefault`
 * (memfis's Crushing Slash), so every variant keeps it.
 *
 * Monsters are not here: their bare "debuff" is poison, written in the kit.
 */

import type { Element, EffectType, SkillEffect } from "../types/entities";
import type { Unit } from "./state";

/** `value` only where the effect has one (a stun has none). */
type ElementDebuff = { type: EffectType; value?: number; duration: number; oneOf?: EffectType[] };

const STAT_DOWN = { value: 30, duration: 2 };

export const ELEMENT_DEBUFF: Record<Element, ElementDebuff> = {
  fire: { type: "dot-burn", value: 7.5, duration: 3 },
  ice: { type: "spd-down", ...STAT_DOWN },
  earth: { type: "def-down", oneOf: ["def-down", "spd-down"], ...STAT_DOWN },
  wind: { type: "spd-down", ...STAT_DOWN },
  lightning: { type: "def-down", ...STAT_DOWN },
  water: { type: "def-down", ...STAT_DOWN },
  light: { type: "atk-down", oneOf: ["atk-down", "spd-down", "def-down"], ...STAT_DOWN },
  dark: { type: "atk-down", oneOf: ["atk-down", "spd-down", "def-down"], ...STAT_DOWN },
};

/**
 * The effect as the caster's element makes it: an `elementDefault` effect
 * takes its element's type, value, duration (and candidate set); anything
 * else, and any effect cast by an element-neutral unit, is returned as written.
 */
export function resolveElementDefault(caster: Unit, spec: SkillEffect): SkillEffect {
  return withElementDefault(caster.element, spec);
}

/**
 * The same, from an element alone — the skill text the client shows resolves
 * a hero's bare debuff with this, from its template's element.
 */
export function withElementDefault(element: Element | undefined, spec: SkillEffect): SkillEffect {
  if (!spec.elementDefault || !element) return spec;
  const own = ELEMENT_DEBUFF[element];
  // The written type, value and candidates are replaced, not merged: an
  // element whose own debuff has no value (a stun did, until 2026-10-09) must
  // not keep the value written for the stat debuff it stands in for.
  const { oneOf: _oneOf, value: _value, ...rest } = spec;
  return {
    ...rest,
    type: own.type,
    duration: own.duration,
    ...(own.value !== undefined ? { value: own.value } : {}),
    ...(own.oneOf ? { oneOf: own.oneOf } : {}),
  };
}
