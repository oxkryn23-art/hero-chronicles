/**
 * Phaser's image files decoded with createImageBitmap in a game that opted in, and a big bitmap let go
 * once its texture is made (phaserBitmaps.ts). On a stand-in of Phaser's two file classes.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installBitmapImages, useBitmapImages } from "./phaserBitmaps";

class FakeBitmap { closed = false; constructor(public width: number, public height: number) {} close() { this.closed = true; } }

/** Phaser's ImageFile and SpriteSheetFile as far as the hook reads them. */
function fakePhaser() {
  const log: string[] = [];
  function ImageFile(this: Record<string, unknown>) {}
  ImageFile.prototype.onProcess = function (this: { key: string }) { log.push(`own ${this.key}`); };
  ImageFile.prototype.addToCache = function (this: { cache: { add: (k: string, d: unknown) => void }; key: string; data: unknown }) { this.cache.add(this.key, this.data); };
  function SpriteSheetFile(this: Record<string, unknown>) {}
  SpriteSheetFile.prototype = Object.create(ImageFile.prototype);
  SpriteSheetFile.prototype.addToCache = function (this: { cache: { add: (k: string, d: unknown) => void }; key: string; data: unknown }) { this.cache.add(this.key, this.data); };
  return { log, Phaser: { Loader: { FILE_PROCESSING: 7, FileTypes: { ImageFile, SpriteSheetFile } } } };
}

/** A file of `T` loaded by `game`, its texture cache a map of key -> { source: [{ image, glTexture }] }. */
function file(T: { prototype: object }, game: object, key: string, blob: unknown, config?: object) {
  const textures = new Map<string, { source: { image: unknown; glTexture: { pixels: unknown } }[] }>();
  const f = Object.assign(Object.create(T.prototype), {
    key, config, state: 0, xhrLoader: { response: blob }, loader: { systems: { game } },
    cache: { add: (k: string, d: unknown) => textures.set(k, { source: [{ image: d, glTexture: { pixels: d } }] }), get: (k: string) => textures.get(k) },
    completed: 0, onProcessComplete() { this.completed++; },
  });
  return { f, textures };
}

const saved = { cib: globalThis.createImageBitmap, ib: (globalThis as { ImageBitmap?: unknown }).ImageBitmap };
let made: { size: [number, number]; opts: unknown }[] = [];
beforeEach(() => {
  made = [];
  Object.assign(globalThis, {
    ImageBitmap: FakeBitmap,
    createImageBitmap: async (blob: Blob & { size2?: [number, number] }, opts: unknown) => {
      const size = (blob as unknown as { dims: [number, number] }).dims;
      made.push({ size, opts });
      return new FakeBitmap(size[0], size[1]);
    },
  });
});
afterEach(() => Object.assign(globalThis, { createImageBitmap: saved.cib, ImageBitmap: saved.ib }));

const blobOf = (w: number, h: number) => Object.assign(new Blob(["x"]), { dims: [w, h] as [number, number] });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("Phaser's images as bitmaps", () => {
  it("a game that did not opt in loads as Phaser does", async () => {
    const { Phaser, log } = fakePhaser();
    installBitmapImages(Phaser);
    const { f } = file(Phaser.Loader.FileTypes.ImageFile, {}, "a", blobOf(10, 10));
    f.onProcess();
    await tick();
    expect(log).toEqual(["own a"]);
    expect(made).toEqual([]);
  });

  it("an opted-in game decodes premultiplied, unflipped bitmaps and hands Phaser the bitmap", async () => {
    const { Phaser } = fakePhaser();
    installBitmapImages(Phaser);
    const game = {};
    useBitmapImages(game, { minPixels: Number.POSITIVE_INFINITY });
    const { f, textures } = file(Phaser.Loader.FileTypes.ImageFile, game, "a", blobOf(10, 10));
    f.onProcess();
    await tick();
    expect(f.state).toBe(7);
    expect(f.completed).toBe(1);
    expect(made[0]!.opts).toEqual({ premultiplyAlpha: "premultiply", colorSpaceConversion: "default" });
    f.addToCache();
    expect(textures.get("a")!.source[0]!.image).toBeInstanceOf(FakeBitmap);
    expect((f.data as FakeBitmap).closed).toBe(false);
  });

  it("a sheet of minPixels or more is let go once its texture is made: an <img> of its bytes takes its place, its sample taken first", async () => {
    const { Phaser } = fakePhaser();
    installBitmapImages(Phaser);
    const game = {};
    const sampled: string[] = [];
    useBitmapImages(game, { minPixels: 1000, beforeRelease: (key, bitmap, fl) => sampled.push(`${key} ${bitmap.width} ${fl.config?.frameWidth}`) });
    const big = file(Phaser.Loader.FileTypes.SpriteSheetFile, game, "sheet", blobOf(100, 100), { frameWidth: 25, frameHeight: 50 });
    big.f.onProcess();
    await tick();
    const bitmap = big.f.data as FakeBitmap;
    big.f.addToCache();
    const src = big.textures.get("sheet")!.source[0]!;
    expect(bitmap.closed).toBe(true);
    expect(src.image).toBeInstanceOf(HTMLImageElement);
    expect(src.glTexture.pixels).toBe(src.image);
    expect(sampled).toEqual(["sheet 100 25"]);

    const small = file(Phaser.Loader.FileTypes.ImageFile, game, "icon", blobOf(10, 10));
    small.f.onProcess();
    await tick();
    small.f.addToCache();
    expect((small.f.data as FakeBitmap).closed).toBe(false);
  });

  it("a picture a scene adds itself comes decoded as a bitmap, or as an <img> as before when that fails", async () => {
    const { decodedPicture } = await import("./phaserBitmaps");
    const realFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => ({ ok: true, blob: async () => blobOf(64, 32) })) as unknown as typeof fetch;
      const b = await decodedPicture("/chest/chestkaOpen.webp", 50);
      expect(b).toBeInstanceOf(FakeBitmap);
      expect(made[0]!.opts).toEqual({ premultiplyAlpha: "premultiply", colorSpaceConversion: "default" });
      globalThis.fetch = (async () => ({ ok: false, status: 404 })) as unknown as typeof fetch;
      const img = await decodedPicture("/chest/missing.png", 20);
      expect(img).toBeInstanceOf(HTMLImageElement);
      expect((img as HTMLImageElement).src).toContain("/chest/missing.png");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("a decode that fails goes Phaser's own way", async () => {
    const { Phaser, log } = fakePhaser();
    installBitmapImages(Phaser);
    Object.assign(globalThis, { createImageBitmap: async () => { throw new Error("bad"); } });
    const game = {};
    useBitmapImages(game, { minPixels: 1 });
    const { f } = file(Phaser.Loader.FileTypes.ImageFile, game, "a", blobOf(10, 10));
    f.onProcess();
    await tick();
    expect(log).toEqual(["own a"]);
  });
});
