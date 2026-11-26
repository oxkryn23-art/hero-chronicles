/**
 * The WebGL mist, started on index.html's boot splash - a small module of its own (web/bootMistEntry.ts puts it on
 * the page apart from the game's 1.4 MB bundle), so the mist comes while that bundle is still on its way.
 *
 * After the first paint, never before it: the context and the shaders are made, the shaders compile on the
 * driver's own thread where it can (KHR_parallel_shader_compile) and the noise in a worker (mist.ts makeNoise), so
 * nothing here holds up the page. The mask is the splash's own inlined copy - no request. The CSS mist under it
 * fades out by exactly as much as this one fades in (`--gl` on the splash), so the two together never thin or
 * thicken. The mist is kept for the landing (landing/mistKeeper.ts), which takes over this very canvas as the
 * splash fades; reduced motion makes it the calm drift, as on the landing.
 */
import { createMist, type Mist } from "../landing/mist";
import { holdForSplash } from "../landing/mistKeeper";
import maskUrl from "./fog-mask-lqip.webp";

function inSplash(m: Mist): HTMLElement | null {
  return m.element.closest<HTMLElement>("#boot-splash");
}

export function startBootMist(doc: Document = document): Mist | null {
  const splash = doc.getElementById("boot-splash");
  const scene = splash?.querySelector(".bl-scene");
  if (!splash || !scene) return null;
  const canvas = doc.createElement("canvas");
  canvas.className = "bl-gl";
  canvas.setAttribute("aria-hidden", "true");
  scene.appendChild(canvas);
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fail = () => {
    if (canvas.closest("#boot-splash")) { canvas.remove(); splash.style.removeProperty("--gl"); }
  };
  const mist = createMist(canvas, { mask: maskUrl, calm: reduced, onFail: fail }, fail);
  if (!mist) return null;
  holdForSplash(mist);
  if (doc.visibilityState !== "hidden") mist.start();
  // a hidden tab pauses it while the splash shows it; the landing has its own listener once it has it
  const onVis = () => {
    if (!inSplash(mist)) { doc.removeEventListener("visibilitychange", onVis); return; }
    if (doc.visibilityState === "hidden") mist.stop(); else mist.start();
  };
  doc.addEventListener("visibilitychange", onVis);
  // the CSS mist gives way as this one comes in, frame by frame, until it is all in or has left the splash
  const follow = () => {
    const at = inSplash(mist);
    if (!at) return;
    at.style.setProperty("--gl", mist.fade.toFixed(3));
    if (mist.fade < 1) requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
  return mist;
}

/**
 * After the first CONTENTFUL paint - the splash's picture on screen - never before it: making a WebGL context takes
 * the main thread for tens of ms, and started a frame after the page's first (still empty) frame it held the picture
 * back by ~150 ms on an unthrottled desktop (2026-11-05). FALLBACK_MS where the browser reports no paint timing.
 */
export const FALLBACK_MS = 1500;
export function afterFirstPaint(go: () => void): void {
  let done = false;
  const once = () => { if (!done) { done = true; setTimeout(go, 0); } };
  try {
    if (performance.getEntriesByName("first-contentful-paint").length) { once(); return; }
    const po = new PerformanceObserver((list) => {
      if (list.getEntriesByName("first-contentful-paint").length) { po.disconnect(); once(); }
    });
    po.observe({ type: "paint", buffered: true });
  } catch { /* no paint timing here */ }
  setTimeout(once, FALLBACK_MS);
}

/**
 * The mark that the mist has been started for this splash, set on the splash itself: a module evaluated again (a dev
 * reload of this file) finds it and starts no second mist. Until 2026-11-10 it was `window.__bootMistRan`, and every
 * release build from 09567d16 on (tags test.11 to test.14) refused it as a debug handle (web/devOnlyModules.ts).
 */
export const STARTED_ATTR = "data-gl-mist";

/** Starts the mist once per splash, after the first paint; false where there is no splash or it was started already. */
export function startOnce(doc: Document = document): boolean {
  const splash = doc.getElementById("boot-splash");
  if (!splash || splash.hasAttribute(STARTED_ATTR)) return false;
  splash.setAttribute(STARTED_ATTR, "");
  afterFirstPaint(() => { try { startBootMist(doc); } catch (e) { console.warn("[boot] mist", e); } });
  return true;
}

if (typeof document !== "undefined") startOnce();
