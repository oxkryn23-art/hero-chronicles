/**
 * POST /api/pvp/arena-buy buys once per request id: a
 * retried request answers the first purchase again and charges nothing.
 * The account starts with an odd balance so "charged once" cannot pass by
 * accident of the numbers.
 */
import { describe, expect, it } from "vitest";
import { NotificationStore } from "../../src/game/notify";

import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { GameService } from "../../src/game/service";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;

function setup() {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("p1", NOW, undefined, referenceTeam());
  a.arenaPoints = 137;
  accounts.save(a);
  const service = new GameService({ notify: new NotificationStore(50),
    accounts,
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: fixedClock(NOW),
    config: DEFAULT_CONFIG,
    officialScenes: NO_SCENES,
  });
  return { service, accounts };
}

describe("arena-buy: one purchase per request id", () => {
  it("the same id twice buys once and answers the same", () => {
    const { service, accounts } = setup();
    const scrolls = accounts.get("p1")!.inventory.scrolls;
    const first = service.buyArenaItem("p1", "scroll", "press-0001-abcd");
    const again = service.buyArenaItem("p1", "scroll", "press-0001-abcd");
    expect(again).toEqual(first);
    expect(accounts.get("p1")!.arenaPoints).toBe(137 - 60);
    expect(accounts.get("p1")!.inventory.scrolls).toBe(scrolls + 1);
  });

  it("two presses (two ids) buy twice", () => {
    const { service, accounts } = setup();
    // The scroll: the energy is once a day (arena-shop-daily.test.ts).
    service.buyArenaItem("p1", "scroll", "press-0001-abcd");
    service.buyArenaItem("p1", "scroll", "press-0002-abcd");
    expect(accounts.get("p1")!.arenaPoints).toBe(137 - 2 * 60);
  });

  it("refuses a missing or malformed id, and an id reused for another item", () => {
    const { service, accounts } = setup();
    for (const bad of [undefined, "", "short", "has spaces in it", 12345678]) {
      expect(() => service.buyArenaItem("p1", "energy", bad as never)).toThrowError(
        expect.objectContaining({ code: "ARENA_BAD_REQUEST" }),
      );
    }
    service.buyArenaItem("p1", "energy", "press-0001-abcd");
    expect(() => service.buyArenaItem("p1", "scroll", "press-0001-abcd")).toThrowError(
      expect.objectContaining({ code: "ARENA_REQUEST_REUSED" }),
    );
    expect(accounts.get("p1")!.arenaPoints).toBe(137 - 40);
  });

  it("one player's id does not answer another's purchase", () => {
    const { service, accounts } = setup();
    const b = createAccount("p2", NOW, undefined, referenceTeam());
    b.arenaPoints = 91;
    accounts.save(b);
    service.buyArenaItem("p1", "energy", "press-0001-abcd");
    service.buyArenaItem("p2", "energy", "press-0001-abcd");
    expect(accounts.get("p2")!.arenaPoints).toBe(91 - 40);
  });
});
