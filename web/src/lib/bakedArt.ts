/**
 * Every hero's pictures, BAKED - files, not paintings (2026-10-02).
 *
 * A head avatar (aura, band, lightning, the recoloured head, the frame cut), a
 * full body and the summon platform's picture of it used to be painted in the
 * browser, per hero and per size, every visit: a WebGL recolour each, ~230 ms
 * apiece, which is what made Heroes, team select and the summon grid stall on
 * a big account. They are painted ONCE now, by tools/bake_variants, through the
 * same painter (bake/paintArt.ts), and shipped under web/public/heroes/baked/.
 *
 * A VARIANT NEVER SHOWS ITS BASE. The run-time painter fell back to the base's
 * own head or front whenever a recolour was not ready or failed; a baked file
 * is the variant's or nothing. A file that is missing is logged as an error
 * and the tile stays on its loading state.
 *
 * Which avatars exist is AVATAR_KINDS: one file per hero per kind - painted AT
 * that size, so a file is exactly what the game drew there (a downscale of one
 * big file would not be). A screen that asks for a kind not listed here gets
 * null and an error; bakedArt.test.ts holds every screen's size to this list.
 */
import { BAKED_REV } from "./bakedRev";
import BAKED_WEBP from "./bakedWebp.json";
import { webpDecodes } from "./sheetFormat";
import { HEAD_MASK_ART, portraitOf } from "./heroArt";
import { isMonsterAvatar } from "./monsterArt";
import { VARIANT_BY_ID } from "../../../src/game/variants";

export interface AvatarKind {
  /** CSS pixels; the file is painted at twice that (PAINT_SCALE). */
  size: number;
  /** Cut to frame_slot's interior, for a tile with that frame round it. */
  framed: boolean;
  /** No aura and DIM_TINT multiplied in: a hero that cannot be acted on. */
  dim?: boolean;
}

/** Every avatar size and look a screen draws. bakedArt.test.ts names the screens. */
export const AVATAR_KINDS: readonly AvatarKind[] = [
  { size: 128, framed: true }, // Heroes / Equipment bar, Collection grid, Heroes defense slots
  { size: 84, framed: true }, // the PC Heroes window's roster and its Collection grid (pcHeroesLayout ROSTER)
  { size: 72, framed: true }, // Sacrifice: the small frames of the heroes about to be fed
  { size: 144, framed: true }, // Sacrifice roster grid
  { size: 144, framed: true, dim: true }, // Sacrifice roster grid, a hero that cannot be fed
  { size: 260, framed: true }, // Sacrifice target
  { size: 120, framed: true }, // My Guild: the defense tab's HEROES bar (guildDetailLayout DEF_TILE); the PC Heroes window's defense slots
  { size: 176, framed: false }, // team select; Heroes' big square
  { size: 128, framed: false }, // chest reward
  { size: 112, framed: false }, // summon x10 grid
  { size: 188, framed: false }, // Equipment's big square
];

export const BAKED_DIR = "/heroes/baked";

/** A kind's file name: `128-slot`, `72-slot-dim`, `176`. */
export const kindName = (k: AvatarKind): string => `${k.size}${k.framed ? "-slot" : ""}${k.dim ? "-dim" : ""}`;

const KIND_NAMES = new Set(AVATAR_KINDS.map(kindName));

/** The base whose art a hero is drawn from: itself, or a variant's base. */
const artOf = (heroId: string): string => VARIANT_BY_ID[heroId]?.base ?? heroId;

/** Whether this hero's pictures are baked: every hero with a head avatar, and its variants. */
export const isBaked = (heroId: string): boolean => HEAD_MASK_ART.has(artOf(heroId)) && !!heroId;

const reported = new Set<string>();
function missing(what: string): null {
  if (!reported.has(what)) {
    reported.add(what);
    console.error(`bakedArt: no baked ${what} - run \`npm run bake:variants\``);
  }
  return null;
}

const url = (path: string) => `${BAKED_DIR}/${path}.png?v=${BAKED_REV}`;

/**
 * The avatars that also have a WebP (tools/sprite_webp/make_light.py, 2026-11-10: the Arena pick's kinds), by the
 * PNG's url path -> the fingerprint of the PNG it was made from; bakedArt.test.ts holds them to the files.
 */
const WEBP_OF = BAKED_WEBP as Record<string, string>;

