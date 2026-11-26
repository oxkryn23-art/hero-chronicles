/**
 * Hero fusion: fodder grants the target hero XP (→ levels) and is consumed.
 * Guards protect the target itself and any hero fielded on the active/defense team.
 */

import { describe, it, expect } from "vitest";
import { fuseHeroes } from "../../src/game/fusion";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { RunError } from "../../src/game/types";

const NOW = 1_000_000;
const expectCode = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (err) {
    expect((err as RunError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
};

/** Account with extra owned heroes (not on any team) usable as fodder. */
function setup() {
  const account = createAccount("a", NOW, undefined, referenceTeam());
  // Add two spare goblins as fodder (not on active/defense team).
  account.heroes.push({ instanceId: "f1", heroId: "goblin", level: 3, xp: 0, unlockedSpells: 1 });
  account.heroes.push({ instanceId: "f2", heroId: "goblin", level: 1, xp: 0, unlockedSpells: 1 });
  // The starter trio is the active+defense team; the target is the first starter.
  return { account, target: account.heroes[0]!.instanceId };
}

describe("fuseHeroes", () => {
  it("grants XP from fodder and levels the target, consuming the fodder", () => {
    const { account, target } = setup();
    const before = account.heroes.find((h) => h.instanceId === target)!.level;
    const { xpPerFodder, xpPerFodderLevel } = DEFAULT_CONFIG.fuse;
    const expectedXp = xpPerFodder + xpPerFodderLevel * 3 + xpPerFodder + xpPerFodderLevel * 1;

    const res = fuseHeroes(account, target, ["f1", "f2"], DEFAULT_CONFIG);

    expect(res.xpGained).toBe(expectedXp);
    expect(res.levelAfter).toBeGreaterThan(before);
    // Fodder consumed.
    expect(account.heroes.find((h) => h.instanceId === "f1")).toBeUndefined();
    expect(account.heroes.find((h) => h.instanceId === "f2")).toBeUndefined();
  });

  it("rejects fusing a fielded (team) hero as fodder", () => {
    const { account, target } = setup();
    const teamMate = account.activeTeam.find((id) => id !== target)!;
    expectCode(() => fuseHeroes(account, target, [teamMate], DEFAULT_CONFIG), "FUSE_HERO_IN_TEAM");
  });

  it("rejects fusing a hero that is only on the guild defense team", () => {
    const { account, target } = setup();
    const guildOnly = account.activeTeam.find((id) => id !== target)!;
    account.activeTeam = account.activeTeam.filter((id) => id !== guildOnly);
    account.defenseTeam = [];
    account.guildDefenseTeam = [guildOnly];
    expectCode(() => fuseHeroes(account, target, [guildOnly], DEFAULT_CONFIG), "FUSE_HERO_IN_TEAM");
  });

  it("rejects fusing the target into itself and empty fodder", () => {
    const { account, target } = setup();
    expectCode(() => fuseHeroes(account, target, [target], DEFAULT_CONFIG), "FUSE_INVALID");
    expectCode(() => fuseHeroes(account, target, [], DEFAULT_CONFIG), "FUSE_INVALID");
  });

  it("rejects unknown target / fodder", () => {
    const { account, target } = setup();
    expectCode(() => fuseHeroes(account, "ghost", ["f1"], DEFAULT_CONFIG), "UNOWNED_HERO");
    expectCode(() => fuseHeroes(account, target, ["ghost"], DEFAULT_CONFIG), "UNOWNED_HERO");
  });
});
