/**
 * THE UPGRADE BUILDING (src/game/upgrade.ts): enhance +1..+5, and the rarity
 * roll that destroys the piece when it fails.
 *
 * Everything here drives the SERVER's own functions - the window only ever
 * shows what these return. The outcome tests pin the chance to 0 or 100 in a
 * copy of the config, so a success and a failure are each reached for certain
 * rather than by a seed that happens to land; the shipped chances are read by
 * the statistics test and the determinism tests instead.
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { applyGear, enhancedGear, equipGear, grantGear, itemPrice, sellPrice, type GearDropSpec } from "../../src/game/gear";
import { statsAtLevel } from "../../src/game/heroes";
import {
  enhanceCost, enhanceGear, nextRarityOf, quoteEnhance, quoteRarity, rarityCost, upgradeRarity,
} from "../../src/game/upgrade";
import { RunError, type Account, type GameConfig, type Rarity } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const U = DEFAULT_CONFIG.gear.upgrade;
const { iron: IRON, rekin: REKIN } = U.materials;

const expectCode = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(RunError);
    expect((err as RunError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
};

/** The shipped config with every enhance step and rarity row at `pct`. */
function withChance(pct: number, base: GameConfig = DEFAULT_CONFIG): GameConfig {
  const up = base.gear.upgrade;
  return {
    ...base,
    gear: {
      ...base.gear,
      upgrade: {
        ...up,
        enhance: { ...up.enhance, steps: up.enhance.steps.map((s) => ({ ...s, chancePct: pct })) },
        rarity: Object.fromEntries(Object.entries(up.rarity).map(([r, row]) => [r, { ...row!, chancePct: pct }])),
      },
    },
  };
}
const ALWAYS = withChance(100);
const NEVER = withChance(0);

function spec(over: Partial<GearDropSpec> = {}): GearDropSpec {
  return {
    slot: "weapon", rarity: "common", class: "hunter", requiredLevel: 1, itemId: "weapon-hunter-1",
    substats: [{ stat: "atk", percent: false, value: 40 }], baseDamage: 37,
    ...over,
  };
}
/** A piece that is not a weapon: no base damage at all. */
function armorSpec(over: Partial<GearDropSpec>): GearDropSpec {
  const { baseDamage: _none, ...rest } = spec(over);
  return rest;
}

/** A level-10 account (the building's floor) with Gold and both materials in hand. */
function rich(id = "p1", config = DEFAULT_CONFIG): Account {
  const a = createAccount(id, NOW, config, referenceTeam(), id);
  a.playerLevel = 10;
  a.gold = 10_000_000;
  a.inventory.items[IRON] = 1000;
  a.inventory.items[REKIN] = 1000;
  return a;
}

function service(config: GameConfig = DEFAULT_CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const game = new GameService({ notify: new NotificationStore(50),
    accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config,
    officialScenes: NO_SCENES,
  });
  return { accounts, game };
}

const purse = (a: Account) => ({ gold: a.gold, iron: a.inventory.items[IRON] ?? 0, rekin: a.inventory.items[REKIN] ?? 0 });

describe("the designer's numbers", () => {
  it("opens at player level 10; +1 is certain and +2 is 70%; five levels", () => {
    expect(U.unlockLevel).toBe(10);
    expect(U.enhance.maxLevel).toBe(5);
    expect(U.enhance.steps.map((s) => s.chancePct).slice(0, 2)).toEqual([100, 70]);
    // and it falls from there to +5
    const rest = U.enhance.steps.map((s) => s.chancePct).slice(1);
    expect([...rest].sort((x, y) => y - x)).toEqual(rest);
    expect(U.enhance.bonusPctBySlot.weapon).toBe(10);
  });
});

