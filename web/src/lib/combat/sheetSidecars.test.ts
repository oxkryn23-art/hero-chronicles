/**
 * A SHEET IS NEVER JUST A SHEET — every load has to bring the mask with it.
 *
 * The ramp shader reads its skin/step mask out of whatever texture the sprite
 * is CURRENTLY holding (rampPipeline.js derives the key from
 * `gameObject.texture.key`). So a sprite that changes texture and finds no
 * mask for the new one renders with uHasMask = 0 — skin = 0 and step_ =
 * RAMP_LEVEL_LAST — and nothing anywhere says so.
 *
 * That is exactly what shipped. `_queueMask` had ONE caller, the idle path, so
 * every other animation loaded its sheet without a mask. Measured live in a
 * battle on 2026-09-21: across the hit animation a variant's own mean chroma
 * went 66.7 -> 22.0 at level 5 (step(6,5) = 0 closes the gate and the recolour
 * disappears outright) and 117.4 -> 133.2 at level 6 (the gate passes but skin
 * is unprotected, so the face takes the element). Six days, three animations,
 * every variant, and no test could see it.
 *
 * WHAT THIS PINS is not "the mask is loaded" for one animation — it is that
 * EVERY path which loads a character sheet loads the sidecars too. The three
 * of them go through one method now; these tests are what keeps a fourth
 * caller from quietly doing it by hand again.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { sheetKey, defaultViewFor, maskTextureKey, maskUrlForSheet, specOf } from "../heroAnims";

// The same Phaser-canvas-probe stub BattleSpriteScene.test.ts installs, for
// the same reason: Phaser calls canvas.getContext("2d") as a module-load side
// effect and jsdom hands back null.
if (
  typeof HTMLCanvasElement !== "undefined" &&
  !(HTMLCanvasElement.prototype as unknown as { __phaserProbeStub?: boolean }).__phaserProbeStub
) {
  const fakeCtx = {
    fillStyle: "", globalCompositeOperation: "source-over",
    fillRect() {}, drawImage() {}, putImageData() {},
    getImageData() { return { data: new Uint8ClampedArray([10, 20, 30, 127]) }; },
  };
  const orig = HTMLCanvasElement.prototype.getContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HTMLCanvasElement.prototype as any).getContext = function (type: string, opts?: unknown) {
    if (type === "2d") return fakeCtx;
    return orig.call(this, type as never, opts as never);
  };
  (HTMLCanvasElement.prototype as unknown as { __phaserProbeStub: boolean }).__phaserProbeStub = true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let BattleSpriteSceneClass: any;
beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  BattleSpriteSceneClass = (await import("./BattleSpriteScene.js")).BattleSpriteScene;
  // Phaser is one 7 MB bundle each worker parses again: ~0.5 s idle, and past
  // the default 10 s with the web and root suites running at once.
}, 30_000);

/** A variant, so rampFor() answers and a mask is wanted at all. */
const CHAR = "embergern";
const VIEW = defaultViewFor(CHAR, "ally");

/**
 * The loader stand-in. Records BOTH kinds of request separately, because the
 * sheet arrives through `spritesheet` and its sidecars through `image` — the
 * bug was visible only in the second list.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function withRecordingLoader(scene: any) {
  const sheets: string[] = [];
  const images: string[] = [];
  scene.load = {
    spritesheet: (key: string) => { sheets.push(key); },
    image: (key: string) => { images.push(key); },
    once: () => {},
    start: () => {},
  };
  // Nothing is loaded yet: every guard has to fall through to a real request.
  scene.textures = { exists: () => false, get: () => ({ source: [{ width: 1, height: 1 }] }) };
  scene.renderer = null;
  scene._rampReady = true;   // rampFor() is wired — _queueMask's own precondition
  scene._auraReady = true;
  return { sheets, images };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function spriteFor(): any {
  const data: Record<string, unknown> = { char: CHAR, view: VIEW };
  const sprite = {
    getData: (k: string) => data[k],
    setData: (k: string, v: unknown) => { data[k] = v; },
    anims: { stop() {}, play() {}, chain() {}, once() {}, timeScale: 1 },
    play() { return sprite; },
    setFlipX() { return sprite; },
    setTexture() { return sprite; },
    setOrigin() { return sprite; },
    once() {},
    x: 0, y: 0,
  };
  return sprite;
}

/** Every animation a sprite can switch its texture to, and the path that does
 *  it. "idle" is the one that always worked — it is here as the control, so a
 *  change that broke ALL of them could not look like a pass. */
const CASES: { anim: string; via: "playSwing" | "playDeath" }[] = [
  { anim: "hit", via: "playSwing" },
  { anim: "spell1", via: "playSwing" },
  { anim: "spell2", via: "playSwing" },
  { anim: "dead", via: "playDeath" },
];

