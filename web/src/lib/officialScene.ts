// Shared "official scene" contract between the Sprite Lab authoring tool
// (SpriteLab.svelte, "Make live") and the real combat renderer (Battle.svelte).
//
// The Sprite Lab publishes, PER DUNGEON STAGE (location id `nelychbo-1`..
// `nelychbo-8`, matching the region-stage the real battle is on), a fully
// self-contained scene: background + camera/ground/shadow + per-slot
// transforms (position/scale/rotation). The real battle reads the scene for
// the CURRENT stage and renders the same flat-map + positioned figures. When
// nothing is published for a stage, the battle falls back to its own arena —
// so live combat can never break.
//
// A scene is GEOMETRY, never art. Positions/scale are AUTHORITATIVE; each real
// combatant plugs its OWN art into its slot's transform, so the identities
// always match the actual fight.
//
// Storage is localStorage (per-browser), matching the whole Sprite Lab
// authoring model — the developer publishes on their machine and the real game
// (same browser) reads it. Broadcasting to OTHER players is a later server step.

export type OfficialCam = { zoom: number; panX: number; panY: number };
export type OfficialGround = { groundTop: number; groundBottom: number; scaleFar: number; scaleNear: number };
export type OfficialShadow = { opacity: number; size: number };
/**
 * A placed figure: WHERE something stands, not what it looks like.
 *
 * There used to be a `sprite` field here holding the baked 2D render as a
 * `data:` URL, added as preview/fallback art. NOTHING ever read it — not the
 * battle (`applyOfficial` takes the transform only; art comes from the real
 * combat unit), not the Spells bench, not the server (which stores the scene
 * as an opaque blob), not the Sprite Lab itself (Test Official resolves art
 * from its own local renders via `resolveSpriteSrc`). It was 99.9% of the
 * payload all the same: measured on this pipeline's own 512px exports, a 4+4
 * scene was 1001.4 KB with the PNGs and 0.93 KB without them. That put every
 * scene past two figures over the 256 KB cap on POST /api/official-scenes —
 * publishing simply 413'd — and any that did get through would have been
 * mirrored into EVERY client's localStorage by seedOfficialCache() and
 * silently overflowed its ~5 MB quota.
 *
 * If a fallback ever does need baked art: upload it as its own asset and carry
 * a REFERENCE here (the avatar upload at src/server/index.ts:509-538 is the
 * pattern — data URL in, server-named file on disk, URL back). Never a `data:`
 * URL inside the scene.
 */
export type OfficialFigure = {
  id: string; // catalog id placed in Sprite Lab (metadata)
  slot: number; // 0..3 within its side
  x: number;
  y: number;
  scaleMult: number;
  rotDeg: number;
  /**
   * The level this monster fights at (2026-10-28). Optional, and the server's
   * to judge (src/game/scene-dungeon.ts): Make live never sends one, and a
   * republish keeps the slot's level while the same monster stands there.
   */
  level?: number;
};
export type OfficialScene = {
  bg: string;
  cam: OfficialCam;
  ground: OfficialGround;
  shadow: OfficialShadow;
  heroes: OfficialFigure[]; // filled hero slots, in slot order
  enemies: OfficialFigure[]; // filled enemy slots, in slot order
  savedAt: number;
  /**
   * How big every hero, monster and the boss stands, as a multiplier on its
   * own size (the developer, round 3: "size in percent, heroes and monsters
   * apart, and the boss apart"). Optional, and each kind on its own: a scene
   * published before has none, and every figure in it stands exactly as it
   * did (sizeOf -> 1). Set in Try Spells' Layout panel; Sprite Lab's Make live
   * never sends them, and a publish changes only what it names
   * (src/game/official-scene-patch.ts), so they stay.
   */
  sizes?: OfficialSizes;
};
export type OfficialSizes = { hero?: number; monster?: number; boss?: number };
export type FigureKind = keyof OfficialSizes;

/** A kind's size multiplier in `scene`, 1 when it has none (or a nonsense one). */
export function sizeOf(scene: Pick<OfficialScene, "sizes"> | null | undefined, kind: FigureKind): number {
  const v = scene?.sizes?.[kind];
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 1;
}

export type { ScenePatch } from "../../../src/game/official-scene-patch";

