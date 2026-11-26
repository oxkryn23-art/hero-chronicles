/**
 * The x10 summon grid draws each pull as its head avatar, not the portrait.
 *
 * Until 2026-09-30 every tile showed the old .jpg - a variant as its base,
 * uncoloured. Checked: the spec each tile is painted from (only heroArt.ts's
 * avatarOf produces that url; seed and aura are the variant's own), and that
 * the wrapper hands the painted avatar to the scene under the portrait's key.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gridAvatarSpec, GRID_AVATAR_PX } from "./gridAvatars";

describe("gridAvatarSpec", () => {
  it("a variant: its base's head and mask, its own seed, its element's aura, the tile's interior", () => {
    const spec = gridAvatarSpec({ heroId: "feeklite", element: "light" });
    expect(spec).not.toBeNull();
    expect(spec!.avatarUrl).toMatch(/^\/heroes\/avatars\/feekin\.png\?v=\d+$/);
    expect(spec!.avatarMaskUrl).toMatch(/^\/heroes\/avatars\/feekin_mask\.png\?v=\d+$/);
    expect(spec!.seedId).toBe("feeklite");
    expect(spec!.element).toBe("light");
    expect(spec!.framed).toBe(false);
    expect(spec!.size).toBe(GRID_AVATAR_PX);
  });

  it("a pull with no avatar gets none, and its tile keeps the portrait", () => {
    expect(gridAvatarSpec({ heroId: "skeleton", element: "dark" })).toBeNull();
  });

  it("the wrapper puts the painted avatar under the portrait's key, the portrait only as the fallback", () => {
    const src = readFileSync(resolve(__dirname, "..", "SummonResultScene.svelte"), "utf8");
    expect(src).toMatch(/\(spec && heroAvatarUrl\(spec\)\) \|\| portraitOf\(p\.heroId\)/);
    expect(src).toMatch(/sources\[`portrait_\$\{p\.summonId\}`\] = art/);
  });
});
