/**
 * SELL in the item panel is locked while the tutorial waits for a piece of
 * gear to be worn (tutorialGear.ts, the developer 2026-10-19) - the same rule
 * the server refuses the sale with - and free again once the ring is on.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));
vi.mock("../audio", () => ({ play: () => null }));

import PcHeroes from "./PcHeroes.svelte";
import { hideItemInfo, itemInfo } from "../itemInfo";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { TUTORIAL_GEAR_STEP, TUTORIAL_SELL_REASON } from "../../../../src/game/tutorialGear";
import type { AccountView } from "../api";

afterEach(() => hideItemInfo());

const base = { atk: 100, def: 50, hp: 1000, spd: 100, critRate: 15, critDmg: 50, acc: 0, res: 15 };
const hero = { instanceId: "h1", heroId: "flena", name: "Fought", rarity: "common", element: "wind", class: "hunter", level: 5, maxLevel: 20,
  skills: [{ id: "s1" }], unlockedSpells: 1, maxSpells: 3, stats: base, baseStats: base, equipped: {} };
const ring = { id: "granted", slot: "ring", rarity: "common", class: null, requiredLevel: 1, level: 0, sellPrice: 40,
  substats: [{ stat: "hp", percent: false, value: 10 }], itemId: null };
const at = DEFAULT_CONFIG.tutorial.steps.findIndex((s) => s.id === TUTORIAL_GEAR_STEP);

function account(tutorial: { active: boolean; step: number }) {
  return { id: "me", gold: 0, defenseTeam: [], activeTeam: ["h1"], spellTiers: [{ requiredLevel: 5, goldCost: 800 }],
    heroes: [hero], gear: [ring], tutorial: { ...tutorial, totalSteps: DEFAULT_CONFIG.tutorial.steps.length, current: null } } as unknown as AccountView;
}

async function sellOf(tutorial: { active: boolean; step: number }) {
  const { container } = render(PcHeroes, {
    props: { account: account(tutorial), onClose: () => {}, onUnlockSpell: () => Promise.resolve(), onSetDefenseTeam: () => Promise.resolve(),
      onSetHeroFavorite: () => Promise.resolve(), onEquip: () => Promise.resolve(null), onUnequip: () => {}, onSell: () => {} },
  });
  await tick();
  const tile = container.querySelector<HTMLElement>(".pch-piece");
  expect(tile, "the ring in the bag").toBeTruthy();
  await fireEvent.click(tile!);
  await tick();
  return get(itemInfo).pinned?.sell ?? null;
}

describe("SELL during the tutorial", () => {
  it("is locked, with its reason, while the tutorial waits for the ring to be worn", async () => {
    const sell = await sellOf({ active: true, step: at });
    expect(sell?.amount).toBe(40);
    expect(sell?.lock).toBe(TUTORIAL_SELL_REASON);
  });

  it("is free once the ring is on, and outside the tutorial", async () => {
    expect((await sellOf({ active: true, step: at + 1 }))?.lock ?? null).toBeNull();
    hideItemInfo();
    expect((await sellOf({ active: false, step: DEFAULT_CONFIG.tutorial.steps.length }))?.lock ?? null).toBeNull();
  });
});