describe("the unlock: the ACCOUNT's level, on the server", () => {
  it("refuses both rolls below level 10 and spends nothing; level 10 rolls", () => {
    const { accounts, game } = service(ALWAYS);
    const a = rich("p1", ALWAYS);
    a.playerLevel = 9;
    // a hero far above it does not open the building - it is the account's level
    a.heroes[0]!.level = 30;
    const g = grantGear(a, spec(), ALWAYS);
    accounts.save(a);
    const before = { ...purse(a), counter: a.upgradeCounter ?? 0 };
    expectCode(() => game.enhanceGear({ accountId: "p1", gearId: g.id, upgradeId: "e" }), "UPGRADE_LOCKED");
    expectCode(() => game.upgradeRarity({ accountId: "p1", gearId: g.id, upgradeId: "r" }), "UPGRADE_LOCKED");
    const after = accounts.get("p1")!;
    expect({ ...purse(after), counter: after.upgradeCounter ?? 0 }).toEqual(before);
    expect(after.gear.find((x) => x.id === g.id)?.level ?? 0).toBe(0);

    after.playerLevel = 10;
    accounts.save(after);
    expect(game.enhanceGear({ accountId: "p1", gearId: g.id, upgradeId: "e2" }).success).toBe(true);
  });

  it("reads the level from the config, not from a number of its own", () => {
    const at7: GameConfig = { ...ALWAYS, gear: { ...ALWAYS.gear, upgrade: { ...ALWAYS.gear.upgrade, unlockLevel: 7 } } };
    const { accounts, game } = service(at7);
    const a = rich("p1", at7);
    a.playerLevel = 7;
    const g = grantGear(a, spec(), at7);
    accounts.save(a);
    expect(game.enhanceGear({ accountId: "p1", gearId: g.id, upgradeId: "e" }).success).toBe(true);
  });
});

describe("ENHANCE", () => {
  it("a success spends the step's cost and raises the level by one", () => {
    const a = rich("p1", ALWAYS);
    const g = grantGear(a, spec(), ALWAYS);
    const w0 = purse(a);
    const r = enhanceGear(a, g.id, ALWAYS);
    expect(r).toMatchObject({ kind: "enhance", success: true, destroyed: false, before: { level: 0 }, after: { level: 1 } });
    expect(g.level).toBe(1);
    const step = U.enhance.steps[0]!;
    expect(purse(a)).toEqual({ gold: w0.gold - step.gold, iron: w0.iron - step.iron, rekin: w0.rekin - step.rekin });
  });

  it("a failure KEEPS the piece at its level and still spends the cost", () => {
    const a = rich("p1", NEVER);
    const g = grantGear(a, spec(), NEVER);
    g.level = 2;
    const w0 = purse(a);
    const r = enhanceGear(a, g.id, NEVER);
    expect(r).toMatchObject({ success: false, destroyed: false, before: { level: 2 }, after: { level: 2 } });
    expect(a.gear.find((x) => x.id === g.id)).toBe(g); // still owned
    expect(g.level).toBe(2);
    expect(g.substats[0]!.value).toBe(40); // nothing about it moved
    const step = U.enhance.steps[2]!; // the attempt at +3
    expect(purse(a)).toEqual({ gold: w0.gold - step.gold, iron: w0.iron - step.iron, rekin: w0.rekin - step.rekin });
  });

  it("a rarer piece pays the step's Gold times its rarity's multiplier", () => {
    const a = rich("p1", ALWAYS);
    const g = grantGear(a, spec({ rarity: "legendary", requiredLevel: 15 }), ALWAYS);
    const gold0 = a.gold;
    enhanceGear(a, g.id, ALWAYS);
    expect(gold0 - a.gold).toBe(Math.round(U.enhance.steps[0]!.gold * U.enhance.goldRarityMult.legendary));
  });

  it("stops at +5", () => {
    const a = rich("p1", ALWAYS);
    const g = grantGear(a, spec(), ALWAYS);
    for (let i = 0; i < 5; i++) enhanceGear(a, g.id, ALWAYS);
    expect(g.level).toBe(5);
    expect(enhanceCost(g, ALWAYS)).toBeNull();
    const w = purse(a);
    expectCode(() => enhanceGear(a, g.id, ALWAYS), "GEAR_MAX_LEVEL");
    expect(purse(a)).toEqual(w);
  });

  it("an equipped piece may be enhanced, and stays on its hero", () => {
    const a = rich("p1", ALWAYS);
    const hero = a.heroes[0]!; // dagerna, a hunter
    const g = grantGear(a, spec(), ALWAYS);
    equipGear(a, hero.instanceId, g.id, ALWAYS);
    enhanceGear(a, g.id, ALWAYS);
    expect(hero.equipped?.weapon).toBe(g.id);
  });

  it("a shortfall is refused before anything is spent or rolled", () => {
    const a = rich("p1", ALWAYS);
    const g = grantGear(a, spec(), ALWAYS);
    a.gold = 10;
    expectCode(() => enhanceGear(a, g.id, ALWAYS), "NOT_ENOUGH_GOLD");
    a.gold = 1_000_000;
    a.inventory.items[IRON] = 1;
    expectCode(() => enhanceGear(a, g.id, ALWAYS), "NOT_ENOUGH_MATERIALS");
    expect(a.gold).toBe(1_000_000);
    expect(a.inventory.items[IRON]).toBe(1);
    expect(g.level ?? 0).toBe(0);
    expect(a.upgradeCounter ?? 0).toBe(0);
  });

  it("a piece the account does not own is refused", () => {
    const a = rich("p1", ALWAYS);
    expectCode(() => enhanceGear(a, "g-999", ALWAYS), "GEAR_NOT_FOUND");
  });
});

