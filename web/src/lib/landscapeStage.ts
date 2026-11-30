/**
 * The landscape stage: on a phone or tablet the game is the desktop's own
 * 1920x1080 screen, scaled down whole, with a letterbox around it - and in
 * portrait it is not played at all (the developer, 2026-10-11: "the same layout
 * as on PC, only the whole thing uniformly scaled down, proportions kept; no
 * re-arranging, no enlarging of individual elements").
 *
 * HOW: the browser's own page zoom does the scaling, not a CSS transform. The
 * meta viewport is set so that the layout viewport is at least 1920x1080 CSS
 * px at the screen's aspect (width = max(1920, 1080 * aspect)), and #app
 * becomes a fixed 1920x1080 box centred in it (landscapeStage.css). So inside
 * the game:
 *   - every CSS px is a desktop CSS px: media queries see a desktop-sized
 *     viewport (none of the phone breakpoints fires), `min(vw/1920, vh/1080)`
 *     terms resolve as at 1920x1080 because the viewport is >= 1920x1080 in
 *     both directions;
 *   - pointer and touch coordinates, getBoundingClientRect and
 *     elementFromPoint are all in the same CSS px, so Phaser's input mapping
 *     (canvas bounds + pageX/pageY) and the DOM's hit testing need nothing;
 *   - #app is the containing block of every `position: fixed` element in the
 *     game, so a full-screen layer is the stage, not the whole screen.
 * A transform on a 1920x1080 root would have scaled the pixels but left
 * innerWidth, media queries and every rect at the phone's real size - the
 * inside would have re-arranged itself for a phone, the opposite of the rule.
 *
 * What the zoom cannot change, and the stage has to answer for itself:
 *   - `vw`/`vh` are the viewport's, which is wider (phones) or taller
 *     (tablets) than the stage: landscapeStage.css re-points the few rules
 *     whose result depends on it;
 *   - client coordinates start at the viewport's corner, the stage's
 *     containing block at the stage's: a layer that positions a fixed element
 *     FROM a client rect subtracts `stageBox()` (ItemInfoHost, the tutorial
 *     coach, the battle HUD's hotzones).
 *
 * WHO gets it is decided in ONE place, `wantsLandscapeStage`, so it can be
 * widened. Desktop browsers ignore the meta viewport, so on a desktop none of
 * this runs and the page is exactly what it was.
 */
import { writable, type Readable } from "svelte/store";

export const STAGE_W = 1920;
export const STAGE_H = 1080;

/**
 * THE HUD factors on the stage (the developer, 2026-10-11: the scaled-down
 * desktop HUD is too small on a phone; he picked 1.4 for the village and 1.6
 * for a battle after seeing both side by side). Each HUD piece is drawn this
 * much bigger, anchored in its own corner; the island, the map, the battle
 * field and its figures do not change. Never applies off the stage.
 *
 *   - VILLAGE: the village HUD (profile, currencies, both rails, the
 *     bottom-right buttons, the chat) and every window smaller than the
 *     stage (ui/Stage.svelte). `--ls-hud` on html.ls-stage, `stageHud()`.
 *   - BATTLE: the battle HUD (cog, stage and timer plates, speed, AUTO, the
 *     skill row, the pause window). `--ls-hud-battle`, `stageHudBattle()`.
 */
export const HUD_SCALE_VILLAGE = 1.4;
export const HUD_SCALE_BATTLE = 1.6;

/** The village/window HUD factor where the stage is on, 1 everywhere else (every desktop). */
export const stageHud = (): number => (active ? HUD_SCALE_VILLAGE : 1);
/** The battle HUD factor where the stage is on, 1 everywhere else (every desktop). */
export const stageHudBattle = (): number => (active ? HUD_SCALE_BATTLE : 1);

/**
 * The tutorial's and every conversation's WORDS on the stage: drawn this much
 * larger (landscapeStage.css, the coach's bar and card, Dialogue's box), as
 * the windows over the landing are. At 1x on 844x390 (~0.36x) the tutorial
 * read ~6 px; at 2 ~11-12 px, the chapter card's.
 */
export const STAGE_WORDS_ZOOM = 2;
/** STAGE_WORDS_ZOOM where the stage is on, 1 everywhere else (every desktop). */
export const stageWords = (): number => (active ? STAGE_WORDS_ZOOM : 1);

/**
 * THE condition. A touch-first device: no hover and a coarse primary pointer -
 * phones and tablets. A touch laptop or an
 * iPad with a trackpad reports a fine pointer and keeps the desktop page.
 */
export function wantsLandscapeStage(win: Pick<Window, "matchMedia"> = window): boolean {
  return typeof win.matchMedia === "function" && win.matchMedia("(hover: none) and (pointer: coarse)").matches;
}

/**
 * The layout viewport's width, in CSS px, for a screen of this aspect
 * (width / height): the narrowest at which a 1920x1080 stage fits whole. One
 * px over the exact value, so the height the browser derives from it never
 * rounds down below 1080.
 */
export function layoutWidthFor(aspect: number): number {
  return Math.max(STAGE_W, Math.ceil(STAGE_H * aspect) + 1);
}

/**
 * The meta viewport for a screen `deviceW` CSS px wide shown `layoutW` CSS px
 * wide. The scale is pinned (initial = minimum = maximum): a pinch never zooms
 * the stage, and `minimum-scale` lifts Chrome's default 0.25 floor, which a
 * phone in portrait (390 px showing 1920) goes below. Rounded DOWN, so the
 * visible width is never a hair under `layoutW` (which would let the page pan
 * sideways by that hair).
 */
export function viewportContent(deviceW: number, layoutW: number): string {
  const s = Math.floor((deviceW / layoutW) * 1e6) / 1e6;
  return `width=${layoutW}, initial-scale=${s}, minimum-scale=${s}, maximum-scale=${s}, user-scalable=no`;
}

