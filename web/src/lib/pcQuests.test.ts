import { describe, it, expect } from "vitest";
import { trackedQuests, TRACKED_ROWS } from "./pcQuests";
import type { QuestView } from "./api";

const q = (id: string, progress: number, target: number, more: Partial<QuestView> = {}): QuestView => ({
  id, period: "daily", description: id, target, progress, complete: progress >= target, claimed: false, reward: {}, ...more,
});

describe("the PC village's quest tracker", () => {
  it("lists claimable quests first, then the closest to done, and never a claimed one", () => {
    const t = trackedQuests([q("a", 1, 10), q("b", 3, 3), q("c", 8, 10), q("d", 5, 5, { claimed: true }), q("e", 0, 1)]);
    expect(t.rows.map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(t.rows).toHaveLength(TRACKED_ROWS);
    expect(t.done).toBe(2);
    expect(t.total).toBe(5);
  });

  it("shows nothing when every quest is claimed", () => {
    expect(trackedQuests([q("a", 1, 1, { claimed: true })]).rows).toEqual([]);
  });
});