describe("what a level ADDS is the server's, derived from the piece's own numbers", () => {
  it("+3 on a weapon adds 10% of each number a level, rounded up - and the stored piece keeps what it rolled", () => {
    const a = rich("p1", ALWAYS);
    const g = grantGear(a, spec({ substats: [{ stat: "atk", percent: false, value: 40 }, { stat: "critRate", percent: true, value: 7 }], baseDamage: 37 }), ALWAYS);
    for (let i = 0; i < 3; i++) enhanceGear(a, g.id, ALWAYS);
    // stored: untouched
    expect(g.baseDamage).toBe(37);
    expect(g.substats.map((s) => s.value)).toEqual([40, 7]);
    // carried: 37 * 30% = 11.1 -> +12; 40 * 30% = +12; 7 * 30% = 2.1 -> +3
    const e = enhancedGear(g, ALWAYS.gear);
    expect(e.baseDamage).toBe(49);
    expect(e.substats.map((s) => s.value)).toEqual([52, 10]);
  });

  it("boots and rings add 8% a level; every level of a small number adds at least 1", () => {
    const a = rich("p1", ALWAYS);
    const boots = grantGear(a, armorSpec({ slot: "boots", substats: [{ stat: "spd", percent: false, value: 3 }], itemId: "boots-hunter-1" }), ALWAYS);
    expect(enhancedGear({ ...boots, level: 1 }, ALWAYS.gear).substats[0]!.value).toBe(4); // 3 * 8% = 0.24 -> +1
    expect(enhancedGear({ ...boots, level: 5 }, ALWAYS.gear).substats[0]!.value).toBe(5); // 3 * 40% = 1.2 -> +2
  });

  it("the hero carries it into battle: applyGear counts the enhancement", () => {
    const a = rich("p1", ALWAYS);
    const hero = a.heroes[0]!;
    const g = grantGear(a, spec({ substats: [], baseDamage: 50 }), ALWAYS);
    equipGear(a, hero.instanceId, g.id, ALWAYS);
    const base = statsAtLevel(ALWAYS.heroes.dagerna!, hero.level);
    expect(applyGear(base, hero, a, ALWAYS.gear).atk).toBe(base.atk + 50);
    enhanceGear(a, g.id, ALWAYS);
    enhanceGear(a, g.id, ALWAYS);
    expect(applyGear(base, hero, a, ALWAYS.gear).atk).toBe(base.atk + 60); // +10% a level, two levels
  });

  it("the quote shows the same numbers the roll then gives", () => {
    const a = rich("p1", ALWAYS);
    const g = grantGear(a, spec(), ALWAYS);
    const q = quoteEnhance(a, g.id, ALWAYS);
    expect(q).toMatchObject({ level: 0, nextLevel: 1, chancePct: 100, onFail: "kept" });
    const r = enhanceGear(a, g.id, ALWAYS);
    expect(r.gear!.baseDamage).toBe(q.next!.baseDamage);
    expect(r.gear!.substats).toEqual(q.next!.substats);
    expect(q.cost).toEqual(r.cost);
  });
});

