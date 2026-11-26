/**
 * Start.js's unlock reveal when the browser cannot keep up.
 *
 * Every step of `unlockRegion` is raced against a 3 s timer, so a stalled
 * frame rate cannot leave the map unclickable. What the races did NOT stop
 * was the camera's own pan and zoom effects: at ~4 fps (SwiftShader, found
 * 2026-10-04) the 800 ms move onto the island was still running when its race
 * gave up, the `finally` snapped the camera to rest, and the still-running
 * effects pulled it back onto the island over the next frames. The map then
 * stayed zoomed in at 1.7 for the rest of the visit.
 *
 * A real Phaser camera, the real method, tweens that never finish (the
 * stall), and then the frames that come after it.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// The Phaser-canvas-probe stub battleReveal.test.ts installs: Phaser's own
// module-load side effect calls canvas.getContext("2d"), which jsdom answers
// with null.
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
let Phaser: any, Start: any;
beforeAll(async () => {
  Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  // @ts-expect-error Start.js is plain JS with no type declarations
  Start = (await import("./Start.js")).Start;
  // Phaser is one 7 MB bundle each worker parses again: ~0.5 s idle, and past
  // the default 10 s with the web and root suites running at once.
}, 30_000);

afterEach(() => vi.useRealTimers());

const W = 1600, H = 900;

/** Start's own methods on a scene where nothing animates on its own. */
function stalledScene() {
  const cam = new Phaser.Cameras.Scene2D.Camera(0, 0, W, H);
  cam.setBounds(0, 0, W, H);
  cam.setZoom(1);
  cam.centerOn(W / 2, H / 2);
  const text = () => {
    const t = {
      cameraFilter: 0,
      setOrigin: () => t, setDepth: () => t, setAlpha: () => t, setShadow: () => t,
      destroy() {},
    };
    return t;
  };
  const sc = Object.create(Start.prototype);
  Object.assign(sc, {
    _busy: false,
    baseZoom: 1,
    locked: new Set(["nelychbo"]),
    input: { enabled: true },
    scale: { width: W, height: H },
    cameras: { main: cam },
    add: { text },
    // A stalled loop: nothing a tween or the scene clock drives ever finishes.
    tweens: { add() {}, addCounter() {} },
    time: { delayedCall() {} },
    overlays: { nelychbo: { setAlpha() {} } },
    plaques: { nelychbo: { label: { setColor() {} } } },
  });
  return { sc, cam };
}

describe("Start.js — an unlock reveal the frame rate could not keep up with", () => {
  it("leaves the camera at rest, and the frames after it do not move it again", async () => {
    vi.useFakeTimers();
    const { sc, cam } = stalledScene();
    // One frame of the move onto the island before the loop stalls.
    const done = sc.unlockRegion("nelychbo");
    cam.update(0, 16);
    expect(cam.panEffect.isRunning).toBe(true);
    expect(cam.zoomEffect.isRunning).toBe(true);

    await vi.advanceTimersByTimeAsync(30_000); // every race gives up
    await done;
    expect(sc.input.enabled).toBe(true);
    expect(sc._busy).toBe(false);
    expect(sc.locked.has("nelychbo")).toBe(false);
    const rest = { zoom: cam.zoom, x: cam.scrollX, y: cam.scrollY };
    expect(rest.zoom).toBe(1);

    // The loop comes back: two seconds of frames.
    for (let t = 1; t <= 120; t++) cam.update(t * 16, 16);
    expect(cam.zoom).toBe(rest.zoom);
    expect(cam.scrollX).toBe(rest.x);
    expect(cam.scrollY).toBe(rest.y);
  });
});
