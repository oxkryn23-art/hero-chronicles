/**
 * A popup that stands beside what it explains - a spell's window beside the
 * unit window - is kept whole on screen: past the edge it can be seen in, it
 * goes to the OTHER side of what it stands beside, and if it fits there no
 * better it is moved back in, never cut (2026-11-10: the skill window beside
 * a unit stood half outside the PC box at 1280x680).
 *
 * "The edge it can be seen in" is the window - the phone stage's box on a
 * phone (landscapeStage.ts) - cut by every ancestor that clips what it
 * paints: the PC box (`contain: paint`, `overflow: hidden`) is one.
 *
 * The popup says which side it stands on by its own class (`flipClass`):
 * its CSS puts it there, so a flip is the component's own layout, not a
 * number written over it. Only the shift that brings it back in, when even
 * the other side does not fit, is written (`translate`), in the popup's own
 * px - a popup inside a scaled window (Stage) moves by the screen distance
 * divided by that scale.
 */
import { stageBox } from "../landscapeStage";

export interface Rect { l: number; t: number; r: number; b: number }

const rectOf = (d: DOMRect): Rect => ({ l: d.left, t: d.top, r: d.right, b: d.bottom });
const cut = (a: Rect, b: Rect): Rect => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });

/** The window (the stage's box on a phone), cut by every ancestor of `node` that clips its paint. */
export function clipBox(node: HTMLElement): Rect {
  const s = stageBox();
  let box: Rect = { l: s.left, t: s.top, r: s.left + s.width, b: s.top + s.height };
  for (let n = node.parentElement; n; n = n.parentElement) {
    const cs = getComputedStyle(n);
    const clips = cs.overflowX !== "visible" || cs.overflowY !== "visible" || /paint|strict|content/.test(cs.contain);
    if (clips) box = cut(box, rectOf(n.getBoundingClientRect()));
  }
  return box;
}

/** How far `r` overflows `box` less `gap` (0 when inside): its worst side, either way. */
export function overflowOf(r: Rect, box: Rect, gap: number): number {
  return Math.max(0, box.l + gap - r.l, r.r - (box.r - gap), box.t + gap - r.t, r.b - (box.b - gap));
}

/** The shift (screen px) that brings `r` inside `box` less `gap`; one larger than the box keeps its top-left in. */
export function shiftInto(r: Rect, box: Rect, gap: number): { dx: number; dy: number } {
  const fit = (lo: number, hi: number, a: number, b: number) => (b > hi ? Math.max(hi - b, lo - a) : a < lo ? lo - a : 0);
  return { dx: fit(box.l + gap, box.r - gap, r.l, r.r), dy: fit(box.t + gap, box.b - gap, r.t, r.b) };
}

/**
 * Which side the popup stands on and what shift brings it in, given its
 * rect on each side: its own side when that is whole, else the other side
 * when that overflows less, then shifted back in.
 */
export function placeInside(natural: Rect, flipped: Rect | null, box: Rect, gap: number): { flip: boolean; dx: number; dy: number } {
  const a = overflowOf(natural, box, gap);
  if (a === 0) return { flip: false, dx: 0, dy: 0 };
  const flip = !!flipped && overflowOf(flipped, box, gap) < a;
  return { flip, ...shiftInto(flip ? flipped! : natural, box, gap) };
}

/** Svelte action: keeps the popup whole on screen (see the file's header). */
export function keepInside(node: HTMLElement, opts: { gap?: number; flipClass?: string } = {}) {
  const gap = opts.gap ?? 8;
  const flipClass = opts.flipClass ?? "flip";
  let raf = 0;
  const place = () => {
    node.classList.remove(flipClass);
    node.style.translate = "";
    const natural = rectOf(node.getBoundingClientRect());
    if (natural.r - natural.l <= 0) return; // not drawn
    node.classList.add(flipClass);
    const flipped = rectOf(node.getBoundingClientRect());
    node.classList.remove(flipClass);
    const at = placeInside(natural, flipped, clipBox(node), gap);
    if (at.flip) node.classList.add(flipClass);
    if (at.dx || at.dy) {
      // the popup's own px: the screen's divided by the scale it is drawn at
      const k = node.offsetWidth > 0 ? (natural.r - natural.l) / node.offsetWidth : 1;
      node.style.translate = `${Math.round(at.dx / k)}px ${Math.round(at.dy / k)}px`;
    }
  };
  const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
  place();
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(later) : null;
  ro?.observe(node);
  addEventListener("resize", later);
  return {
    update: later,
    destroy() { cancelAnimationFrame(raf); ro?.disconnect(); removeEventListener("resize", later); },
  };
}