/** A publish in words - what it changes - for a confirm dialog and a status line. */
export function describePatch(patch: import("../../../src/game/official-scene-patch").ScenePatch): string {
  const parts: string[] = [];
  const slots = (r: Record<string, unknown> | undefined) => Object.keys(r ?? {}).map((k) => Number(k) + 1).join(", ");
  if (patch.heroes) parts.push(`hero slot ${slots(patch.heroes)}`);
  if (patch.enemies) parts.push(`enemy slot ${slots(patch.enemies)}`);
  const setup = (["bg", "cam", "ground", "shadow"] as const).filter((k) => patch[k] !== undefined);
  if (setup.length) parts.push(setup.map((k) => (k === "bg" ? "background" : k === "cam" ? "camera" : k)).join(", "));
  if (patch.sizes) parts.push(`size of ${Object.keys(patch.sizes).join(", ")}`);
  return parts.join("; ") || "nothing";
}
export type OfficialSceneStore = Record<string, OfficialScene>; // key = location/stage id

export const OFFICIAL_KEY = "hc_official_scenes_v1";

// In-memory cache — the SOURCE OF TRUTH once the app has fetched the server's
// scenes (see seedOfficialCache). Battle reads it synchronously. localStorage
// is a fallback (offline / before the fetch lands) + a mirror. This is what
// makes scenes work on ANY port/browser: they no longer live only in one
// origin's localStorage.
let cache: OfficialSceneStore | null = null;

function readLocal(): OfficialSceneStore {
  try {
    const raw = localStorage.getItem(OFFICIAL_KEY);
    if (raw) return JSON.parse(raw) as OfficialSceneStore;
  } catch {
    /* corrupt/absent/private-mode → none */
  }
  return {};
}

export function readOfficialScenes(): OfficialSceneStore {
  return cache ?? readLocal();
}

export function writeOfficialScenes(s: OfficialSceneStore) {
  cache = s;
  const json = JSON.stringify(s);
  try {
    localStorage.setItem(OFFICIAL_KEY, json);
  } catch (err) {
    // Still best-effort — the in-memory cache above is what this session
    // reads, so a failed mirror must not break anything. But it is no longer
    // SILENT: this is exactly how a browser full of scenes stops persisting
    // them with no symptom at all, and the empty catch is why nobody noticed
    // for as long as the baked PNGs were in here.
    console.warn(
      `[officialScene] could not mirror ${Object.keys(s).length} scene(s) ` +
        `(${json.length} B: ${Object.keys(s).join(", ") || "none"}) to localStorage — ` +
        `private mode or quota. This session still has them in memory.`,
      err,
    );
  }
}

// The cache from the server's authored scenes (at app boot, and after a
// publish): exactly the server's set. What is official is what the server
// holds (round 4, the developer: "the game takes everything from official") -
// a key only this browser has, an old local-only publish or one deleted on the
// server, is not official and is dropped. Until the fetch lands, the mirror
// in localStorage (the server's set as last seen) stands in.
export function seedOfficialCache(serverScenes: Record<string, unknown>) {
  writeOfficialScenes({ ...(serverScenes as OfficialSceneStore) });
}

// test-only: drop the in-memory cache so reads fall back to localStorage
export function _resetOfficialCache() {
  cache = null;
}

export function readOfficialScene(stageId: string): OfficialScene | null {
  return readOfficialScenes()[stageId] ?? null;
}

/** One scene into the cache - the scene the SERVER answered a publish with, never a browser's own copy. */
export function publishOfficialScene(stageId: string, scene: OfficialScene) {
  const all = { ...readOfficialScenes() };
  all[stageId] = scene;
  writeOfficialScenes(all);
}

// --- painted-perspective depth band (shared so the Sprite Lab editor and the
// battle renderer compute identical scale + z-order from a figure's Y) ---
export function depthT(g: OfficialGround, y: number): number {
  const span = g.groundTop - g.groundBottom;
  if (span === 0) return 0;
  const t = (y - g.groundBottom) / span;
  return t < 0 ? 0 : t > 1 ? 1 : t;
}
export function depthScaleAt(g: OfficialGround, y: number): number {
  const t = depthT(g, y);
  return g.scaleNear + (g.scaleFar - g.scaleNear) * t;
}

/** How many figures an Arena side fields (pvp-live.ts PICK_SIZE). */
export const ARENA_SIDE = 4;

/**
 * A published dungeon scene as an ARENA (2026-10-17): the player's heroes on
 * its hero spots as in the dungeon, the opponent's HEROES on its enemy spots -
 * the far row. Each of those stands at the location's mean HERO `scaleMult`,
 * never the spot's own: that one was tuned in Sprite Lab for a monster, and a
 * hero is not one. The figures still go through projectFigureFeet like any
 * other (the caller passes kind "hero" for both sides), so the far row comes
 * out smaller than the near row by the painting's own depth band - one size
 * per row, as every figure of a row stands on one line.
 *
 * A scene authored for fewer than four monsters (3-2, 5-3, 8-3) gets its
 * missing spots on the far row: on the side with more room, one spacing of the
 * row past its end, at the row's mean depth - the spot the arena previews
 * showed.
 */
