/**
 * Where the tutorial can point.
 *
 * A "point" step names its controls by id (`TutorialStep.targets`, server
 * config). Each control registers itself here under that id: a DOM control
 * through the `tutTarget` action, a Phaser object through `phaserTarget`. The
 * coach (TutorialCoach.svelte) then asks, every frame, which of a step's
 * targets is on screen right now and points at the deepest one.
 *
 * "On screen" is a real question, not "is it mounted": the platform's x10 button
 * stays mounted under the summon ritual, the Adventure button stays mounted
 * under every window. So a target counts only when the element actually at its
 * centre (`document.elementFromPoint`) is the target itself. That one check is
 * what keeps the pointer off a control another layer is covering, whatever that
 * layer is, without the coach having to know about any of them.
 */

export interface TargetRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface TargetProbe {
  rect: TargetRect;
  /** Whether the element found at the rect's centre IS this target. */
  hits: (el: Element | null) => boolean;
  /** False while the control exists but is not the thing to press yet. */
  ready: boolean;
  /**
   * The control says itself when a press acted (`targetActed`), and a press
   * the coach sees inside its rect does not count on its own. For a control
   * that decides on its own terms whether it was hit: a Phaser object is
   * hit-tested against the frame Phaser last DREW, not against the rect
   * projected here, so a press inside the ring is no proof it took it.
   */
  reportsAct?: boolean;
}

export type TargetResolver = () => TargetProbe | null;

const registry = new Map<string, Set<TargetResolver>>();

/** Register a resolver under `id`; returns the unregister function. */
export function registerTarget(id: string, resolve: TargetResolver): () => void {
  let set = registry.get(id);
  if (!set) registry.set(id, (set = new Set()));
  set.add(resolve);
  return () => {
    set!.delete(resolve);
    if (set!.size === 0 && registry.get(id) === set) registry.delete(id);
  };
}

type ElementAt = (x: number, y: number) => Element | null;
const domElementAt: ElementAt = (x, y) => document.elementFromPoint(x, y);

/** The rect of `id` if one of its registrations is ready and on top; else null. */
export function probeTarget(id: string, elementAt: ElementAt = domElementAt): TargetRect | null {
  return probeAll(id, elementAt, 1)[0]?.rect ?? null;
}

/**
 * The rects of EVERY registration of `id` that is ready and on top. One id can
 * stand for several controls at once - "battle-enemy" is every living enemy -
 * and a step that lets the player pick any of them (`mark`) must count a press
 * on whichever one they picked, not only on the first.
 */
export function probeAllTargets(id: string, elementAt: ElementAt = domElementAt, limit = Infinity): TargetRect[] {
  return probeAll(id, elementAt, limit).map((p) => p.rect);
}

function probeAll(id: string, elementAt: ElementAt, limit: number): TargetProbe[] {
  const set = registry.get(id);
  const out: TargetProbe[] = [];
  if (!set) return out;
  const vw = window.innerWidth, vh = window.innerHeight;
  for (const resolve of set) {
    if (out.length >= limit) break;
    const p = resolve();
    if (!p || !p.ready) continue;
    const { left, top, width, height } = p.rect;
    if (width < 1 || height < 1) continue;
    const cx = left + width / 2, cy = top + height / 2;
    if (cx < 0 || cy < 0 || cx > vw || cy > vh) continue;
    if (p.hits(elementAt(cx, cy))) out.push(p);
  }
  return out;
}

/**
 * Was a press at (`x`, `y`) on `id` itself? Inside the rect of one of its
 * ready, on-top registrations - the rect itself, not the margin the coach
 * draws around it - AND with that control the thing actually at the point
 * (its own `hits`: the node for a DOM control, the canvas for a Phaser one).
 * A press in the margin reaches whatever is beside the control and makes
 * nothing happen there; counted, it completed a step that had not happened
 * (5 px beside "Heroes", 2026-10-04).
 */
