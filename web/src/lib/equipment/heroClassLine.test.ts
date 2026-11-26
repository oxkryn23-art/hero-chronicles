/**
 * The PC Heroes header's class line (heroClassLine.ts), for every hero the game
 * has - every element variant is a hero of its own in the config.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { heroClassLine } from "./heroClassLine";

const heroes = Object.entries(DEFAULT_CONFIG.heroes) as [string, { name: string; class?: string; role?: string; element?: string }][];
const MONSTERS = ["skeleton", "gargoyle", "witch", "deathknight", "lich", "banshee", "zombie", "gravedigger", "bonegolem"];

describe("heroClassLine", () => {
  it("reads the config's class for every hero, never its role and never its element", () => {
    expect(heroes.length).toBeGreaterThan(100);
    for (const [id, h] of heroes) {
      const line = heroClassLine(h.class ?? null, id);
      if (h.class) expect(line, id).toBe(`Class: ${h.class.charAt(0).toUpperCase()}${h.class.slice(1)}`);
      else expect(line, id).toBe(MONSTERS.includes(id) ? "Class: Monster" : "Class: None");
      if (h.element) expect(line.toLowerCase(), id).not.toContain(h.element);
    }
  });

  it("the classless heroes are exactly the monsters the developer named: no hero reads Class: None", () => {
    const classless = heroes.filter(([, h]) => !h.class).map(([id]) => id);
    expect([...classless].sort()).toEqual([...MONSTERS].sort());
    expect(heroes.filter(([id, h]) => heroClassLine(h.class ?? null, id) === "Class: None")).toEqual([]);
  });

  it("Memfis and his eight variants read Class: Warrior (the developer, 2026-11-02)", () => {
    for (const id of ["memfis", "embermis", "wafis", "wimem", "solfis", "icyfis", "thufis", "sanfis", "darkis"]) {
      const h = DEFAULT_CONFIG.heroes[id] as { class?: string };
      expect(heroClassLine(h.class ?? null, id), id).toBe("Class: Warrior");
    }
  });

  it("does not take a role for a class: Skeleton is a hunter by role and a monster here", () => {
    const skeleton = DEFAULT_CONFIG.heroes.skeleton as { class?: string; role?: string };
    expect(skeleton.role).toBe("hunter");
    expect(heroClassLine(skeleton.class ?? null, "skeleton")).toBe("Class: Monster");
  });
});
