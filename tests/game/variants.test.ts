/**
 * Elemental variants: one declaration, and everything else derived from it.
 *
 * Most of this runs against INVENTED variants and an invented base, on
 * purpose. Asserting that `nightveil` ends up dark and mythical would pass
 * just as happily against the hand-written entry this replaced — the thing
 * worth proving is that the derivation reads the row, and a row nobody typed
 * before is the only way to show that.
 *
 * The shipped roster gets the checks that must hold for ANY row.
 */

import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG } from "../../src/game/config";
import {
  ELEMENTAL_VARIANTS, buildVariantConfig, validateVariants, variantBaseOf,
  type ElementalVariant,
} from "../../src/game/variants";
import type { HeroConfig } from "../../src/types/entities";
// The palette table itself, so "which elements have a -hot" is read from the
// source of truth rather than copied into this file.
import { BASE_RAMPS, ELEMENT_RAMPS, DEEP_BASES } from "../../web/src/lib/combat/elementRamp";

const BASE: HeroConfig = {
  name: "Basey",
  stats: { hp: 1000, atk: 100, def: 50, spd: 100, critRate: 30, critDmg: 60, acc: 20, res: 10 },
  skills: [
    { id: "basey.swing", name: "Swing", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100 },
    {
      id: "basey.leap", name: "Leap", cooldown: 3, targetType: "all-enemies", damageMultiplier: 90, hits: 2,
      effects: [{ type: "def-down", duration: 2, value: 20, chance: 70, apply: "all-enemies" }],
      auto: { priority: 25 },
    },
    { id: "basey.guard", name: "Guard", cooldown: 4, targetType: "self",
      effects: [{ type: "def-up", duration: 2, value: 30, chance: 100, apply: "self" }] },
  ],
};

const row = (over: Partial<ElementalVariant> = {}): ElementalVariant => ({
  id: "shadowy", name: "Shadowy", base: "basey", element: "dark", rarity: "rare", ...over,
});

describe("buildVariantConfig — what a variant keeps and what it changes", () => {
  it("takes its name and stats from the row, not from the base", () => {
    const v = buildVariantConfig(row({ statDelta: { atk: 15, critRate: -5 } }), BASE);
    expect(v.name).toBe("Shadowy");
    expect(v.stats.atk).toBe(115);
    expect(v.stats.critRate).toBe(25);
    // Untouched stats come across unchanged, and the base is not mutated.
    expect(v.stats.hp).toBe(1000);
    expect(BASE.stats.atk, "the base must not be edited in place").toBe(100);
  });

  it("keeps the SHAPE of every skill — it plays the base's animations", () => {
    const v = buildVariantConfig(row(), BASE);
    expect(v.skills).toHaveLength(BASE.skills.length);
    v.skills.forEach((s, i) => {
      const b = BASE.skills[i]!;
      expect(s.targetType, `skill ${i} target`).toBe(b.targetType);
      expect(s.cooldown, `skill ${i} cooldown`).toBe(b.cooldown);
      expect(s.hits, `skill ${i} hits`).toBe(b.hits);
      expect(s.effects, `skill ${i} effects`).toEqual(b.effects);
      expect(s.auto, `skill ${i} auto policy`).toEqual(b.auto);
    });
  });

  it("rewrites every skill id to the variant, keeping the suffix", () => {
    // A skill id reaches save files, replay logs and spellunlock. Two
    // characters sharing one would make a replay ambiguous about who acted.
    const v = buildVariantConfig(row(), BASE);
    expect(v.skills.map((s) => s.id)).toEqual(["shadowy.swing", "shadowy.leap", "shadowy.guard"]);
  });

  it("defaults skill names to the base's, and overrides them positionally", () => {
    const plain = buildVariantConfig(row(), BASE);
    expect(plain.skills.map((s) => s.name)).toEqual(["Swing", "Leap", "Guard"]);

    const named = buildVariantConfig(row({ skills: [{ name: "Gloom" }, undefined, { name: "Veil" }] }), BASE);
    expect(named.skills.map((s) => s.name)).toEqual(["Gloom", "Leap", "Veil"]);
  });

  it("retunes only the numbers a row names", () => {
    const v = buildVariantConfig(row({ skills: [{ damageMultiplier: 130 }] }), BASE);
    expect(v.skills[0]!.damageMultiplier).toBe(130);
    expect(v.skills[1]!.damageMultiplier, "untouched skills keep the base's numbers").toBe(90);
  });
});

