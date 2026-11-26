/**
 * The PC battle's skill card text (skillDescription.ts) against the game's own
 * registry: every skill of every hero and monster has a line, every variant of
 * a skill name has the mechanics its one line describes, and each line says
 * what that data says - its targets, its damage band, its hits, its written
 * effects and their chance words. The element's debuff is the variant's own:
 * the sentence for it comes from the engine's resolution of that variant's
 * bare "debuff", so Emberflen's Quick Shot burns where Flena's lowers Defense.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { withElementDefault } from "../../../src/engine/elementEffects";
import type { Skill } from "../../../src/types/entities";
import { DESCRIPTION_BY_NAME, skillDescription, skillNameKey } from "./skillDescription";

const ALL = Object.values(DEFAULT_CONFIG.heroes).flatMap((t) => t.skills.map((s) => ({ t, s })));
const BANDS: Array<[string, (m: number) => boolean]> = [
  ["light", (m) => m <= 90],
  ["normal", (m) => m > 90 && m <= 115],
  ["strong", (m) => m > 115 && m <= 145],
  ["heavy", (m) => m > 145 && m <= 180],
  ["massive", (m) => m > 180],
];
const HITS: Record<number, string> = { 2: "twice", 4: "four times" };
const CRIT_HITS: Record<number, string> = { 1: "a crit lands as one blow", 2: "a crit lands in two hits", 3: "a crit lands in three hits" };
const KEYWORD: Record<string, RegExp> = {
  stun: /stun/, "dot-bleed": /bleed/, "dot-poison": /poison/, "dot-burn": /burn/,
  "atk-up": /Attack/, "def-up": /Defense/, "spd-up": /Speed/,
  "atk-down": /lower.*Attack|Attack.*lower|lowers their Attack/, "def-down": /lower.*Defense/, "spd-down": /lower.*Speed/,
};
/** A skill's mechanics apart from its element's debuff - what one line per name describes. */
const core = (s: Skill) => JSON.stringify({
  tt: s.targetType, m: s.damageMultiplier ?? null, h: s.hitSplit?.length ?? s.hits ?? 1, c: s.critHitSplit?.length ?? null,
  d: s.drainPct ?? null, r: s.revivePct ?? null, hm: s.healMultiplier ?? null,
  fx: (s.effects ?? []).filter((e) => !e.elementDefault).map((e) => [e.type, e.chance, e.apply, !!e.onCrit]),
  ed: (s.effects ?? []).filter((e) => e.elementDefault).map((e) => [e.chance, e.apply]),
});

describe("the skill card's text", () => {
  it("has a line for every skill in the registry, and none for a name nothing has", () => {
    const names = new Set(ALL.map(({ s }) => skillNameKey(s.id)));
    expect(ALL.filter(({ s }) => !skillDescription(s.id)).map(({ s }) => s.id)).toEqual([]);
    expect(Object.keys(DESCRIPTION_BY_NAME).filter((k) => !names.has(k))).toEqual([]);
  });

  it("serves one line per name only where every variant of it does the same", () => {
    const byName = new Map<string, Set<string>>();
    for (const { s } of ALL) (byName.get(skillNameKey(s.id)) ?? byName.set(skillNameKey(s.id), new Set()).get(skillNameKey(s.id))!).add(core(s));
    expect([...byName].filter(([, v]) => v.size > 1).map(([k]) => k)).toEqual([]);
  });

  it.each(ALL.map(({ t, s }) => [s.id, t.element ?? null, s] as const))("%s says what its data does", (id, element, s) => {
    const line = DESCRIPTION_BY_NAME[skillNameKey(id)]!;
    // targets
    const WHO: Record<string, RegExp> = { "all-enemies": /every enemy/, "enemy-single": /one enemy/, "all-allies": /every ally/, "self": /caster's own|every fallen ally/ };
    expect(line).toMatch(WHO[s.targetType]!);
    // damage: the multiplier's band, and no other band's word
    const m = s.damageMultiplier ?? 0;
    for (const [word, inBand] of BANDS) expect(new RegExp(`\\b${word} damage`).test(line), `${word} for ${m}`).toBe(m > 0 && inBand(m));
    // hits, and a crit's own count where it differs
    const hits = s.hitSplit?.length ?? s.hits ?? 1;
    for (const [n, word] of Object.entries(HITS)) expect(line.includes(word), word).toBe(Number(n) === hits);
    const crit = s.critHitSplit?.length;
    for (const [n, phrase] of Object.entries(CRIT_HITS)) expect(line.includes(phrase), phrase).toBe(crit !== undefined && crit !== hits && Number(n) === crit);
    // heal, drain, revive
    expect(/^Heals every ally/.test(line)).toBe((s.healMultiplier ?? 0) > 0);
    expect(line.includes("heals the caster")).toBe((s.drainPct ?? 0) > 0);
    expect(line.includes("back to life")).toBe((s.revivePct ?? 0) > 0);
    // the written effects, each named, with its chance word
    const fixed = (s.effects ?? []).filter((e) => !e.elementDefault);
    for (const e of fixed) expect(line, e.type).toMatch(KEYWORD[e.type]!);
    expect(line.includes("small chance")).toBe(fixed.some((e) => e.chance < 50));
    expect(line.includes("big chance")).toBe(fixed.some((e) => e.chance >= 50 && e.chance < 100));
    expect(line.includes("on a crit")).toBe(fixed.some((e) => e.onCrit));
    // words, never numbers that would go stale
    expect(line).not.toMatch(/\d/);

    // the element's debuff: a sentence of its own, from this variant's resolved effect
    const full = skillDescription(id)!;
    const own = (s.effects ?? []).filter((e) => e.elementDefault).map((e) => withElementDefault(element ?? undefined, e));
    expect(full.startsWith(line)).toBe(true);
    const extra = full.slice(line.length).trim();
    if (!own.length) { expect(extra).toBe(""); return; }
    for (const e of own) {
      const names = (e.oneOf ?? [e.type]).map((t) => ({ "atk-down": "Attack", "def-down": "Defense", "spd-down": "Speed", "dot-burn": "burn" })[t as "atk-down"]);
      for (const n of names) expect(extra.toLowerCase(), `${id}: ${e.type}`).toContain(n!.toLowerCase());
      expect(extra).toContain(e.apply === "all-enemies" ? "every enemy" : "the target");
      expect(extra).toContain(`for ${e.duration} turns`);
      expect(extra.startsWith(e.chance >= 100 ? (e.type === "dot-burn" ? "Burns" : "Lowers") : e.chance < 50 ? "Small chance" : "Big chance")).toBe(true);
    }
  });

  it("names each variant's own debuff: fire burns, earth lowers Defense or Speed, light and dark one of three, a sure one has no chance", () => {
    expect(skillDescription("emberflen.quick-shot")).toBe("Hits one enemy for normal damage. Small chance to burn the target for 3 turns.");
    expect(skillDescription("solflen.quick-shot")).toBe("Hits one enemy for normal damage. Small chance to lower the target's Defense or Speed for 2 turns.");
    expect(skillDescription("darflen.quick-shot")).toBe("Hits one enemy for normal damage. Small chance to lower the target's Attack, Speed or Defense for 2 turns.");
    expect(skillDescription("ryass.frost-lance")).toBe("Hits one enemy for strong damage. Lowers the target's Speed for 2 turns.");
    expect(skillDescription("walyn.blessing")).toBe("Raises the Attack and Defense of every ally. Big chance to lower every enemy's Defense for 2 turns.");
    expect(skillDescription("mesna.war-roar")).toBe("Raises the caster's own Attack and Speed.");
  });
});
