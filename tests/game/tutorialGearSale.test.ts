/**
 * The gear the tutorial waits for cannot be sold (the designer, 2026-10-19):
 * from the chest's ring until the ring is worn (`equip-ring`), every gear sale
 * is refused on the server - the item panel's SELL lay over the coach and
 * took a press. The step indices are read off the real config, so a step
 * moved in the script moves the lock with it.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import { TUTORIAL_GEAR_STEP, gearSaleLockedByTutorial } from "../../src/game/tutorialGear";
import { NO_SCENES } from "./scenes.fixture";

const STEPS = DEFAULT_CONFIG.tutorial.steps;
const at = (id: string) => STEPS.findIndex((s) => s.id === id);

function setup(step: number, done = false) {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("p1", 1, DEFAULT_CONFIG, referenceTeam());
  a.tutorialStep = step;
  a.tutorialDone = done;
  a.gear.push({ id: "ring-1", slot: "ring", rarity: "common", requiredLevel: 1, level: 0, substats: [] } as never);
  accounts.save(a);
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(1), config: DEFAULT_CONFIG, officialScenes: NO_SCENES });
  return { game, accounts };
}
const sell = (game: GameService) => game.sellGear({ accountId: "p1", gearId: "ring-1" });

describe("selling gear during the tutorial", () => {
  it("is refused from the chest's ring through the step that has it worn", () => {
    for (const id of ["claim-loot", "review-rewards", "hero-stats", TUTORIAL_GEAR_STEP]) {
      const { game, accounts } = setup(at(id));
      expect(() => sell(game), id).toThrow(RunError);
      try { sell(game); } catch (e) { expect((e as RunError).code).toBe("TUTORIAL_GEAR_LOCKED"); }
      expect(accounts.get("p1")!.gear.some((g) => g.id === "ring-1"), `${id}: the ring stays`).toBe(true);
    }
  });

  it("is allowed once the ring is worn, and after the tutorial", () => {
    const { game: after } = setup(at(TUTORIAL_GEAR_STEP) + 1);
    expect(sell(after).price).toBeGreaterThan(0);
    const { game: done } = setup(STEPS.length, true);
    expect(sell(done).price).toBeGreaterThan(0);
  });

  it("is one rule for server and client", () => {
    expect(gearSaleLockedByTutorial(false, at(TUTORIAL_GEAR_STEP), STEPS)).toBe(true);
    expect(gearSaleLockedByTutorial(false, at(TUTORIAL_GEAR_STEP) + 1, STEPS)).toBe(false);
    expect(gearSaleLockedByTutorial(true, 0, STEPS)).toBe(false);
    expect(at(TUTORIAL_GEAR_STEP)).toBeGreaterThan(at("claim-loot"));
  });
});
