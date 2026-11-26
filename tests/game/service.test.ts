/**
 * Service orchestration + idempotency: the same runId is applied exactly once
 * (no double spend / double reward), a new runId advances state with a fresh
 * server seed, and unknown accounts are rejected.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import {
  InMemoryAccountRepository,
  InMemoryIdempotencyStore,
} from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam, STARTER_SCROLLS } from "../../src/game/config";
import { grantGear, type GearDropSpec } from "../../src/game/gear";
import { RunError } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
// Roster unification (2026-08-28): matches createAccount()'s new default starters.
const STARTER = ["h-dagerna", "h-lena", "h-flena"];

/** The game with Fenrirs' coming-soon switch off: the region rules as they play once it opens. */
const OPEN_CONFIG = { ...DEFAULT_CONFIG, progression: { ...DEFAULT_CONFIG.progression, comingSoonRegions: [] } };

function makeService(config = DEFAULT_CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const idempotency = new InMemoryIdempotencyStore<unknown>();
  const clock = fixedClock(NOW);
  accounts.save(createAccount("p1", NOW, undefined, referenceTeam()));
  const service = new GameService({ notify: new NotificationStore(50), accounts, idempotency, clock, config, officialScenes: NO_SCENES });
  return { service, accounts, clock };
}

describe("GameService idempotency", () => {
  let ctx: ReturnType<typeof makeService>;
  beforeEach(() => { ctx = makeService(); });

  it("applies the same runId exactly once", () => {
    const req = { accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, runId: "run-A" };

    const first = ctx.service.runDungeon(req);
    const second = ctx.service.runDungeon(req);

    expect(second).toEqual(first); // same stored result
    const acct = ctx.service.getAccount("p1")!;
    expect(acct.energy).toBe(DEFAULT_CONFIG.starting.energy - DEFAULT_CONFIG.dungeonEnergy.normal); // spent once, not twice
    expect(acct.runCounter).toBe(1);
  });

  it("a new runId advances state with a fresh seed", () => {
    const a = ctx.service.runDungeon({ accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, runId: "run-A" });
    const b = ctx.service.runDungeon({ accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, runId: "run-B" });

    expect(b.seeds.battle).not.toBe(a.seeds.battle); // different runCounter nonce
    const acct = ctx.service.getAccount("p1")!;
    expect(acct.energy).toBe(DEFAULT_CONFIG.starting.energy - 2 * DEFAULT_CONFIG.dungeonEnergy.normal); //spent twice
    expect(acct.runCounter).toBe(2);
  });

  it("rejects an unknown account", () => {
    expect(() =>
      ctx.service.runDungeon({ accountId: "ghost", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, runId: "x" }),
    ).toThrowError(RunError);
  });
});

describe("GameService end-to-end", () => {
  it("persists the result of a run", () => {
    const { service } = makeService();
    const scrollsBefore = service.getAccount("p1")!.inventory.scrolls;
    const result = service.runDungeon({ accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, runId: "run-1" });

    const acct = service.getAccount("p1")!;
    expect(acct.gold).toBe(result.rewards.gold);
    // The run's own scroll drops land ON TOP of whatever the account held.
    expect(acct.inventory.scrolls).toBe(scrollsBefore + result.rewards.scrolls);
    expect(acct.energy).toBe(DEFAULT_CONFIG.starting.energy - result.energySpent);
  });
});

describe("GameService summon idempotency", () => {
  it("applies the same summonId exactly once", () => {
    const { service } = makeService();
    const req = { accountId: "p1", free: true, summonId: "s-A" };

    const first = service.summon(req);
    const second = service.summon(req);

    expect(second).toEqual(first); // same stored hero, not a second pull
    const acct = service.getAccount("p1")!;
    expect(acct.heroes.filter((h) => h.instanceId === first.instanceId)).toHaveLength(1);
    expect(acct.summonCounter).toBe(1);
  });
});

