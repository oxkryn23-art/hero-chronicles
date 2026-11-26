/**
 * Onboarding tutorial: a new account starts on step 0 and walks the steps in
 * order. A step without `requires` completes on the client's word; a step with
 * one completes only once the server sees the fact; the last step pays the
 * reward exactly once and only after a played run, whatever the config says.
 * A wrong or repeated stepId is a safe no-op (no double-grant).
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService, tutorialFactHolds } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { equipGear } from "../../src/game/gear";
import { DEFAULT_CONFIG, createAccount, referenceTeam, STARTER_SCROLLS } from "../../src/game/config";
import type { GameConfig, Rarity, TutorialStep } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1;
const STEPS = DEFAULT_CONFIG.tutorial.steps;
const REWARD = DEFAULT_CONFIG.tutorial.reward;
const GRANT = { gold: REWARD.gold ?? 0, scrolls: REWARD.scrolls ?? 0, energy: REWARD.energy ?? 0 };

function makeService(config: GameConfig = DEFAULT_CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const service = new GameService({ notify: new NotificationStore(50),
    accounts,
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: fixedClock(NOW),
    config,
    officialScenes: NO_SCENES,
  });
  // A brand-new account: no heroes, no runs - exactly what a player starts with.
  accounts.save(createAccount("p1", NOW, config, []));
  return { service, accounts };
}

/** Every server-side fact true at once: a player who summoned, favourited,
 *  fought and equipped. Kept as ONE helper so a new fact fails here loudly
 *  rather than silently stranding the walk-every-step test. */
function satisfyEverything(accounts: InMemoryAccountRepository) {
  const a = accounts.get("p1")!;
  a.heroes = referenceTeam();
  a.heroes[0]!.favorite = true;
  a.heroes[0]!.equipped = { ring: "g-0" };
  a.heroes[0]!.unlockedSpells = 2;
  a.runCounter = 1;
  a.dungeonWins = { "nelychbo-1": 1 };
  accounts.save(a);
}

function indexOfKind(pred: (s: TutorialStep) => boolean): number {
  const i = STEPS.findIndex(pred);
  if (i < 0) throw new Error("the default tutorial no longer has such a step");
  return i;
}

/** Put the account on step `i` directly (the steps before it are tested elsewhere). */
function standOn(accounts: InMemoryAccountRepository, i: number) {
  const a = accounts.get("p1")!;
  a.tutorialStep = i;
  accounts.save(a);
}

