/**
 * A refusal names a thing as the player knows it, never by its internal id
 * (src/game/displayNames.ts; the player used to see "g-6 requires hero level 6 (have 1)" and "skill lena.smite is not
 * available"). The expected names are written out by hand - "Moonstep" is
 * something only the item-name table (src/game/itemNames.ts) produces from an
 * itemId - and every message is also checked for the id it used to carry.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { equipGear, grantGear, sellGear, type GearDropSpec } from "../../src/game/gear";
import { enhanceGear, upgradeRarity } from "../../src/game/upgrade";
import { fuseHeroes } from "../../src/game/fusion";
import { sellHeroes } from "../../src/game/heroSell";
import { startRun } from "../../src/game/run";
import { claimQuest, reconcileQuests } from "../../src/game/quest";
import { BattleSessions } from "../../src/server/sessions";
import { KNIGHT, CLERIC, GOBLIN } from "../../src/fixtures/heroes";
import type { Account } from "../../src/game/types";

const NOW = 1_000_000;
const C = DEFAULT_CONFIG;

/** The four reference heroes at level 1: h-dagerna (hunter), h-lena (cleric), h-flena, h-ryass. */
function account(): Account {
  const a = createAccount("names", NOW, C, referenceTeam(1), "names");
  a.activeTeam = [];
  a.defenseTeam = [];
  a.guildDefenseTeam = [];
  return a;
}

function piece(a: Account, over: Partial<GearDropSpec>) {
  return grantGear(a, {
    slot: "boots", rarity: "rare", class: "cleric", requiredLevel: 1, itemId: "boots-mage-cleric-2",
    substats: [{ stat: "hp", percent: false, value: 10 }], ...over,
  }, C);
}

/** The message of what `fn` throws. */
function refusal(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error("expected a refusal");
}

describe("a gear refusal names the piece, not its id", () => {
  it("too high a level: the item's name and the levels", () => {
    const a = account();
    const g = piece(a, { requiredLevel: 6 });
    const msg = refusal(() => equipGear(a, "h-lena", g.id, C));
    expect(msg).toBe("Moonstep requires hero level 6 (have 1)");
    expect(msg).not.toContain(g.id);
  });

  it("the wrong class: the item's and the hero's names", () => {
    const a = account();
    const g = piece(a, { class: "warrior", itemId: "boots-warrior-1" });
    const msg = refusal(() => equipGear(a, "h-dagerna", g.id, C));
    expect(msg).toBe("Ironstride is for warrior; Dagerna is hunter");
    expect(msg).not.toContain("dagerna");
  });

  // Equipping a piece another hero wears is not refused any more: it moves
  // (tests/game/gear.test.ts, "a piece worn by another hero moves").
  it("worn by a hero: selling it", () => {
    const a = account();
    const g = piece(a, { slot: "gloves", class: "hunter", itemId: "gloves-mage-cleric-hunter-1" });
    equipGear(a, "h-flena", g.id, C);
    expect(refusal(() => sellGear(a, g.id, C))).toBe("Spellgrip is equipped — unequip it before selling");
  });

  it("a piece whose art the catalog does not know: its slot", () => {
    const a = account();
    const g = piece(a, { slot: "gloves", class: "hunter", itemId: "gloves-gone-9" });
    equipGear(a, "h-flena", g.id, C);
    expect(refusal(() => sellGear(a, g.id, C))).toBe("Gloves is equipped — unequip it before selling");
  });

  it("the Upgrade building: at its top level, at the top rarity, and worn", () => {
    const a = account();
    const top = piece(a, {});
    top.level = C.gear.upgrade.enhance.maxLevel;
    expect(refusal(() => enhanceGear(a, top.id, C))).toBe(`Moonstep is already +${top.level} (max)`);

    const mythical = piece(a, { rarity: "mythical", slot: "helmet", class: "hunter", itemId: "helmet-hunter-mythical" });
    expect(refusal(() => upgradeRarity(a, mythical.id, C))).toBe("Plague Warden cannot go above mythical");

    const worn = piece(a, {});
    equipGear(a, "h-lena", worn.id, C);
    const msg = refusal(() => upgradeRarity(a, worn.id, C));
    expect(msg).toBe("Moonstep is equipped - unequip it before trying for a higher rarity");
    expect(msg).not.toContain(worn.id);
  });
});

describe("a hero refusal names the hero", () => {
  it("fusing or selling a hero on a team", () => {
    const a = account();
    a.activeTeam = ["h-dagerna"];
    expect(refusal(() => fuseHeroes(a, "h-lena", ["h-dagerna"], C))).toBe("Dagerna is on one of your teams — remove it first");
    expect(refusal(() => sellHeroes(a, ["h-dagerna"], C))).toBe("Dagerna is on one of your teams — remove it first");
  });
});

describe("a locked row and a quest are named", () => {
  const start = (row: number, difficulty: "normal" | "hard") => {
    const a = account();
    a.energy = 1000;
    return refusal(() => startRun({
      account: a, dungeonId: "nelychbo-1", teamHeroInstanceIds: ["h-dagerna"], now: NOW, config: C, row, difficulty,
    }));
  };

  it("a row not yet open: the region and the rows as the region menu names them", () => {
    const msg = start(2, "normal");
    expect(msg).toBe("Nelychbo - South (normal) is locked: clear Outskirts first");
    expect(msg).not.toContain("nightfallen");
  });

  it("hard before normal is cleared", () => {
    expect(start(1, "hard")).toBe("Nelychbo - Outskirts (hard) is locked: clear the region on normal first");
  });

  it("a quest not done, and one claimed: its description", () => {
    const a = account();
    expect(refusal(() => claimQuest(a, "daily-clear-nelychbo1-5", "c1", NOW, C)))
      .toBe('quest "Clear Nelychbo I 5 times" is not complete');
    reconcileQuests(a, NOW, C, "daily");
    a.dailyQuests["daily-clear-nelychbo1-5"] = { ...a.dailyQuests["daily-clear-nelychbo1-5"]!, progress: 5, claimed: true };
    expect(refusal(() => claimQuest(a, "daily-clear-nelychbo1-5", "c2", NOW, C)))
      .toBe('quest "Clear Nelychbo I 5 times" already claimed');
  });
});

describe("a battle refusal names the skill and the fighter", () => {
  it("a skill the actor cannot cast: its name", () => {
    const sessions = new BattleSessions();
    const { id, state } = sessions.create({ allies: [KNIGHT, CLERIC], enemies: [GOBLIN], seed: "names" });
    if (state.status !== "awaiting") throw new Error("expected awaiting");
    // the goblin's own skill: real, in the fight, and not the ally's to cast
    expect(refusal(() => sessions.submit(id, { skillId: "goblin.claw", targetId: state.enemies[0]!.id })))
      .toBe("skill Claw is not available");
  });

  it("a request that names nothing: the only thing there is to show is what it sent", () => {
    const sessions = new BattleSessions();
    const { id, state } = sessions.create({ allies: [KNIGHT], enemies: [GOBLIN], seed: "names" });
    if (state.status !== "awaiting") throw new Error("expected awaiting");
    expect(refusal(() => sessions.submit(id, { skillId: state.availableSkills[0]!.id, targetId: "ghost" })))
      .toBe("invalid target ghost");
  });
});
