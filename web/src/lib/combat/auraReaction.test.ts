/**
 * The aura's REACTION — the envelopes, driven through the real scene.
 *
 * Same premise as BattleSpriteScene.test.ts (read that file's own comment
 * first): the Scene constructor touches nothing but plain fields, and every
 * path this exercises can be reached from outside by pre-populating the maps
 * it reads. Nothing here needs a GPU — what is being checked is the shape of
 * the numbers the shader is handed, over time.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { DEATH_FADE_MS } from "./deathTiming";

// Phaser's own module-load side effect calls canvas.getContext('2d'), which
// jsdom returns null for. Same stub as CombatHudScene.test.ts.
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
let SceneClass: any;
beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  SceneClass = (await import("./BattleSpriteScene.js")).BattleSpriteScene;
  // Phaser is one 7 MB bundle each worker parses again: ~0.5 s idle, and past
  // the default 10 s with the web and root suites running at once.
}, 30_000);

const FRAME_MS = 16;

/** A scene with one figure's aura in place, and a hand-cranked clock. */
function rig(ids = ["u1"]) {
  const scene = new SceneClass();
  scene.game = { loop: { delta: FRAME_MS } };
  scene.time = { now: 0 };
  // playSwing/playDeath are reached for real — the cue is the first thing they
  // do — so the machinery they touch afterwards has to be present. Every sheet
  // reports missing, which is a path both methods already handle silently, so
  // what runs past the cue is their own no-op branch and nothing else.
  scene.textures = { exists: () => false };
  scene.load = { spritesheet() {}, once() {}, start() {}, on() {} };
  for (const id of ids) {
    const sprite = {
      x: 0, y: 0, displayHeight: 100, depth: 0, visible: true, alpha: 1,
      getData: (k: string) => (k === "char" ? "hanca" : k === "view" ? "front" : false),
    };
    scene.sprites.set(id, sprite);
    const fx = scene._newAuraFx();
    scene.auraFx.set(id, fx);
    const quad = () => ({
      auraFront: false, visible: true, alpha: 1,
      // the real thing has one, and what lands in it is what the shader reads
      pipelineData: {} as Record<string, unknown>,
      setPosition() {}, setDisplaySize() {}, setDepth() {},
      setVisible(v: boolean) { this.visible = v; }, setAlpha(v: number) { this.alpha = v; },
    });
    scene.auras.set(id, [quad(), quad()]);
  }
  return {
    scene,
    fx: (id = ids[0]!) => scene.auraFx.get(id),
    /** Run `ms` of frames through the real per-frame code. */
    step(ms: number) {
      for (let t = 0; t < ms; t += FRAME_MS) {
        scene.time.now += FRAME_MS;
        scene._syncAuras();
      }
    },
    /** The brightest `pulse` seen across `ms`, and when it happened. */
    peak(ms: number, id = ids[0]!) {
      let best = 0, at = 0;
      for (let t = 0; t < ms; t += FRAME_MS) {
        scene.time.now += FRAME_MS;
        scene._syncAuras();
        const p = scene.auraFx.get(id).pulse;
        if (p > best) { best = p; at = t; }
      }
      return { best, at };
    },
  };
}

describe("cast — a breath in and out", () => {
  // round 5: a battle cry's take leaves the aura at rest (spellLooks.ts BATTLE_CRIES)
  it("a take played with its aura cue off leaves the aura at rest", () => {
    const r = rig();
    r.scene.playSwing("u1", "spell2", 1, false, null, false);
    const { best } = r.peak(200);
    expect(best).toBe(1);
    expect(r.fx().rate).toBe(1);
  });

  it("rises towards 2.2 and comes back to rest", () => {
    const r = rig();
    expect(r.fx().pulse).toBe(1);
    r.scene.playSwing("u1", "spell1");
    const { best, at } = r.peak(120);
    expect(best).toBeGreaterThan(2.0);
    expect(best).toBeLessThanOrEqual(2.2);
    // the peak belongs at the END of the 120 ms rise, not at its start
    expect(at).toBeGreaterThan(80);
    r.step(500);
    expect(r.fx().pulse).toBe(1);
    expect(r.fx().rate).toBe(1);
  });

  it("runs the streaks faster while it lasts, on the figure's OWN clock", () => {
    // A shared clock multiplied by a rate jumps every line the moment the rate
    // changes; this clock is per figure and only ever moves forward.
    const r = rig();
    const before = r.fx().t;
    r.scene.playSwing("u1", "spell1");
    let last = before;
    let sawFaster = false;
    for (let i = 0; i < 8; i++) {
      r.step(FRAME_MS);
      const t = r.fx().t;
      expect(t, "the clock went backwards").toBeGreaterThanOrEqual(last);
      if (t - last > (FRAME_MS / 1000) * 1.5) sawFaster = true;
      last = t;
    }
    expect(sawFaster, "the cast never sped the streaks up").toBe(true);
  });

  it("a hit does not restart as a cast", () => {
    const r = rig();
    r.scene.playSwing("u1", "hit");
    r.step(FRAME_MS * 2);
    // a hit is a flash, not a breath — it must never reach the cast's peak
    expect(r.fx().pulse).toBeLessThan(2);
    expect(r.fx().flash).toBeGreaterThan(0);
  });
});

