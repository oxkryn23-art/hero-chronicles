/**
 * Display-name picking: a valid unique name sets it (+ nameSet); bad length/chars
 * are rejected; a name another account owns is NAME_TAKEN (case-insensitive), but
 * re-setting your own name is fine. Plus the live-players session count.
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore, InMemorySessionStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

function setup() {
  const accounts = new InMemoryAccountRepository();
  accounts.save(createAccount("a", 0, DEFAULT_CONFIG, undefined, "a"));
  const game = new GameService({ notify: new NotificationStore(50),
    accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(0), config: DEFAULT_CONFIG,
    officialScenes: NO_SCENES,
  });
  return { accounts, game };
}
const codeOf = (fn: () => unknown) => {
  try { fn(); } catch (e) { return (e as RunError).code; }
  return "NONE";
};

describe("setName", () => {
  it("sets a valid name + nameSet", () => {
    const { accounts, game } = setup();
    expect(game.setName({ accountId: "a", name: "SolKnight" }).name).toBe("SolKnight");
    const acc = accounts.get("a")!;
    expect(acc.name).toBe("SolKnight");
    expect(acc.nameSet).toBe(true);
  });

  it("rejects too short / too long / illegal characters", () => {
    const { game } = setup();
    expect(codeOf(() => game.setName({ accountId: "a", name: "ab" }))).toBe("NAME_INVALID");
    expect(codeOf(() => game.setName({ accountId: "a", name: "x".repeat(16) }))).toBe("NAME_INVALID");
    expect(codeOf(() => game.setName({ accountId: "a", name: "bad!name" }))).toBe("NAME_INVALID");
  });

  it("rejects a name another account owns (case-insensitive); your own name is fine", () => {
    const { accounts, game } = setup();
    accounts.save(createAccount("b", 0, DEFAULT_CONFIG, undefined, "b"));
    game.setName({ accountId: "b", name: "Taken" });
    expect(codeOf(() => game.setName({ accountId: "a", name: "taken" }))).toBe("NAME_TAKEN");
    expect(game.setName({ accountId: "b", name: "Taken" }).name).toBe("Taken"); // re-set own name
  });
});

describe("SessionStore.count (live players)", () => {
  it("counts active sessions and drops them", () => {
    const s = new InMemorySessionStore();
    const t1 = s.create("a");
    s.create("b");
    expect(s.count()).toBe(2);
    s.drop(t1);
    expect(s.count()).toBe(1);
  });
});
