/**
 * The flush only re-serializes stores that report themselves dirty. That is a
 * 5.3MB-per-3s saving and a data-loss risk in the same change: a store that
 * mutates without calling `touch()` would never be written again.
 *
 * So the question these tests ask is not "is the flag set" — that is the
 * implementation — but "does a change to THIS store still survive a restart".
 * Each store is changed on its own, flushed, and loaded into a FRESH set of
 * store objects; the value has to come back. A value that comes back can only
 * have come off disk, because the readers are new instances that never saw the
 * write.
 *
 * The inverse is here too, in `sabotage`: the same round trip with the flag
 * forced to false right after the mutation. That is exactly the bug this design
 * risks, and the test asserts it loses the change — which is what makes the
 * positive tests above mean something. It then asserts the periodic audit
 * catches the same sabotage, which is the net that keeps a missed `touch()`
 * from being permanent.
 */
import { ReleasedNameStore } from "../../src/game/releasedNames";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Persistence, storeDirFor } from "../../src/server/persistence";
import {
  InMemoryAccountRepository,
  InMemoryBanStore,
  InMemoryGuildStore,
  InMemoryIdempotencyStore,
  InMemorySessionStore,
  TrackedStore,
  type Persistable,
} from "../../src/game/repository";
import { ChatStore } from "../../src/game/chat";
import { DmStore } from "../../src/game/dm";
import { NotificationStore } from "../../src/game/notify";
import { OfficialSceneStore } from "../../src/game/official-scene";
import { RedeemCodeStore } from "../../src/game/redeem";
import { ReportStore } from "../../src/game/report";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import { AbuseStore } from "../../src/game/abuse";
import { ActivityStore } from "../../src/game/activity";
import { TrialStore } from "../../src/game/trial";

