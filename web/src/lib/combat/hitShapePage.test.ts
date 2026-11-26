/**
 * A fighter's hit shape is read from its idle sheet once per PAGE, not once
 * per battle (BattleSpriteScene.js hitShapeFor): every battle is a new scene,
 * and drawing a whole sheet down on the CPU cost each battle's start ~160 ms
 * on a PC and ~1.5 s on a phone profile (2026-11-02). The sheet's versioned
 * URL names its bytes, so a new version is read again.
 */
import { describe, it, expect, beforeAll } from "vitest";

/** Every drawImage the scene made: a read of a sheet. */
let draws = 0;
if (typeof HTMLCanvasElement !== "undefined") {
  // Phaser's module load probes a 2d canvas, which jsdom does not have (BattleSpriteScene.test.ts)
  const fakeCtx = {
    fillStyle: "", globalCompositeOperation: "source-over",
    fillRect() {}, putImageData() {},
    drawImage() { draws++; },
    getImageData(_x: number, _y: number, w: number, h: number) { return { data: new Uint8ClampedArray(w * h * 4).fill(255) }; },
  };
  const orig = HTMLCanvasElement.prototype.getContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HTMLCanvasElement.prototype as any).getContext = function (type: string, opts?: unknown) {
    if (type === "2d") return fakeCtx;
    return orig.call(this, type as never, opts as never);
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let SceneClass: any;
beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  SceneClass = (await import("./BattleSpriteScene.js")).BattleSpriteScene;
}, 30_000);

/** A battle's scene with one idle sheet of 2 x 2 frames on the GPU. */
function battle() {
  const sc = new SceneClass();
  const frame = { cutWidth: 100, cutHeight: 150 };
  sc.textures = { exists: () => true, get: () => ({ getSourceImage: () => ({ width: 200, height: 300 }), get: () => frame }) };
  return sc;
}

describe("a sheet's hit shape, once per page", () => {
  it("the next battle takes the shape the first one read, without reading the sheet again", () => {
    const url = `/sprites/packed/pagetest_front_idle.png?v=${Math.random()}`;
    draws = 0;
    const first = battle().hitShapeFor("pagetest_front_idle", 4, url);
    expect(first).not.toBeNull();
    expect(draws).toBe(1);
    const again = battle().hitShapeFor("pagetest_front_idle", 4, url);
    expect(again).toBe(first);
    expect(draws).toBe(1);
  });

  it("another version of the sheet is read again", () => {
    const url = `/sprites/packed/pagetest_back_idle.png?v=${Math.random()}`;
    draws = 0;
    battle().hitShapeFor("pagetest_back_idle", 4, url);
    battle().hitShapeFor("pagetest_back_idle", 4, `${url}x`);
    expect(draws).toBe(2);
  });
});
