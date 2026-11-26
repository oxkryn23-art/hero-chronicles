/**
 * A unit the lich raises stands hidden under its black column until the
 * column has fallen (LICH_RISE_MS, the developer 2026-10-11) - and while it is
 * hidden it cannot be pressed either. The scene reports its click target as
 * hidden (`HitBox.hidden`), Battle.svelte then draws no `.hit` for it and its
 * box lets presses through (Battle.raisedHidden.test.ts). Driven here by the
 * engine's own `unit-revived` event through the same path the battle takes
 * (`fxItemsFor` -> `spellEffects`).
 *
 * Found by the audit of 2026-10-12: the hit-area test raised a unit by
 * re-rendering its state, never through the revive, and live (record.cjs
 * --hits, nelychbo-2 row 3) the raised one's click target stood over the
 * empty column the whole time it was hidden.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { fxItemsFor } from "./spellLooks";
import { LICH_RISE_MS } from "./monsterFx";
import type { HitBox } from "./hitShape";

if (
  typeof HTMLCanvasElement !== "undefined" &&
  !(HTMLCanvasElement.prototype as unknown as { __phaserProbeStub?: boolean }).__phaserProbeStub
) {
  // Phaser's module load probes a 2d canvas, which jsdom does not have (BattleSpriteScene.test.ts)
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
let SceneClass: any;
beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  SceneClass = (await import("./BattleSpriteScene.js")).BattleSpriteScene;
}, 30_000);

const KEY = "skeleton_idle";
const SHAPE = { points: [[0.2, 0.1], [0.8, 0.1], [0.8, 0.9], [0.2, 0.9]] };
const unit = (id: string, x: number) => ({ id, key: KEY, x, y: 500, originX: 0.5, feetOf: 0.9, frameWidth: 200, frameHeight: 300, scale: 1, frames: 1 });

/** The surface of a Phaser sprite syncUnits and the raising touch, and nothing else. */
function sprite() {
  const data = new Map<string, unknown>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s: any = {
    visible: true, active: true, x: 300, y: 500, restX: 300, restY: 500, displayHeight: 300, depth: 1,
    texture: { key: KEY }, anims: { currentAnim: undefined, isPlaying: false },
    setVisible(v: boolean) { s.visible = v; return s; },
    getData: (k: string) => data.get(k),
    setData: (k: string, v: unknown) => { data.set(k, v); return s; },
    setOrigin: () => s, setTexture: () => s, play: () => s, setPipeline: () => s,
    setPosition(x: number, y: number) { s.x = x; s.y = y; return s; },
    setScale: () => s, setDepth: () => s, setAlpha: () => s, setRotation: () => s, setTint: () => s, clearTint: () => s,
    destroy() {},
  };
  return s;
}

/** A scene with two fighters on the GPU and the lich's look loaded, its timers held for the test to run. */
function scene() {
  const sc = new SceneClass();
  const timers: Array<{ ms: number; fn: () => void }> = [];
  sc.time = { delayedCall: (ms: number, fn: () => void) => { timers.push({ ms, fn }); } };
  sc._spellOn = true;
  sc._fx = { pace: 1, mon: { revive: () => {} } };
  sc.ready.add(KEY);
  sc.hitShapeFor = () => SHAPE;
  sc.lastUnits = [unit("enemy-0", 300), unit("enemy-1", 600)];
  const reports: Array<Record<string, HitBox>> = [];
  sc.setHitBoxListener((b: Record<string, HitBox>) => reports.push(b));
  const run = (ms: number) => { for (const t of timers.splice(0)) if (t.ms <= ms) t.fn(); else timers.push(t); };
  /** whether the scene's latest report marks `id` hidden - "no box" when it reports none at all */
  const hiddenOf = (id: string): boolean | "no box" => {
    const b = reports[reports.length - 1]?.[id];
    return b ? b.hidden === true : "no box";
  };
  return { sc, timers, reports, run, hiddenOf };
}

const raise = (sc: { spellEffects: (items: unknown[], speed?: number) => void }, speed = 1) =>
  sc.spellEffects(fxItemsFor([{ type: "unit-revived", unitId: "enemy-0", sourceId: "enemy-1" } as never]), speed);

describe("a raised unit cannot be pressed while it is hidden under its column", () => {
  it("its click target is hidden from the raising until the column has fallen, then it is back", () => {
    const { sc, run, hiddenOf } = scene();
    sc.sprites.set("enemy-0", sprite());
    sc.sprites.set("enemy-1", sprite());
    expect(hiddenOf("enemy-0")).toBe(false);
    raise(sc);
    expect(sc.sprites.get("enemy-0").visible, "hidden under the column").toBe(false);
    expect(hiddenOf("enemy-0"), "and not pressable").toBe(true);
    expect(hiddenOf("enemy-1"), "the lich himself is untouched").toBe(false);
    run(LICH_RISE_MS - 1);
    expect(hiddenOf("enemy-0")).toBe(true);
    run(LICH_RISE_MS);
    expect(sc.sprites.get("enemy-0").visible).toBe(true);
    expect(hiddenOf("enemy-0"), "pressable once it shows").toBe(false);
  });

  it("at 3x the column falls three times sooner, and so does the click target come back", () => {
    const { sc, run, hiddenOf } = scene();
    sc.sprites.set("enemy-0", sprite());
    sc.sprites.set("enemy-1", sprite());
    raise(sc, 3);
    run(LICH_RISE_MS / 3 - 1);
    expect(hiddenOf("enemy-0")).toBe(true);
    run(LICH_RISE_MS / 3);
    expect(hiddenOf("enemy-0")).toBe(false);
  });

  it("one raised from an earlier wave, whose sprite comes after the event, is born hidden and stays so until its column has fallen", () => {
    const { sc, run, hiddenOf } = scene();
    sc.sprites.set("enemy-1", sprite());
    raise(sc); // no sprite yet: the scene waits for it
    // the formation takes him in (Battle's enemiesForRender) and syncUnits makes his sprite
    sc.add = { sprite: () => sprite() };
    sc._ensureAura = () => {};
    sc._ensureShadow = () => {};
    sc.syncUnits([unit("enemy-0", 300), unit("enemy-1", 600)]);
    expect(sc.sprites.get("enemy-0").visible, "never shown before its column").toBe(false);
    expect(hiddenOf("enemy-0")).toBe(true);
    run(50); // the next try finds its slot and stands the column on it
    expect(hiddenOf("enemy-0")).toBe(true);
    run(LICH_RISE_MS);
    expect(hiddenOf("enemy-0")).toBe(false);
  });

  it("a raised one that acts or is struck shows at once, and is pressable with it", () => {
    const { sc, hiddenOf } = scene();
    sc.sprites.set("enemy-0", sprite());
    sc.sprites.set("enemy-1", sprite());
    raise(sc);
    expect(hiddenOf("enemy-0")).toBe(true);
    sc._auraCue = () => {};
    sc._pendingAuraHits = [];
    sc.playSwing("enemy-0", "hit");
    expect(sc.sprites.get("enemy-0").visible).toBe(true);
    expect(hiddenOf("enemy-0")).toBe(false);
  });
});
