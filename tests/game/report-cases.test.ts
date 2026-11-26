/**
 * The review queue: one case per (target, category), open/resolved, and what
 * eviction is allowed to touch.
 *
 * Three things here are load-bearing and each replaces something that was
 * actively wrong before:
 *  - a case REOPENS by itself. The old `flaggedOnce` set marked an account
 *    once per lifetime, so a repeat offender was announced exactly never.
 *  - the flag threshold counts DISTINCT reporters per case. Rows and people
 *    stopped being the same number the moment one person could file under
 *    several categories.
 *  - eviction may never drop an outstanding report. It used to take the oldest
 *    rows unconditionally, which would quietly lower a live case's count.
 */
import { describe, it, expect } from "vitest";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import { ReportService, ReportStore, RESOLVED_RETENTION_MS, type FlaggedAccount } from "../../src/game/report";
import { RunError } from "../../src/game/types";

const NOW = 1_700_000_000_000;

function setup(overrides: Partial<typeof DEFAULT_CONFIG.reports> = {}) {
  const config = { ...DEFAULT_CONFIG, reports: { ...DEFAULT_CONFIG.reports, ...overrides } };
  const accounts = new InMemoryAccountRepository();
  for (const id of ["a", "b", "c", "d", "target"]) accounts.save(createAccount(id, NOW, config, undefined, id));
  const bans = new InMemoryBanStore();
  const store = new ReportStore(config.reports.max);
  let now = NOW;
  const flagged: FlaggedAccount[] = [];
  const reports = new ReportService({
    accounts, bans, store, config,
    clock: { now: () => now },
    sink: { flagged: (e) => flagged.push(e) },
  });
  return { reports, store, accounts, config, flagged, setNow: (t: number) => (now = t) };
}

const file = (r: ReturnType<typeof setup>["reports"], who: string, cat = "inappropriate-profile") =>
  r.submit({ reporterId: who, targetId: "target", category: cat });

describe("cases are per (target, category)", () => {
  it("two categories against one account are two separate cases", () => {
    const { reports } = setup({ flagThreshold: 99 });
    file(reports, "a", "inappropriate-profile");
    file(reports, "a", "chat-abuse");
    const cases = reports.listCases();
    expect(cases).toHaveLength(2);
    expect(cases.every((c) => c.targetId === "target")).toBe(true);
    expect(new Set(cases.map((c) => c.category)).size).toBe(2);
  });

  it("resolving one leaves the other open -- that is the whole reason for the split", () => {
    const { reports } = setup({ flagThreshold: 99 });
    file(reports, "a", "inappropriate-profile");
    file(reports, "a", "chat-abuse");
    const profile = reports.listCases().find((c) => c.category === "inappropriate-profile")!;
    reports.resolve({ caseId: profile.id, by: "op", note: "picture is fine" });
    const open = reports.listCases();
    expect(open).toHaveLength(1);
    expect(open[0]!.category).toBe("chat-abuse");
  });

  it("counts DISTINCT reporters per case, not rows", () => {
    // Reachable only because chat is keyed per MESSAGE: one person reporting
    // two different messages from the same author files two rows in ONE case.
    // Counting rows would let them reach the flag threshold alone, which is the
    // single thing the threshold exists to stop.
    const { reports } = setup({ flagThreshold: 99 });
    const msg = (id: string, text: string) => ({
      kind: "chat" as const, messageId: id, channel: "village", text, authoredAt: NOW,
    });
    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse", subject: msg("c-1", "one") });
    reports.submit({ reporterId: "a", targetId: "target", category: "chat-abuse", subject: msg("c-2", "two") });
    const chat = reports.listCases().find((c) => c.category === "chat-abuse")!;
    expect(chat.subjects).toHaveLength(2); // two rows...
    expect(chat.reporters).toBe(1); // ...one person
  });

  it("shows one piece of evidence per message, however many people reported it", () => {
    const { reports } = setup({ flagThreshold: 99 });
    const msg = { kind: "chat" as const, messageId: "c-7", channel: "village", text: "same line", authoredAt: NOW };
    for (const who of ["a", "b", "c"]) {
      reports.submit({ reporterId: who, targetId: "target", category: "chat-abuse", subject: msg });
    }
    const c = reports.listCases()[0]!;
    expect(c.reporters).toBe(3); // three people...
    expect(c.subjects).toHaveLength(1); // ...one thing to read
  });

  it("a second reporter on the same case does count", () => {
    const { reports } = setup({ flagThreshold: 99 });
    file(reports, "a", "chat-abuse");
    file(reports, "b", "chat-abuse");
    expect(reports.listCases()[0]!.reporters).toBe(2);
  });
});

