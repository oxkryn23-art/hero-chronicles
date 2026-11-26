/**
 * The knight's word after the FIRST lost dungeon fight comes with Basic
 * Scrolls (the designer, 2026-10-19: "beginnings are always hard..." and 3x
 * Basic Scroll) - once per account, on the server, never for a loss inside
 * the tutorial.
 *
 * The loss is a real one: a dungeon fight started and given up through
 * ManualBattles, settled by the server as a lost fight (settleRun sets
 * Account.lossTip). The number is this file's own (7, against the game's 3),
 * so scrolls granted from anywhere but `config.firstLossScrolls` - a literal,
 * another grant - come out as some other count.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { ManualBattles } from "../../src/server/manual";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { GameConfig } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const CONFIG: GameConfig = { ...DEFAULT_CONFIG, firstLossScrolls: 7 };

function setup(tutorialDone: boolean) {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("p1", NOW, CONFIG, referenceTeam());
  a.tutorialDone = tutorialDone;
  a.inventory.scrolls = 2;
  accounts.save(a);
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: CONFIG, officialScenes: NO_SCENES });
  const manual = new ManualBattles(game);
  /** A dungeon fight started and lost (given up) on the server. */
  const lose = () => {
    const { battleId } = manual.start("p1", "nelychbo-1", a.activeTeam);
    const out = manual.forfeit(battleId, "p1");
    if (out.status !== "finished" || out.result.outcome !== "lose") throw new Error("the fight was not lost");
  };
  const scrolls = () => accounts.get("p1")!.inventory.scrolls;
  return { game, accounts, lose, scrolls };
}

describe("the first lost dungeon fight's Basic Scrolls", () => {
  it("are handed over with the knight's word, once", () => {
    const { game, accounts, lose, scrolls } = setup(true);
    lose();
    expect(accounts.get("p1")!.lossTip).toBe("due");
    expect(scrolls(), "the loss itself grants none").toBe(2);
    expect(game.lossTipSeen("p1")).toEqual({ lossTipDue: false, scrolls: 7 });
    expect(scrolls()).toBe(9);
    // asked again - a retry, a second tab - nothing more
    expect(game.lossTipSeen("p1")).toEqual({ lossTipDue: false, scrolls: 0 });
    expect(scrolls()).toBe(9);
  });

  it("never again: a second loss brings neither the word nor scrolls", () => {
    const { game, accounts, lose, scrolls } = setup(true);
    lose();
    game.lossTipSeen("p1");
    lose();
    expect(accounts.get("p1")!.lossTip).toBe("seen");
    expect(game.lossTipSeen("p1").scrolls).toBe(0);
    expect(scrolls()).toBe(9);
  });

  it("not for a loss inside the tutorial", () => {
    const { game, accounts, lose, scrolls } = setup(false);
    lose();
    expect(accounts.get("p1")!.lossTip).toBeUndefined();
    expect(game.lossTipSeen("p1").scrolls).toBe(0);
    expect(scrolls()).toBe(2);
  });

  it("not without a loss: asking first grants nothing, and the first loss still pays", () => {
    const { game, lose, scrolls } = setup(true);
    expect(game.lossTipSeen("p1").scrolls).toBe(0);
    expect(scrolls()).toBe(2);
    lose();
    expect(game.lossTipSeen("p1").scrolls).toBe(7);
    expect(scrolls()).toBe(9);
  });

  it("the game hands over 3", () => {
    expect(DEFAULT_CONFIG.firstLossScrolls).toBe(3);
  });
});
