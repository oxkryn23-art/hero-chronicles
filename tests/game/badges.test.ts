import { describe, expect, it } from "vitest";
import { villageBadges } from "../../src/game/badges";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { listAllQuests } from "../../src/game/quest";

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function account() {
  const a = createAccount("p1", NOW, DEFAULT_CONFIG, []);
  listAllQuests(a, NOW, DEFAULT_CONFIG); // today's quests, as a player who opened them has
  return a;
}

describe("the village's notification dots", () => {
  it("counts a finished, unclaimed quest - and not one already claimed", () => {
    const a = account();
    const [q1, q2] = DEFAULT_CONFIG.quests.daily;
    a.dailyQuests[q1!.id] = { progress: q1!.objective.target, claimed: false };
    a.dailyQuests[q2!.id] = { progress: q2!.objective.target, claimed: true };
    expect(villageBadges(a, NOW, DEFAULT_CONFIG, 0, null).quests).toBe(1);
  });

  it("does not count yesterday's unclaimed quest, and writes nothing while it looks", () => {
    const a = account();
    const q1 = DEFAULT_CONFIG.quests.daily[0]!;
    a.dailyQuests[q1.id] = { progress: q1.objective.target, claimed: false };
    const before = structuredClone(a);
    expect(villageBadges(a, NOW + 2 * DAY, DEFAULT_CONFIG, 0, null).quests).toBe(0);
    expect(a).toEqual(before);
  });

  it("counts the friend requests still waiting, not the expired ones", () => {
    const a = account();
    const ttl = DEFAULT_CONFIG.friends.requestTtlMs;
    a.friendRequestsIn = [{ id: "x", at: NOW - 1000 }, { id: "y", at: NOW - ttl - 1 }] as never;
    expect(villageBadges(a, NOW, DEFAULT_CONFIG, 0, null).friends).toBe(1);
  });

  it("passes the guild's join queue through", () => {
    expect(villageBadges(account(), NOW, DEFAULT_CONFIG, 3, null).guild).toBe(3);
  });
});
