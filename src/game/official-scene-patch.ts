/**
 * Publishing PART of an official scene (the designer, round 4: "what I publish
 * as official is official, and the game takes everything from official. Make
 * live / Make official in the Sprite Lab or Publish in Try Spells must not
 * overwrite anything I did not publish in that step - hero and enemy
 * positions, sizes, per location").
 *
 * Both tools used to POST the WHOLE scene, built from the browser's own copy:
 * Sprite Lab from its local layout store (one hero layout shared by every
 * location, enemies as this browser last saw them), Try Spells from the cache
 * the app seeded at boot. Whatever the other tool, or another browser, had
 * published since went back to that copy. A patch names only what the step
 * changed; the server applies it onto the scene it holds now.
 *
 * - `bg`, `cam`, `ground`, `shadow`: replaced whole when present.
 * - `heroes`, `enemies`: by slot - a figure stands there, `null` empties it;
 *   a slot not named stays as it is.
 * - `sizes`: by kind (hero / monster / boss); a kind not named stays.
 * - a figure's `level` (optional, an integer 1-200; the battle takes it only
 *   inside the hero level cap, scene-dungeon.ts): a figure patched WITHOUT one
 *   keeps the level its slot had, when the same monster stands there - Sprite
 *   Lab's Make live sends positions only, and must not take a level away.
 *
 * Pure: parsed and merged here, stored by OfficialSceneStore.patch.
 */

export type FigurePatch = { id: string; x: number; y: number; scaleMult: number; rotDeg: number; level?: number };
export type ScenePatch = {
  bg?: string;
  cam?: Record<string, number>;
  ground?: Record<string, number>;
  shadow?: Record<string, number>;
  heroes?: Record<string, FigurePatch | null>;
  enemies?: Record<string, FigurePatch | null>;
  sizes?: Partial<Record<SizeKind, number>>;
};
export type SizeKind = "hero" | "monster" | "boss";

const SIZE_KINDS: readonly SizeKind[] = ["hero", "monster", "boss"];
const WHOLE = ["cam", "ground", "shadow"] as const;
/** What a scene needs before a battle can stand on it - a first publish must bring all of it. */
const SETUP = ["bg", ...WHOLE] as const;
const MAX_SLOT = 7;
const MAX_FIGURE_LEVEL = 200;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function parseFigures(v: unknown, side: string): Record<string, FigurePatch | null> | string {
  if (!isObj(v)) return `${side}: an object keyed by slot`;
  const out: Record<string, FigurePatch | null> = {};
  for (const [k, f] of Object.entries(v)) {
    const slot = Number(k);
    if (!Number.isInteger(slot) || slot < 0 || slot > MAX_SLOT || String(slot) !== k) return `${side}: slot "${k}" is not 0-${MAX_SLOT}`;
    if (f === null) { out[k] = null; continue; }
    if (!isObj(f) || typeof f.id !== "string" || !f.id || !finite(f.x) || !finite(f.y) || !finite(f.scaleMult) || !finite(f.rotDeg)) {
      return `${side}[${k}]: a figure is { id, x, y, scaleMult, rotDeg } or null`;
    }
    if (f.level !== undefined && !(Number.isInteger(f.level) && (f.level as number) >= 1 && (f.level as number) <= MAX_FIGURE_LEVEL)) {
      return `${side}[${k}]: level is an integer 1-${MAX_FIGURE_LEVEL}`;
    }
    out[k] = { id: f.id, x: f.x, y: f.y, scaleMult: f.scaleMult, rotDeg: f.rotDeg, ...(f.level !== undefined ? { level: f.level as number } : {}) };
  }
  return out;
}

/** The patch in a request body, or what is wrong with it. */
export function parseScenePatch(body: unknown): ScenePatch | string {
  if (!isObj(body)) return "patch: an object";
  const out: ScenePatch = {};
  for (const k of Object.keys(body)) {
    if (!["bg", ...WHOLE, "heroes", "enemies", "sizes"].includes(k)) return `patch: unknown field "${k}"`;
  }
  if (body.bg !== undefined) {
    if (typeof body.bg !== "string" || !body.bg) return "bg: a non-empty string";
    out.bg = body.bg;
  }
  for (const k of WHOLE) {
    const v = body[k];
    if (v === undefined) continue;
    if (!isObj(v) || !Object.values(v).every(finite)) return `${k}: an object of numbers`;
    out[k] = { ...(v as Record<string, number>) };
  }
  for (const side of ["heroes", "enemies"] as const) {
    if (body[side] === undefined) continue;
    const figs = parseFigures(body[side], side);
    if (typeof figs === "string") return figs;
    out[side] = figs;
  }
  if (body.sizes !== undefined) {
    if (!isObj(body.sizes)) return "sizes: an object";
    const sizes: Partial<Record<SizeKind, number>> = {};
    for (const [k, v] of Object.entries(body.sizes)) {
      if (!SIZE_KINDS.includes(k as SizeKind)) return `sizes: unknown kind "${k}"`;
      if (!finite(v) || v <= 0) return `sizes.${k}: a positive number`;
      sizes[k as SizeKind] = v;
    }
    out.sizes = sizes;
  }
  return out;
}

/** Whether `patch` changes nothing at all. */
export function isEmptyPatch(patch: ScenePatch): boolean {
  return Object.values(patch).every((v) => v === undefined || (isObj(v) && Object.keys(v).length === 0));
}

type Figure = FigurePatch & { slot: number } & Record<string, unknown>;

function mergeFigures(existing: unknown, patch: Record<string, FigurePatch | null> | undefined): Figure[] {
  const bySlot = new Map<number, Figure>();
  if (Array.isArray(existing)) {
    for (const f of existing) if (isObj(f) && Number.isInteger(f.slot)) bySlot.set(f.slot as number, f as Figure);
  }
  for (const [k, f] of Object.entries(patch ?? {})) {
    const slot = Number(k);
    if (f === null) bySlot.delete(slot);
    else {
      const was = bySlot.get(slot);
      const kept = f.level === undefined && was?.id === f.id && was.level !== undefined ? { level: was.level } : {};
      bySlot.set(slot, { ...f, ...kept, slot });
    }
  }
  return [...bySlot.values()].sort((a, b) => a.slot - b.slot);
}

/**
 * `patch` applied onto `existing` (the scene the server holds for the key, or
 * undefined), stamped `savedAt`. A key with no scene yet takes a patch only
 * when it brings the whole setup (bg, cam, ground, shadow): otherwise there is
 * nothing for the battle to stand on, and the error says so.
 */
export function mergeScenePatch(existing: unknown, patch: ScenePatch, savedAt: number): Record<string, unknown> | string {
  const base = isObj(existing) ? existing : null;
  if (!base) {
    const missing = SETUP.filter((k) => patch[k] === undefined);
    if (missing.length) return `no scene published here yet - the first publish needs ${missing.join(", ")}`;
  }
  const out: Record<string, unknown> = { ...(base ?? {}) };
  if (patch.bg !== undefined) out.bg = patch.bg;
  for (const k of WHOLE) if (patch[k] !== undefined) out[k] = { ...patch[k] };
  out.heroes = mergeFigures(base?.heroes, patch.heroes);
  out.enemies = mergeFigures(base?.enemies, patch.enemies);
  if (patch.sizes && Object.keys(patch.sizes).length) {
    out.sizes = { ...(isObj(base?.sizes) ? base.sizes : {}), ...patch.sizes };
  }
  out.savedAt = savedAt;
  return out;
}
