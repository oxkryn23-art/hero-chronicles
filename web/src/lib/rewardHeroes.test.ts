/**
 * The reward scene marks a hero as levelled up exactly when the server's
 * settlement names that hero's INSTANCE - not its name (two copies of one
 * hero can sit in a team), and never by guessing for a unit with no instance.
 */
import { describe, expect, it } from "vitest";
import { withHeroXp, withLevelUps } from "./rewardHeroes";

const team = [
  { name: "Tidebo", instanceId: "sm-3" },
  { name: "Tidebo", instanceId: "sm-5" }, // the same hero twice, two instances
  { name: "Wasna", instanceId: "sm-0" },
  { name: "Gargoyle" }, // no instance: an older server
];

describe("withLevelUps", () => {
  it("marks the instances the settlement names, and only those", () => {
    const out = withLevelUps(team, [{ instanceId: "sm-5" }, { instanceId: "sm-0" }]);
    expect(out.map((h) => h.leveledUp)).toEqual([false, true, true, false]);
  });

  it("keeps everything else about each hero", () => {
    const out = withLevelUps(team, [{ instanceId: "sm-3" }]);
    expect(out[0]).toEqual({ name: "Tidebo", instanceId: "sm-3", leveledUp: true });
  });

  it("no settlement, or no level-ups: nobody is marked", () => {
    expect(withLevelUps(team, undefined).some((h) => h.leveledUp)).toBe(false);
    expect(withLevelUps(team, []).some((h) => h.leveledUp)).toBe(false);
  });

  it("a level-up for a hero not on screen marks nobody", () => {
    expect(withLevelUps(team, [{ instanceId: "elsewhere" }]).some((h) => h.leveledUp)).toBe(false);
  });
});

describe("withHeroXp", () => {
  it("each instance gets its own XP; two copies of one hero are told apart", () => {
    const out = withHeroXp(team, [{ instanceId: "sm-3", xp: 40 }, { instanceId: "sm-5", xp: 0 }, { instanceId: "sm-0", xp: 55 }]);
    expect(out.map((h) => h.xp)).toEqual([40, 0, 55, undefined]);
  });

  it("at the cap is the settlement's word, never read off a 0", () => {
    const out = withHeroXp(team, [
      { instanceId: "sm-3", xp: 0, atCap: true },
      { instanceId: "sm-5", xp: 0, atCap: false }, // 0 XP, but not at the cap
    ]);
    expect(out.map((h) => h.atCap)).toEqual([true, false, undefined, undefined]);
  });

  it("a hero the settlement does not name gets no number at all - not 0, not borrowed", () => {
    const out = withHeroXp(team, [{ instanceId: "sm-3", xp: 40 }]);
    expect("xp" in out[1]!).toBe(false);
    expect("xp" in out[3]!).toBe(false);
  });

  it("no settlement: nobody gets a number", () => {
    expect(withHeroXp(team, undefined).some((h) => "xp" in h)).toBe(false);
  });
});
