/**
 * WorldMapScene's boot, as far as jsdom can take it (Phaser itself does not
 * run here). What must hold: a scene that never comes up does not leave the
 * host's "Loading adventure…" cover up for good, and the static fallback the
 * map falls back to ends the tutorial's "Select Nelychbo" the way the scene's
 * own `region:enter` does.
 */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import WorldMapScene from "./WorldMapScene.svelte";
import TutorialCoach from "./tutorial/TutorialCoach.svelte";
import { clearTargets, probeTarget } from "./tutorial/targets";
import { DEFAULT_CONFIG } from "../../../src/game/config";

// A Phaser whose scene, by default, never becomes active: a boot on a page
// too busy for it to come up inside its 6 s. `artFromGame` instead brings
// the scene up every time, with the map art only from that game on (1-based)
// - the boots before it lost the art, as Phaser's loader does under load.
const phaser = vi.hoisted(() => ({
  games: [] as Array<{ destroyed: boolean }>,
  configs: [] as Array<{ input?: { windowEvents?: boolean }; audio?: { noAudio?: boolean } }>,
  artFromGame: null as number | null,
  /** The scene comes up this long after the game is made, its loader receiving bytes all along. */
  slowUpMs: null as number | null,
}));
vi.mock("phaser", () => {
  class Game {
    destroyed = false;
    scene: { getScene: () => unknown };
    constructor(config: { input?: { windowEvents?: boolean }; audio?: { noAudio?: boolean } }) {
      phaser.games.push(this);
      phaser.configs.push(config);
      const n = phaser.games.length;
      const from = phaser.artFromGame;
      if (phaser.slowUpMs !== null) {
        const born = Date.now(), upAt = born + phaser.slowUpMs;
        const slow = {
          sys: { isActive: () => Date.now() >= upAt, settings: { status: 3 } },
          load: {
            totalComplete: 2, totalToLoad: 3,
            // the map art arriving: a few hundred KB more on every look
            inflight: { iterate: (fn: (f: unknown) => void) => fn({ key: "world-map", state: 11, bytesLoaded: Math.floor((Date.now() - born) / 500) * 200_000 }) },
          },
          textures: { exists: () => true },
          events: { on: () => {} },
          locked: new Set<string>(),
          applyLocked: () => {},
        };
        (this as unknown as { isBooted: boolean }).isBooted = true;
        this.scene = { getScene: () => slow };
        return;
      }
      const scene = from === null ? null : {
        sys: { isActive: () => true },
        textures: { exists: () => n >= from },
        events: { on: () => {} },
        locked: new Set<string>(),
        applyLocked: () => {},
      };
      this.scene = { getScene: () => scene };
    }
    destroy() { this.destroyed = true; }
  }
  return { default: { Game, AUTO: 0, Scale: { RESIZE: 0, NO_CENTER: 0 } } };
});
vi.mock("./world/Start.js", () => ({ Start: class {} }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearTargets();
  phaser.games.length = 0;
  phaser.configs.length = 0;
  phaser.artFromGame = null;
  phaser.slowUpMs = null;
});

/** WebGL there or not, as the boot's probe asks for it. */
const webgl = (on: boolean) =>
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    (() => (on ? { getExtension: () => null } : null)) as unknown as HTMLCanvasElement["getContext"],
  );

