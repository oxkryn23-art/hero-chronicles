/**
 * Element relationships: an advantage adds ELEMENT_BONUS% damage, a
 * disadvantage subtracts it, same/neutral is unchanged. Two structures:
 *  - A six-element ring, each beating the next: Fire > Ice > Wind > Earth >
 *    Lightning > Water > Fire. Elements more than one ring-step apart (e.g.
 *    Fire vs Wind) are neutral.
 *  - Light/Dark: a symmetric pair — each beats the other regardless of who
 *    attacks — and both are neutral to every ring element.
 */

import { describe, it, expect } from "vitest";
import { computeDamage, elementMultiplier, ELEMENT_BONUS } from "../src/engine/damage";
import type { Unit } from "../src/engine/state";
import type { Element, Stats } from "../src/types/entities";

const STATS: Stats = { hp: 10000, atk: 1000, def: 0, spd: 100, critRate: 0, critDmg: 0, acc: 0, res: 0 };

function unit(element?: Element): Unit {
  return {
    id: "u",
    name: "u",
    side: "ally",
    ...(element ? { element } : {}),
    base: { ...STATS },
    maxHp: STATS.hp,
    hp: STATS.hp,
    atb: 0,
    alive: true,
    skills: [],
    cooldowns: {},
    effects: [],
  };
}

const RING: Element[] = ["fire", "ice", "wind", "earth", "lightning", "water"];

describe("elementMultiplier", () => {
  it("ring: is +bonus on advantage, -bonus on disadvantage, neutral otherwise", () => {
    expect(elementMultiplier("fire", "ice")).toBe(100 + ELEMENT_BONUS); // fire beats ice
    expect(elementMultiplier("ice", "wind")).toBe(100 + ELEMENT_BONUS); // ice beats wind
    expect(elementMultiplier("water", "fire")).toBe(100 + ELEMENT_BONUS); // water beats fire (unchanged)
    expect(elementMultiplier("ice", "fire")).toBe(100 - ELEMENT_BONUS); // reverse of fire>ice = disadvantage
    expect(elementMultiplier("wind", "ice")).toBe(100 - ELEMENT_BONUS); // reverse of ice>wind = disadvantage
    expect(elementMultiplier("fire", "wind")).toBe(100); // two ring-steps apart → neutral (was an advantage pre-ring)
    expect(elementMultiplier("fire", "fire")).toBe(100); // same
    expect(elementMultiplier(undefined, "fire")).toBe(100); // element-less attacker
    expect(elementMultiplier("fire", undefined)).toBe(100);
  });

  it("ring: every element beats exactly the next one around the loop", () => {
    for (let i = 0; i < RING.length; i++) {
      const attacker = RING[i]!;
      const nextInRing = RING[(i + 1) % RING.length]!;
      expect(elementMultiplier(attacker, nextInRing)).toBe(100 + ELEMENT_BONUS);
      expect(elementMultiplier(nextInRing, attacker)).toBe(100 - ELEMENT_BONUS);
    }
  });

  it("light/dark: each beats the other regardless of who attacks (no disadvantage between them)", () => {
    expect(elementMultiplier("light", "dark")).toBe(100 + ELEMENT_BONUS);
    expect(elementMultiplier("dark", "light")).toBe(100 + ELEMENT_BONUS);
    expect(elementMultiplier("light", "light")).toBe(100); // same
    expect(elementMultiplier("dark", "dark")).toBe(100);
  });

  it("light/dark are neutral to every ring element, both directions", () => {
    for (const ringEl of RING) {
      for (const pair of ["light", "dark"] as const) {
        expect(elementMultiplier(pair, ringEl)).toBe(100);
        expect(elementMultiplier(ringEl, pair)).toBe(100);
      }
    }
  });
});

describe("computeDamage with elements", () => {
  // No crit: computeDamage takes the crit already rolled (see rollCrit).
  it("advantage hits harder than neutral hits harder than disadvantage", () => {
    const neutral = computeDamage(unit(), unit(), 100, false).amount;
    const advantage = computeDamage(unit("fire"), unit("ice"), 100, false).amount;
    const disadvantage = computeDamage(unit("ice"), unit("fire"), 100, false).amount;
    expect(advantage).toBeGreaterThan(neutral);
    expect(disadvantage).toBeLessThan(neutral);
    expect(advantage).toBe(Math.floor((neutral * (100 + ELEMENT_BONUS)) / 100));
    expect(disadvantage).toBe(Math.floor((neutral * (100 - ELEMENT_BONUS)) / 100));
  });

  it("light and dark each hit harder attacking one another (mutual advantage)", () => {
    const neutral = computeDamage(unit(), unit(), 100, false).amount;
    const lightVsDark = computeDamage(unit("light"), unit("dark"), 100, false).amount;
    const darkVsLight = computeDamage(unit("dark"), unit("light"), 100, false).amount;
    expect(lightVsDark).toBe(Math.floor((neutral * (100 + ELEMENT_BONUS)) / 100));
    expect(darkVsLight).toBe(Math.floor((neutral * (100 + ELEMENT_BONUS)) / 100));
  });
});
