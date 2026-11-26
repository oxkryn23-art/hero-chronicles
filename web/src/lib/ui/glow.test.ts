/**
 * An item slot's rarity glow is painted on first ask (2026-10-03). Only the
 * Shop warmed its glows up front, so every other window showed its items on a
 * bare black slot unless the Shop had painted that size first.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("../assetPreload", () => ({
  loadedImage: async (src: string) => ({ src, naturalWidth: 64, width: 64, height: 64 }),
}));
const masks: unknown[] = [];
vi.mock("../rarityGlow", () => ({
  paintRarityGlow: (rarity: string, w: number, _h: number, _f: unknown, _i: number, keepClear: unknown = null) => {
    masks.push(keepClear);
    const name = `glow/${rarity}-${w}${keepClear ? `/${keepClear}` : ""}`;
    // jsdom has no worker: pngEncode.ts encodes with toDataURL
    return { toDataURL: () => `data:${name}` };
  },
  itemSilhouette: (icon: { src: string }, w: number, _h: number, box: { x: number; y: number; w: number }, grow: number) =>
    `mask(${icon.src}@${box.x},${box.y},${box.w}+${grow}in${w})`,
  keepClearGrow: (size: number) => Math.round(size / 25),
}));
const bumps: number[] = [];
vi.mock("./stageContext.svelte", () => ({ bumpPaint: () => bumps.push(1) }));

import { glowUrl, warmGlows } from "./glow";

describe("glowUrl", () => {
  it("paints a glow nobody warmed, then hands it out and asks the readers to look again", async () => {
    expect(glowUrl("rare", 132)).toBe("");
    await vi.waitFor(() => expect(bumps.length).toBe(1));
    expect(glowUrl("rare", 132)).toBe("data:glow/rare-132");
  });

  it("paints each one once, however often it is asked for while it paints", async () => {
    bumps.length = 0;
    glowUrl("epic", 90); glowUrl("epic", 90); glowUrl("epic", 90);
    await vi.waitFor(() => expect(glowUrl("epic", 90)).toBe("data:glow/epic-90"));
    expect(bumps.length).toBe(1);
  });

  // The developer, 2026-10-12: the dots must not lie over an item in ANY slot,
  // not only in the item panel.
  it("keeps the shards off the slot's own icon, where the tile draws it", async () => {
    const clear = { iconUrl: "/items/sword.png", iconSize: 100, offsetY: 4 };
    // Before the masked one lands, the plain glow stands in.
    glowUrl("legendary", 128, clear);
    await vi.waitFor(() => expect(glowUrl("legendary", 128, clear)).toContain("mask("));
    // Centred 100 px icon in a 128 slot, 4 px down: (14, 18). Grown by the
    // painter's own keepClearGrow for 128.
    expect(glowUrl("legendary", 128, clear)).toBe("data:glow/legendary-128/mask(/items/sword.png@14,18,100+5in128)");
  });

  it("paints a glow per icon, so two items in one size do not share a mask", async () => {
    const a = { iconUrl: "/items/a.png", iconSize: 80 };
    const b = { iconUrl: "/items/b.png", iconSize: 80 };
    glowUrl("rare", 96, a); glowUrl("rare", 96, b);
    await vi.waitFor(() => {
      expect(glowUrl("rare", 96, a)).toContain("/items/a.png");
      expect(glowUrl("rare", 96, b)).toContain("/items/b.png");
    });
  });

  // the encode itself is pngEncode.ts's, in a worker (pngEncode.test.ts)
});