describe("WorldMapScene — a boot that never comes up", () => {
  // Found live on 2026-10-04: the first map open after a page reload, three
  // SwiftShader browsers at once, sat on "Loading adventure…" for good in 3
  // of 3 walks. The observer fires as soon as it observes, so the RESIZE
  // reboot is the boot that counts - and its failure was only logged.
  it("lifts the loading cover onto the fallback, with no game left running", async () => {
    webgl(true);
    vi.stubGlobal("ResizeObserver", class {
      constructor(private cb: () => void) {}
      observe() { this.cb(); } // as the browser does: once, on observe
      disconnect() {}
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const onReady = vi.fn();
    const { container } = render(WorldMapScene, {
      props: { progress: { unlocked: ["nelychbo"] }, flyInto: [], onEnter: () => {}, onReady },
    });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(onReady, "the host's loading cover stays up").toHaveBeenCalled();
    expect(container.querySelector("img.fallback")).toBeTruthy();
    // the first boot is superseded before it builds a game: the reboot, and its one retry
    expect(phaser.games.length, "the failed boot was not retried exactly once").toBe(2);
    expect(phaser.games.filter((g) => !g.destroyed).length, "a game whose scene never came up is still alive").toBe(0);
  });
});

describe("WorldMapScene — the static fallback and the tutorial", () => {
  const pickRegion = DEFAULT_CONFIG.tutorial.steps.find((s) => s.id === "pick-region")!;

  it("the step is the one this test is about", () => {
    expect(pickRegion.targets?.at(-1)?.id).toBe("map-nelychbo");
  });

  it("entering Nelychbo from the fallback ends \"Select Nelychbo\"", async () => {
    webgl(false);
    let advanced = 0;
    render(TutorialCoach, { props: { step: pickRegion, inVillage: false, onAdvance: () => { advanced++; } } });
    const entered: string[] = [];
    render(WorldMapScene, {
      props: { progress: { unlocked: ["nelychbo"] }, flyInto: [], onEnter: (id: string) => entered.push(id), onReady: () => {} },
    });
    await fireEvent.click(screen.getByRole("button", { name: "NELYCHBO" }));
    expect(entered).toEqual(["nelychbo"]);
    expect(advanced, "the fallback's enter did not reach the tutorial").toBe(1);
  });
});

describe("WorldMapScene � a boot that is slow but moving", () => {
  // Found live on 2026-10-11, three walks at 4x CPU throttle: the boot was
  // killed at 6 s with the map art still downloading (`scene status 3, loader
  // 2/3 files`), and its retry downloaded it all over again.
  it("is not killed while its files keep arriving", async () => {
    webgl(true);
    phaser.slowUpMs = 20_000;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const onReady = vi.fn();
    const { container } = render(WorldMapScene, {
      props: { progress: { unlocked: ["nelychbo"] }, flyInto: [], onEnter: () => {}, onReady },
    });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(phaser.games.length, "the boot was given up on while it was still loading").toBe(1);
    expect(container.querySelector("img.fallback")).toBeNull();
    expect(onReady).toHaveBeenCalled();
  });
});

describe("WorldMapScene � the map art did not arrive", () => {
  // Found live on 2026-10-11: three walks at once, the pages' CPU throttled
  // 4x. Phaser's loader lost /world/world-map.jpg on the boot and on its silent
  // retry, the map put up "Something went wrong" with its Try again, and the
  // tutorial's "Select Nelychbo." had nothing to point at: no plaque, and
  // the step's copy does not name Try again. The panel retries by itself.
  it("the error panel boots the map again by itself, and the map comes up", async () => {
    webgl(true);
    phaser.artFromGame = 3; // the boot and its silent retry lose the art
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const onReady = vi.fn();
    const { container } = render(WorldMapScene, {
      props: { progress: { unlocked: ["nelychbo"] }, flyInto: [], onEnter: () => {}, onReady },
    });
    for (let t = 0; t < 30_000 && !container.querySelector(".wmerror"); t += 250) await vi.advanceTimersByTimeAsync(250);
    expect(container.querySelector(".wmerror"), "two boots without the art put the panel up").toBeTruthy();
    expect(phaser.games.length).toBe(2);
    expect(onReady).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(container.querySelector(".wmerror"), "the panel waits for a press that nothing points at").toBeNull();
    expect(phaser.games.length).toBe(3);
    expect(phaser.games.filter((g) => !g.destroyed).length, "one game, the one that came up").toBe(1);
  });

  it("keeps retrying while the art stays away, never two games at once", async () => {
    webgl(true);
    phaser.artFromGame = Infinity;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const { container } = render(WorldMapScene, {
      props: { progress: { unlocked: ["nelychbo"] }, flyInto: [], onEnter: () => {}, onReady: () => {} },
    });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(container.querySelector(".wmerror")).toBeTruthy();
    expect(phaser.games.length, "it gave up after the first panel").toBeGreaterThan(4);
    expect(phaser.games.filter((g) => !g.destroyed).length).toBe(0);
  });
});

describe("WorldMapScene � the static map's plaques are the tutorial's targets", () => {
  // The static map's plaque reported its enter, but nothing registered it as
  // `map-<region>`: the canvas plaques' resolvers answer only for a running
  // scene. On a map that fell back, "Select Nelychbo." showed no pointer.
  it("Nelychbo's static plaque is `map-nelychbo`, and a locked one is not ready", async () => {
    webgl(false);
    render(WorldMapScene, {
      props: { progress: { unlocked: ["nelychbo"] }, flyInto: [], onEnter: () => {}, onReady: () => {} },
    });
    const box = { left: 100, top: 100, width: 120, height: 40, right: 220, bottom: 140, x: 100, y: 100, toJSON: () => ({}) };
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(box as DOMRect);
    const nelychbo = screen.getByRole("button", { name: "NELYCHBO" });
    expect(probeTarget("map-nelychbo", () => nelychbo), "the static plaque is no target").toEqual(
      expect.objectContaining({ width: 120, height: 40 }),
    );
    const hellvorge = screen.getByRole("button", { name: "FENRIRS" }); // still locked
    expect(probeTarget("map-hellvorge", () => hellvorge), "a locked plaque is pointed at").toBeNull();
  });
});

describe("WorldMapScene - the layer of the village (fill)", () => {
  /** The scene comes up with everything the boot reads; a stand-in for the camera's controls below. */
  function fillPhaser() {
    phaser.artFromGame = 1;
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  }
  const fillProps = (over = {}) => ({ progress: { unlocked: [] }, flyInto: [], onEnter: () => {}, fill: true, awake: false, ...over });

  it("a game's input listens on its canvas alone: a press on the HUD over it is not a press on the map", async () => {
    webgl(true);
    fillPhaser();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    render(WorldMapScene, { props: fillProps() });
    await vi.advanceTimersByTimeAsync(5000);
    expect(phaser.configs[0]?.input?.windowEvents).toBe(false);
    expect(phaser.configs[0]?.audio?.noAudio).toBe(true);
  });

  it("the phone's and the flag-off boot keep Phaser's own window listeners", async () => {
    webgl(true);
    fillPhaser();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    render(WorldMapScene, { props: fillProps({ fill: false }) });
    await vi.advanceTimersByTimeAsync(5000);
    expect(phaser.configs[0]?.input).toBeUndefined();
  });

  it("a static map's plaques go by a box of the map's own shape, not by the layer's", async () => {
    webgl(false);
    const { container } = render(WorldMapScene, { props: fillProps() });
    await vi.waitFor(() => expect(container.querySelector("img.fallback")).toBeTruthy());
    const box = container.querySelector(".fbbox.fill");
    expect(box?.querySelector(".fbregion"), "plaques inside the box").toBeTruthy();
    expect(box?.querySelector("img.fallback")).toBeTruthy();
  });
});
