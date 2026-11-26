/**
 * The tutorial's own fight costs no energy (src/game/tutorialFight.ts) - and
 * nothing else does.
 *
 * Before 2026-11-10 every attempt at 1-1 cost 4,
 * a reload mid-fight sends the tutorial back to fight it again, and ten of
 * those left a new player on 0/40 with START BATTLE locked under the dim for
 * 80 minutes. These tests start the REAL manual battle through GameService
 * and read the energy the account is left with - a number only the start
 * itself can have produced.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { GameConfig } from "../../src/game/types";
import { TUTORIAL_FIGHT, fightEnergyCost, isTutorialFight, tutorialFightFree } from "../../src/game/tutorialFight";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1;
const STEPS = DEFAULT_CONFIG.tutorial.steps;
const PICK_TEAM = STEPS.findIndex((s) => s.requires === "run-played");
const COST = DEFAULT_CONFIG.dungeons[TUTORIAL_FIGHT.dungeonId]!.energyCost;

function makeService(config: GameConfig = DEFAULT_CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const service = new GameService({ notify: new NotificationStore(50),
    accounts,
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: fixedClock(NOW),
    config,
    officialScenes: NO_SCENES,
  });
  const a = createAccount("p1", NOW, config, []);
  a.heroes = referenceTeam(1);
  a.activeTeam = a.heroes.slice(0, 4).map((h) => h.instanceId);
  a.tutorialStep = PICK_TEAM; // on "Select your Heroes, then select Start Battle"
  accounts.save(a);
  return { service, accounts };
}

let seq = 0;
function start(service: GameService, accounts: InMemoryAccountRepository, over: { dungeonId?: string; location?: number | undefined; difficulty?: "normal" | "hard" } = {}) {
  const a = accounts.get("p1")!;
  return service.startManualBattle({
    accountId: "p1",
    battleId: `b-${++seq}`,
    dungeonId: over.dungeonId ?? TUTORIAL_FIGHT.dungeonId,
    teamHeroInstanceIds: a.activeTeam,
    ...(() => { const location = "location" in over ? over.location : TUTORIAL_FIGHT.row; return location === undefined ? {} : { location }; })(),
    ...(over.difficulty ? { difficulty: over.difficulty } : {}),
  });
}

describe("the tutorial's own fight", () => {
  it("stands on the step that starts it", () => {
    expect(STEPS[PICK_TEAM]!.id).toBe("pick-team");
  });

  it("starts with no energy at all, and spends none", () => {
    const { service, accounts } = makeService();
    const a = accounts.get("p1")!;
    a.energy = 0;
    accounts.save(a);
    const started = start(service, accounts);
    expect(started.energySpent).toBe(0);
    expect(accounts.get("p1")!.energy).toBe(0);
  });

  it("leaves a full bar full", () => {
    const { service, accounts } = makeService();
    const before = accounts.get("p1")!.energy;
    start(service, accounts);
    expect(accounts.get("p1")!.energy).toBe(before);
  });

  it("is free once per attempt: a second start before the tutorial sends it back pays", () => {
    const { service, accounts } = makeService();
    const before = accounts.get("p1")!.energy;
    start(service, accounts);
    const second = start(service, accounts);
    expect(second.energySpent).toBe(COST);
    expect(accounts.get("p1")!.energy).toBe(before - COST);
  });

  it("is free again after the tutorial sends it back to fight (a reload, a closed tab)", () => {
    const { service, accounts } = makeService();
    start(service, accounts);
    // the client reports the fight gone from a battle step; the server sends it back to pick-stage
    const a = accounts.get("p1")!;
    a.tutorialStep = STEPS.findIndex((s) => s.id === "battle-bars");
    accounts.save(a);
    service.tutorialBattleLost({ accountId: "p1", stepId: "battle-bars" });
    const back = accounts.get("p1")!;
    expect(STEPS[back.tutorialStep]!.id).toBe(DEFAULT_CONFIG.tutorial.battleFrom);
    back.tutorialStep = PICK_TEAM;
    accounts.save(back);
    const before = back.energy;
    expect(start(service, accounts).energySpent).toBe(0);
    expect(accounts.get("p1")!.energy).toBe(before);
  });
});

describe("no free fight outside it", () => {
  it("row 2 of the same dungeon is not the tutorial's", () => {
    expect(isTutorialFight({ dungeonId: TUTORIAL_FIGHT.dungeonId, row: 2 })).toBe(false);
    expect(fightEnergyCost(COST, true, { dungeonId: TUTORIAL_FIGHT.dungeonId, row: 2 })).toBe(COST);
    expect(fightEnergyCost(COST, true, { dungeonId: "nelychbo-2", row: 1 })).toBe(COST);
  });

  it("a start that names no row pays", () => {
    const { service, accounts } = makeService();
    expect(start(service, accounts, { location: undefined }).energySpent).toBe(COST);
  });

  it("hard and auto are never the tutorial's", () => {
    expect(isTutorialFight({ ...TUTORIAL_FIGHT, difficulty: "hard" })).toBe(false);
    expect(isTutorialFight({ ...TUTORIAL_FIGHT, auto: true })).toBe(false);
    expect(fightEnergyCost(7, true, { ...TUTORIAL_FIGHT, difficulty: "hard" })).toBe(7);
  });

  it("after the tutorial, 1-1 costs its energy again", () => {
    const { service, accounts } = makeService();
    const a = accounts.get("p1")!;
    a.tutorialDone = true;
    accounts.save(a);
    const before = a.energy;
    expect(start(service, accounts).energySpent).toBe(COST);
    expect(accounts.get("p1")!.energy).toBe(before - COST);
  });

  it("on the steps after the win (the equipment steps), 1-1 pays", () => {
    const { service, accounts } = makeService();
    const a = accounts.get("p1")!;
    a.tutorialStep = STEPS.findIndex((s) => s.id === "equip-ring");
    accounts.save(a);
    expect(start(service, accounts).energySpent).toBe(COST);
  });

  it("without the energy to pay, a fight outside it is still refused", () => {
    const { service, accounts } = makeService();
    const a = accounts.get("p1")!;
    a.tutorialDone = true;
    a.energy = 0;
    accounts.save(a);
    expect(() => start(service, accounts)).toThrow(/NOT_ENOUGH_ENERGY|need/);
  });
});

describe("tutorialFightFree, the account half the client is shown", () => {
  const base = { tutorialDone: false, tutorialStep: PICK_TEAM, runCounter: 0 };
  it("is true only on the way into the fight, before a run of this attempt", () => {
    expect(tutorialFightFree(base, DEFAULT_CONFIG)).toBe(true);
    expect(tutorialFightFree({ ...base, runCounter: 1 }, DEFAULT_CONFIG)).toBe(false);
    expect(tutorialFightFree({ ...base, runCounter: 1, tutorialBattleMark: { runs: 1, wins: 0 } }, DEFAULT_CONFIG)).toBe(true);
    expect(tutorialFightFree({ ...base, tutorialDone: true }, DEFAULT_CONFIG)).toBe(false);
    // pick-stage, where the row's price is shown, is on the way in; the step before it is not
    const from = STEPS.findIndex((s) => s.id === DEFAULT_CONFIG.tutorial.battleFrom);
    expect(tutorialFightFree({ ...base, tutorialStep: from }, DEFAULT_CONFIG)).toBe(true);
    expect(tutorialFightFree({ ...base, tutorialStep: from - 1 }, DEFAULT_CONFIG)).toBe(false);
    expect(tutorialFightFree({ ...base, tutorialStep: PICK_TEAM + 1 }, DEFAULT_CONFIG)).toBe(false);
  });
});
