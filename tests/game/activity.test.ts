/**
 * The activity log the admin panel reads (src/game/activity.ts): what it keeps
 * of an entry, how long, how much, and what never reaches the snapshot.
 */
import { describe, it, expect } from "vitest";
import { ActivityStore, cleanDetail } from "../../src/game/activity";

const DAY = 24 * 3_600_000;

function store(now = { t: 1_000_000_000 }, opts = { maxPerAccount: 5, retentionMs: 30 * DAY, maxTicks: 4 }) {
  return { s: new ActivityStore(opts, () => now.t), now };
}

describe("ActivityStore", () => {
  it("keeps the newest maxPerAccount entries per account, newest first", () => {
    const { s, now } = store();
    for (let i = 0; i < 8; i++) {
      now.t += 1000;
      s.record("a", { kind: "battle", what: `fight ${i}`, ok: true });
    }
    s.record("b", { kind: "battle", what: "other", ok: true });
    expect(s.list("a").map((e) => e.what)).toEqual(["fight 7", "fight 6", "fight 5", "fight 4", "fight 3"]);
    expect(s.list("b")).toHaveLength(1);
    expect(s.lastAt("a")).toBe(now.t);
  });

  it("records an entry with a ref once (a retried settle)", () => {
    const { s } = store();
    expect(s.record("a", { kind: "battle", what: "Manual battle", ok: true, ref: "manual:1" })).toBe(true);
    expect(s.record("a", { kind: "battle", what: "Manual battle", ok: true, ref: "manual:1" })).toBe(false);
    expect(s.record("b", { kind: "battle", what: "Manual battle", ok: true, ref: "manual:1" })).toBe(true);
    expect(s.list("a")).toHaveLength(1);
  });

  it("keeps only scalars of a detail, and cuts long strings", () => {
    const { s } = store();
    s.record("a", { kind: "name", what: "Name set", ok: true, detail: { name: "x".repeat(200), deep: { a: 1 }, list: [1], n: 3, nan: Number.NaN, f: false, z: null } });
    const d = s.list("a")[0]!.detail!;
    expect(d).toEqual({ name: "x".repeat(64), n: 3, f: false, z: null });
    expect(cleanDetail({ only: { obj: 1 } })).toBeUndefined();
  });

  it("drops entries past the retention, and the account with its last one", () => {
    const { s, now } = store();
    s.record("old", { kind: "battle", what: "long ago", ok: true });
    now.t += 20 * DAY;
    s.record("a", { kind: "battle", what: "keep", ok: true });
    now.t += 11 * DAY;
    expect(s.prune()).toBe(1);
    expect(s.list("old")).toEqual([]);
    expect(s.list("a").map((e) => e.what)).toEqual(["keep"]);
    expect(Object.keys((s.serialize() as { accounts: object }).accounts)).toEqual(["a"]);
  });

  it("survives a snapshot; the battle-action times do not go into it", () => {
    const { s, now } = store();
    s.record("a", { kind: "purchase", what: "Daily Shop buy", ok: false, status: 400, detail: { offerId: "o-9" } });
    s.tick("a", now.t);
    s.tick("a", now.t + 900);
    const saved = JSON.parse(JSON.stringify(s.serialize()));
    expect(JSON.stringify(saved)).not.toContain(String(now.t + 900));
    const back = new ActivityStore();
    back.hydrate(saved);
    expect(back.list("a")).toEqual(s.list("a"));
    expect(back.actionTimes("a")).toEqual([]);
    expect(back.isDirty()).toBe(false);
  });

  it("a snapshot without the store (written before it existed) loads empty", () => {
    const s = new ActivityStore();
    s.hydrate(undefined);
    expect(s.list("a")).toEqual([]);
    s.hydrate({ v: 1, accounts: { a: "not a list" } });
    expect(s.list("a")).toEqual([]);
  });

  it("keeps the newest maxTicks action times, and forgets them with the account", () => {
    const { s } = store();
    for (let i = 1; i <= 6; i++) s.tick("a", i);
    expect(s.actionTimes("a")).toEqual([3, 4, 5, 6]);
    s.record("a", { kind: "battle", what: "x", ok: true });
    expect(s.forget("a")).toBe(1);
    expect(s.actionTimes("a")).toEqual([]);
    expect(s.list("a")).toEqual([]);
  });

  it("marks itself dirty on every change the snapshot would see", () => {
    const { s } = store();
    s.markClean();
    s.tick("a");
    expect(s.isDirty()).toBe(false); // ticks are memory only
    s.record("a", { kind: "battle", what: "x", ok: true });
    expect(s.isDirty()).toBe(true);
    s.markClean();
    s.forget("a");
    expect(s.isDirty()).toBe(true);
  });
});
