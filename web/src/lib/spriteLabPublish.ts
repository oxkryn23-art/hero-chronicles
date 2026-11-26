/**
 * What Sprite Lab's Make live publishes: only what the developer changed at
 * this location since its last publish (round 4: "Make live must not
 * overwrite anything I did not publish in that step").
 *
 * Sprite Lab keeps its own layout in this browser (`hc_spritelab_layout_v1`):
 * one hero layout shared by every location, and each location's enemies,
 * background, camera, ground and shadow. That copy is not what is published -
 * Try Spells' Layout, another browser, an earlier publish may all have moved
 * things since - so publishing it whole put back whatever this browser
 * happened to hold. Now every save of the layout (saveLayoutNow) compares what
 * it writes with what was there and records, per location, which slots and
 * which parts of the setup changed; Make live sends exactly those
 * (src/game/official-scene-patch.ts) and forgets them once the server has them.
 *
 * A location this browser had never saved is not an edit: its first save is
 * the baseline. Neither is loading a location (its enemies coming back from
 * the store).
 */
import type { FigurePatch, ScenePatch } from "../../../src/game/official-scene-patch";

export type Transform = { x: number; y: number; scaleMult: number; rotDeg: number };
export type LabFigure = (Transform & { id: string }) | null;
export type LabLocation = {
  enemies: LabFigure[];
  ground: object;
  cam: object;
  shadow: object;
  bg?: string;
};
export type SetupPart = "bg" | "cam" | "ground" | "shadow";
/** The changes not yet published at one location. */
export type Unpublished = { heroes: number[]; enemies: number[]; setup: SetupPart[] };

export const UNPUBLISHED_KEY = "hc_spritelab_unpublished_v1";
const SETUP_PARTS: readonly SetupPart[] = ["bg", "cam", "ground", "shadow"];
const EPS = 1e-6;

const near = (a: number | undefined, b: number | undefined) =>
  a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < EPS);

/** Whether a slot holds something different: another figure, or the same one moved, scaled or turned. */
export function figureChanged(a: LabFigure | undefined, b: LabFigure | undefined): boolean {
  if (!a || !b) return !a !== !b;
  return a.id !== b.id || !near(a.x, b.x) || !near(a.y, b.y) || !near(a.scaleMult, b.scaleMult) || !near(a.rotDeg, b.rotDeg);
}

function recordChanged(x: object | undefined, y: object | undefined): boolean {
  const a = x as Record<string, number> | undefined, b = y as Record<string, number> | undefined;
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const k of keys) if (!near(a?.[k], b?.[k])) return true;
  return false;
}

/**
 * What a save changed: hero slots (the shared layout), and - when this
 * location had been saved before - its enemy slots and setup parts.
 */
