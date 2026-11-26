/**
 * Removing accounts that were created and then never touched.
 *
 * WHY IT EXISTS. Guest creation was measured at 30,530 accounts/minute from one
 * machine (header-rotation flood, since fixed in server/rateLimiter.ts). The
 * limiter stops the next flood; this cleans up after the ordinary trickle of
 * "made an account, never played" — and after the one already on disk.
 *
 * The safety property this file is really about: EVERY clause of the criterion
 * can only SPARE an account. So each test below flips exactly one field and
 * asserts the verdict goes false — a clause silently dropped would show up as
 * one of these passing when it should not.
 */
import { ReleasedNameStore } from "../../src/game/releasedNames";
import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  InMemoryAccountRepository,
  InMemoryBanStore,
  InMemoryIdempotencyStore,
  InMemorySessionStore,
} from "../../src/game/repository";
import { ChatStore } from "../../src/game/chat";
import { DmStore } from "../../src/game/dm";
import { ReplayStore } from "../../src/game/replay";
import { ActivityStore } from "../../src/game/activity";
import { NotificationStore } from "../../src/game/notify";
import { createAccount, DEFAULT_CONFIG, referenceTeam } from "../../src/game/config";
import { AccountPruner, isPruneCandidate, PRUNE_AGE_MS } from "../../src/server/prune";
import type { Account } from "../../src/game/types";

const NOW = 1_700_000_000_000;

/**
 * The stores the shared purge touches (game/account-delete.ts's `pruneAccount`,
 * which the pruner now calls instead of its own two-line version). REAL stores,
 * not stubs: a stub would pass whether or not the purge actually ran.
 */
function purgeStores() {
  return {
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    replays: new ReplayStore({
      dir: join(mkdtempSync(join(tmpdir(), "hc-replays-")), "replays"),
      maxPerAccount: 10, maxAgeMs: 86_400_000, now: () => NOW,
    }),
    notifications: new NotificationStore(10),
    chat: new ChatStore(80),
    dm: new DmStore(DEFAULT_CONFIG.dm.maxPerConversation),
    bans: new InMemoryBanStore(),
    abuse: { forgetAccount: () => 0 },
    activity: new ActivityStore(),
    trial: { forgetAccount: () => 0 },
    releasedNames: new ReleasedNameStore(() => NOW, DEFAULT_CONFIG.account.deletedNameHoldMs),
  };
}
const OLD = NOW - PRUNE_AGE_MS - 1;

/** An account that is, by default, exactly a prune candidate. */
function untouched(id = "guest:1", createdAt = OLD): Account {
  return createAccount(id, createdAt, DEFAULT_CONFIG, referenceTeam(), id);
}

describe("isPruneCandidate — the truth table", () => {
  it("an old, never-touched account qualifies", () => {
    expect(isPruneCandidate(untouched(), NOW, false)).toBe(true);
  });

  it("a live session spares it — somebody is playing right now", () => {
    expect(isPruneCandidate(untouched(), NOW, true)).toBe(false);
  });

  it("a completed run spares it", () => {
    const a = untouched();
    a.runCounter = 1;
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });

  it("player XP spares it", () => {
    const a = untouched();
    a.playerXp = 1;
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });

  it("a chosen name spares it", () => {
    const a = untouched();
    a.nameSet = true;
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });

  it("guild membership spares it — deleting a member orphans the guild's roster", () => {
    // join() has no gate, so this is reachable: nothing cleans a dead id out of
    // memberIds/leaderId, so the row would dangle for ever.
    const a = untouched();
    a.guildId = "guild-1";
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });

  it("a summoned hero spares it — summoning moves none of the four fields", () => {
    // pity is no help (it resets to 0 on a legendary); the starter count is
    // fixed at 4, so a fifth hero was earned.
    const a = untouched();
    a.heroes.push({ ...a.heroes[0]!, instanceId: "extra" });
    expect(a.heroes.length).toBe(5);
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });

  it("owned gear spares it", () => {
    const a = untouched();
    a.gear = [{ id: "g-1" } as never];
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });

  it("an open report spares it — the evidence must outlive the sweep", () => {
    // Reachable: an account whose only act was uploading an offensive photo
    // never runs, never names itself, and ages into a candidate in three days.
    expect(isPruneCandidate(untouched(), NOW, false, true)).toBe(false);
  });

  it("a bot is never a candidate — seeded content, not a player", () => {
    const a = untouched();
    a.kind = "bot";
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });

  it("infra is never a candidate — that is the demo/no-session account", () => {
    const a = untouched();
    a.kind = "infra";
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });

  it("an account with no kind at all reads as a player (old snapshot)", () => {
    const a = untouched();
    delete (a as { kind?: unknown }).kind;
    expect(isPruneCandidate(a, NOW, false)).toBe(true);
  });
});

