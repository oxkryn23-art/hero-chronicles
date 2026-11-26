// ===========================================================================
//  mapAssets.ts — the world map's REQUIRED art, and what a failed load means.
//
//  Start.js's preload() loads the map through the functions below, and
//  WorldMapScene.svelte checks for the same keys after every boot. One module,
//  so the key that is LOADED and the key that is CHECKED cannot drift apart;
//  mapAssets.test.ts calls Start.js's own preload() to prove they still match.
//
//  WHY THE CHECK HAS TO BE EXPLICIT: `this.add.image(x, y, key)` with a key the
//  texture manager does not have STILL returns a game object — Phaser silently
//  binds it to its `__MISSING` texture. So a boot that lost the map art builds
//  all 24 of Start.js's objects, throws nothing, activates the scene and looks
//  identical from the outside to a good one. The player gets a black rectangle
//  and no explanation. Nothing downstream can tell the two boots apart, which
//  is why the textures are checked by hand here instead.
// ===========================================================================

/**
 * The developer's render the map art is made from (tools/world_map/
 * mapa_master.jpg). Every plaque's `fontPx` (Start.js PLAQUE_POS,
 * worldRegions.js PLAQUES) is in ITS pixels, whichever file was loaded.
 */
export const MAP_NATIVE = { w: 6656, h: 3712 } as const;

/** The closest the map camera ever gets: the unlock cutscene's peak zoom. */
export const MAP_MAX_ZOOM = 1.7;

/**
 * The widths the map art is served at (tools/world_map/make_map_variants.py
 * writes them). 4096 is also the largest texture every WebGL device takes.
 */
export const MAP_WIDTHS = [2048, 4096] as const;
export type MapWidth = (typeof MAP_WIDTHS)[number];

/** Best first: a browser gets the first one it can decode. */
export const MAP_FORMATS = ["avif", "webp", "jpg"] as const;
export type MapFormat = (typeof MAP_FORMATS)[number];

/**
 * Bump on every re-export of the map files (they are overwritten at the same
 * names, so a browser keeps the old bytes otherwise). 2: the arena's needles
 * retouched (tools/world_map/arena_retouch.png, 2026-10-12); 3: its rim's
 * caps and figurines too; 4: the rim's two end ornaments; 5: the gate roof; 6: the front's figurines.
 */
export const MAP_V = "?v=6";

/** A map file's URL, its cache-busting `?v=` included; mapPath() is the bare path. */
export function mapFile(width: MapWidth, format: MapFormat): string {
  return mapPath(width, format) + MAP_V;
}

/** The file's path under web/public, without the version. */
export function mapPath(width: MapWidth, format: MapFormat): string {
  return `/world/map/world-map-${width}.${format}`;
}

/** The blurred copy behind the letterbox: blurred 26 px, so 640 wide is plenty. */
export const MAP_BACKDROP_FILE = "/world/map/world-map-640.jpg" + MAP_V;

/** Every width of one format, for an `<img srcset>`. */
export function mapSrcset(format: MapFormat): string {
  return MAP_WIDTHS.map((w) => `${mapFile(w, format)} ${w}w`).join(", ");
}

/**
 * The width a screen needs: the canvas draws in CSS pixels and shows the
 * map whole, so at most the screen's longer side across, times the closest
 * zoom. The smallest width that covers that, or the largest there is.
 */
export function pickMapWidth(screenLongSide: number): MapWidth {
  const need = screenLongSide * MAP_MAX_ZOOM;
  return MAP_WIDTHS.find((w) => w >= need) ?? (Math.max(...MAP_WIDTHS) as MapWidth);
}

/** 2x2 images; a browser that decodes one can decode the map in that format. */
const PROBES: Record<Exclude<MapFormat, "jpg">, string> = {
  avif: "data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAJwAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAgAAAAIAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAL21kYXQSAAoIGAA2iAhoNCAyGRlHh4Yhh5555oAAAJBAyRxhSgnBjgTNEYw=",
  webp: "data:image/webp;base64,UklGRjYAAABXRUJQVlA4ICoAAACQAQCdASoCAAIAAsBMJaACdLoAA5gA/u2QP4hd7G2//PTP62/j/xkAAAA=",
};

/** Does this browser decode `format`? False after 2 s without an answer. */
export function canDecode(format: Exclude<MapFormat, "jpg">): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(false), 2000);
    img.onload = () => { clearTimeout(timer); resolve(img.width > 0); };
    img.onerror = () => { clearTimeout(timer); resolve(false); };
    img.src = PROBES[format];
  });
}
let chosen: string | null = null;

/**
 * Decide, once per page, which map file this browser loads: the width its
 * screen needs (pickMapWidth) in the best format it decodes. WorldMapScene
 * awaits it before the first boot; Start.js's preload() then reads
 * mapTextureFile(), so every later boot (resize, retry) loads the same file.
 */
export async function chooseMapFile(
  screenLongSide: number = Math.max(screen.width, screen.height),
  decodes: (format: "avif" | "webp") => Promise<boolean> = canDecode,
): Promise<string> {
  if (chosen) return chosen;
  let format: MapFormat = "jpg";
  for (const f of ["avif", "webp"] as const) {
    if (await decodes(f)) { format = f; break; }
  }
  chosen = mapFile(pickMapWidth(screenLongSide), format);
  return chosen;
}

/** The file Start.js loads: the choice above, or the desktop JPG before one was made. */
export function mapTextureFile(): string {
  return chosen ?? mapFile(4096, "jpg");
}

/** The map art itself, as Phaser knows it. Which file it is comes from mapTextureFile(). */
export const MAP_TEXTURE = { key: "world-map" } as const;

/**
 * Texture keys the map cannot be shown without.
 *
 * `regions_paint` and `land_mask` are deliberately NOT here: without them the
 * darkening overlays degrade (Start.js's create() already logs that on its
 * own), but what is left on screen is still a usable map.
 */
export const REQUIRED_TEXTURE_KEYS: readonly string[] = [MAP_TEXTURE.key];

/** How many boots may fail before the player is told rather than retried at. */
export const SILENT_RETRIES = 1;

export type BootOutcome = "ok" | "retry" | "failed";

/**
 * What to do after a boot that ended up with `missing` textures, on attempt
 * number `attempt` (1-based).
 *
 * One failed load is usually one dropped request, and a second boot fixes it
 * without the player ever seeing anything — the map already reboots itself on
 * every resize, so this reuses machinery that runs constantly anyway. A second
 * failure is a real one and belongs on screen.
 */
export function bootOutcome(missing: readonly string[], attempt: number): BootOutcome {
  if (missing.length === 0) return "ok";
  return attempt <= SILENT_RETRIES ? "retry" : "failed";
}

/** The required keys a texture manager does not have. */
export function missingTextures(exists: (key: string) => boolean): string[] {
  return REQUIRED_TEXTURE_KEYS.filter((key) => !exists(key));
}
