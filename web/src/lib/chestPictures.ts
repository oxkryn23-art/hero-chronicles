import { uiPicture } from "./sheetFormat";

/**
 * The chest scene's pictures (ChestScene.svelte), in one place so the fight
 * can fetch them before the chest is needed.
 *
 * Together they are ~3.5 MB. On a slow connection (400 ms, 1.5 Mbit/s) they
 * were still downloading when the tutorial's VICTORY came, the scene never
 * finished booting, and the tutorial's "Select the chest" step had nothing to
 * point at (4 runs of 4). The tutorial's fight
 * fetches them while it is played (Battle.svelte, `tutorialFight`); the
 * reward's watchdog (ChestReward.svelte, CHEST_READY_MS) is the net under it.
 */
export function chestPictures(): Record<string, string> {
  return {
    chestClosed: uiPicture("/chest/chestkaClosed.png"),
    chestMid: uiPicture("/chest/chestkaMidopen.png"),
    chestOpen: uiPicture("/chest/chestkaOpen.png"),
    glowCore: "/chest/glowCore.png",
    glowSoft: "/chest/glowSoft.png",
  };
}

let started = false;

/**
 * Fetch every chest picture once, into the HTTP cache the scene's own fetch
 * (phaserBitmaps.ts decodedPicture) and the fallback <img> then read from.
 * Fire and forget: a failure only means the scene loads them itself, as
 * before. Once per page.
 */
export function preloadChestPictures(fetcher: typeof fetch | undefined = globalThis.fetch): void {
  if (started || typeof fetcher !== "function") return;
  started = true;
  for (const src of Object.values(chestPictures())) {
    void fetcher(src).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
  }
}

/** test-only: forget that the pictures were asked for */
export function _resetChestPreload(): void {
  started = false;
}
