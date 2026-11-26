/**
 * Head avatars for the DOM screens: the BAKED file for a hero and a kind.
 *
 * Nothing is painted here any more (2026-10-02). Every avatar - aura, band,
 * lightning, the recoloured head, the frame cut, the dim - is a file under
 * web/public/heroes/baked/, painted once by tools/bake_variants through the
 * painter this module used to run (bake/paintArt.ts). `heroAvatarUrl` answers
 * at once with that file's url; `warmHeroAvatars` only loads files ahead of
 * the screen that shows them.
 *
 * NO FALLBACK. A hero whose file is missing gets "" and an error in the console
 * (bakedArt.ts) - never its base's head or a portrait in its place; the tile
 * stays on its loading state.
 *
 * THE OLD CACHE GOES. Avatars painted at run time were kept in Cache Storage
 * (`hero-avatars-v1`); nothing reads it now, so it is deleted once per visit.
 */
import { bakedAvatarUrl } from "../bakedArt";

/** What a screen asks for: whose avatar, how big, framed or a plain square, dimmed or not. */
export interface AvatarSpec {
  /** The head art's url (heroArt.ts's avatarOf): a hero without one has no avatar. */
  avatarUrl: string;
  /** Its recolour mask - read by the bake, not here. */
  avatarMaskUrl?: string | null;
  /** The hero's own id: whose baked file. */
  seedId: string;
  element: string | null;
  size: number;
  /** Cut to frame_slot's interior, for a tile that has that frame around it. */
  framed?: boolean;
  /** A hero that cannot be acted on (HeroTile's `dim`): no aura, DIM_TINT multiplied in. */
  dim?: boolean;
  /** The stage's resolution, for a tile that takes the file fitted to it (bakedArt.ts bakedAvatarUrl); left out, the twice-size file. */
  resolution?: number;
}

/** The muted-icon multiply: a dimmed portrait's, and a dimmed avatar's (baked in). */
export const DIM_TINT = 0x555a66;

/** What a roster bar needs to know about a hero to show its tile. */
export interface AvatarHero {
  heroId: string;
  element: string | null;
  avatarUrl?: string | null;
  avatarMaskUrl?: string | null;
}

/**
 * The tile avatars a roster bar shows on `page`, and the page after it so the
 * next press of the chevron finds them loaded - not the whole roster.
 */
export function barAvatarSpecs(heroes: readonly AvatarHero[], page: number, tileCount: number, size: number): AvatarSpec[] {
  const pages = Math.max(1, Math.ceil(heroes.length / tileCount));
  const p = Math.max(0, Math.min(page, pages - 1));
  return heroes.slice(p * tileCount, (p + 2) * tileCount).filter((h) => h.avatarUrl).map((h) => ({
    avatarUrl: h.avatarUrl!, avatarMaskUrl: h.avatarMaskUrl, seedId: h.heroId, element: h.element, size, framed: true,
  }));
}

/** The avatar's baked url, or "" (logged) when there is none. Synchronous. */
export function heroAvatarUrl(spec: AvatarSpec): string {
  if (!spec.avatarUrl) return "";
  return bakedAvatarUrl(spec.seedId, { size: spec.size, framed: !!spec.framed, dim: !!spec.dim }, spec.resolution) ?? "";
}

const loaded = new Map<string, Promise<boolean>>();

/** Load one file; true once it has real pixels, false (logged) when it fails. */
function load(url: string): Promise<boolean> {
  let p = loaded.get(url);
  if (!p) {
    p = new Promise<boolean>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0);
      img.onerror = () => { console.error(`heroAvatar: ${url} did not load`); resolve(false); };
      img.src = url;
    });
    loaded.set(url, p);
  }
  return p;
}

let oldStoreGone = false;
/** The run-time painter's Cache Storage, which nothing reads any more. */
function dropOldStore(): void {
  if (oldStoreGone || typeof caches === "undefined") return;
  oldStoreGone = true;
  void caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith("hero-avatars-")).map((n) => caches.delete(n))))
    .catch(() => { /* storage blocked: there is nothing to drop */ });
}

/**
 * Load the baked files for these avatars ahead of the screen, `onLoaded` once
 * per file as it lands - for a caller that hands the url to Phaser, or wants
 * to know a tile is ready. A tile's own <img> loads it either way.
 */
export async function warmHeroAvatars(specs: readonly AvatarSpec[], onLoaded?: () => void): Promise<void> {
  dropOldStore();
  await Promise.all(specs.map(async (s) => {
    const url = heroAvatarUrl(s);
    if (url && await load(url)) onLoaded?.();
  }));
}