describe("GameService.advanceTutorial", () => {
  it("a new account starts on step 0 with the tutorial not done", () => {
    const { accounts } = makeService();
    const a = accounts.get("p1")!;
    expect(a.tutorialStep).toBe(0);
    expect(a.tutorialDone).toBe(false);
  });

  it("a step without `requires` completes on the client's word", () => {
    const { service, accounts } = makeService();
    const i = indexOfKind((s) => !s.requires && STEPS.indexOf(s) < STEPS.length - 1);
    standOn(accounts, i);
    const res = service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id });
    expect(res).toEqual({ step: i + 1, done: false, reward: null });
    expect(accounts.get("p1")!.tutorialStep).toBe(i + 1);
  });

  it("a wrong stepId is a no-op (state unchanged)", () => {
    const { service, accounts } = makeService();
    const res = service.advanceTutorial({ accountId: "p1", stepId: "not-the-current-step" });
    expect(res.done).toBe(false);
    expect(accounts.get("p1")!.tutorialStep).toBe(0);
  });

  it("a later step's id cannot skip ahead", () => {
    const { service, accounts } = makeService();
    satisfyEverything(accounts);
    service.advanceTutorial({ accountId: "p1", stepId: STEPS[STEPS.length - 1]!.id });
    expect(accounts.get("p1")!.tutorialStep).toBe(0);
  });

  it("the summon step waits until the account owns a hero", () => {
    const { service, accounts } = makeService();
    const i = indexOfKind((s) => s.requires === "has-heroes");
    standOn(accounts, i);

    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).step).toBe(i);
    expect(accounts.get("p1")!.tutorialStep).toBe(i);

    const a = accounts.get("p1")!;
    a.heroes = referenceTeam().slice(0, 1);
    accounts.save(a);
    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).step).toBe(i + 1);
  });

  it("the battle step waits until the account has played a run", () => {
    const { service, accounts } = makeService();
    const i = indexOfKind((s) => s.requires === "run-played");
    standOn(accounts, i);
    const a = accounts.get("p1")!;
    a.heroes = referenceTeam(); // owning heroes is not the fact this step asks for
    accounts.save(a);

    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).step).toBe(i);

    const played = accounts.get("p1")!;
    played.runCounter = 1;
    accounts.save(played);
    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).step).toBe(i + 1);
  });

  it("walking every step pays the reward once and marks the tutorial done", () => {
    const { service, accounts } = makeService();
    satisfyEverything(accounts);
    const before = accounts.get("p1")!;

    const results = STEPS.map((s) => service.advanceTutorial({ accountId: "p1", stepId: s.id }));
    expect(results.slice(0, -1).every((r) => r.reward === null && !r.done)).toBe(true);
    expect(results.at(-1)).toEqual({ step: STEPS.length, done: true, reward: GRANT });

    const after = accounts.get("p1")!;
    expect(after.tutorialDone).toBe(true);
    // the finish reward, plus the Gold a step hands over on the way (the 2nd
    // spell's price, `skills-intro`)
    const stepGold = STEPS.reduce((n, s) => n + (s.grant?.gold ?? 0), 0);
    expect(stepGold).toBeGreaterThan(0);
    expect(after.gold).toBe(before.gold + GRANT.gold + stepGold);
    expect(after.inventory.scrolls).toBe(STARTER_SCROLLS + GRANT.scrolls);
    expect(after.energy).toBe(before.energy + GRANT.energy);

    // ...and never again.
    const again = service.advanceTutorial({ accountId: "p1", stepId: STEPS.at(-1)!.id });
    expect(again).toEqual({ step: STEPS.length, done: true, reward: null });
    expect(accounts.get("p1")!.gold).toBe(after.gold);
  });

  // the reward used to be one request away for a brand-new
  // guest. The gate on the LAST step is in code, not in the config's order, so
  // a config whose steps all complete on the client's word still cannot pay
  // out before a run.
  it("the reward needs a played run even when no step in the config asks for one", () => {
    const config: GameConfig = {
      ...DEFAULT_CONFIG,
      tutorial: {
        ...DEFAULT_CONFIG.tutorial,
        steps: [{ id: "only", kind: "info", title: "t", body: "b" }],
      },
    };
    const { service, accounts } = makeService(config);

    const res = service.advanceTutorial({ accountId: "p1", stepId: "only" });
    expect(res).toEqual({ step: 0, done: false, reward: null });
    expect(accounts.get("p1")!.gold).toBe(config.starting.gold);

    const played = accounts.get("p1")!;
    played.runCounter = 1;
    accounts.save(played);
    expect(service.advanceTutorial({ accountId: "p1", stepId: "only" }).reward).toEqual(GRANT);
  });

  // `tutorialDone` exists because the steps list grows. An account that
  // finished a shorter tutorial must not fall back into the longer one.
  it("a finished account stays finished when steps are added after it", () => {
    const { service, accounts } = makeService();
    const a = accounts.get("p1")!;
    a.tutorialStep = 1; // past the end of a one-step tutorial...
    a.tutorialDone = true; // ...and recorded as finished
    a.runCounter = 1;
    accounts.save(a);

    const res = service.advanceTutorial({ accountId: "p1", stepId: STEPS[1]!.id });
    expect(res).toEqual({ step: 1, done: true, reward: null });
    expect(accounts.get("p1")!.gold).toBe(a.gold);
  });
});

describe("the steps that wait on a fact only the server can see", () => {
  it("the favourite step waits until a hero is actually favourited", () => {
    const { service, accounts } = makeService();
    const i = indexOfKind((s) => s.requires === "has-favorite");
    standOn(accounts, i);
    const a = accounts.get("p1")!;
    a.heroes = referenceTeam(); // owning heroes is not the fact this step asks for
    accounts.save(a);

    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).step).toBe(i);

    const fav = accounts.get("p1")!;
    fav.heroes[0]!.favorite = true;
    accounts.save(fav);
    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).step).toBe(i + 1);
  });

  it("the equip step waits until a hero actually wears something", () => {
    const { service, accounts } = makeService();
    const i = indexOfKind((s) => s.requires === "gear-equipped");
    standOn(accounts, i);
    const a = accounts.get("p1")!;
    a.heroes = referenceTeam();
    accounts.save(a);

    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).step).toBe(i);

    const worn = accounts.get("p1")!;
    worn.heroes[0]!.equipped = { ring: "g-0" };
    accounts.save(worn);
    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).step).toBe(i + 1);
  });
});