describe("RARITY", () => {
  it("a failure DESTROYS the piece and spends the cost", () => {
    const a = rich("p1", NEVER);
    const g = grantGear(a, spec(), NEVER);
    const w0 = purse(a);
    const r = upgradeRarity(a, g.id, NEVER);
    expect(r).toMatchObject({ kind: "rarity", success: false, destroyed: true, gear: null, after: null });
    expect(a.gear.find((x) => x.id === g.id)).toBeUndefined();
    const row = U.rarity.common!;
    expect(purse(a)).toEqual({ gold: w0.gold - row.gold, iron: w0.iron - row.iron, rekin: w0.rekin - row.rekin });
  });

  it("a success raises the rarity, scales the numbers, adds the substats it now lacks, and keeps the level and the price", () => {
    const a = rich("p1", ALWAYS);
    const g = grantGear(a, spec(), ALWAYS);
    g.level = 2;
    const price = itemPrice(g, a, ALWAYS);
    const sell = sellPrice(g, a, ALWAYS);
    const r = upgradeRarity(a, g.id, ALWAYS);
    expect(r).toMatchObject({ success: true, destroyed: false, before: { rarity: "common", level: 2 }, after: { rarity: "rare", level: 2 } });
    expect(g.rarity).toBe("rare");
    expect(g.level).toBe(2);
    expect(g.substats).toHaveLength(ALWAYS.gear.slotCountByRarity.rare);
    expect(g.substats[0]!.stat).toBe("atk"); // the old one kept its place...
    expect(g.substats[0]!.value).toBeGreaterThan(40); // ...and grew
    expect(g.baseDamage!).toBeGreaterThan(37);
    expect(g.requiredLevel).toBe(ALWAYS.gear.requiredLevelByRarity.rare);
    // a rarity roll never turns into Gold: the price was fixed at the grant
    expect(g.price).toBe(price);
    expect(sellPrice(g, a, ALWAYS)).toBe(sell);
  });

  it("freezes the price of a piece saved before prices existed, before its rarity changes", () => {
    const a = rich("p1", ALWAYS);
    const g = grantGear(a, spec(), ALWAYS);
    delete g.price; // an old save: the price is derived from the rarity
    const before = itemPrice(g, a, ALWAYS);
    upgradeRarity(a, g.id, ALWAYS);
    expect(g.price).toBe(before);
  });

  it("the quote's kept numbers are exactly what a success keeps", () => {
    const a = rich("p1", ALWAYS);
    const g = grantGear(a, spec({ substats: [{ stat: "hp", percent: false, value: 120 }, { stat: "def", percent: true, value: 9 }], rarity: "rare", requiredLevel: 5 }), ALWAYS);
    g.level = 1;
    const q = quoteRarity(a, g.id, ALWAYS);
    expect(q).toMatchObject({ from: "rare", to: "epic", blocked: null, onFail: "destroyed", next: { newSubstats: 1 } });
    const r = upgradeRarity(a, g.id, ALWAYS);
    expect(r.gear!.substats.slice(0, 2)).toEqual(q.next!.substats);
    expect(r.gear!.baseDamage).toBe(q.next!.baseDamage);
    expect(r.gear!.requiredLevel).toBe(q.next!.requiredLevel);
  });

  it("a legendary helmet becomes mythical with its class's mythical art", () => {
    const a = rich("p1", ALWAYS);
    const helmet = grantGear(a, armorSpec({ slot: "helmet", rarity: "legendary", class: "mage", requiredLevel: 15, itemId: "helmet-all-mask-1",
      substats: [{ stat: "hp", percent: false, value: 100 }, { stat: "def", percent: false, value: 20 }, { stat: "res", percent: false, value: 20 }, { stat: "acc", percent: false, value: 20 }] }), ALWAYS);
    upgradeRarity(a, helmet.id, ALWAYS);
    expect(helmet.rarity).toBe("mythical");
    expect(helmet.itemId).toBe("helmet-mage-mythical");
    expect(helmet.substats).toHaveLength(5);
    expect(new Set(helmet.substats.map((s) => `${s.stat}:${s.percent}`)).size).toBe(5); // distinct identities
    expectCode(() => upgradeRarity(a, helmet.id, ALWAYS), "UPGRADE_MAX_RARITY");
  });

  // The designer, 2026-10-12: mythical is open to every slot, not to helmets
  // alone. A ring's art is drawn for every rarity, so it keeps its own.
  it("a legendary of EVERY slot can try for mythical; a ring keeps its art", () => {
    const a = rich("p1", ALWAYS);
    const ring = grantGear(a, armorSpec({ slot: "ring", rarity: "legendary", requiredLevel: 15, itemId: "ring-all-1" }), ALWAYS);
    const q = quoteRarity(a, ring.id, ALWAYS);
    expect(q).toMatchObject({ from: "legendary", to: "mythical", blocked: null });
    expect(rarityCost(ring, ALWAYS)).toMatchObject({ chancePct: ALWAYS.gear.upgrade.rarity.legendary!.chancePct });
    const r = upgradeRarity(a, ring.id, ALWAYS);
    expect(r).toMatchObject({ success: true, after: { rarity: "mythical" } });
    expect(ring.rarity).toBe("mythical");
    expect(ring.slot).toBe("ring");
    expect(ring.itemId).toBe("ring-all-1");
    expect(ring.substats).toHaveLength(ALWAYS.gear.slotCountByRarity.mythical);
    expectCode(() => upgradeRarity(a, ring.id, ALWAYS), "UPGRADE_MAX_RARITY");

    for (const slot of ["weapon", "armor", "gloves", "boots"] as const) {
      const g = grantGear(a, slot === "weapon"
        ? spec({ rarity: "legendary", requiredLevel: 15 })
        : armorSpec({ slot, rarity: "legendary", requiredLevel: 15 }), ALWAYS);
      expect(nextRarityOf(g)).toBe("mythical");
      upgradeRarity(a, g.id, ALWAYS);
      expect(g.rarity).toBe("mythical");
    }
  });

  // Art is drawn for a range of rarities (itemArt.ts, 2026-10-12): a success
  // that takes a piece past its art's range takes art that reaches it.
  it("epic -> legendary moves a piece onto its class's legendary-and-mythical art; legendary -> mythical keeps it", () => {
    const a = rich("p1", ALWAYS);
    const sword = grantGear(a, spec({ class: "warrior", rarity: "epic", requiredLevel: 10, itemId: "weapon-warrior-2" }), ALWAYS);
    upgradeRarity(a, sword.id, ALWAYS);
    expect(sword.rarity).toBe("legendary");
    expect(sword.itemId).toBe("weapon-warrior-1");
    upgradeRarity(a, sword.id, ALWAYS);
    expect(sword.rarity).toBe("mythical");
    expect(sword.itemId).toBe("weapon-warrior-1");

    const gloves = grantGear(a, armorSpec({ slot: "gloves", class: "cleric", rarity: "epic", requiredLevel: 10, itemId: "gloves-mage-cleric-hunter-2" }), ALWAYS);
    upgradeRarity(a, gloves.id, ALWAYS);
    expect(gloves.itemId).toBe("gloves-mage-cleric-hunter-5");

    const common = grantGear(a, spec({ class: "hunter", itemId: "weapon-hunter-1" }), ALWAYS);
    upgradeRarity(a, common.id, ALWAYS);
    expect(common.rarity).toBe("rare");
    expect(common.itemId).toBe("weapon-hunter-1"); // common to epic art still fits a rare
  });

  it("an equipped piece is refused - a worn piece never vanishes from its hero - and nothing is spent", () => {
    const a = rich("p1", NEVER);
    const hero = a.heroes[0]!;
    const g = grantGear(a, spec(), NEVER);
    equipGear(a, hero.instanceId, g.id, NEVER);
    expect(quoteRarity(a, g.id, NEVER).blocked).toBe("equipped");
    const w = purse(a);
    expectCode(() => upgradeRarity(a, g.id, NEVER), "GEAR_EQUIPPED");
    expect(purse(a)).toEqual(w);
    expect(a.gear.find((x) => x.id === g.id)).toBeDefined();
  });

  it("each rarity has its own cost and chance", () => {
    for (const r of ["common", "rare", "epic"] as Rarity[]) {
      const a = rich("p1", NEVER);
      const g = grantGear(a, spec({ rarity: r, requiredLevel: NEVER.gear.requiredLevelByRarity[r] }), NEVER);
      const gold0 = a.gold;
      const res = upgradeRarity(a, g.id, NEVER);
      expect(res.chancePct, r).toBe(0);
      expect(gold0 - a.gold, r).toBe(U.rarity[r]!.gold);
    }
  });
});

