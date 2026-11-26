/**
 * Deleting an account on request — `src/game/account-delete.ts`.
 *
 * MOSTLY NEGATIVE, on purpose. Deletion is irreversible, so the interesting
 * property is not "it removes things" but "it refuses to run at all while
 * something the player owns is still in flight". Every refusal clause below
 * gets its own test, and each one also asserts the account is STILL THERE
 * afterwards: a clause that threw after the purge had already started would
 * pass a code-only assertion while having destroyed the account anyway.
 *
 * The stores are REAL (repository, chat, guilds, reports, sessions,
 * idempotency) rather than stubs: a stub proves the refusal reads a field; the
 * real store proves it asks the question the rest of the server asks.
 */
import { ReleasedNameStore } from "../../src/game/releasedNames";
import { NO_PRESENCE } from "../../src/game/presence";
import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  InMemoryAccountRepository,
  InMemoryBanStore,
  InMemoryGuildStore,
  InMemoryIdempotencyStore,
  InMemorySessionStore,
} from "../../src/game/repository";
import { ChatStore, VILLAGE_CHANNEL } from "../../src/game/chat";
import { DmStore } from "../../src/game/dm";
import { AbuseService, AbuseStore } from "../../src/game/abuse";
import { ActivityStore } from "../../src/game/activity";
import { TrialService, TrialStore } from "../../src/game/trial";
import { ReplayStore } from "../../src/game/replay";
import { NotificationStore } from "../../src/game/notify";
import { ESTABLISHED_REPORTER_LEVEL, ReportService, ReportStore } from "../../src/game/report";
import { GuildService } from "../../src/game/guild";
import { GameService } from "../../src/game/service";
import { fixedClock } from "../../src/game/clock";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import {
  deleteAccount,
  deleteConfirmPhrase,
  pruneAccount,
  type DeleteDeps,
} from "../../src/game/account-delete";
import { RunError, type Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_700_000_000_000;

/** A live-PvP double that records what was asked of it. Nothing else fakes it. */
function livePvpDouble(open = false) {
  return {
    open,
    leftQueue: [] as string[],
    hasOpenMatch(accountId: string) {
      return this.open && accountId === "victim";
    },
    leaveQueue(accountId: string) {
      this.leftQueue.push(accountId);
      return null;
    },
  };
}

function setup() {
  const config = DEFAULT_CONFIG;
  const clock = fixedClock(NOW);
  const accounts = new InMemoryAccountRepository();
  const sessions = new InMemorySessionStore();
  const idempotency = new InMemoryIdempotencyStore<unknown>();
  const replays = new ReplayStore({
    dir: join(mkdtempSync(join(tmpdir(), "hc-replays-")), "replays"),
    maxPerAccount: 10, maxAgeMs: 86_400_000, now: () => clock.now(),
  });
  const notifications = new NotificationStore(10);
  const chat = new ChatStore(80);
  const dm = new DmStore(config.dm.maxPerConversation);
  const bans = new InMemoryBanStore();
  const guildStore = new InMemoryGuildStore();
  const guilds = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds: guildStore, clock, config });
  const reportStore = new ReportStore(config.reports.max);
  const reports = new ReportService({ accounts, bans, store: reportStore, clock, config });
  const livePvp = livePvpDouble();
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency, clock, config, officialScenes: NO_SCENES });
  const abuseStore = new AbuseStore();
  const abuse = new AbuseService({ store: abuseStore, clock, config, accounts, salt: "test-salt", sink: { raised() {} } });
  const activity = new ActivityStore();
  const trialStore = new TrialStore();
  const trial = new TrialService({
    store: trialStore, accounts, clock, config, notify: notifications,
    linked: () => false, activity: (id, e) => activity.record(id, { kind: "battle", ...e }),
  });

  const releasedNames = new ReleasedNameStore(() => clock.now(), config.account.deletedNameHoldMs);
  const deps: DeleteDeps = {
    accounts, sessions, idempotency, replays, notifications, chat, dm, bans, guilds,
    reports, livePvp, abuse, activity, trial, releasedNames,
  };

  const add = (id: string, patch: Partial<Account> = {}): Account => {
    const a = { ...createAccount(id, NOW, config, undefined, id), ...patch };
    accounts.save(a);
    return accounts.get(id)!;
  };
  // The account under test everywhere below, and one bystander.
  const victim = add("victim");
  const other = add("other");

  return {
    config, clock, accounts, sessions, idempotency, replays, notifications, chat, dm, bans,
    guildStore, guilds, reports, livePvp, game, deps, abuse, abuseStore, activity,
    trial, trialStore, add, victim, other, releasedNames,
  };
}