export function arenaFormation(scene: OfficialScene): OfficialScene {
  const heroes = scene.heroes ?? [];
  const heroMult = heroes.length ? heroes.reduce((a, f) => a + f.scaleMult, 0) / heroes.length : 1;
  const enemies = [...(scene.enemies ?? [])].sort((a, b) => a.slot - b.slot);
  while (enemies.length > 0 && enemies.length < ARENA_SIDE) {
    const xs = enemies.map((f) => f.x).sort((a, b) => a - b);
    const lo = xs[0]!, hi = xs[xs.length - 1]!;
    const gap = xs.length > 1 ? (hi - lo) / (xs.length - 1) : 1.9;
    const y = enemies.reduce((a, f) => a + f.y, 0) / enemies.length;
    // the map is centred on x = 0: more room right of the row than left of it when lo + hi <= 0
    const x = lo + hi <= 0 ? hi + gap : lo - gap;
    let slot = 0;
    while (enemies.some((f) => f.slot === slot)) slot++;
    enemies.push({ id: "arena", slot, x, y, scaleMult: 1, rotDeg: 0 });
  }
  return { ...scene, heroes, enemies: enemies.map((f) => ({ ...f, scaleMult: heroMult })) };
}

// how the real battle maps its current wave/stage number (1-based) to a
// published stage id. Today only the Nelychbo region is authored; other
// regions add their own prefix mapping later.
export function stageIdForNelychbo(stage: number): string {
  const s = stage < 1 ? 1 : stage > 8 ? 8 : stage;
  return `nelychbo-${s}`;
}

// --- ORTHOGRAPHIC PROJECTION (world → viewport fraction) ---
// The Sprite Lab renders the map + figures with a flat orthographic camera:
//   VIEW_H = 10 world units tall at zoom 1; halfH = 5/zoom; aspect = view w/h.
//   fx = 0.5 + (x - panX)·zoom / (10·aspect)   (fraction from left)
//   fy = 0.5 - (y - panY)·zoom / 10            (fraction from top)
// The real battle reproduces the SAME camera so figures sit exactly where the
// developer placed them ON the background. `aspect` is the battle viewport's
// own width/height (measured at runtime); `mapAspect` is the bg image's aspect.
export const FIG_WORLD_H = 1.8; // the normalized figure height Sprite Lab uses

export function projectPoint(cam: OfficialCam, aspect: number, x: number, y: number): { fx: number; fy: number } {
  const fx = 0.5 + ((x - cam.panX) * cam.zoom) / (10 * aspect);
  const fy = 0.5 - ((y - cam.panY) * cam.zoom) / 10;
  return { fx, fy };
}

// a figure's FEET position (its stored x,y) → viewport % + its total scale
// (scaleMult × depth). Battle uses leftPct/topPct as the feet anchor and
// `scale` as the sprite's --sc multiplier (same range as its own layout).
//
// GENERALIZED FROM projectMap (2026-08-25, the responsiveness pass): a figure
// is placed as a FIXED FRACTION across the SAME map box projectMap already
// computed, instead of independently re-deriving its own viewport-% via
// projectPoint. This is a refactor, not a behavior change — algebraically
// (and empirically, against the real nelychbo-1-1 scene) the two are IDENTICAL
// for every cam value, because both ultimately come from the same
// world-rectangle → viewport-rectangle projection; panX/panY cancel out of
// the fraction entirely (a figure's fraction across the map never depends on
// where the camera is centred, only on where it sits on the map itself).
// What changes is the DEPENDENCY: a figure's position is now expressed
// directly in terms of the map's own on-screen box (`map`), so it can never
// silently drift out of lockstep with the background the way two
// independently-computed projections theoretically could if ever called with
// different inputs. See officialScene.test.ts's "matches the old
// independently-derived projectPoint formula" + "the SAME fraction across the
// map at every aspect" tests for the proof.
//
// `mapHalfW` (half the map's own width in world units, from mapAspect) is the
// figure's local coordinate space: fracX 0 = the map's own left edge, 1 = its
// right edge. fracY 0 = the map's own top edge (world y=+5), 1 = its bottom
// (world y=-5) — the same two corners projectMap itself projects.
export function projectFigureFeet(
  scene: OfficialScene,
  fig: OfficialFigure,
  mapAspect: number,
  map: { leftPct: number; topPct: number; widthPct: number; heightPct: number },
  kind: FigureKind | null = null,
): { leftPct: number; topPct: number; scale: number } {
  const mapHalfW = 5 * mapAspect;
  const fracX = mapHalfW > 0 ? (fig.x + mapHalfW) / (2 * mapHalfW) : 0.5;
  const fracY = (5 - fig.y) / 10;
  // the scene's size for this kind of figure (sizeOf: 1 when it sets none)
  const scale = fig.scaleMult * depthScaleAt(scene.ground, fig.y) * (kind ? sizeOf(scene, kind) : 1);
  return {
    leftPct: map.leftPct + fracX * map.widthPct,
    topPct: map.topPct + fracY * map.heightPct,
    scale,
  };
}