describe("the rolls are seeded on the server - deterministic, never chosen by the request", () => {
  /** 30 rolls at the SHIPPED chances: an enhance ladder, and rarity rolls on fresh commons. */
  function run(id: string, config: GameConfig = DEFAULT_CONFIG) {
    const a = rich(id, config);
    const out: string[] = [];
    const g = grantGear(a, spec(), config);
    for (let i = 0; i < 20; i++) {
      if ((g.level ?? 0) >= 5) g.level = 0;
      out.push(`e${enhanceGear(a, g.id, config).success ? 1 : 0}`);
    }
    for (let i = 0; i < 10; i++) {
      const p = grantGear(a, spec(), config);
      const r = upgradeRarity(a, p.id, config);
      out.push(`r${r.success ? 1 : 0}:${r.gear?.substats.map((s) => `${s.stat}${s.value}`).join(",") ?? "-"}`);
    }
    return out;
  }

  it("the same account, salt and counter give the same outcomes and the same numbers", () => {
    expect(run("same")).toEqual(run("same"));
  });

  it("the account feeds the seed: another account rolls differently", () => {
    expect(run("one")).not.toEqual(run("two"));
  });

  it("the server's salt feeds the seed: the same account under another salt rolls differently", () => {
    const salted: GameConfig = { ...DEFAULT_CONFIG, seedSalt: "another-secret" };
    expect(run("same", salted)).not.toEqual(run("same"));
  });

  it("the counter moves on every roll, so a failed roll is not the next roll again", () => {
    const a = rich("p1");
    const g = grantGear(a, spec(), DEFAULT_CONFIG);
    g.level = 4; // the 25% step, many times over
    const rolls = new Set<number>();
    let wins = 0;
    for (let i = 0; i < 40; i++) {
      const r = enhanceGear(a, g.id, DEFAULT_CONFIG);
      rolls.add(r.roll);
      if (r.success) { wins++; g.level = 4; }
    }
    expect(rolls.size).toBe(40);
    expect(a.upgradeCounter).toBe(40);
    expect(wins).toBeGreaterThan(0);
    expect(wins).toBeLessThan(40);
  });

  it("the shipped chances hold over many rolls (+2 at 70%)", () => {
    let wins = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) {
      const a = rich(`acc-${i}`);
      const g = grantGear(a, spec(), DEFAULT_CONFIG);
      g.level = 1;
      if (enhanceGear(a, g.id, DEFAULT_CONFIG).success) wins++;
    }
    expect(wins / n).toBeGreaterThan(0.66);
    expect(wins / n).toBeLessThan(0.74);
  });

  it("a request carries a piece and an id - nothing it adds reaches the roll", () => {
    // The service's request type has no field for an outcome, a level or a
    // chance; a caller that smuggles them in changes nothing.
    const one = service(NEVER);
    const two = service(NEVER);
    for (const { accounts } of [one, two]) {
      const a = rich("p1", NEVER);
      grantGear(a, spec(), NEVER);
      accounts.save(a);
    }
    const plain = one.game.enhanceGear({ accountId: "p1", gearId: "g-0", upgradeId: "x" });
    const forged = two.game.enhanceGear({
      accountId: "p1", gearId: "g-0", upgradeId: "x", success: true, level: 5, chancePct: 100,
    } as unknown as { accountId: string; gearId: string; upgradeId: string });
    expect(forged).toEqual(plain);
    expect(forged.success).toBe(false);
    expect(two.accounts.get("p1")!.gear[0]!.level ?? 0).toBe(0);
  });

  it("a retried request is one roll: the same answer, nothing spent twice", () => {
    const { accounts, game } = service(DEFAULT_CONFIG);
    const a = rich("p1");
    const g = grantGear(a, spec(), DEFAULT_CONFIG);
    accounts.save(a);
    const first = game.enhanceGear({ accountId: "p1", gearId: g.id, upgradeId: "same" });
    const mid = purse(accounts.get("p1")!);
    const again = game.enhanceGear({ accountId: "p1", gearId: g.id, upgradeId: "same" });
    expect(again).toEqual(first);
    expect(purse(accounts.get("p1")!)).toEqual(mid);
    expect(accounts.get("p1")!.upgradeCounter).toBe(1);
  });
});
