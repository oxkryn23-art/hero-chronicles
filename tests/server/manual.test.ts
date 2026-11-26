/**
 * Manual battle lifecycle (the interactive web path) wired to the real account
 * pipeline: energy is debited at START (so losing/abandoning still costs), a win
 * grants audited loot EXACTLY ONCE at finish, a loss grants nothing, and neither
 * re-reading nor re-submitting a finished battle double-grants. Insufficient
 * energy at start is rejected without creating a session.
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { ManualBattles, type ManualState } from "../../src/server/manual";
import { SubmitError } from "../../src/server/sessions";
import { INSTAKILL_SKILL, SET_ENEMIES_1HP_SKILL } from "../../src/engine/manual";
import { GameService } from "../../src/game/service";
import {
  InMemoryAccountRepository,
  InMemoryIdempotencyStore,
} from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import type { Account, GameConfig } from "../../src/game/types";
import type { BattleEvent } from "../../src/types/events";
import { NO_SCENES } from "../game/scenes.fixture";

/** The log so far, whether the battle is still awaiting or already finished
 *  (a finished state carries it on `.result.log`, not `.log` directly). */
function logOf(state: ManualState): BattleEvent[] {
  return state.status === "awaiting" ? state.log : state.result.log;
}

const NOW = 1_000_000;
// Roster unification (2026-08-28): matches createAccount()'s new default starters.
const STARTER = ["h-dagerna", "h-lena", "h-flena"];

function setup(config: GameConfig = DEFAULT_CONFIG, prep?: (a: Account) => void) {
  const accounts = new InMemoryAccountRepository();
  const idempotency = new InMemoryIdempotencyStore<unknown>();
  const a = createAccount("demo", NOW, config, referenceTeam());
  prep?.(a);
  accounts.save(a);
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency, clock: fixedClock(NOW), config, officialScenes: NO_SCENES });
  return { manual: new ManualBattles(game), game };
}

/** Submit the first available skill at the first enemy until the battle ends. */
function driveToEnd(manual: ManualBattles, battleId: string, first: ManualState): ManualState {
  let state = first;
  let guard = 0;
  while (state.status === "awaiting" && guard++ < 1000) {
    state = manual.submit(battleId, "demo", {
      skillId: state.availableSkills[0]!.id,
      targetId: state.enemies[0]!.id,
    });
  }
  return state;
}

const brutal: GameConfig = {
  ...DEFAULT_CONFIG,
  dungeons: {
    ...DEFAULT_CONFIG.dungeons,
    // Roster unification, Phase 2 (2026-08-28): "orc"/"knight" were removed
    // (see config.ts's own HEROES comment) — gargoyle/dagerna instead, same
    // test intent (a hopeless mismatch).
    nightmare: {
      id: "nightmare", name: "Nightmare", energyCost: 10,
      enemies: [
        { heroId: "gargoyle", level: 20 },
        { heroId: "gargoyle", level: 20 },
        { heroId: "gargoyle", level: 20 },
      ],
      loot: { goldMin: 999, goldMax: 999, scrollChance: 100, items: [] },
      rewardXp: 500, heroXp: 500,
    },
  },
};