describe("open / resolved / reopened", () => {
  it("a fresh case is open; resolving closes it", () => {
    const { reports } = setup({ flagThreshold: 99 });
    file(reports, "a");
    const id = reports.listCases()[0]!.id;
    expect(reports.getCase(id)!.open).toBe(true);
    reports.resolve({ caseId: id, by: "op", note: "looked, nothing wrong" });
    expect(reports.getCase(id)!.open).toBe(false);
    expect(reports.listCases()).toHaveLength(0);
    expect(reports.listCases({ all: true })).toHaveLength(1);
  });

  it("a new report AFTER a resolution reopens the same case", () => {
    const { reports, setNow } = setup({ flagThreshold: 99 });
    file(reports, "a");
    const id = reports.listCases()[0]!.id;
    reports.resolve({ caseId: id, by: "op", note: "warned them" });
    setNow(NOW + 1000);
    file(reports, "b");
    const reopened = reports.getCase(id)!;
    expect(reopened.open).toBe(true);
    // The outstanding count is what is NEW, not the lifetime total.
    expect(reopened.reporters).toBe(1);
    expect(reopened.resolutions).toHaveLength(1);
  });

  it("announces a REPEAT offender -- the exact case flaggedOnce could never reach", () => {
    const { reports, flagged, setNow } = setup({ flagThreshold: 2 });
    file(reports, "a");
    file(reports, "b");
    expect(flagged).toHaveLength(1);
    const id = reports.listCases()[0]!.id;
    reports.resolve({ caseId: id, by: "op", note: "muted them" });
    setNow(NOW + 1000);
    file(reports, "c");
    file(reports, "d");
    expect(flagged).toHaveLength(2);
  });

  it("keeps every resolution, so a case reopened twice still reads as a story", () => {
    const { reports, setNow } = setup({ flagThreshold: 99 });
    file(reports, "a");
    const id = reports.listCases()[0]!.id;
    reports.resolve({ caseId: id, by: "op", note: "first" });
    setNow(NOW + 1000);
    file(reports, "b");
    reports.resolve({ caseId: id, by: "op", note: "second" });
    expect(reports.getCase(id)!.resolutions.map((r) => r.note)).toEqual(["first", "second"]);
  });

  it("refuses a resolution with no note", () => {
    const { reports } = setup({ flagThreshold: 99 });
    file(reports, "a");
    const id = reports.listCases()[0]!.id;
    expect(() => reports.resolve({ caseId: id, by: "op", note: "   " }))
      .toThrowError(expect.objectContaining({ code: "REPORT_NOTE_REQUIRED" }) as unknown as RunError);
  });

  it("refuses an unknown case", () => {
    const { reports } = setup();
    expect(() => reports.resolve({ caseId: "rc-999", by: "op", note: "x" }))
      .toThrowError(expect.objectContaining({ code: "UNKNOWN_REPORT_CASE" }) as unknown as RunError);
  });
});

describe("eviction", () => {
  it("never drops an outstanding report, even far over the cap", () => {
    // The regression this guards: the old rule took the oldest rows
    // unconditionally, which would lower a live case's reporter count and
    // eventually make the case itself disappear mid-triage.
    const { reports, store } = setup({ max: 3, flagThreshold: 99 });
    for (const who of ["a", "b", "c", "d"]) file(reports, who);
    expect(store.forTarget("target")).toHaveLength(4);
    expect(reports.listCases()[0]!.reporters).toBe(4);
  });

  it("drops a RESOLVED case's rows once they age past the retention window", () => {
    const { reports, store, setNow } = setup({ flagThreshold: 99 });
    file(reports, "a");
    const id = reports.listCases()[0]!.id;
    reports.resolve({ caseId: id, by: "op", note: "done" });
    expect(store.forTarget("target")).toHaveLength(1);

    // Another report elsewhere is what drives the sweep (evict runs on write).
    setNow(NOW + RESOLVED_RETENTION_MS + 1);
    reports.submit({ reporterId: "a", targetId: "b", category: "cheating" });
    expect(store.forTarget("target")).toHaveLength(0);
  });

  it("keeps the resolved CASE for ever, even with its rows gone", () => {
    // "what happened to it" has to stay answerable; the individual rows do not.
    const { reports, setNow } = setup({ flagThreshold: 99 });
    file(reports, "a");
    const id = reports.listCases()[0]!.id;
    reports.resolve({ caseId: id, by: "op", note: "kept on purpose" });
    setNow(NOW + RESOLVED_RETENTION_MS + 1);
    reports.submit({ reporterId: "a", targetId: "b", category: "cheating" });
    const still = reports.getCase(id)!;
    expect(still.resolutions.map((r) => r.note)).toEqual(["kept on purpose"]);
    expect(still.open).toBe(false);
  });
});

describe("persistence", () => {
  it("round-trips cases and their resolutions", () => {
    const { reports, store } = setup({ flagThreshold: 99 });
    file(reports, "a");
    const id = reports.listCases()[0]!.id;
    reports.resolve({ caseId: id, by: "op", note: "handled" });

    const fresh = new ReportStore(500);
    fresh.hydrate(JSON.parse(JSON.stringify(store.serialize())));
    const c = fresh.getCase(id)!;
    expect(c.resolutions.map((r) => r.note)).toEqual(["handled"]);
    expect(fresh.outstanding(c)).toHaveLength(0);
  });

  it("rebuilds cases from a snapshot written before cases existed", () => {
    // The backlog in an old snapshot is exactly what the queue is for; losing
    // it on upgrade would be losing the reason to build one.
    const legacy = {
      seq: 2,
      reports: [
        { id: "r-0", reporterId: "a", targetId: "target", category: "inappropriate-profile", createdAt: NOW },
        { id: "r-1", reporterId: "b", targetId: "target", category: "inappropriate-profile", createdAt: NOW + 1 },
      ],
      pairs: ["a->target", "b->target"],
      flaggedOnce: ["target"],
    };
    const store = new ReportStore(500);
    store.hydrate(legacy);
    const cases = store.allCases();
    expect(cases).toHaveLength(1);
    expect(store.outstanding(cases[0]!)).toHaveLength(2);
    // and the old pair format still blocks a re-report of the same thing
    expect(store.has("a", "target", "inappropriate-profile")).toBe(true);
  });
});
