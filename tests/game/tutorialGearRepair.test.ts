/**
 * An account that sold the tutorial's ring is not left stuck (tutorialGearRepair.ts).
 *
 * The chest step hands over a ring and `equip-ring` waits for the server to
 * see a piece worn. Until 2026-10-19 the item panel's SELL lay above the coach
 * and the sale went through: such an account (alpha.4) stands on `equip-ring`
 * with nothing to wear. It is handed a new ring when the server loads it.
 *
 * The accounts here pass the chest's step on the server, so the ring is the one
 * the tutorial itself handed over; "sold" is that ring taken out of the bag, as
 * the sale did before it was refused.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { repairTutorialGear } from "../../src/game/tutorialGearRepair";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const STEPS = DEFAULT_CONFIG.tutorial.steps;
const at = (id: string) => {
  const i = STEPS.findIndex((s) => s.id === id);
  if (i < 0) throw new Error(`no step ${id}`);
  return i;
};
const EQUIP = at("equip-ring");

/** On `equip-ring` with the chest's ring sold. */
function soldIt() {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("p1", NOW, DEFAULT_CONFIG, referenceTeam());
  a.tutorialDone = false;
  a.tutorialStep = at("claim-loot");
  a.tutorialBattleMark = { runs: a.runCounter, wins: 0 };
  a.dungeonWins = { "nelychbo-1": 1 };
  accounts.save(a);
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: DEFAULT_CONFIG, officialScenes: NO_SCENES });
  const ring = game.advanceTutorial({ accountId: "p1", stepId: "claim-loot" }).gear;
  if (!ring) throw new Error("the chest handed over no gear");
  const acc = accounts.get("p1")!;
  acc.tutorialStep = EQUIP;
  acc.gear = acc.gear.filter((g) => g.id !== ring.id);
  accounts.save(acc);
  return { accounts, game, me: () => accounts.get("p1")! };
}

describe("an account that sold the tutorial's ring", () => {
  it("is handed a new ring on load, and passes equip-ring with it", () => {
    const { accounts, game, me } = soldIt();
    expect(me().gear).toHaveLength(0);
    expect(game.advanceTutorial({ accountId: "p1", stepId: "equip-ring" }).step, "stuck before the repair").toBe(EQUIP);
    accounts.hydrate(accounts.serialize());
    const gear = me().gear;
    expect(gear).toHaveLength(1);
    expect(gear[0]!.slot).toBe("ring");
    expect(gear[0]!.requiredLevel).toBe(1);
    game.equipGear({ accountId: "p1", instanceId: me().heroes[0]!.instanceId, gearId: gear[0]!.id });
    expect(game.advanceTutorial({ accountId: "p1", stepId: "equip-ring" }).step).toBe(EQUIP + 1);
  });

  it("only once: loaded again it gets nothing more", () => {
    const { accounts, me } = soldIt();
    accounts.hydrate(accounts.serialize());
    accounts.hydrate(accounts.serialize());
    expect(me().gear).toHaveLength(1);
  });

  it("nothing for an account that has something to wear, wears something, stands elsewhere or is done", () => {
    const { me } = soldIt();
    const base = me();
    const hero = base.heroes[0]!;
    const wearable = { ...repairTutorialGearProbe(base) };
    expect(repairTutorialGear({ ...base, gear: [wearable] }, DEFAULT_CONFIG)).toBeNull();
    const wearing: Account = { ...base, heroes: [{ ...hero, equipped: { ring: "x" } }, ...base.heroes.slice(1)] };
    expect(repairTutorialGear(wearing, DEFAULT_CONFIG)).toBeNull();
    expect(repairTutorialGear({ ...base, tutorialStep: EQUIP + 1 }, DEFAULT_CONFIG)).toBeNull();
    expect(repairTutorialGear({ ...base, tutorialDone: true }, DEFAULT_CONFIG)).toBeNull();
  });

  it("a piece none of the heroes can wear does not count: the ring comes all the same", () => {
    const { me } = soldIt();
    const base = me();
    const tooHigh = { ...repairTutorialGearProbe(base), requiredLevel: 60 };
    const acc: Account = { ...base, gear: [tooHigh] };
    expect(repairTutorialGear(acc, DEFAULT_CONFIG)?.slot).toBe("ring");
  });
});

/** A ring the account's level-1 heroes can wear, rolled the tutorial's way on a copy. */
function repairTutorialGearProbe(a: Account) {
  const copy: Account = structuredClone(a);
  return repairTutorialGear(copy, DEFAULT_CONFIG)!;
}
