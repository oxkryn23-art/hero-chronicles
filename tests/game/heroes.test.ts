/**
 * Class stat modifiers (`applyClassMods`): relative % multipliers on a hero's
 * class-unique stat + a few others, applied BEFORE gear in the stat pipeline.
 * No-op for classless units (monsters); never bumps a legitimately-0 percent-style
 * stat (crit/acc/res) up to 1 just because a modifier touched it.
 */

import { describe, it, expect } from "vitest";
import { applyClassMods, buildPlayerTeam, statsAtLevel } from "../../src/game/heroes";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import type { Stats } from "../../src/types/entities";

const NOW = 1_000_000;

// Roster unification, Phase 2 (2026-08-28): this whole file used to lean on
// the legacy knight(mage)/cleric(cleric)/rogue(hunter)/mage/goblin templates
// as convenient, already-existing examples of each class-mod branch — all 5
// were removed (see config.ts's own HEROES comment). Substituted with
// whatever's live today: ryass/grayet (mage), lena (cleric), flena/dagerna
// (hunter), skeleton (classless). No warrior-class hero exists in the live
// roster either before or after this change (the file's own pre-existing
// "class shapes growth" test already worked around that via a synthetic
// `{...tpl, class: "warrior"}` override, kept below) — `applyClassMods`
// itself takes a plain `Stats` object + an explicit class override, so it
// was never actually coupled to any one hero's own declared class anyway.

describe("applyClassMods", () => {
  it("is a no-op for classless units (monsters)", () => {
    const base = statsAtLevel(DEFAULT_CONFIG.heroes.skeleton!, 5); // skeleton has no `class`
    expect(applyClassMods(base, undefined)).toEqual(base);
  });

  it("mage: +20% unique stat (atk), -10% def, +15% critDmg, -15% resistance, -15% hp", () => {
    const base = statsAtLevel(DEFAULT_CONFIG.heroes.ryass!, 5);
    const mod = applyClassMods(base, "mage");
    expect(mod.atk).toBe(Math.max(1, Math.floor(base.atk * 1.2)));
    expect(mod.def).toBe(Math.max(1, Math.floor(base.def * 0.9)));
    expect(mod.critDmg).toBe(Math.floor(base.critDmg * 1.15));
    expect(mod.res).toBe(Math.floor(base.res * 0.85));
    expect(mod.hp).toBe(Math.max(1, Math.floor(base.hp * 0.85)));
    expect(mod.spd).toBe(base.spd); // untouched
  });

  it("warrior: a legitimately-0 ACC stat must stay 0, not bump up to 1", () => {
    // No live template has base.acc === 0 (checked all of them) — a literal
    // Stats object isolates the floor behavior directly, which is what this
    // test is actually about (applyClassMods takes plain Stats, not a
    // template, so it was never coupled to any specific hero's own data).
    const base: Stats = { hp: 1000, atk: 100, def: 60, spd: 100, critRate: 15, critDmg: 50, acc: 0, res: 20 };
    const mod = applyClassMods(base, "warrior");
    expect(mod.acc).toBe(0); // floored at 0, NOT forced up to 1
    expect(mod.atk).toBe(Math.max(1, Math.floor(base.atk * 0.85))); // strength -15%
    expect(mod.def).toBe(Math.max(1, Math.floor(base.def * 1.2)));
    expect(mod.hp).toBe(Math.max(1, Math.floor(base.hp * 1.15)));
    expect(mod.spd).toBe(Math.max(1, Math.floor(base.spd * 0.85)));
    expect(mod.res).toBe(Math.floor(base.res * 1.1));
  });

  it("hunter: +5% unique stat (atk), +15% spd, -10% critDmg — others untouched", () => {
    const base = statsAtLevel(DEFAULT_CONFIG.heroes.flena!, 5);
    const mod = applyClassMods(base, "hunter");
    expect(mod.atk).toBe(Math.max(1, Math.floor(base.atk * 1.05)));
    expect(mod.spd).toBe(Math.max(1, Math.floor(base.spd * 1.15)));
    expect(mod.critDmg).toBe(Math.floor(base.critDmg * 0.9));
    expect(mod.def).toBe(base.def);
    expect(mod.hp).toBe(base.hp);
  });

  it("cleric: +15% unique stat (atk/holy), -15% def, -15% hp, +10% resistance, +15% spd", () => {
    const base = statsAtLevel(DEFAULT_CONFIG.heroes.lena!, 5);
    const mod = applyClassMods(base, "cleric");
    expect(mod.atk).toBe(Math.max(1, Math.floor(base.atk * 1.15)));
    expect(mod.def).toBe(Math.max(1, Math.floor(base.def * 0.85)));
    expect(mod.hp).toBe(Math.max(1, Math.floor(base.hp * 0.85)));
    expect(mod.res).toBe(Math.floor(base.res * 1.1));
    expect(mod.spd).toBe(Math.max(1, Math.floor(base.spd * 1.15)));
  });
});

