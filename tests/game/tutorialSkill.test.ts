/**
 * The tutorial after its battle: the four Heroes who fought 1-1 are raised to
 * the 2nd spell's level as the battle's reward, and the step that teaches the
 * 2nd spell hands over exactly what unlocking it costs - so no player can
 * reach "Select YES" without the level or the Gold the server then asks for.
 *
 * Every number here is read from where the server reads it (the spell tiers
 * `unlockSpell` charges by, the step's own grant), never written down again.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService, tutorialFactHolds } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { unlockSpell } from "../../src/game/spellunlock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { Account, GameConfig, Rarity } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1;
const CONFIG = DEFAULT_CONFIG;
const STEPS = CONFIG.tutorial.steps;
/** What unlocking the 2nd spell asks for: the server's own table. */
const TIER = CONFIG.spellUnlock.tiers[0]!;
const index = (id: string) => {
  const i = STEPS.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`the default tutorial has no step ${id}`);
  return i;
};

function makeService(config: GameConfig = CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const service = new GameService({ notify: new NotificationStore(50),
    accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config,
    officialScenes: NO_SCENES,
  });
  return { service, accounts };
}

/** A player with ten level-1 heroes, four of them on the team, standing on `stepId`. */
function playerOn(accounts: InMemoryAccountRepository, stepId: string): Account {
  const a = createAccount("p1", NOW, CONFIG, []);
  // eight distinct heroes, each a level-1 summon
  a.heroes = [...referenceTeam(1), ...referenceTeam(1).map((h) => ({ ...h, instanceId: `${h.instanceId}-b` }))];
  a.activeTeam = a.heroes.slice(0, 4).map((h) => h.instanceId);
  // The tutorial's fight, played and won: the chest step pays only after a
  // win the server recorded (GameService.advanceTutorial).
  a.runCounter = 1;
  a.dungeonWins = { "nelychbo-1": 1 };
  a.tutorialStep = index(stepId);
  accounts.save(a);
  return accounts.get("p1")!;
}

describe("the tutorial battle's reward: the team reaches the 2nd spell's level", () => {
  it("raises exactly the four who fought, on the chest step, and leaves the rest alone", () => {
    const { service, accounts } = makeService();
    const before = playerOn(accounts, "claim-loot");
    service.advanceTutorial({ accountId: "p1", stepId: "claim-loot" });
    const after = accounts.get("p1")!;
    for (const h of after.heroes) {
      const fought = before.activeTeam.includes(h.instanceId);
      expect(h.level, h.instanceId).toBe(fought ? TIER.requiredLevel : 1);
      expect(h.xp, h.instanceId).toBe(0);
    }
  });

  it("also when the player reached the village before the chest (a reload after a won fight)", () => {
    const { service, accounts } = makeService();
    const before = playerOn(accounts, "battle-fight");
    const a = accounts.get("p1")!;
    a.dungeonWins = { "nelychbo-1": 1 }; // the win the server recorded itself
    accounts.save(a);
    service.tutorialBattleLost({ accountId: "p1", stepId: "battle-fight" });
    const team = accounts.get("p1")!.heroes.filter((h) => before.activeTeam.includes(h.instanceId));
    expect(team.map((h) => h.level)).toEqual(team.map(() => TIER.requiredLevel));
  });

  it("never lowers a hero that is already above it", () => {
    const { service, accounts } = makeService();
    const a = playerOn(accounts, "claim-loot");
    a.heroes[0]!.level = TIER.requiredLevel + 3;
    a.heroes[0]!.xp = 40;
    accounts.save(a);
    service.advanceTutorial({ accountId: "p1", stepId: "claim-loot" });
    const h = accounts.get("p1")!.heroes[0]!;
    expect([h.level, h.xp]).toEqual([TIER.requiredLevel + 3, 40]);
  });

  it("counts for the reach-a-level quests, as a level reached in a fight does", () => {
    const { service, accounts } = makeService();
    playerOn(accounts, "claim-loot");
    service.advanceTutorial({ accountId: "p1", stepId: "claim-loot" });
    const reach = CONFIG.quests.weekly.find((q) => q.objective.kind === "reach-hero-level")!;
    expect(reach.objective.target).toBeGreaterThan(TIER.requiredLevel);
    expect(accounts.get("p1")!.weeklyQuests[reach.id]?.progress).toBe(TIER.requiredLevel);
  });
});

