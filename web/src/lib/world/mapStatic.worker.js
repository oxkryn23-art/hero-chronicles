// The world map's load, off the main thread (mapPreload.ts): the files fetched
// and decoded here, the per-pixel work of mapStatic.js done here, and everything
// handed back as ImageBitmaps, which the page can upload without decoding or
// drawing anything. Nothing comes back but a message: a failure is the page's
// to answer (it boots the map the old way).
import { buildStaticData } from "./mapStatic.js";

const offscreen = (w, h) => new OffscreenCanvas(w, h);

async function decode(url, required) {
  const res = await fetch(url);
  if (!res.ok) {
    if (required) throw new Error(`${url}: ${res.status}`);
    return null;
  }
  return createImageBitmap(await res.blob());
}

self.onmessage = async ({ data: { mapFile, landMask, regionsPaint } }) => {
  try {
    const [map, land, paint] = await Promise.all([decode(mapFile, true), decode(landMask, false), decode(regionsPaint, false)]);
    const s = buildStaticData({ map, landMask: land, regionsPaint: paint }, offscreen);
    land?.close();
    paint?.close();
    const transfer = [map, s.landOwner.buffer];
    const bitmap = (cv) => {
      const bm = cv.transferToImageBitmap();
      transfer.push(bm);
      return bm;
    };
    const regionCanvases = {};
    for (const [id, rc] of Object.entries(s.regionCanvases)) {
      regionCanvases[id] = { ...rc, canvas: bitmap(rc.canvas), veil: bitmap(rc.veil) };
    }
    const staticData = {
      ...s,
      regionCanvases,
      waveACanvas: bitmap(s.waveACanvas),
      waveBCanvas: bitmap(s.waveBCanvas),
      seaMaskCanvas: bitmap(s.seaMaskCanvas),
    };
    self.postMessage({ map, staticData }, transfer);
  } catch (e) {
    self.postMessage({ error: String(e?.message ?? e) });
  }
};
