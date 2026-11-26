/**
 * Sudden death (the designer, 2026-10-28: "PvP draws: a limit of 300
 * unit-turns, then sudden death, so that a match always ends with a result").
 *
 * The engine's half (src/engine/suddenDeath.ts) and its wiring: every Arena
 * fight - ranked (pvp-live.ts), casual (pvp-casual.ts), a guild
 * war's (guild.ts) - is started with config.pvp.fight's rules. The wiring
 * tests run a config with numbers of their own (277 / 555), so an input that
 * carries them can only have read them from the config, through pvpFightRules.
 */
import { describe, expect, it, vi } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";

const { inputs, wrap } = vi.hoisted(() => {
  const inputs: { via: string; input: BattleInput }[] = [];
  const wrap = (via: string, fn: (...a: unknown[]) => unknown) => (input: BattleInput, ...rest: unknown[]) => {
    inputs.push({ via, input });
    return fn(input, ...rest);
  };
  return { inputs, wrap };
});
vi.mock("../../src/engine/index", async (orig) => {
  const real = await orig<typeof import("../../src/engine/index")>();
  return { ...real, resolveBattle: wrap("resolveBattle", real.resolveBattle as (...a: unknown[]) => unknown) };
});
vi.mock("../../src/engine/manual", async (orig) => {
  const real = await orig<typeof import("../../src/engine/manual")>();
  return {
    ...real,
    resolveManual: wrap("resolveManual", real.resolveManual as (...a: unknown[]) => unknown),
    resolveArena: wrap("resolveArena", real.resolveArena as (...a: unknown[]) => unknown),
  };
});

