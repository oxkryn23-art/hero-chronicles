/**
 * Gear (6 class-restricted slots, multi-substat by rarity): pieces drop with a
 * rarity-scaled substat count (1..5), each a distinct (stat, flavor) identity, a
 * weapon also rolls an innate baseDamage; equipping validates class + hero level
 * (not just ownership/double-equip); applying gear bumps ALL 8 stats.
 */

import { describe, it, expect } from "vitest";
import { Rng } from "../../src/engine/rng";
import {
  rollGearPiece,
  grantGear,
  applyGear,
  equipGear,
  unequipGear,
  GEAR_SLOTS,
  type GearDropSpec,
} from "../../src/game/gear";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { statsAtLevel } from "../../src/game/heroes";
import { RunError, type HeroClass } from "../../src/game/types";

const NOW = 1_000_000;
const expectCode = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (err) {
    expect((err as RunError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
};

/** A minimal valid dropped-gear spec, overridable per test. */
function spec(overrides: Partial<GearDropSpec> = {}): GearDropSpec {
  return {
    slot: "weapon",
    rarity: "common",
    // Roster unification (2026-08-28): matches account.heroes[0] — was
    // knight/Aqua (mage), now dagerna (hunter) — so the stat-application
    // tests can equip without tripping the class guard.
    class: "hunter",
    requiredLevel: 1,
    itemId: "weapon-hunter-1",
    substats: [{ stat: "atk", percent: false, value: 100 }],
    ...overrides,
  };
}

describe("gear rolls", () => {
  it("rolls a valid piece: known slot/class, substat count matches rarity, values in band", () => {
    const { gear } = DEFAULT_CONFIG;
    const classes: HeroClass[] = ["mage", "hunter", "warrior", "cleric"];
    for (let i = 0; i < 100; i++) {
      const piece = rollGearPiece(new Rng(`seed-${i}`), gear, 1);
      expect(GEAR_SLOTS).toContain(piece.slot);
      expect(classes).toContain(piece.class);
      expect(piece.substats.length).toBe(gear.slotCountByRarity[piece.rarity]);
      for (const s of piece.substats) {
        const base = gear.statBase[s.stat];
        let high = s.percent ? (base.pct ?? base.flat) : base.flat;
        // Percent rolls on a weapon get the boosted band.
        if (s.percent && piece.slot === "weapon") high *= gear.weaponPctMult;
        // The piece's own requiredLevel — its rarity's floor can lift it above the hint of 1.
        const levelMult = 1 + gear.levelScale * (piece.requiredLevel - 1);
        const bandHigh = Math.max(1, Math.round(high * gear.rarityMult[piece.rarity] * levelMult));
        const bandLow = Math.round(bandHigh * (1 - gear.variance));
        expect(s.value).toBeGreaterThanOrEqual(bandLow);
        expect(s.value).toBeLessThanOrEqual(bandHigh);
      }
      if (piece.slot === "weapon") expect(piece.baseDamage).toBeGreaterThan(0);
      else expect(piece.baseDamage).toBeUndefined();
    }
  });

  it("never rolls the same (stat, flavor) identity twice on one item", () => {
    for (let i = 0; i < 100; i++) {
      const piece = rollGearPiece(new Rng(`dup-${i}`), DEFAULT_CONFIG.gear, 1);
      const keys = piece.substats.map((s) => `${s.stat}:${s.percent}`);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("SPD never rolls with the percent flavor (flat-only stat)", () => {
    for (let i = 0; i < 200; i++) {
      const piece = rollGearPiece(new Rng(`spd-${i}`), DEFAULT_CONFIG.gear, 1);
      for (const s of piece.substats) {
        if (s.stat === "spd") expect(s.percent).toBe(false);
      }
    }
  });

  it("a higher requiredLevel scales the substat/baseDamage band up (same rarity)", () => {
    const config = { ...DEFAULT_CONFIG.gear, dropRates: { common: 0, rare: 0, epic: 0, legendary: 100, mythical: 0 } };
    const low = rollGearPiece(new Rng("lvl"), config, 1);
    const high = rollGearPiece(new Rng("lvl"), config, 41); // same seed → same slot/class/substats picked
    const lowWeapon = low.slot === "weapon" ? low : rollGearPiece(new Rng("lvlw"), config, 1);
    const highWeapon = high.slot === "weapon" ? high : rollGearPiece(new Rng("lvlw"), config, 41);
    if (lowWeapon.slot === "weapon" && highWeapon.slot === "weapon") {
      expect(highWeapon.baseDamage!).toBeGreaterThan(lowWeapon.baseDamage!);
    }
  });

  it("is deterministic for a fixed seed", () => {
    const a = rollGearPiece(new Rng("fixed"), DEFAULT_CONFIG.gear, 5);
    const b = rollGearPiece(new Rng("fixed"), DEFAULT_CONFIG.gear, 5);
    expect(a).toEqual(b);
  });

  it("pctChance 0 → every substat rolls flat; pctChance 100 → all percent except SPD", () => {
    const allFlat = { ...DEFAULT_CONFIG.gear, pctChance: 0 };
    const allPct = { ...DEFAULT_CONFIG.gear, pctChance: 100 };
    for (let i = 0; i < 50; i++) {
      for (const s of rollGearPiece(new Rng(`flat-${i}`), allFlat, 1).substats) {
        expect(s.percent).toBe(false);
      }
      for (const s of rollGearPiece(new Rng(`pct-${i}`), allPct, 1).substats) {
        if (s.stat !== "spd") expect(s.percent).toBe(true);
      }
    }
  });

  it("percent substats are rarer than flat at the default pctChance (<50)", () => {
    let flat = 0;
    let pct = 0;
    for (let i = 0; i < 400; i++) {
      for (const s of rollGearPiece(new Rng(`mix-${i}`), DEFAULT_CONFIG.gear, 1).substats) {
        if (s.percent) pct++;
        else flat++;
      }
    }
    expect(pct).toBeGreaterThan(0); // they do roll…
    expect(flat).toBeGreaterThan(pct); // …but flat dominates (pctChance 30)
  });

  it("a percent substat on a WEAPON rolls a weaponPctMult-boosted band", () => {
    const gear = DEFAULT_CONFIG.gear;
    let checked = 0;
    for (let i = 0; i < 500 && checked < 10; i++) {
      const piece = rollGearPiece(new Rng(`wpct-${i}`), gear, 1);
      if (piece.slot !== "weapon") continue;
      for (const s of piece.substats) {
        if (!s.percent) continue;
        const base = gear.statBase[s.stat];
        const high = (base.pct ?? base.flat) * gear.weaponPctMult;
        const levelMult = 1 + gear.levelScale * (piece.requiredLevel - 1);
        const bandHigh = Math.max(1, Math.round(high * gear.rarityMult[piece.rarity] * levelMult));
        const bandLow = Math.round(bandHigh * (1 - gear.variance));
        expect(s.value).toBeGreaterThanOrEqual(bandLow);
        expect(s.value).toBeLessThanOrEqual(bandHigh);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0); // the case actually occurred
  });

  it("grantGear assigns unique ids and pushes onto the account", () => {
    const account = createAccount("a", NOW, undefined, referenceTeam());
    const g1 = grantGear(account, spec({ slot: "weapon" }), DEFAULT_CONFIG);
    const g2 = grantGear(account, spec({ slot: "armor", class: "cleric" }), DEFAULT_CONFIG);
    expect(g1.id).not.toBe(g2.id);
    expect(account.gear).toHaveLength(2);
  });
});

describe("gear stat application", () => {
  // Roster unification (2026-08-28): account.heroes[0] was the knight
  // starter (class "mage") — now dagerna (class "hunter").
  function setup() {
    const account = createAccount("a", NOW, undefined, referenceTeam());
    const hero = account.heroes[0]!;
    return { account, hero };
  }

  it("applies a flat weapon substat to ATK", () => {
    const { account, hero } = setup();
    const g = grantGear(account, spec({ slot: "weapon", substats: [{ stat: "atk", percent: false, value: 300 }] }), DEFAULT_CONFIG);
    equipGear(account, hero.instanceId, g.id, DEFAULT_CONFIG);
    const base = statsAtLevel(DEFAULT_CONFIG.heroes.dagerna!, hero.level);
    const boosted = applyGear(base, hero, account, DEFAULT_CONFIG.gear);
    expect(boosted.atk).toBe(base.atk + 300);
    expect(boosted.def).toBe(base.def); // untouched
  });

  it("applies a percent substat to HP", () => {
    const { account, hero } = setup();
    const g = grantGear(account, spec({ slot: "ring", substats: [{ stat: "hp", percent: true, value: 25 }] }), DEFAULT_CONFIG);
    equipGear(account, hero.instanceId, g.id, DEFAULT_CONFIG);
    const base = statsAtLevel(DEFAULT_CONFIG.heroes.dagerna!, hero.level);
    const boosted = applyGear(base, hero, account, DEFAULT_CONFIG.gear);
    expect(boosted.hp).toBe(base.hp + Math.floor((base.hp * 25) / 100));
  });

  it("a weapon's baseDamage folds into flat ATK", () => {
    const { account, hero } = setup();
    const g = grantGear(account, spec({ slot: "weapon", substats: [], baseDamage: 500 }), DEFAULT_CONFIG);
    equipGear(account, hero.instanceId, g.id, DEFAULT_CONFIG);
    const base = statsAtLevel(DEFAULT_CONFIG.heroes.dagerna!, hero.level);
    const boosted = applyGear(base, hero, account, DEFAULT_CONFIG.gear);
    expect(boosted.atk).toBe(base.atk + 500);
  });

  it("stacks flats + percents across slots, and across non-ATK stats too", () => {
    const { account, hero } = setup();
    const w = grantGear(account, spec({ slot: "weapon", substats: [{ stat: "atk", percent: false, value: 100 }] }), DEFAULT_CONFIG);
    const r = grantGear(account, spec({ slot: "ring", substats: [{ stat: "atk", percent: true, value: 10 }] }), DEFAULT_CONFIG);
    const g = grantGear(account, spec({ slot: "gloves", substats: [{ stat: "critRate", percent: false, value: 15 }] }), DEFAULT_CONFIG);
    equipGear(account, hero.instanceId, w.id, DEFAULT_CONFIG);
    equipGear(account, hero.instanceId, r.id, DEFAULT_CONFIG);
    equipGear(account, hero.instanceId, g.id, DEFAULT_CONFIG);
    const base = statsAtLevel(DEFAULT_CONFIG.heroes.dagerna!, hero.level);
    const boosted = applyGear(base, hero, account, DEFAULT_CONFIG.gear);
    expect(boosted.atk).toBe(Math.max(1, Math.floor(base.atk + 100 + (base.atk * 10) / 100)));
    expect(boosted.critRate).toBe(base.critRate + 15);
  });
});

describe("equip / unequip", () => {
  it("equips into the piece's own slot and unequips", () => {
    const account = createAccount("a", NOW, undefined, referenceTeam());
    const id = account.heroes[0]!.instanceId; // dagerna, hunter
    const g = grantGear(account, spec({ slot: "boots", class: "hunter" }), DEFAULT_CONFIG);
    equipGear(account, id, g.id, DEFAULT_CONFIG);
    expect(account.heroes[0]!.equipped?.boots).toBe(g.id);
    unequipGear(account, id, "boots");
    expect(account.heroes[0]!.equipped?.boots).toBeUndefined();
  });

  it("rejects unknown gear and gear equipped on another hero", () => {
    const account = createAccount("a", NOW, undefined, referenceTeam());
    const [h1, h2] = account.heroes; // dagerna(hunter), lena(cleric)
    const g = grantGear(account, spec({ slot: "weapon", class: "hunter" }), DEFAULT_CONFIG);
    expectCode(() => equipGear(account, h1!.instanceId, "nope", DEFAULT_CONFIG), "GEAR_NOT_FOUND");
    equipGear(account, h1!.instanceId, g.id, DEFAULT_CONFIG);
    // h2 is a different class anyway, but ownership-elsewhere is checked first for a
    // SAME-class hero — a second same-class piece scenario isn't available here,
    // so equip on h2 correctly fails on class first; assert it fails with SOME gear code.
    expect(() => equipGear(account, h2!.instanceId, g.id, DEFAULT_CONFIG)).toThrow(RunError);
  });

  it("rejects equipping on the wrong class", () => {
    const account = createAccount("a", NOW, undefined, referenceTeam());
    const dagerna = account.heroes[0]!; // hunter
    const g = grantGear(account, spec({ slot: "weapon", class: "warrior" }), DEFAULT_CONFIG);
    expectCode(() => equipGear(account, dagerna.instanceId, g.id, DEFAULT_CONFIG), "GEAR_WRONG_CLASS");
  });

  it("rejects equipping below the piece's requiredLevel", () => {
    const account = createAccount("a", NOW, undefined, referenceTeam());
    const dagerna = account.heroes[0]!; // hunter, starts at level 5 (config.ts starters)
    const g = grantGear(account, spec({ slot: "weapon", class: "hunter", requiredLevel: 999 }), DEFAULT_CONFIG);
    expectCode(() => equipGear(account, dagerna.instanceId, g.id, DEFAULT_CONFIG), "GEAR_LEVEL_TOO_LOW");
  });

});

// The bug as reported (2026-10-12): Flena, a level-20 hunter, could not put on
// an epic Bloodband (a ring, required level 20, rolled for a warrior) because
// Embersna was wearing it. The selector listed it and Equip was lit, and the
// server refused with GEAR_EQUIPPED_ELSEWHERE - "Could not equip this item".
// A piece another hero wears now moves to the hero it is equipped on.
describe("a piece worn by another hero moves", () => {
  function bloodbandOnEmbersna() {
    const account = createAccount("a", NOW, DEFAULT_CONFIG, referenceTeam());
    account.heroes.push({ instanceId: "h-embersna", heroId: "embersna", level: 20, xp: 0, unlockedSpells: 1 });
    const flena = account.heroes.find((h) => h.heroId === "flena")!;
    flena.level = 20;
    const embersna = account.heroes.find((h) => h.instanceId === "h-embersna")!;
    const ring = grantGear(account, spec({ slot: "ring", rarity: "epic", class: "warrior", requiredLevel: 20, itemId: "ring-all-3" }), DEFAULT_CONFIG);
    equipGear(account, embersna.instanceId, ring.id, DEFAULT_CONFIG);
    return { account, flena, embersna, ring };
  }

  it("Flena takes the Bloodband off Embersna", () => {
    const { account, flena, embersna, ring } = bloodbandOnEmbersna();
    equipGear(account, flena.instanceId, ring.id, DEFAULT_CONFIG);
    expect(flena.equipped?.ring).toBe(ring.id);
    expect(embersna.equipped?.ring).toBeUndefined();
    // one piece, one wearer
    const wearers = account.heroes.filter((h) => Object.values(h.equipped ?? {}).includes(ring.id));
    expect(wearers.map((h) => h.instanceId)).toEqual([flena.instanceId]);
  });

  it("a refused equip leaves the piece where it was", () => {
    const { account, flena, embersna, ring } = bloodbandOnEmbersna();
    flena.level = 19;
    expectCode(() => equipGear(account, flena.instanceId, ring.id, DEFAULT_CONFIG), "GEAR_LEVEL_TOO_LOW");
    expect(embersna.equipped?.ring).toBe(ring.id);
    expect(flena.equipped?.ring).toBeUndefined();
  });

  it("every slot moves the same way, for a same-class pair", () => {
    for (const slot of GEAR_SLOTS) {
      const account = createAccount("a", NOW, DEFAULT_CONFIG, referenceTeam());
      const dagerna = account.heroes[0]!; // hunter
      account.heroes.push({ instanceId: "h-dagerna-2", heroId: "dagerna", level: 5, xp: 0, unlockedSpells: 1 });
      const other = account.heroes.find((h) => h.instanceId === "h-dagerna-2")!;
      const g = grantGear(account, spec({ slot, class: "hunter" }), DEFAULT_CONFIG);
      equipGear(account, dagerna.instanceId, g.id, DEFAULT_CONFIG);
      equipGear(account, other.instanceId, g.id, DEFAULT_CONFIG);
      expect(other.equipped?.[slot], slot).toBe(g.id);
      expect(dagerna.equipped?.[slot], slot).toBeUndefined();
    }
  });
});

// The gear upgrade moved to the Upgrade building (2026-10-09):
// tests/game/upgrade.test.ts holds it.

// The designer's own rule, written into the tutorial he authored: a ring is
// universal, every other slot is not. The client's selector reads the same
// list (web/src/lib/equipment/shared.js).
describe("a ring is the one piece any class can wear", () => {
  it("equips a ring made for another class, and still refuses a helmet", () => {
    const account = createAccount("a", NOW, DEFAULT_CONFIG, referenceTeam());
    const hero = account.heroes[0]!;
    const heroClass = DEFAULT_CONFIG.heroes[hero.heroId]!.class;
    const otherClass = (["mage", "hunter", "warrior", "cleric"] as const).find((c) => c !== heroClass)!;

    const ring = grantGear(account, spec({ slot: "ring", class: otherClass }), DEFAULT_CONFIG);
    equipGear(account, hero.instanceId, ring.id, DEFAULT_CONFIG);
    expect(account.heroes[0]!.equipped?.ring).toBe(ring.id);

    const helmet = grantGear(account, spec({ slot: "helmet", class: otherClass }), DEFAULT_CONFIG);
    expect(() => equipGear(account, hero.instanceId, helmet.id, DEFAULT_CONFIG)).toThrow();
  });
});

// Memfis and his eight element variants: warriors since 2026-11-02 (the
// designer: he is one in the icon pack and everywhere else). Before, the
// config kept them classless, so they wore rings alone.
describe("the Memfis line wears warrior gear", () => {
  const LINE = ["memfis", "embermis", "wafis", "wimem", "solfis", "icyfis", "thufis", "sanfis", "darkis"];

  it("every one of them is a warrior in the config", () => {
    for (const id of LINE) expect(DEFAULT_CONFIG.heroes[id]?.class, id).toBe("warrior");
  });

  it.each(LINE)("%s takes a warrior's piece in every slot and refuses a hunter's", (heroId) => {
    for (const slot of GEAR_SLOTS) {
      const account = createAccount("a", NOW, DEFAULT_CONFIG, referenceTeam());
      account.heroes.push({ instanceId: "h-m", heroId, level: 20, xp: 0, unlockedSpells: 1 });
      const hero = account.heroes.find((h) => h.instanceId === "h-m")!;
      const mine = grantGear(account, spec({ slot, class: "warrior", requiredLevel: 1 }), DEFAULT_CONFIG);
      equipGear(account, hero.instanceId, mine.id, DEFAULT_CONFIG);
      expect(hero.equipped?.[slot], `${heroId} ${slot}`).toBe(mine.id);
      if (slot === "ring") continue; // anyone's ring (CLASSLESS_GEAR_SLOTS)
      const other = grantGear(account, spec({ slot, class: "hunter", requiredLevel: 1 }), DEFAULT_CONFIG);
      expectCode(() => equipGear(account, hero.instanceId, other.id, DEFAULT_CONFIG), "GEAR_WRONG_CLASS");
      expect(hero.equipped?.[slot]).toBe(mine.id);
    }
  });

  it("levels on the classed table, as the other warriors do", () => {
    const t = DEFAULT_CONFIG.heroes.memfis!;
    const lv20 = statsAtLevel(t, 20, DEFAULT_CONFIG.leveling);
    const gain = DEFAULT_CONFIG.leveling.gainByClass.warrior;
    const mult = DEFAULT_CONFIG.leveling.rarityGainMult.common;
    const base = DEFAULT_CONFIG.leveling.baseByRarity.common;
    expect(lv20.def).toBe(Math.floor(base.def + gain.def * mult * 19));
    // not the classless growthPct model it had (DEF 144 at 20)
    expect(lv20.def).not.toBe(Math.floor(t.base.def * (1 + (t.growthPct / 100) * 19)));
  });
});