/** Delete `victim` with the phrase the server itself would demand. */
function deleteVictim(s: ReturnType<typeof setup>) {
  const phrase = deleteConfirmPhrase(s.accounts.get("victim")!);
  return deleteAccount(s.deps, { accountId: "victim", confirm: phrase, requirePhrase: true });
}

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as RunError).code;
  }
  return "NONE";
};

describe("refusals — every clause, and none of them purges on the way out", () => {
  it("refuses an account that does not exist", () => {
    const s = setup();
    expect(codeOf(() => deleteAccount(s.deps, { accountId: "ghost", requirePhrase: false })))
      .toBe("UNKNOWN_ACCOUNT");
  });

  /**
   * The session middleware falls back to the DEMO account when no `x-session`
   * header is present, so an unauthenticated POST to the player's own delete
   * route arrives here naming infrastructure. Bots are seeded content.
   */
  it("refuses a bot and an infra account", () => {
    const s = setup();
    s.add("bot:1", { kind: "bot" });
    s.add("demo", { kind: "infra" });
    expect(codeOf(() => deleteAccount(s.deps, { accountId: "bot:1", requirePhrase: false })))
      .toBe("DELETE_NOT_A_PLAYER");
    expect(codeOf(() => deleteAccount(s.deps, { accountId: "demo", requirePhrase: false })))
      .toBe("DELETE_NOT_A_PLAYER");
    expect(s.accounts.get("bot:1")).toBeTruthy();
    expect(s.accounts.get("demo")).toBeTruthy();
  });

  it("refuses the wrong confirmation phrase", () => {
    const s = setup();
    expect(codeOf(() => deleteAccount(s.deps, { accountId: "victim", confirm: "DELETE", requirePhrase: true })))
      .toBe("DELETE_CONFIRM_MISMATCH");
    expect(codeOf(() => deleteAccount(s.deps, { accountId: "victim", requirePhrase: true })))
      .toBe("DELETE_CONFIRM_MISMATCH");
    expect(s.accounts.get("victim")).toBeTruthy();
  });

  it("refuses while the account is banned", () => {
    const s = setup();
    s.bans.banAccount("victim");
    expect(codeOf(() => deleteVictim(s))).toBe("DELETE_BANNED");
    expect(s.accounts.get("victim")).toBeTruthy();
    // And the ban survived the attempt — that is the whole point of refusing.
    expect(s.bans.isAccountBanned("victim")).toBe(true);
  });

  it("refuses while a report about the account is open", () => {
    const s = setup();
    const o = s.accounts.get("other")!;
    o.playerLevel = ESTABLISHED_REPORTER_LEVEL; // an established reporter - see the next test
    s.accounts.save(o);
    s.reports.submit({ reporterId: "other", targetId: "victim", category: "inappropriate-profile" });
    expect(s.reports.openCountFor("victim")).toBeGreaterThan(0);
    expect(codeOf(() => deleteVictim(s))).toBe("DELETE_OPEN_REPORT");
    expect(s.accounts.get("victim")).toBeTruthy();
  });

  // one report from a free guest account was enough to stop
  // anyone deleting their account until the operator resolved it - three
  // guests could do it to anyone, repeatedly. A report still goes into the
  // queue whoever files it; only an established reporter (a level that took
  // time to reach) can hold the deletion.
  it("a report from fresh accounts does not block the deletion", () => {
    const s = setup();
    for (const id of ["guest-1", "guest-2", "guest-3"]) {
      s.add(id);
      s.reports.submit({ reporterId: id, targetId: "victim", category: "inappropriate-profile" });
    }
    expect(s.reports.openCountFor("victim"), "the case is in the queue").toBeGreaterThan(0);
    expect(codeOf(() => deleteVictim(s))).toBe("NONE");
    expect(s.accounts.get("victim")).toBeUndefined();
  });

  it("refuses while a live PvP match is unsettled", () => {
    const s = setup();
    s.livePvp.open = true;
    expect(codeOf(() => deleteVictim(s))).toBe("DELETE_LIVE_MATCH");
    expect(s.accounts.get("victim")).toBeTruthy();
    // A refusal must not have quietly pulled them out of the queue either.
    expect(s.livePvp.leftQueue).toHaveLength(0);
  });

  it("the PvP QUEUE is cleanup, not a refusal", () => {
    const s = setup();
    expect(codeOf(() => deleteVictim(s))).toBe("NONE");
    expect(s.livePvp.leftQueue).toEqual(["victim"]);
  });
});

