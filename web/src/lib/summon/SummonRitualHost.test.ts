/**
 * The summon ritual's host on a SLOW machine (2026-10-04). Three SwiftShader
 * browsers walking the tutorial at once stalled it on "Return to the village."
 * in 2 of 6 walks that reached the summon; one browser never did. Two faults,
 * one after the other:
 *
 *  1. The host handed out the scene on the GAME's `ready`, before the scene
 *     had run its own create(). A pull that landed in that gap called
 *     runSummon() on a scene with no `buttons` yet: "Cannot read properties of
 *     undefined (reading 'forEach')".
 *  2. That throw left `running` true, and `running` alone kept the host's
 *     full-screen layer taking every press. Summon.svelte showed the result on
 *     its 25 s safety timer, and the home button under that layer could no
 *     longer be pressed - nor found by the tutorial's pointer.
 *
 * jsdom has no WebGL and no Phaser that runs, so both are stand-ins: a canvas
 * that answers the WebGL probe, a Game the test boots by hand, and a scene
 * whose runSummon() reads `buttons` the way the real one does - so it throws
 * the very error the walkers logged when it is called before create().
 */
import { render } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  class Emitter {
    private l = new Map<string, Array<(...a: unknown[]) => void>>();
    on(e: string, f: (...a: unknown[]) => void) { this.l.set(e, [...(this.l.get(e) ?? []), f]); }
    once(e: string, f: (...a: unknown[]) => void) {
      const w = (...a: unknown[]) => { this.off(e, w); f(...a); };
      this.on(e, w);
    }
    off(e: string, f: (...a: unknown[]) => void) { this.l.set(e, (this.l.get(e) ?? []).filter((g) => g !== f)); }
    emit(e: string, ...a: unknown[]) { for (const f of this.l.get(e) ?? []) f(...a); }
  }
  /** Phaser.Scenes' own numbers: LOADING 3, RUNNING 5. */
  const LOADING = 3, RUNNING = 5;
  class FakeScene {
    events = new Emitter();
    sys = { settings: { status: LOADING } };
    keys = new Set<string>();
    textures = {
      exists: (k: string) => this.keys.has(k),
      remove: (k: string) => { this.keys.delete(k); },
      addImage: (k: string) => { this.keys.add(k); },
      addCanvas: (k: string) => { this.keys.add(k); },
    };
    buttons: unknown[] | undefined;
    /** The platform as drawn: the real create()'s drawPlatform() sets its public image. */
    platform: { y: number; displayHeight: number; originY: number } | undefined;
    scrollType = "basic";
    runs: string[] = [];
    /** What Phaser's SceneManager.create does around the scene's own create(). */
    create() {
      this.buttons = [];
      this.platform = { y: 400, displayHeight: 360, originY: 0.5 };
      this.sys.settings.status = RUNNING;
      this.events.emit("create", this);
    }
    /** The real one starts with setUIEnabled(false), which walks `buttons`. */
    runSummon(rarity: string) {
      this.buttons!.forEach(() => {});
      this.runs.push(rarity);
    }
    resetStage() {}
  }
  class FakeGame {
    events = new Emitter();
    /** Moves on every read: a loop that is alive, so the watchdog stays quiet. */
    loop = { n: 0, get frame() { return ++this.n; } };
    scene: { getScene: () => FakeScene };
    /** Where ENVELOP left the canvas in its box, in layout px, and the scene's design height. */
    canvas = { offsetTop: -10, offsetHeight: 1080 };
    scale = Object.assign(new Emitter(), { height: 720 });
    constructor(cfg: { scene: FakeScene[] }) {
      const s = cfg.scene[0]!;
      this.scene = { getScene: () => s };
      state.game = this;
      state.scene = s;
    }
    destroy() {}
  }
  const state = { game: null as FakeGame | null, scene: null as FakeScene | null, FakeScene, FakeGame };
  return state;
});

