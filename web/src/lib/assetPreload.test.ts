/**
 * One image per URL for the page: a window opened after (or during) the
 * background preload must reuse its images, not download them a second time.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { loadImage, loadImages } from "./assetPreload";

afterEach(() => vi.useRealTimers());

describe("assetPreload", () => {
  it("the same URL is one image element, however many times and ways it is asked for", async () => {
    vi.useFakeTimers();
    const created: HTMLImageElement[] = [];
    const RealImage = globalThis.Image;
    globalThis.Image = class extends RealImage {
      constructor() { super(); created.push(this); }
    } as typeof Image;
    try {
      const a = loadImage("/x/only-this-test-a.png", { lowPriority: true });
      const b = loadImages({ k1: "/x/only-this-test-a.png", k2: "/x/only-this-test-b.png" });
      vi.advanceTimersByTime(2000); // jsdom never loads images: the 2 s cap resolves them
      const [imgA, map] = await Promise.all([a, b]);
      expect(created).toHaveLength(2);
      expect(map.k1).toBe(imgA);
      expect(map.k2).not.toBe(imgA);
    } finally {
      globalThis.Image = RealImage;
    }
  });

  it("a background load asks for low fetch priority", async () => {
    vi.useFakeTimers();
    const p = loadImage("/x/only-this-test-low.png", { lowPriority: true });
    vi.advanceTimersByTime(2000);
    const img = (await p) as HTMLImageElement & { fetchPriority?: string };
    expect(img.fetchPriority).toBe("low");
  });
});