describe("isPruneCandidate — the age boundary", () => {
  it("is spared one millisecond before the threshold", () => {
    const a = untouched("guest:1", NOW - PRUNE_AGE_MS + 1);
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });

  it("qualifies exactly at the threshold", () => {
    const a = untouched("guest:1", NOW - PRUNE_AGE_MS);
    expect(isPruneCandidate(a, NOW, false)).toBe(true);
  });

  it("a missing createdAt reads as brand new, not as the epoch", () => {
    // The deploy-safety property: a snapshot written before the field existed
    // must not mass-prune. (hydrate backfills it; this is the belt.)
    const a = untouched();
    delete a.createdAt;
    expect(isPruneCandidate(a, NOW, false)).toBe(false);
  });
});

describe("AccountPruner.pruneNow", () => {
  function world() {
    let now = NOW;
    const accounts = new InMemoryAccountRepository();
    const sessions = new InMemorySessionStore(() => now);
    // A stub saying "nothing is reported", so these cases stay about the fields
    // they are actually testing. The dependency is REQUIRED rather than
    // optional so that dropping it from the real wiring is a compile error --
    // when it was optional, removing it from world.ts broke neither tsc nor a
    // single test.
    const noReports = { openCountFor: () => 0 };
    const stores = purgeStores();
    const pruner = new AccountPruner({
      accounts, sessions, ...stores, clock: { now: () => now }, reports: noReports,
    });
    return { accounts, sessions, pruner, ...stores, setNow: (t: number) => (now = t) };
  }

  it("deletes the untouched account and leaves everyone else alone", () => {
    const { accounts, sessions, pruner } = world();

    accounts.save(untouched("guest:junk"));

    const played = untouched("guest:played");
    played.runCounter = 3;
    accounts.save(played);

    const inGuild = untouched("guest:guilded");
    inGuild.guildId = "guild-1";
    accounts.save(inGuild);

    const bot = untouched("bot:aria");
    bot.kind = "bot";
    accounts.save(bot);

    const online = untouched("guest:online");
    accounts.save(online);
    sessions.create("guest:online");

    expect(pruner.pruneNow()).toEqual(["guest:junk"]);
    expect(accounts.get("guest:junk")).toBeUndefined();
    for (const id of ["guest:played", "guest:guilded", "bot:aria", "guest:online"]) {
      expect(accounts.get(id), id).toBeDefined();
    }
  });

  it("drops the deleted account's expired sessions too", () => {
    const { accounts, sessions, pruner, setNow } = world();
    accounts.save(untouched("guest:junk"));
    const token = sessions.create("guest:junk");
    // Age past SESSION_TTL_MS so the session is expired but still in the map.
    setNow(NOW + 40 * 24 * 60 * 60 * 1000);
    expect(pruner.pruneNow()).toEqual(["guest:junk"]);
    expect(sessions.resolve(token)).toBeUndefined();
  });

  it("skips an account the operator has not reviewed yet", () => {
    const { accounts, sessions, pruner: _p } = world();
    accounts.save(untouched("guest:reported"));
    accounts.save(untouched("guest:clean"));
    const withReports = new AccountPruner({
      accounts,
      sessions,
      ...purgeStores(),
      clock: { now: () => NOW },
      reports: { openCountFor: (id) => (id === "guest:reported" ? 1 : 0) },
    });
    expect(withReports.pruneNow()).toEqual(["guest:clean"]);
    expect(accounts.get("guest:reported")).toBeDefined();
  });

  it("is a no-op on a world with nothing to prune", () => {
    const { accounts, pruner } = world();
    const played = untouched("guest:played");
    played.runCounter = 1;
    accounts.save(played);
    expect(pruner.pruneNow()).toEqual([]);
    expect(accounts.list()).toHaveLength(1);
  });
});