describe("the step that teaches the 2nd spell", () => {
  it("hands over exactly the 2nd spell's price", () => {
    expect(STEPS[index("skills-intro")]!.grant?.gold).toBe(TIER.goldCost);
  });

  // "Never stuck": the price is one for every rarity, and this holds it
  // against the function that charges it, for every hero a scroll can roll.
  it("is enough to unlock the 2nd spell of any hero the starter scrolls can summon, at any rarity", () => {
    const grant = STEPS[index("skills-intro")]!.grant!.gold!;
    for (const [rarity, ids] of Object.entries(CONFIG.summon.pool) as Array<[Rarity, string[]]>) {
      for (const heroId of ids) {
        expect(CONFIG.heroes[heroId]!.skills.length, `${heroId} has a 2nd spell`).toBeGreaterThan(1);
        const a = createAccount("x", NOW, CONFIG, []);
        a.gold = grant;
        a.heroes = [{ instanceId: "h", heroId, level: TIER.requiredLevel, xp: 0, unlockedSpells: 1 }];
        const res = unlockSpell({ account: a, unlockId: "u", instanceId: "h", config: CONFIG });
        expect(res.goldSpent, `${rarity} ${heroId}`).toBeLessThanOrEqual(grant);
        expect(a.heroes[0]!.unlockedSpells).toBe(2);
      }
    }
  });

  it("waits until a hero has really unlocked a spell", () => {
    const { service, accounts } = makeService();
    playerOn(accounts, "unlock-skill");
    const at = index("unlock-skill");
    expect(service.advanceTutorial({ accountId: "p1", stepId: "unlock-skill" }).step).toBe(at);
    const a = accounts.get("p1")!;
    expect(tutorialFactHolds(a, "spell-unlocked")).toBe(false);
    a.heroes[2]!.unlockedSpells = 2;
    accounts.save(a);
    expect(service.advanceTutorial({ accountId: "p1", stepId: "unlock-skill" }).step).toBe(at + 1);
  });

  // The whole stretch through the server's own calls, with an account that
  // has NO Gold of its own: the level comes from the battle step, the price
  // from the skills step, and the real unlock is what moves the tutorial on.
  it("is walked from the chest to the end on the tutorial's own level and Gold alone", () => {
    const { service, accounts } = makeService();
    const start = playerOn(accounts, "claim-loot");
    const broke = accounts.get("p1")!;
    broke.gold = 0;
    broke.heroes[0]!.equipped = { ring: "g-x" }; // the ring steps are tested elsewhere
    accounts.save(broke);
    for (let i = index("claim-loot"); i < index("unlock-skill"); i++) {
      expect(service.advanceTutorial({ accountId: "p1", stepId: STEPS[i]!.id }).step, STEPS[i]!.id).toBe(i + 1);
    }
    expect(accounts.get("p1")!.gold).toBe(TIER.goldCost);

    const fighter = start.activeTeam[3]!;
    service.unlockSpell({ accountId: "p1", unlockId: "u1", instanceId: fighter });
    expect(accounts.get("p1")!.gold).toBe(0);
    expect(service.advanceTutorial({ accountId: "p1", stepId: "unlock-skill" }).step).toBe(index("unlock-skill") + 1);
    const done = service.advanceTutorial({ accountId: "p1", stepId: "outro" });
    expect(done.done).toBe(true);
  });

  it("comes after the ring, and the tutorial still ends on the outro", () => {
    expect(index("equip-explained")).toBeLessThan(index("skills-intro"));
    expect(index("skills-intro") + 1).toBe(index("unlock-skill"));
    expect(index("unlock-skill") + 1).toBe(index("outro"));
    expect(STEPS.at(-1)!.id).toBe("outro");
  });
});