describe("hit — a short flash towards the hot stop", () => {
  it("pushes flash, not only brightness, and is over inside 80 ms", () => {
    const r = rig();
    r.scene.playSwing("u1", "hit");
    r.step(FRAME_MS);
    expect(r.fx().flash).toBeGreaterThan(0);
    r.step(120);
    expect(r.fx().flash).toBe(0);
    expect(r.fx().pulse).toBe(1);
  });

  it("a beat that hits four is dimmer per figure than one that hits one", () => {
    // The AoE worry. Four auras flashing at once ADD now, so without this a
    // four-target beat would be four times the light of a single hit.
    const one = rig(["a"]);
    one.scene.playSwing("a", "hit");
    const solo = one.peak(FRAME_MS * 3, "a").best;

    const many = rig(["a", "b", "c", "d"]);
    for (const id of ["a", "b", "c", "d"]) many.scene.playSwing(id, "hit");
    const each = many.peak(FRAME_MS * 3, "a").best;

    expect(each).toBeLessThan(solo);
    // ...and the whole beat still lands brighter than a single hit, which is
    // the point: damped, not cancelled.
    expect(each * 4).toBeGreaterThan(solo);
  });

  it("damps the WHOLE batch, not just the ones after the first", () => {
    // The reason hits are held a frame: the first target of a beat cannot see
    // how many follow it, so cueing on arrival would leave it at full strength
    // and dim only its neighbours. Both halves are asserted — every target the
    // SAME, and every target BELOW what it would get alone — because either on
    // its own passes for a scheme that is wrong in the other direction.
    const solo = rig(["a"]);
    solo.scene.playSwing("a", "hit");
    const alone = solo.peak(FRAME_MS * 3, "a").best;

    const ids = ["a", "b", "c", "d"];
    const r = rig(ids);
    for (const id of ids) r.scene.playSwing(id, "hit");
    // driven together, watching all four at once
    const seen: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
    for (let i = 0; i < 4; i++) {
      r.step(FRAME_MS);
      for (const id of ids) seen[id] = Math.max(seen[id]!, r.scene.auraFx.get(id).pulse);
    }
    const vals = ids.map((id) => Math.round(seen[id]! * 1000));
    expect(new Set(vals).size, "one target got a different strength").toBe(1);
    expect(seen.a!, "the first target of the batch kept full strength").toBeLessThan(alone);
  });
});

describe("the reaction actually reaches the shader", () => {
  it("puts the LIVE object in pipelineData, not a copy of it", () => {
    // setPipeline copies the data it is given, so an fx handed over once at
    // creation is a dead copy: the scene goes on writing to its own object and
    // the shader goes on reading the copy, which never changes. That drew a
    // perfectly still aura through a whole spell, and every envelope test here
    // passed while it did — they were watching the scene's side of the wire.
    const r = rig();
    r.step(FRAME_MS);
    const [q] = r.scene.auras.get("u1");
    expect(q.pipelineData.fx, "nothing was published to the shader").toBeDefined();
    expect(q.pipelineData.fx, "a copy, not the live object").toBe(r.fx());

    r.scene.playSwing("u1", "spell1");
    r.step(FRAME_MS * 3);
    expect((q.pipelineData.fx as { pulse: number }).pulse,
      "the shader would still be drawing a resting aura").toBeGreaterThan(1);
  });
});

describe("death — a fade, not a disappearance", () => {
  it("takes the sprite's own fade budget to go out", () => {
    const r = rig();
    r.scene.playDeath("u1");
    r.step(FRAME_MS);
    expect(r.fx().pulse).toBeGreaterThan(0.8);
    // half way through the budget it should be roughly half out
    r.step(DEATH_FADE_MS / 2 - FRAME_MS);
    expect(r.fx().pulse).toBeLessThan(0.7);
    expect(r.fx().pulse).toBeGreaterThan(0.2);
    r.step(DEATH_FADE_MS);
    expect(r.fx().pulse).toBe(0);
    expect(r.fx().rate).toBe(0);
  });

  it("the quads stay on screen while it fades, and go once it is done", () => {
    const r = rig();
    const [q] = r.scene.auras.get("u1");
    r.scene.sprites.get("u1").getData = (k: string) =>
      k === "char" ? "hanca" : k === "view" ? "front" : k === "dead" ? true : false;
    r.scene.playDeath("u1");
    r.step(FRAME_MS * 2);
    expect(q.visible, "the aura vanished on the frame the unit died").toBe(true);
    r.step(DEATH_FADE_MS * 1.5);
    expect(q.visible).toBe(false);
  });

  it("a cue landing on a dying figure is ignored", () => {
    // A corpse taking a second hit in the same beat must not light back up.
    const r = rig();
    r.scene.playDeath("u1");
    r.step(FRAME_MS);
    const during = r.fx().pulse;
    r.scene.playSwing("u1", "hit");
    r.step(FRAME_MS);
    expect(r.fx().pulse).toBeLessThan(during);
    expect(r.fx().flash).toBe(0);
  });
});
