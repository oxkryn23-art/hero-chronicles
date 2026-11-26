/**
 * WHICH MAP A BATTLE IS FOUGHT ON, when nobody has published a scene for it.
 *
 * A published Sprite Lab scene (officialScene.ts) carries a background AND the
 * positions and sizes of every figure on it, and those two only ever travel
 * together — see Battle.svelte. This module is the OTHER branch: what to draw
 * behind the fighters when there is no published scene, which today is every
 * battle, because the scene store is empty.
 *
 * That branch used to be three hand-written arena JPGs indexed by wave. It is
 * now the developer's own map pool, the same `/bg/official/index.json` Sprite Lab
 * lists, and the positions do not change at all: they are still slotGeom()'s,
 * because an Official image is a bare JPG with no camera and no figure placement,
 * exactly as the three arena JPGs were. Different picture, same geometry.
 *
 * READ AT BUILD TIME, not fetched. heroAnims.ts imports the packed manifest the
 * same way, and for the same reason: a battle needs its backdrop while it is
 * rendering, and an async pool means a frame with no background or a scramble
 * to seed a cache before the first fight. Sprite Lab still fetches the index
 * live on top of this, so a map synced into the folder shows up there without
 * a rebuild.
 */
import index from "../../public/bg/official/index.json";

import type { MapLight } from "./combat/groundShadow";

export type Backdrop = { label: string; url: string; light?: MapLight; pool?: boolean; picker?: boolean };

/**
 * URL-encode the PATH of a backdrop.
 *
 * Both copiers that fill this folder — `tools/sync_backgrounds.py` and the
 * DEV_TOOLS `/api/dev/sync-backgrounds` route — put the file's name into the
 * url VERBATIM. None of the four files there today has a space in it, but the
 * next one dropped in that folder may, and `/bg/official/my map.jpg` in an
 * `<img src>` is not a request for that file. `encodeURI` is the right one of
 * the pair: it leaves `/` alone, so a root-relative path stays a path, where
 * `encodeURIComponent` would turn the whole thing into one escaped segment.
 *
 * The index stores raw names, so this encodes exactly once. Nothing here
 * re-encodes an already-encoded url.
 */
export const encodeBackdropPath = (raw: string): string => encodeURI(raw);

/**
 * Every map in the folder, in the index's own order - what a tool that lets
 * the developer PICK a map lists (Sprite Lab, Spell Lab). Entries without a
 * usable url are dropped rather than shown as a broken option.
 */
export const OFFICIAL_BACKDROPS: Backdrop[] = (index as Backdrop[])
  .filter((b) => b && typeof b.url === "string" && b.url.length > 0)
  .map((b) => ({ label: b.label, url: encodeBackdropPath(b.url), ...(b.light ? { light: b.light } : {}), ...(b.pool === false ? { pool: false } : {}), ...(b.picker === false ? { picker: false } : {}) }));

/**
 * The maps a battle with no published scene is fought on: every map whose
 * index entry does not say `"pool": false`. The 34 draft maps
 * (map_idea / map_draft / grey_draft) say it: pickable, but not in the battles until they are at the final
 * resolution and have a light mask. A map published into a scene in Sprite
 * Lab is still fought on, through the scene's `bg`.
 */
export const BATTLE_BACKDROPS: Backdrop[] = OFFICIAL_BACKDROPS.filter((b) => b.pool !== false);

/**
 * The maps Sprite Lab's picker offers: every entry whose index entry does not
 * say `"picker": false`. Since 2026-10-12 that is the developer's map folder
 * (assets/Combat/maps/UpscaleOff, src/server/syncBackgrounds.ts) and nothing
 * else - every map that was in the index before says it. A map out of the
 * picker is still a map: the battles and a published scene's `bg` go on using
 * it. Takes any list of index entries, so Sprite Lab can pass the index it
 * fetched live; the urls come out encoded, like OFFICIAL_BACKDROPS'. A url that is
 * already encoded (OFFICIAL_BACKDROPS' own) is decoded first, so it is never
 * encoded twice.
 */
export function pickerBackdrops(list: readonly Partial<Backdrop>[]): { label: string; url: string }[] {
  const raw = (u: string) => { try { return decodeURI(u); } catch { return u; } };
  return list
    .filter((b) => b && typeof b.url === "string" && b.url.length > 0 && b.picker !== false)
    .map((b) => ({ label: b.label ?? b.url!, url: encodeBackdropPath(raw(b.url!)) }));
}

/**
 * FNV-1a over the key. A hash, not a random: the same battle must come back to
 * the same map on every re-render, every resync and every re-read of the same
 * battle, and `Math.random()` would give it a new one each time the component
 * re-mounted.
 */
export function hashKey(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The backdrop for a battle, chosen from its own id.
 *
 * `battleId` — a server-side randomUUID, stable for the whole battle — rather
 * than the battle SEED, which the client never receives: `BattleState` carries
 * no seed field, and sending one live would hand a client the number every
 * roll in the fight comes from. A replay therefore gets a different id and a
 * different map; that costs nothing today, because no replay is rendered at all.
 *
 * Null when the pool is empty — the caller decides what an empty pool looks
 * like, rather than this inventing a path that may not exist.
 */
export function backdropFor(battleId: string | null | undefined): string | null {
  if (BATTLE_BACKDROPS.length === 0) return null;
  const i = battleId ? hashKey(battleId) % BATTLE_BACKDROPS.length : 0;
  return BATTLE_BACKDROPS[i]!.url;
}

/** The first map in the pool — what a tool with nothing to key on shows. */
export const firstBackdrop = (): string | null => BATTLE_BACKDROPS[0]?.url ?? null;

/**
 * The light a map was painted with (2026-10-08): where its sun or moon is in the picture, as
 * tools/sync_backgrounds.py read it off the developer's `<map>.light.png` mask - or null for a map
 * without one (its shadows lie straight under the figures). Looked up by the backdrop's url, raw or
 * encoded, so a published scene's `bg` finds it as well as backdropFor's pick.
 */
export function lightFor(url: string | null | undefined): MapLight | null {
  if (!url) return null;
  const hit = OFFICIAL_BACKDROPS.find((b) => b.url === url || b.url === encodeBackdropPath(url));
  const l = hit?.light;
  return l && Number.isFinite(l.x) && Number.isFinite(l.y) ? l : null;
}
