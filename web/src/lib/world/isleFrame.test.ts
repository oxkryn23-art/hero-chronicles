/**
 * The box the map stands in behind the PC region menu, and how the pins stand in it.
 * The numbers in `pinParts` are Adventure.svelte's CSS for a pin in each of its looks;
 * tools/adventure_map/isle_flight.cjs reads the same from the DOM.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isleFrame, isleView, NELYCHBO_ISLE } from "./isleFrame";

const SIZES = [[1920, 1080], [1366, 768], [1280, 680], [2560, 1440]] as const;
/** The plaque's whole frame on the map's art, measured off it (not its writing area). */
const PLAQUE = { cx: 0.4595, cy: 0.8866, hw: 0.0438, hh: 0.0179 };

/** A pin's gem (its turned square's bounds) and the "Cleared" over it, relative to the pin's point. */
function pinParts(windowW: number, look: "lock" | "cur" | "done", boss: boolean) {
  const small = windowW < 1600;
  const gem = boss ? (small ? 68 : 92) : look === "cur" ? (small ? 54 : 72) : small ? 44 : 58;
  // the column: gem, the name's margin, the name's height
  const below = small ? 8 + 21 : 12 + 26;
  const top = -(gem + below) / 2;
  const half = gem * Math.SQRT1_2 + (small ? 2 : 3);
  const middle = top + gem / 2;
  return { top: Math.min(middle - half, look === "done" ? top - (small ? 20 : 26) : Infinity), bottom: -top, half: Math.max(half, small ? 62 : 80) };
}

describe("the box and the camera", () => {
  it("draws the map's box where the frame says, to the pixel, at every size", () => {
    for (const [W, H] of SIZES) {
      const f = isleFrame(W, H, NELYCHBO_ISLE.focus);
      const scale = Math.max(W / 4096, H / 2284);
      const map = { x: W / 2 - (4096 * scale) / 2, y: H / 2 - (2284 * scale) / 2, w: 4096 * scale, h: 2284 * scale };
      const v = isleView(f, map, W, H);
      expect((map.x - v.x) * v.zoom + W / 2, `left at ${W}`).toBeCloseTo(f.left, 6);
      expect((map.y + map.h - v.y) * v.zoom + H / 2, `foot at ${W}`).toBeCloseTo(H, 6);
      expect(map.w * v.zoom, `width at ${W}`).toBeCloseTo(f.mw, 6);
    }
  });
  it("puts the focus in the middle of the space left of the menu", () => {
    for (const [W, H] of SIZES) {
      const f = isleFrame(W, H, NELYCHBO_ISLE.focus);
      expect(f.left + NELYCHBO_ISLE.focus * f.mw).toBeCloseTo(f.free / 2, 6);
    }
  });
  it("is the region menu's own width, as Adventure's CSS has it", () => {
    const css = readFileSync(resolve(process.cwd(), "src/lib/Adventure.svelte"), "utf8");
    expect(css).toContain("--rm-top: calc(var(--pc-top) + 18px + 64px + 14px);");
    expect(css).toContain("--rm-w: min(560px, calc((100vh - var(--rm-top) - 18px) * (1728 / 2304)));");
  });
});

describe("the pins", () => {
  it("none stands on the plaque's frame, in any look, at any size", () => {
    for (const [W, H] of SIZES) {
      const f = isleFrame(W, H, NELYCHBO_ISLE.focus);
      const P = {
        l: (PLAQUE.cx - PLAQUE.hw) * f.mw, r: (PLAQUE.cx + PLAQUE.hw) * f.mw,
        t: (PLAQUE.cy - PLAQUE.hh) * f.mh, b: (PLAQUE.cy + PLAQUE.hh) * f.mh,
      };
      NELYCHBO_ISLE.pins.forEach((p, i) => {
        for (const look of ["lock", "cur", "done"] as const) {
          const b = pinParts(W, look, i === NELYCHBO_ISLE.pins.length - 1);
          const x = p.x * f.mw, y = p.y * f.mh;
          const clear = x + b.half <= P.l || x - b.half >= P.r || y + b.bottom <= P.t || y + b.top >= P.b;
          expect(clear, `pin ${i + 1}, ${look}, at ${W}x${H}`).toBe(true);
        }
      });
    }
  });
  it("and none runs off the window's foot", () => {
    for (const [W, H] of SIZES) {
      const f = isleFrame(W, H, NELYCHBO_ISLE.focus);
      for (const p of NELYCHBO_ISLE.pins) {
        const b = pinParts(W, "cur", false);
        expect(f.top + p.y * f.mh + b.bottom, `at ${W}x${H}`).toBeLessThanOrEqual(H);
      }
    }
  });
});
