/**
 * A PAINTED CANVAS AS A PNG URL, ENCODED OFF THE MAIN THREAD (2026-11-02).
 *
 * The windows paint pictures of their own - a tinted frame (tint.ts), a nine-slice frame at its size
 * (nineSlice.ts), a rarity glow (glow.ts) - and hand them to the DOM as a PNG url. The PNG encode was the
 * cost: `toDataURL` runs it on the main thread, and so, in Chrome, does `toBlob` - it encodes in idle
 * tasks of the main thread (walk.cjs --perf --profile: 57 + 79 samples of toBlob opening the Shop, 121 of
 * toDataURL opening the Heroes).
 *
 * Here the pixels are copied into an ImageBitmap - a copy, not an encode - and a worker draws them onto an
 * OffscreenCanvas and encodes it there (pngEncode.worker.ts). The decoded picture is the canvas's, pixel
 * for pixel (checked in Chrome against toDataURL: tools/decode_check/check.cjs). Where there are no
 * workers or no OffscreenCanvas (jsdom, an old browser), or the worker fails: `toDataURL`, as before.
 */

let worker: Worker | null | undefined;
let nextId = 1;
const waiting = new Map<number, { ok: (url: string) => void; bad: (e: Error) => void }>();

function encoder(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  try {
    if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function" || typeof createImageBitmap !== "function") return null;
    const w = new Worker(new URL("./pngEncode.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<{ id: number; blob?: Blob; error?: string }>) => {
      const job = waiting.get(e.data.id);
      if (!job) return;
      waiting.delete(e.data.id);
      if (e.data.blob) job.ok(URL.createObjectURL(e.data.blob));
      else job.bad(new Error(e.data.error ?? "no PNG"));
    };
    w.onerror = () => {
      // a worker that cannot start: every job waiting, and every later one, goes the old way
      worker = null;
      for (const [, job] of waiting) job.bad(new Error("encoder failed"));
      waiting.clear();
    };
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

/** `canvas` as a PNG url (an object URL, or a data URL where the worker is not there). */
export async function pngUrlOf(canvas: HTMLCanvasElement): Promise<string> {
  const w = encoder();
  if (!w || !canvas.width || !canvas.height) return canvas.toDataURL("image/png");
  try {
    const bitmap = await createImageBitmap(canvas);
    return await new Promise<string>((ok, bad) => {
      const id = nextId++;
      waiting.set(id, { ok, bad });
      w.postMessage({ id, bitmap }, [bitmap]);
    });
  } catch {
    return canvas.toDataURL("image/png");
  }
}