// v0.1.0-alpha.3 had neither the chest's level nor `unlock-skill`: its players
// who were past the chest when alpha.4 went live come back to these steps with
// level-1 heroes. tests/server/alpha3-snapshot.test.ts walks real ones.
describe("a player who passed the chest before it raised the team", () => {
  it("reaches unlock-skill with the team at the 2nd spell's level, and unlocks it on the step's Gold", () => {
    const { service, accounts } = makeService();
    const start = playerOn(accounts, "equip-explained");
    const a = accounts.get("p1")!;
    a.gold = 0;
    a.heroes[0]!.equipped = { ring: "g-x" };
    accounts.save(a);
    for (const id of ["equip-explained", "skills-intro"]) service.advanceTutorial({ accountId: "p1", stepId: id });
    expect(STEPS[accounts.get("p1")!.tutorialStep]!.id).toBe("unlock-skill");
    const team = accounts.get("p1")!.heroes.filter((h) => start.activeTeam.includes(h.instanceId));
    expect(team.map((h) => h.level)).toEqual(team.map(() => TIER.requiredLevel));
    service.unlockSpell({ accountId: "p1", unlockId: "u1", instanceId: start.activeTeam[0]! });
    expect(service.advanceTutorial({ accountId: "p1", stepId: "unlock-skill" }).step).toBe(index("outro"));
  });

  it("with an empty team, raises the first four heroes instead of nobody", () => {
    const { service, accounts } = makeService();
    const a = playerOn(accounts, "skills-intro");
    a.activeTeam = [];
    accounts.save(a);
    service.advanceTutorial({ accountId: "p1", stepId: "skills-intro" });
    const levels = accounts.get("p1")!.heroes.map((h) => h.level);
    expect(levels).toEqual(levels.map((_, i) => (i < 4 ? TIER.requiredLevel : 1)));
  });

  it("gives a team the chest already raised nothing more", () => {
    const { service, accounts } = makeService();
    playerOn(accounts, "claim-loot");
    service.advanceTutorial({ accountId: "p1", stepId: "claim-loot" });
    const raised = accounts.get("p1")!;
    raised.heroes[1]!.xp = 25; // XP earned since: a second raise would zero it
    accounts.save(raised);
    const before = JSON.stringify(accounts.get("p1")!.heroes);
    const weekly = JSON.stringify(accounts.get("p1")!.weeklyQuests);
    raised.tutorialStep = index("skills-intro");
    accounts.save(raised);
    service.advanceTutorial({ accountId: "p1", stepId: "skills-intro" });
    expect(JSON.stringify(accounts.get("p1")!.heroes)).toBe(before);
    expect(JSON.stringify(accounts.get("p1")!.weeklyQuests)).toBe(weekly);
  });
});

describe("back in the village after the first victory", () => {
  it("is a conversation between the rewards and the ring's way to the Heroes", () => {
    expect(index("leave-rewards") + 1).toBe(index("back-in-village"));
    expect(index("back-in-village") + 1).toBe(index("to-heroes-again"));
    const s = STEPS[index("back-in-village")]!;
    expect(s.kind).toBe("dialogue");
    expect(s.at ?? "village").toBe("village");
  });

  it("says the level the battle raised the team to - the one the server raised it to", () => {
    const said = STEPS[index("back-in-village")]!.lines!.map((l) => l.text).join(" ");
    expect(said).toContain(`level ${STEPS[index("claim-loot")]!.grant!.heroLevel}`);
    expect(STEPS[index("claim-loot")]!.grant!.heroLevel).toBe(TIER.requiredLevel);
  });
});