describe("GameService manual battle idempotency", () => {
  it("startManualBattle spends energy exactly once for a battleId", () => {
    const { service } = makeService();
    const req = { accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: "b1" };

    const first = service.startManualBattle(req);
    const second = service.startManualBattle(req);

    expect(second).toEqual(first); // same stored start, not a second spend
    const acct = service.getAccount("p1")!;
    expect(acct.energy).toBe(DEFAULT_CONFIG.starting.energy - DEFAULT_CONFIG.dungeonEnergy.normal);
    expect(acct.runCounter).toBe(1);
  });

  it("settleManualBattle grants rewards exactly once for a battleId", () => {
    const { service } = makeService();
    const started = service.startManualBattle({
      accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: "b1",
    });
    const settleReq = {
      accountId: "p1", dungeonId: "nelychbo-1", outcome: "win" as const,
      teamHeroInstanceIds: STARTER, lootSeed: started.lootSeed,
      energySpent: started.energySpent, battleId: "b1",
    };

    const first = service.settleManualBattle(settleReq);
    const second = service.settleManualBattle(settleReq);

    expect(second).toEqual(first); // same stored rewards, not a second grant
    expect(service.getAccount("p1")!.gold).toBe(first.rewards.gold);
  });
});

describe("GameService.setActiveTeam", () => {
  it("persists a valid loadout", () => {
    const { service } = makeService();
    const res = service.setActiveTeam({ accountId: "p1", instanceIds: ["h-flena", "h-dagerna"] });
    expect(res.activeTeam).toEqual(["h-flena", "h-dagerna"]);
    expect(service.getAccount("p1")!.activeTeam).toEqual(["h-flena", "h-dagerna"]);
  });

  it("rejects empty / oversized / unowned / duplicate teams without mutating", () => {
    const { service } = makeService();
    const before = service.getAccount("p1")!.activeTeam;
    const cases: Array<[string[], string]> = [
      [["a", "b", "c", "d", "e"], "TEAM_TOO_LARGE"],
      [["ghost"], "UNOWNED_HERO"],
      [["h-dagerna", "h-dagerna"], "DUPLICATE_HERO"],
    ];
    for (const [instanceIds, code] of cases) {
      try {
        service.setActiveTeam({ accountId: "p1", instanceIds });
        throw new Error(`expected ${code}`);
      } catch (err) {
        expect((err as RunError).code).toBe(code);
      }
    }
    expect(service.getAccount("p1")!.activeTeam).toEqual(before); // unchanged after failures
  });

  it("allows an empty team (clearing all slots)", () => {
    const { service } = makeService();
    const res = service.setActiveTeam({ accountId: "p1", instanceIds: [] });
    expect(res.activeTeam).toEqual([]);
    expect(service.getAccount("p1")!.activeTeam).toEqual([]);
  });
});

describe("GameService.setDefenseTeam", () => {
  it("persists a valid loadout", () => {
    const { service } = makeService();
    const res = service.setDefenseTeam({ accountId: "p1", instanceIds: ["h-flena", "h-dagerna"] });
    expect(res.defenseTeam).toEqual(["h-flena", "h-dagerna"]);
    expect(service.getAccount("p1")!.defenseTeam).toEqual(["h-flena", "h-dagerna"]);
  });

  it("rejects oversized / unowned / duplicate teams without mutating", () => {
    const { service } = makeService();
    const before = service.getAccount("p1")!.defenseTeam;
    const cases: Array<[string[], string]> = [
      [["a", "b", "c", "d", "e"], "TEAM_TOO_LARGE"],
      [["ghost"], "UNOWNED_HERO"],
      [["h-dagerna", "h-dagerna"], "DUPLICATE_HERO"],
    ];
    for (const [instanceIds, code] of cases) {
      try {
        service.setDefenseTeam({ accountId: "p1", instanceIds });
        throw new Error(`expected ${code}`);
      } catch (err) {
        expect((err as RunError).code).toBe(code);
      }
    }
    expect(service.getAccount("p1")!.defenseTeam).toEqual(before); // unchanged after failures
  });

  it("allows an empty team (clearing all slots) — same as setActiveTeam", () => {
    const { service } = makeService();
    const res = service.setDefenseTeam({ accountId: "p1", instanceIds: [] });
    expect(res.defenseTeam).toEqual([]);
    expect(service.getAccount("p1")!.defenseTeam).toEqual([]);
  });

  it("does NOT reject a hero already on activeTeam — the two loadouts may overlap freely", () => {
    const { service } = makeService();
    const active = service.getAccount("p1")!.activeTeam;
    expect(active.length).toBeGreaterThan(0); // createAccount seeds both from the same starters
    const res = service.setDefenseTeam({ accountId: "p1", instanceIds: [active[0]!] });
    expect(res.defenseTeam).toEqual([active[0]]);
    // activeTeam itself is untouched by setting defenseTeam
    expect(service.getAccount("p1")!.activeTeam).toEqual(active);
  });

  it("rejects an unknown account", () => {
    const { service } = makeService();
    expect(() => service.setDefenseTeam({ accountId: "ghost-account", instanceIds: [] })).toThrowError(
      expect.objectContaining({ code: "UNKNOWN_ACCOUNT" }),
    );
  });
});

