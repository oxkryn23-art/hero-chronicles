/**
 * Loads the Shop's and the Heroes window's images in the background, once the
 * village has settled, so the first open of either waits for neither. Measured
 * before this (real Chrome, 1920x1080, 100 ms / 20 Mbit/s): a first Shop open
 * took ~2.1 s and a first Heroes open ~2.4 s, of which ~1.6-1.8 s was
 * downloading their 52 / 101 images and then their scene code.
 *
 * The code half is gone: every window is DOM since 2026-09-18 and ships in the
 * main bundle, so there is no scene module left to pull in ahead of time. Only
 * the images still cost anything on a first open.
 *
 * Kept out of the village's way on purpose:
 *  - it starts SETTLE_MS after the village screen appears, and only in an idle
 *    callback;
 *  - images go a few at a time, each batch in its own idle callback, and at
 *    low fetch priority;
 *  - it does nothing the windows would not do anyway: the same modules and the
 *    same image URLs, through the same page-wide image map (assetPreload.ts),
 *    so a window opened mid-preload joins the loads already running.
 */
import { loadImage } from "./assetPreload";
import { shopImageSources } from "./shop/shopAssets";
import { equipmentStaticSources, heroArtUrls } from "./equipment/equipmentAssets";

/** Wait after the village appears before touching the network. */
const SETTLE_MS = 4000;
/** Images started per idle slice. */
const BATCH = 4;

type IdleWindow = Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };

function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    const w = window as IdleWindow;
    if (w.requestIdleCallback) w.requestIdleCallback(() => resolve(), { timeout: 3000 });
    else setTimeout(resolve, 50);
  });
}

/**
 * Start the preload for this account's village visit. Returns a cancel
 * function; cancelling stops scheduling further work (loads already started
 * finish, and stay useful to the windows).
 */
export function scheduleWindowPreload(heroIds: () => string[]): () => void {
  let cancelled = false;
  const timer = setTimeout(() => void run(), SETTLE_MS);

  async function run() {
    await whenIdle();
    if (cancelled) return;

    const urls = [
      ...new Set([
        ...Object.values(shopImageSources()),
        ...Object.values(equipmentStaticSources()),
        ...heroArtUrls(heroIds()),
      ]),
    ];
    for (let i = 0; i < urls.length; i += BATCH) {
      await whenIdle();
      if (cancelled) return;
      await Promise.all(urls.slice(i, i + BATCH).map((u) => loadImage(u, { lowPriority: true })));
    }
  }

  return () => {
    cancelled = true;
    clearTimeout(timer);
  };
}