describe("the confirmation phrase", () => {
  it("is the display name once the player has set one", () => {
    const s = setup();
    s.game.setName({ accountId: "victim", name: "SolKnight" });
    expect(deleteConfirmPhrase(s.accounts.get("victim")!)).toBe("SolKnight");
  });

  it("falls back to the public code, which every account has", () => {
    const s = setup();
    const a = s.accounts.get("victim")!;
    expect(a.nameSet).toBeFalsy();
    expect(deleteConfirmPhrase(a)).toBe(a.publicCode);
  });

  it("accepts the phrase back with surrounding whitespace, and only that phrase", () => {
    const s = setup();
    s.game.setName({ accountId: "victim", name: "SolKnight" });
    expect(codeOf(() => deleteAccount(s.deps, { accountId: "victim", confirm: "solknight", requirePhrase: true })))
      .toBe("DELETE_CONFIRM_MISMATCH");
    expect(codeOf(() => deleteAccount(s.deps, { accountId: "victim", confirm: "  SolKnight  ", requirePhrase: true })))
      .toBe("NONE");
  });

  /**
   * The operator's path skips the phrase — the admin router is secret-gated and
   * audited, and someone acting on a support ticket does not know it.
   */
  it("is not required on the operator's path", () => {
    const s = setup();
    expect(codeOf(() => deleteAccount(s.deps, { accountId: "victim", requirePhrase: false }))).toBe("NONE");
    expect(s.accounts.get("victim")).toBeUndefined();
  });
});

describe("what deletion releases", () => {
  it("frees the display name — another account can take it afterwards", () => {
    const s = setup();
    s.game.setName({ accountId: "victim", name: "SolKnight" });
    // Proves the name was genuinely held, not merely absent from an index.
    expect(codeOf(() => s.game.setName({ accountId: "other", name: "SolKnight" }))).toBe("NAME_TAKEN");
    deleteAccount(s.deps, { accountId: "victim", confirm: "SolKnight", requirePhrase: true });
    expect(codeOf(() => s.game.setName({ accountId: "other", name: "SolKnight" }))).toBe("NONE");
    expect(s.accounts.get("other")!.name).toBe("SolKnight");
  });

  it("frees the public code — support can no longer look the account up by it", () => {
    const s = setup();
    const code = s.accounts.get("victim")!.publicCode!;
    expect(s.accounts.findByPublicCode(code)!.id).toBe("victim");
    deleteVictim(s);
    expect(s.accounts.findByPublicCode(code)).toBeUndefined();
  });
});