describe("ManualBattles lifecycle", () => {
  it("spends energy at start, before any action", () => {
    const { manual, game } = setup();
    const before = game.getAccount("demo")!.energy;
    const { state } = manual.start("demo", "nelychbo-1", STARTER);
    expect(state.status).toBe("awaiting");
    expect(game.getAccount("demo")!.energy).toBe(before - DEFAULT_CONFIG.dungeonEnergy.normal);
  });

  it("grants loot exactly once at finish; re-read / re-submit never re-grant", () => {
    const { manual, game } = setup();
    const { battleId, state } = manual.start("demo", "nelychbo-1", STARTER);
    const final = driveToEnd(manual, battleId, state);

    expect(final.status).toBe("finished");
    if (final.status !== "finished") throw new Error("expected finished");
    expect(final.result.outcome).toBe("win");
    expect(final.rewards?.rewards.gold).toBeGreaterThan(0);

    const gold = game.getAccount("demo")!.gold;
    expect(gold).toBe(final.rewards!.rewards.gold);

    // Re-reading the finished battle returns cached rewards, grants nothing more.
    const reread = manual.state(battleId, "demo");
    expect(reread.status === "finished" && reread.rewards?.rewards.gold).toBe(gold);
    expect(game.getAccount("demo")!.gold).toBe(gold);

    // No more actions after the battle ends — and still no second grant.
    expect(() => manual.submit(battleId, "demo", { skillId: "x", targetId: "y" })).toThrowError(SubmitError);
    expect(game.getAccount("demo")!.gold).toBe(gold);
  });

  it("a loss spends energy and grants nothing", () => {
    const { manual, game } = setup(brutal, (a) => {
      a.heroes = [{ instanceId: "h1", heroId: "dagerna", level: 1, xp: 0, unlockedSpells: 1 }];
    });
    const before = game.getAccount("demo")!.energy;
    const { battleId, state } = manual.start("demo", "nightmare", ["h1"]);
    const final = driveToEnd(manual, battleId, state);

    expect(final.status).toBe("finished");
    if (final.status === "finished") expect(final.result.outcome).toBe("lose");
    const acct = game.getAccount("demo")!;
    expect(acct.energy).toBe(before - 10);
    expect(acct.gold).toBe(0);
  });

  it("rejects starting with insufficient energy (RunError, no session created)", () => {
    const { manual, game } = setup(DEFAULT_CONFIG, (a) => {
      a.energy = 0;
      a.energyUpdatedAt = NOW;
    });
    expect(() => manual.start("demo", "nelychbo-1", STARTER)).toThrowError(RunError);
    expect(game.getAccount("demo")!.energy).toBe(0); // untouched
  });
});

describe("ManualBattles instakill (dev-only)", () => {
  it("clears the CURRENT wave and advances a stage (doesn't end a multi-stage run early)", () => {
    const { manual } = setup(); // nelychbo-1 is multi-stage (basic → basic → boss)
    const { battleId, state } = manual.start("demo", "nelychbo-1", STARTER);
    expect(state.status === "awaiting" && state.wave).toBe(1);

    const next = manual.instakill(battleId, "demo");
    // Wave 1 wiped → the next stage spawned; still awaiting (not a win yet).
    expect(next.status).toBe("awaiting");
    if (next.status === "awaiting") {
      expect(next.wave).toBe(2);
      expect(next.enemies.some((e) => e.alive)).toBe(true); // fresh stage-2 mobs
    }
  });

  it("instakilling each stage wins the run and settles loot exactly once", () => {
    const { manual, game } = setup();
    const { battleId } = manual.start("demo", "nelychbo-1", STARTER);
    let state = manual.state(battleId, "demo");
    let calls = 0;
    while (state.status === "awaiting" && calls++ < 20) state = manual.instakill(battleId, "demo");

    expect(state.status).toBe("finished");
    if (state.status !== "finished") throw new Error("expected finished");
    expect(state.result.outcome).toBe("win");
    // one instakill per wave — read the wave count from config so balance
    // tuning (which adds/removes stages) doesn't break this test's premise.
    const waves = 1 + (DEFAULT_CONFIG.dungeons["nelychbo-1"]!.stages?.length ?? 0);
    expect(calls).toBeGreaterThanOrEqual(waves);
    expect(state.rewards?.rewards.gold).toBeGreaterThan(0);

    const gold = game.getAccount("demo")!.gold;
    expect(gold).toBe(state.rewards!.rewards.gold);
    // Re-instakilling a finished battle throws and never re-grants.
    expect(() => manual.instakill(battleId, "demo")).toThrowError(SubmitError);
    expect(game.getAccount("demo")!.gold).toBe(gold);
  });

  it("is self-scoped: another account can't instakill your battle", () => {
    const { manual } = setup();
    const { battleId } = manual.start("demo", "nelychbo-1", STARTER);
    expect(() => manual.instakill(battleId, "someone-else")).toThrowError(SubmitError);
  });

  it("the sentinel can't be injected through a normal submit (validation rejects it)", () => {
    const { manual } = setup();
    const { battleId } = manual.start("demo", "nelychbo-1", STARTER);
    expect(() => manual.submit(battleId, "demo", { skillId: INSTAKILL_SKILL, targetId: "*" })).toThrowError(SubmitError);
  });
});

