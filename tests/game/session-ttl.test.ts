/**
 * Session lifetime.
 *
 * Sessions used to be a `Map<token, accountId>` with no expiry and no caller
 * for `drop()`: a token in localStorage was valid forever, a leaked one could
 * not be revoked, and `count()` — which feeds the landing page's "live
 * players" — only ever grew.
 *
 * The TTL is SLIDING on purpose, and these tests pin that rather than just
 * "old sessions die": a guest account is reachable only through its token, so
 * an absolute expiry would delete an unclaimed player's account on a timer.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  InMemorySessionStore,
  SESSION_ACTIVE_WINDOW_MS,
  SESSION_TTL_MS,
} from "../../src/game/repository";

/** A session store on a clock the test drives. */
function store(start = 1_700_000_000_000) {
  let now = start;
  const s = new InMemorySessionStore(() => now);
  return { s, advance: (ms: number) => { now += ms; }, at: () => now };
}

describe("expiry", () => {
  it("a session past the TTL stops resolving", () => {
    const { s, advance } = store();
    const token = s.create("guest:1");
    advance(SESSION_TTL_MS + 1);
    expect(s.resolve(token)).toBeUndefined();
  });

  it("is SLIDING — using it keeps it alive indefinitely", () => {
    const { s, advance } = store();
    const token = s.create("guest:1");
    // Someone who plays once a week for a year is never signed out. With an
    // absolute expiry this loop would fail on the 5th pass, and for a guest
    // that means losing the account outright.
    for (let week = 0; week < 52; week++) {
      advance(7 * 24 * 60 * 60 * 1000);
      expect(s.resolve(token)).toBe("guest:1");
    }
  });

  it("an expired token is not merely rejected, it is removed", () => {
    const { s, advance } = store();
    s.create("guest:1");
    advance(SESSION_TTL_MS + 1);
    // Otherwise the map grows forever with dead entries, which is half the
    // reason count() was wrong.
    expect(s.count()).toBe(0);
  });

  it("prune drops only what is actually expired", () => {
    const { s, advance } = store();
    const old = s.create("guest:old");
    advance(SESSION_TTL_MS - 1000);
    const fresh = s.create("guest:fresh");
    advance(2000); // `old` is now past the TTL, `fresh` is not
    expect(s.prune()).toBe(1);
    expect(s.resolve(old)).toBeUndefined();
    expect(s.resolve(fresh)).toBe("guest:fresh");
  });
});

describe("logout", () => {
  it("drop revokes one token and leaves the account's others alone", () => {
    const { s } = store();
    const phone = s.create("guest:1");
    const laptop = s.create("guest:1");
    s.drop(phone);
    expect(s.resolve(phone)).toBeUndefined();
    expect(s.resolve(laptop)).toBe("guest:1"); // signing out here is not signing out everywhere
  });
});

describe('"live players" is a real number now', () => {
  it("counts who is HERE, not everyone with a valid session", () => {
    const { s, advance } = store();
    s.create("guest:yesterday");
    advance(24 * 60 * 60 * 1000);
    s.create("guest:now");

    // Both sessions are valid — the TTL is a month.
    expect(s.count()).toBe(2);
    // But only one of them is live, which is what the landing page claims.
    expect(s.countActive(SESSION_ACTIVE_WINDOW_MS)).toBe(1);
  });

  it("goes DOWN again — the property the old count() could never have", () => {
    const { s, advance } = store();
    s.create("guest:1");
    expect(s.countActive(SESSION_ACTIVE_WINDOW_MS)).toBe(1);
    advance(SESSION_ACTIVE_WINDOW_MS + 1);
    expect(s.countActive(SESSION_ACTIVE_WINDOW_MS)).toBe(0);
    expect(s.count()).toBe(1); // still signed in, just not here
  });

  it("a resolve counts as being here", () => {
    const { s, advance } = store();
    const token = s.create("guest:1");
    advance(SESSION_ACTIVE_WINDOW_MS + 1);
    expect(s.countActive(SESSION_ACTIVE_WINDOW_MS)).toBe(0);
    s.resolve(token); // one request from the client
    expect(s.countActive(SESSION_ACTIVE_WINDOW_MS)).toBe(1);
  });
});

describe("snapshots", () => {
  it("keeps a session's real age across a restart", () => {
    const { s, advance, at } = store();
    const token = s.create("guest:1");
    advance(SESSION_TTL_MS - 1000);

    let now = at();
    const restored = new InMemorySessionStore(() => now);
    restored.hydrate(JSON.parse(JSON.stringify(s.serialize())));
    expect(restored.resolve(token)).toBe("guest:1");

    // ...and it is genuinely the ORIGINAL age, not reset by the restart —
    // otherwise a nightly deploy would make every session immortal.
    now += 2000;
    expect(new InMemorySessionStore(() => now).count()).toBe(0);
    const stale = new InMemorySessionStore(() => now);
    stale.hydrate(JSON.parse(JSON.stringify(s.serialize())));
    expect(stale.resolve(token)).toBeUndefined();
  });

  it("a row with no timestamp is treated as seen now, not as expired", () => {
    // An older snapshot shape: [key, accountId] with no timestamp. Reading the
    // missing value as 0 would sign every player out on the deploy that ships
    // it.
    const { s } = store();
    s.hydrate([[createHash("sha256").update("tok").digest("hex"), "guest:1"]]);
    expect(s.resolve("tok")).toBe("guest:1");
  });

  it("a snapshot written before tokens were hashed no longer resolves", () => {
    // Those rows hold the token itself. They cannot be converted - the point is
    // that the server no longer knows any token - so the sessions in them end.
    // They expire on their own and the player signs in again.
    const { s } = store();
    s.hydrate([["tok", "guest:1", Date.now()]]);
    expect(s.resolve("tok")).toBeUndefined();
  });
});
