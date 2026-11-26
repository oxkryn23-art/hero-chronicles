/**
 * Every image the Heroes / Equipment scenes draw, as `{ textureKey: url }`.
 * One list for the wrapper (EquipmentScene.svelte) and the idle-time window
 * preload (windowPreload.ts), so the two can never load different sets.
 */
import { portraitOf, frontOf } from "../heroArt";
import { isBaked, bakedAvatarUrl, bakedBodyUrl } from "../bakedArt";
import { HEROES_BAR } from "./shared.js";
import { itemIconSources } from "../itemIcons";
import type { Element } from "../api";

const KIT_BASE = "/ui/equipment_v3";

/**
 * Every element with an icon: the round medallions (web/public/elements/),
 * all eight since 2026-11-12 - the developer's light and dark orbs, and every
 * orb in his new frame (tools/elements/make_icons.py writes them all; the
 * old silver-framed six are at d282f8e6). The framed set of 2026-10-10 is
 * still parked in tools/vfx/parked/elements_framed/.
 */
export const ELEMENTS_USED = ["fire", "water", "wind", "earth", "ice", "lightning", "light", "dark"] as const satisfies readonly Element[];

/**
 * The icons' version: the six old ones were overwritten at the same paths on
 * 2026-11-12, and a browser that has the old file would keep drawing it.
 * Bump it with every re-run of make_icons.py that changes a picture.
 */
export const ELEMENT_ICON_V = 2;

const hasIcon = (element: string | null | undefined): element is string =>
  !!element && (ELEMENTS_USED as readonly string[]).includes(element);

/**
 * The small element icon for a chip, or null for a name that is no element.
 * A url built from the name alone once drew a broken-image glyph on every
 * light or dark hero's chip, when those two had no icon (2026-10-02); a chip
 * with no icon is text alone, centred - the chips still handle that.
 *
 * The 64 px file is NOT the big one reduced: its frame is drawn simpler (no
 * spikes, a flat silver band and gold line), which stays sharp at 24 px.
 */
export function elementIconSmall(element: string | null | undefined): string | null {
  return hasIcon(element) ? `/elements/small/${element}.png?v=${ELEMENT_ICON_V}` : null;
}

/** The 256 px medallion, for anything drawn bigger than a chip; null for a name that is no element. */
export function elementIcon(element: string | null | undefined): string | null {
  return hasIcon(element) ? `/elements/${element}.png?v=${ELEMENT_ICON_V}` : null;
}

/** The kit art, element medallions and item icons: the same for every account. */
export function equipmentStaticSources(): Record<string, string> {
  const sources: Record<string, string> = {
    frame_rect: `${KIT_BASE}/frames/frame_rect.png`,
    frame_rect_fill: `${KIT_BASE}/frames/frame_rect_fill.png`,
    frame_slot: `${KIT_BASE}/frames/frame_slot.png`,
    frame_button: `${KIT_BASE}/frames/frame_button.png`,
    divider: `${KIT_BASE}/frames/divider.png`,
    arrow_back: `${KIT_BASE}/buttons/arrow_back.png`,
    chevron_next: `${KIT_BASE}/buttons/chevron_next.png`,
    chevron_light: `${KIT_BASE}/buttons/chevron_light.png`,
    // A dilated (thickened) version of chevron_light.png — the developer's
    // ask to make it "bolder, in the style of the text next to it"
    // (Cinzel 700). Generated offline from chevron_light.png via a
    // radius-10 alpha dilate (grows the thin stroke outward on every
    // side, ~2.5x the original opaque-pixel density) — chevron_light.png
    // itself is kept, unreferenced, in case a thin variant is wanted again.
    chevron_bold: `${KIT_BASE}/buttons/chevron_bold.png`,
    // ?v=2 — same filename re-shipped with the developer's gold-recolored
    // version; without a cache-bust a browser that already fetched the
    // old (default-color) icon would keep serving it from cache.
    icon_home: `${KIT_BASE}/icons_ui/icon_home.png?v=2`,
    stat_intelligence: `${KIT_BASE}/icons_stats/stat_intelligence.png`,
    stat_health: `${KIT_BASE}/icons_stats/stat_health.png`,
    // _v2 (2026-10-11): cropped tight so they fill their box like the heart and
    // the shield; crit damage is the crit star with the set's own sword
    // across it - the old one hid a tiny dagger in the same star. ?v=2
    // (2026-10-28): the icon pack's own pictures, at the same names.
    stat_crit_rate_v2: `${KIT_BASE}/icons_stats/stat_crit_rate_v2.png?v=2`,
    stat_crit_damage_v2: `${KIT_BASE}/icons_stats/stat_crit_damage_v2.png?v=2`,
    stat_accuracy: `${KIT_BASE}/icons_stats/stat_accuracy.png`,
    stat_defense: `${KIT_BASE}/icons_stats/stat_defense.png`,
    stat_speed: `${KIT_BASE}/icons_stats/stat_speed.png`,
    stat_resistance: `${KIT_BASE}/icons_stats/stat_resistance.png`,
    eq_weapon: `${KIT_BASE}/icons_equipment/eq_weapon.png`,
    eq_armor: `${KIT_BASE}/icons_equipment/eq_armor.png`,
    eq_gloves: `${KIT_BASE}/icons_equipment/eq_gloves.png`,
    eq_ring: `${KIT_BASE}/icons_equipment/eq_ring.png`,
    eq_boots: `${KIT_BASE}/icons_equipment/eq_boots.png`,
    // The kit's own helmet icon — GearSlot is helmet/armor/boots/weapon/
    // gloves/ring (see equipment/equipmentLayout.ts's EQUIP_SLOTS).
    eq_helmet: `${KIT_BASE}/icons_equipment/eq_helmet.png`,
    icon_collection: `${KIT_BASE}/icons_ui/icon_collection.png`,
  };
  for (const el of ELEMENTS_USED) {
    // Two sizes on purpose: the 256px medallion is for Collection's own big
    // filter tiles, the 64px one for the small chips. A 256->24px WebGL
    // downscale has no mipmaps, which is exactly the "dotted / low quality"
    // ring the developer flagged; a pre-scaled source removes it.
    sources[`element_${el}`] = elementIcon(el)!;
    sources[`element_sm_${el}`] = elementIconSmall(el)!;
  }
  // Every item icon in the catalog, regardless of what is owned today.
  Object.assign(sources, itemIconSources());
  return sources;
}

/** How many of the account's heroes get their bar tile loaded ahead: the
 *  Heroes bar's first page and the one after it. */
const PRELOAD_TILES = HEROES_BAR.tileCount * 2;

/**
 * What Heroes opens on, by URL only, for the village to load while it idles.
 *
 * A hero with baked pictures (bakedArt.ts): its BAKED bar tile, for the first
 * two pages of the bar, and the first hero's baked body - not its base's head,
 * mask or front, which nothing draws any more. Every baked body is ~1 MB, so
 * the rest load when they are shown. Anyone else: their portrait and front.
 */
export function heroArtUrls(heroIds: string[]): string[] {
  const urls = new Set<string>();
  heroIds.forEach((id, i) => {
    if (isBaked(id)) {
      const tile = i < PRELOAD_TILES ? bakedAvatarUrl(id, { size: HEROES_BAR.tileSize, framed: true }) : null;
      const body = i === 0 ? bakedBodyUrl(id) : null;
      if (tile) urls.add(tile);
      if (body) urls.add(body);
      return;
    }
    const p = portraitOf(id);
    const f = frontOf(id);
    if (p) urls.add(p);
    if (f) urls.add(f);
  });
  return [...urls];
}
