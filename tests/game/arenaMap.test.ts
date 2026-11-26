/**
 * The Arena's map (src/game/arenaMap.ts, 2026-10-17): every distinct Nelychbo
 * map, drawn by the SERVER from the match's seed, never the map either player
 * saw in their previous Arena match.
 *
 * Origin, not value: the expected key is recomputed here from the match's own
 * seed (the same seedFor the service uses, from both run counters) and the
 * pool, over many matches with many different outcomes - a service that took
 * the first map, a fixed map or Math.random would land on the expected key in
 * a match or two, never in all of them.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { LivePvpService } from "../../src/game/pvp-live";
import { CasualPvpService, type CasualSettlement } from "../../src/game/pvp-casual";
import { arenaMapPool, pickArenaMap, type ArenaSceneReader } from "../../src/game/arenaMap";
import { seedFor } from "../../src/game/seed";
import type { Account, HeroInstance } from "../../src/game/types";

const SALT = "arena-test-salt";
const CONFIG = { ...DEFAULT_CONFIG, seedSalt: SALT };
const NOW = 3_000_000;
const HERO_ID = Object.keys(DEFAULT_CONFIG.heroes)[0]!;

const fig = (slot: number) => ({ id: "x", slot, x: slot - 1.5, y: -0.4, scaleMult: 1, rotDeg: 0 });
const scene = (bg: string, enemies = 4, heroes = 4) => ({
  bg, cam: { zoom: 1, panX: 0, panY: 0 }, ground: { groundTop: 1.3, groundBottom: -4.8, scaleFar: 0.55, scaleNear: 1.15 },
  shadow: { opacity: 0.5, size: 1 },
  heroes: Array.from({ length: heroes }, (_, i) => fig(i)), enemies: Array.from({ length: enemies }, (_, i) => fig(i)), savedAt: 0,
});

/** Twelve maps of Nelychbo (one shared by two scenes, one first seen with 3 spots), plus scenes the pool must leave out. */
function store(): ArenaSceneReader {
  const all: Record<string, unknown> = {};
  for (let i = 1; i <= 12; i++) all[`nelychbo-${i}-1`] = scene(`/bg/map-${i}.jpg`);
  all["nelychbo-1-2"] = scene("/bg/map-1.jpg"); // the same picture as 1-1: one map
  all["nelychbo-13-1"] = scene("/bg/map-13.jpg", 3); // 3 spots first...
  all["nelychbo-13-2"] = scene("/bg/map-13.jpg", 4); // ...then 4 on the same picture: this one
  all["nelychbo-14-1"] = scene("/bg/map-14.jpg", 3); // only ever 3 spots: kept (the client adds the 4th)
  all["windhaven-1-1"] = scene("/bg/wind.jpg"); // another region
  all["nelychbo-15-1"] = scene("/bg/map-15.jpg", 0); // no enemy spots: cannot field a match
  all["nelychbo-boss"] = scene("/bg/boss.jpg"); // not a location key
  return { all: () => all };
}

const hero = (instanceId: string): HeroInstance => ({ instanceId, heroId: HERO_ID, level: 10, xp: 0, unlockedSpells: 3 });
function seedAccount(accounts: InMemoryAccountRepository, id: string, runCounter: number, lastArenaMap?: string): Account {
  const a = createAccount(id, NOW, CONFIG, [hero(`${id}-h0`)], id);
  a.activeTeam = [`${id}-h0`];
  a.tutorialDone = true;
  a.runCounter = runCounter;
  if (lastArenaMap) a.lastArenaMap = lastArenaMap;
  accounts.save(a);
  return a;
}

/** One ranked pairing of p1 (`ra`) and p2 (`rb`): the map both see and the seed it must come from. */
function rankedMatch(ra: number, rb: number, last: [string?, string?] = [], scenes: ArenaSceneReader | null = store()) {
  const accounts = new InMemoryAccountRepository();
  seedAccount(accounts, "p1", ra, last[0]);
  seedAccount(accounts, "p2", rb, last[1]);
  const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: scenes, accounts, clock: { now: () => NOW }, config: CONFIG });
  svc.joinQueue("p1");
  const b = svc.joinQueue("p2").match!;
  const a = svc.poll("p1").match!;
  return { a, b, accounts, seed: seedFor(SALT, "live", "p1", ra, "p2", rb) };
}