export function pressOn(id: string, x: number, y: number, elementAt: ElementAt = domElementAt): boolean {
  const at = elementAt(x, y);
  return probeAll(id, elementAt, Infinity).some(({ rect: r, hits }) =>
    x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height && hits(at));
}

/**
 * The target to point at: the DEEPEST of `ids` (they are listed outermost
 * first) that is on screen. A player who backs out of a screen is therefore
 * pointed back into it rather than left with nothing.
 */
export function pickTarget(
  ids: readonly string[],
  elementAt: ElementAt = domElementAt,
): { id: string; rect: TargetRect; reportsAct: boolean } | null {
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i]!;
    const p = probeAll(id, elementAt, 1)[0];
    if (p) return { id, rect: p.rect, reportsAct: !!p.reportsAct || actReporters.has(id) };
  }
  return null;
}

const actListeners = new Set<(id: string) => void>();
const actReporters = new Map<string, number>();

/**
 * Declare that `id`'s act is reported through `targetActed`, whoever
 * registered the control itself. For a control whose act happens somewhere
 * else than the control: a village button opens its screen in App's `onNav`,
 * so App reports it there (`villageTargets.ts`). Returns the undo.
 */
export function reportsOwnAct(id: string): () => void {
  actReporters.set(id, (actReporters.get(id) ?? 0) + 1);
  let undone = false;
  return () => {
    if (undone) return;
    undone = true;
    const n = (actReporters.get(id) ?? 1) - 1;
    if (n > 0) actReporters.set(id, n); else actReporters.delete(id);
  };
}

/**
 * A control that `reportsAct` calls this when a press really did what it is
 * for: the world map's plaque once Start.js has handed its region on, a
 * village button once its screen is open.
 */
export function targetActed(id: string): void {
  for (const listener of [...actListeners]) listener(id);
}

/** Hear every `targetActed`; returns the function that stops listening. */
export function onTargetActed(listener: (id: string) => void): () => void {
  actListeners.add(listener);
  return () => actListeners.delete(listener);
}

/** Test seam: forget every registration, listener and act reporter. */
export function clearTargets(): void {
  registry.clear();
  actListeners.clear();
  actReporters.clear();
}

/**
 * Fractions of the element's own box to trim off each side before the pointer
 * uses it. For a control drawn wider than it looks — the Heroes tabs are 210px
 * frames with only 150px visible, the rest covered by the panel beside them —
 * this is what makes the ring hug what the player sees. Fractions, not pixels,
 * because these screens are a scaled design space.
 */
