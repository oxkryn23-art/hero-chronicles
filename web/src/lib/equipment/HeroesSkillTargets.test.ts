/**
 * The Heroes screen's targets for the tutorial's `unlock-skill` step: the
 * pointer may only ever lead to a hero, a slot and a YES the server will then
 * accept - a hero at the 2nd spell's level, with a spell left to unlock, and
 * the Gold for it (`canUnlockNextSpell`, the same answer the slot gives).
 *
 * The step cannot point at the first tile, as the other Heroes steps do: the
 * first tile is the favourite, and the favourite need not have fought the
 * battle that raised the team's level.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Heroes from "./Heroes.svelte";
import { clearTargets, probeAllTargets, probeTarget, type TargetRect } from "../tutorial/targets";
import type { AccountView } from "../api";

afterEach(() => clearTargets());

const TIERS = [{ requiredLevel: 5, goldCost: 800 }, { requiredLevel: 10, goldCost: 2500 }];
const skills = [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }];
const hero = (instanceId: string, name: string, level: number, extra: Record<string, unknown> = {}) => ({
  instanceId, heroId: "flena", name, rarity: "common", element: "fire", level, maxLevel: 20,
  unlockedSpells: 1, maxSpells: 3, skills, ...extra,
});

function open(gold: number, heroes = [
  hero("h1", "Arno", 1, { favorite: true }), // the first tile: the favourite, who sat the battle out
  hero("h2", "Bera", 5),
  hero("h3", "Cyra", 5, { unlockedSpells: 3 }), // nothing left to unlock
  hero("h4", "Dace", 5, { maxSpells: 1 }), // a hero with one spell in all
]) {
  const account = {
    id: "me", gold, heroes, activeTeam: ["h2", "h3", "h4"], defenseTeam: [], gear: [], spellTiers: TIERS,
  } as unknown as AccountView;
  const r = render(Heroes, {
    props: {
      account, onOpenEquipment: () => {}, onUnlockSpell: () => Promise.resolve(),
      onSetDefenseTeam: () => Promise.resolve(), onSetHeroFavorite: () => Promise.resolve(),
    },
  });
  // jsdom lays nothing out: every control gets a box of its own, and
  // elementFromPoint answers with whichever box holds the point.
  const boxes = new Map<Element, TargetRect>();
  let next = 0;
  // a grid of 60 px boxes inside jsdom's 1024x768 window, one per kit box -
  // every control, labelled or not (a locked slot has no label)
  const place = (el: Element | null) => {
    if (!el || boxes.has(el)) return;
    const k = next++;
    const left = 10 + (k % 12) * 80, top = 10 + Math.floor(k / 12) * 70;
    if (top > 700) throw new Error("more boxes than the test's grid holds");
    boxes.set(el, { left, top, width: 60, height: 60 });
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(new DOMRect(left, top, 60, 60));
  };
  const placeAll = () => {
    for (const el of r.container.ownerDocument.querySelectorAll(".ui-box")) place(el);
  };
  placeAll();
  const leftOf = (label: string) => boxes.get(r.container.ownerDocument.querySelector(`[aria-label="${label}"]`)!)?.left;
  const elementAt = (x: number, y: number) => {
    for (const [el, b] of boxes) if (x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height) return el;
    return null;
  };
  return { ...r, elementAt, placeAll, leftOf };
}

describe("the Heroes screen's targets for unlocking the 2nd spell", () => {
  it("points at the hero who can unlock now - never the favourite on tile 0, nor one with nothing left", () => {
    const { elementAt, leftOf } = open(800);
    const tiles = probeAllTargets("heroes-hero-skill", elementAt).map((r) => r.left);
    expect(tiles).toEqual([leftOf("Bera")]);
    // the first tile is still the other steps' "Select a Hero."
    expect(probeTarget("heroes-hero", elementAt)?.left).toBe(leftOf("Arno"));
  });

  it("points at no hero without the Gold, rather than at an unlock the server refuses", () => {
    const { elementAt } = open(799);
    expect(probeAllTargets("heroes-hero-skill", elementAt)).toEqual([]);
  });

  it("then the locked slot, then the confirmation's YES", async () => {
    const { container, elementAt, placeAll, leftOf } = open(800);
    // the favourite is shown first: its slot is not a target
    expect(probeTarget("heroes-spell-unlock", elementAt)).toBeNull();
    await fireEvent.click(container.querySelector('[aria-label="Bera"]')!);
    placeAll();
    expect(probeTarget("heroes-spell-unlock", elementAt)?.left).toBe(leftOf("Unlock spell 2"));
    await fireEvent.click(container.querySelector('[aria-label="Unlock spell 2"]')!);
    placeAll();
    expect(probeTarget("heroes-unlock-confirm", elementAt)?.left).toBe(leftOf("YES"));
  });
});