vi.mock("phaser", () => ({
  default: {
    Game: h.FakeGame,
    AUTO: 0,
    Scale: { ENVELOP: 0, CENTER_BOTH: 0 },
    Scenes: { RUNNING: 5, Events: { CREATE: "create" } },
  },
}));
vi.mock("./SummonRitualScene.js", () => ({ SummonRitual: h.FakeScene }));

import SummonRitualHost from "./SummonRitualHost.svelte";

let getContext: typeof HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  h.game = null;
  h.scene = null;
  getContext = HTMLCanvasElement.prototype.getContext;
  // jsdom has none; the host watches its box with one (the platform's place)
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  // answers the WebGL probe, so the host takes the real boot path
  HTMLCanvasElement.prototype.getContext = (() => ({ getExtension: () => null })) as never;
});
afterEach(() => {
  HTMLCanvasElement.prototype.getContext = getContext;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Mount, let the host build its game, and boot the game - but not the scene. */
async function mountBooted(onDone = vi.fn(), onPlatformTop = vi.fn()) {
  const r = render(SummonRitualHost, { props: { playing: true, onDone, onPlatformTop } });
  await vi.waitFor(() => expect(h.game).not.toBeNull());
  h.game!.events.emit("ready");
  await tick();
  const layer = () => (r.container.querySelector(".ritual") as HTMLElement).style.pointerEvents;
  /** What Summon.svelte does on a press of SUMMON x10, then the server's answer. */
  const pull = async () => {
    await r.rerender({ pullRequest: { seq: 1, scrollType: "basic" } });
    await r.rerender({ rarity: "rare" });
    await tick();
  };
  return { ...r, onDone, onPlatformTop, layer, pull };
}

describe("SummonRitualHost on a slow machine", () => {
  it("holds a pull that lands before the scene's create(), and plays it right after", async () => {
    const { onDone, layer, pull } = await mountBooted();
    await pull(); // the scene is still loading
    expect(h.scene!.runs).toEqual([]);
    h.scene!.create();
    await tick();
    expect(h.scene!.runs).toEqual(["rare"]);
    expect(onDone).not.toHaveBeenCalled();
    expect(layer()).toBe("auto"); // the scene's skip zone has the screen now
  });

  it("a ritual that throws as it starts hands the result over at once and lets go of the screen", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { onDone, layer, pull } = await mountBooted();
    h.scene!.create();
    h.scene!.runSummon = () => { throw new TypeError("Cannot read properties of undefined (reading 'forEach')"); };
    await pull();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(layer()).toBe("none");
    expect(err).toHaveBeenCalled();
  });

  it("lets go of the screen once the screen stops waiting, though the ritual never reported", async () => {
    const { layer, pull, rerender } = await mountBooted();
    h.scene!.create();
    await pull();
    expect(h.scene!.runs).toEqual(["rare"]);
    expect(layer()).toBe("auto");
    // Summon.svelte's 25 s safety timer: the result is shown, the ritual is
    // still "running" as far as the host knows.
    await rerender({ playing: false });
    expect(layer()).toBe("none");
  });
});

/**
 * The Summon screen stands its pity bar above the platform (summon/pityBar.ts),
 * and this is the only place that knows where the platform was drawn: the
 * scene's own `platform` image, scaled as ENVELOP sized the canvas.
 */
describe("SummonRitualHost reports where the platform stands", () => {
  it("in its box's px, once the scene has drawn it, and again when the canvas is resized", async () => {
    const { onPlatformTop } = await mountBooted();
    await tick();
    expect(onPlatformTop, "nothing before the scene's create()").not.toHaveBeenCalled();
    h.scene!.create();
    // the platform's top is y - height/2 = 220 design px; the canvas is 1.5x
    // the 720 design height and starts 10 px above the box
    await vi.waitFor(() => expect(onPlatformTop).toHaveBeenLastCalledWith(-10 + 220 * 1.5));
    h.game!.canvas = { offsetTop: 0, offsetHeight: 720 };
    h.game!.scale.emit("resize");
    await vi.waitFor(() => expect(onPlatformTop).toHaveBeenLastCalledWith(220));
  });
});