describe("GameService.setGuildDefenseTeam", () => {
  it("persists a valid loadout", () => {
    const { service } = makeService();
    const res = service.setGuildDefenseTeam({ accountId: "p1", instanceIds: ["h-dagerna", "h-flena"] });
    expect(res.guildDefenseTeam).toEqual(["h-dagerna", "h-flena"]);
    expect(service.getAccount("p1")!.guildDefenseTeam).toEqual(["h-dagerna", "h-flena"]);
  });

  it("rejects oversized / unowned / duplicate teams without mutating", () => {
    const { service } = makeService();
    const before = service.getAccount("p1")!.guildDefenseTeam;
    const cases: Array<[string[], string]> = [
      [["a", "b", "c", "d", "e"], "TEAM_TOO_LARGE"],
      [["ghost"], "UNOWNED_HERO"],
      [["h-dagerna", "h-dagerna"], "DUPLICATE_HERO"],
    ];
    for (const [instanceIds, code] of cases) {
      try {
        service.setGuildDefenseTeam({ accountId: "p1", instanceIds });
        throw new Error(`expected ${code}`);
      } catch (err) {
        expect((err as RunError).code).toBe(code);
      }
    }
    expect(service.getAccount("p1")!.guildDefenseTeam).toEqual(before);
  });

  it("allows an empty team", () => {
    const { service } = makeService();
    expect(service.setGuildDefenseTeam({ accountId: "p1", instanceIds: [] }).guildDefenseTeam).toEqual([]);
    expect(service.getAccount("p1")!.guildDefenseTeam).toEqual([]);
  });

  // Two separate lists: each setter writes its own and leaves the other as it
  // was. The values differ on purpose, so a setter writing the wrong field
  // cannot pass by coincidence.
  it("the guild team and the Arena team never overwrite each other", () => {
    const { service } = makeService();
    service.setDefenseTeam({ accountId: "p1", instanceIds: ["h-flena"] });
    service.setGuildDefenseTeam({ accountId: "p1", instanceIds: ["h-dagerna"] });
    expect(service.getAccount("p1")!.defenseTeam).toEqual(["h-flena"]);
    expect(service.getAccount("p1")!.guildDefenseTeam).toEqual(["h-dagerna"]);
    service.setDefenseTeam({ accountId: "p1", instanceIds: [] });
    expect(service.getAccount("p1")!.guildDefenseTeam).toEqual(["h-dagerna"]);
  });

  it("rejects an unknown account", () => {
    const { service } = makeService();
    expect(() => service.setGuildDefenseTeam({ accountId: "ghost-account", instanceIds: [] })).toThrowError(
      expect.objectContaining({ code: "UNKNOWN_ACCOUNT" }),
    );
  });
});

// Moved verbatim from tests/game/pvp.test.ts ("Arena shop: buy spends points +
// grants; guards unknown item + insufficient points") when PvpService.buyArena
// moved to GameService.buyArenaItem — same assertions, adapted to this file's
// own makeService()/toThrowError conventions instead of pvp.test.ts's local
// seedPlayer()/expectCode() helpers.
describe("GameService.buyArenaItem", () => {
  it("spends points + grants; guards unknown item + insufficient points", () => {
    const { service, accounts } = makeService();
    const a = accounts.get("p1")!;
    a.arenaPoints = 100;
    accounts.save(a);

    // Arena Points buy UTILITY only — energy (cost 40 -> +20, once a day). NO
    // Gold item exists (the Arena must not mint Gold).
    const buy = service.buyArenaItem("p1", "energy", "arena-req-0003");
    expect(buy.granted.energy).toBe(20);
    expect(buy.arenaPoints).toBe(60);
    expect(() => service.buyArenaItem("p1", "gold", "arena-req-0004")).toThrowError(
      expect.objectContaining({ code: "ARENA_UNKNOWN_ITEM" }),
    ); // no gold item
    expect(() => service.buyArenaItem("p1", "nope", "arena-req-0005")).toThrowError(
      expect.objectContaining({ code: "ARENA_UNKNOWN_ITEM" }),
    );
    const broke = accounts.get("p1")!;
    broke.arenaPoints = 0;
    accounts.save(broke);
    expect(() => service.buyArenaItem("p1", "scroll", "arena-req-0006")).toThrowError(
      expect.objectContaining({ code: "NOT_ENOUGH_POINTS" }),
    );
  });

  it("rejects an unknown account", () => {
    const { service } = makeService();
    expect(() => service.buyArenaItem("ghost-account", "energy", "arena-req-0007")).toThrowError(
      expect.objectContaining({ code: "UNKNOWN_ACCOUNT" }),
    );
  });
});

