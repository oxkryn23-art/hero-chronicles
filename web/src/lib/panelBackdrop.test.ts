/**
 * The panel backdrop's recipe. Both renderers — the Phaser scenes and the DOM
 * kit — fill their panels from this one painter, and the whole point of it
 * living in its own module is that a change to one side cannot leave the other
 * behind.
 *
 * jsdom has no 2D canvas, so the painter is driven with a recording context
 * instead: what matters is WHICH calls it makes, not the bytes they produce,
 * and the bytes were already checked against the live Phaser render.
 */
import { describe, it, expect } from "vitest";
import {
  paintPanelBackdrop, backdropTextureSize, BACKDROP_DOWNSCALE,
  BACKDROP_CENTRE, BACKDROP_EDGE,
} from "./panelBackdrop";

function recordingContext() {
  const calls: string[] = [];
  const stops: [number, string][] = [];
  const gradient = {
    addColorStop(offset: number, color: string) {
      stops.push([offset, color]);
    },
  };
  const ctx = {
    calls,
    stops,
    fillStyle: null as unknown,
    createRadialGradient(...a: number[]) {
      calls.push(`createRadialGradient(${a.join(",")})`);
      return gradient;
    },
    fillRect(...a: number[]) {
      calls.push(`fillRect(${a.join(",")})`);
    },
    getImageData() {
      calls.push("getImageData");
      return { data: new Uint8ClampedArray(4) };
    },
    putImageData() {
      calls.push("putImageData");
    },
  };
  return ctx;
}

describe("the texture the backdrop is painted into", () => {
  it("is a quarter of the panel per axis, rounded up", () => {
    expect(backdropTextureSize(1296, 712)).toEqual({ tw: 324, th: 178 });
    expect(backdropTextureSize(101, 101)).toEqual({ tw: 26, th: 26 });
    expect(BACKDROP_DOWNSCALE).toBe(4);
  });

  it("never collapses below 2px, so it can still be stretched", () => {
    // A 1px texture has nothing to interpolate between and would come out flat.
    expect(backdropTextureSize(1, 1)).toEqual({ tw: 2, th: 2 });
    expect(backdropTextureSize(0, 0)).toEqual({ tw: 2, th: 2 });
  });
});

describe("what the painter draws", () => {
  it("is a radial gradient from the centre colour out to the edge one", () => {
    const ctx = recordingContext();
    paintPanelBackdrop(ctx as never, 100, 50);
    // Centred, and reaching exactly to the corner — a shorter radius would
    // leave the corners flat at the edge colour.
    expect(ctx.calls[0]).toBe(`createRadialGradient(50,25,0,50,25,${Math.sqrt(50 * 50 + 25 * 25)})`);
    expect(ctx.stops).toEqual([[0, BACKDROP_CENTRE], [1, BACKDROP_EDGE]]);
    expect(ctx.fillStyle, "the gradient is what gets filled").not.toBeNull();
    expect(ctx.calls).toContain("fillRect(0,0,100,50)");
  });

  it("touches no pixels — the stripes are gone, and with them the per-pixel pass", () => {
    // The nine vertical stripe periods were applied by reading the texture
    // back, walking every pixel and writing it again. The developer dropped
    // them on 2026-09-18; this is what proves the pass went with them, on both
    // renderers at once.
    const ctx = recordingContext();
    paintPanelBackdrop(ctx as never, 400, 400);
    expect(ctx.calls).not.toContain("getImageData");
    expect(ctx.calls).not.toContain("putImageData");
    expect(ctx.calls).toHaveLength(2);
  });
});
