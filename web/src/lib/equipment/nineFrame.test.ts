/**
 * `nineFrame` may not draw a 9-slice below its own corners.
 *
 * Phaser's NineSlice has a minimum of `leftWidth + rightWidth` by
 * `topHeight + bottomHeight` (INSET * 2 = 52 here) and does not clamp: under it
 * the top and bottom edge slices each span the whole box and paint over each
 * other, so a small button gets a SECOND line inside its frame. That shipped on
 * the 26 px COPY button, the 36 px guild search field and the 44 px
 * delete-account field.
 *
 * Testable without a browser the way confirmWindow.test.ts is: the function only
 * calls `scene.add.nineslice`, so a recording stub captures exactly what it asks
 * for. The size asked of Phaser is what matters — a stub cannot render — so the
 * assertions are: nothing is ever requested below the floor, and scale × request
 * comes back out as the size the caller wanted.
 */
import { describe, it, expect } from "vitest";
import { nineFrame, INSET } from "./shared.js";

const FLOOR = INSET * 2;

function recordingScene() {
  const calls: { w: number; h: number; key: string; scale: number; originX: number; originY: number }[] = [];
  const scene = {
    add: {
      nineslice: (x: number, y: number, key: string, _f: unknown, w: number, h: number) => {
        const call = { w, h, key, scale: 1, originX: -1, originY: -1 };
        calls.push(call);
        const o = {
          setOrigin: (ox: number, oy: number) => { call.originX = ox; call.originY = oy; return o; },
          setScale: (s: number) => { call.scale = s; return o; },
          setTint: () => o,
        };
        return o;
      },
    },
  };
  return { scene, calls };
}

describe("nineFrame", () => {
  it("draws a frame at or above the 9-slice floor exactly as asked, unscaled", () => {
    const { scene, calls } = recordingScene();
    nineFrame(scene, 10, 20, 190, 62, "frame_button");
    nineFrame(scene, 0, 0, FLOOR, FLOOR, "frame_button");
    expect(calls[0]).toMatchObject({ w: 190, h: 62, scale: 1 });
    expect(calls[1]).toMatchObject({ w: FLOOR, h: FLOOR, scale: 1 });
  });

  it("never asks Phaser for a box below its own corners, and still covers the box the caller wanted", () => {
    const { scene, calls } = recordingScene();
    // The three real sizes that shipped a double line, the account buttons'
    // own 46 px (under the floor too, and nobody had reported it), and a
    // narrow one, where it is the WIDTH that is below the corners.
    const sizes = [[74, 26], [200, 36], [320, 44], [190, 46], [20, 80]];
    for (const [w, h] of sizes) {
      nineFrame(scene, 0, 0, w!, h!, "frame_button");
    }
    for (const [i, [w, h]] of sizes.entries()) {
      const c = calls[i]!;
      expect(c.w, `${w}x${h} width`).toBeGreaterThanOrEqual(FLOOR);
      expect(c.h, `${w}x${h} height`).toBeGreaterThanOrEqual(FLOOR);
      // Scaled down, it covers exactly the box that was asked for.
      expect(c.w * c.scale).toBeCloseTo(w, 6);
      expect(c.h * c.scale).toBeCloseTo(h, 6);
    }
  });

  it("keeps the top-left origin, so every caller's x/y still means the frame's corner", () => {
    const { scene, calls } = recordingScene();
    nineFrame(scene, 5, 6, 74, 26, "frame_button");
    nineFrame(scene, 5, 6, 190, 46, "frame_button");
    expect(calls.map((c) => [c.originX, c.originY])).toEqual([[0, 0], [0, 0]]);
  });
});
