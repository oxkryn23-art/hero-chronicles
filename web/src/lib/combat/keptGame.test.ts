/**
 * The battle's Phaser game kept from one battle to the next (keptGame.ts): parked with its scene removed,
 * its loop asleep and its canvas out of the page, handed to the next battle in its new container, its
 * textures held within a budget - and never kept when its WebGL context is not alive.
 */
import { afterEach, describe, expect, it } from "vitest";
import { _dropKeptGames, _keptGame, destroyGame, keepGame, pruneTextures, takeKeptGame } from "./keptGame";

/** A booted WebGL game as far as keptGame reads one; `tex` maps a key to its width x height. */
function game(tex: Record<string, [number, number]> = {}) {
  const calls: string[] = [];
  const textures = new Map(Object.entries(tex));
  const anims = new Set(Object.keys(tex));
  const g = {
    calls, textures, anims,
    isBooted: true, pendingDestroy: false,
    canvas: document.createElement("canvas"),
    renderer: { type: 2, gl: {}, contextLost: false },
    /** what scene.remove leaves: nothing, unless a test says the removal was only queued */
    scenes: new Set<string>(),
    scene: { remove: (k: string) => calls.push(`remove ${k}`), getScene: (k: string) => (g.scenes.has(k) ? {} : null) },
    loop: { running: true, sleep: () => { g.loop.running = false; calls.push("sleep"); }, wake: () => { g.loop.running = true; calls.push("wake"); } },
    scale: { parent: null as unknown, getParentBounds: () => calls.push("bounds"), refresh: () => calls.push("refresh") },
    destroy: () => calls.push("destroy"),
  };
  Object.assign(g, {
    textures: {
      getTextureKeys: () => [...textures.keys()],
      get: (k: string) => ({ source: [{ width: textures.get(k)![0], height: textures.get(k)![1] }] }),
      remove: (k: string) => { textures.delete(k); calls.push(`texture- ${k}`); },
    },
    anims: { exists: (k: string) => anims.has(k), remove: (k: string) => { anims.delete(k); calls.push(`anim- ${k}`); } },
  });
  return { g, calls, textures, anims };
}

const all = () => true;

afterEach(() => _dropKeptGames());

describe("the battle's game kept between battles", () => {
  it("is parked without its scene, asleep and out of the page, and the next battle gets it in its container", () => {
    const { g, calls } = game();
    const first = document.createElement("div");
    first.appendChild(g.canvas);
    expect(keepGame("battle", g, "BattleSpriteScene", 1e12, all)).toBe(true);
    expect(calls).toEqual(["remove BattleSpriteScene", "sleep"]);
    expect(g.canvas.parentNode).toBeNull();

    const next = document.createElement("div");
    expect(takeKeptGame("battle", next)).toBe(g);
    expect(g.canvas.parentNode).toBe(next);
    expect(g.scale.parent).toBe(next);
    expect(calls.slice(2)).toEqual(["bounds", "refresh", "wake"]);
    expect(takeKeptGame("battle", next), "handed out once").toBeNull();
  });

  it("a game whose WebGL context is lost, or a canvas game, is not kept", () => {
    const lost = game();
    lost.g.renderer.contextLost = true;
    expect(keepGame("battle", lost.g, "S", 1e12, all)).toBe(false);
    const canvas = game();
    canvas.g.renderer.type = 1;
    expect(keepGame("battle", canvas.g, "S", 1e12, all)).toBe(false);
    expect(_keptGame("battle")).toBeNull();
  });

  it("one that lost its context while parked is destroyed, and a new game is built", () => {
    const { g, calls } = game();
    keepGame("battle", g, "S", 1e12, all);
    g.renderer.contextLost = true;
    expect(takeKeptGame("battle", document.createElement("div"))).toBeNull();
    expect(calls).toContain("destroy");
  });

  it("parking a second game destroys the one parked before", () => {
    const a = game(), b = game();
    keepGame("battle", a.g, "S", 1e12, all);
    keepGame("battle", b.g, "S", 1e12, all);
    expect(a.calls).toContain("destroy");
    expect(_keptGame("battle")).toBe(b.g);
  });

  // 2026-11-11: the last battle's HUD scene left its resize hook on the kept game; the next battle's
  // refresh threw in takeKeptGame, whose destroy() only MARKED the game - its loop asleep, it never went,
  // and its canvas stayed in the new HUD layer: the last fight's quit confirm frozen over a ranked match.
  it("a game that fails to come back is gone at once: no canvas left in the new container, its loop woken to tear it down", () => {
    const { g, calls } = game();
    keepGame("battle", g, "S", 1e12, all);
    g.scale.refresh = () => { throw new TypeError("Cannot read properties of null (reading 'add')"); };
    const next = document.createElement("div");
    expect(takeKeptGame("battle", next)).toBeNull();
    expect(next.querySelectorAll("canvas")).toHaveLength(0);
    expect(g.canvas.isConnected || g.canvas.parentNode !== null).toBe(false);
    expect(calls.slice(-2)).toEqual(["destroy", "wake"]);
  });

  it("a game whose scene removal was only queued (mid-step) is not kept", () => {
    const { g } = game();
    g.scenes.add("S");
    expect(keepGame("battle", g, "S", 1e12, all)).toBe(false);
    expect(_keptGame("battle")).toBeNull();
  });

  it("destroyGame takes the canvas out of the page now, and wakes a sleeping loop so Phaser's teardown runs", () => {
    const { g, calls } = game();
    const host = document.createElement("div");
    host.appendChild(g.canvas);
    g.loop.sleep();
    destroyGame(g);
    expect(g.canvas.parentNode).toBeNull();
    expect(calls).toEqual(["sleep", "destroy", "wake"]);
    // an awake loop is left alone: its next step tears the game down
    const awake = game();
    destroyGame(awake.g);
    expect(awake.calls).toEqual(["destroy"]);
  });

  it("over its budget the largest textures it may drop go first, with their animations", () => {
    // 1000x1000 = 4 MB at 4 bytes, 5.32 MB with mipmaps
    const { g, textures, anims } = game({ big_idle: [2000, 2000], mid_idle: [1000, 1000], painted_x: [3000, 3000], small: [10, 10] });
    const mayDrop = (k: string) => !k.startsWith("painted_");
    const freed = pruneTextures(g, 3000 * 3000 * 4 * 1.33 + 1000 * 1000 * 4 * 1.33 + 1000, mayDrop);
    expect([...textures.keys()].sort()).toEqual(["mid_idle", "painted_x", "small"]);
    expect(anims.has("big_idle")).toBe(false);
    expect(freed).toBe(Math.round(2000 * 2000 * 4 * 1.33));
  });
});
