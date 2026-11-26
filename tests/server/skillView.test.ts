/**
 * The skill as the client gets it (spell windows on the Heroes screen and the
 * unit-stats popup). It carries every field the text needs — the hit split
 * normal / on a crit, the drain, a drawn effect's candidates, an on-crit
 * effect — and it resolves a bare "debuff" to the hero's OWN element's, so a
 * variant's window names its own debuff, not its base's.
 */

import { describe, expect, it } from "vitest";
import { skillView } from "../../src/server/skillView";
import type { Element, Skill } from "../../src/types/entities";

const MESNA_3: Skill = {
  id: "m.rend", name: "Rending Cleave", cooldown: 3, targetType: "enemy-single",
  damageMultiplier: 155, hitSplit: [40, 60], critHitSplit: [25, 30, 45],
  effects: [{ type: "dot-bleed", duration: 3, value: 7.5, chance: 50, apply: "primary-target" }],
};
const MOHAN_1: Skill = {
  id: "m.slash", name: "Moon Slash", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
  effects: [{ type: "stun", duration: 1, chance: 25, apply: "primary-target", onCrit: true }],
};
const HARVEST: Skill = { id: "d.harvest", name: "Soul Harvest", cooldown: 5, targetType: "all-enemies", damageMultiplier: 150, drainPct: 50 };
const BARE: Skill = {
  id: "x.strike", name: "Strike", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
  effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 15, apply: "primary-target" }],
};

const view = (skill: Skill, element?: Element) => skillView({ skills: [skill], ...(element ? { element } : {}) }, 1)[0]!;

describe("skillView", () => {
  it("carries the split normal / on a crit, with hits = the split's length", () => {
    expect(view(MESNA_3)).toMatchObject({ hits: 2, hitSplit: [40, 60], critHitSplit: [25, 30, 45] });
  });

  it("carries an on-crit effect and a drain", () => {
    expect(view(MOHAN_1).effects[0]).toMatchObject({ type: "stun", onCrit: true });
    expect(view(HARVEST)).toMatchObject({ drainPct: 50 });
  });

  it("resolves a bare debuff to the hero's own element's, value and duration included", () => {
    expect(view(BARE, "fire").effects[0]).toMatchObject({ type: "dot-burn", duration: 3, chance: 15, value: 7.5, oneOf: null });
  });

  it("shows light, dark and earth's drawn debuff as its candidates", () => {
    expect(view(BARE, "light").effects[0]).toMatchObject({ oneOf: ["atk-down", "spd-down", "def-down"], value: 30, duration: 2 });
    // Earth's was a stun until 2026-10-09: the window must not say so.
    expect(view(BARE, "earth").effects[0]).toMatchObject({ type: "def-down", oneOf: ["def-down", "spd-down"], value: 30, duration: 2, chance: 15 });
  });
});
