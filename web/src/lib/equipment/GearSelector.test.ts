/**
 * The gear selector's tutorial targets: the pointer may only ever lead to a
 * piece the hero can wear.
 *
 * The tutorial's equip step points at a ring tile, then CONFIRM, then the
 * item panel's Equip. The bag is sorted by required level, HIGHEST first
 * (gearForSelector), and the pointer used to sit on tile 0 - so a ring the
 * tutorial's own fight dropped above level 1 took tile 0, the dim covered the
 * granted level-1 ring beside it, and the server refused the one the arrow was
 * on (`g-0 requires hero level 2 (have 1)`). The account could not finish the
 * tutorial. Found live on a walk, 2026-10-04.
 */
import { render } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

// The panel's painted backdrop needs a 2D canvas, which jsdom does not have;
// the art is not what is under test here.
vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "" }));

import GearSelector from "./GearSelector.svelte";
import { clearTargets, probeTarget, type TargetRect } from "../tutorial/targets";
import type { GearEntry } from "./heroEntries";

afterEach(() => clearTargets());

const ring = (id: string, rarity: string, requiredLevel: number): GearEntry => ({
  id, slot: "ring", rarity, class: null, requiredLevel, substats: [], iconUrl: null,
});
// The order gearForSelector hands them over: highest required level first.
const dropped = ring("g-0", "rare", 2);
const granted = ring("g-1", "common", 1);

function open(props: Record<string, unknown> = {}) {
  const r = render(GearSelector, {
    props: {
      gearSlot: "ring", items: [dropped, granted], equippedGear: null, selectedGear: null,
      baseStats: null, heroLevel: 1,
      onSelectTile: () => {}, onEquipTile: () => {}, onHoverTile: () => {}, onLeaveTile: () => {},
      onConfirm: () => {}, onAutoSelect: () => {},
      ...props,
    },
  });
  // jsdom lays nothing out: give every target a box of its own, and answer
  // elementFromPoint with whichever box holds the point.
  const boxes = new Map<Element, TargetRect>();
  const place = (el: Element, left: number) => {
    const rect = { left, top: 100, width: 60, height: 60 };
    boxes.set(el, rect);
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(new DOMRect(left, 100, 60, 60));
  };
  place(r.container.querySelector('[aria-label="rare ring"]')!, 100);
  place(r.container.querySelector('[aria-label="common ring"]')!, 200);
  place(r.container.querySelector('[aria-label="CONFIRM"]')!, 300);
  const elementAt = (x: number, y: number) => {
    for (const [el, b] of boxes) if (x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height) return el;
    return null;
  };
  return { ...r, elementAt };
}

describe("the gear selector's tutorial pointer", () => {
  it("points at a ring the hero can wear, not at tile 0 when tile 0 is above their level", () => {
    const { elementAt } = open();
    expect(probeTarget("equip-gear-tile", elementAt)?.left, "the pointer is on the level-2 ring").toBe(200);
  });

  it("once the hero is level 2, tile 0 is a ring they can wear again", () => {
    const { elementAt } = open({ heroLevel: 2 });
    expect(probeTarget("equip-gear-tile", elementAt)?.left).toBe(100);
  });

  it("never sends the player to CONFIRM a piece the hero cannot wear", () => {
    const tooHigh = open({ selectedGear: dropped });
    expect(probeTarget("equip-confirm", tooHigh.elementAt), "CONFIRM is pointed at for a level-2 ring").toBeNull();
    tooHigh.unmount();
    clearTargets();
    const wearable = open({ selectedGear: granted });
    expect(probeTarget("equip-confirm", wearable.elementAt)?.left).toBe(300);
  });
});
