/**
 * Names go through the profanity list too.
 *
 * `censor()` ran on chat messages only. A player name and a guild name/tag are
 * more permanent than any message — they hang off the player in every
 * leaderboard — and they were unfiltered. Guild names had no CHARSET rule at
 * all: any unicode passed, at any length up to 24.
 */
import { describe, expect, it } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { NO_PRESENCE } from "../../src/game/presence";
import { censor, nameHasProfanity } from "../../src/game/profanity";
import { GameService } from "../../src/game/service";
import { GuildService } from "../../src/game/guild";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import {
  InMemoryAccountRepository,
  InMemoryGuildStore,
  InMemoryIdempotencyStore,
} from "../../src/game/repository";
import { RunError } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

describe("nameHasProfanity", () => {
  it("catches the word wherever it sits in the name", () => {
    expect(nameHasProfanity("Bitch")).toBe(true);
    expect(nameHasProfanity("xX fuck Xx")).toBe(true);
    expect(nameHasProfanity("fuck_you")).toBe(true); // separators fold to spaces
    expect(nameHasProfanity("shit-lord")).toBe(true);
  });

  it("does NOT substring-match — Scunthorpe is a real place", () => {
    // The whole reason this is whole-word and not `includes()`.
    expect(nameHasProfanity("Scunthorpe")).toBe(false);
    expect(nameHasProfanity("Dickens")).toBe(false);
    expect(nameHasProfanity("Assassin")).toBe(false);
  });

  it("is not fooled by the /g regex's own lastIndex", () => {
    // PROFANITY_RE is global, so an unreset .test() lies on every other call.
    for (let i = 0; i < 4; i++) expect(nameHasProfanity("Bitch")).toBe(true);
  });

  it("reports rather than rewrites — a censored NAME is the thing to avoid", () => {
    expect(censor("Bitch")).toBe("*****"); // what a message would become
    expect(nameHasProfanity("Bitch")).toBe(true); // what a name does instead
  });
});

describe("player names", () => {
  function svc() {
    const accounts = new InMemoryAccountRepository();
    accounts.save(createAccount("guest:1", 1, DEFAULT_CONFIG, undefined, "Someone"));
    return new GameService({ notify: new NotificationStore(50),
      accounts,
      idempotency: new InMemoryIdempotencyStore<unknown>(),
      clock: { now: () => 1 },
      config: DEFAULT_CONFIG,
      officialScenes: NO_SCENES,
    });
  }

  it("refuses a profane name instead of starring it out", () => {
    expect(() => svc().setName({ accountId: "guest:1", name: "Bitch" })).toThrow(RunError);
    expect(() => svc().setName({ accountId: "guest:1", name: "Scunthorpe" })).not.toThrow();
  });
});

describe("guild names and tags", () => {
  function svc() {
    const accounts = new InMemoryAccountRepository();
    const a = createAccount("guest:1", 1, DEFAULT_CONFIG, undefined, "Founder");
    a.runCounter = 1; // founding is gated on a played run (minRunsForSocial)
    a.gold = DEFAULT_CONFIG.guild.createCostGold; // founding costs gold
    accounts.save(a);
    const guilds = new InMemoryGuildStore();
    return new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds, clock: { now: () => 1 }, config: DEFAULT_CONFIG });
  }
  const create = (name: string, tag: string) => svc().create({ accountId: "guest:1", name, tag });

  it("accepts an ordinary guild", () => {
    expect(create("Iron Vanguard", "IRN").tag).toBe("IRN");
  });

  it("refuses profanity in the name or the tag", () => {
    expect(() => create("Fuck Squad", "FS")).toThrow(RunError);
    expect(() => create("Fine Name", "SHIT")).toThrow(RunError);
  });

  it("refuses characters that were previously unrestricted", () => {
    // Any unicode used to pass — including combining marks, which render over
    // the rest of a leaderboard row.
    expect(() => create("Zalgó́́", "ZAL")).toThrow(RunError);
    expect(() => create("🏴‍☠️ Pirates", "PIR")).toThrow(RunError);
    expect(() => create("Fine Name", "A B")).toThrow(RunError); // a space reads as two tags
    expect(() => create("Fine Name", "A!")).toThrow(RunError);
  });

  it("still enforces the length rules it always had", () => {
    expect(() => create("", "AB")).toThrow(RunError);
    expect(() => create("x".repeat(25), "AB")).toThrow(RunError);
    expect(() => create("Fine", "A")).toThrow(RunError);
    expect(() => create("Fine", "ABCDEF")).toThrow(RunError);
  });
});