describe("validateVariants — the rows that must be refused", () => {
  const known = new Set(["basey", "other"]);
  const skills = () => 3;
  const check = (v: ElementalVariant) => validateVariants([v], known, skills);

  it("passes a good row", () => {
    expect(validateVariants([row()], known, skills)).toEqual([]);
  });

  it("refuses a base that is not a character", () => {
    expect(check(row({ base: "ghost" })).join()).toMatch(/base "ghost" is not a character/);
  });

  it("refuses a chain — a variant of a variant", () => {
    const a = row({ id: "one", base: "basey" });
    const b = row({ id: "two", base: "one" });
    expect(validateVariants([a, b], known, skills).join()).toMatch(/itself a variant/);
  });

  it("refuses a name with a space", () => {
    // The designer's own rule: one word. "Mohan Nightveil" would split the
    // name from the id, and the id reaches replays.
    expect(check(row({ name: "Mohan Nightveil" })).join()).toMatch(/one word/);
  });

  it("refuses an id that is not lowercase — the id IS the sprite key", () => {
    expect(check(row({ id: "Shadowy" })).join()).toMatch(/lowercase/);
  });

  it("refuses two rows with the SAME NAME, however they are cased", () => {
    // A name is what a player reads - Heroes list, summon reveal, replay - so
    // two rows called the same thing are one character to anyone playing, even
    // though their ids differ and every other check passes.
    const a = row({ id: "one", base: "basey", element: "fire", name: "Dagfira" });
    const b = row({ id: "two", base: "other", element: "fire", name: "dagfira" });
    const problems = validateVariants([a, b], known, skills);
    expect(problems.join()).toMatch(/name "dagfira" is already one's/);
    // and it is ONLY the name that is wrong here: different ids, different
    // bases, so nothing else may fire.
    expect(problems).toHaveLength(1);
  });

  it("lets two rows keep DIFFERENT names", () => {
    // The inverse of the above, on the same pair: change one letter and the
    // whole thing passes. Without this the check could be refusing everything.
    const a = row({ id: "one", base: "basey", element: "fire", name: "Dagfira" });
    const b = row({ id: "two", base: "other", element: "fire", name: "Dagfire" });
    expect(validateVariants([a, b], known, skills)).toEqual([]);
  });

  it("refuses a duplicate id and a self-referencing base", () => {
    expect(validateVariants([row(), row()], known, skills).join()).toMatch(/declared twice/);
    expect(check(row({ id: "basey" })).join()).toMatch(/is its own base/);
  });

  it("refuses more skill overrides than the base has skills", () => {
    expect(check(row({ skills: [{}, {}, {}, {}] })).join()).toMatch(/4 skill overrides but basey has 3/);
  });

  it("refuses a SECOND variant of the same base on the same element", () => {
    // The rule that replaced "a variant may not take its base's own element",
    // and the one thing now keeping two rows from being the same character
    // twice. Two DIFFERENT ids, so this cannot pass on the duplicate-id check
    // instead — which is exactly how it would have gone green by accident.
    const a = row({ id: "onedark", base: "basey", element: "dark" });
    const b = row({ id: "twodark", base: "basey", element: "dark" });
    const out = validateVariants([a, b], known, skills).join();
    expect(out).toMatch(/basey already has a dark variant \(onedark\)/);
    expect(out, "it must not be the duplicate-id rule answering").not.toMatch(/declared twice/);
  });

  it("allows a variant in its base's OWN element — the base is not on the roster", () => {
    // The change this rule exists alongside. `basey` is fire in BASE, and a
    // fire variant of it used to be refused; with bases off the summon roster
    // every character needs one, so it has to pass.
    expect(validateVariants([row({ id: "firey", element: "fire" })], known, skills)).toEqual([]);
  });

  it("refuses a saturation window that is not a window", () => {
    // Both halves fail SILENTLY in the shader rather than loudly: RAMP_GLSL
    // divides by `max(hi - lo, 0.0001)`, so lo >= hi does not blow up - it
    // turns the ramp into a hard step at `lo`, which is a different look
    // arrived at by accident.
    expect(check(row({ sat: [0.5, 0.2] })).join()).toMatch(/lo 0.5 is not below hi 0.2/);
    expect(check(row({ sat: [0.3, 0.3] })).join()).toMatch(/not below/);
    expect(check(row({ sat: [-0.1, 0.5] })).join()).toMatch(/outside \[0, 1\]/);
    expect(check(row({ sat: [0.1, 30] })).join()).toMatch(/outside \[0, 1\]/);
    // ...and passes the one the designer picked for lena.
    expect(check(row({ sat: [0.10, 0.45] }))).toEqual([]);
  });

  it("allows the same element on DIFFERENT bases", () => {
    // Distinct NAMES as well as distinct ids: `row()` defaults to one name, so
    // two rows built from it collide once names are checked - which is not
    // what this test is about.
    const a = row({ id: "onedark", base: "basey", element: "dark", name: "Onedark" });
    const b = row({ id: "twodark", base: "other", element: "dark", name: "Twodark" });
    expect(validateVariants([a, b], known, skills)).toEqual([]);
  });
});

describe("the shipped variants", () => {
  const heroes = DEFAULT_CONFIG.heroes;

  it("every row is valid against the real registry", () => {
    const problems = validateVariants(
      ELEMENTAL_VARIANTS,
      new Set(Object.keys(heroes)),
      (id) => heroes[id]?.skills.length ?? 0,
    );
    expect(problems).toEqual([]);
  });

  it("each one is registered as a real character with its OWN element", () => {
    for (const v of ELEMENTAL_VARIANTS) {
      const t = heroes[v.id];
      expect(t, `${v.id} is not in the registry`).toBeDefined();
      expect(t!.element).toBe(v.element);
      expect(t!.rarity).toBe(v.rarity);
      expect(t!.name).toBe(v.name);
    }
  });

  it("shares no skill id with its base", () => {
    for (const v of ELEMENTAL_VARIANTS) {
      const mine = new Set(heroes[v.id]!.skills.map((s) => s.id));
      for (const s of heroes[v.base]!.skills) {
        expect(mine, `${v.id} reuses ${v.base}'s skill id ${s.id}`).not.toContain(s.id);
      }
    }
  });

  it("is summonable unless it is blocked, and blocked ones say why", () => {
    const pool = new Set(Object.values(DEFAULT_CONFIG.summon.pool).flat());
    for (const v of ELEMENTAL_VARIANTS) {
      if (v.blocked) {
        // A blocked variant is a full character that simply cannot be obtained
        // yet. Both halves matter: out of the pool, and a reason worth reading
        // — "true" would tell nobody in a month why it was hidden.
        expect(pool, `${v.id} is blocked but a scroll can still return it`).not.toContain(v.id);
        expect(v.blocked.length, `${v.id} is blocked with no reason given`).toBeGreaterThan(10);
      } else {
        expect(pool, v.id).toContain(v.id);
      }
    }
  });

  it("a blocked variant is still a complete character", () => {
    // The point of blocking rather than deleting: the work stays done. If a
    // blocked row could skip having a template, unblocking it later would mean
    // rebuilding a character rather than deleting one field.
    for (const v of ELEMENTAL_VARIANTS.filter((x) => x.blocked)) {
      const t = heroes[v.id];
      expect(t, `${v.id} is blocked AND missing from the registry`).toBeDefined();
      expect(t!.skills.length, `${v.id} has no skills`).toBeGreaterThan(0);
      expect(t!.element).toBe(v.element);
    }
  });

  it("has at most one variant per (base, element)", () => {
    // What replaced "no variant shares an element with its base". That rule
    // held while a base was obtainable and WAS its own element's variant; once
    // the base is off the roster every character needs a row in its own
    // element too, and the only thing left to enforce is that there is exactly
    // one of them. Checked on the shipped rows here, and refused at the source
    // by validateVariants — see its own test above for the inverse.
    const seen = new Map<string, string>();
    const dupes: string[] = [];
    for (const v of ELEMENTAL_VARIANTS) {
      const slot = `${v.base}/${v.element}`;
      const taken = seen.get(slot);
      if (taken) dupes.push(`${v.id} and ${taken} are both ${v.base}/${v.element}`);
      else seen.set(slot, v.id);
    }
    expect(dupes).toEqual([]);
  });

  it("variantBaseOf answers for a variant and stays quiet for everyone else", () => {
    for (const v of ELEMENTAL_VARIANTS) expect(variantBaseOf(v.id)).toBe(v.base);
    expect(variantBaseOf("mohan")).toBeUndefined();
  });
});

describe("hanca has one variant in every element", () => {
  // The SECOND full set (2026-09-22), and the first decided as a set: one
  // look for all eight, picked off a rendered strip. Pinned the same way
  // dagerna's is, and separately from hers, because "the shape the roster is
  // heading for" is only a shape once more than one base has it.
  const mine = ELEMENTAL_VARIANTS.filter((v) => v.base === "hanca");
  const ELEMENTS = ["fire", "water", "wind", "earth", "ice", "lightning", "light", "dark"];

  it("covers all eight elements, once each", () => {
    expect(mine).toHaveLength(8);
    expect([...mine.map((v) => v.element)].sort()).toEqual([...ELEMENTS].sort());
  });

  it("shares the one look the designer signed off", () => {
    for (const v of mine) {
      expect(v.floor, `${v.id} floor`).toBe(0.70);
      // 0.05..0.60 since 2026-09-27, widened from the 0.15..0.35 that had held
      // since 2026-09-23 - and NOT back to the full window that one rejected.
      // The old note's point stands: a narrow window is what lets her hair's
      // root-to-tip gradient cross the ramp, and the wide one read as one flat
      // colour. This middle one keeps about 91% of that gradient (L* spread
      // over her hair goes 14.6 -> 12.6 on fire, 19.5 -> 18.0 on water) while
      // taking 13-18 L* off a mean that was reading as fluorescent. See
      // BASE_RAMPS.hanca for the numbers and for what was swept first.
      expect(v.window, `${v.id} window`).toEqual([0.05, 0.60]);
      expect(v.level, `${v.id} level`).toBe(5);
      expect(v.lift, `${v.id} lift`).toBe(0.35);
      expect(v.rarity, `${v.id} rarity`).toBe("rare");
    }
  });

  it("carries her BASE's floor and window, not numbers of its own", () => {
    // ORIGIN: the eight were judged on top of what BASE_RAMPS.hanca already
    // draws, so if that row is retuned and these are not, the strip the
    // designer approved stops describing either of them.
    const base = BASE_RAMPS["hanca"]!;
    expect(base.floor, "BASE_RAMPS.hanca has no floor to inherit").toBeDefined();
    for (const v of mine) {
      expect(v.floor, `${v.id} drifted from the base's floor`).toBe(base.floor);
      expect(v.window, `${v.id} drifted from the base's window`).toEqual(base.window);
      expect(v.level, `${v.id} drifted from the base's level`).toBe(base.level);
    }
  });

  it("takes a -hot palette wherever ELEMENT_RAMPS has one, and none where it does not", () => {
    for (const v of mine) {
      const hot = `${v.element}-hot`;
      if (ELEMENT_RAMPS[hot]) expect(v.ramp, `${v.id} should use ${hot}`).toBe(hot);
      else expect(v.ramp, `${v.id}: no ${hot} exists, so no ramp belongs on the row`).toBeUndefined();
    }
  });

  it("every name lowercases to its own id", () => {
    // Not cosmetic. `idOfDisplayName` turns a name back into an id, and a row
    // whose name does not lowercase to its id makes that lookup answer with a
    // character that does not exist - which is how Dagfira was found.
    for (const v of mine) expect(v.name.toLowerCase(), `${v.id} vs ${v.name}`).toBe(v.id);
  });

  it("blocks its OWN element and puts the other seven in the pool", () => {
    // The shape every set takes since the bases left SUMMONABLE (2026-09-25).
    // Read from the base's own element rather than a named row, so a set whose
    // elements are reshuffled is still checked against the rule.
    const pool = new Set(Object.values(DEFAULT_CONFIG.summon.pool).flat());
    expect(pool.size, "the premise: the pool is not empty").toBeGreaterThan(0);
    const own = DEFAULT_CONFIG.heroes["hanca"]?.element;
    expect(own, `${"hanca"} must declare an element`).toBeTruthy();
    for (const v of mine) {
      if (v.element === own) {
        expect(v.blocked, `${v.id} is ${"hanca"}'s own element and must stay blocked`).toBeTruthy();
        expect(v.blocked, `${v.id} must say why in its own words, not a shared string`)
          .toContain(`${"hanca"} IS ${own}`);
        expect(pool, `${v.id} is blocked but summonable`).not.toContain(v.id);
      } else {
        expect(v.blocked, `${v.id} should be obtainable now`).toBeUndefined();
        expect(pool, `${v.id} is unblocked but not in the pool`).toContain(v.id);
      }
    }
    // The premise on the other side: exactly one row is the own-element one, so
    // "the rest are in" is not vacuously true of a set with no own element.
    expect(mine.filter((v) => v.element === own)).toHaveLength(1);
  });

  it("is blocked for a reason dagerna's fire row is not, and the reason is her element", () => {
    // ORIGIN, not a restatement of the rows. dagerna keeps ONE row obtainable
    // because she is wind and that row is fire - a different character beside
    // her. hanca IS fire, so an obtainable fire row would be a second fire
    // hunter off one set of sheets. This asserts the two facts that make the
    // two sets differ, so that copying dagerna's shape onto a base whose own
    // element is the unblocked one fails here.
    const pool = new Set(Object.values(DEFAULT_CONFIG.summon.pool).flat());
    expect(DEFAULT_CONFIG.heroes["hanca"]!.element, "hanca's own element").toBe("fire");
    expect(DEFAULT_CONFIG.heroes["dagerna"]!.element, "dagerna's own element").toBe("wind");
    const dagFire = ELEMENTAL_VARIANTS.find((v) => v.base === "dagerna" && v.element === "fire")!;
    expect(dagFire.blocked, "dagerna's fire row is the one that stays obtainable").toBeUndefined();
    expect(pool).toContain(dagFire.id);
    const hancaFire = mine.find((v) => v.element === "fire")!;
    expect(hancaFire.id).toBe("fanca");
    expect(hancaFire.blocked, "hanca's fire row duplicates her own element and waits").toBeTruthy();
    expect(pool).not.toContain("fanca");
  });
});

describe("the looks picked off the head avatars on 2026-09-30", () => {
  // Three sets retuned in one round, each decided by the designer on the whole
  // avatar in all eight variants, and each moving the battle with it because a
  // row is shared. What is pinned is the decision, row by row, so a later
  // "tidy-up to match the others" has to delete a line that says why not.
  const of = (base: string) => Object.fromEntries(ELEMENTAL_VARIANTS.filter((v) => v.base === base).map((v) => [v.element, v]));
  const look = (v: { ramp?: string; floor?: number; lift?: number; window?: [number, number] }) =>
    ({ ramp: v.ramp, floor: v.floor, lift: v.lift, window: v.window });

  it("every palette a row names exists - a typo would draw the element's own instead, silently", () => {
    for (const v of ELEMENTAL_VARIANTS) {
      if (v.ramp) expect(ELEMENT_RAMPS[v.ramp], `${v.id} names ${v.ramp}`).toBeDefined();
    }
  });

  it("feekin: floor 0.85, lift 0.15 and the rich set, with earth left as the model", () => {
    const f = of("feekin");
    for (const el of ["fire", "water", "wind", "ice", "lightning", "dark"]) {
      expect(look(f[el]!), el).toEqual({ ramp: `${el}-rich`, floor: 0.85, lift: 0.15, window: undefined });
    }
    // light-steel stays; the window [0, 0.36] lifts it onto its light stops (2026-10-02)
    expect(look(f.light!)).toEqual({ ramp: "light-steel", floor: 0.85, lift: 0.15, window: [0, 0.36] });
    expect(look(f.earth!)).toEqual({ ramp: "earth-hot", floor: 0.40, lift: 0.35, window: undefined });
  });

  it("grayet: fire and water as they were, wind softer with the one window, the rest soft", () => {
    const g = of("grayet");
    expect(look(g.fire!)).toEqual({ ramp: "fire-hot", floor: 1.00, lift: undefined, window: undefined });
    expect(look(g.water!)).toEqual({ ramp: "water-hot", floor: 1.00, lift: 0.55, window: undefined });
    expect(look(g.wind!)).toEqual({ ramp: "wind-softer", floor: 1.00, lift: undefined, window: [0, 1.1] });
    expect(look(g.earth!)).toEqual({ ramp: "earth-hot", floor: 1.00, lift: 0.35, window: undefined });
    expect(look(g.ice!)).toEqual({ ramp: "ice-soft", floor: 1.00, lift: undefined, window: undefined });
    expect(look(g.lightning!)).toEqual({ ramp: "lightning-soft", floor: 1.00, lift: undefined, window: undefined });
    expect(look(g.light!)).toEqual({ ramp: "light-soft", floor: 1.00, lift: undefined, window: undefined });
    expect(look(g.dark!)).toEqual({ ramp: "dark-soft", floor: 1.00, lift: 0.35, window: undefined });
  });

  it("lena: soft on fire, lightning and light; softer on water, wind and ice; earth and dark as they were", () => {
    const l = of("lena");
    for (const v of Object.values(l)) expect(v.sat, `${v.id} keeps her own saturation window`).toEqual([0.10, 0.45]);
    expect(look(l.fire!)).toEqual({ ramp: "fire-soft", floor: undefined, lift: 0.35, window: undefined });
    expect(look(l.water!)).toEqual({ ramp: "water-softer", floor: undefined, lift: 0.15, window: [0, 1.1] });
    expect(look(l.wind!)).toEqual({ ramp: "wind-softer", floor: undefined, lift: 0.15, window: [0, 1.1] });
    expect(look(l.earth!)).toEqual({ ramp: "earth-hot", floor: undefined, lift: 0.35, window: undefined });
    expect(look(l.ice!)).toEqual({ ramp: "ice-softer", floor: undefined, lift: 0.15, window: undefined });
    expect(look(l.lightning!)).toEqual({ ramp: "lightning-soft", floor: undefined, lift: undefined, window: undefined });
    expect(look(l.light!)).toEqual({ ramp: "light-soft", floor: undefined, lift: undefined, window: undefined });
    expect(look(l.dark!)).toEqual({ ramp: "dark-hot", floor: undefined, lift: 0.35, window: undefined });
  });

  it("no window goes past 1.1 - 1.5 was tried on grayet and rejected as flat", () => {
    for (const v of ELEMENTAL_VARIANTS) {
      if (v.window) expect(v.window[1], `${v.id} window top`).toBeLessThanOrEqual(1.1);
    }
  });
});

describe("dagerna has one variant in every element", () => {
  // Eight rows landed at once (2026-09-21) and they are the first set where
  // every element is covered for one base, which is the shape the roster is
  // heading for. What is worth pinning is the part a typo breaks silently.
  const mine = ELEMENTAL_VARIANTS.filter((v) => v.base === "dagerna");
  const ELEMENTS = ["fire", "water", "wind", "earth", "ice", "lightning", "light", "dark"];

  it("covers all eight elements, once each", () => {
    expect(mine).toHaveLength(8);
    expect([...mine.map((v) => v.element)].sort()).toEqual([...ELEMENTS].sort());
  });

  it("shares the one look the designer signed off", () => {
    // Picked off a rendered strip, not derived - so a row that drifts from it
    // is a mistake rather than a decision, and this is what says so.
    //
    // The floor moved 0.40 -> 0.70 on 2026-09-23, all eight together. Both
    // earlier looks at 0.70 were taken in a Sprite Lab that was linearising
    // the sheet twice, which flattened and darkened exactly the trims the
    // decision was about; re-measured through the offscreen probe at battle
    // size, 0.70 takes her back-view fire identity 940% -> 1249% and chroma
    // 26.8 -> 35.5. The reasoning is on her fire row in src/game/variants.ts.
    //
    // The window moved [0.03, 0.54] -> [0.05, 0.60] on 2026-09-28, all eight
    // together, the designer's pick off her head avatar; the numbers are in
    // THE WINDOW WIDENED in src/game/variants.ts.
    //
    // The floor moved 0.70 -> 1.00 on 2026-09-28, all eight, and lightning and
    // light split off to window [0.05, 0.75]: see FLOOR 1.00 and LIGHTNING AND
    // LIGHT in src/game/variants.ts. Their window is pinned by element, not by
    // id, so a row that changes element does not slip past.
    //
    // Light narrowed to [0.05, 0.26] on 2026-10-02: at 0.75 her near-black
    // hair stayed on light-steel's dark stops and read as slate grey, not
    // light (LIGHT HAS TO BE LIGHT in src/game/variants.ts).
    const WINDOW: Record<string, [number, number]> = { lightning: [0.05, 0.75], light: [0.05, 0.26] };
    for (const v of mine) {
      expect(v.floor, `${v.id} floor`).toBe(1.00);
      expect(v.window, `${v.id} window`).toEqual(WINDOW[v.element] ?? [0.05, 0.60]);
      expect(v.level, `${v.id} level`).toBe(5);
      expect(v.rarity, `${v.id} rarity`).toBe("epic");
    }
  });

  it("takes a -hot palette wherever ELEMENT_RAMPS has one, and none where it does not", () => {
    // ORIGIN, not a copy of the rows: which palettes exist is read out of
    // ELEMENT_RAMPS itself, so a row naming a palette that was deleted, or
    // leaving one off after a `lightning-hot` is added, both fail here.
    //
    // ONE DECLARED EXCEPTION: light is on `light-steel` since 2026-09-28, the
    // palette built for a character the shipped `light` bleaches (LIGHTNING
    // AND LIGHT in src/game/variants.ts). Named here rather than loosened, so
    // any OTHER row without a -hot palette still has to leave `ramp` off.
    const EXCEPT: Record<string, string> = { light: "light-steel" };
    for (const v of mine) {
      const hot = `${v.element}-hot`;
      const own = EXCEPT[v.element];
      if (own) {
        expect(ELEMENT_RAMPS[own], `${own} must exist`).toBeDefined();
        expect(v.ramp, `${v.id} should use ${own}`).toBe(own);
      } else if (ELEMENT_RAMPS[hot]) expect(v.ramp, `${v.id} should use ${hot}`).toBe(hot);
      else expect(v.ramp, `${v.id}: no ${hot} exists, so no ramp belongs on the row`).toBeUndefined();
    }
    // and the premise is real: some DO exist and some do NOT, or this asserts
    // only one of its two branches.
    expect(ELEMENT_RAMPS["fire-hot"]).toBeDefined();
    expect(ELEMENT_RAMPS["lightning-hot"]).toBeUndefined();
    expect(ELEMENT_RAMPS["light-hot"]).toBeUndefined();
  });

  it("blocks its OWN element and puts the other seven in the pool", () => {
    // The shape every set takes since the bases left SUMMONABLE (2026-09-25).
    // Read from the base's own element rather than a named row, so a set whose
    // elements are reshuffled is still checked against the rule.
    const pool = new Set(Object.values(DEFAULT_CONFIG.summon.pool).flat());
    expect(pool.size, "the premise: the pool is not empty").toBeGreaterThan(0);
    const own = DEFAULT_CONFIG.heroes["dagerna"]?.element;
    expect(own, `${"dagerna"} must declare an element`).toBeTruthy();
    for (const v of mine) {
      if (v.element === own) {
        expect(v.blocked, `${v.id} is ${"dagerna"}'s own element and must stay blocked`).toBeTruthy();
        expect(v.blocked, `${v.id} must say why in its own words, not a shared string`)
          .toContain(`${"dagerna"} IS ${own}`);
        expect(pool, `${v.id} is blocked but summonable`).not.toContain(v.id);
      } else {
        expect(v.blocked, `${v.id} should be obtainable now`).toBeUndefined();
        expect(pool, `${v.id} is unblocked but not in the pool`).toContain(v.id);
      }
    }
    // The premise on the other side: exactly one row is the own-element one, so
    // "the rest are in" is not vacuously true of a set with no own element.
    expect(mine.filter((v) => v.element === own)).toHaveLength(1);
  });

  it("keeps embergern's id and name, which the pool change did not touch", () => {
    const fire = mine.find((v) => v.element === "fire")!;
    expect(fire.id, "the id is the sprite key and must not have moved").toBe("embergern");
    expect(fire.name, "only the name changed").toBe("Dagfira");
  });
});

describe("flena has one variant in every element, five of them on the shared -deep set", () => {
  // The SIXTH full set, and the first that needed palettes the shipped table
  // did not have. What is pinned here is not the colours - those live in
  // ELEMENT_RAMPS with the measurements behind them - but the two facts that
  // make a SHARED set safe: that her rows reach for them, and that only the
  // bases on ELEMENT_RAMPS' own list may.
  const mine = ELEMENTAL_VARIANTS.filter((v) => v.base === "flena");
  const ELEMENTS = ["fire", "water", "wind", "earth", "ice", "lightning", "light", "dark"];
  /** Read out of the TABLE, never listed here: a sixth `-deep` palette added
   *  tomorrow is covered by every test below without anyone editing this file. */
  const DEEP = Object.keys(ELEMENT_RAMPS).filter((k) => k.endsWith("-deep"));

  it("covers all eight elements, once each", () => {
    expect(mine).toHaveLength(8);
    expect([...mine.map((v) => v.element)].sort()).toEqual([...ELEMENTS].sort());
  });

  it("shares the one look the designer signed off, and carries no other knob", () => {
    for (const v of mine) {
      expect(v.floor, `${v.id} floor`).toBe(0.60);
      expect(v.level, `${v.id} level`).toBe(5);
      expect(v.lift, `${v.id} lift`).toBe(0.55);
      expect(v.rarity, `${v.id} rarity`).toBe("common");
      // The search that produced the palettes ruled these out explicitly - a
      // row that quietly grows one is a different decision from the one taken.
      expect(v.window, `${v.id} must have no window`).toBeUndefined();
      expect(v.windowLine, `${v.id} must have no windowLine`).toBeUndefined();
      expect(v.sat, `${v.id} must have no sat`).toBeUndefined();
      expect(v.floorBase, `${v.id} must have no floorBase`).toBeUndefined();
    }
  });

  it("ONLY THE BASES ON THE LIST MAY DRAW A -deep PALETTE, and every one of them must be drawn", () => {
    // The guard the whole idea rests on. These five exist because ELEMENT_RAMPS
    // is shared and editing `lightning` for one character would have repainted
    // longbo, mohan and the rest; a third base quietly pointing at `ice-deep`
    // would put that sharing straight back, one row at a time. They are shared
    // ON PURPOSE and only by the bases named here, which is the difference
    // between a set and a free-for-all.
    expect(DEEP.length, "the premise: -deep palettes exist to be misused")
      .toBeGreaterThan(0);
    const strays = ELEMENTAL_VARIANTS
      .filter((v) => !DEEP_BASES.has(v.base) && v.ramp && DEEP.includes(v.ramp))
      .map((v) => `${v.id} (${v.base}) -> ${v.ramp}`);
    expect(strays, "a -deep palette belongs to the listed bases and to nobody else").toEqual([]);
    // And the other half of it: every one of them is actually drawn by somebody
    // on the list, so a palette nobody uses cannot sit there looking load-bearing.
    const used = new Set(
      ELEMENTAL_VARIANTS.filter((v) => DEEP_BASES.has(v.base)).map((v) => v.ramp),
    );
    for (const k of DEEP) expect(used, `${k} is declared but no listed base draws it`).toContain(k);
    // The list itself has to mean something: a base on it that has no rows at
    // all would let the sweep above pass while covering nothing.
    for (const b of DEEP_BASES) {
      expect(ELEMENTAL_VARIANTS.some((v) => v.base === b), `${b} is listed but has no variants`)
        .toBe(true);
    }
  });

  it("takes the deep palette for the four that needed one and the shipped -hot for the three that did not", () => {
    // ORIGIN: which side a row falls on is read from ELEMENT_RAMPS - does a
    // `<element>-deep` exist? - not from a list copied into this test. Adding
    // `water-deep` to the table without repointing her water row fails here.
    //
    // ONE DECLARED EXCEPTION: light is on `light-soft` since 2026-10-02 - the
    // deep palette left her hair grey-olive, darker than her own blond.
    const EXCEPT: Record<string, string> = { light: "light-soft" };
    for (const v of mine) {
      const own = `${v.element}-deep`;
      if (EXCEPT[v.element]) {
        expect(v.ramp, `${v.id} should use ${EXCEPT[v.element]}`).toBe(EXCEPT[v.element]);
      } else if (ELEMENT_RAMPS[own]) {
        expect(v.ramp, `${v.id} should draw ${own}`).toBe(own);
      } else {
        const hot = `${v.element}-hot`;
        expect(ELEMENT_RAMPS[hot], `${v.id}: ${hot} must exist for this branch to mean anything`)
          .toBeDefined();
        expect(v.ramp, `${v.id} keeps the shipped ${hot}`).toBe(hot);
      }
    }
  });

  it("blocks its OWN element and puts the other seven in the pool", () => {
    // The shape every set takes since the bases left SUMMONABLE (2026-09-25).
    // Read from the base's own element rather than a named row, so a set whose
    // elements are reshuffled is still checked against the rule.
    const pool = new Set(Object.values(DEFAULT_CONFIG.summon.pool).flat());
    expect(pool.size, "the premise: the pool is not empty").toBeGreaterThan(0);
    const own = DEFAULT_CONFIG.heroes["flena"]?.element;
    expect(own, `${"flena"} must declare an element`).toBeTruthy();
    for (const v of mine) {
      if (v.element === own) {
        expect(v.blocked, `${v.id} is ${"flena"}'s own element and must stay blocked`).toBeTruthy();
        expect(v.blocked, `${v.id} must say why in its own words, not a shared string`)
          .toContain(`${"flena"} IS ${own}`);
        expect(pool, `${v.id} is blocked but summonable`).not.toContain(v.id);
      } else {
        expect(v.blocked, `${v.id} should be obtainable now`).toBeUndefined();
        expect(pool, `${v.id} is unblocked but not in the pool`).toContain(v.id);
      }
    }
    // The premise on the other side: exactly one row is the own-element one, so
    // "the rest are in" is not vacuously true of a set with no own element.
    expect(mine.filter((v) => v.element === own)).toHaveLength(1);
  });

  it("keeps emberflen's id, because a save file holds the id and a player reads the name", () => {
    const fire = mine.find((v) => v.element === "fire")!;
    expect(fire.id, "the id is the sprite key and must not have moved").toBe("emberflen");
    expect(fire.name, "only the name changed").toBe("Fireflen");
  });
});

describe("the summon pool after the bases left it (2026-09-25)", () => {
  // The three per-character blocks above each check their own set. This checks
  // the SHAPE across every base that has one, including the seven with no
  // describe of their own - longbo, mohan, memfis, lena, ryass, grayet, feekin
  // - so a set cannot be unblocked wrongly just because nobody wrote it a test.
  const pool = new Set(Object.values(DEFAULT_CONFIG.summon.pool).flat());
  const bases = [...new Set(ELEMENTAL_VARIANTS.map((v) => v.base))].sort();

  it("has no BASE character left in it", () => {
    // A base standing beside its own eight is the same character twelve times,
    // and the one it duplicates is whichever variant shares its element.
    expect(bases.length, "the premise: bases with sets exist").toBeGreaterThan(5);
    for (const b of bases) {
      expect(pool, `${b} is a base and must not be summonable`).not.toContain(b);
    }
  });

  it("blocks exactly one row per base - the base's own element - and no other", () => {
    for (const b of bases) {
      const own = DEFAULT_CONFIG.heroes[b]?.element;
      expect(own, `${b} must declare an element`).toBeTruthy();
      const rows = ELEMENTAL_VARIANTS.filter((v) => v.base === b);
      const blocked = rows.filter((v) => v.blocked);
      expect(blocked.map((v) => v.id), `${b}: only the own-element row may be blocked`)
        .toEqual(rows.filter((v) => v.element === own).map((v) => v.id));
      for (const v of rows) {
        if (v.blocked) expect(pool, `${v.id} is blocked but summonable`).not.toContain(v.id);
        else expect(pool, `${v.id} is unblocked but missing from the pool`).toContain(v.id);
      }
    }
  });

  it("carries no trace of the generic reason, because the step it named has happened", () => {
    // Every row used to say it would enter the pool "together with removing the
    // bases from SUMMONABLE". That step is done, so a row still saying it would
    // be waiting for something that already happened.
    const stale = ELEMENTAL_VARIANTS
      .filter((v) => v.blocked?.includes("removing the bases from SUMMONABLE"))
      .map((v) => v.id);
    expect(stale, "these rows wait for a step that has already been taken").toEqual([]);
  });

  it("fills every rarity tier, so no roll can hit an empty one", () => {
    // summon.ts throws EMPTY_SUMMON_POOL on a tier with no candidates, and pity
    // forces a legendary every 30th summon - an empty tier is a crash, not a gap.
    for (const [rarity, ids] of Object.entries(DEFAULT_CONFIG.summon.pool)) {
      expect((ids as string[]).length, `${rarity} has nobody in it`).toBeGreaterThan(0);
    }
  });
});
