/**
 * `InMemoryAccountRepository.delete` and `SessionStore.hasLiveSession`.
 *
 * Both exist for the account pruner and had no direct test file at all — the
 * repository was only ever exercised through whatever happened to use it.
 */
import { describe, it, expect } from "vitest";
import {
  InMemoryAccountRepository,
  InMemorySessionStore,
  SESSION_TTL_MS,
} from "../../src/game/repository";
import { createAccount, DEFAULT_CONFIG, referenceTeam } from "../../src/game/config";
import type { Account } from "../../src/game/types";

const NOW = 1_700_000_000_000;
const mk = (id: string) => createAccount(id, NOW, DEFAULT_CONFIG, referenceTeam(), id);

describe("InMemoryAccountRepository.delete", () => {
  it("removes the account and reports whether one was there", () => {
    const repo = new InMemoryAccountRepository();
    repo.save(mk("a"));
    expect(repo.delete("a")).toBe(true);
    expect(repo.get("a")).toBeUndefined();
    expect(repo.delete("a")).toBe(false);
  });

  it("stops resolving the deleted account's public code", () => {
    const repo = new InMemoryAccountRepository();
    const a = mk("a");
    repo.save(a);
    expect(repo.findByPublicCode(a.publicCode!)?.id).toBe("a");
    repo.delete("a");
    expect(repo.findByPublicCode(a.publicCode!)).toBeUndefined();
  });

  it("frees the code from the uniqueness index, not just from the lookup", () => {
    // Reaching into the private index on purpose. The public API CANNOT see
    // this: findByPublicCode resolves the id and then get()s it, so a stale row
    // pointing at a deleted account already returns undefined either way. The
    // only consequence of leaving it behind is the index growing by a row per
    // deleted account for the lifetime of the process, and burning that code —
    // the same leak this slice fixes in RateLimiter.hits. Asserting it through
    // the public API would be a test that cannot fail.
    const repo = new InMemoryAccountRepository();
    const a = mk("a");
    repo.save(a);
    const byCode = (repo as unknown as { byCode: Map<string, string> }).byCode;
    expect(byCode.size).toBe(1);
    repo.delete("a");
    expect(byCode.size).toBe(0);
  });

  it("leaves every other account untouched", () => {
    const repo = new InMemoryAccountRepository();
    repo.save(mk("a"));
    repo.save(mk("b"));
    repo.delete("a");
    expect(repo.list().map((x) => x.id)).toEqual(["b"]);
  });
});

describe("InMemoryAccountRepository.hydrate backfills createdAt", () => {
  it("reads a snapshot with no createdAt as NOW, not as the epoch", () => {
    // The deploy-safety property: reading a missing stamp as 0 would make every
    // pre-existing account instantly old enough to prune.
    const repo = new InMemoryAccountRepository();
    const legacy = mk("old") as Account & { createdAt?: number };
    delete legacy.createdAt;
    const before = Date.now();
    repo.hydrate([legacy]);
    const got = repo.get("old")!.createdAt!;
    expect(got).toBeGreaterThanOrEqual(before);
    expect(got).toBeLessThanOrEqual(Date.now());
  });

  it("does not overwrite a createdAt that is already there", () => {
    const repo = new InMemoryAccountRepository();
    const a = mk("a");
    a.createdAt = 12345;
    repo.hydrate([a]);
    expect(repo.get("a")!.createdAt).toBe(12345);
  });
});

describe("InMemorySessionStore.hasLiveSession", () => {
  it("is false for an account with no session at all", () => {
    const s = new InMemorySessionStore(() => NOW);
    expect(s.hasLiveSession("a")).toBe(false);
  });

  it("is true while the account holds an unexpired token", () => {
    const s = new InMemorySessionStore(() => NOW);
    s.create("a");
    expect(s.hasLiveSession("a")).toBe(true);
    expect(s.hasLiveSession("b")).toBe(false);
  });

  it("re-checks expiry itself rather than trusting the map's contents", () => {
    // The record is still in the map (nothing pruned it), so a presence-only
    // check would wrongly report an abandoned account as online.
    let now = NOW;
    const s = new InMemorySessionStore(() => now);
    s.create("a");
    now = NOW + SESSION_TTL_MS + 1;
    expect(s.hasLiveSession("a")).toBe(false);
  });

  it("does not mutate — unlike dropByAccount, which is why it exists", () => {
    const s = new InMemorySessionStore(() => NOW);
    const token = s.create("a");
    s.hasLiveSession("a");
    expect(s.resolve(token)).toBe("a");
  });
});

/**
 * `list()` clones, `project()` does not — and the difference is the whole point
 * of having both.
 *
 * `list()` hands out a deep clone because callers like `pruneAccount` mutate
 * what they get and save it back; taking that away would let one caller's edit
 * appear in the store without a save. `project()` exists for the callers that
 * read a few scalars and build their own row, where that clone was the entire
 * cost of the request: measured at 8,001 accounts, /api/stats went 7.34ms ->
 * 1.19ms and /api/leaderboard/players 6.75ms -> 0.95ms against a ~0.5ms
 * baseline.
 */
describe("reading every account", () => {
  const NOW_R = 1_000_000;
  function stocked(n: number) {
    const repo = new InMemoryAccountRepository();
    for (let i = 0; i < n; i++) {
      const a = createAccount(`a${i}`, NOW_R, DEFAULT_CONFIG, referenceTeam(), `Player ${i}`);
      a.playerLevel = i + 1;
      repo.save(a);
    }
    return repo;
  }

  it("list() still deep-clones, so a caller can mutate what it gets", () => {
    // The invariant the mutating callers depend on. Asserted on a NESTED value,
    // because a shallow copy would pass a top-level check and still alias this.
    const repo = stocked(2);
    const [first] = repo.list();
    first!.gold = 999_999;
    first!.heroes[0]!.level = 77;
    first!.friends.push("nobody");

    const stored = repo.get("a0")!;
    expect(stored.gold).not.toBe(999_999);
    expect(stored.heroes[0]!.level).not.toBe(77);
    expect(stored.friends).toEqual([]);
  });

  it("project() sees every account and returns what the caller built", () => {
    const repo = stocked(3);
    expect(repo.project((a) => a.name).sort()).toEqual(["Player 0", "Player 1", "Player 2"]);
    expect(repo.project((a) => a.playerLevel).reduce((x, y) => x + y, 0)).toBe(6);
  });

  it("project() hands out a VIEW, not a copy — which is why its callers must not keep it", () => {
    // Said out loud in a test rather than only in a comment: what comes back is
    // the stored object. That is the saving, and it is also the hazard, so the
    // contract is that a projection returns a value it built itself.
    const repo = stocked(1);
    const [seen] = repo.project((a) => a);
    expect(seen, "the same object, not a clone of it").toBe(
      repo.project((a) => a)[0],
    );
  });

  it("peek() reads one account without cloning it, and answers for an unknown id", () => {
    const repo = stocked(2);
    expect(repo.peek("a1", (a) => a.playerLevel)).toBe(2);
    expect(repo.peek("nobody", (a) => a.playerLevel)).toBeUndefined();
  });
});
