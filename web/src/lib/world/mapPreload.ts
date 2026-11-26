/**
 * The world map's files and per-pixel work, ready before Phaser touches them
 * (mapStatic.worker.js), so a map booted behind the running village holds its
 * frames for nothing but the steps Start.js runs in idle time.
 *
 * Before this the first boot's `buildStaticData` held the main thread ~1.1 s
 * and the first draw of the map art decoded it there, ~680 ms (1920x1080,
 * 2026-10-30, tools/adventure_map/preload.cjs).
 *
 * Null means it could not be done: no Worker, a file that did not arrive, a
 * browser without OffscreenCanvas. The caller then boots the map the old way,
 * whose own guards (mapAssets.ts) say what to do about a missing file.
 */
import { mapTextureFile } from "./mapAssets";

export interface PreparedMap {
  map: ImageBitmap;
  staticData: any;
}

/** A worker that has said nothing by now is not going to; a boot never waits on it for good. */
const WORKER_LIMIT_MS = 30000;

/** Survives a game's reboot, as Start.js's own cache does: only the art is decoded again. */
let staticData: any = null;

function fromWorker(mapFile: string): Promise<PreparedMap | null> {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    let worker: Worker | undefined;
    const done = (v: PreparedMap | null) => { clearTimeout(limit); worker?.terminate(); resolve(v); };
    const limit = setTimeout(() => { console.error("[worldmap] preload worker timed out"); done(null); }, WORKER_LIMIT_MS);
    try {
      worker = new Worker(new URL("./mapStatic.worker.js", import.meta.url), { type: "module" });
    } catch (e) {
      console.error("[worldmap] preload worker did not start", e);
      done(null);
      return;
    }
    worker.onmessage = ({ data }) => {
      if (data.error) console.error("[worldmap] preload failed:", data.error);
      done(data.error ? null : data);
    };
    worker.onerror = (e) => { console.error("[worldmap] preload worker failed", e.message); done(null); };
    worker.postMessage({ mapFile, landMask: "/world/land_mask.png", regionsPaint: "/world/regions_paint.png" });
  });
}

/** createImageBitmap decodes off the main thread: the worker is for the pixel work. */
async function bitmapOf(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return createImageBitmap(await res.blob());
}

/**
 * Only the pixel work, for a boot that loads its files the old way (the map
 * as a screen of its own, under Adventure's cover - the phone): there
 * `buildStaticData` ran on the main thread, ~2 s of the cover on a phone
 * profile (CPU x4, 2026-11-02). The art the worker decoded is let go. Null:
 * the boot does the work itself, as before.
 */
export async function prepareStaticData(): Promise<any | null> {
  if (staticData) return staticData;
  const p = await fromWorker(mapTextureFile());
  if (!p) return null;
  p.map.close();
  staticData = p.staticData;
  return staticData;
}

export async function prepareMap(): Promise<PreparedMap | null> {
  const mapFile = mapTextureFile();
  if (staticData) {
    try {
      return { map: await bitmapOf(mapFile), staticData };
    } catch (e) {
      console.error("[worldmap] map art did not arrive", e);
      return null;
    }
  }
  const p = await fromWorker(mapFile);
  if (!p) return null;
  staticData = p.staticData;
  return p;
}
