/**
 * What a battle loads, in what order (2026-11-02): wave 1's own sheets alone, then the effect layer - the
 * 14 effect sheets and only the painted files its fighters can draw (paintedPlan.ts) - with the cover
 * waiting for it, then the queued warms; a painted file outside the plan is fetched when asked for.
 * BattleSpriteScene's own methods, on a scene Phaser never booted, with a loader that writes down what
 * it is given (the premise of BattleSpriteScene.test.ts).
 */
import { beforeAll, describe, expect, it } from "vitest";
import { paintedFiles, paintedKey } from "./paintedVfx";
import { paintedNeedsOf } from "./paintedPlan";

if (typeof HTMLCanvasElement !== "undefined" && !(HTMLCanvasElement.prototype as unknown as { __phaserProbeStub?: boolean }).__phaserProbeStub) {
  const fakeCtx = { fillStyle: "", globalCompositeOperation: "source-over", fillRect() {}, drawImage() {}, putImageData() {}, getImageData() { return { data: new Uint8ClampedArray([10, 20, 30, 127]) }; } };
  const orig = HTMLCanvasElement.prototype.getContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HTMLCanvasElement.prototype as any).getContext = function (type: string, opts?: unknown) { return type === "2d" ? fakeCtx : orig.call(this, type as never, opts as never); };
  (HTMLCanvasElement.prototype as unknown as { __phaserProbeStub: boolean }).__phaserProbeStub = true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Scene: any;
beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  Scene = (await import("./BattleSpriteScene.js")).BattleSpriteScene;
}, 30_000);

/** A scene with a loader that keeps its batches: `batches[i]` the keys queued before the i-th start(). */
function scene() {
  const s = new Scene();
  const textures = new Set<string>();
  const batches: string[][] = [];
  let queued: string[] = [];
  let done: (() => void)[] = [];
  s.textures = { exists: (k: string) => textures.has(k) };
  s.time = { delayedCall: () => ({}) };
  s.load = {
    spritesheet: (k: string) => queued.push(k),
    image: (k: string) => queued.push(k),
    once: (_e: string, fn: () => void) => done.push(fn),
    start: () => { batches.push(queued); queued = []; },
  };
  s._buildSpell = () => { s._spell = {}; };
  /** the batch in flight lands: its files become textures and its COMPLETE runs */
  const land = () => {
    for (const k of batches[batches.length - 1] ?? []) textures.add(k);
    const fns = done; done = [];
    for (const fn of fns) fn();
  };
  return { s, textures, batches, land };
}

const unit = (id: string, char: string, key: string) => ({ id, char, key, dead: false });

describe("a battle's loads", () => {
  it("the effect layer waits for wave 1's sheets, then loads only its fighters' painted files", () => {
    const { s, textures, batches, land } = scene();
    s.setSpellVfx(true);
    s.lastUnits = [unit("ally-0", "flena", "flena_ne_idle"), unit("enemy-0", "gargoyle", "gargoyle_sw_idle")];
    s._plannedChars = new Set(["flena", "gargoyle"]);
    s._ensureSpellSheets();
    expect(batches, "nothing before wave 1").toEqual([]);

    // wave 1 is in: its sheets are textures and ready
    for (const u of s.lastUnits) { textures.add(u.key); s.ready.add(u.key); }
    s._loadNext();
    expect(batches).toHaveLength(1);
    const painted = batches[0]!.filter((k) => k.startsWith("painted_")).sort();
    const want = [...paintedNeedsOf(["flena", "gargoyle"])].map(paintedKey).filter((k) => paintedFiles().some((f) => f.key === k)).sort();
    expect(painted).toEqual(want);
    expect(painted.length).toBeLessThan(paintedFiles().length / 4);
    expect(batches[0]).toContain("cast_circle_a");
    land();
    expect(s._spell).toBeTruthy();
  });

  it("the cover waits for the effect layer (a cast before it has no effect)", () => {
    const { s, textures, land } = scene();
    s.setSpellVfx(true);
    s.lastUnits = [unit("ally-0", "flena", "flena_ne_idle")];
    textures.add("flena_ne_idle");
    s.ready.add("flena_ne_idle");
    s.sprites.set("ally-0", { anims: { currentAnim: {} } });
    expect(s._notDrawn(s.lastUnits).map((p: { id: string }) => p.id)).toEqual(["(effects)"]);
    s._loadNext();
    expect(s._notDrawn(s.lastUnits).map((p: { id: string }) => p.id)).toEqual(["(effects)"]);
    land();
    expect(s._notDrawn(s.lastUnits)).toEqual([]);
  });

  it("goes ahead of the queued warms, which follow it", () => {
    const { s, textures, batches, land } = scene();
    s.setSpellVfx(true);
    s.lastUnits = [unit("ally-0", "flena", "flena_ne_idle")];
    textures.add("flena_ne_idle");
    s.ready.add("flena_ne_idle");
    s._warmQueue.push([{ key: "flena_ne_spell1", url: "/x.png", frameWidth: 1, frameHeight: 1, anim: "spell1", char: "flena" }]);
    s._loadNext();
    expect(batches[0]).toContain("cast_circle_a");
    expect(batches[0]).not.toContain("flena_ne_spell1");
    land();
    expect(batches[1]).toEqual(["flena_ne_spell1"]);
  });

  it("a later wave's fighters planned before the layer loads are in its batch; one added after loads at once", () => {
    const { s, textures, batches, land } = scene();
    s.setSpellVfx(true);
    s.lastUnits = [unit("ally-0", "flena", "flena_ne_idle")];
    textures.add("flena_ne_idle");
    s.ready.add("flena_ne_idle");
    s.planPainted(["flena", "lich"]);
    s._loadNext();
    expect(batches[0]).toContain(paintedKey("lch_bolt"));
    land();
    s.planPainted(["banshee"]);
    expect(batches[1]).toContain(paintedKey("bsh_wail"));
    expect(batches[1]).not.toContain(paintedKey("lch_bolt"));
  });

  it("a painted file outside the plan is fetched the first time an effect asks for it", () => {
    const { s, textures, batches, land } = scene();
    s.setSpellVfx(true);
    s.lastUnits = [unit("ally-0", "flena", "flena_ne_idle")];
    textures.add("flena_ne_idle");
    s.ready.add("flena_ne_idle");
    s._plannedChars = new Set(["flena"]);
    s._loadNext();
    land();
    expect(batches.flat()).not.toContain(paintedKey("tornado"));
    s._wantPainted("tornado");
    expect(batches[batches.length - 1]).toEqual([paintedKey("tornado")]);
  });
});
