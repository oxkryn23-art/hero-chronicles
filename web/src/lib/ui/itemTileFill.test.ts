/**
 * An item slot's background reaches its frame (the developer, 2026-11-01). The
 * glow is cut to frame_slot's interior, which ends ~4 % in: right under the
 * printed line, and an empty rim under the kit's CSS line on the tile's edge
 * (973d1c68). In a kit window it fills the tile up to that line; everywhere else
 * the phone's tile stays as it was.
 */
import { render } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const painted: { frame: unknown }[] = [];
vi.mock("../assetPreload", () => ({
  loadedImage: async (src: string) => ({ src, naturalWidth: 64, width: 64, height: 64 }),
}));
vi.mock("../rarityGlow", async (real) => ({
  ...(await real<typeof import("../rarityGlow")>()),
  paintRarityGlow: (rarity: string, _w: number, _h: number, frame: unknown) => {
    painted.push({ frame });
    return { toDataURL: () => `data:glow/${rarity}${frame ? "/cut" : "/full"}` };
  },
  itemSilhouette: () => "mask",
}));

import ItemTile from "./ItemTile.svelte";
import Fixture from "./itemTileFill.fixture.svelte";
import { glowUrl } from "./glow";

beforeEach(() => { painted.length = 0; });

describe("the glow's own two shapes", () => {
  it("cuts by frame_slot unless it is asked for the whole tile", async () => {
    glowUrl("rare", 77);
    await vi.waitFor(() => expect(glowUrl("rare", 77)).toBe("data:glow/rare/cut"));
    expect(painted.at(-1)!.frame).toBeTruthy();
    glowUrl("rare", 77, null, true);
    await vi.waitFor(() => expect(glowUrl("rare", 77, null, true)).toBe("data:glow/rare/full"));
    expect(painted.at(-1)!.frame).toBeNull();
    // and the two are not one cache row
    expect(glowUrl("rare", 77)).toBe("data:glow/rare/cut");
  });
});

describe("the item panel's tile", () => {
  it("beside a kit window takes the whole-tile glow, on the PC layout only", () => {
    const src = readFileSync(resolve(__dirname, "../ItemInfo.svelte"), "utf8");
    expect(src).toMatch(/paintRarityGlow\(glowKind, GLOW_PX, GLOW_PX, kitTile \? null : frame, 26, clear\)/);
    expect(src).toMatch(/kitTile = \$derived\(kitOwner && pcLayoutActive\(\)\)/);
    expect(src).toMatch(/\.kit \.tile \.glow \{ inset: 1px;/);
  });
});

describe("an item tile", () => {
  const glowOf = (c: HTMLElement) => c.querySelector<HTMLImageElement>(".ui-glow");

  it("in a kit window fills up to the line, and leaves the line uncovered", async () => {
    const { container } = render(Fixture, { props: { kit: true, rarity: "epic", size: 91 } });
    await vi.waitFor(() => expect(glowOf(container)?.getAttribute("src")).toBe("data:glow/epic/full"));
    expect(glowOf(container)!.classList.contains("ui-glow-kit")).toBe(true);
    expect(container.querySelector(".ui-kit-slot")).not.toBeNull();
  });

  it("outside a kit window stays cut to the printed frame", async () => {
    const { container } = render(ItemTile, { props: { x: 0, y: 0, size: 93, rarity: "epic" } });
    await vi.waitFor(() => expect(glowOf(container)?.getAttribute("src")).toBe("data:glow/epic/cut"));
    expect(glowOf(container)!.classList.contains("ui-glow-kit")).toBe(false);
    expect(container.querySelector(".ui-kit-slot")).toBeNull();
  });
});