describe("statsAtLevel flat-growth model (classed heroes)", () => {
  const L = DEFAULT_CONFIG.leveling;

  it("classed hero = baseByRarity + gainByClass × rarityGainMult × (level-1); SPD grows", () => {
    const ryass = DEFAULT_CONFIG.heroes.ryass!; // epic mage
    const lvl = 10;
    const got = statsAtLevel(ryass, lvl, L);
    const base = L.baseByRarity.epic;
    const gain = L.gainByClass.mage;
    const mult = L.rarityGainMult.epic;
    expect(got.hp).toBe(Math.floor(base.hp + gain.hp * mult * (lvl - 1)));
    expect(got.atk).toBe(Math.floor(base.atk + gain.atk * mult * (lvl - 1)));
    expect(got.def).toBe(Math.floor(base.def + gain.def * mult * (lvl - 1)));
    expect(got.spd).toBe(Math.floor(base.spd + gain.spd * mult * (lvl - 1)));
    // Crit stays a flat identity stat (NO rarity scaling); ACC gets only the
    // small flat rarity perk; RES gets the perk AND a small per-level gain.
    expect(got.critRate).toBe(ryass.base.critRate);
    expect(got.critDmg).toBe(ryass.base.critDmg);
    expect(got.acc).toBe(ryass.base.acc + L.accResBonusByRarity.epic);
    expect(got.res).toBe(
      Math.floor(ryass.base.res + L.accResBonusByRarity.epic + gain.res * mult * (lvl - 1)),
    );
  });

  it("crit never scales with level (a classed hero at lvl 1 vs 20)", () => {
    // Not actually about rarity (this template's own rarity never changes) —
    // it's checking level-invariance of the flat identity stats.
    const dagerna = DEFAULT_CONFIG.heroes.dagerna!; // epic hunter
    const low = statsAtLevel(dagerna, 1, L);
    const high = statsAtLevel(dagerna, 20, L);
    expect(high.critRate).toBe(low.critRate);
    expect(high.critDmg).toBe(low.critDmg);
    // The perk table itself stays "trosku" — single digits, monotonic.
    expect(L.accResBonusByRarity.common).toBe(0);
    expect(L.accResBonusByRarity.mythical).toBeLessThanOrEqual(10);
  });

  it("level 1 = exactly the rarity base block", () => {
    // Read the block through the hero's OWN rarity rather than naming one.
    // This used to say `grayet` / `baseByRarity.epic`, and broke the day the
    // designer's rarity table made her legendary — a test that only held while
    // one hero kept one rarity was testing the roster, not the model.
    const mage = DEFAULT_CONFIG.heroes.grayet!;
    const got = statsAtLevel(mage, 1, L);
    expect({ hp: got.hp, atk: got.atk, def: got.def, spd: got.spd })
      .toEqual(L.baseByRarity[mage.rarity]);
  });

  it("class shapes growth: mage gains ATK fast, warrior gains DEF fast (same rarity)", () => {
    // No warrior is in the live roster — contrast the same template against
    // both classes via an override (applyClassMods/statsAtLevel only ever
    // read `.class` off whatever's passed in, never coupled to a real hero).
    const tpl = DEFAULT_CONFIG.heroes.grayet!; // epic
    const asMage = statsAtLevel({ ...tpl, class: "mage" }, 20, L);
    const asWarrior = statsAtLevel({ ...tpl, class: "warrior" }, 20, L);
    expect(asMage.atk).toBeGreaterThan(asWarrior.atk);
    expect(asWarrior.def).toBeGreaterThan(asMage.def);
    expect(asWarrior.hp).toBeGreaterThan(asMage.hp);
  });

  it("classless monsters keep the legacy growthPct model (SPD flat), even with leveling passed", () => {
    const skeleton = DEFAULT_CONFIG.heroes.skeleton!;
    const withLeveling = statsAtLevel(skeleton, 7, L);
    const legacy = statsAtLevel(skeleton, 7);
    expect(withLeveling).toEqual(legacy);
    expect(withLeveling.spd).toBe(skeleton.base.spd); // monsters don't gain SPD
  });
});

describe("buildPlayerTeam composes class mods before gear", () => {
  it("a fresh ryass's battle-ready ATK reflects the mage +20% mod (no gear yet)", () => {
    // Roster unification, Phase 2 (2026-08-28): knight (the original example
    // here) was removed entirely (see config.ts's own HEROES comment) —
    // ryass is a still-live, real mage-class hero, same test intent.
    const account = createAccount("p1", NOW, DEFAULT_CONFIG, [
      { instanceId: "h-ryass", heroId: "ryass", level: 5, xp: 0, unlockedSpells: 1 },
    ]);
    const ryass = account.heroes.find((h) => h.heroId === "ryass")!;
    const team = buildPlayerTeam(account, [ryass.instanceId], DEFAULT_CONFIG);
    const base = statsAtLevel(DEFAULT_CONFIG.heroes.ryass!, ryass.level, DEFAULT_CONFIG.leveling);
    expect(team[0]!.stats.atk).toBe(Math.max(1, Math.floor(base.atk * 1.2)));
  });
});