describe("GameService.unlockRegion", () => {
  it("appends a new region id and persists it", () => {
    const { service } = makeService();
    expect(service.getAccount("p1")!.unlockedRegions).toEqual([]);
    const res = service.unlockRegion({ accountId: "p1", regionId: "nelychbo" });
    expect(res.unlockedRegions).toEqual(["nelychbo"]);
    expect(service.getAccount("p1")!.unlockedRegions).toEqual(["nelychbo"]);
  });

  it("is idempotent — re-unlocking an already-unlocked region is a no-op", () => {
    const { service } = makeService();
    service.unlockRegion({ accountId: "p1", regionId: "nelychbo" });
    const res = service.unlockRegion({ accountId: "p1", regionId: "nelychbo" });
    expect(res.unlockedRegions).toEqual(["nelychbo"]);
  });

  it("accumulates multiple regions", () => {
    const { service, accounts } = makeService(OPEN_CONFIG);
    const a = accounts.get("p1")!;
    // hellvorge's own condition: the first CHAPTER finished (its boss beaten
    // on the server, settleRun) — it used to be one tutorial win, see S10.
    a.completedChapters = [DEFAULT_CONFIG.progression.chapters[0]!.id];
    accounts.save(a);
    service.unlockRegion({ accountId: "p1", regionId: "nelychbo" });
    const res = service.unlockRegion({ accountId: "p1", regionId: "hellvorge" });
    expect(res.unlockedRegions).toEqual(["nelychbo", "hellvorge"]);
  });

  it("throws UNKNOWN_ACCOUNT for a missing account", () => {
    const { service } = makeService();
    expect(() => service.unlockRegion({ accountId: "ghost", regionId: "nelychbo" })).toThrow(RunError);
  });

  // the map (Start.js) decided a region was unlocked and the
  // server stored whatever id it was sent - any string, any length, with no
  // condition checked. The same rules now decide on the server.
  const codeOf = (fn: () => unknown) => {
    try {
      fn();
      return "ok";
    } catch (err) {
      return (err as RunError).code;
    }
  };

  it("refuses a region whose condition the account does not meet, and stores nothing", () => {
    const { service } = makeService();
    expect(service.getAccount("p1")!.tutorialDone).toBe(false);
    expect(codeOf(() => service.unlockRegion({ accountId: "p1", regionId: "arena" }))).toBe("REGION_LOCKED");
    expect(codeOf(() => service.unlockRegion({ accountId: "p1", regionId: "hellvorge" }))).toBe("REGION_LOCKED");
    expect(service.getAccount("p1")!.unlockedRegions).toEqual([]);
  });

  it("refuses an id that is not a region at all, whatever its length", () => {
    const { service } = makeService();
    for (const regionId of ["aurelium", "not-a-region", "x".repeat(10_000)]) {
      expect(codeOf(() => service.unlockRegion({ accountId: "p1", regionId })), regionId.slice(0, 20)).toBe("REGION_LOCKED");
    }
    expect(service.getAccount("p1")!.unlockedRegions).toEqual([]);
  });

  it("allows each region once its own condition is met on the server", () => {
    const { service, accounts } = makeService(OPEN_CONFIG);
    const a = accounts.get("p1")!;
    a.tutorialDone = true;
    a.completedChapters = [DEFAULT_CONFIG.progression.chapters[0]!.id];
    accounts.save(a);
    for (const regionId of ["nelychbo", "hellvorge", "arena"]) {
      expect(codeOf(() => service.unlockRegion({ accountId: "p1", regionId })), regionId).toBe("ok");
    }
  });
});

