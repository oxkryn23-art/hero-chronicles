import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";
import { isMonsterAvatar } from "./monsterArt";

/**
 * Hero art registry — every hero has TWO forms (art ships later):
 *  - **portrait**: a 2D card image (roster, team slots, UI),
 *  - **character**: a full-body in-game sprite/atlas, animated via **Phaser** later.
 *
 * Both `null` for now → callers fall back to the SVG `Sprite.svelte`. To add art,
 * drop files in `web/public/heroes/{portraits,characters}/` and fill the paths here
 * (keyed by `heroId`). The Phaser battle/character view will read `characterOf()`.
 */

export interface HeroArt {
  /** 2D portrait image URL (under /heroes/portraits/…), or null = SVG fallback.
   *  Read it through portraitOf: a hero with a head avatar has no portrait. */
  portrait: string | null;
  /** Full-body character sprite/atlas URL (under /heroes/characters/…) = 3D BACK (combat), or null. */
  character: string | null;
  /** 3D FRONT full-body URL (under /heroes/fronts/…) — used in the Equipment preview, or null. */
  front: string | null;
}

/**
 * heroId → { portrait (2D .jpg), character (3D back .png), front (3D front .png) }.
 *
 * Roster unification, Phase 2 (2026-08-28): knight/cleric/rogue/mage (Aqua/
 * Zephyr/Cinder/Thorus) and goblin/orc/shaman/ogre — the 4 legacy starter
 * heroes and their matching monster set — were pruned from here along with
 * their HeroTemplate in config.ts. Unlike heroAnims.ts's HERO_SHEETS.knight
 * (kept deliberately — see that file's own comment), these are plain static
 * portrait/character/front PNGs with no unique Sprite-Lab-testing value of
 * their own, and no live code path can ever invoke them with these ids again
 * (none of the 8 is summonable/ownable/fieldable any more). The actual image
 * files are untouched on disk (never delete, only stop referencing) — adding
 * a line back here is all it'd take to re-enable them.
 */
const ART_IDS = [
  "skeleton", "gargoyle", "witch", "deathknight",
  // Sprite-Lab-only content — classless "role" templates in config.ts (not in
  // any dungeon/summon pool yet), but generated the same way
  // as every other HERO_SHEETS character (tools/make_avatars.py) so they're
  // ready the moment they're wired in.
  "flena", "memfis", "lena", "ryass", "zombie", "grayet", "dagerna",
  // Batch added 2026-09-06. gravedigger is the front-only monster of the six;
  // the rest are 2-view playable heroes.
  "gravedigger", "hanca", "longbo", "mesna", "mohan", "feekin",
  // Added 2026-10-08: banshee, a front-only monster like gravedigger.
  "banshee",
  // Added 2026-10-08: bonegolem, a front-only monster like gravedigger.
  "bonegolem",
  // Added 2026-10-09: lich, the graveyard's boss, front-only like the others.
  "lich",
];

/**
 * Elemental variants borrow their portrait and full-body art the same way they
 * borrow their sheets (heroAnims.ts `sheetsFrom`) — derived from the same
 * single declaration, so a variant never needs a copied .jpg under a second
 * filename.
 *
 * Deliberately reversible: the point of shipping variants with shared art is
 * to find out whether it reads as a variant or as a bug. If one earns its own
 * portrait, drop the files in and give it a row in ART_IDS instead.
 */
const ART_ALIAS: Record<string, string> = Object.fromEntries(
  ELEMENTAL_VARIANTS.map((v) => [v.id, v.base]),
);
/** heroIds that have a 3D front render (enemies have only back). */
// Ids that ship a dedicated FULL-BODY FRONT render (`/heroes/fronts/<id>.png`),
// used by the Summon reveal and the Equipment preview. Empty on purpose right
// now: the only three ids that ever had one (ceina/grov/magmar) were orphaned
// placeholder art — no HeroTemplate, no sheet, unreachable by any live code
// path — and were moved out of public/ to web/_legacy_prerepack/heroes/fronts/
// alongside the retired roster's art. Nothing broke, because no LIVE hero was
// ever in this set: every real hero already resolves through frontOf()'s own
// `?? characterOf() ?? portraitOf()` fallback chain (HeroArt.svelte). The
// mechanism stays wired — add an id here the moment a real front render lands.
//
// FILLED AGAIN FROM 2026-10-01 with the FULL-BODY RENDERS beside the head
// avatars (tools/blender/render_avatar.py --full-body): the avatar's own pose,
// front on, 1216x1152 (wide enough for grayet's staff and lena's book), the
// top of the HEAD 20% down and the soles 4% up from the bottom, the feet on the
// centre line - the same for every hero, so a screen can stand any of them on
// the same spot at the same size. The head is the HeadTop_End bone, not the
// highest pixel: the room above it is for what reaches higher - grayet's staff,
// lena's raised hand - which framed by the highest pixel made them a fifth
// smaller than everyone else. Each ships a recolour mask
// from the same render (frontMaskOf), which is what gives a variant its body.
const FRONT_IDS = new Set<string>([
  "dagerna", "feekin", "flena", "grayet", "hanca", "lena", "longbo", "memfis", "mesna", "mohan", "ryass",
]);
/** Where every front stands its figure, as fractions of the canvas: the top of the head, the soles. */
export const FRONT_FIGURE = { head: 0.2, feet: 0.96, width: 1216, height: 1152 } as const;

