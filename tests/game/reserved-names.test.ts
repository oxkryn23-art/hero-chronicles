/**
 * Reserved names and a deleted account's name
 * (S10): look-alikes fold together, a guild cannot take one either, a deleted
 * account's name is held before anyone else may take it, and its chat lines
 * show "Deleted player".
 */
import { describe, expect, it } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { NO_PRESENCE } from "../../src/game/presence";

import { pruneAccount } from "../../src/game/account-delete";
import { ChatStore } from "../../src/game/chat";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { GuildService } from "../../src/game/guild";
import { ReleasedNameStore } from "../../src/game/releasedNames";
import { DELETED_PLAYER_NAME, isReservedName } from "../../src/game/reservedNames";
import { InMemoryAccountRepository, InMemoryBanStore, InMemoryGuildStore, InMemoryIdempotencyStore, InMemorySessionStore } from "../../src/game/repository";
import { GameService } from "../../src/game/service";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;

describe("isReservedName", () => {
  it.each([
    "Admin", "ADMIN", "admin", "Adm1n", "AdmIn", "Ad_min", "A d m i n", "Admin-Bob", "BobAdmin",
    "Moderator", "M0derat0r", "Mod", "MOD", "GM", "Dev",
    "Support", "Supp0rt", "Official Support", "Support_Team",
    "Hero Chronicles", "HeroChronicles", "Her0_Chr0nicles", "HER0-CHR0N1CLES", "hero chron1c1es",
    "System", "SYST3M", "Staff", "Deleted player", "Deleted_Player",
  ])("refuses %s", (name) => {
    expect(isReservedName(name)).toBe(true);
  });

  it.each(["Badminton", "Modesty", "Devon", "Supply", "Sysop", "Annika", "Lena", "Gemma", "Solveig"])(
    "allows %s",
    (name) => {
      expect(isReservedName(name)).toBe(false);
    },
  );
});

describe("setName refuses a reserved name", () => {
  function setup() {
    const accounts = new InMemoryAccountRepository();
    accounts.save(createAccount("p1", NOW, undefined, referenceTeam()));
    const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: DEFAULT_CONFIG, officialScenes: NO_SCENES });
    return { game, accounts };
  }

  it("with its own code, and leaves the name as it was", () => {
    const { game, accounts } = setup();
    const before = accounts.get("p1")!.name;
    for (const name of ["Admin", "Her0 Chronicles", "supp0rt"]) {
      expect(() => game.setName({ accountId: "p1", name })).toThrowError(expect.objectContaining({ code: "NAME_RESERVED" }));
    }
    expect(accounts.get("p1")!.name).toBe(before);
    expect(game.setName({ accountId: "p1", name: "Annika" }).name).toBe("Annika");
  });
});

describe("guilds refuse a reserved name or tag", () => {
  it("name and tag alike, and the founder keeps their gold", () => {
    const accounts = new InMemoryAccountRepository();
    const a = createAccount("a", NOW, DEFAULT_CONFIG, referenceTeam(), "Annika");
    a.runCounter = 1;
    a.gold = 10_000;
    accounts.save(a);
    const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds: new InMemoryGuildStore(), clock: fixedClock(NOW), config: DEFAULT_CONFIG });
    expect(() => svc.create({ accountId: "a", name: "Hero Chronicles", tag: "HC1" })).toThrowError(expect.objectContaining({ code: "NAME_RESERVED" }));
    expect(() => svc.create({ accountId: "a", name: "Night Owls", tag: "ADMIN" })).toThrowError(expect.objectContaining({ code: "NAME_RESERVED" }));
    expect(() => svc.create({ accountId: "a", name: "Night Owls", tag: "MOD" })).toThrowError(expect.objectContaining({ code: "NAME_RESERVED" }));
    expect(accounts.get("a")!.gold).toBe(10_000);
  });
});

describe("a deleted account's name (S10)", () => {
  function purgeSetup() {
    let now = NOW;
    const accounts = new InMemoryAccountRepository();
    const chat = new ChatStore(80);
    const releasedNames = new ReleasedNameStore(() => now, DEFAULT_CONFIG.account.deletedNameHoldMs);
    const deps = {
      accounts,
      sessions: new InMemorySessionStore(() => now),
      idempotency: new InMemoryIdempotencyStore<unknown>(),
      replays: { clear: () => 0 },
      notifications: { clear: () => 0 },
      chat,
      dm: { removeAccount: () => 0 },
      abuse: { forgetAccount: () => 0 },
      activity: { forget: () => 0 },
      trial: { forgetAccount: () => 0 },
      bans: new InMemoryBanStore(),
      releasedNames,
    };
    return { deps, accounts, chat, releasedNames, advance: (ms: number) => (now += ms) };
  }

  it("is held after the deletion, case-insensitively, and free again after the hold", () => {
    const { deps, accounts, releasedNames, advance } = purgeSetup();
    const a = createAccount("gone", NOW, DEFAULT_CONFIG, undefined, "Valkyrie");
    a.nameSet = true;
    accounts.save(a);
    expect(releasedNames.isHeld("valkyrie")).toBe(false);
    pruneAccount(deps, "gone");
    expect(releasedNames.isHeld("VALKYRIE")).toBe(true);
    advance(DEFAULT_CONFIG.account.deletedNameHoldMs + 1);
    expect(releasedNames.isHeld("Valkyrie")).toBe(false);
  });

  it("an account that never chose a name holds nothing", () => {
    const { deps, accounts, releasedNames } = purgeSetup();
    const a = createAccount("anon", NOW, DEFAULT_CONFIG, undefined, "Player7K2M");
    a.nameSet = false;
    accounts.save(a);
    pruneAccount(deps, "anon");
    expect(releasedNames.isHeld("Player7K2M")).toBe(false);
  });

  it("its chat lines stay, shown as a deleted player", () => {
    const { deps, accounts, chat } = purgeSetup();
    const a = createAccount("gone", NOW, DEFAULT_CONFIG, undefined, "Valkyrie");
    a.nameSet = true;
    accounts.save(a);
    chat.add("village", "gone", "Valkyrie", "hello all", NOW);
    chat.add("village", "other", "Bob", "hi", NOW);
    pruneAccount(deps, "gone");
    const lines = chat.list("village");
    expect(lines.find((m) => m.text === "hello all")).toMatchObject({ accountId: null, name: DELETED_PLAYER_NAME });
    expect(lines.find((m) => m.text === "hi")).toMatchObject({ accountId: "other", name: "Bob" });
  });

  it("survives a restart (serialize / hydrate)", () => {
    const { releasedNames } = purgeSetup();
    releasedNames.hold("Valkyrie");
    const copy = new ReleasedNameStore(() => NOW, DEFAULT_CONFIG.account.deletedNameHoldMs);
    copy.hydrate(JSON.parse(JSON.stringify(releasedNames.serialize())));
    expect(copy.isHeld("valkyrie")).toBe(true);
  });
});