describe("ManualBattles setOneHp + armForceCrit (dev-only)", () => {
  it("setOneHp reduces every living enemy to 1 HP without ending the battle", () => {
    const { manual } = setup();
    const { battleId, state } = manual.start("demo", "nelychbo-1", STARTER);
    expect(state.status === "awaiting" && state.enemies.every((e) => e.hp > 1)).toBe(true);

    const after = manual.setOneHp(battleId, "demo");
    expect(after.status).toBe("awaiting");
    if (after.status !== "awaiting") return;
    expect(after.enemies.every((e) => !e.alive || e.hp === 1)).toBe(true);
  });

  it("setOneHp is self-scoped: another account can't touch your battle", () => {
    const { manual } = setup();
    const { battleId } = manual.start("demo", "nelychbo-1", STARTER);
    expect(() => manual.setOneHp(battleId, "someone-else")).toThrowError(SubmitError);
  });

  it("the set-1hp sentinel can't be injected through a normal submit", () => {
    const { manual } = setup();
    const { battleId } = manual.start("demo", "nelychbo-1", STARTER);
    expect(() => manual.submit(battleId, "demo", { skillId: SET_ENEMIES_1HP_SKILL, targetId: "*" })).toThrowError(SubmitError);
  });

  it("armForceCrit returns the unchanged current state (no action recorded by arming alone)", () => {
    const { manual } = setup();
    const { battleId, state } = manual.start("demo", "nelychbo-1", STARTER);
    const armed = manual.armForceCrit(battleId, "demo");
    expect(armed).toEqual(state);
  });

  it("armForceCrit is self-scoped: another account can't arm your battle", () => {
    const { manual } = setup();
    const { battleId } = manual.start("demo", "nelychbo-1", STARTER);
    expect(() => manual.armForceCrit(battleId, "someone-else")).toThrowError(SubmitError);
  });

  it("a real submit after arming force-crit lands a guaranteed crit on that hit", () => {
    const { manual } = setup();
    const { battleId, state } = manual.start("demo", "nelychbo-1", STARTER);
    if (state.status !== "awaiting") throw new Error("expected awaiting");

    manual.armForceCrit(battleId, "demo");
    const after = manual.submit(battleId, "demo", {
      skillId: state.availableSkills[0]!.id,
      targetId: state.enemies[0]!.id,
    });
    const dmg = logOf(after).find((e) => e.type === "damage") as { crit?: boolean } | undefined;
    expect(dmg?.crit).toBe(true);
  });
});

describe("ManualBattles autoStep (in-battle autoplay)", () => {
  it("rejects auto-step when autoplay is not unlocked", () => {
    const { manual } = setup(); // autoplayUnlocked is false by default
    const { battleId } = manual.start("demo", "nelychbo-1", STARTER);
    expect(() => manual.autoStep(battleId, "demo")).toThrowError(RunError);
  });

  it("drives the battle to a win and settles loot exactly once when unlocked", () => {
    const { manual, game } = setup(DEFAULT_CONFIG, (a) => {
      a.autoplayUnlocked = true;
    });
    const { battleId } = manual.start("demo", "nelychbo-1", STARTER);

    let state = manual.state(battleId, "demo");
    let guard = 0;
    while (state.status === "awaiting" && guard++ < 1000) {
      state = manual.autoStep(battleId, "demo");
    }
    expect(state.status).toBe("finished");
    if (state.status !== "finished") throw new Error("expected finished");
    expect(state.result.outcome).toBe("win");
    expect(state.rewards?.rewards.gold).toBeGreaterThan(0);

    const gold = game.getAccount("demo")!.gold;
    // Auto-stepping a finished battle grants nothing more.
    manual.autoStep(battleId, "demo");
    expect(game.getAccount("demo")!.gold).toBe(gold);
  });
});

