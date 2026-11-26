/**
 * A painted canvas becomes a PNG url in a worker, never on the main thread (pngEncode.ts); without a
 * worker, toDataURL as before. The windows' painters encode through it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const saved = { Worker: globalThis.Worker, OffscreenCanvas: (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas, createImageBitmap: globalThis.createImageBitmap, url: URL.createObjectURL };

afterEach(() => {
  Object.assign(globalThis, { Worker: saved.Worker, OffscreenCanvas: saved.OffscreenCanvas, createImageBitmap: saved.createImageBitmap });
  URL.createObjectURL = saved.url;
  vi.resetModules();
});

/** A canvas whose toDataURL is counted. */
function canvas() {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 3;
  let dataUrls = 0;
  c.toDataURL = () => { dataUrls++; return "data:image/png;base64,xx"; };
  return { c, dataUrls: () => dataUrls };
}

describe("a painted picture's PNG", () => {
  it("is encoded in the worker: the canvas's pixels go there as a bitmap, the PNG comes back as an object URL", async () => {
    const sent: unknown[] = [];
    class FakeWorker {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror: (() => void) | null = null;
      postMessage(msg: { id: number; bitmap: unknown }, transfer: unknown[]) {
        sent.push(msg.bitmap, transfer[0]);
        queueMicrotask(() => this.onmessage?.({ data: { id: msg.id, blob: new Blob(["png"]) } }));
      }
    }
    const bitmap = { width: 4, height: 3 };
    Object.assign(globalThis, { Worker: FakeWorker, OffscreenCanvas: class {}, createImageBitmap: async () => bitmap });
    URL.createObjectURL = () => "blob:png/1";
    const { pngUrlOf } = await import("./pngEncode");
    const { c, dataUrls } = canvas();
    expect(await pngUrlOf(c)).toBe("blob:png/1");
    expect(sent).toEqual([bitmap, bitmap]);
    expect(dataUrls()).toBe(0);
  });

  it("without a worker (or OffscreenCanvas) it is toDataURL, as before", async () => {
    Object.assign(globalThis, { Worker: undefined, OffscreenCanvas: undefined });
    const { pngUrlOf } = await import("./pngEncode");
    const { c, dataUrls } = canvas();
    expect(await pngUrlOf(c)).toBe("data:image/png;base64,xx");
    expect(dataUrls()).toBe(1);
  });

  it("a worker that fails sends the job it had, and every later one, the old way", async () => {
    class BrokenWorker {
      onmessage: unknown = null;
      onerror: (() => void) | null = null;
      postMessage() { queueMicrotask(() => this.onerror?.()); }
    }
    Object.assign(globalThis, { Worker: BrokenWorker, OffscreenCanvas: class {}, createImageBitmap: async () => ({}) });
    const { pngUrlOf } = await import("./pngEncode");
    const { c, dataUrls } = canvas();
    expect(await pngUrlOf(c)).toBe("data:image/png;base64,xx");
    expect(await pngUrlOf(c)).toBe("data:image/png;base64,xx");
    expect(dataUrls()).toBe(2);
  });

  it("the tint, the nine-slice frame and the glow encode through it, never toDataURL or toBlob themselves", () => {
    for (const f of ["tint.ts", "nineSlice.ts", "glow.ts"]) {
      const src = readFileSync(resolve(__dirname, f), "utf8").replace(/^\s*(\*|\/\/).*$/gm, "");
      expect(src, f).toMatch(/pngUrlOf/);
      expect(src, f).not.toMatch(/\.toDataURL\(|\.toBlob\(/);
    }
  });
});
