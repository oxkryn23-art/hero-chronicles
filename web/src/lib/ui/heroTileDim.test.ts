/**
 * A locked (dimmed) hero tile shows its head avatar, darkened like the
 * portrait it used to fall back to.
 *
 * Until 2026-09-30 `dim` skipped the avatar outright, so every locked hero -
 * the Sacrifice Hall's team members - kept the old portrait, a variant as its
 * base, uncoloured. The painter itself needs WebGL, which jsdom has not got,
 * so the tile is checked against a stand-in that echoes the spec it was asked
 * for, and the darkening is checked on raw pixels.
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/svelte";

const asked: Record<string, unknown>[] = [];
vi.mock("./heroAvatar", async (orig) => ({
  ...(await orig<typeof import("./heroAvatar")>()),
  heroAvatarUrl: (s: Record<string, unknown>) => {
    asked.push(s);
    return `painted:${s.seedId}:${s.dim ? "dim" : "lit"}`;
  },
}));

import HeroTile from "./HeroTile.svelte";
import { DIM_TINT } from "./heroAvatar";
import { dimPixels } from "../bake/paintArt";

const hero = {
  name: "Firekik", element: "fire", heroId: "feekfire",
  portraitUrl: null, // a hero with an avatar has no portrait
  avatarUrl: "/heroes/avatars/feekin.png?v=3", avatarMaskUrl: "/heroes/avatars/feekin_mask.png?v=3",
};

describe("a dimmed hero tile", () => {
  it("draws the avatar, asked for dimmed, and not the portrait", () => {
    const { container } = render(HeroTile, { props: { x: 0, y: 0, size: 72, hero, dim: true } });
    const img = container.querySelector(".ui-herotile-avatar") as HTMLImageElement | null;
    expect(img?.getAttribute("src")).toBe("painted:feekfire:dim");
    expect(container.querySelector(".ui-herotile-mask")).toBeNull();
    expect(asked.some((s) => s.seedId === "feekfire" && s.dim === true)).toBe(true);
  });

  it("an undimmed tile asks for the lit avatar - the two are different pictures", () => {
    const { container } = render(HeroTile, { props: { x: 0, y: 0, size: 72, hero } });
    expect(container.querySelector(".ui-herotile-avatar")?.getAttribute("src")).toBe("painted:feekfire:lit");
  });
});

describe("dimPixels", () => {
  it("multiplies colour by the portrait's own tint and leaves alpha alone", () => {
    const px = new Uint8ClampedArray([255, 255, 255, 200, 100, 0, 50, 255]);
    dimPixels(px, DIM_TINT);
    // 0x55 0x5a 0x66 - white becomes the tint itself
    expect([...px]).toEqual([0x55, 0x5a, 0x66, 200, Math.round(100 * 0x55 / 255), 0, Math.round(50 * 0x66 / 255), 255]);
    expect(DIM_TINT).toBe(0x555a66);
  });
});