import { resolveBattle } from "../../src/engine/index";
import { resolveManual } from "../../src/engine/manual";
import { capOutcome, suddenDamage, suddenHeal } from "../../src/engine/suddenDeath";
import type { BattleState } from "../../src/engine/state";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { autoUnlockCountForLevel, buildPlayerTeam } from "../../src/game/heroes";
import { pvpFightRules } from "../../src/game/pvpFight";
import { LivePvpService } from "../../src/game/pvp-live";
import { CasualPvpService, type CasualSettlement } from "../../src/game/pvp-casual";
import { GuildService } from "../../src/game/guild";
import { InMemoryAccountRepository, InMemoryGuildStore, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { arenaInput } from "../../src/game/arenaRules";
import { drawTrialTeams } from "../../src/game/trialTeams";
import { grantGear, rollGearPiece } from "../../src/game/gear";
import { botPasses, rewardFor } from "../../src/game/minigame";
import { MINIGAME_EVERY_ROUNDS } from "../../src/engine/rounds";
import { Rng } from "../../src/engine/rng";
import type { GameConfig, GearSlot } from "../../src/game/types";
import type { HeroConfig } from "../../src/types/entities";
import type { BattleInput } from "../../src/types/io";

const NOW = 3_000_000;
const SD = { afterTurns: 10, damageStepPct: 10, healPct: 50 };
const at = (turn: number, sd = SD) => ({ turn, waveStartTurn: 0, suddenDeath: sd }) as unknown as BattleState;

describe("the engine's sudden death", () => {
  it("changes nothing up to afterTurns, then compounds the damage a unit-turn at a time", () => {
    expect(suddenDamage(at(10), 100)).toBe(100);
    expect(suddenDamage(at(11), 100)).toBe(110);
    expect(suddenDamage(at(12), 100)).toBe(121);
    expect(suddenDamage(at(20), 100)).toBe(259); // 1.1^10
    expect(suddenDamage({ turn: 999, waveStartTurn: 0 } as unknown as BattleState, 100)).toBe(100); // no rules, no change
  });

  it("halves a heal from the same unit-turn, never before", () => {
    expect(suddenHeal(at(10), 300)).toBe(300);
    expect(suddenHeal(at(11), 300)).toBe(150);
    expect(suddenHeal(at(500), 300)).toBe(150);
  });

  it("at the cap the side with more of its max HP left wins; a draw only on an exact tie or without the rules", () => {
    const unit = (side: string, hp: number, maxHp: number) => ({ side, hp, maxHp, alive: hp > 0 });
    const state = (units: unknown[], sd: typeof SD | null = SD) => ({ units, ...(sd ? { suddenDeath: sd } : {}) }) as unknown as BattleState;
    // allies 50 % of 2000, enemies 60 % of 1000: a share, not a sum of HP
    expect(capOutcome(state([unit("ally", 600, 1000), unit("ally", 400, 1000), unit("enemy", 600, 1000)]))).toBe("lose");
    expect(capOutcome(state([unit("ally", 700, 1000), unit("enemy", 600, 1000), unit("enemy", 0, 1000)]))).toBe("win");
    expect(capOutcome(state([unit("ally", 500, 1000), unit("enemy", 500, 1000)]))).toBe("draw");
    expect(capOutcome(state([unit("ally", 900, 1000), unit("enemy", 1, 1000)], null))).toBe("draw");
  });

  // tools/draw_sim --pvp, made a test: the reference team (two healers)
  // against its own copy drew 200 of 200 at the old cap
  it("a mirror of two healers, which draws on time without it, always ends with a result", () => {
    const ids = referenceTeam(18).map((h) => h.heroId);
    const side = (id: string) => {
      const heroes = ids.map((heroId) => ({ instanceId: `${id}-${heroId}`, heroId, level: 18, xp: 0, unlockedSpells: autoUnlockCountForLevel(18) }));
      const a = createAccount(id, NOW, DEFAULT_CONFIG, heroes);
      return buildPlayerTeam(a, heroes.map((h) => h.instanceId), DEFAULT_CONFIG);
    };
    const rules = pvpFightRules(DEFAULT_CONFIG);
    let bareDraws = 0;
    for (let s = 0; s < 12; s++) {
      const input = { allies: side("a"), enemies: side("b"), seed: `mirror:${s}` };
      if (resolveBattle(input).outcome === "draw") bareDraws++;
      const r = resolveBattle({ ...input, ...rules });
      expect(r.outcome).not.toBe("draw");
      expect(r.turns).toBeGreaterThan(rules.suddenDeath!.afterTurns); // it took sudden death to end it
      expect(r.turns).toBeLessThan(rules.maxTurns!); // and the cap's HP count never had to
      // the manual engine (ranked, casual) plays it the same, both sides on auto
      const m = resolveManual({ ...input, ...rules }, [], { controlled: [] });
      expect(m.status).toBe("finished");
      expect(m.status === "finished" && m.result.outcome).toBe(r.outcome);
    }
    expect(bareDraws).toBe(12);
  });
});

describe("every Arena fight is started with config.pvp.fight", () => {
  const CONFIG: GameConfig = { ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, fight: { maxTurns: 555, suddenDeath: { afterTurns: 277, damageStepPct: 13, healPct: 41 } } } };
  const expected = { maxTurns: 555, suddenDeath: { afterTurns: 277, damageStepPct: 13, healPct: 41 } };
  const seedAccount = (accounts: InMemoryAccountRepository, id: string) => {
    const heroes = ["mesna", "lena"].map((h, i) => ({ instanceId: `${id}-h${i}`, heroId: h, level: 12, xp: 0, unlockedSpells: 1 }));
    const a = createAccount(id, NOW, CONFIG, heroes, id);
    a.activeTeam = heroes.map((h) => h.instanceId);
    a.energy = 100;
    a.tutorialDone = true;
    accounts.save(a);
  };
  const last = (via: string) => [...inputs].reverse().find((x) => x.via === via)?.input;

  it("ranked", () => {
    const accounts = new InMemoryAccountRepository();
    seedAccount(accounts, "p1");
    seedAccount(accounts, "p2");
    const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock: fixedClock(NOW), config: CONFIG });
    svc.joinQueue("p1");
    const id = svc.joinQueue("p2").match!.matchId;
    inputs.length = 0;
    svc.pick(id, "p1", ["p1-h0"], true);
    svc.pick(id, "p2", ["p2-h0"], true);
    expect(svc.poll("p1").match!.state).not.toBeNull();
    const input = last("resolveArena") ?? last("resolveManual");
    expect(input).toMatchObject(expected);
  });

  it("casual", () => {
    const accounts = new InMemoryAccountRepository();
    seedAccount(accounts, "p1");
    const svc = new CasualPvpService({ minigameReview: () => {}, arenaScenes: null, accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock: fixedClock(NOW), config: CONFIG });
    inputs.length = 0;
    svc.start("p1", "medium");
    expect(last("resolveArena") ?? last("resolveManual")).toMatchObject(expected);
  });

  it("a guild war's", () => {
    const accounts = new InMemoryAccountRepository();
    const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds: new InMemoryGuildStore(), clock: fixedClock(NOW), config: CONFIG });
    for (const id of ["a1", "b1"]) {
      const a = createAccount(id, NOW, CONFIG, referenceTeam(), id.toUpperCase());
      a.runCounter = 1;
      a.gold = 10_000;
      accounts.save(a);
    }
    svc.create({ accountId: "a1", name: "Aces", tag: "ACE" });
    const gb = svc.create({ accountId: "b1", name: "Bunglers", tag: "BUN" });
    inputs.length = 0;
    svc.declareWar({ accountId: "a1", targetGuildId: gb.id });
    expect(last("resolveBattle")).toMatchObject(expected);
  });
});