// reading a battle, submitting a move and taking an AI turn
// never asked whose battle it was - only the dev routes did. Anyone holding a
// battle id could watch it, play it (and lose it) for its owner.
describe("a battle belongs to the account that started it", () => {
  const codeOf = (fn: () => unknown) => {
    try {
      fn();
      return "ok";
    } catch (err) {
      return (err as { code?: string }).code;
    }
  };

  it("another account can neither read it, move in it, nor auto-step it - and gets the same answer as for no battle", () => {
    const { manual } = setup(DEFAULT_CONFIG, (a) => (a.autoplayUnlocked = true));
    const { battleId, state } = manual.start("demo", "nelychbo-1", STARTER);
    if (state.status !== "awaiting") throw new Error("expected awaiting");
    const move = { skillId: state.availableSkills[0]!.id, targetId: state.enemies[0]!.id };

    expect(codeOf(() => manual.state(battleId, "intruder"))).toBe("NOT_FOUND");
    expect(codeOf(() => manual.submit(battleId, "intruder", move))).toBe("NOT_FOUND");
    expect(codeOf(() => manual.autoStep(battleId, "intruder"))).toBe("NOT_FOUND");
    expect(codeOf(() => manual.state("no-such-battle", "intruder"))).toBe("NOT_FOUND");

    // untouched: the owner's battle is still on its first turn
    const own = manual.state(battleId, "demo");
    expect(own.status === "awaiting" && own.turn).toBe(state.turn);
    expect(codeOf(() => manual.submit(battleId, "demo", move))).toBe("ok");
  });
});

