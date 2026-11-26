/**
 * The victory chest's hero panels draw the head avatar, not the portrait.
 *
 * Until 2026-09-30 every panel showed the old .jpg - a variant as its base,
 * uncoloured. What is checked is the spec the panel paints from: only
 * heroArt.ts's avatarOf produces that url, and the seed and the aura must be
 * the variant's own, not its base's.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chestAvatarSpec, CHEST_AVATAR_PX } from "./chestHeroes";

describe("chestAvatarSpec", () => {
  it("a variant: its base's head and mask, its own seed, its element's aura, a plain square", () => {
    const spec = chestAvatarSpec({ id: "feekfire", element: "fire" });
    expect(spec).not.toBeNull();
    expect(spec!.avatarUrl).toMatch(/^\/heroes\/avatars\/feekin\.png\?v=\d+$/);
    expect(spec!.avatarMaskUrl).toMatch(/^\/heroes\/avatars\/feekin_mask\.png\?v=\d+$/);
    expect(spec!.seedId).toBe("feekfire");
    expect(spec!.element).toBe("fire");
    expect(spec!.framed).toBe(false);
    expect(spec!.size).toBe(CHEST_AVATAR_PX);
  });

  it("a hero with no avatar gets none, and the panel keeps its portrait", () => {
    expect(chestAvatarSpec({ id: "skeleton", element: "dark" })).toBeNull();
  });

  it("the panel paints from it and falls back to HeroArt only when there is no avatar", () => {
    const src = readFileSync(resolve(__dirname, "ChestReward.svelte"), "utf8");
    expect(src).toMatch(/chestAvatarSpec\(h\)/);
    expect(src).toMatch(/\{#if avatarOfHero\(h\)\}[\s\S]*?\{:else\}\s*<HeroArt /);
  });
});