// The one lever (arenaRules.ts): numbers of this file's own, so a team can only
// show them if the mode read them from the config it was given.
describe("every Arena fight is fought at config.pvp.pace", () => {
  const CONFIG: GameConfig = { ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, pace: { hpScale: 0.37, defScale: 0.61 }, live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 } } };
  const UNPACED: GameConfig = { ...CONFIG, pvp: { ...CONFIG.pvp, pace: { hpScale: 1, defScale: 1 } } };
  const paced = (h: HeroConfig) => ({ hp: Math.max(1, Math.round(h.stats.hp * 0.37)), def: Math.round(h.stats.def * 0.61) });
  const stats = (team: HeroConfig[]) => team.map((h) => ({ hp: h.stats.hp, def: h.stats.def }));
  const last = (via: string) => [...inputs].reverse().find((x) => x.via === via)?.input as BattleInput | undefined;
  const seedAccount = (accounts: InMemoryAccountRepository, id: string) => {
    const heroes = ["mesna", "lena"].map((h, i) => ({ instanceId: `${id}-h${i}`, heroId: h, level: 12, xp: 0, unlockedSpells: 1 }));
    const a = createAccount(id, NOW, CONFIG, heroes, id);
    a.activeTeam = heroes.map((h) => h.instanceId);
    a.energy = 100;
    a.tutorialDone = true;
    accounts.save(a);
    return a;
  };

  it("ranked", () => {
    const accounts = new InMemoryAccountRepository();
    const a = seedAccount(accounts, "p1");
    const b = seedAccount(accounts, "p2");
    const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock: fixedClock(NOW), config: CONFIG });
    svc.joinQueue("p1");
    svc.joinQueue("p2"); // no pick here (pickMs 0): the fight starts at the pairing
    expect(svc.poll("p1").match!.state).not.toBeNull();
    const input = (svc as unknown as { matches: Map<string, { input: BattleInput }> }).matches.values().next().value!.input;
    const want = [a, b].flatMap((x) => buildPlayerTeam(x, x.activeTeam, CONFIG).map(paced));
    expect(stats([...input.allies, ...input.enemies])).toEqual(want);
  });

  it("casual", () => {
    const accounts = new InMemoryAccountRepository();
    const a = seedAccount(accounts, "p1");
    const svc = new CasualPvpService({ minigameReview: () => {}, arenaScenes: null, accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock: fixedClock(NOW), config: CONFIG });
    inputs.length = 0;
    svc.start("p1", "medium");
    const input = last("resolveArena") ?? last("resolveManual");
    expect(stats(input!.allies)).toEqual(buildPlayerTeam(a, a.activeTeam, CONFIG).map(paced));
  });

  it("a guild war's", () => {
    const accounts = new InMemoryAccountRepository();
    const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds: new InMemoryGuildStore(), clock: fixedClock(NOW), config: CONFIG });
    const made = ["a1", "b1"].map((id) => {
      const a = createAccount(id, NOW, CONFIG, referenceTeam(), id.toUpperCase());
      a.runCounter = 1;
      a.gold = 10_000;
      accounts.save(a);
      return a;
    });
    svc.create({ accountId: "a1", name: "Aces", tag: "ACE" });
    const gb = svc.create({ accountId: "b1", name: "Bunglers", tag: "BUN" });
    inputs.length = 0;
    svc.declareWar({ accountId: "a1", targetGuildId: gb.id });
    expect(stats(last("resolveBattle")!.allies)).toEqual(buildPlayerTeam(made[0]!, made[0]!.activeTeam, CONFIG).map(paced));
  });

  it("the trial's, at its draw - once, so the preview shows the fight's own numbers", () => {
    const bare = drawTrialTeams(UNPACED, "pace").sides;
    const drawn = drawTrialTeams(CONFIG, "pace").sides;
    expect(stats(drawn[0].team)).toEqual(bare[0].team.map(paced));
    expect(stats(drawn[1].team)).toEqual(bare[1].team.map(paced));
    // the engine gets the four the preview showed: no second cut at the fight
    const accounts = new InMemoryAccountRepository();
    seedAccount(accounts, "p1");
    const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock: fixedClock(NOW), config: CONFIG });
    svc.setTrial({ requireOpen: () => {}, settle: () => {}, linked: () => false } as never);
    const m = svc.challengeAgent("p1", "apprentice").match!;
    inputs.length = 0;
    svc.trialReady(m.matchId, "p1");
    expect(svc.poll("p1").match!.state).not.toBeNull();
    const input = last("resolveArena") ?? last("resolveManual");
    const shown = [...m.trial!.yours, ...m.trial!.theirs].map((h) => ({ hp: h.stats.hp, def: h.stats.def }));
    const fought = stats([...input!.allies, ...input!.enemies]);
    expect([...fought].sort((x, y) => x.hp - y.hp)).toEqual([...shown].sort((x, y) => x.hp - y.hp));
  });
});

