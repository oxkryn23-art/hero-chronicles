/**
 * "Every hit looks a little different - no one same pattern for all" (the
 * developer, 2026-10-11): impactVariety.ts picks a frame of the cut strip that
 * no recent hit used, and lays its pieces out anew each time.
 */
import { describe, expect, it } from "vitest";
import { impactPieces, RECENT_AVOID, smokeImpact, VariedFrames } from "./impactVariety";
import { PAINTED, paintedKey, registerPainted, _resetPainted } from "./paintedVfx";

/** A seeded generator, so a failure repeats. */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe("VariedFrames", () => {
  it("never gives one of a strip's last RECENT_AVOID frames again", () => {
    const v = new VariedFrames(lcg(3));
    const seq = Array.from({ length: 400 }, () => v.pick("s", 16));
    for (let i = 1; i < seq.length; i++) {
      const recent = seq.slice(Math.max(0, i - RECENT_AVOID), i);
      expect(recent, `pick ${i}`).not.toContain(seq[i]);
    }
  });

  it("uses the whole strip, not a few favourites", () => {
    const v = new VariedFrames(lcg(9));
    const seen = new Set(Array.from({ length: 200 }, () => v.pick("s", 16)));
    expect(seen.size).toBe(16);
  });

  it("keeps each strip's memory apart, and a strip shorter than the memory still alternates", () => {
    const v = new VariedFrames(lcg(1));
    const two = Array.from({ length: 20 }, () => v.pick("pair", 2));
    for (let i = 1; i < two.length; i++) expect(two[i]).not.toBe(two[i - 1]);
    expect(v.pick("still", 1)).toBe(0);
  });
});

describe("impactPieces", () => {
  it("a main piece in the middle and its satellites round it, laid out anew each hit", () => {
    const r = lcg(5);
    const a = impactPieces(2, r), b = impactPieces(2, r);
    expect(a[0]).toEqual({ dx: 0, dy: 0, size: 1, delay: 0 });
    expect(a).toHaveLength(3);
    for (const p of a.slice(1)) {
      expect(Math.hypot(p.dx, p.dy / 0.75)).toBeGreaterThan(0.17);
      expect(p.size).toBeLessThan(1);
    }
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });
});

describe("smokeImpact", () => {
  /** Just enough of a Phaser scene: images remember their frame. */
  function fakeScene() {
    const images: { frame: unknown }[] = [];
    const key = paintedKey("imp_smoke");
    const scene = {
      textures: {
        exists: (k: string) => k === key,
        get: () => ({ getSourceImage: () => ({ width: 256 * PAINTED.imp_smoke.frames, height: 256 }), add: () => {} }),
      },
      anims: { exists: () => true, create: () => {} },
      add: {
        image: (_x: number, _y: number, _k: string, frame?: unknown) => {
          const o = { frame, y: 0, setDepth: () => o, setScale: () => o, setRotation: () => o, setAlpha: () => o, destroy: () => {} };
          images.push(o);
          return o;
        },
      },
      tweens: { add: () => {} },
    };
    return { scene, images, key };
  }

  it("draws pieces of the strip, and two hits in a row never open on the same frame", () => {
    _resetPainted();
    const { scene, images, key } = fakeScene();
    registerPainted(scene as never, [{ name: "imp_smoke", key, url: "x" }]);
    const mains: unknown[] = [];
    for (let i = 0; i < 30; i++) {
      const before = images.length;
      expect(smokeImpact(scene, "imp_smoke", 0, 0, 1, 100, { satellites: 2 })).toBe(true);
      expect(images.length - before).toBe(3);
      mains.push(images[before]!.frame);
    }
    for (let i = 1; i < mains.length; i++) expect(mains[i]).not.toBe(mains[i - 1]);
    expect(new Set(mains).size).toBeGreaterThan(8);
    _resetPainted();
  });

  it("says false without its picture, so the caller can fall back", () => {
    _resetPainted();
    const { scene } = fakeScene();
    expect(smokeImpact(scene, "imp_smoke", 0, 0, 1, 100)).toBe(false);
  });
});
