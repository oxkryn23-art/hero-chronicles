/**
 * Every frame of a window vanished for good on a first load (2026-10-11): the
 * frame PNGs queued behind a screen's worth of avatar requests, outlasted
 * loadImage's 2 s cap, and the painters copied an image that had not arrived
 * into their canvases - an empty bitmap, cached for the life of the page.
 *
 * A painter that caches what it draws must draw from a LOADED image
 * (loadedImage), and must not keep a failure.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadedImage } from "../assetPreload";

// The tests that import nineSlice afresh compile it (and stageContext.svelte)
// on the spot: under a loaded machine that alone outlasted the 5 s default.
const FRESH_IMPORT_MS = 30_000;

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** An <img> that "arrives" when told to: jsdom never loads images itself. */
function arrive(img: HTMLImageElement, width: number) {
  Object.defineProperty(img, "naturalWidth", { configurable: true, get: () => width });
  Object.defineProperty(img, "complete", { configurable: true, get: () => true });
  img.dispatchEvent(new Event(width > 0 ? "load" : "error"));
}

describe("loadedImage", () => {
  it("does not hand out the image at the 2 s cap - only once it has loaded", async () => {
    vi.useFakeTimers();
    const created: HTMLImageElement[] = [];
    const RealImage = globalThis.Image;
    globalThis.Image = class extends RealImage {
      constructor() { super(); created.push(this); }
    } as typeof Image;
    try {
      let got: HTMLImageElement | null = null;
      const p = loadedImage("/x/framePaintLoaded-slow.png").then((i) => (got = i));
      await vi.advanceTimersByTimeAsync(2500); // the cap has passed
      expect(got, "handed out before it loaded").toBeNull();
      arrive(created[0]!, 64);
      await p;
      expect(got).toBe(created[0]);
    } finally {
      globalThis.Image = RealImage;
    }
  });

  it("rejects an image that fails, so nothing is painted from it", async () => {
    vi.useFakeTimers();
    const created: HTMLImageElement[] = [];
    const RealImage = globalThis.Image;
    globalThis.Image = class extends RealImage {
      constructor() { super(); created.push(this); }
    } as typeof Image;
    try {
      const p = loadedImage("/x/framePaintLoaded-broken.png");
      const caught = p.catch((e: Error) => e);
      await vi.advanceTimersByTimeAsync(2500);
      arrive(created[0]!, 0);
      expect(await caught).toBeInstanceOf(Error);
    } finally {
      globalThis.Image = RealImage;
    }
  });
});

describe("the painters that cache a canvas", () => {
  it("draw from loadedImage, never from the capped loadImage", () => {
    // The import IS the guarantee: a painter on loadImage is the bug.
    for (const file of ["src/lib/ui/nineSlice.ts", "src/lib/ui/tint.ts", "src/lib/ui/glow.ts"]) {
      const src = read(file);
      expect(src, file).toMatch(/import \{[^}]*\bloadedImage\b[^}]*\} from "\.\.\/assetPreload"/);
      expect(src, file).not.toMatch(/\bloadImage\(/);
    }
  });

  it("a frame whose image failed is painted on the next ask, not kept as a failure", async () => {
    vi.resetModules();
    let calls = 0;
    vi.doMock("../assetPreload", () => ({
      loadedImage: async () => {
        calls += 1;
        if (calls === 1) throw new Error("not this time");
        return { naturalWidth: 104, naturalHeight: 104 } as HTMLImageElement;
      },
    }));
    // jsdom has no 2D canvas: a context that records nothing and a fixed url
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      { setTransform() {}, drawImage() {} } as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:frame");
    const { buildFrame, frameBitmap } = await import("./nineSlice");

    await expect(buildFrame("/x/frame.png", 120, 120)).rejects.toThrow();
    expect(frameBitmap("/x/frame.png", 120, 120)).toBe("");
    await expect(buildFrame("/x/frame.png", 120, 120)).resolves.toBe("data:frame");
    expect(calls).toBe(2);
    expect(frameBitmap("/x/frame.png", 120, 120)).toBe("data:frame");
    vi.doUnmock("../assetPreload");
  }, FRESH_IMPORT_MS);
});

describe("requestFrame", () => {
  it("paints a frame its window did not warm, and answers true once it exists", async () => {
    vi.resetModules();
    vi.doMock("../assetPreload", () => ({
      loadedImage: async () => ({ naturalWidth: 104, naturalHeight: 104 }) as HTMLImageElement,
    }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      { setTransform() {}, drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }), putImageData() {} } as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:lazy");
    const { frameUrl, requestFrame } = await import("./nineSlice");

    const spec = { src: "/x/unwarmed.png", tint: 0xd6b06c, w: 72, h: 72 };
    expect(frameUrl(spec, 1)).toBe("");
    await expect(requestFrame(spec, 1)).resolves.toBe(true);
    expect(frameUrl(spec, 1)).toBe("data:lazy");
    vi.doUnmock("../assetPreload");
  }, FRESH_IMPORT_MS);

  it("asks once for an image that never loads, so a re-rendering reader cannot loop", async () => {
    vi.resetModules();
    let loads = 0;
    vi.doMock("../assetPreload", () => ({
      loadedImage: async () => { loads += 1; throw new Error("broken"); },
    }));
    const { requestFrame } = await import("./nineSlice");

    const spec = { src: "/x/broken.png", tint: null, w: 72, h: 72 };
    for (let i = 0; i < 5; i++) await expect(requestFrame(spec, 1)).resolves.toBe(false);
    expect(loads).toBe(1);
    vi.doUnmock("../assetPreload");
  }, FRESH_IMPORT_MS);

  it("Box asks for its own frame and has its readers look again once it is painted", () => {
    const box = read("src/lib/ui/Box.svelte");
    expect(box).toMatch(/requestFrame\(\{ src: frameSrc\(frame\), tint, w, h, inset \}, resolution\(\)\)\.then\(\(ok\) => \{ if \(ok\) bumpPaint\(\); \}\)/);
  });

  it("the painters import no Svelte module - the bake runs them in Node", () => {
    // 2026-10-11: nineSlice briefly imported stageContext.svelte for bumpPaint,
    // and `npm run bake:variants` died on `$state is not defined`.
    for (const file of ["src/lib/ui/nineSlice.ts", "src/lib/ui/tint.ts", "src/lib/assetPreload.ts"]) {
      expect(read(file), file).not.toMatch(/from "[^"]*\.svelte(\.ts)?"/);
    }
  });
});
