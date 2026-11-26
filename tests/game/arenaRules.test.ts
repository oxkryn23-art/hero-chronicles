/**
 * The battle rules a casual or ranked match is fought under
 * (arenaRules.ts; the designer, 2026-10-28): both sides'
 * HP x `pvp.pace.hpScale`, with the Arena's fight rules (sudden death,
 * pvpFight.ts). And casual's NPC is a true mirror: the player's own spells,
 * not a monster's level-gated ones.
 *
 * The HP scale here is this file's own (0.37, then 40), never the config's,
 * so a team can only show it if the service read it from the config it was
 * given.
 */
import { describe, expect, it } from "vitest";
import { CasualPvpService, casualMirror, type CasualSettlement } from "../../src/game/pvp-casual";
import { LivePvpService } from "../../src/game/pvp-live";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { buildPlayerTeam } from "../../src/game/heroes";
import { validTargetsFor } from "../../src/engine/manual";
import type { Account, GameConfig, HeroInstance } from "../../src/game/types";
import type { BattleEvent } from "../../src/types/events";

const NOW = 1_000_000;

function configWith(arenaHpScale: number): GameConfig {
  return {
    ...DEFAULT_CONFIG,
    pvp: {
      ...DEFAULT_CONFIG.pvp,
      pace: { hpScale: arenaHpScale, defScale: 1 },
      live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 },
      minigame: { ...DEFAULT_CONFIG.pvp.minigame, enabled: false },
    },
  };
}

const hero = (instanceId: string, heroId: string, level: number, unlockedSpells: number): HeroInstance => ({
  instanceId, heroId, level, xp: 0, unlockedSpells,
});

function seed(accounts: InMemoryAccountRepository, id: string, heroes: HeroInstance[]): Account {
  const a = createAccount(id, NOW, DEFAULT_CONFIG, heroes, id);
  a.activeTeam = heroes.map((h) => h.instanceId);
  a.energy = 100;
  a.tutorialDone = true;
  accounts.save(a);
  return accounts.get(id)!;
}

function casual(config: GameConfig) {
  const accounts = new InMemoryAccountRepository();
  const svc = new CasualPvpService({
    minigameReview: () => {}, arenaScenes: null, accounts, clock: { now: () => NOW },
    idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), config,
  });
  return { accounts, svc };
}

function ranked(config: GameConfig) {
  const accounts = new InMemoryAccountRepository();
  const svc = new LivePvpService({ linked: () => false, minigameReview: () => {}, arenaScenes: null, queueBot: null, accounts, clock: { now: () => NOW }, config });
  return { accounts, svc };
}

const battleEnd = (log: readonly BattleEvent[]) => log.find((e) => e.type === "battle-end") as Extract<BattleEvent, { type: "battle-end" }>;
const team = [hero("p-h1", "mesna", 10, 1), hero("p-h2", "dagerna", 10, 2)];

describe("Arena HP", () => {
  it("casual fields both sides at the config's HP share", () => {
    const config = configWith(0.37);
    const { accounts, svc } = casual(config);
    const a = seed(accounts, "p", team);
    const view = svc.start("p", "medium");
    if (view.state.status !== "awaiting") throw new Error("expected a fight");
    const full = buildPlayerTeam(a, a.activeTeam, DEFAULT_CONFIG).map((h) => Math.round(h.stats.hp * 0.37));
    const mirror = casualMirror(a, config.pvp.casual.difficulties.find((d) => d.id === "medium")!, config).map((h) => Math.round(h.stats.hp * 0.37));
    expect(view.state.allies.map((u) => u.maxHp)).toEqual(full);
    expect(view.state.enemies.map((u) => u.maxHp)).toEqual(mirror);
  });

  it("ranked fields both sides at the config's HP share", () => {
    const { accounts, svc } = ranked(configWith(0.37));
    const a = seed(accounts, "p1", team);
    const b = seed(accounts, "p2", [hero("q-h1", "mesna", 7, 1)]);
    svc.joinQueue("p1");
    svc.joinQueue("p2");
    const m = svc.poll("p1").match!;
    if (m.state?.status !== "awaiting") throw new Error("expected a fight");
    const [mine, theirs] = m.youSide === "ally" ? [m.state.allies, m.state.enemies] : [m.state.enemies, m.state.allies];
    expect(mine.map((u) => u.maxHp)).toEqual(buildPlayerTeam(a, a.activeTeam, DEFAULT_CONFIG).map((h) => Math.round(h.stats.hp * 0.37)));
    expect(theirs.map((u) => u.maxHp)).toEqual(buildPlayerTeam(b, b.activeTeam, DEFAULT_CONFIG).map((h) => Math.round(h.stats.hp * 0.37)));
  });
});