describe("the purge itself", () => {
  it("anonymises chat instead of deleting it, and drops the mute", () => {
    const s = setup();
    s.chat.add(VILLAGE_CHANNEL, "victim", "victim", "hello", NOW);
    s.chat.add(VILLAGE_CHANNEL, "other", "other", "hi back", NOW);
    s.chat.mute("victim", true);

    const res = deleteVictim(s);

    const msgs = s.chat.list(VILLAGE_CHANNEL);
    expect(msgs).toHaveLength(2); // the conversation is still readable
    expect(msgs[0]!.text).toBe("hello");
    expect(msgs[0]!.accountId).toBeNull();
    expect(msgs[1]!.accountId).toBe("other"); // the bystander is untouched
    expect(res.chatAnonymized).toBe(1);
    expect(s.chat.isMuted("victim")).toBe(false);
  });

  it("unpicks the friendship from the OTHER side, requests included", () => {
    const s = setup();
    s.add("third");
    const v = s.accounts.get("victim")!;
    v.friends = ["other"];
    s.accounts.save(v);
    const o = s.accounts.get("other")!;
    o.friends = ["victim"];
    // Requests carry a timestamp now (they expire on their own) — these are
    // fresh, so deletion is what removes them, not the TTL.
    o.friendRequestsIn = [{ id: "victim", at: NOW }];
    s.accounts.save(o);
    const t = s.accounts.get("third")!;
    t.friendRequestsOut = [{ id: "victim", at: NOW }, { id: "other", at: NOW }];
    s.accounts.save(t);

    const res = deleteVictim(s);

    expect(s.accounts.get("other")!.friends).toEqual([]);
    expect(s.accounts.get("other")!.friendRequestsIn).toEqual([]);
    expect(s.accounts.get("third")!.friendRequestsOut).toEqual([{ id: "other", at: NOW }]);
    expect(res.friendsCleared).toBe(3);
  });

  it("leaves the guild through GuildService, so leadership transfers", () => {
    const s = setup();
    const v = s.accounts.get("victim")!;
    v.runCounter = 5;
    v.gold = 999_999;
    s.accounts.save(v);
    const guild = s.guilds.create({ accountId: "victim", name: "Nightfall", tag: "NGT" });
    const o = s.accounts.get("other")!;
    o.runCounter = 1; // joining has the social gate too
    s.accounts.save(o);
    s.guilds.join({ accountId: "other", guildId: guild.id });

    const res = deleteVictim(s);

    expect(res.guildLeft).toBe(true);
    expect(res.guildDisbanded).toBe(false);
    const after = s.guildStore.get(guild.id)!;
    expect(after.memberIds).toEqual(["other"]);
    expect(after.leaderId).toBe("other");
    expect(s.accounts.get("other")!.guildId).toBe(guild.id);
  });

  it("a deleted LEADER's guild passes to its highest rank, not to its oldest member", () => {
    // A leader may not LEAVE a guild with members (they hand it over first),
    // and that refusal must never block deleting the account.
    const s = setup();
    s.add("old", { runCounter: 1 });
    s.add("dep", { runCounter: 1 });
    const v = s.accounts.get("victim")!;
    v.runCounter = 5;
    v.gold = 999_999;
    s.accounts.save(v);
    const guild = s.guilds.create({ accountId: "victim", name: "Nightfall", tag: "NGT" });
    s.guilds.join({ accountId: "old", guildId: guild.id });
    s.guilds.join({ accountId: "dep", guildId: guild.id });
    s.guilds.setRole({ accountId: "victim", memberId: "dep", role: "deputy" });

    const res = deleteVictim(s);

    expect(res.guildLeft).toBe(true);
    const after = s.guildStore.get(guild.id)!;
    expect(after.leaderId).toBe("dep");
    expect(after.memberIds).toEqual(["old", "dep"]);
    expect(after.roles ?? {}).toEqual({});
  });

  it("disbands a guild whose last member deletes their account", () => {
    const s = setup();
    const v = s.accounts.get("victim")!;
    v.runCounter = 5;
    v.gold = 999_999;
    s.accounts.save(v);
    const guild = s.guilds.create({ accountId: "victim", name: "Nightfall", tag: "NGT" });

    expect(deleteVictim(s).guildDisbanded).toBe(true);
    expect(s.guildStore.get(guild.id)).toBeUndefined();
  });

  /**
   * The idempotency keys are the sharpest of these: left behind, an account
   * that reused this id would be handed THIS one's cached results instead of
   * doing the work.
   */
  it("clears the account's idempotency records and nobody else's", () => {
    const s = setup();
    s.idempotency.record("victim:summon:one", { ok: 1 });
    s.idempotency.record("victim:run:two", { ok: 2 });
    s.idempotency.record("other:summon:one", { ok: 3 });
    // A prefix that merely STARTS with the id must not be swept up with it.
    s.idempotency.record("victim2:summon:one", { ok: 4 });

    const res = deleteVictim(s);

    expect(res.idempotencyCleared).toBe(2);
    expect(s.idempotency.get("victim:summon:one")).toBeUndefined();
    expect(s.idempotency.get("other:summon:one")).toBeTruthy();
    expect(s.idempotency.get("victim2:summon:one")).toBeTruthy();
  });

  /**
   * Unlike village chat, a private conversation goes with the account: it was
   * said to one person, and nobody is left to answer it. The bystanders'
   * conversation with each other stays.
   */
  it("deletes the account's private conversations and nobody else's", () => {
    const s = setup();
    s.add("third");
    s.dm.add("victim", "other", "victim", "hi", NOW);
    s.dm.add("other", "victim", "other", "hello", NOW);
    s.dm.add("third", "victim", "third", "yo", NOW);
    s.dm.add("other", "third", "other", "between us", NOW);

    const res = deleteVictim(s);

    expect(res.dmConversationsCleared).toBe(2);
    expect(s.dm.messages("other", "victim")).toEqual([]);
    expect(s.dm.messages("third", "victim")).toEqual([]);
    expect(s.dm.partnersOf("other").map((p) => p.other)).toEqual(["third"]);
    expect(s.dm.messages("other", "third").map((m) => m.text)).toEqual(["between us"]);
  });

  /**
   * The anti-abuse traces are pseudonymous data about the account (hashed
   * addresses, a hashed device id, who it played). An account that asked to be
   * deleted leaves none of them behind, and a bystander's stay.
   */
  it("forgets the account's anti-abuse traces and nobody else's", () => {
    const s = setup();
    s.abuse.seen("victim", "203.0.113.5", "device-victim-0001");
    s.abuse.seen("other", "203.0.113.5", "device-other-00001");
    s.abuse.pvpResult({ kind: "ranked", a: "victim", b: "other", winner: "other" });
    expect(s.abuse.linkedAccounts("other").map((l) => l.accountId)).toEqual(["victim"]);

    const res = deleteVictim(s);

    expect(res.abuseRecordsCleared).toBeGreaterThanOrEqual(2);
    expect(s.abuseStore.traces.has("victim")).toBe(false);
    expect(s.abuseStore.pairs.size).toBe(0);
    expect(s.abuse.linkedAccounts("other")).toEqual([]);
    expect(s.abuseStore.traces.has("other")).toBe(true);
  });

  /**
   * The admin panel's activity log names what the account did and the names
   * it chose. A deleted account leaves none of it, and a bystander's stays.
   */
  it("forgets the account's activity log and nobody else's", () => {
    const s = setup();
    s.activity.record("victim", { kind: "name", what: "Name set", ok: true, detail: { name: "VictimName" } });
    s.activity.record("victim", { kind: "battle", what: "Auto run", ok: true });
    s.activity.tick("victim", NOW);
    s.activity.record("other", { kind: "battle", what: "Auto run", ok: true });

    const res = deleteVictim(s);

    expect(res.activityCleared).toBe(2);
    expect(s.activity.list("victim")).toEqual([]);
    expect(s.activity.actionTimes("victim")).toEqual([]);
    expect(JSON.stringify(s.activity.serialize())).not.toContain("victim");
    expect(JSON.stringify(s.activity.serialize())).not.toContain("VictimName");
    expect(s.activity.list("other")).toHaveLength(1);
  });

  /** The launch event's ladder keeps a name and points: a deleted account leaves neither. */
  it("forgets the account's event ladder row and nobody else's", () => {
    const s = setup();
    s.trial.adminStart({});
    s.trial.settle({ matchId: "m1", mode: "pvp", a: "victim", b: "other", winner: "victim", turns: 40, fightMs: 120_000, ownTurns: { victim: 20, other: 20 }, decidedBy: "battle", startedAt: NOW });
    s.trial.adminExclude("victim", true, "test", "admin");
    expect(s.trial.ladder().map((r) => r.accountId)).toEqual(["other"]);

    // a past event's paid ladder names the account too
    s.trialStore.history.push({ id: "old", name: "Old", startsAt: 0, endsAt: 1, on: true, finalizedAt: 1, final: [{ accountId: "victim", name: "victim", rank: 1, points: 9, gold: 1, premiumScrolls: 0 }] });

    const res = deleteVictim(s);

    expect(res.trialCleared).toBe(3);
    expect(JSON.stringify(s.trialStore.serialize())).not.toContain("victim");
    expect(s.trial.ladder().map((r) => r.accountId)).toEqual(["other"]);
  });

  it("drops replays, notifications and live sessions", () => {
    const s = setup();
    s.replays.record({
      id: "r1", accountId: "victim", kind: "manual", opponent: "slime",
      outcome: "win", turns: 3, createdAt: NOW,
      battle: { seed: "s", log: [] } as never,
    });
    s.notifications.push("victim", "info", "hello", NOW);
    s.notifications.push("other", "info", "hello", NOW);
    const token = s.sessions.create("victim");

    const res = deleteVictim(s);

    expect(res.replaysCleared).toBe(1);
    expect(res.notificationsCleared).toBe(1);
    expect(res.sessionsDropped).toBe(1);
    expect(s.replays.list("victim")).toEqual([]);
    expect(s.notifications.list("victim")).toEqual([]);
    expect(s.notifications.list("other")).toHaveLength(1);
    expect(s.sessions.resolve(token)).toBeUndefined();
  });

  it("hands the avatar file back so the caller can unlink it", () => {
    const s = setup();
    const a = s.accounts.get("victim")!;
    a.avatarFile = "victim-123.png";
    s.accounts.save(a);
    // The module owns no filesystem; reporting the name IS the whole contract,
    // and the route unlinks it exactly as `POST /admin/clear-avatar` does.
    expect(deleteVictim(s).avatarFile).toBe("victim-123.png");
  });
});

describe("pruneAccount — the shared path the abandoned-account pruner takes", () => {
  it("asks nothing: it purges an account that deletion would have refused", () => {
    const s = setup();
    s.bans.banAccount("victim");
    pruneAccount(s.deps, "victim");

    expect(s.accounts.get("victim")).toBeUndefined();
    // The ban row is keyed by an account id that no longer exists, and nothing
    // else would ever clear it.
    expect(s.bans.isAccountBanned("victim")).toBe(false);
  });

  it("is a no-op on an id that is already gone", () => {
    const s = setup();
    const res = pruneAccount(s.deps, "ghost");
    expect(res.accountId).toBe("ghost");
    expect(res.sessionsDropped).toBe(0);
    expect(res.avatarFile).toBeNull();
  });
});
