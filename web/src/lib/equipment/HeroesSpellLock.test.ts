/**
 * A spell slot the player cannot unlock is LOCKED with its reason (2026-10-19,
 * lib/ui/lockHint.ts) - never pressable into the server's refusal, which used
 * to come back as the red error toast. The phone screen drew three slots for
 * every hero and offered the third to a hero of two spells
 * (ALL_SPELLS_UNLOCKED); the PC screen gave a locked slot no reason at all.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Heroes from "./Heroes.svelte";
import { clearTargets } from "../tutorial/targets";
import type { AccountView } from "../api";

afterEach(() => { clearTargets(); document.body.innerHTML = ""; });

const TIERS = [{ requiredLevel: 5, goldCost: 800 }, { requiredLevel: 10, goldCost: 2500 }];
const skills = [{ id: "a", name: "A" }, { id: "b", name: "B" }];

function open(hero: Record<string, unknown>, gold: number) {
  const onUnlockSpell = vi.fn(() => Promise.resolve());
  const account = {
    id: "me", gold, heroes: [{ instanceId: "h1", heroId: "flena", name: "Arno", rarity: "common", element: "fire",
      maxLevel: 20, skills, favorite: true, ...hero }],
    activeTeam: ["h1"], defenseTeam: [], gear: [], spellTiers: TIERS,
  } as unknown as AccountView;
  const r = render(Heroes, {
    props: {
      account, onOpenEquipment: () => {}, onUnlockSpell,
      onSetDefenseTeam: () => Promise.resolve(), onSetHeroFavorite: () => Promise.resolve(),
    },
  });
  const locked = (reason: string) =>
    [...r.container.ownerDocument.querySelectorAll<HTMLElement>(".ui-box")].find((b) => b.dataset.lockReason === reason);
  return { ...r, onUnlockSpell, locked };
}

describe("a Heroes spell slot the player cannot unlock", () => {
  it("past the hero's own spells: locked, says why, offers no unlock", async () => {
    const { container, locked, onUnlockSpell } = open({ level: 20, unlockedSpells: 2, maxSpells: 2 }, 99_999);
    expect(container.ownerDocument.querySelector('[aria-label="Unlock spell 3"]')).toBeNull();
    const slot = locked("This hero has 2 spells")!;
    expect(slot).toBeTruthy();
    await fireEvent.click(slot);
    expect(container.ownerDocument.querySelector(".ui-confirm-body")).toBeNull();
    expect(onUnlockSpell).not.toHaveBeenCalled();
  });

  it("too low a level or too little Gold: locked with the number that is missing", async () => {
    const low = open({ level: 4, unlockedSpells: 1, maxSpells: 2 }, 99_999);
    expect(low.locked("The hero needs level 5 (now 4)")).toBeTruthy();
    low.unmount();
    const poor = open({ level: 9, unlockedSpells: 1, maxSpells: 2 }, 777);
    const slot = poor.locked("Needs 800 gold (you have 777)")!;
    await fireEvent.click(slot);
    expect(poor.onUnlockSpell).not.toHaveBeenCalled();
  });
});