// The equipment steps teach on a piece the player is assumed to have, and the
// dungeon's own gear drop is a 35% roll (config.gear.dropChance) - so most
// players would reach "click Ring" with no ring at all.
describe("the step that grants the ring the equipment steps teach on", () => {
  it("grants a RING, and exactly one, when that step completes", () => {
    const { service, accounts } = makeService();
    const i = STEPS.findIndex((s) => s.grant?.gear);
    expect(i, "the default tutorial no longer grants gear").toBeGreaterThanOrEqual(0);
    expect(STEPS[i]!.grant!.gear).toBe("ring");
    satisfyEverything(accounts);
    standOn(accounts, i);
    expect(accounts.get("p1")!.gear).toHaveLength(0);

    service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id });
    const gear = accounts.get("p1")!.gear;
    expect(gear).toHaveLength(1);
    expect(gear[0]!.slot).toBe("ring");

    // A repeat of the same id is a no-op, so nobody farms a second ring.
    service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id });
    expect(accounts.get("p1")!.gear).toHaveLength(1);
  });

  // The reward panel shows the ring with the fight's drops (2026-10-03); the
  // run's own rewards never list it, so the advance itself has to say what it
  // handed over - the very piece now on the account, id and roll alike.
  it("says which piece it handed over, and only on the step that hands it", () => {
    const { service, accounts } = makeService();
    const i = STEPS.findIndex((s) => s.grant?.gear);
    satisfyEverything(accounts);
    standOn(accounts, i - 1);
    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i - 1]!.id }).gear).toBeUndefined();

    const res = service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id });
    expect(res.gear).toEqual(accounts.get("p1")!.gear[0]);
    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).gear, "a repeat hands nothing").toBeUndefined();
  });

  // Found live, on the walk that was supposed to be a screenshot run: the
  // granted ring rolled RARE, `requiredLevelByRarity` puts a rare at level 5,
  // every tutorial hero is level 1, and `equipGear` refuses. The pointer sat
  // on EQUIP, the press did nothing, and the step's fact could never hold -
  // the one thing the tutorial must never do.
  it("grants a piece a LEVEL 1 hero can actually equip", () => {
    const { service, accounts } = makeService();
    const i = STEPS.findIndex((s) => s.grant?.gear);
    satisfyEverything(accounts);
    standOn(accounts, i);
    service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id });

    const a = accounts.get("p1")!;
    // The hero the step teaches on is whoever the player just summoned: level 1.
    a.heroes = referenceTeam();
    for (const h of a.heroes) h.level = 1;
    const ring = a.gear[0]!;
    expect(ring.requiredLevel).toBe(1);
    // The rule itself, not the number: the server must take the equip.
    expect(() => equipGear(a, a.heroes[0]!.instanceId, ring.id, DEFAULT_CONFIG)).not.toThrow();
    expect(tutorialFactHolds(a, "gear-equipped")).toBe(true);
  });

  it("grants nothing on a step that does not ask for it", () => {
    const { service, accounts } = makeService();
    satisfyEverything(accounts);
    const i = indexOfKind((s) => !s.grant && STEPS.indexOf(s) < STEPS.length - 1);
    standOn(accounts, i);
    service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id });
    expect(accounts.get("p1")!.gear).toHaveLength(0);
  });
});

