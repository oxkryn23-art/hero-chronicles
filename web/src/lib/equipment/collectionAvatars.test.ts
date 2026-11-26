/**
 * The Collection paints the avatars of the page it shows. It used to rely on
 * Heroes having painted every hero's tile avatar; since Heroes paints only
 * the bar page in view, a hero further down the roster drew an empty frame
 * here (2026-10-02 - Frostbo, on a big account).
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/svelte";

const asked: { seedId: string; size: number; framed?: boolean }[] = [];
vi.mock("../ui/heroAvatar", async (orig) => ({
  ...(await orig<typeof import("../ui/heroAvatar")>()),
  warmHeroAvatars: async (specs: typeof asked) => { asked.push(...specs); },
  heroAvatarUrl: () => "",
}));

import Collection from "./Collection.svelte";

// jsdom has no 2D canvas, and the window's backdrop draws on one: a context
// that accepts every call and returns itself is enough for a render.
const fake: unknown = new Proxy(function () {}, { get: () => fake, apply: () => fake, set: () => true });
HTMLCanvasElement.prototype.getContext = (() => fake) as never;
import { avatarOf, avatarMaskOf } from "../heroArt";
import { COLLECTION_GRID as G } from "./heroesLayout";

const hero = (heroId: string, element: string, i: number) => ({
  instanceId: `i${i}`, heroId, name: heroId, rarity: "common", element, heroClass: null, atkLabel: "",
  level: 1, maxLevel: 20, favorite: false, onActiveTeam: false, onDefenseTeam: false, stats: null,
  baseStats: null, unlockedSpells: 1, maxSpells: 3, skills: [], equipped: {}, portraitUrl: null,
  frontUrl: null, avatarUrl: avatarOf(heroId), avatarMaskUrl: avatarMaskOf(heroId),
});

describe("Collection", () => {
  it("asks for the tile avatars of the heroes on the page it shows, at the grid's size", async () => {
    const heroes = [hero("feekfire", "fire", 0), hero("hanca", "fire", 1), hero("frostbo", "ice", 2)];
    render(Collection, { props: { heroes, onOpenHero: () => {}, onClose: () => {} } });
    await new Promise((r) => setTimeout(r, 0));
    // the fire page is the one open
    expect(asked.map((s) => s.seedId).sort()).toEqual(["feekfire", "hanca"]);
    expect(asked.every((s) => s.size === G.size && s.framed)).toBe(true);
  });

  it("shows no level on any tile - only whether the hero is owned", () => {
    const heroes = [{ ...hero("feekfire", "fire", 0), level: 23 }];
    const { container } = render(Collection, { props: { heroes, onOpenHero: () => {}, onClose: () => {} } });
    expect(container.querySelector(".lvt-text")).toBeNull();
    expect(container.textContent).not.toContain("23");
    // a hero the player lacks is still the "?" (2026-10-11), never shown
    expect(container.querySelector(".col-mystery")).not.toBeNull();
  });
});