export function layoutChanges(
  before: { heroes: LabFigure[]; loc: LabLocation | undefined },
  after: { heroes: LabFigure[]; loc: LabLocation },
): Unpublished {
  const slots = (a: LabFigure[], b: LabFigure[]) => {
    const out: number[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (figureChanged(a[i], b[i])) out.push(i);
    return out;
  };
  const heroes = slots(before.heroes, after.heroes);
  if (!before.loc) return { heroes, enemies: [], setup: [] };
  const setup = SETUP_PARTS.filter((p) =>
    p === "bg" ? (before.loc!.bg ?? "") !== (after.loc.bg ?? "") : recordChanged(before.loc![p], after.loc[p]));
  return { heroes, enemies: slots(before.loc.enemies, after.loc.enemies), setup };
}

/** `a` and `b` together. */
export function mergeUnpublished(a: Unpublished | undefined, b: Unpublished): Unpublished {
  const u = <T,>(x: T[] = [], y: T[] = []) => [...new Set([...x, ...y])].sort();
  return { heroes: u(a?.heroes, b.heroes).map(Number), enemies: u(a?.enemies, b.enemies).map(Number), setup: u(a?.setup, b.setup) };
}

export const nothingUnpublished = (u: Unpublished | undefined) => !u || (!u.heroes.length && !u.enemies.length && !u.setup.length);

const figure = (f: LabFigure | undefined): FigurePatch | null =>
  f ? { id: f.id, x: f.x, y: f.y, scaleMult: f.scaleMult, rotDeg: f.rotDeg } : null;

/**
 * The patch Make live sends. `whole`: no scene is published at this key yet,
 * so everything Sprite Lab has for it goes (there is nothing to overwrite);
 * otherwise only the slots and setup parts in `changed`.
 */
export function publishPatch(
  layout: { heroes: LabFigure[]; loc: LabLocation },
  changed: Unpublished | undefined,
  whole: boolean,
): ScenePatch {
  const heroSlots = whole ? layout.heroes.map((_, i) => i) : changed?.heroes ?? [];
  const enemySlots = whole ? layout.loc.enemies.map((_, i) => i) : changed?.enemies ?? [];
  const setup = whole ? SETUP_PARTS : changed?.setup ?? [];
  const patch: ScenePatch = {};
  if (heroSlots.length) patch.heroes = Object.fromEntries(heroSlots.map((i) => [String(i), figure(layout.heroes[i])]));
  if (enemySlots.length) patch.enemies = Object.fromEntries(enemySlots.map((i) => [String(i), figure(layout.loc.enemies[i])]));
  for (const p of setup) {
    if (p === "bg") { if (layout.loc.bg) patch.bg = layout.loc.bg; }
    else patch[p] = { ...(layout.loc[p] as Record<string, number>) };
  }
  return patch;
}

/**
 * A figure's transform as the lab reads it back off its live scene (SpriteLab.svelte's
 * snapshot): x, y and size to 4 decimals, the turn to 2. The one rounding every save goes
 * through, so a scene loaded and saved again comes back as it went in.
 */
export function roundTransform(t: Transform): Transform {
  return { x: +t.x.toFixed(4), y: +t.y.toFixed(4), scaleMult: +t.scaleMult.toFixed(4), rotDeg: +t.rotDeg.toFixed(2) };
}

/** A published figure: its slot, its catalog id, its transform; the level the server may keep with it. */
type PublishedFigure = Transform & { id: string; slot: number; level?: number };
type PublishedScene = {
  bg?: string; cam?: object; ground?: object; shadow?: object;
  heroes?: PublishedFigure[]; enemies?: PublishedFigure[];
};
type LabEnemy = (Transform & { id: string; level?: number }) | null;

/**
 * The lab's layout of a PUBLISHED scene (Sprite Lab's Load published, 2026-11-11): its heroes by
 * slot, its enemies by slot with their level when the scene keeps one, and its camera, ground,
 * shadow and map, untouched. `slots` wide on each side (the lab has 4).
 */
export function layoutFromPublished(scene: PublishedScene, slots = 4): { heroes: LabFigure[]; loc: LabLocation & { enemies: LabEnemy[] } } {
  const bySlot = (list: PublishedFigure[] | undefined): LabEnemy[] => {
    const out: LabEnemy[] = Array.from({ length: slots }, () => null);
    for (const f of list ?? []) {
      if (!Number.isInteger(f.slot) || f.slot < 0 || f.slot >= slots) continue;
      out[f.slot] = { id: f.id, x: f.x, y: f.y, scaleMult: f.scaleMult, rotDeg: f.rotDeg, ...(f.level !== undefined ? { level: f.level } : {}) };
    }
    return out;
  };
  return {
    heroes: bySlot(scene.heroes).map((f) => (f ? { id: f.id, x: f.x, y: f.y, scaleMult: f.scaleMult, rotDeg: f.rotDeg } : null)),
    loc: {
      enemies: bySlot(scene.enemies),
      cam: { ...(scene.cam ?? {}) }, ground: { ...(scene.ground ?? {}) }, shadow: { ...(scene.shadow ?? {}) },
      ...(scene.bg !== undefined ? { bg: scene.bg } : {}),
    },
  };
}

export function readUnpublished(): Record<string, Unpublished> {
  try {
    const raw = localStorage.getItem(UNPUBLISHED_KEY);
    if (raw) return JSON.parse(raw) as Record<string, Unpublished>;
  } catch { /* corrupt / absent / private mode: nothing recorded */ }
  return {};
}

export function writeUnpublished(all: Record<string, Unpublished>): void {
  try { localStorage.setItem(UNPUBLISHED_KEY, JSON.stringify(all)); } catch { /* private mode etc. */ }
}