// The designer's own way to LOOK at the tutorial in the running game: it is a
// one-shot per account, so without this the only way to see it again is a new
// account. DEV_TOOLS-gated at the route (src/server/index.ts).
// A new account holds no scrolls at all (createAccount). If the tutorial did
// not hand them over, the x10 it then tells the player to press would refuse
// with NO_SCROLLS and the walk would stop dead on its own instruction.
describe("the step that hands over the starting scrolls", () => {
  it("grants them once, and the account can then afford the x10 it is sent to", () => {
    const { service, accounts } = makeService();
    const i = STEPS.findIndex((s) => s.grant?.scrolls);
    expect(i, "no tutorial step grants scrolls").toBeGreaterThanOrEqual(0);
    satisfyEverything(accounts);
    const fresh = accounts.get("p1")!;
    fresh.inventory.scrolls = 0; // what createAccount now hands out
    accounts.save(fresh);
    standOn(accounts, i);

    service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id });
    const granted = accounts.get("p1")!.inventory.scrolls;
    // The number comes from the step itself, never a literal copied here: a
    // literal would still pass once the config and the x10 disagreed.
    expect(granted).toBe(STEPS[i]!.grant!.scrolls);
    // And it is enough for the batch the very next steps tell the player to open.
    expect(granted).toBeGreaterThanOrEqual(STARTER_SCROLLS);

    // A repeat of the same id is a no-op, so nobody farms a second batch.
    service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id });
    expect(accounts.get("p1")!.inventory.scrolls).toBe(granted);
  });
});

// The tutorial once stopped right after the first x10 (2026-10-03): the
// result's OK closed on pointerdown, before the coach saw the press end (that
// half is held in web/src/lib/summon/SummonResultOk.test.ts). This holds the
// server's half: a brand-new account, walked by the ids the client sends,
// with a REAL x10 in the middle, gets past the result and back to the village.
describe("the tutorial after the first x10", () => {
  it("moves from the summon through its result and the congratulations to leaving the summon screen", () => {
    const { service, accounts } = makeService();
    const at = () => STEPS[accounts.get("p1")!.tutorialStep]!.id;
    const press = () => service.advanceTutorial({ accountId: "p1", stepId: at() });

    // Everything up to the summon itself completes on the client's word (and
    // hands over the scrolls on the way).
    while (STEPS[accounts.get("p1")!.tutorialStep]!.requires !== "has-heroes") {
      const before = accounts.get("p1")!.tutorialStep;
      press();
      expect(accounts.get("p1")!.tutorialStep, `stuck on ${STEPS[before]!.id}`).toBe(before + 1);
    }
    const summonStep = at();
    expect(summonStep).toBe("first-summon");
    press();
    expect(at(), "the summon step moved without a summon").toBe("first-summon");

    const pulls = service.summonBatch({ accountId: "p1", batchId: "tut-x10", count: 10 });
    expect(pulls).toHaveLength(10);
    expect(accounts.get("p1")!.heroes).toHaveLength(10);

    const walked: string[] = [];
    for (let n = 0; n < 4; n++) { walked.push(at()); press(); }
    expect(walked).toEqual(["first-summon", "summon-ok", "congrats", "leave-summon"]);
    expect(accounts.get("p1")!.tutorialStep).toBe(STEPS.findIndex((s) => s.id === "leave-summon") + 1);
  });
});

describe("the dev-only tutorial replay", () => {
  it("puts a finished account back where a brand-new one starts", () => {
    const { service, accounts } = makeService();
    satisfyEverything(accounts);
    const done = accounts.get("p1")!;
    done.tutorialStep = STEPS.length;
    done.tutorialDone = true;
    accounts.save(done);
    // Finished: the first step's id is refused, because the account is past it.
    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[0]!.id }).step).toBe(STEPS.length);

    service.resetTutorial({ accountId: "p1" });

    // Reset: the FIRST step's id now advances - which only an account actually
    // standing on step 0 can do, so this cannot pass on a half-cleared one.
    const a = accounts.get("p1")!;
    expect(a.tutorialDone).toBe(false);
    expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[0]!.id }).step).toBe(1);
  });

  it("refuses an account that does not exist", () => {
    const { service } = makeService();
    expect(() => service.resetTutorial({ accountId: "nobody" })).toThrow();
  });
});

