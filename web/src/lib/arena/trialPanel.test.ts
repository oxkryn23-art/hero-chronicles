/**
 * An event match's result panel (matchPanel.ts trialResultPanel): its points
 * on the event's ladder, the streak and the total - never Elo, Gold or Arena
 * Points, which it does not move - and why it paid nothing when it did not.
 * The numbers are this file's own (17 points, streak 4, total 263), so the
 * panel can only have read them from the settlement it was given.
 */
import { describe, it, expect } from "vitest";
import { liveResultPanel, pickLeftPanel } from "./matchPanel";
import type { LiveSettlementView, TrialSettlementView } from "../api";

const trial: TrialSettlementView = { outcome: "win", points: 17, streak: 4, total: 263, rewardedLeft: 5, decidedBy: "battle" };
const settled = (t: Partial<TrialSettlementView> = {}): LiveSettlementView => ({
  outcome: t.outcome ?? "win", ratingBefore: 1000, ratingAfter: 1000, gold: 0, points: 0, trial: { ...trial, ...t },
});

describe("an event match's result", () => {
  it("names its points, the streak and the total - and no Elo, Gold or Arena Points", () => {
    const p = liveResultPanel({ kind: "trial" }, settled(), null);
    expect(p.title).toBe("VICTORY");
    expect(p.rows).toEqual([
      { label: "Event points", value: "+17" },
      { label: "Win streak", value: "4" },
      { label: "Your total", value: "263" },
    ]);
    expect(JSON.stringify(p)).not.toMatch(/Elo|Arena Points/);
    expect(p.note).toBeUndefined();
  });

  it("takes its title from the event's verdict: a cap draw the HP decided is a win, and says so", () => {
    const p = liveResultPanel({ kind: "trial" }, { ...settled({ decidedBy: "hp" }), outcome: "win" }, null);
    expect(p.title).toBe("VICTORY");
    expect(p.note).toContain("HP each side had left");
  });

  it("says why it paid nothing", () => {
    expect(liveResultPanel({ kind: "trial" }, settled({ points: 0, unrewarded: "linked-accounts" }), null).note).toContain("same address or device");
    expect(liveResultPanel({ kind: "trial" }, settled({ points: 0, unrewarded: "daily-limit" }), null).note).toContain("today's rewarded matches");
    expect(liveResultPanel({ kind: "trial" }, settled({ rewardedLeft: 0 }), null).note).toContain("last rewarded match today");
  });

  it("an opponent who left the preview is a win with who left", () => {
    const p = pickLeftPanel({ kind: "trial", opponentName: "Zorvak", settlement: settled() }, null)!;
    expect(p.rows[0]).toEqual({ label: "Opponent", value: "Zorvak left the match" });
    expect(p.rows[1]).toEqual({ label: "Event points", value: "+17" });
  });
});

