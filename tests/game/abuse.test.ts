/**
 * The anti-abuse review — `src/game/abuse.ts`.
 *
 * Two things matter and both are tested from both sides: a pattern crosses its
 * threshold and is marked, and one short of it is NOT (a household, a cafe, a
 * real rival must sit under every threshold). And what is kept is never the
 * address itself, and does not outlive the retention.
 */
import { describe, it, expect } from "vitest";
import { AbuseService, AbuseStore, canonicalAddress, networkOf, type RaisedFlag } from "../../src/game/abuse";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { fixedClock } from "../../src/game/clock";
import { InMemoryAccountRepository } from "../../src/game/repository";

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const cfg = DEFAULT_CONFIG.abuse;

function setup(salt = "test-salt") {
  const clock = fixedClock(NOW);
  const accounts = new InMemoryAccountRepository();
  const store = new AbuseStore();
  const raised: RaisedFlag[] = [];
  const abuse = new AbuseService({ store, clock, config: DEFAULT_CONFIG, accounts, salt, sink: { raised: (f) => raised.push(f) } });
  const add = (id: string) => accounts.save(createAccount(id, NOW, DEFAULT_CONFIG, undefined, id));
  return { clock, accounts, store, abuse, raised, add };
}

const reasonsOf = (abuse: AbuseService, id: string) => (abuse.reasons().get(id) ?? []).map((r) => r.reason);