describe("which hero each ally is: instanceId, display-only (2026-10-03)", () => {
  // Deliberately NOT the reference order, so a tag that ignored the team
  // and numbered the heroes some other way would put the wrong name on one.
  const TEAM = ["h-ryass", "h-flena", "h-dagerna", "h-lena"];
  const nameOf = (instanceId: string) => DEFAULT_CONFIG.heroes[instanceId.slice(2)]!.name;

  /** Win quickly: the dev instakill, one wave at a time. */
  function win(manual: ManualBattles, battleId: string, first: ManualState): ManualState {
    let state = first;
    let guard = 0;
    while (state.status === "awaiting" && guard++ < 20) state = manual.instakill(battleId, "demo");
    return state;
  }

  it("every ally carries the instance it was built from - checked against the engine's own unit name", () => {
    const { manual } = setup();
    const { state } = manual.start("demo", "nelychbo-1", TEAM);
    if (state.status !== "awaiting") throw new Error("expected an awaiting battle");
    const allies = state.allies as Array<(typeof state.allies)[number] & { instanceId?: string }>;
    expect(allies.map((u) => u.instanceId)).toEqual(TEAM);
    // The name is the engine's, from the hero template; the tag is the
    // server's, from the team list. They agree only if the mapping is right.
    for (const u of allies) expect(u.name, u.id).toBe(nameOf(u.instanceId!));
    for (const u of state.enemies) expect((u as { instanceId?: string }).instanceId).toBeUndefined();
  });

  it("the finished state's allies carry it too, and the level-ups name those instances", () => {
    const generous: GameConfig = {
      ...DEFAULT_CONFIG,
      dungeons: { ...DEFAULT_CONFIG.dungeons, "nelychbo-1": { ...DEFAULT_CONFIG.dungeons["nelychbo-1"]!, heroXp: 5000 } },
    };
    const { manual } = setup(generous, (a) => {
      const h = a.heroes.find((x) => x.instanceId === "h-flena")!;
      h.level = 1;
      h.xp = 0;
    });
    const { battleId, state } = manual.start("demo", "nelychbo-1", TEAM);
    const done = win(manual, battleId, state);
    if (done.status !== "finished") throw new Error("expected a finished battle");
    expect(done.result.outcome).toBe("win");
    const finalAllies = done.result.finalState.filter((u) => u.side === "ally") as Array<{ name: string; instanceId?: string }>;
    expect(finalAllies.map((u) => u.instanceId)).toEqual(TEAM);
    for (const u of finalAllies) expect(u.name).toBe(nameOf(u.instanceId!));
    const ups = done.rewards!.heroLevelUps;
    expect(ups.map((u) => u.instanceId)).toContain("h-flena");
    for (const up of ups) expect(TEAM).toContain(up.instanceId);
    // a re-read is decorated the same way
    const again = manual.state(battleId, "demo");
    if (again.status !== "finished") throw new Error("expected finished");
    expect(again.result.finalState.filter((u) => u.side === "ally").map((u) => (u as { instanceId?: string }).instanceId)).toEqual(TEAM);
  });

  it("the settlement says what hero XP each hero got: the dungeon's heroXp, 0 at the cap", () => {
    // heroXp 4321 against rewardXp (the PLAYER's) left as it is: a number only
    // the hero side of the settlement could have produced.
    const cfg: GameConfig = {
      ...DEFAULT_CONFIG,
      dungeons: { ...DEFAULT_CONFIG.dungeons, "nelychbo-1": { ...DEFAULT_CONFIG.dungeons["nelychbo-1"]!, heroXp: 4321 } },
    };
    const { manual } = setup(cfg, (a) => {
      a.heroes.find((x) => x.instanceId === "h-lena")!.level = DEFAULT_CONFIG.heroLevel.maxLevel;
    });
    const { battleId, state } = manual.start("demo", "nelychbo-1", TEAM);
    const done = win(manual, battleId, state);
    if (done.status !== "finished") throw new Error("expected a finished battle");
    expect(done.rewards!.rewards.xp).not.toBe(4321);
    expect(done.rewards!.heroXp).toEqual([
      { instanceId: "h-ryass", xp: 4321, atCap: false },
      { instanceId: "h-flena", xp: 4321, atCap: false },
      { instanceId: "h-dagerna", xp: 4321, atCap: false },
      { instanceId: "h-lena", xp: 0, atCap: true },
    ]);
  });

  it("a loss: no hero XP", () => {
    const { manual } = setup(brutal);
    const { battleId, state } = manual.start("demo", "nightmare", ["h-dagerna"]);
    const done = driveToEnd(manual, battleId, state);
    if (done.status !== "finished") throw new Error("expected finished");
    expect(done.result.outcome).not.toBe("win");
    expect(done.rewards!.heroXp).toEqual([]);
  });

  it("the replay record is the engine's, untouched", () => {
    const recorded: Array<{ battle: { finalState: object[] } }> = [];
    const accounts = new InMemoryAccountRepository();
    const a = createAccount("demo", NOW, DEFAULT_CONFIG, referenceTeam());
    accounts.save(a);
    const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: DEFAULT_CONFIG, officialScenes: NO_SCENES });
    const manual = new ManualBattles(game, { replays: { record: (r: never) => recorded.push(r) } as never });
    const { battleId, state } = manual.start("demo", "nelychbo-1", TEAM);
    win(manual, battleId, state);
    expect(recorded).toHaveLength(1);
    for (const u of recorded[0]!.battle.finalState) expect(u).not.toHaveProperty("instanceId");
  });
});