/**
 * Where to put a front in a box that was laid out for a figure filling it from
 * 4% to 96% of its height: the BODY - head to soles - takes that span, and the
 * picture is taller than the box by the room above the head, which it spends
 * upwards. Returns the picture's top and height in the box's own units.
 */
export function frontInBox(boxTop: number, boxH: number): { top: number; height: number } {
  const height = (boxH * 0.92) / (FRONT_FIGURE.feet - FRONT_FIGURE.head);
  return { top: boxTop + boxH * 0.04 - FRONT_FIGURE.head * height, height };
}
/**
 * How tall the summon platform stands a front's BODY (head line to soles), in
 * its stage pixels: SummonRitualScene.js's FRONT_HEIGHT_PX, which that scene
 * works out from its own HERO_HEIGHT_PX. Written here too because the scene
 * cannot be imported without Phaser; heroFronts.test.ts holds the two equal.
 */
export const PLATFORM_BODY_PX = 176;

/** The revision of the fronts, sent as ?v=N on the art and its mask together. */
const FRONT_REV = 3;
export const heroArt: Record<string, HeroArt> = Object.fromEntries(
  [...ART_IDS, ...Object.keys(ART_ALIAS)].map((id) => {
    const art = ART_ALIAS[id] ?? id;
    return [id, {
      portrait: `/heroes/portraits/${art}.jpg`,
      character: `/heroes/characters/${art}.png`,
      front: FRONT_IDS.has(art) ? `/heroes/fronts/${art}.png?v=${FRONT_REV}` : null,
    }];
  }),
);

/**
 * The portrait, for a character that has no head avatar - and since
 * 2026-10-03 nobody in ART_IDS is such a character.
 *
 * A HERO WITH A HEAD AVATAR HAS NO PORTRAIT, since 2026-09-30. Every screen
 * draws the avatar (avatarOf), and while one is still being painted the tile
 * shows an empty frame on its element's aura, never the old .jpg: that was a
 * crop of the sprite sheet, a variant's being its base's, uncoloured. The
 * eleven files were deleted with this, so a caller that asks gets null and
 * draws nothing rather than a broken image.
 *
 * NOR DOES A MONSTER, since 2026-10-03: the six have head avatars of their own
 * (monsterArt.ts, baked through bakedArt.ts's bakedMonsterAvatarUrl), and
 * their six .jpg crops were parked in web/_legacy_prerepack/heroes/portraits/.
 */
export function portraitOf(heroId: string): string | null {
  if (maskedAvatarArt(heroId) || isMonsterAvatar(heroId)) return null;
  return heroArt[heroId]?.portrait ?? null;
}
export function characterOf(heroId: string): string | null {
  return heroArt[heroId]?.character ?? null;
}
export function frontOf(heroId: string): string | null {
  return heroArt[heroId]?.front ?? null;
}
/** The recolour mask beside the full-body render, from the same render. */
export function frontMaskOf(heroId: string): string | null {
  const art = ART_ALIAS[heroId] ?? heroId;
  return FRONT_IDS.has(art) ? `/heroes/fronts/${art}_mask.png?v=${FRONT_REV}` : null;
}

/**
 * Bases whose avatar SHIPS A RECOLOUR MASK beside the head, as
 * `<art>.png` and `<art>_mask.png`.
 *
 * THE SOURCE IS render_avatar.py's `--mask`, as of 2026-09-25. It was a crop
 * out of the packed sheet (tools/make_head_avatars.py), and the swap is the one
 * this comment predicted: the pair lands under the same two names and nothing
 * here or in the painter moved. What it bought is the picture - a sheet crop is
 * taken from the view its frame was rendered from, so flena's was a
 * three-quarter-from-behind looking down and away at a 5x upscale, while the
 * render looks out of the tile and is native 512.
 *
 * WHY THIS IS A SET AND NOT EVERY BASE. One character at a time: the point of a
 * pilot is to look at one in the UI before eleven of them exist. A base named
 * here gives an avatar to ITSELF AND TO EVERY ONE OF ITS VARIANTS, derived from
 * ELEMENTAL_VARIANTS exactly as ART_ALIAS derives the portrait; a base not named
 * here is untouched and still shows the portrait.
 *
 * MESNA JOINED ON 2026-09-25: he already HAD a head render - the pilot, on
 * embersna alone, through a one-entry AVATAR_ART table that went away on
 * 2026-09-30 once every base was here - and what he gained is the mask beside it, so his eight stop sharing one face
 * under eight backdrops. His framing is the one that still shipped that day,
 * defaults throughout, with --center-face added; flena's is her own.
 *
 * DAGERNA JOINED ON 2026-09-28, the first of the other nine bases. Her mask is
 * the one render_avatar.py reads out of her config's `mask_blend`; her light is
 * courtyard at 0.35 with flat 0.8, and six of her rows carry window
 * [0.05, 0.60] - both to keep the top of her hair off fire's yellow end. Her
 * rows' floor 1.00 is what brings her hair to the chroma everyone else's has;
 * the reasons are in src/game/variants.ts. Where her mask is painted
 * and folded is in her config's `_note_mask`.
 *
 * FEEKIN JOINED ON 2026-09-28, the frame the nine were rendered in on that day
 * (f113, auto-roll, courtyard, flat 0.8) with the developer's 2D overlay on his
 * mask - hair, eyes and the full beard, `feekin_mask_edit.png`.
 *
 * LONGBO, LENA, MEMFIS, HANCA, GRAYET AND MOHAN JOINED ON 2026-09-29, in the
 * frames the nine were rendered in on 2026-09-28 (the arguments are in
 * their configs' notes), with the light on their skin smoothed
 * from their configs. MOHAN IS PROVISIONAL: his framing still shows a grey
 * scalp at the crown and hair across his face, and is expected to be redone.
 * RYASS JOINED ON 2026-09-30, the last base on the portrait: rendered from his
 * own avatar .blend at a camera 25 degrees round (tools/blender/configs/
 * ryass_avatar.json), with the glasses, hair-tip and ombre entries in
 * heroAvatarLook.ts. Every base with sheets has a head avatar now.
 *
 * WHAT THE MASK BUYS. Without one the head can only get a different backdrop:
 * `mesna.png` is one render and embersna's fire is painted behind it, not on it.
 * With one, heroAvatarAura.ts draws the head through `rampFor(id)` - the same
 * call the battle makes - so a variant's avatar carries the variant's own
 * colour, its own palette included. That is the whole reason this path exists.
 */