describe("every path that loads a sheet loads its mask", () => {
  for (const { anim, via } of CASES) {
    it(`${via}("${anim}") queues the sheet AND its mask`, () => {
      // Skip nothing silently: if the character has no such animation the test
      // would pass by never loading anything, so the premise is asserted.
      expect(specOf(CHAR, anim), `${CHAR} has no ${anim} spec — this test would be vacuous`).toBeTruthy();
      const key = sheetKey(CHAR, anim, VIEW);
      expect(maskUrlForSheet(key), `${key} has no mask in the manifest`).toBeTruthy();

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const scene: any = new (BattleSpriteSceneClass as any)();
      const rec = withRecordingLoader(scene);
      scene.sprites.set("ally-0", spriteFor());

      if (via === "playSwing") scene.playSwing("ally-0", anim);
      else scene.playDeath("ally-0");

      expect(rec.sheets, `${anim}: the sheet itself`).toContain(key);
      expect(rec.images, `${anim}: the MASK for ${key}`).toContain(maskTextureKey(key));
    });
  }

  it("the idle path still does too — the one that always worked", () => {
    const key = sheetKey(CHAR, "idle", VIEW);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const scene: any = new (BattleSpriteSceneClass as any)();
    const rec = withRecordingLoader(scene);
    scene.syncUnits(
      [{
        id: "ally-0", char: CHAR, view: VIEW, key, sheetUrl: "/x.png",
        frameWidth: 327, frameHeight: 376, frames: 72, frameRate: 24,
        feetOf: 0.96, x: 0, y: 0, scale: 1, dead: false, side: "ally",
      }],
      null,
    );
    expect(rec.sheets).toContain(key);
    expect(rec.images).toContain(maskTextureKey(key));
  });

  it("no path loads a character sheet on its own", () => {
    // ORIGIN, not behaviour: the three callers were each doing this by hand and
    // one of them forgot. `load.spritesheet` may appear ONCE for characters —
    // inside the method that also queues the sidecars. The other occurrence in
    // the file is the spell-VFX loader, which has neither a mask nor an aura,
    // and it is matched by its own FX_DIR template so it cannot be confused
    // with a character sheet.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const { resolve } = require("node:path") as typeof import("node:path");
    const src = readFileSync(resolve(process.cwd(), "src", "lib", "combat", "BattleSpriteScene.js"), "utf8");
    const all = src.match(/this\.load\.spritesheet\(/g) ?? [];
    const vfx = src.match(/this\.load\.spritesheet\(key, `\$\{FX_DIR\}/g) ?? [];
    expect(all.length - vfx.length, "a character sheet is loaded outside _queueSheetWithSidecars").toBe(1);
    expect(src).toContain("_queueSheetWithSidecars(key, url, frameWidth, frameHeight, char)");
    // and all three callers reach it
    expect((src.match(/this\._queueSheetWithSidecars\(/g) ?? []).length).toBe(3);
  });
});

describe("a variant's mask loads even when its BASE loaded the sheet first", () => {
  // A variant draws its base's sheet, under the base's key. When the base got
  // there first, `_queueMask` was asked about the base - which runs no
  // recolour - and the variant later found the sheet ready and never queued
  // its mask: no mask, every part at the last step, its base's colours.
  // Measured live 2026-10-02: lena + walyn and ryass + darys on one team
  // loaded no mask at all.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function sceneWithSheetLoaded(key: string): { scene: any; images: string[] } {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const scene: any = new (BattleSpriteSceneClass as any)();
    const rec = withRecordingLoader(scene);
    scene.textures = { exists: (k: string) => k === key, get: () => ({ source: [{ width: 1, height: 1 }] }) };
    scene._loaderBusy = false;
    scene._warmQueue = [];
    scene._masksQueued = new Set();
    scene.time = { delayedCall: () => {} };
    return { scene, images: rec.images };
  }

  it("_ensureMask queues the variant's mask for a sheet that is already there", () => {
    const key = sheetKey(CHAR, "idle", VIEW);
    const { scene, images } = sceneWithSheetLoaded(key);
    scene._ensureMask(key, CHAR);
    expect(images).toEqual([maskTextureKey(key)]);
  });

  it("asks nothing for the base itself, which runs no recolour", () => {
    const key = sheetKey("dagerna", "idle", VIEW);
    const { scene, images } = sceneWithSheetLoaded(key);
    scene._ensureMask(key, "dagerna");
    expect(images).toEqual([]);
  });

  it("every place a recoloured sprite takes a sheet asks for the mask", () => {
    const src = readFileSync(resolve(process.cwd(), "src", "lib", "combat", "BattleSpriteScene.js"), "utf8");
    // syncUnits, where the ramp pipeline is attached
    expect(src).toMatch(/sprite\.setPipeline\(RAMP_PIPELINE, ramp, true\); this\._ensureMask\(key, u\.char\);/);
    // playSwing and playDeath, on both their "already there" branches - and playSwing's wait for a sheet
    // another load has in flight (2026-10-09), on both of its own
    expect(src.match(/if \(this\.ready\.has\(key\)\) \{ this\._ensureMask\(key, char\); go\(\); return; \}/g)?.length).toBe(3);
    expect(src.match(/\)\); this\._ensureMask\(key, char\); go\(\); return; \}/g)?.length).toBe(3);
  });
});
