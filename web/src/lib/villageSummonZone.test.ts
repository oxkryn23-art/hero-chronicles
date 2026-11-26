/**
 * The Summon Platform can be pressed - and pointed at - while the Phaser
 * village is not running.
 *
 * Seen 2026-10-04 under load: "Open the Summon Platform." with no pointer for
 * two minutes over a village that looked fully drawn. A forced WebGL context
 * loss reproduces the missing pointer: the village reboots its game, and
 * until the new scene has drawn there is no platform zone at all - with no
 * WebGL from the start there never is one. The static picture shows the
 * platform either way.
 */

import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearTargets, pickTarget } from "./tutorial/targets";
import { redRegion, summonEllipse, SUMMON_OFFSET_X, SUMMON_SCALE } from "./villageSummonZone";

vi.mock("./villageSummonZone", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./villageSummonZone")>()),
  // jsdom loads no images: the stand-in is handed the zone the mask would give
  summonZoneFromMask: vi.fn(async () => ({ cx: 0.6, cy: 0.5, rx: 0.08, ry: 0.05 })),
}));

afterEach(() => clearTargets());

describe("the Summon Platform's zone", () => {
  it("is the red blob's bounding ellipse, nudged and scaled", () => {
    // a 10x10 sample with a red block at x 2..5, y 4..7 (alpha 255)
    const sw = 10, sh = 10, px = new Uint8ClampedArray(sw * sh * 4);
    for (let y = 4; y <= 7; y++) for (let x = 2; x <= 5; x++) px.set([220, 30, 30, 255], (y * sw + x) * 4);
    const r = redRegion(px, sw, sh, 1000, 500)!;
    expect(r).toEqual({ cx: 350, cy: 275, rx: 150, ry: 75 });
    expect(summonEllipse(r, 2)).toEqual({ cx: 350 + SUMMON_OFFSET_X * 2, cy: 275, rx: 150 * SUMMON_SCALE, ry: 75 * SUMMON_SCALE });
    expect(redRegion(new Uint8ClampedArray(sw * sh * 4), sw, sh, 1000, 500)).toBeNull();
  });

  it("the scene's own zone is computed by the same two functions", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(process.cwd(), "src", "lib", "VillageScene.svelte"), "utf8");
    expect(src).toMatch(/const region = redRegion\(ctx\.getImageData\(0, 0, sw, sh\)\.data, sw, sh, W, H\);/);
    expect(src).toMatch(/const \{ cx, cy, rx, ry \} = summonEllipse\(sm, SS\);/);
    // ...and no second copy of the tweak in the scene
    expect(src).not.toMatch(/const SUMMON_(OFFSET_X|OFFSET_Y|SCALE)\s*=/);
  });
});

describe("the village without its Phaser scene", () => {
  it("still has a Summon Platform the player can press and the tutorial can point at", async () => {
    const VillageScene = (await import("./VillageScene.svelte")).default;
    const onSummon = vi.fn();
    const { container } = render(VillageScene, { props: { onSummon } });
    const button = await waitFor(() => {
      const b = container.querySelector<HTMLButtonElement>("button[aria-label='Summon Platform']");
      expect(b).toBeTruthy();
      return b!;
    });
    button.getBoundingClientRect = () => ({ left: 500, top: 300, width: 120, height: 60, right: 620, bottom: 360, x: 500, y: 300, toJSON: () => ({}) });
    expect(pickTarget(["village-summon"], () => button)?.id).toBe("village-summon");
    await fireEvent.click(button);
    expect(onSummon).toHaveBeenCalledTimes(1);
  });
});