describe("a snapshot saved before `tutorialDone` existed", () => {
  function load(record: Record<string, unknown>) {
    const repo = new InMemoryAccountRepository();
    repo.hydrate([record]);
    return repo.get(record.id as string)!;
  }
  function legacy(id: string, tutorialStep: number) {
    const a = createAccount(id, NOW, DEFAULT_CONFIG, []) as unknown as Record<string, unknown>;
    delete a.tutorialDone;
    a.tutorialStep = tutorialStep;
    return a;
  }

  it("reads step 1 of the old one-step tutorial as finished", () => {
    expect(load(legacy("old-done", 1)).tutorialDone).toBe(true);
  });

  it("reads step 0 as not finished, so that player gets the new tutorial", () => {
    expect(load(legacy("old-fresh", 0)).tutorialDone).toBe(false);
  });
});

describe("the default tutorial config", () => {
  it("has unique step ids", () => {
    expect(new Set(STEPS.map((s) => s.id)).size).toBe(STEPS.length);
  });

  it("gives each step what its kind needs to be drawn", () => {
    for (const s of STEPS) {
      if (s.kind === "dialogue") expect(s.lines?.length, s.id).toBeGreaterThan(0);
      if (s.kind === "point") expect(s.targets?.length, s.id).toBeGreaterThan(0);
      if (s.kind === "info") expect(s.body.length, s.id).toBeGreaterThan(0);
    }
  });

  // The reward's own gate is a played run; a config whose battle step lost
  // its fact would still be held there, but the step itself would complete
  // before the player fought.
  it("only places dialogue and info steps; a pointer step follows its target", () => {
    for (const s of STEPS) if (s.at) expect(s.kind, s.id).not.toBe("point");
  });

  // The rarity line is derived from the tier list rather than written out, and
  // this holds it against a source the copy cannot reach around: the table the
  // summon actually rolls on. A sixth rarity that gets rates but no mention
  // fails here, and so does a Premium line that stops being true.
  it("tells a new player every rarity the summon can roll, and is right about Premium", () => {
    const rarities = Object.keys(DEFAULT_CONFIG.summon.rates) as Rarity[];
    const said = (STEPS.find((s) => s.id === "congrats")?.lines ?? []).map((l) => l.text).join(" ");
    expect(said).toContain(`one of ${rarities.length} rarities`);
    for (const r of rarities) expect(said, r).toContain(`${r.charAt(0).toUpperCase()}${r.slice(1)}`);
    expect(said).toContain("Premium Scrolls");
    for (const r of rarities.filter((r) => r !== "common")) {
      expect(DEFAULT_CONFIG.summon.premiumRates[r], r).toBeGreaterThan(DEFAULT_CONFIG.summon.rates[r]);
    }
  });

  it("backs the summon and the battle with a fact the server checks", () => {
    expect(STEPS.some((s) => s.requires === "has-heroes")).toBe(true);
    expect(STEPS.some((s) => s.requires === "run-played")).toBe(true);
  });
});
// A point step lists its whole PATH, so a player who lands on it somewhere
// else (a reload puts them in the village) is led back in. Each outer control
// says the designer's own line for it, taken from the step that points at that
// control on its own - never a sentence written for the purpose. The SOURCE is
// named, so a copy that drifts from it fails here, and so does one that was
// right once and whose source was later reworded.
describe("the tutorial's paths", () => {
  const step = (id: string) => STEPS.find((s) => s.id === id)!;
  const caption = (stepId: string, targetId: string) => step(stepId).targets?.find((t) => t.id === targetId)?.text;
  // [step, its full path's ids, and for each outer id the step its line comes from]
  const PATHS: Array<[string, string[], Record<string, string>]> = [
    ["take-scrolls", ["nav-shop", "shop-free-scrolls"], { "nav-shop": "open-shop" }],
    ["first-summon", ["village-summon", "summon-basic", "summon-x10"], { "village-summon": "open-summon" }],
    ["pick-hero", ["nav-character", "heroes-hero"], { "nav-character": "open-heroes" }],
    ["favorite-hero", ["nav-character", "heroes-hero", "heroes-favorite"], { "nav-character": "open-heroes", "heroes-hero": "pick-hero" }],
    ["pick-region", ["nav-dungeons", "map-nelychbo"], { "nav-dungeons": "to-adventure" }],
    ["pick-stage", ["nav-dungeons", "map-nelychbo", "stage-1"], { "nav-dungeons": "to-adventure", "map-nelychbo": "pick-region" }],
    ["pick-team", ["nav-dungeons", "map-nelychbo", "stage-1", "prep-roster", "prep-start"],
      { "nav-dungeons": "to-adventure", "map-nelychbo": "pick-region", "stage-1": "pick-stage" }],
    ["pick-hero-again", ["nav-character", "heroes-hero"], { "nav-character": "to-heroes-again" }],
    ["open-equipment", ["nav-character", "heroes-hero", "heroes-equipment"], { "nav-character": "to-heroes-again", "heroes-hero": "pick-hero-again" }],
    ["hero-stats", ["nav-character", "heroes-hero", "heroes-equipment", "equip-stats"],
      { "nav-character": "to-heroes-again", "heroes-hero": "pick-hero-again", "heroes-equipment": "open-equipment" }],
    ["equip-ring", ["nav-character", "heroes-hero", "heroes-equipment", "equip-slot-ring", "equip-gear-tile", "equip-confirm", "item-action"],
      { "nav-character": "to-heroes-again", "heroes-hero": "pick-hero-again", "heroes-equipment": "open-equipment" }],
    // Its copy is a placeholder, not the designer's:
    // no outer line is a copy of another step's. It starts at the way out of
    // the Equipment screen, where `equip-explained` leaves the player.
    // `heroes-skill` is the PC Heroes window's SKILL tab; the phone's Heroes
    // screen opens on SKILL and never registers it.
    ["unlock-skill", ["screen-close", "nav-character", "heroes-hero-skill", "heroes-skill", "heroes-spell-unlock", "heroes-unlock-confirm"], {}],
  ];

  for (const [id, path, sources] of PATHS) {
    it(`${id} starts at ${path[0]}, and its outer lines are the designer's own`, () => {
      expect(step(id).targets?.map((t) => t.id)).toEqual(path);
      for (const [targetId, source] of Object.entries(sources)) {
        // the source names this control, as its own pointer, last on its path
        expect(step(source).targets?.at(-1)?.id, `${source} is not the step that points at ${targetId}`).toBe(targetId);
        expect(caption(id, targetId), `${id}'s ${targetId}`).toBe(caption(source, targetId));
      }
    });
  }
});