export interface TargetInset {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

/** One target id for a control (see `tutTarget`). */
export type TutTargetOne =
  | string
  | { id: string; ready?: boolean; inset?: TargetInset }
  | null;

/**
 * A control's target ids: one, or a list when the same control is a target
 * of more than one step - the Heroes bar's first tile is "Select a Hero." and,
 * when its hero can unlock a spell, also the skill step's hero tile.
 */
export type TutTargetParam = TutTargetOne | readonly TutTargetOne[];

/** `rect` with `inset`'s share of its own width/height trimmed off each side. */
export function insetRect(rect: TargetRect, inset?: TargetInset): TargetRect {
  if (!inset) return rect;
  const l = (inset.left ?? 0) * rect.width;
  const r = (inset.right ?? 0) * rect.width;
  const t = (inset.top ?? 0) * rect.height;
  const b = (inset.bottom ?? 0) * rect.height;
  return {
    left: rect.left + l,
    top: rect.top + t,
    width: Math.max(1, rect.width - l - r),
    height: Math.max(1, rect.height - t - b),
  };
}

/**
 * Svelte action: `use:tutTarget={"summon-x10"}`, or with a readiness flag,
 * `use:tutTarget={{ id: "prep-start", ready: teamFull }}`. `null` registers
 * nothing (for a list where only one row is a target). A list registers the
 * control under every id in it, each with its own readiness.
 */
export function tutTarget(node: HTMLElement, param: TutTargetParam) {
  let current = normalize(param);
  let offs: Array<() => void> = [];
  const resolver = (i: number): TargetResolver => () => ({
    rect: insetRect(node.getBoundingClientRect(), current[i]?.inset),
    // The HIT test stays the whole node: the trim is about what the ring draws
    // around, not about which element counts as the target.
    hits: (el) => el !== null && node.contains(el),
    ready: current[i]?.ready ?? true,
  });
  const ids = (list: Normalized[]) => list.map((t) => t.id).join(" ");
  const bind = () => {
    for (const off of offs) off();
    offs = current.map((t, i) => registerTarget(t.id, resolver(i)));
  };
  bind();
  return {
    update(next: TutTargetParam) {
      const n = normalize(next);
      const rebind = ids(n) !== ids(current);
      current = n;
      if (rebind) bind();
    },
    destroy() {
      for (const off of offs) off();
    },
  };
}

type Normalized = { id: string; ready: boolean; inset?: TargetInset };

function normalize(p: TutTargetParam): Normalized[] {
  const list: readonly TutTargetOne[] = Array.isArray(p) ? p : [p as TutTargetOne];
  return list.flatMap((t): Normalized[] => {
    if (t === null || t === undefined) return [];
    if (typeof t === "string") return [{ id: t, ready: true }];
    return [{ id: t.id, ready: t.ready ?? true, ...(t.inset ? { inset: t.inset } : {}) }];
  });
}

/** The slice of a Phaser camera the projection reads. */
export interface CameraLike {
  x: number;
  y: number;
  zoom: number;
  worldView: { x: number; y: number };
}

/**
 * A rect in the world of a Phaser scene, projected to page (CSS) pixels.
 *
 * World -> game pixels is the camera's own mapping: whatever world point sits
 * at `worldView`'s corner is drawn at the camera's viewport corner, scaled by
 * its zoom. Game pixels -> page pixels is the canvas's CSS box against the
 * game's own size, which covers every Scale mode used here (FIT, ENVELOP and
 * RESIZE) — ENVELOP's canvas is larger than the window, and its rect says so.
 */
export function projectWorldRect(
  world: TargetRect,
  cam: CameraLike,
  canvasBox: TargetRect,
  gameSize: { width: number; height: number },
): TargetRect {
  const sx = canvasBox.width / gameSize.width;
  const sy = canvasBox.height / gameSize.height;
  return {
    left: canvasBox.left + (cam.x + (world.left - cam.worldView.x) * cam.zoom) * sx,
    top: canvasBox.top + (cam.y + (world.top - cam.worldView.y) * cam.zoom) * sy,
    width: world.width * cam.zoom * sx,
    height: world.height * cam.zoom * sy,
  };
}

/** The slice of a Phaser game object the resolver reads. */
interface BoundedObject {
  active?: boolean;
  getBounds(): { x: number; y: number; width: number; height: number };
}
interface GameLike {
  canvas: HTMLCanvasElement;
  scale: { width: number; height: number };
}

/**
 * A resolver for a Phaser object on `cam`. `object` is read every call, so a
 * scene that rebuilds its objects (the world map does, on resize) is followed.
 * The hit test is the canvas itself: anything covering the canvas at that
 * point is, by definition, covering the object.
 */
export function phaserTarget(
  game: GameLike,
  cam: () => CameraLike | null | undefined,
  object: () => BoundedObject | null | undefined,
  ready: () => boolean = () => true,
): TargetResolver {
  return () => {
    const o = object();
    const c = cam();
    if (!o || !c || o.active === false || !game.canvas) return null;
    const b = o.getBounds();
    const box = game.canvas.getBoundingClientRect();
    return {
      rect: projectWorldRect({ left: b.x, top: b.y, width: b.width, height: b.height }, c, box, game.scale),
      hits: (el) => el === game.canvas,
      ready: ready(),
    };
  };
}
