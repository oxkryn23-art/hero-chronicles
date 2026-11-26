/**
 * Renaming an account.
 *
 * Nothing limited how often a name could change, so one account could hold and
 * hand around any number of names - claim one, rename away, claim the next -
 * and free guest accounts made that cheap. The first name (the onboarding
 * prompt) is still free; a later change waits out a cooldown.
 */
import { describe, expect, it } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import type { RunError } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;

function setup() {
  const accounts = new InMemoryAccountRepository();
  let t = NOW;
  const service = new GameService({ notify: new NotificationStore(50),
    accounts,
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: { now: () => t },
    config: DEFAULT_CONFIG,
    officialScenes: NO_SCENES,
  });
  const a = createAccount("p1", NOW, DEFAULT_CONFIG);
  a.nameSet = false;
  accounts.save(a);
  accounts.save(createAccount("p2", NOW, DEFAULT_CONFIG));
  return { service, accounts, tick: (ms: number) => (t += ms) };
}

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return (err as RunError).code;
  }
};

describe("renaming", () => {
  it("the cooldown is 7 days", () => {
    expect(DEFAULT_CONFIG.account.renameCooldownMs).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it("the first name is free, the next one waits out the cooldown", () => {
    const { service, accounts, tick } = setup();
    expect(codeOf(() => service.setName({ accountId: "p1", name: "FirstName" }))).toBe("ok");
    expect(codeOf(() => service.setName({ accountId: "p1", name: "SecondName" }))).toBe("NAME_COOLDOWN");
    expect(accounts.get("p1")!.name).toBe("FirstName");

    tick(DEFAULT_CONFIG.account.renameCooldownMs);
    expect(codeOf(() => service.setName({ accountId: "p1", name: "SecondName" }))).toBe("ok");
    expect(accounts.get("p1")!.name).toBe("SecondName");
    expect(codeOf(() => service.setName({ accountId: "p1", name: "ThirdName" }))).toBe("NAME_COOLDOWN");
  });

  it("setting the same name again is not a rename", () => {
    const { service } = setup();
    service.setName({ accountId: "p1", name: "SameName" });
    expect(codeOf(() => service.setName({ accountId: "p1", name: "SameName" }))).toBe("ok");
  });

  it("a name freed by a rename can be taken by someone else", () => {
    const { service, accounts, tick } = setup();
    service.setName({ accountId: "p1", name: "Wanted" });
    tick(DEFAULT_CONFIG.account.renameCooldownMs);
    service.setName({ accountId: "p1", name: "Something" });
    expect(codeOf(() => service.setName({ accountId: "p2", name: "Wanted" }))).toBe("ok");
    expect(accounts.get("p2")!.name).toBe("Wanted");
  });
});