/**
 * The hero's avatar of this kind, or null (logged) when it is not baked.
 *
 * Where make_light.py wrote one and the browser decodes WebP, the same pixels as a lossless WebP - and, given
 * `resolution` 1 (the stage draws a design pixel at most one device pixel wide, ui/nineSlice.ts stageResolution),
 * the file halved to its CSS size, lossless too: the browser would halve the twice-size file itself there. A
 * screen that warms its avatars ahead (heroAvatar.ts warmHeroAvatars) passes no resolution, so it and its tiles
 * ask for one and the same file.
 */
export function bakedAvatarUrl(heroId: string, kind: AvatarKind, resolution?: number): string | null {
  const name = kindName({ size: Math.round(kind.size), framed: kind.framed, dim: kind.dim });
  if (!isBaked(heroId)) return missing(`avatar for ${heroId || "(no id)"}`);
  if (!KIND_NAMES.has(name)) return missing(`avatar kind ${name} (${heroId})`);
  const path = `avatars/${heroId}/${name}`;
  if (webpDecodes() && `${BAKED_DIR}/${path}.png` in WEBP_OF) {
    return `${BAKED_DIR}/${path}${resolution !== undefined && resolution <= 1 ? "@1x" : ""}.webp?v=${BAKED_REV}`;
  }
  return url(path);
}

/** The hero's full body (Heroes, Equipment), or null (logged) when it is not baked. */
export function bakedBodyUrl(heroId: string): string | null {
  return isBaked(heroId) ? url(`bodies/${heroId}`) : missing(`body for ${heroId || "(no id)"}`);
}

/** The body with the platform's glow baked in (the summon platform). */
export function bakedPlatformUrl(heroId: string): string | null {
  return isBaked(heroId) ? url(`platforms/${heroId}`) : missing(`platform picture for ${heroId || "(no id)"}`);
}

// --- the monsters (2026-10-03) ----------------------------------------------
//
// A monster's head avatar is baked too, by the monster painter
// (monsterAvatarAura.ts): the thin crimson smoke, the head in its battle
// colour. It has its own sizes - the screens that show monsters are not the
// screens that show heroes - and no body or platform picture. Its files sit
// under `monsters/<id>/`, apart from the heroes' `avatars/<id>/`.

/** The monster sizes, by the screen that draws each. All plain squares: those screens lay their own frame over it. */
export const MONSTER_KINDS = {
  /** BattlePrep's four enemy squares - the same cell as the team's, AVATAR_PX there. */
  teamSelect: { size: 176, framed: false },
  /** BattlePrep's one boss square, two cells wide: ~435 CSS px at 1920 wide. */
  boss: { size: 435, framed: false },
  /** Adventure's stage row and Drop Info: ~48 CSS px inside a slot-frame frame. */
  row: { size: 48, framed: false },
} as const satisfies Record<string, AvatarKind>;

/** Every monster avatar size the bake paints. */
export const MONSTER_AVATAR_KINDS: readonly AvatarKind[] = Object.values(MONSTER_KINDS);

const MONSTER_KIND_NAMES = new Set(MONSTER_AVATAR_KINDS.map(kindName));

/** The monster's avatar of this kind, or null (logged) when it is not baked. */
export function bakedMonsterAvatarUrl(monsterId: string, kind: AvatarKind): string | null {
  const name = kindName(kind);
  if (!isMonsterAvatar(monsterId)) return missing(`monster avatar for ${monsterId || "(no id)"}`);
  if (!MONSTER_KIND_NAMES.has(name)) return missing(`monster avatar kind ${name} (${monsterId})`);
  return url(`monsters/${monsterId}/${name}`);
}

/**
 * What a hero TILE (the hero bars, Sacrifice, Collection) masks into its frame
 * for a character with no head avatar: a monster's own baked head, the file
 * BattlePrep's roster already draws for one, else the portrait. Only a test
 * account holds monsters (the dev seed fields every character that can be
 * drawn); without this their tiles were a letter on an aura (the audit,
 * 2026-10-12).
 */
export function tilePortraitUrl(heroId: string): string | null {
  return isMonsterAvatar(heroId) ? bakedMonsterAvatarUrl(heroId, MONSTER_KINDS.teamSelect) : portraitOf(heroId);
}

/** Every file the bake must produce, by path under BAKED_DIR (no extension). */
export function bakedPaths(heroIds: readonly string[]): string[] {
  return heroIds.filter(isBaked).flatMap((id) => [
    ...AVATAR_KINDS.map((k) => `avatars/${id}/${kindName(k)}`),
    `bodies/${id}`,
    `platforms/${id}`,
  ]);
}