describe("GameService.setHeroFavorite", () => {
  it("sets the flag and persists it", () => {
    const { service } = makeService();
    const id = service.getAccount("p1")!.heroes[0]!.instanceId;
    const res = service.setHeroFavorite({ accountId: "p1", instanceId: id, favorite: true });
    expect(res).toEqual({ accountId: "p1", instanceId: id, favorite: true });
    expect(service.getAccount("p1")!.heroes[0]!.favorite).toBe(true);
  });

  it("unsets it again", () => {
    const { service } = makeService();
    const id = service.getAccount("p1")!.heroes[0]!.instanceId;
    service.setHeroFavorite({ accountId: "p1", instanceId: id, favorite: true });
    service.setHeroFavorite({ accountId: "p1", instanceId: id, favorite: false });
    expect(service.getAccount("p1")!.heroes[0]!.favorite).toBe(false);
  });

  it("takes a VALUE, so repeating the same request lands on the same state", () => {
    // The reason this is not a toggle: a double click or a retried request
    // must not land on the opposite of what the player saw.
    const { service } = makeService();
    const id = service.getAccount("p1")!.heroes[0]!.instanceId;
    service.setHeroFavorite({ accountId: "p1", instanceId: id, favorite: true });
    const res = service.setHeroFavorite({ accountId: "p1", instanceId: id, favorite: true });
    expect(res.favorite).toBe(true);
  });

  it("touches only the hero it names", () => {
    const { service } = makeService();
    const heroes = service.getAccount("p1")!.heroes;
    service.setHeroFavorite({ accountId: "p1", instanceId: heroes[0]!.instanceId, favorite: true });
    const after = service.getAccount("p1")!.heroes;
    expect(after.slice(1).map((h) => h.favorite ?? false)).toEqual(after.slice(1).map(() => false));
  });

  it("a fresh account has no favourites — the field is simply absent", () => {
    // This IS the migration: an old save has no such field, and every reader
    // treats absent as "not a favourite".
    const { service } = makeService();
    expect(service.getAccount("p1")!.heroes.every((h) => h.favorite === undefined)).toBe(true);
  });

  it("throws UNOWNED_HERO for a hero this account does not have", () => {
    const { service } = makeService();
    expect(() => service.setHeroFavorite({ accountId: "p1", instanceId: "h-nope", favorite: true }))
      .toThrow(RunError);
  });

  it("throws UNKNOWN_ACCOUNT for a missing account", () => {
    const { service } = makeService();
    expect(() => service.setHeroFavorite({ accountId: "ghost", instanceId: "h-lena", favorite: true }))
      .toThrow(RunError);
  });
});

describe("GameService.equipGear", () => {
  // Roster unification (2026-08-28): account.heroes[0] was h-knight (Aqua,
  // mage) — now h-dagerna (hunter).
  const spec = (overrides: Partial<GearDropSpec> = {}): GearDropSpec => ({
    slot: "weapon", rarity: "common", class: "hunter", requiredLevel: 1, itemId: "weapon-hunter-1",
    substats: [{ stat: "atk", percent: false, value: 100 }],
    ...overrides,
  });

  it("equips a matching-class, level-eligible piece", () => {
    const { service, accounts } = makeService();
    const account = accounts.get("p1")!;
    const g = grantGear(account, spec(), DEFAULT_CONFIG); // hunter — h-dagerna is a hunter
    accounts.save(account);
    const res = service.equipGear({ accountId: "p1", instanceId: "h-dagerna", gearId: g.id });
    expect(res.heroes.find((h) => h.instanceId === "h-dagerna")!.equipped?.weapon).toBe(g.id);
  });

  it("rejects the wrong class (threads config through to the domain check)", () => {
    const { service, accounts } = makeService();
    const account = accounts.get("p1")!;
    const g = grantGear(account, spec({ class: "warrior" }), DEFAULT_CONFIG); // h-dagerna is a hunter, not a warrior
    accounts.save(account);
    expect(() => service.equipGear({ accountId: "p1", instanceId: "h-dagerna", gearId: g.id })).toThrowError(RunError);
    try {
      service.equipGear({ accountId: "p1", instanceId: "h-dagerna", gearId: g.id });
    } catch (err) {
      expect((err as RunError).code).toBe("GEAR_WRONG_CLASS");
    }
  });

  it("rejects a piece above the hero's level", () => {
    const { service, accounts } = makeService();
    const account = accounts.get("p1")!;
    const g = grantGear(account, spec({ requiredLevel: 999 }), DEFAULT_CONFIG);
    accounts.save(account);
    try {
      service.equipGear({ accountId: "p1", instanceId: "h-dagerna", gearId: g.id });
      throw new Error("expected GEAR_LEVEL_TOO_LOW");
    } catch (err) {
      expect((err as RunError).code).toBe("GEAR_LEVEL_TOO_LOW");
    }
  });
});