// tools/draw_sim/pace.ts, made a test: fights of new and of geared players on
// the real config, their minigames played. Inverse: red at the old Arena's HP
// x0.5 with DEF x1, and with no pace at all.
describe("the Arena's pace at the game's own numbers", () => {
  const ROSTER = [["mesna", "lena", "dagerna", "thusna"], ["ryass", "flena", "cyhan", "embrayet"], ["feekicee", "lena", "mesna", "cyhan"], ["thusna", "flena", "ryass", "dagerna"]];
  const SLOTS: GearSlot[] = ["weapon", "armor", "boots", "gloves", "helmet", "ring"];
  function team(ids: string[], level: number, seed: string): HeroConfig[] {
    const spells = level <= 5 ? 1 : autoUnlockCountForLevel(level);
    const heroes = ids.map((heroId, i) => ({ instanceId: `h${i}`, heroId, level, xp: 0, unlockedSpells: spells }));
    const a = createAccount("sim", NOW, DEFAULT_CONFIG, heroes);
    a.activeTeam = heroes.map((h) => h.instanceId);
    if (level > 5) {
      const rng = new Rng(`gear:${seed}`);
      for (const h of a.heroes) {
        for (const slot of SLOTS) {
          const piece = rollGearPiece(rng, DEFAULT_CONFIG.gear, level, slot);
          piece.class = DEFAULT_CONFIG.heroes[h.heroId]!.class ?? "warrior";
          h.equipped = { ...(h.equipped ?? {}), [slot]: grantGear(a, piece, DEFAULT_CONFIG).id };
        }
      }
    }
    return buildPlayerTeam(a, a.activeTeam, DEFAULT_CONFIG);
  }
  const grants = (seed: string) => (n: number) => (["ally", "enemy"] as const)
    .filter((side) => botPasses("pace", "test", seed, n, side, 0.55))
    .map((side) => ({ side, id: rewardFor("pace", "test", seed, n) }));
  const fights = (level: number) => Array.from({ length: 48 }, (_, i) => {
    const seed = `pace:${level}:${i}`;
    const input = arenaInput(team(ROSTER[i % 4]!, level, `a${i}`), team(ROSTER[(i + 1) % 4]!, level, `b${i}`), seed, DEFAULT_CONFIG);
    return resolveBattle(input, undefined, { minigame: grants(seed) });
  });
  const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;

  for (const level of [5, 20]) {
    it(`at level ${level} a fight takes 45-85 unit-turns, is decided, and a healer heals without outlasting the damage`, () => {
      const all = fights(level);
      const med = median(all.map((r) => r.turns));
      expect(med).toBeGreaterThanOrEqual(45);
      expect(med).toBeLessThanOrEqual(85);
      expect(all.filter((r) => r.outcome === "draw")).toHaveLength(0);
      expect(all.filter((r) => r.turns > DEFAULT_CONFIG.pvp.fight.suddenDeath.afterTurns).length).toBeLessThanOrEqual(3);
      // the floor under a paid win: a real fight stands over it
      expect(all.filter((r) => r.turns < DEFAULT_CONFIG.pvp.live.minTurnsForReward)).toHaveLength(0);
      const sum = (r: (typeof all)[number], type: "heal" | "damage") => r.log.reduce((n, e) => n + (e.type === type ? e.amount : 0), 0);
      const heal = all.reduce((n, r) => n + sum(r, "heal"), 0), dmg = all.reduce((n, r) => n + sum(r, "damage"), 0);
      expect(heal / dmg).toBeLessThan(0.5);
      if (level === 20) expect(heal / dmg).toBeGreaterThan(0.1);
    }, 120_000);
  }

  // Every 3rd round against sudden death: two healers' stall has few units left
  // and so short rounds, the most minigames there are, and their blessings land
  // on a fight already compounding. It still ends, decided, soon after the start.
  it("a stalled fight's minigames do not hold sudden death back", () => {
    const ids = referenceTeam(18).map((h) => h.heroId);
    const after = 40;
    const rules = { maxTurns: 600, suddenDeath: { afterTurns: after, damageStepPct: 10, healPct: 50 } };
    for (let s = 0; s < 12; s++) {
      const seed = `stall:${s}`;
      const heroes = (id: string) => ids.map((heroId) => ({ instanceId: `${id}-${heroId}`, heroId, level: 18, xp: 0, unlockedSpells: autoUnlockCountForLevel(18) }));
      const side = (id: string) => { const a = createAccount(id, NOW, DEFAULT_CONFIG, heroes(id)); return buildPlayerTeam(a, heroes(id).map((h) => h.instanceId), DEFAULT_CONFIG); };
      const r = resolveBattle({ allies: side("a"), enemies: side("b"), seed, ...rules }, undefined, { minigame: () => [{ side: "ally", id: "bulwark" }, { side: "enemy", id: "bulwark" }] });
      expect(r.outcome).not.toBe("draw");
      expect(r.turns).toBeLessThan(after + 80);
      const rounds = r.log.flatMap((e) => (e.type === "minigame" ? [e.round] : []));
      for (const round of rounds) expect(round % MINIGAME_EVERY_ROUNDS).toBe(0);
    }
  }, 120_000);
});
