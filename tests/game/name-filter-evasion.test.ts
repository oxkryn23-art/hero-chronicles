/**
 * The name filter sees through the usual disguises (alpha.4.1, 2026-10-18).
 *
 * The list was whole-word only: `n1gger`, `n i g g e r`, `BigNigga`, `fück`
 * and `fuuuck` all passed as player names, guild names and tags, and the
 * list had no racist slur but two and no sexual word at all. Each case below
 * is one disguise; the real words beside them must still pass, because a
 * filter that rejects `Scunthorpe` or `Spicer` gets switched off.
 */
import { describe, expect, it } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { NO_PRESENCE } from "../../src/game/presence";
import { censor, nameHasProfanity } from "../../src/game/profanity";
import { GameService } from "../../src/game/service";
import { GuildService } from "../../src/game/guild";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryGuildStore, InMemoryIdempotencyStore } from "../../src/game/repository";
import { RunError } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const codeOf = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (err) {
    return err instanceof RunError ? err.code : "THREW";
  }
};

describe("nameHasProfanity - disguises", () => {
  const caught: [string, string][] = [
    ["racist slur", "nigger"],
    ["plural", "Niggers"],
    ["digits for letters", "N1gg3r"],
    ["more digits", "f4gg0t"],
    ["accents", "Fück"],
    ["a held letter", "Fuuuuck"],
    ["spaced out", "n i g g e r"],
    ["dotted", "f.u.c.k"],
    ["spaced, then a word", "f u c k off"],
    ["split in two", "nig ger"],
    ["glued, camel case", "BigNigga"],
    ["glued, lower case", "xxniggerxx"],
    ["glued, upper case", "IHATEFAGGOTS"],
    ["Cyrillic look-alikes", "nіggеr"],
    ["a sexual word", "BlowJob"],
    ["another", "Cumshot99"],
    ["a hate group", "KKK"],
    ["a porn marker", "xxx"],
    ["the 1 as an l", "ana1"],
    ["the 1 as an i", "d1ck"],
    // A live name on 2026-10-18; every form below had one g and passed.
    ["single g, the live name", "niga nigerska"],
    ["single g, a word", "Niga"],
    ["single g, camel case", "BigNiga"],
    ["single g, another ending", "Nigah"],
    ["single g, no vowel", "N1gr"],
    ["double g, no vowel", "niggr"],
    ["single g, a plural", "Nigers"],
    ["single g, glued ending", "Nigerska"],
    ["single g, glued, upper case", "NIGERSKA"],
    ["single g, glued, case turning", "NigerSka"],
    ["single g, glued both sides", "xXnigerboyXx"],
    ["single g, glued, spaced out", "n i g e r s k a"],
  ];
  for (const [what, name] of caught) {
    it(`catches ${what}: ${name}`, () => expect(nameHasProfanity(name)).toBe(true));
  }

  const clean = [
    "Scunthorpe", "Assassin", "Dickens", "Spicer", "Cocker", "Analyst", "Grape", "Sussex",
    "Essex", "Niger", "Sniggering", "Raccoon", "Cumberland", "Pakistan", "Torpedo", "Therapist",
    "Hanca", "Longbo", "Player1", "Iron Vanguard", "Big Gerald", "Shitake", "xxxxxxxx", "xXxSniperxXx",
    // Real words beside the single-g forms.
    "Nigeria", "Nigerian", "NigerianPrince", "Nigerien", "Niger Delta", "niggle", "Niggling", "Nigel",
    "Nigella", "Niigata", "Denigrate", "Snigger",
  ];
  for (const name of clean) {
    it(`leaves a real word alone: ${name}`, () => expect(nameHasProfanity(name)).toBe(false));
  }
});

describe("censor - the same disguises in a message", () => {
  it("stars out a disguised word at its own place, the rest untouched", () => {
    expect(censor("gg n1gg3r lol")).toBe("gg ****** lol");
    expect(censor("you fück")).toBe("you ****");
    expect(censor("that was fuuuuck")).toBe("that was *******");
    expect(censor("a grape and a therapist")).toBe("a grape and a therapist");
    expect(censor("hi niga from niger")).toBe("hi **** from niger");
    expect(censor("nigers in nigeria")).toBe("****** in nigeria");
  });

  it("keeps the message's length, whatever it holds", () => {
    const text = "🙂 n1gger 🙂 ok";
    expect(censor(text)).toHaveLength(text.length);
    expect(censor(text)).toBe("🙂 ****** 🙂 ok");
  });
});

describe("the refusals reach the player as their own code", () => {
  it("a player name: NAME_INAPPROPRIATE, before the charset rule", () => {
    const accounts = new InMemoryAccountRepository();
    accounts.save(createAccount("guest:1", 1, DEFAULT_CONFIG, undefined, "Someone"));
    const svc = new GameService({ notify: new NotificationStore(50),
      accounts,
      idempotency: new InMemoryIdempotencyStore<unknown>(),
      clock: { now: () => 1 },
      config: DEFAULT_CONFIG,
      officialScenes: NO_SCENES,
    });
    expect(codeOf(() => svc.setName({ accountId: "guest:1", name: "N1gg3r" }))).toBe("NAME_INAPPROPRIATE");
    // Accents fail the charset too; the filter answers first.
    expect(codeOf(() => svc.setName({ accountId: "guest:1", name: "Fück" }))).toBe("NAME_INAPPROPRIATE");
    expect(codeOf(() => svc.setName({ accountId: "guest:1", name: "Bad!" }))).toBe("NAME_INVALID");
    expect(codeOf(() => svc.setName({ accountId: "guest:1", name: "Spicer" }))).toBe(null);
  });

  it("a guild name or tag: GUILD_NAME_INAPPROPRIATE", () => {
    const create = (name: string, tag: string) => {
      const accounts = new InMemoryAccountRepository();
      const a = createAccount("guest:1", 1, DEFAULT_CONFIG, undefined, "Founder");
      a.runCounter = 1;
      a.gold = DEFAULT_CONFIG.guild.createCostGold;
      accounts.save(a);
      const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds: new InMemoryGuildStore(), clock: { now: () => 1 }, config: DEFAULT_CONFIG });
      return svc.create({ accountId: "guest:1", name, tag });
    };
    expect(codeOf(() => create("Big Nigga Clan", "BNC"))).toBe("GUILD_NAME_INAPPROPRIATE");
    expect(codeOf(() => create("Fine Name", "KKK"))).toBe("GUILD_NAME_INAPPROPRIATE");
    expect(codeOf(() => create("Iron Vanguard", "IRN"))).toBe(null);
  });
});