/** Where the stage's corner falls in a viewport `w` x `h` CSS px: centred, whole px. */
export function stageOrigin(w: number, h: number): { x: number; y: number } {
  return { x: Math.max(0, Math.floor((w - STAGE_W) / 2)), y: Math.max(0, Math.floor((h - STAGE_H) / 2)) };
}

let active = false;
let origin = { x: 0, y: 0 };
const portraitStore = writable(false);

/** True while the screen is held in portrait on a device that has the stage: the "rotate" overlay. */
export const portrait: Readable<boolean> = { subscribe: portraitStore.subscribe };

/** Is the stage on? (False on every desktop.) */
export const stageActive = (): boolean => active;

/**
 * The box the game is drawn in, in client coordinates: the stage on a device
 * that has it, the window everywhere else - exactly `0, 0, innerWidth,
 * innerHeight`, so on a desktop a caller computes what it computed before.
 * A layer that positions a `position: fixed` element from a client rect
 * subtracts `left`/`top` (the stage is that element's containing block) and
 * keeps it inside `width`/`height`.
 */
export function stageBox(): { left: number; top: number; width: number; height: number } {
  if (active) return { left: origin.x, top: origin.y, width: STAGE_W, height: STAGE_H };
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}

/**
 * Switch the stage on if this device wants it. Called once from main.ts BEFORE
 * the app mounts, so the first layout any screen measures is already the
 * stage's. Returns whether it did.
 */
export function installLandscapeStage(doc: Document = document, win: Window = window): boolean {
  if (active || !wantsLandscapeStage(win)) return false;
  active = true;
  const root = doc.documentElement;
  root.classList.add("ls-stage");
  root.style.setProperty("--ls-hud", String(HUD_SCALE_VILLAGE));
  root.style.setProperty("--ls-hud-battle", String(HUD_SCALE_BATTLE));
  let meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) {
    meta = doc.createElement("meta");
    meta.name = "viewport";
    doc.head.appendChild(meta);
  }
  let layoutW = 0;
  let appliedAspect = 0;
  /** A text field has the focus: the on-screen keyboard is up, or about to be. */
  const typing = (): boolean => {
    const a = doc.activeElement as HTMLElement | null;
    return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable);
  };

  const apply = () => {
    // The visual viewport always has the screen's aspect, whatever the meta
    // viewport says - read before and after a change it gives the same ratio,
    // so this settles in one step. innerWidth/innerHeight are rounded to whole
    // px and could make it hop back and forth by one.
    const vv = win.visualViewport;
    const vw = vv ? vv.width : win.innerWidth;
    const vh = vv ? vv.height : win.innerHeight;
    if (!(vw > 0 && vh > 0)) return;
    const aspect = vw / vh;
    // The on-screen keyboard takes a slice off the visual viewport's height,
    // never its width. Re-zooming for it shrank the whole stage to a strip
    // while the player typed in the chat: the stage stays as it is until the
    // keyboard goes (its resize, or the field's focusout, applies again).
    if (appliedAspect > 0 && typing() && aspect > appliedAspect * 1.08) return;
    appliedAspect = aspect;
    const want = layoutWidthFor(aspect);
    // One px of slack: a browser bar that shows or hides moves the aspect by a
    // hair, and re-zooming the whole page for it is not worth a flicker.
    if (Math.abs(want - layoutW) > 1) {
      layoutW = want;
      meta!.setAttribute("content", viewportContent(vv ? vv.width * vv.scale : win.innerWidth, layoutW));
    }
    origin = stageOrigin(root.clientWidth, root.clientHeight);
    root.style.setProperty("--ls-x", `${origin.x}px`);
    root.style.setProperty("--ls-y", `${origin.y}px`);
    const upright = aspect < 1;
    root.classList.toggle("ls-portrait", upright);
    // Nothing under the overlay can be focused or pressed; the game keeps
    // running and keeps its state, so turning back carries on where it was.
    doc.getElementById("app")?.toggleAttribute("inert", upright);
    portraitStore.set(upright);
  };

  apply();
  // A new meta viewport is applied by the browser on its next frame, and the
  // resize that follows lands here again; the frame after the first is the
  // one with the final sizes.
  win.requestAnimationFrame?.(() => apply());
  win.addEventListener("resize", apply);
  win.addEventListener("orientationchange", apply);
  win.visualViewport?.addEventListener("resize", apply);
  doc.addEventListener("focusout", () => win.setTimeout?.(apply, 350));
  enterFullscreenOnFirstTouch(doc, win);
  return true;
}

/**
 * Full screen on the first touch - a browser grants it only inside a user
 * gesture - so the stage gets the whole screen instead of the part the
 * address bar and the system bars leave. Where the browser allows it
 * (Android Chrome), landscape is locked as well. Asked for until it is granted
 * once; a player who leaves full screen afterwards is not asked again.
 * iPhone Safari has no Fullscreen API for pages: there the web app manifest
 * (Add to Home Screen) opens the game without the browser's bars.
 */
export function enterFullscreenOnFirstTouch(doc: Document = document, win: Window = window): void {
  const root = doc.documentElement;
  if (!doc.fullscreenEnabled || typeof root.requestFullscreen !== "function") return;
  const ask = () => {
    if (doc.fullscreenElement) return doc.removeEventListener("pointerup", ask, true);
    root.requestFullscreen({ navigationUI: "hide" }).then(
      () => {
        doc.removeEventListener("pointerup", ask, true);
        const orientation = win.screen?.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
        orientation?.lock?.("landscape").catch(() => {});
      },
      () => {},
    );
  };
  doc.addEventListener("pointerup", ask, true);
}
