/**
 * The app's side of index.html's boot splash (public/boot-splash.js draws it and moves its line; this tells it what
 * the load is doing and when it is over). The splash stays over the app until the app's first real screen is
 * drawn - the landing with its picture decoded, or the village - so nothing between them ever shows: no black page
 * before the landing's picture, no second loading screen that starts its line again.
 *
 * boot-splash.js is an async script: it may arrive after the game's own script has started (a cached bundle, a slow
 * request). Calls made before it is here wait for it; if it never comes (blocked), the splash is taken away after
 * NO_SCRIPT_MS rather than cover the game for good.
 */
import { releaseFromSplash, splashMist } from "../landing/mistKeeper";

export interface BootApi {
  el: HTMLElement;
  set(floor: number | null, ceiling: number | null, text?: string): void;
  shown(): number;
  gone(): boolean;
  onFade(cb: () => void): void;
  finish(bare?: boolean | (() => boolean)): void;
}
type Win = { __boot?: BootApi };

/** How long the splash waits for boot-splash.js before it goes without it. */
export const NO_SCRIPT_MS = 4000;
/** The stage main.ts starts: the game's script is in, the first screen is being put together. */
export const APP_STAGE = { floor: 0.5, ceiling: 0.9, text: "Summoning heroes…" } as const;

const splashEl = () => (typeof document === "undefined" ? null : document.getElementById("boot-splash"));
const api = (): BootApi | null => (typeof window === "undefined" ? null : ((window as unknown as Win).__boot ?? null));

let queue: ((b: BootApi) => void)[] = [];
let waiting = false;
function withBoot(fn: (b: BootApi) => void): void {
  const b = api();
  if (b) { fn(b); return; }
  if (!splashEl()) return; // no splash on this page: nothing to tell
  queue.push(fn);
  if (waiting) return;
  waiting = true;
  const t0 = performance.now();
  const poll = () => {
    const ready = api();
    if (ready) {
      waiting = false;
      const q = queue;
      queue = [];
      q.forEach((f) => f(ready));
      return;
    }
    if (performance.now() - t0 > NO_SCRIPT_MS) {
      waiting = false;
      queue = [];
      releaseFromSplash();
      splashEl()?.remove();
      return;
    }
    setTimeout(poll, 30);
  };
  setTimeout(poll, 0);
}

/** Is the splash still over the page (finishing included)? */
export function splashPresent(): boolean {
  return !!splashEl();
}

/** The load's stage, as the loading screens get it (Loading.svelte's progress and ceiling), and what it says. */
export function splashStage(floor: number | null, ceiling: number | null, text?: string): void {
  withBoot((b) => b.set(floor, ceiling, text));
}

/** How far the splash's line has got (0 without one): a loading screen after it starts there, not from empty. */
export function splashShown(): number {
  const b = api();
  return b && !b.gone() && splashEl() ? b.shown() : 0;
}

/** Called once, as the splash starts to fade (at once if there is none): the screen under it takes over there. */
export function onSplashFade(cb: () => void): void {
  if (!splashEl()) { cb(); return; }
  withBoot((b) => b.onFade(cb));
}

let finished = false;
/**
 * What the splash covered is drawn: it runs its line to 100 %, fades and goes. When its WebGL mist has fully come
 * in, the landing under it shows the same picture and the same mist (it takes the canvas over as the fade starts):
 * the splash's own picture goes at once and only its shade and words fade.
 */
export function finishSplash(): void {
  if (finished || !splashEl()) return;
  finished = true;
  withBoot((b) => {
    b.onFade(releaseFromSplash);
    b.finish(() => {
      const m = splashMist();
      return !!m && m.loaded && m.fade >= 1;
    });
  });
}