const dir = mkdtempSync(join(tmpdir(), "hc-dirty-test-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let file = 0;
const nextFile = () => join(dir, `state-${file++}.json`);

/**
 * One store under test: how to build a fresh one, how to change it, and what to
 * read back. `read` returns a JSON-able value so a plain equality assertion can
 * say whether the change survived.
 */
interface Case {
  make: () => Persistable;
  change: (store: Persistable) => void;
  read: (store: Persistable) => unknown;
  /** The value `read` must return once the change has been through a restart. */
  expected: unknown;
}

function makeCase<T extends Persistable>(c: {
  make: () => T;
  change: (store: T) => void;
  read: (store: T) => unknown;
  expected: unknown;
}): Case {
  return c as unknown as Case;
}

/**
 * Shapes the persistence layer only ever moves as JSON. Built with a cast where
 * the real type drags in half the domain (a `GearInstance`, a `BattleResult`):
 * what is being proved here is that the store carried the bytes across a
 * reload, and every field the assertions read is set explicitly below.
 */
/**
 * Keyed by the name the store has in `state.json` — the same names world.ts
 * uses, checked against the real wiring in the last test in this file.
 */
const CASES: Record<string, Case> = {
  accounts: makeCase({
    make: () => new InMemoryAccountRepository(),
    change: (s) => s.save({ ...createAccount("a1", 0, DEFAULT_CONFIG), gold: 4321 }),
    read: (s) => s.get("a1")?.gold,
    expected: 4321,
  }),
  guilds: makeCase({
    make: () => new InMemoryGuildStore(),
    change: (s) =>
      s.save({
        id: "g1",
        name: "Iron Vanguard",
        tag: "IRN",
        leaderId: "a1",
        memberIds: ["a1"],
        createdAt: 0,
        lastWarAt: 0,
        elo: 1000,
      }),
    read: (s) => s.get("g1")?.name,
    expected: "Iron Vanguard",
  }),
  sessions: makeCase({
    // The token is random, so the fixed thing to assert on is the account it
    // resolves to — and the token has to be carried out of `change` to ask.
    make: () => new InMemorySessionStore(),
    change: (s) => {
      carriedToken = s.create("a1");
    },
    read: (s) => s.resolve(carriedToken),
    expected: "a1",
  }),
  bans: makeCase({
    make: () => new InMemoryBanStore(),
    change: (s) => s.banAccount("banned-account-1"),
    read: (s) => s.isAccountBanned("banned-account-1"),
    expected: true,
  }),
  notifications: makeCase({
    make: () => new NotificationStore(DEFAULT_CONFIG.notify.max),
    change: (s) => s.push("a1", "war-result", "Your guild won the war", 1),
    read: (s) => s.list("a1")[0]?.text,
    expected: "Your guild won the war",
  }),
  chat: makeCase({
    make: () => new ChatStore(DEFAULT_CONFIG.chat.max),
    change: (s) => s.add("village", "a1", "Player", "hello there", 1),
    read: (s) => s.list("village")[0]?.text,
    expected: "hello there",
  }),
  dm: makeCase({
    make: () => new DmStore(DEFAULT_CONFIG.dm.maxPerConversation),
    change: (s) => s.add("a1", "a2", "Player", "just between us", 1),
    read: (s) => s.messages("a2", "a1")[0]?.text,
    expected: "just between us",
  }),
  reports: makeCase({
    make: () => new ReportStore(DEFAULT_CONFIG.reports.max),
    change: (s) => s.add("a1", "t1", "inappropriate-profile", 1),
    read: (s) => s.forTarget("t1").length,
    expected: 1,
  }),
  redeemCodes: makeCase({
    make: () => new RedeemCodeStore(),
    change: (s) => s.add("LAUNCHDAY", { gold: 500 }, {}, 1),
    read: (s) => s.get("LAUNCHDAY")?.reward,
    expected: { gold: 500 },
  }),
  releasedNames: makeCase({
    make: () => new ReleasedNameStore(() => 0, 1000),
    change: (s) => s.hold("Valkyrie"),
    read: (s) => s.isHeld("valkyrie"),
    expected: true,
  }),
  officialScenes: makeCase({
    make: () => new OfficialSceneStore(),
    change: (s) => s.set("forest-glade-1", { bg: "glade.png" }),
    read: (s) => s.get("forest-glade-1"),
    expected: { bg: "glade.png" },
  }),
  // The anti-abuse review's memory (abuse.ts): lose it and every link and
  // mark starts over at each restart.
  abuse: makeCase({
    make: () => new AbuseStore(),
    change: (s) => {
      s.trace("a1").addrs.push({ h: "hash-of-an-address", first: 1, last: 1 });
      s.changed();
    },
    read: (s) => s.traces.get("a1")?.addrs[0]?.h,
    expected: "hash-of-an-address",
  }),
  // What an account did, for the admin panel: lose it and a moderator reads
  // an empty history for a player who was busy.
  activity: makeCase({
    make: () => new ActivityStore(),
    change: (s) => s.record("a1", { kind: "purchase", what: "Daily Shop buy", ok: true, detail: { offerId: "offer-xyz" } }),
    read: (s) => s.list("a1")[0]?.detail?.offerId,
    expected: "offer-xyz",
  }),
  // The launch event: lose it and the ladder, the exclusions and whether the
  // final ladder was already paid are gone - a restart would pay it again.
  trial: makeCase({
    make: () => new TrialStore(),
    change: (s) => {
      s.event = { id: "trial-x", name: "Trial", startsAt: 1, endsAt: 2, on: true, finalizedAt: 3 };
      s.changed();
    },
    read: (s) => s.event?.finalizedAt,
    expected: 3,
  }),
};

/** Set by the sessions case, which cannot assert on a random token otherwise. */
let carriedToken = "";

/**
 * Change one store, flush, and read the result back through brand-new store
 * objects. `sabotage` forces the dirty flag off straight after the change —
 * the false negative this whole design has to survive.
 */
function roundTrip(name: string, opts: { sabotage?: boolean; auditIntervalMs?: number; flushes?: number } = {}) {
  const path = nextFile();
  const write: Record<string, Persistable> = {};
  for (const [key, c] of Object.entries(CASES)) write[key] = c.make();
  // Ten minutes by default, which no test here ever reaches: the audit would
  // otherwise re-serialize everything on every flush and the round trips below
  // would pass whatever the dirty flags said. They are meant to depend on them.
  const p = new Persistence(write, { file: path, auditIntervalMs: opts.auditIntervalMs ?? 600_000 });
  // The first flush establishes the baseline, exactly as a booted server does.
  p.flush();

  const target = write[name]!;
  CASES[name]!.change(target);
  if (opts.sabotage) (target as unknown as TrackedStore).markClean();
  for (let i = 0; i < (opts.flushes ?? 1); i++) p.flush();

  const read: Record<string, Persistable> = {};
  for (const [key, c] of Object.entries(CASES)) read[key] = c.make();
  new Persistence(read, { file: path }).load();
  return CASES[name]!.read(read[name]!);
}

describe("every store survives a restart on its own", () => {
  for (const [name, c] of Object.entries(CASES)) {
    it(`${name}: a change made alone is on disk after a reload`, () => {
      expect(roundTrip(name)).toEqual(c.expected);
    });
  }
});

describe("the dirty flag is the thing being trusted", () => {
  // The inverse test the positive ones depend on. Forcing the flag to false is
  // precisely what a forgotten `touch()` does, and with the audit switched off
  // (a 10-minute interval never reached in a single flush) the change is gone.
  for (const name of ["accounts", "chat", "guilds"]) {
    it(`${name}: a change with the flag forced clean is LOST`, () => {
      expect(roundTrip(name, { sabotage: true })).not.toEqual(CASES[name]!.expected);
    });
  }

  // …and the net under it. The same sabotage, with the audit reached: the full
  // pass ignores the flags, finds the bytes have moved, and writes them.
  for (const name of ["accounts", "chat", "guilds"]) {
    it(`${name}: the audit rescues the same sabotaged change`, () => {
      expect(roundTrip(name, { sabotage: true, auditIntervalMs: 0 })).toEqual(CASES[name]!.expected);
    });
  }

  it("names the store that lied, so a missing touch() is findable", () => {
    const errors: string[] = [];
    const spy = console.error;
    console.error = (...args: unknown[]) => void errors.push(args.join(" "));
    try {
      roundTrip("chat", { sabotage: true, auditIntervalMs: 0 });
    } finally {
      console.error = spy;
    }
    expect(errors.join("\n")).toContain("chat");
    expect(errors.join("\n")).toContain("touch()");
  });
});

describe("the combined document a backup is taken in", () => {
  it("byte-identical to JSON.stringify over the same snapshot", () => {
    // State is one file per store now, but a backup is still the single
    // combined document, and a restore is still dropping that document back as
    // state.json. Both halves depend on this being the same bytes JSON.stringify
    // would have produced over the same object.
    const path = nextFile();
    const stores: Record<string, Persistable> = {};
    for (const [key, c] of Object.entries(CASES)) stores[key] = c.make();
    for (const [key, c] of Object.entries(CASES)) c.change(stores[key]!);
    const p = new Persistence(stores, { file: path });
    p.flush();

    const expected: Record<string, unknown> = {};
    for (const [key, store] of Object.entries(stores)) expected[key] = store.serialize();
    expect(p.diskSnapshotJson()).toBe(JSON.stringify(expected));
  });

  it("survives the whole backup -> restore -> migrate round trip", () => {
    // The reason the assertion above matters, done end to end: take the
    // document a backup would hold, put it somewhere fresh as state.json the
    // way docs/RESTORE.md says to, and boot. Every store has to come back.
    const source = nextFile();
    const writeStores: Record<string, Persistable> = {};
    for (const [key, c] of Object.entries(CASES)) writeStores[key] = c.make();
    for (const [key, c] of Object.entries(CASES)) c.change(writeStores[key]!);
    const p = new Persistence(writeStores, { file: source });
    p.flush();

    const restored = nextFile();
    writeFileSync(restored, p.diskSnapshotJson());
    const readStores: Record<string, Persistable> = {};
    for (const [key, c] of Object.entries(CASES)) readStores[key] = c.make();
    expect(new Persistence(readStores, { file: restored }).load()).toBe(true);
    for (const [key, c] of Object.entries(CASES)) {
      expect(c.read(readStores[key]!), key).toEqual(c.expected);
    }
  });

  it("a clean flush writes nothing at all", () => {
    // Deleting the files and flushing again is the assertion: a clean flush
    // that wrote anything would put them back. Comparing contents would not
    // catch a rewrite, and comparing mtimes depends on the filesystem's clock.
    const path = nextFile();
    const stores: Record<string, Persistable> = {};
    for (const [key, c] of Object.entries(CASES)) stores[key] = c.make();
    const p = new Persistence(stores, { file: path });
    p.flush();
    const storeDir = storeDirFor(path);
    expect(readdirSync(storeDir).length).toBe(Object.keys(CASES).length);

    rmSync(storeDir, { recursive: true, force: true });
    p.flush();
    p.flush();
    expect(existsSync(storeDir), "a clean flush must not write").toBe(false);
  });
});

describe("a store with no dirty tracking at all", () => {
  it("is written every flush, exactly as before this existed", () => {
    // The fallback that makes forgetting to opt in safe rather than lossy: a
    // plain `{serialize, hydrate}` has no flag to consult, so it is always
    // re-serialized. This one changes underneath the flush with no method call.
    let value = 1;
    const plain: Persistable = {
      serialize: () => ({ value }),
      hydrate: () => {},
    };
    const path = nextFile();
    const p = new Persistence({ plain }, { file: path, auditIntervalMs: 600_000 });
    p.flush();
    value = 2;
    p.flush();
    const written = readFileSync(join(storeDirFor(path), "plain.json"), "utf8");
    expect(JSON.parse(written).value).toBe(2);
  });
});

/**
 * The origin check. The cases above are a hand-written list, and a hand-written
 * list is exactly the thing that keeps passing after somebody adds a store to
 * world.ts — so it is compared against the real wiring rather than trusted.
 * DATA_DIR is pointed at a throwaway directory first, the way reset.test.ts
 * does, because importing world.ts boots the module and its persistence.
 */
describe("the real snapshot wiring", () => {
  let stores: Record<string, unknown>;
  beforeAll(async () => {
    process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "hc-dirty-world-"));
    stores = (await import("../../src/server/world")).SNAPSHOT_STORES;
  });

  it("has a case in this file for every store it persists", () => {
    expect(Object.keys(stores).sort()).toEqual(Object.keys(CASES).sort());
  });

  it("has a dirty flag on every store it persists", () => {
    const untracked = Object.entries(stores)
      .filter(([, s]) => !(s instanceof TrackedStore))
      .map(([name]) => name);
    expect(untracked).toEqual([]);
  });
});
