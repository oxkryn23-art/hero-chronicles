/**
 * A chest scene unmounted while it is still booting must never build its
 * game (2026-10-03). It used to: the game is built after two awaits, the
 * cleanup ran with nothing to destroy, the game was built anyway - and five
 * seconds later its auto-open called the dead host's callbacks, which started
 * a reward count, with sound, nobody could see.
 *
 * jsdom has no WebGL and no Phaser that runs, so both are stand-ins: a canvas
 * that answers the WebGL probe, and a Phaser whose Game only counts itself.
 */
import { render } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const games: unknown[] = [];
vi.mock("phaser", () => ({
  default: {
    Game: class { constructor(cfg: unknown) { games.push(cfg); } destroy() {} },
    Scene: class {},
    Scale: { FIT: 0, CENTER_BOTH: 0 },
    AUTO: 0,
  },
}));

import ChestScene from "./ChestScene.svelte";

let getContext: typeof HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  vi.useFakeTimers();
  games.length = 0;
  getContext = HTMLCanvasElement.prototype.getContext;
  // answers the WebGL probe, so the scene takes the real boot path
  HTMLCanvasElement.prototype.getContext = (() => ({ getExtension: () => null })) as never;
});
afterEach(() => {
  HTMLCanvasElement.prototype.getContext = getContext;
  vi.useRealTimers();
});

/** Let the image preload's own 2 s timeout pass, and the import resolve. */
async function bootTime() {
  await vi.advanceTimersByTimeAsync(2500);
  await vi.dynamicImportSettled();
  await vi.advanceTimersByTimeAsync(10);
}

describe("ChestScene's boot", () => {
  it("left mounted, it builds its game (the stand-ins work)", async () => {
    render(ChestScene, { props: {} });
    await bootTime();
    expect(games).toHaveLength(1);
  });

  it("unmounted mid-boot, it builds nothing - so nothing can fire later", async () => {
    const r = render(ChestScene, { props: {} });
    await vi.advanceTimersByTimeAsync(100); // still waiting on its images
    r.unmount();
    await bootTime();
    expect(games).toHaveLength(0);
  });
});