describe("the Arena's fight rules (pvpFight.ts) come with the HP share", () => {
  // At 40x HP nobody falls before sudden death: a fight here ends only
  // because it started - after its afterTurns, decided, never a draw on the
  // old 150 cap. mesna's attack is plain damage - a DoT is a share of max HP
  // and would grow with it.
  const SD = DEFAULT_CONFIG.pvp.fight;
  const HUGE = configWith(40);
  const plain = [hero("p-h1", "mesna", 10, 1)];

  it("in casual", () => {
    const { accounts, svc } = casual(HUGE);
    seed(accounts, "p", plain);
    let view = svc.start("p", "easy");
    for (let i = 0; i < 1000 && view.state.status === "awaiting"; i++) {
      const s = view.state;
      const skill = s.availableSkills[0]!;
      view = svc.act(view.matchId, "p", { skillId: skill.id, targetId: validTargetsFor(s, skill)[0]! });
    }
    if (view.state.status !== "finished") throw new Error("expected the fight to end");
    expect(view.state.result.turns).toBeGreaterThan(SD.suddenDeath.afterTurns);
    expect(view.state.result.turns).toBeLessThanOrEqual(SD.maxTurns);
    expect(battleEnd(view.state.result.log).outcome).not.toBe("draw");
  });

  it("in ranked", () => {
    const { accounts, svc } = ranked(HUGE);
    seed(accounts, "p1", plain);
    seed(accounts, "p2", [hero("q-h1", "mesna", 9, 1)]);
    svc.joinQueue("p1");
    const id = svc.joinQueue("p2").match!.matchId;
    let view = svc.poll("p1").match!;
    for (let i = 0; i < 1000 && !view.settlement; i++) {
      svc.autoAct(id, view.yourTurn ? "p1" : "p2");
      view = svc.poll("p1").match!;
    }
    if (view.state?.status !== "finished") throw new Error("expected the fight to end");
    expect(view.state.result.turns).toBeGreaterThan(SD.suddenDeath.afterTurns);
    expect(view.state.result.turns).toBeLessThanOrEqual(SD.maxTurns);
    expect(view.settlement!.outcome).not.toBe("draw");
  });
});

describe("casual's mirror", () => {
  const medium = DEFAULT_CONFIG.pvp.casual.difficulties.find((d) => d.id === "medium")!;
  const hard = DEFAULT_CONFIG.pvp.casual.difficulties.find((d) => d.id === "hard")!;

  it("fields the player's own spells - one bought spell at level 10 stays one", () => {
    const a = createAccount("p", NOW, DEFAULT_CONFIG, team);
    a.activeTeam = team.map((h) => h.instanceId);
    const mirror = casualMirror(a, medium, DEFAULT_CONFIG);
    expect(mirror.map((h) => h.skills.length)).toEqual([1, 2]);
  });

  it("is the player's team at the difficulty's level, without the player's gear", () => {
    const a = createAccount("p", NOW, DEFAULT_CONFIG, team);
    a.activeTeam = team.map((h) => h.instanceId);
    const at13 = team.map((h) => ({ ...h, level: Math.round(10 * hard.levelScale) }));
    const expected = buildPlayerTeam({ ...a, heroes: at13 }, a.activeTeam, DEFAULT_CONFIG);
    expect(casualMirror(a, hard, DEFAULT_CONFIG)).toEqual(expected);
  });
});
