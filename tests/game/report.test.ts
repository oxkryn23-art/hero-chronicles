import { describe, expect, it } from "vitest";

import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { ReportService, ReportStore, type FlaggedAccount } from "../../src/game/report";
import { RunError } from "../../src/game/types";

function setup(overrides: Partial<typeof DEFAULT_CONFIG.reports> = {}) {
  const config = { ...DEFAULT_CONFIG, reports: { ...DEFAULT_CONFIG.reports, ...overrides } };
  const accounts = new InMemoryAccountRepository();
  const bans = new InMemoryBanStore();
  const store = new ReportStore(config.reports.max);
  let now = 1_000_000;
  const clock = { now: () => now };
  const flagged: FlaggedAccount[] = [];

  for (const id of ["a", "b", "c", "d", "target"]) {
    const acc = createAccount(id, now, config);
    acc.name = `Name-${id}`;
    accounts.save(acc);
  }

  const reports = new ReportService({
    accounts, bans, store, clock, config,
    sink: { flagged: (e) => flagged.push(e) },
  });
  return { reports, store, accounts, bans, config, flagged, setNow: (t: number) => (now = t), nowRef: () => now };
}

const CAT = "inappropriate-profile";

describe("ReportService", () => {
  it("records a report and counts it", () => {
    const { reports } = setup();
    const res = reports.submit({ reporterId: "a", targetId: "target", category: CAT });
    expect(res).toEqual({ reports: 1, flagged: false });
  });

  it("refuses a self-report", () => {
    const { reports } = setup();
    expect(() => reports.submit({ reporterId: "a", targetId: "a", category: CAT }))
      .toThrowError(expect.objectContaining({ code: "REPORT_SELF" }) as unknown as RunError);
  });

  it("refuses an unknown category", () => {
    const { reports } = setup();
    expect(() => reports.submit({ reporterId: "a", targetId: "target", category: "not-a-category" }))
      .toThrowError(expect.objectContaining({ code: "REPORT_UNKNOWN_CATEGORY" }) as unknown as RunError);
  });

  it("refuses an unknown target", () => {
    const { reports } = setup();
    expect(() => reports.submit({ reporterId: "a", targetId: "nobody", category: CAT }))
      .toThrowError(expect.objectContaining({ code: "UNKNOWN_ACCOUNT" }) as unknown as RunError);
  });

  it("counts one report per reporter — a second from the SAME reporter is rejected", () => {
    const { reports } = setup();
    reports.submit({ reporterId: "a", targetId: "target", category: CAT });
    expect(() => reports.submit({ reporterId: "a", targetId: "target", category: CAT }))
      .toThrowError(expect.objectContaining({ code: "REPORT_DUPLICATE" }) as unknown as RunError);
    // ...so one griefer can never inflate the count on their own.
    expect(reports.listCases()[0]?.reporters).toBe(1);
  });

  it("refuses a banned reporter", () => {
    const { reports, bans } = setup();
    bans.banAccount("a");
    expect(() => reports.submit({ reporterId: "a", targetId: "target", category: CAT }))
      .toThrowError(expect.objectContaining({ code: "BANNED" }) as unknown as RunError);
  });

  it("rate-limits one reporter per rolling day", () => {
    const { reports } = setup({ maxPerReporterPerDay: 2 });
    reports.submit({ reporterId: "a", targetId: "b", category: CAT });
    reports.submit({ reporterId: "a", targetId: "c", category: CAT });
    expect(() => reports.submit({ reporterId: "a", targetId: "d", category: CAT }))
      .toThrowError(expect.objectContaining({ code: "REPORT_RATE_LIMITED" }) as unknown as RunError);
  });

  it("lets the reporter file again once the day window has rolled past", () => {
    const { reports, setNow, nowRef } = setup({ maxPerReporterPerDay: 1 });
    reports.submit({ reporterId: "a", targetId: "b", category: CAT });
    setNow(nowRef() + 25 * 60 * 60 * 1000);
    expect(() => reports.submit({ reporterId: "a", targetId: "c", category: CAT })).not.toThrow();
  });

  it("writes the target to the sink exactly once, when it crosses the threshold", () => {
    const { reports, flagged } = setup({ flagThreshold: 3 });
    expect(reports.submit({ reporterId: "a", targetId: "target", category: CAT }).flagged).toBe(false);
    expect(reports.submit({ reporterId: "b", targetId: "target", category: CAT }).flagged).toBe(false);
    expect(flagged).toHaveLength(0);

    const third = reports.submit({ reporterId: "c", targetId: "target", category: CAT });
    expect(third).toEqual({ reports: 3, flagged: true });
    expect(flagged).toHaveLength(1);
    expect(flagged[0]).toMatchObject({ accountId: "target", name: "Name-target", reporters: 3 });
    expect(flagged[0]?.byCategory).toEqual({ [CAT]: 3 });

    // a 4th report still counts, but must NOT re-write the review line
    const fourth = reports.submit({ reporterId: "d", targetId: "target", category: CAT });
    expect(fourth).toEqual({ reports: 4, flagged: false });
    expect(flagged).toHaveLength(1);
  });

  it("never punishes the target — reporting changes nothing on their account", () => {
    const { reports, accounts } = setup({ flagThreshold: 1 });
    const before = JSON.stringify(accounts.get("target"));
    reports.submit({ reporterId: "a", targetId: "target", category: CAT });
    expect(JSON.stringify(accounts.get("target"))).toBe(before);
  });

  it("lists open cases, most-reported first", () => {
    const { reports } = setup({ flagThreshold: 99 });
    reports.submit({ reporterId: "a", targetId: "target", category: CAT });
    reports.submit({ reporterId: "b", targetId: "target", category: CAT });
    reports.submit({ reporterId: "a", targetId: "c", category: CAT });
    const list = reports.listCases();
    expect(list.map((r) => [r.targetId, r.reporters])).toEqual([["target", 2], ["c", 1]]);
  });

  it("survives a serialize/hydrate round trip (pairs + cases + flag state)", () => {
    const { store } = setup({ flagThreshold: 2 });
    store.add("a", "target", CAT, 1);
    store.add("b", "target", CAT, 2);
    const kase = store.getCaseFor("target", CAT)!;
    store.markFlagged(kase, 2);

    const fresh = new ReportStore(500);
    fresh.hydrate(store.serialize());
    expect(fresh.forTarget("target")).toHaveLength(2);
    expect(fresh.has("a", "target", CAT)).toBe(true);
    expect(fresh.has("c", "target", CAT)).toBe(false);
    // already flagged before the restart -> must not be re-announced
    expect(fresh.markFlagged(fresh.getCaseFor("target", CAT)!, 3)).toBe(false);
  });

  it("works with no sink at all (the threshold is simply not written anywhere)", () => {
    const config = { ...DEFAULT_CONFIG, reports: { ...DEFAULT_CONFIG.reports, flagThreshold: 1 } };
    const accounts = new InMemoryAccountRepository();
    for (const id of ["a", "target"]) accounts.save(createAccount(id, 0, config));
    const reports = new ReportService({
      accounts, bans: new InMemoryBanStore(), store: new ReportStore(10),
      clock: { now: () => 5 }, config,
    });
    expect(reports.submit({ reporterId: "a", targetId: "target", category: CAT }).flagged).toBe(true);
  });
});
