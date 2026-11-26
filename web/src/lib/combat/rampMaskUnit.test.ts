/**
 * THE RAMP PIPELINE LEAVES TEXTURE UNIT 0 ACTIVE (rampPipeline.js, note 5).
 *
 * Phaser's SinglePipeline flush binds the next sheet into whatever texture
 * unit is ACTIVE - it switches to TEXTURE0 only when its own cache is empty.
 * The ramp pipeline binds a variant's mask on unit 1; left there, the next
 * sprite's sheet went over the mask and unit 0 kept the last sheet. Try
 * Spells showed it first (round 6): Dohan, Fohan, Wohan and Firelyn in one
 * team drew Firelyn as a strip of Mohan, and every other Mohan as torn pieces
 * of Dohan's hit sheet while he swung.
 *
 * The real onBind, on a stand-in GL that records the active unit and what is
 * bound where.
 */
import { describe, it, expect, beforeAll } from "vitest";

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
let Pipeline: any;
beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  // @ts-expect-error - a plain JS module, no declaration file
  Pipeline = (await import("./rampPipeline.js")).ElementRampPipeline;
  // Phaser is one 7 MB bundle each worker parses again: ~0.5 s idle, and past
  // the default 10 s with the web and root suites running at once.
}, 30_000);

const TEXTURE0 = 0x84c0;
const STOPS = [[0, 0, 0], [0.3, 0.3, 0.3], [0.6, 0.6, 0.6], [1, 1, 1]];

function pipelineOn(masks: Set<string>) {
  const gl = {
    TEXTURE0, TEXTURE_2D: 0x0de1, active: TEXTURE0, bound: new Map<number, unknown>(),
    activeTexture(u: number) { gl.active = u; },
    bindTexture(_t: number, tex: unknown) { gl.bound.set(gl.active - TEXTURE0, tex); },
  };
  const p = Object.create(Pipeline.prototype);
  Object.assign(p, {
    gl,
    game: { textures: {
      exists: (k: string) => masks.has(k),
      get: (k: string) => ({ source: [{ glTexture: { webGLTexture: `gl:${k}` } }] }),
    } },
    flush() {}, set1f() {}, set2f() {}, set3fv() {}, set1i() {},
  });
  return { p, gl };
}
const spriteOn = (sheet: string) => ({ texture: { key: sheet }, pipelineData: { stops: STOPS, level: 6 } });

describe("ElementRampPipeline.onBind and the active texture unit", () => {
  it("binds a variant's mask on unit 1 and leaves unit 0 active for the next sheet", () => {
    const { p, gl } = pipelineOn(new Set(["mohan_back_idle_mask"]));
    p.onBind(spriteOn("mohan_back_idle"));
    expect(gl.bound.get(1), "the mask on unit 1").toBe("gl:mohan_back_idle_mask");
    expect(gl.active - TEXTURE0, "unit 0 active, where Phaser's flush binds the next sheet").toBe(0);
  });

  it("a sprite without a mask binds nothing and leaves the unit as it was", () => {
    const { p, gl } = pipelineOn(new Set());
    p.onBind(spriteOn("witch_front_idle"));
    expect(gl.bound.size).toBe(0);
    expect(gl.active).toBe(TEXTURE0);
  });
});
