import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";

/**
 * SPRITE LAB CATALOGS — what can be placed on a hero slot and an enemy slot.
 *
 * Extracted from SpriteLab.svelte on 2026-09-03, and reshaped while moving:
 * one of the two lists was a hand-typed copy of the roster, the other is a
 * genuine choice. They are not the same kind of thing and no longer look
 * like it.
 *
 * WHY A SLOT CAN REFUSE A CHARACTER — the scene picks a view by slot side
 * (see loadIntoSlot/loadAnimatedSprite): hero slots want "back" ("ne" for a
 * directional character), enemy slots want "front" ("se"). A front-only
 * monster genuinely has no back view, so it cannot stand on a hero slot at
 * all — that is a real capability, not a preference, which is why it is a
 * CONDITION in the derivation below rather than an exception list.
 *
 * No import here may pull Phaser in (see combat/deathTiming.ts's comment).
 */
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { HERO_SHEETS, animsOf, viewsOf, isDirectional } from "./heroAnims";
import type { ViewName } from "./heroAnims";

/**
 * `kind`/`file` are OPTIONAL and, today, unused by every entry.
 *
 * They used to be required, which forced every row to carry a path like
 * "/heroes3d/lena.glb". Checked on disk 2026-09-03: of the 19 rows, 17
 * pointed at a file that does not exist (heroes3d holds only aqua/firys/
 * menfis, enemies3d only gargoyle/witch/wolf) — the rows' own comment
 * already admitted they were "inert placeholders the type still requires",
 * because loadIntoSlot()'s HERO_SHEETS branch wins before either the "glb"
 * or the "plane" branch is reached, and every catalog character is
 * sheet-backed. Requiring a field nobody reads produced 17 lies; making it
 * optional lets a future real GLB entry set it and everyone else omit it.
 */
export type CatalogEntry = { id: string; label: string; kind?: "glb" | "plane"; file?: string };

export type SlotSide = "hero" | "enemy";

/** The view a given slot side renders — the scene's own convention. */
export const viewForSlot = (id: string, side: SlotSide): ViewName =>
  isDirectional(id)
    ? (side === "hero" ? "ne" : "se")
    : (side === "hero" ? "back" : "front");

/**
 * Can this character actually be drawn on that slot side? Requires sprite
 * coverage AND the view that side asks for. A front-only monster returns
 * false for "hero" — it has no back view to show.
 */
export function canRenderOn(id: string, side: SlotSide): boolean {
  if (!HERO_SHEETS[id]) return false;
  const anims = animsOf(id);
  if (!anims.length) return false;
  const want = viewForSlot(id, side);
  return anims.every((a) => viewsOf(id, a).includes(want));
}

const templateName = (id: string): string => DEFAULT_CONFIG.heroes[id]?.name ?? id;

/**
 * ENEMY SLOT — DERIVED from the roster (developer's call, 2026-09-03): "a
 * template that exists and can't be put in front of the player has no
 * reason to; if one ever does, that's an exception worth a comment, not a
 * hand-typed list that quietly drifts."
 *
 * The filter is the capability above, not a curated list — so a new monster
 * appears here the moment it has a template and a front view, and a
 * character that somehow lacks one is left out for a stated reason instead
 * of being silently absent. All 11 live templates qualify today (checked:
 * every one declares "front", flena declares "se").
 *
 * The " (front)"/" (se start)" suffix marks the rows that are the SAME
 * character as a hero-slot row, so the two are distinguishable in the
 * picker; a front-only monster has no hero row to be confused with and gets
 * a plain label.
 */
export const ENEMY_CATALOG: CatalogEntry[] = Object.keys(DEFAULT_CONFIG.heroes)
  .filter((id) => canRenderOn(id, "enemy"))
  .map((id) => ({
    id,
    label: canRenderOn(id, "hero")
      ? `${templateName(id)}${isDirectional(id) ? " (se start)" : " (front)"}`
      : templateName(id),
  }));

/**
 * HERO SLOT — a CHOICE, deliberately still hand-listed.
 *
 * It is NOT "everyone who can stand on a hero slot": which characters are
 * worth previewing as allies in a dev tool is a judgement about the tool,
 * not a fact about the character, so it does not belong in a derivation.
 * characterCompleteness.test.ts holds it to the one thing that IS a fact —
 * every id here must actually be renderable on a hero slot (a real template
 * with a back/"ne" view) — and to having no orphans.
 *
 * Today it happens to equal the full set of hero-capable characters. That
 * is a coincidence of the current roster, not the rule: dropping one from
 * this list is a legitimate edit, adding one that has no back view is not.
 */
const HERO_SLOT_IDS = [
  // Flena — the only DIRECTIONAL character (ne/nw/se/sw atlases + yaw
  // variants on its spells). loadAnimatedSprite() picks "ne" on the hero row.
  "flena",
  // memfis — sword+shield knight, plain 2-view (back/front).
  "memfis",
  // Lena — cleric with a book.
  "lena",
  // Ryass — blue-haired caster.
  "ryass",
  // Grayet — ranged mage with a crystal-topped staff.
  "grayet",
  // Dagerna — dagger rogue.
  "dagerna",
  // Batch added 2026-09-06 — the 2-view members of that batch. gravedigger is
  // deliberately absent: he is front-only (a monster), so he has no back view
  // to stand on a hero slot with, and ENEMY_CATALOG already picks him up.
  "hanca",
  "longbo",
  "mesna",
  "mohan",
  "feekin",
  // Every ELEMENTAL VARIANT gets its own entry. The slot is for picking a
  // CHARACTER, not a sprite, and seeing a variant beside its base is exactly
  // how the shared-art question gets answered. A variant can always render
  // wherever its base can, since it draws the same sheets.
  ...ELEMENTAL_VARIANTS.map((v) => v.id),
];

export const HERO_CATALOG: CatalogEntry[] = HERO_SLOT_IDS.map((id) => ({
  id,
  label: templateName(id),
}));
