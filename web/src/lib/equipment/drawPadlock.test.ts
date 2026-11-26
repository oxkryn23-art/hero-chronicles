/**
 * `drawPadlock` — the ONE padlock drawing, after three separate copies of it
 * were folded together (2026-09-03).
 *
 * These tests exist because the migration's whole claim is "byte-identical
 * geometry, no visual change". That claim is checkable without a browser:
 * the function is pure Graphics calls, so a recording stub captures exactly
 * what it draws, and the numbers the two removed copies used are pinned here
 * literally. If a future edit changes the shape, these fail — which is the
 * point, since nothing else in the suite renders it.
 */
import { describe, it, expect } from "vitest";
import { drawPadlock, PADLOCK_TEXTURE } from "./shared.js";
import { UI_ICON, PADLOCK_BOX } from "../ui/uiIcons";

type Call = [string, ...unknown[]];

function recordingScene() {
  const calls: Call[] = [];
  const gfx = {
    fillStyle: (...a: unknown[]) => { calls.push(["fillStyle", ...a]); return gfx; },
    fillRoundedRect: (...a: unknown[]) => { calls.push(["fillRoundedRect", ...a]); return gfx; },
    lineStyle: (...a: unknown[]) => { calls.push(["lineStyle", ...a]); return gfx; },
    beginPath: () => { calls.push(["beginPath"]); return gfx; },
    arc: (...a: unknown[]) => { calls.push(["arc", ...a]); return gfx; },
    strokePath: () => { calls.push(["strokePath"]); return gfx; },
  };
  return { scene: { add: { graphics: () => gfx } }, calls, gfx };
}

describe("drawPadlock", () => {
  // The exact call sequence ProfileScene.js's own inline copy made, with the
  // literals it used (scale 1, 0x5c6a80, alpha 1) — copied off that code
  // before deleting it.
  it("at defaults, draws what ProfileScene's inline copy drew", () => {
    const { scene, calls } = recordingScene();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    drawPadlock(scene as any, null, 100, 200);
    expect(calls).toEqual([
      ["fillStyle", 0x5c6a80, 1],
      ["fillRoundedRect", 100 - 12, 200 - 3, 24, 20, 4],
      ["lineStyle", 4, 0x5c6a80, 1],
      ["beginPath"],
      ["arc", 100, 200 - 4, 8, Math.PI, 0],
      ["strokePath"],
    ]);
  });

  // CombatHudScene.js's own drawLock() took positional (scale, color, alpha)
  // and its locked-AUTO button really does use alpha 0.5 — the one field the
  // shared version was missing before this merge.
  it("scale and alpha match what CombatHudScene's drawLock produced", () => {
    const { scene, calls } = recordingScene();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    drawPadlock(scene as any, null, 50, 60, { scale: 0.75, alpha: 0.5 });
    expect(calls).toEqual([
      ["fillStyle", 0x5c6a80, 0.5],
      ["fillRoundedRect", 50 - 12 * 0.75, 60 - 3 * 0.75, 24 * 0.75, 20 * 0.75, 4 * 0.75],
      ["lineStyle", 4 * 0.75, 0x5c6a80, 0.5],
      ["beginPath"],
      ["arc", 50, 60 - 4 * 0.75, 8 * 0.75, Math.PI, 0],
      ["strokePath"],
    ]);
  });

  it("adds itself to the group it is given, and returns the graphics", () => {
    const { scene, gfx } = recordingScene();
    const added: unknown[] = [];
    const group = { add: (o: unknown) => added.push(o) };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = drawPadlock(scene as any, group as any, 0, 0);
    expect(added).toEqual([gfx]);
    expect(out).toBe(gfx);
  });

  // Since 2026-10-28: the painted padlock, whenever the scene has it loaded -
  // the drawn shape above is only the fallback for a scene that has not.
  it("draws the painted padlock when the scene has its texture, at the drawn one's size", () => {
    const made: Record<string, unknown>[] = [];
    const img = {
      key: "", x: 0, y: 0, w: 0, h: 0, alpha: 1, origin: -1,
      setOrigin(o: number) { this.origin = o; return this; },
      setAlpha(a: number) { this.alpha = a; return this; },
      setDisplaySize(w: number, h: number) { this.w = w; this.h = h; return this; },
    };
    const scene = {
      textures: { exists: (k: string) => k === PADLOCK_TEXTURE },
      add: {
        image: (x: number, y: number, key: string) => { Object.assign(img, { x, y, key }); made.push(img); return img; },
        graphics: () => { throw new Error("drew the fallback shape"); },
      },
    };
    const added: unknown[] = [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = drawPadlock(scene as any, { add: (o: unknown) => added.push(o) } as any, 40, 50, { scale: 1.1, alpha: 0.5 });
    expect(out).toBe(img);
    expect(added).toEqual([img]);
    expect(img).toMatchObject({ key: PADLOCK_TEXTURE, x: 40, y: 50, origin: 0.5, alpha: 0.5, w: PADLOCK_BOX * 1.1, h: PADLOCK_BOX * 1.1 });
    // the texture key is what the scenes preload the painted file under
    expect(UI_ICON.padlock).toBe("/ui/icons/padlock.png");
  });
});
