/**
 * The Heroes screen's DEFENSE tab: a press on a hero standing in one of the
 * team's slots takes it off the team (the developer, 2026-10-12) - the bar's
 * toggle is no longer the only way out.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Heroes from "./Heroes.svelte";
import type { AccountView } from "../api";

const hero = (instanceId: string, name: string) => ({
  instanceId, heroId: "flena", name, rarity: "common", element: "fire", level: 1, maxLevel: 20, skills: [],
});
// The guild's list differs on purpose: a slot reading it would show Cyra.
const account = {
  id: "me", gold: 0, heroes: [hero("h1", "Arno"), hero("h2", "Bera"), hero("h3", "Cyra")],
  activeTeam: ["h1"], defenseTeam: ["h1", "h2"], guildDefenseTeam: ["h3"], gear: [],
} as unknown as AccountView;

describe("a hero in a Heroes defense slot", () => {
  it("is taken off the team by a press on the slot itself", async () => {
    const onSetDefenseTeam = vi.fn(() => Promise.resolve());
    render(Heroes, {
      props: {
        account, onOpenEquipment: () => {}, onUnlockSpell: () => Promise.resolve(),
        onSetDefenseTeam, onSetHeroFavorite: () => Promise.resolve(),
      },
    });
    await fireEvent.click(screen.getByRole("button", { name: "DEFENSE" }));
    expect(screen.queryByRole("button", { name: "Remove Cyra from the defense team" })).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Remove Bera from the defense team" }));
    expect(onSetDefenseTeam).toHaveBeenCalledWith(["h1"]);
  });
});