// The steps that ask the player to LOOK, not press (`look`): pressing the
// stats panel or the reward slots does nothing, and a step that waited for a
// press left the player wondering what to do (the designer, 2026-10-19). The
// client's word ends them - on a hover, a tap, or 5 s - so none may be one the
// server has to see first.
describe("the tutorial's look steps", () => {
  it("are the stats panel and the reward slots", () => {
    expect(STEPS.filter((s) => s.look).map((s) => [s.id, s.targets?.at(-1)?.id]))
      .toEqual([["review-rewards", "reward-drops"], ["hero-stats", "equip-stats"]]);
  });

  it("are pointer steps the client's word ends", () => {
    for (const s of STEPS.filter((x) => x.look)) {
      expect(s.kind, s.id).toBe("point");
      expect(s.requires, s.id).toBeUndefined();
    }
  });
});

// The PC layout's Heroes window has no EQUIPMENT tab (the paperdoll is beside
// the hero), so the step that opens it passes on its own there (`skipOnPc`).
describe("the tutorial's steps the PC Heroes window has nothing for", () => {
  it("is the step whose own control is Heroes' EQUIPMENT tab, and only that one", () => {
    const own = STEPS.filter((s) => s.targets?.at(-1)?.id === "heroes-equipment").map((s) => s.id);
    expect(own).toEqual(["open-equipment"]);
    expect(STEPS.filter((s) => s.skipOnPc).map((s) => s.id)).toEqual(own);
  });

  it("is a pointer step the client's word ends, never the battle's or the last", () => {
    for (const s of STEPS.filter((x) => x.skipOnPc)) {
      expect(s.kind, s.id).toBe("point");
      expect(s.requires, s.id).toBeUndefined();
      expect(s.battle, s.id).toBeFalsy();
      expect(s, s.id).not.toBe(STEPS[STEPS.length - 1]);
    }
  });
});