// the background image geometry (as a positioned element, NOT object-fit:cover)
// that replicates the ortho camera crop — width % of viewport width, height %
// of viewport height, top-left corner in viewport %. The resulting box has the
// image's own aspect, so `object-fit: fill` shows it undistorted.
export type MapBox = { leftPct: number; topPct: number; widthPct: number; heightPct: number };

/**
 * How the crop leans when the picture has to grow to cover the view: the share
 * of the overflow it adds at the bottom that is moved to the top instead, so
 * the ground under the figures stays in view and the sky gives way (the
 * developer, 2026-10-12: "the middle, moved a little down"). 0 = the middle.
 * The no-scene backdrop crops the same way: `.ortho-map`'s object-position in
 * app.css is 50% (0.5 + 0.5 x this), and so is coverBox in combat/groundShadow.ts.
 */
export const COVER_GROUND_BIAS = 0.4;

/**
 * The box the PICTURE is drawn in: projectMap's box grown, if it must, until it
 * covers the whole view - its own aspect kept, the overflow cropped, never a
 * bar (2026-10-12). projectMap fits the map's HEIGHT to the view (the ortho
 * camera is 10 units tall, the map too), so a view wider than the map - 2.1:1,
 * 21:9, a phone on its side - had bars left and right.
 *
 * ONLY the picture. The figures stay projected onto projectMap's own box: they
 * keep every pixel they had (their height follows that box, not the picture's -
 * contentOffset.ts sceneBodyFrac), and wherever the map covers already -
 * 16:9 and 16:10 for a map of 1.8 - the two boxes are the same box. Grown about
 * the view's centre, then the bias, then held so no edge comes inside the view.
 */
export function coverMapBox(box: MapBox, bias = COVER_GROUND_BIAS): MapBox {
  if (!(box.widthPct > 0) || !(box.heightPct > 0)) return box;
  const k = Math.max(1, 100 / box.widthPct, 100 / box.heightPct);
  if (k === 1 && box.leftPct <= 0 && box.topPct <= 0 && box.leftPct + box.widthPct >= 100 && box.topPct + box.heightPct >= 100) return box;
  const widthPct = box.widthPct * k;
  const heightPct = box.heightPct * k;
  let leftPct = 50 + (box.leftPct - 50) * k;
  let topPct = 50 + (box.topPct - 50) * k;
  // what growing added below the old bottom edge - a share of it goes to the top instead
  topPct -= bias * (topPct + heightPct - (box.topPct + box.heightPct));
  const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
  leftPct = clamp(leftPct, 100 - widthPct, 0);
  topPct = clamp(topPct, 100 - heightPct, 0);
  return { leftPct, topPct, widthPct, heightPct };
}

/**
 * coverMapBox for a renderer that draws the map as a plane in WORLD units
 * (Sprite Lab's Three.js views: the map centred at 0,0, 10 units tall): the
 * plane's centre and its scale over its own size, for the camera `cam` on a
 * view of `aspect`. 0,0 and scale 1 when the map covers already.
 */
export function coverMapPlane(cam: OfficialCam, aspect: number, mapAspect: number): { x: number; y: number; scale: number } {
  const box = projectMap(cam, aspect, mapAspect);
  const c = coverMapBox(box);
  if (c === box) return { x: 0, y: 0, scale: 1 };
  const viewW = (10 * aspect) / cam.zoom;
  const viewH = 10 / cam.zoom;
  const left = cam.panX - viewW / 2 + (c.leftPct / 100) * viewW;
  const top = cam.panY + viewH / 2 - (c.topPct / 100) * viewH;
  return { x: left + ((c.widthPct / 100) * viewW) / 2, y: top - ((c.heightPct / 100) * viewH) / 2, scale: c.heightPct / box.heightPct };
}

export function projectMap(cam: OfficialCam, aspect: number, mapAspect: number): MapBox {
  const mapHalfW = 5 * mapAspect;
  const tl = projectPoint(cam, aspect, -mapHalfW, 5);
  const br = projectPoint(cam, aspect, mapHalfW, -5);
  return {
    leftPct: tl.fx * 100,
    topPct: tl.fy * 100,
    widthPct: (br.fx - tl.fx) * 100,
    heightPct: (br.fy - tl.fy) * 100,
  };
}