export const HEAD_MASK_ART = new Set<string>([
  "flena", "mesna", "dagerna", "feekin",
  "longbo", "lena", "memfis", "hanca", "grayet", "mohan", "ryass",
]);

/** Variant id -> its base, for the bases in HEAD_MASK_ART and nobody else. */
const MASKED_AVATAR_ALIAS: Record<string, string> = Object.fromEntries(
  ELEMENTAL_VARIANTS.filter((v) => HEAD_MASK_ART.has(v.base)).map((v) => [v.id, v.base]),
);

/** The art id behind this hero's cut avatar pair, or null if it has none. */
function maskedAvatarArt(heroId: string): string | null {
  if (HEAD_MASK_ART.has(heroId)) return heroId;
  return MASKED_AVATAR_ALIAS[heroId] ?? null;
}

/**
 * THE REVISION of an avatar pair, sent as `?v=N` on both files.
 *
 * A pair is re-rendered at the SAME path - `<art>.png` and `<art>_mask.png` -
 * and a browser that has the old bytes keeps serving them, so a re-render that
 * changed the look shows the old look until a hard refresh. Bump the number
 * whenever a pair is re-installed. An art with no entry keeps the plain URL it
 * always had.
 *
 * 2026-09-28: all three re-rendered - dagerna with her mask overlay and colour
 * retouch, flena with a re-folded hair mask, all three with `avatar_specular`
 * from their configs. dagerna again the same evening, rev 3: overlay v2 (the
 * forehead stroke narrowed), the retouch at grow 1 / feather 0.6 / grain 4x,
 * and six more marks on her nose. 2026-09-29, rev 4: `avatar_skin_smooth` and
 * `avatar_skin_tone` from her config - the planes of light on her faceted face
 * smoothed, her skin lifted and warmed (tools/blender/skin_smooth.py).
 * flena 3, mesna 3 and feekin 2 the same day: `avatar_skin_smooth` alone, no
 * tone - feekin's first entry, his pair having shipped at the plain URL.
 *
 * 2026-09-30: all ten, one revision up (the six that shipped at the plain URL
 * take 2), for their MASKS: every one was re-painted - hair edges, strands, and
 * the irises, which on six heroes were painted as skin and never took a colour.
 * The colour renders are the same files; the revision covers the pair.
 * ryass 1 the same day: his first pair. Nothing was ever served at its URL, so
 * the number buys nothing yet - it is there so the next re-render has one to bump.
 */
export const AVATAR_REV: Readonly<Record<string, number>> = {
  dagerna: 5, flena: 4, mesna: 4, feekin: 3, longbo: 2, lena: 2, memfis: 2, hanca: 2, grayet: 2, mohan: 2, ryass: 1,
};
const rev = (art: string): string => (AVATAR_REV[art] ? `?v=${AVATAR_REV[art]}` : "");

/** The head-avatar image for this hero, or null to keep the portrait. */
export function avatarOf(heroId: string): string | null {
  const art = maskedAvatarArt(heroId);
  return art ? `/heroes/avatars/${art}.png${rev(art)}` : null;
}

/**
 * The recolour mask beside that head, or null when the head has none.
 *
 * Null is not a degraded mode: it is what every avatar had before this existed,
 * and the painter draws such a head byte for byte as it did.
 */
export function avatarMaskOf(heroId: string): string | null {
  const art = maskedAvatarArt(heroId);
  return art ? `/heroes/avatars/${art}_mask.png${rev(art)}` : null;
}