// A step whose last control is a screen's way out exists to get the player out
// of that screen; a reload has already done that. Without `endsInVillage` the
// step waits for a press on a screen that is not open, and the player is stuck.
describe("the tutorial's steps that end in the village", () => {
  it("every step that ends on a screen's way out ends in the village too", () => {
    const leaving = STEPS.filter((s) => s.kind === "point" && s.targets?.at(-1)?.id === "screen-close").map((s) => s.id);
    expect(leaving).toEqual(["leave-shop", "leave-summon", "leave-heroes"]);
    for (const id of leaving) expect(STEPS.find((s) => s.id === id)!.endsInVillage, id).toBe(true);
  });

  // The result window it points at exists only right after a summon, and the
  // starter scrolls are spent by then: after a reload there is no way back to it.
  it("so does summon-ok, whose OK a reload throws away", () => {
    expect(STEPS.find((s) => s.id === "summon-ok")!.endsInVillage).toBe(true);
  });

  it("never on a step the server decides (`requires`), which the client cannot end", () => {
    for (const s of STEPS) if (s.endsInVillage) expect(s.requires, s.id).toBeUndefined();
  });
});

// A reload in the middle of the tutorial's battle - or a fight left early, or
// lost - puts the player in the village on a step about a screen that is gone.
// The designer's call (2026-10-04): a battle that was not won is fought again
// from `battleFrom` with the usual guidance; one that was won has already paid
// out on the server, so the tutorial goes on past the rewards without them.
describe("GameService.tutorialBattleLost", () => {
  const at = (id: string) => indexOfKind((s) => s.id === id);
  /** On step `id` with the battle started (a run) and, if `won`, won. */
  function inBattle(id: string, won = false) {
    const { service, accounts } = makeService();
    satisfyEverything(accounts);
    const a = accounts.get("p1")!;
    a.runCounter = 1;
    a.dungeonWins = won ? { "nelychbo-1": 1 } : {};
    accounts.save(a);
    standOn(accounts, at(id));
    return { service, accounts };
  }

  it("a battle that was not won goes back to fight it again", () => {
    const { service, accounts } = inBattle("battle-skill");
    const res = service.tutorialBattleLost({ accountId: "p1", stepId: "battle-skill" });
    expect(STEPS[res.step]!.id).toBe(DEFAULT_CONFIG.tutorial.battleFrom);
    expect(accounts.get("p1")!.tutorialStep).toBe(at("pick-stage"));
  });

  // Without the mark, the run the lost battle started would still count:
  // `pick-team` would end the moment it came up, and the player would stand
  // in the team screen with the next step waiting for a fight.
  it("only a NEW run then completes the team step", () => {
    const { service, accounts } = inBattle("battle-target");
    service.tutorialBattleLost({ accountId: "p1", stepId: "battle-target" });
    service.advanceTutorial({ accountId: "p1", stepId: "pick-stage" });
    expect(service.advanceTutorial({ accountId: "p1", stepId: "pick-team" }).step, "the lost battle's run counted").toBe(at("pick-team"));
    const a = accounts.get("p1")!;
    a.runCounter += 1;
    accounts.save(a);
    expect(service.advanceTutorial({ accountId: "p1", stepId: "pick-team" }).step).toBe(at("pick-team") + 1);
  });

  it("a battle that was won goes on past the rewards, handing over what they grant", () => {
    const { service, accounts } = inBattle("claim-loot", true);
    expect(accounts.get("p1")!.gear).toHaveLength(0);
    const res = service.tutorialBattleLost({ accountId: "p1", stepId: "claim-loot" });
    expect(STEPS[res.step]!.id).toBe("back-in-village");
    expect(res.gear?.slot).toBe("ring");
    expect(accounts.get("p1")!.gear).toHaveLength(1);
  });

  it("past the chest, it moves on without granting the ring a second time", () => {
    const { service, accounts } = inBattle("review-rewards", true);
    const res = service.tutorialBattleLost({ accountId: "p1", stepId: "review-rewards" });
    expect(STEPS[res.step]!.id).toBe("back-in-village");
    expect(res.gear).toBeUndefined();
    expect(accounts.get("p1")!.gear).toHaveLength(0);
  });

  // A win from before the battle was lost and sent back is not THIS battle's.
  it("a win counts only if it came after the battle was sent back", () => {
    const { service, accounts } = inBattle("battle-skill", true);
    const a = accounts.get("p1")!;
    a.tutorialBattleMark = { runs: 1, wins: 1 };
    accounts.save(a);
    const res = service.tutorialBattleLost({ accountId: "p1", stepId: "battle-skill" });
    expect(STEPS[res.step]!.id, "an old win moved the tutorial forward").toBe("pick-stage");
  });

  // The chest's ring is the battle's reward. A fight lost on purpose used to
  // be walked to the chest on the client's word (the battle steps have no
  // `requires`), the ring paid, and battle-lost sent it back to fight again -
  // one more ring for every lost run.
  it("a lost fight cannot be walked to the chest: the ring waits for a win, and comes once", () => {
    const { service, accounts } = inBattle("battle-fight");
    const walkToChest = () => {
      for (const id of ["battle-fight", "claim-loot"]) service.advanceTutorial({ accountId: "p1", stepId: id });
      return accounts.get("p1")!.tutorialStep;
    };
    expect(walkToChest(), "a lost fight opened the chest").toBe(at("claim-loot"));
    expect(accounts.get("p1")!.gear).toHaveLength(0);

    // ...and losing again changes nothing: back to the stage, a new run, the
    // same walk, still no ring.
    service.tutorialBattleLost({ accountId: "p1", stepId: "claim-loot" });
    const a = accounts.get("p1")!;
    a.runCounter += 1;
    accounts.save(a);
    for (const s of STEPS.slice(at("pick-stage"), at("battle-fight"))) service.advanceTutorial({ accountId: "p1", stepId: s.id });
    expect(walkToChest()).toBe(at("claim-loot"));
    expect(accounts.get("p1")!.gear).toHaveLength(0);

    // A win the server recorded opens it, once.
    const won = accounts.get("p1")!;
    won.dungeonWins = { "nelychbo-1": 1 };
    accounts.save(won);
    service.advanceTutorial({ accountId: "p1", stepId: "claim-loot" });
    expect(accounts.get("p1")!.gear).toHaveLength(1);
    expect(service.tutorialBattleLost({ accountId: "p1", stepId: "review-rewards" }).step, "a won battle went back").toBe(at("back-in-village"));
    expect(accounts.get("p1")!.gear).toHaveLength(1);
  });

  it("is a no-op for a step that is not current, not a battle step, or asked twice", () => {
    const { service, accounts } = inBattle("battle-speed");
    expect(service.tutorialBattleLost({ accountId: "p1", stepId: "battle-skill" }).step).toBe(at("battle-speed"));
    standOn(accounts, at("pick-team"));
    expect(service.tutorialBattleLost({ accountId: "p1", stepId: "pick-team" }).step).toBe(at("pick-team"));
    standOn(accounts, at("battle-speed"));
    service.tutorialBattleLost({ accountId: "p1", stepId: "battle-speed" });
    expect(service.tutorialBattleLost({ accountId: "p1", stepId: "battle-speed" }).step).toBe(at("pick-stage"));
  });
});

describe("the tutorial's battle steps", () => {
  const ids = STEPS.filter((s) => s.battle).map((s) => s.id);
  it("are the fight and its rewards, one stretch, ending before the way back to the village", () => {
    expect(ids).toEqual(["battle-bars", "battle-speed", "battle-skill", "battle-target", "battle-fight", "claim-loot", "review-rewards", "leave-rewards"]);
    const first = STEPS.findIndex((s) => s.battle);
    expect(STEPS.slice(first, first + ids.length).every((s) => s.battle)).toBe(true);
  });

  // A lost battle walks this stretch again: a grant on it could be farmed by
  // losing on purpose. (The chest's ring is AFTER the win, which only grows.)
  it("are fought again from a step before them, with nothing granted on the way back in", () => {
    const from = STEPS.findIndex((s) => s.id === DEFAULT_CONFIG.tutorial.battleFrom);
    const first = STEPS.findIndex((s) => s.battle);
    expect(from).toBeGreaterThanOrEqual(0);
    expect(from).toBeLessThan(first);
    for (const s of STEPS.slice(from, first)) expect(s.grant, s.id).toBeUndefined();
    for (const s of STEPS.filter((x) => x.battle && x.grant)) expect(s.id).toBe("claim-loot");
  });
});