describe("addresses", () => {
  it("canonicalises IPv4, IPv4-mapped IPv6 and IPv6 into one spelling", () => {
    expect(canonicalAddress("203.0.113.5")).toBe("203.0.113.5");
    expect(canonicalAddress("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(canonicalAddress("2001:DB8::1")).toBe(canonicalAddress("2001:db8:0:0:0:0:0:1"));
    expect(networkOf(canonicalAddress("2001:db8:abcd:12::1")!)).toBe("2001:db8:abcd::/48");
    expect(networkOf("203.0.113.5")).toBe("203.0.113.0/24");
  });

  it("records nothing for no address, loopback or garbage - they would link every account on the server", () => {
    for (const raw of ["anon", "", "127.0.0.1", "::1", "::ffff:127.0.0.1", "not-an-ip", "300.1.1.1"]) {
      expect(canonicalAddress(raw), raw).toBeNull();
    }
  });

  it("stores the address only as a keyed hash: not in the snapshot, and a different salt gives a different hash", () => {
    const a = setup("salt-one");
    a.add("p1");
    a.abuse.seen("p1", "203.0.113.5", "device-aaaaaaaaaaaa");
    const json = JSON.stringify(a.store.serialize());
    expect(json).not.toContain("203.0.113");
    expect(json).not.toContain("device-aaaaaaaaaaaa");
    const b = setup("salt-two");
    expect(b.abuse.hashAddress("203.0.113.5")!.addr).not.toBe(a.abuse.hashAddress("203.0.113.5")!.addr);
    expect(a.abuse.hashAddress("203.0.113.5")!.addr).toBe(a.abuse.hashAddress("::ffff:203.0.113.5")!.addr);
  });

  it("ignores a device id that is not the client's random id", () => {
    const s = setup();
    expect(s.abuse.hashDevice("short")).toBeNull();
    expect(s.abuse.hashDevice("has spaces in it here")).toBeNull();
    expect(s.abuse.hashDevice("abcdef0123456789abcdef0123456789")).toMatch(/^[0-9a-f]{24}$/);
  });
});

describe("many accounts on one address, network or device", () => {
  it(`marks ${cfg.sharedAddressAccounts} accounts on one address - and not ${cfg.sharedAddressAccounts - 1} (a household)`, () => {
    const s = setup();
    for (let i = 0; i < cfg.sharedAddressAccounts - 1; i++) s.abuse.seen(`p${i}`, "198.51.100.7");
    expect(reasonsOf(s.abuse, "p0")).not.toContain("shared-address");
    expect(s.raised).toEqual([]);
    s.abuse.seen("last", "198.51.100.7");
    expect(reasonsOf(s.abuse, "p0")).toContain("shared-address");
    const reason = s.abuse.reasons().get("last")!.find((r) => r.reason === "shared-address")!;
    expect(reason.related.sort()).toEqual(Array.from({ length: cfg.sharedAddressAccounts - 1 }, (_, i) => `p${i}`).sort());
    expect(s.raised.map((f) => f.reason)).toEqual(["shared-address"]);
  });

  it("writes a crossed threshold to the review log once, not once per request", () => {
    const s = setup();
    for (let i = 0; i < cfg.sharedAddressAccounts + 3; i++) s.abuse.seen(`p${i}`, "198.51.100.7");
    for (let i = 0; i < 50; i++) s.abuse.seen("p0", "198.51.100.7");
    expect(s.raised.filter((f) => f.reason === "shared-address")).toHaveLength(1);
  });

  it(`marks ${cfg.sharedNetworkAccounts} accounts on one /24 - and not ${cfg.sharedNetworkAccounts - 1}`, () => {
    const s = setup();
    for (let i = 0; i < cfg.sharedNetworkAccounts - 1; i++) s.abuse.seen(`n${i}`, `192.0.2.${i + 1}`);
    expect(reasonsOf(s.abuse, "n0")).toEqual([]);
    s.abuse.seen("one-more", "192.0.2.200");
    expect(reasonsOf(s.abuse, "n0")).toEqual(["shared-network"]);
  });

  it(`marks ${cfg.sharedDeviceAccounts} accounts on one device - and not 2 (a guest, then the same player's second account)`, () => {
    const s = setup();
    const dev = "0123456789abcdef0123456789abcdef";
    s.abuse.seen("guest:1", "198.51.100.1", dev);
    s.abuse.seen("player:x", "198.51.100.2", dev);
    expect(reasonsOf(s.abuse, "guest:1")).toEqual([]);
    s.abuse.seen("guest:2", "198.51.100.3", dev);
    expect(reasonsOf(s.abuse, "guest:1")).toEqual(["shared-device"]);
    expect(s.abuse.linkedAccounts("guest:1").map((l) => [l.accountId, l.via])).toEqual([
      ["player:x", ["device"]],
      ["guest:2", ["device"]],
    ]);
  });

  it("never marks the game's own bots", () => {
    const s = setup();
    for (let i = 0; i < 10; i++) s.abuse.seen(`bot:fx-${i}`, "198.51.100.9");
    expect(s.abuse.reasons().size).toBe(0);
  });
});

describe("accounts created in a burst", () => {
  it(`marks ${cfg.signupsPerAddress} accounts made from one address within ${cfg.signupWindowHours} h - and not ${cfg.signupsPerAddress - 1}`, () => {
    const s = setup();
    for (let i = 0; i < cfg.signupsPerAddress - 1; i++) {
      s.abuse.signedUp(`g${i}`, "203.0.113.50");
      s.clock.advance(60_000);
    }
    expect(reasonsOf(s.abuse, "g0")).toEqual([]);
    s.abuse.signedUp("g-last", "203.0.113.50");
    expect(reasonsOf(s.abuse, "g0")).toEqual(["signup-burst"]);
    expect(s.raised.map((f) => f.reason)).toEqual(["signup-burst"]);
  });

  it("does not mark the same number spread over days (a family joining one by one)", () => {
    const s = setup();
    for (let i = 0; i < cfg.signupsPerAddress; i++) {
      s.abuse.signedUp(`g${i}`, "203.0.113.50");
      s.clock.advance(cfg.signupWindowHours * 3_600_000 + 1);
    }
    expect(reasonsOf(s.abuse, "g0")).toEqual([]);
  });
});

describe("PvP between the same two accounts", () => {
  it(`linked accounts: ${cfg.pvpLinkedMinMatches} one-sided matches mark the pair; a split result does not`, () => {
    const s = setup();
    s.abuse.seen("main", "198.51.100.20");
    s.abuse.seen("alt", "198.51.100.20");
    for (let i = 0; i < cfg.pvpLinkedMinMatches - 1; i++) s.abuse.pvpResult({ kind: "ranked", a: "main", b: "alt", winner: "main" });
    expect(reasonsOf(s.abuse, "alt")).toEqual([]);
    s.abuse.pvpResult({ kind: "ranked", a: "alt", b: "main", winner: "main" });
    expect(reasonsOf(s.abuse, "alt")).toEqual(["pvp-one-sided"]);
    expect(s.abuse.reasons().get("alt")![0]!.detail).toContain("alt lost 3 of 3 matches to main");

    const t = setup();
    t.abuse.seen("a", "198.51.100.21");
    t.abuse.seen("b", "198.51.100.21");
    for (const w of ["a", "b", "a", "b"]) t.abuse.pvpResult({ kind: "ranked", a: "a", b: "b", winner: w });
    expect(reasonsOf(t.abuse, "a")).toEqual([]);
  });

  it(`unlinked accounts need ${cfg.pvpAnyMinMatches} matches at ${cfg.pvpAnyOneSidedShare * 100}% - real rivals meet often`, () => {
    const s = setup();
    // Spread over days, so the same-day count (pvp-repeated-pair) stays out of it.
    for (let i = 0; i < cfg.pvpAnyMinMatches - 1; i++) {
      s.abuse.pvpResult({ kind: "ranked", a: "x", b: "y", winner: "x" });
      s.clock.advance(6 * 3_600_000);
    }
    expect(reasonsOf(s.abuse, "y")).toEqual([]);
    s.abuse.pvpResult({ kind: "ranked", a: "x", b: "y", winner: "x" });
    expect(reasonsOf(s.abuse, "y")).toEqual(["pvp-one-sided"]);
  });

  // ten wins traded A, B, A, B... between two
  // unlinked accounts marked nothing - the one-sided share is 50 %.
  it(`winners swapping: ${cfg.pvpTradeMinMatches} decided matches with the winner changing ${cfg.pvpTradeAlternateShare * 100} % of the time mark the pair`, () => {
    const s = setup();
    const play = (w: string) => {
      s.abuse.pvpResult({ kind: "ranked", a: "x", b: "y", winner: w });
      s.clock.advance(6 * 3_600_000);
    };
    for (let i = 0; i < cfg.pvpTradeMinMatches - 1; i++) play(i % 2 ? "y" : "x");
    expect(reasonsOf(s.abuse, "x"), "one match short").toEqual([]);
    play("y");
    expect(reasonsOf(s.abuse, "x")).toEqual(["pvp-trading"]);
    expect(reasonsOf(s.abuse, "y")).toEqual(["pvp-trading"]);
    expect(s.raised.map((f) => f.reason)).toEqual(["pvp-trading"]);
    expect(s.abuse.reasons().get("x")![0]!.detail).toContain("split 6 matches 3-3");

    // Real rivals: the same count and split, the winner changing only now and then.
    const t = setup();
    for (const w of ["x", "x", "x", "y", "y", "y"]) {
      t.abuse.pvpResult({ kind: "ranked", a: "x", b: "y", winner: w });
      t.clock.advance(6 * 3_600_000);
    }
    expect(reasonsOf(t.abuse, "x")).toEqual([]);
  });

  it(`the same pair ${cfg.pvpPairMatchesPerDay} times in one server day is marked; as often over two days is not`, () => {
    const s = setup();
    const start = Math.ceil(s.clock.now() / DAY) * DAY; // a day's start, so all of them fall inside it
    s.clock.advance(start - s.clock.now());
    for (let i = 0; i < cfg.pvpPairMatchesPerDay - 1; i++) {
      s.abuse.pvpResult({ kind: "ranked", a: "x", b: "y", winner: i < 3 ? "x" : "y" });
      s.clock.advance(60_000);
    }
    expect(reasonsOf(s.abuse, "x")).toEqual([]);
    s.abuse.pvpResult({ kind: "ranked", a: "x", b: "y", winner: "y" });
    expect(reasonsOf(s.abuse, "x")).toEqual(["pvp-repeated-pair"]);

    const t = setup();
    for (let i = 0; i < cfg.pvpPairMatchesPerDay; i++) {
      t.abuse.pvpResult({ kind: "ranked", a: "x", b: "y", winner: i < 4 ? "x" : "y" });
      t.clock.advance(DAY / (cfg.pvpPairMatchesPerDay - 2));
    }
    expect(reasonsOf(t.abuse, "x")).toEqual([]);
  });

  it("forgets results older than the PvP window", () => {
    const s = setup();
    for (let i = 0; i < cfg.pvpAnyMinMatches; i++) s.abuse.pvpResult({ kind: "ranked", a: "x", b: "y", winner: "x" });
    s.clock.advance(cfg.pvpWindowDays * DAY + 1);
    expect(reasonsOf(s.abuse, "y")).toEqual([]);
  });

  it("ignores matches against the game's bots", () => {
    const s = setup();
    for (let i = 0; i < 20; i++) s.abuse.pvpResult({ kind: "ranked", a: "p", b: "bot:queue:1", winner: "p" });
    expect(s.store.pairs.size).toBe(0);
  });
});


describe("Arena minigame times no person makes", () => {
  const flag = (accountId: string, count = 1) => ({ accountId, kind: "reaction" as const, pattern: { type: "under-floor" as const, under: 3, of: 10 }, count });

  it("marks the account with its own reason, written to the review log once a day however many results come in", () => {
    const s = setup();
    s.add("p1");
    s.add("p2");
    s.abuse.minigameInhuman(flag("p1"));
    s.abuse.minigameInhuman(flag("p1", 2));
    expect(reasonsOf(s.abuse, "p1")).toEqual(["minigame-inhuman"]);
    expect(reasonsOf(s.abuse, "p2")).toEqual([]);
    expect(s.abuse.reasons().get("p1")![0]!.detail).toContain("2 minigame result(s)");
    expect(s.raised).toEqual([expect.objectContaining({ reason: "minigame-inhuman", accounts: ["p1"] })]);
    s.clock.advance(DAY);
    s.abuse.minigameInhuman(flag("p1", 3));
    expect(s.raised.map((f) => f.reason)).toEqual(["minigame-inhuman", "minigame-inhuman"]);
    expect(s.abuse.flagged().map((v) => v.accountId)).toEqual(["p1"]);
  });

  it("leaves the retention like every other trace, and goes with a deleted account", () => {
    const s = setup();
    s.abuse.minigameInhuman(flag("old"));
    s.abuse.minigameInhuman(flag("gone"));
    s.clock.advance(cfg.retentionDays * DAY + 60_000);
    s.abuse.minigameInhuman(flag("gone"));
    s.abuse.prune();
    expect(reasonsOf(s.abuse, "old")).toEqual([]);
    expect(reasonsOf(s.abuse, "gone")).toEqual(["minigame-inhuman"]);
    s.abuse.forgetAccount("gone");
    expect(JSON.stringify(s.store.serialize())).not.toContain("gone");
  });

  it("never marks a bot", () => {
    const s = setup();
    s.abuse.minigameInhuman(flag("bot:dev"));
    expect(s.abuse.reasons().size).toBe(0);
    expect(s.raised).toEqual([]);
  });
});

describe("retention and deletion", () => {
  it(`drops a sighting ${cfg.retentionDays} days after it was last seen, and the link with it`, () => {
    const s = setup();
    for (let i = 0; i < cfg.sharedAddressAccounts; i++) s.abuse.seen(`p${i}`, "198.51.100.50");
    s.clock.advance(cfg.retentionDays * DAY - 60_000);
    s.abuse.seen("p0", "198.51.100.50"); // p0 is still playing
    s.abuse.prune();
    expect(reasonsOf(s.abuse, "p0")).toContain("shared-address");
    s.clock.advance(2 * 60_000);
    s.abuse.prune();
    expect(reasonsOf(s.abuse, "p0")).toEqual([]);
    expect([...s.store.traces.keys()]).toEqual(["p0"]);
    expect(s.store.byAddr.get(s.abuse.hashAddress("198.51.100.50")!.addr)).toEqual(new Set(["p0"]));
  });

  it("forgetAccount leaves nothing about the account", () => {
    const s = setup();
    s.abuse.seen("gone", "198.51.100.60", "devgone000000000000");
    s.abuse.seen("stay", "198.51.100.60");
    s.abuse.pvpResult({ kind: "ranked", a: "gone", b: "stay", winner: "stay" });
    s.abuse.review("gone", "op", "looked");
    s.abuse.forgetAccount("gone");
    expect(JSON.stringify(s.store.serialize())).not.toContain("gone");
    expect(s.abuse.linkedAccounts("stay")).toEqual([]);
  });
});

describe("the hot path and the snapshot", () => {
  it("a sighting is written at most every ten minutes, not on every request", () => {
    const s = setup();
    s.abuse.seen("p", "198.51.100.70", "devp00000000000000");
    s.store.markClean();
    for (let i = 0; i < 100; i++) s.abuse.seen("p", "198.51.100.70", "devp00000000000000");
    expect(s.store.isDirty()).toBe(false);
    s.clock.advance(10 * 60_000);
    s.abuse.seen("p", "198.51.100.70", "devp00000000000000");
    expect(s.store.isDirty()).toBe(true);
  });

  it("keeps every link and mark across a save and a load", () => {
    const s = setup();
    for (let i = 0; i < cfg.sharedAddressAccounts; i++) s.abuse.signedUp(`p${i}`, "198.51.100.80");
    s.abuse.review("p1", "op", "a school, fine");
    const before = s.abuse.flagged();
    const t = setup();
    t.store.hydrate(JSON.parse(JSON.stringify(s.store.serialize())));
    expect(t.abuse.flagged()).toEqual(before);
    // The log line is not written again for what was already written.
    t.abuse.seen("p-new", "198.51.100.80");
    expect(t.raised.filter((f) => f.reason === "shared-address")).toEqual([]);
  });

  it("lists reviewed accounts after the open ones, and can leave them out", () => {
    const s = setup();
    for (let i = 0; i < cfg.sharedAddressAccounts; i++) s.abuse.seen(`p${i}`, "198.51.100.90");
    s.abuse.review("p0", "op", "household");
    const list = s.abuse.flagged();
    expect(list.at(-1)!.accountId).toBe("p0");
    expect(list.at(-1)!.reviewed).toMatchObject({ by: "op", note: "household" });
    expect(s.abuse.flagged({ unreviewedOnly: true }).map((v) => v.accountId)).not.toContain("p0");
  });
});
