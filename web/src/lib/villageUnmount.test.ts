/**
 * The village left before its Phaser scene has booted (2026-10-06).
 *
 * The scene boots after `await import("phaser")`. Leaving the village in the
 * meantime - back from a fight to the lobby and straight on to Adventure -
 * unmounted it with no game to destroy yet; the boot then went ahead anyway,
 * built a Phaser game on a container that was gone (ResizeObserver threw on
 * it, after the game was made) and nothing ever destroyed that game. Each
 * round left one more running game holding its own WebGL context, until the
 * browser ran out of contexts ("WebGL context LOST") - the freeze after a few
 * battles entered and left. Measured on a production build: four such games
 * running off the page after four rounds.
 */
import { render } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll } from "vitest";

const made: { destroyed: boolean }[] = [];
let release!: () => void;
const gate = new Promise<void>((r) => { release = r; });

vi.mock("phaser", async () => {
  // the import resolves only when the test says so - the village is gone by then
  await gate;
  class Scene { constructor(_key?: string) {} }
  class Game {
    record = { destroyed: false };
    events = { once: () => {}, on: () => {}, off: () => {} };
    scale = { displaySize: { width: 0, setAspectRatio: () => {} }, refresh: () => {} };
    loop = { wake: () => {}, sleep: () => {} };
    canvas = document.createElement("canvas");
    scene = { getScene: () => null, scenes: [] };
    constructor() { made.push(this.record); }
    destroy() { this.record.destroyed = true; }
  }
  const Phaser = { Game, Scene, AUTO: 0, WEBGL: 2, Scale: { ENVELOP: 4, CENTER_BOTH: 1 } };
  return { default: Phaser, ...Phaser };
});

beforeAll(() => {
  // WebGL answers, so the village goes on to boot its Phaser scene
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    if (type === "webgl" || type === "experimental-webgl") return { getExtension: () => ({ loseContext: () => {} }) } as never;
    return (real as (...a: unknown[]) => unknown).call(this, type, ...rest) as never;
  } as typeof HTMLCanvasElement.prototype.getContext;
});

describe("the village left before its scene booted", () => {
  it("never leaves a Phaser game running behind it", async () => {
    const errors: unknown[] = [];
    const onError = (reason: unknown) => { errors.push(reason); };
    process.on("unhandledRejection", onError);
    const spy = vi.spyOn(console, "error").mockImplementation((...a) => { errors.push(a.map(String).join(" ")); });
    try {
      const VillageScene = (await import("./VillageScene.svelte")).default;
      const { unmount } = render(VillageScene, { props: { onSummon: () => {} } });
      await new Promise((r) => setTimeout(r, 50));
      unmount(); // left before Phaser arrived
      release();
      await new Promise((r) => setTimeout(r, 300));
      expect(made.filter((g) => !g.destroyed), "a game nobody will destroy").toEqual([]);
      expect(errors.map(String), "no error from booting into a village that is gone").toEqual([]);
    } finally {
      process.off("unhandledRejection", onError);
      spy.mockRestore();
    }
  });
});