describe("the Arena's map pool", () => {
  it("is one scene per distinct Nelychbo picture, in location order, the 4-spot scene of a picture first", () => {
    expect(arenaMapPool(store())).toEqual([
      ...Array.from({ length: 12 }, (_, i) => `nelychbo-${i + 1}-1`),
      "nelychbo-13-2",
      "nelychbo-14-1",
    ]);
  });
});

describe("the seeded draw", () => {
  const pool = arenaMapPool(store());

  it("is the same map for the same seed, and the seed decides it", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const k = pickArenaMap(SALT, `seed-${i}`, pool, []);
      expect(pickArenaMap(SALT, `seed-${i}`, pool, [])).toBe(k);
      seen.add(k!);
    }
    expect(seen.size).toBeGreaterThan(10); // many maps over many seeds, not one
    // the salt is part of it: a client that knows the match cannot work the map out
    const other = Array.from({ length: 30 }, (_, i) => pickArenaMap("other-salt", `seed-${i}`, pool, []));
    expect(other).not.toEqual(Array.from({ length: 30 }, (_, i) => pickArenaMap(SALT, `seed-${i}`, pool, [])));
  });

  it("never draws a map either player saw last, though the same seed would have", () => {
    for (let i = 0; i < 200; i++) {
      // the map this seed draws with nothing left out
      const free = pickArenaMap(SALT, `seed-${i}`, pool, [])!;
      const other = pool[(pool.indexOf(free) + 1) % pool.length]!;
      const k = pickArenaMap(SALT, `seed-${i}`, pool, [free, other]);
      expect(k).not.toBe(free);
      expect(k).not.toBe(other);
    }
  });

  it("draws from the whole pool when the exclusions would leave nothing, and gives no map for no pool", () => {
    expect(pickArenaMap(SALT, "s", ["only"], ["only"])).toBe("only");
    expect(pickArenaMap(SALT, "s", [], [])).toBeNull();
  });
});

describe("a ranked match's map", () => {
  it("is the one the match's own seed draws, the same for both players", () => {
    const pool = arenaMapPool(store());
    const seen = new Set<string>();
    for (let i = 0; i < 25; i++) {
      const { a, b, seed } = rankedMatch(i * 3, i * 7 + 1);
      expect(a.arenaScene).toBe(pickArenaMap(SALT, seed, pool, []));
      expect(b.arenaScene).toBe(a.arenaScene);
      seen.add(a.arenaScene!);
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it("leaves out each player's previous map, and becomes both players' previous map", () => {
    const pool = arenaMapPool(store());
    for (let i = 0; i < 25; i++) {
      // each player last saw exactly the map this seed would draw with nothing left out, or its neighbour
      const free = pickArenaMap(SALT, seedFor(SALT, "live", "p1", i, "p2", i + 50), pool, [])!;
      const next = pool[(pool.indexOf(free) + 1) % pool.length]!;
      const last: [string, string] = i % 2 ? [free, next] : [next, free];
      const { a, accounts, seed } = rankedMatch(i, i + 50, last);
      expect(a.arenaScene).not.toBe(free);
      expect(a.arenaScene).not.toBe(next);
      expect(a.arenaScene).toBe(pickArenaMap(SALT, seed, pool, last));
      expect(accounts.get("p1")!.lastArenaMap).toBe(a.arenaScene);
      expect(accounts.get("p2")!.lastArenaMap).toBe(a.arenaScene);
    }
  });

  it("is null with no scenes, and the accounts keep what they had", () => {
    const { a, accounts } = rankedMatch(1, 2, ["nelychbo-3-1"], null);
    expect(a.arenaScene).toBeNull();
    expect(accounts.get("p1")!.lastArenaMap).toBe("nelychbo-3-1");
  });
});

describe("a casual match's map", () => {
  it("is drawn from the match's own seed without the player's previous map", () => {
    const pool = arenaMapPool(store());
    for (let i = 0; i < 25; i++) {
      const accounts = new InMemoryAccountRepository();
      const free = pickArenaMap(SALT, seedFor(SALT, "p1", "casual", i), pool, [])!;
      seedAccount(accounts, "p1", i, free);
      const svc = new CasualPvpService({
        minigameReview: () => {}, arenaScenes: store(), accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(),
        clock: { now: () => NOW }, config: CONFIG,
      });
      const view = svc.start("p1", "easy");
      expect(view.arenaScene).not.toBe(free);
      expect(view.arenaScene).toBe(pickArenaMap(SALT, seedFor(SALT, "p1", "casual", i), pool, [free]));
      expect(accounts.get("p1")!.lastArenaMap).toBe(view.arenaScene);
    }
  });
});
