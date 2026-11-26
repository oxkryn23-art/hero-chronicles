/**
 * Generated textures (a panel backdrop, a rarity glow) are painted once per
 * page and handed to every later Phaser game, as a plain image texture.
 *
 * Why it matters: each window's game is destroyed on close, so without the
 * page-wide canvas every Shop open painted its ~1600x900 backdrop again, pixel
 * by pixel, and `addCanvas` then read every pixel back (getImageData). The
 * test uses two separate fake games — the situation a second open creates —
 * and counts what reaches the canvas and the texture managers.
 */
import { describe, it, expect, vi } from "vitest";
import { buildPanelBackdrop } from "./shared.js";

/** A fake scene with its own texture manager, recording every add. */
function fakeGame() {
  const textures = new Map<string, unknown>();
  const added: Array<{ how: string; key: string; source: unknown }> = [];
  const displayed: Array<[number, number]> = [];
  const scene = {
    textures: {
      exists: (k: string) => textures.has(k),
      addImage: (k: string, src: unknown) => { textures.set(k, src); added.push({ how: "addImage", key: k, source: src }); },
      addCanvas: (k: string, src: unknown) => { textures.set(k, src); added.push({ how: "addCanvas", key: k, source: src }); },
      get: () => ({ getSourceImage: () => ({}) }),
    },
    add: {
      image: () => ({
        setOrigin() { return this; },
        setDisplaySize(w: number, h: number) { displayed.push([w, h]); return this; },
      }),
    },
  };
  return { scene, added, displayed };
}

describe("buildPanelBackdrop — painted once per page, not once per game", () => {
  it("a second game gets the first game's canvas, unpainted and without a pixel read-back", () => {
    // jsdom has no 2D canvas; count the paints through the context it hands out.
    const getContext = vi.fn(() => ({
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect() {},
      getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      putImageData() {},
      set fillStyle(_v: unknown) {},
    }));
    const realCreate = document.createElement.bind(document);
    const spy = vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = realCreate(tag);
      if (tag === "canvas") (el as HTMLCanvasElement).getContext = getContext as never;
      return el;
    });

    // A size no other test paints, so the page-wide map starts empty for it.
    const first = fakeGame();
    const second = fakeGame();
    buildPanelBackdrop(first.scene, null, 0, 0, 37, 11);
    buildPanelBackdrop(second.scene, null, 0, 0, 37, 11);
    spy.mockRestore();

    expect(getContext).toHaveBeenCalledTimes(1);
    expect(first.added).toHaveLength(1);
    expect(second.added).toHaveLength(1);
    expect(second.added[0]!.source).toBe(first.added[0]!.source);
    // A plain texture, never a CanvasTexture (whose constructor reads pixels).
    expect([...first.added, ...second.added].every((a) => a.how === "addImage")).toBe(true);
  });

  it("is painted at a quarter of the panel and drawn at the panel's full size", () => {
    const realCreate = document.createElement.bind(document);
    const spy = vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = realCreate(tag);
      if (tag === "canvas") {
        (el as HTMLCanvasElement).getContext = (() => ({
          createRadialGradient: () => ({ addColorStop() {} }),
          fillRect() {},
          getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData() {},
          set fillStyle(_v: unknown) {},
        })) as never;
      }
      return el;
    });
    const game = fakeGame();
    buildPanelBackdrop(game.scene, null, 0, 0, 1608, 877);
    spy.mockRestore();

    const canvas = game.added[0]!.source as HTMLCanvasElement;
    expect([canvas.width, canvas.height]).toEqual([402, 220]); // ceil(1608/4), ceil(877/4)
    expect(game.displayed).toEqual([[1608, 877]]);
  });
});
