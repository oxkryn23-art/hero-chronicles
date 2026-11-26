/**
 * The PC layout's Heroes window (PcHeroes.svelte; the developer's pick of
 * 2026-10-16, redrawn in the style of the Guild Hall on 2026-10-31): three
 * columns in one window - the roster with its search | the hero, the Heroes
 * tabs, the stats and the spells | the paperdoll and the bag - beside the PC
 * HUD (ui/Stage.svelte `area`).
 *
 * Coordinates are relative to the WINDOW, as the kit's other windows' are.
 * Everything here is geometry or a pure choice over the account's own entries
 * (heroEntries.ts). What the window DOES - equip, unequip, sell, a spell
 * unlock, the defense team, a favourite - is the same call the old Heroes and
 * Equipment screens make.
 */
import { gearFitsClass, type GearSlot } from "../../../../src/game/types";
import { STAT_ROWS, type StatDef } from "./equipmentLayout";
import { gearContribution, contributionDiff } from "./gearSelectorLayout";
import { equipRefusal, equipErrorText } from "./equipFit";
import type { GearEntry, HeroEntry } from "./heroEntries";

/** The kit's full window (ui/PcWindow.svelte), whose title row ends at 78: every column below runs from 96 to 917. */
export const PCH_WINDOW = { width: 1672, height: 941 };

/** Column A: the search and the rarity filter, then the roster's panel with its arrows in its heading. */
export const TOOLS = { x: 26, y: 96, h: 44, searchW: 250, rarityX: 286, rarityW: 152 };
export const ROSTER_PANEL = { x: 26, y: 152, w: 412, h: 765, headY: 176 };
/** `size` is a kind the bake paints (bakedArt.ts AVATAR_KINDS): another one has no file to show. */
export const ROSTER = { x: 43, y: 206, size: 84, cols: 4, rows: 7, gapX: 14, pitchY: 100 };
export const ROSTER_PAGE = ROSTER.cols * ROSTER.rows;

/**
 * Column B: the hero's facts, the column's whole width. The 2D portrait that
 * stood at their left is gone (the developer, 2026-11-02): the roster's tile
 * shows the hero, and the facts start on the panels' own left edge.
 */
export const HERO = {
  x: 454, w: 720, rarityY: 106, nameY: 128, nameSize: 38,
  metaY: 186, metaH: 36, iconSize: 26,
  lvY: 246, barY: 276,
};
/** FAVORITE is an action, not a page: it stands on the hero's own row, as the mockup's small button does. */
export const FAVORITE = { x: 1034, y: 186, w: 140, h: 36 };
export const PCH_TABS = {
  keys: ["stats", "info", "skill", "defense", "collection"] as const,
  labels: ["STATS", "INFO", "SKILL", "DEFENSE", "COLLECTION"],
  x: 454, y: 306, w: 136, h: 46, gap: 10,
};
export type PcHeroTab = "stats" | "info" | "skill" | "defense";
/** STATS opens two panels; every other tab has their whole room. */
export const PCH_PANEL = { x: 454, y: 362, w: 720, h: 555 };
export const PCH_STATS_BOX = { x: 454, y: 362, w: 720, h: 188 };
export const PCH_SKILLS_BOX = { x: 454, y: 562, w: 720, h: 355 };
/** The unlocked spells' rows, under that panel's heading: four show, more scroll. */
export const PCH_SKILLS = { x: 470, y: 616, w: 688, h: 292, rowH: 64, rowGap: 6, icon: 54, iconX: 2 };
/** valueW: the room the number takes at the column's right end; a weighed piece's change is drawn just before it. */
export const PCH_STATS = { col1: 474, col2: 824, colW: 330, valueW: 70, y: 372, pitch: 42, iconSize: 24 };
/** The SKILL tab: its slots and the card under them, centred in PCH_PANEL (spellSlotX). */
export const PCH_SPELLS = { y: 386, size: 92, gap: 12, textY: 498, textH: 400, textInset: 24 };
export const PCH_DEFENSE = { titleY: 404, slotsY: 446, size: 120, gap: 14 };

/** Column C: the paperdoll's panel and the bag's. */
export const DOLL_PANEL = { x: 1190, y: 96, w: 456, h: 300 };
export const DOLL = { x: 1220, y: 152, size: 90, gapX: 63, rowPitch: 120 };
export const DOLL_ORDER: readonly { slot: GearSlot; icon: string; label: string }[] = [
  { slot: "weapon", icon: "eq_weapon", label: "Weapon" },
  { slot: "helmet", icon: "eq_helmet", label: "Helmet" },
  { slot: "armor", icon: "eq_armor", label: "Armor" },
  { slot: "gloves", icon: "eq_gloves", label: "Gloves" },
  { slot: "ring", icon: "eq_ring", label: "Ring" },
  { slot: "boots", icon: "eq_boots", label: "Boots" },
];
export const BAG_PANEL = { x: 1190, y: 408, w: 456, h: 509 };
/** The heading row holds the INV toggle, the slot filter and the arrows, flush with the tiles' right end. */
export const BAG = { titleY: 431, filterX: 1262, filterY: 414, x: 1206, y: 464, size: 76, cols: 5, gap: 11, rows: 5, pitch: 88, pagerX: 1542, pagerY: 415 };
/** The comparison beside a weighed bag piece: its width, the piece's icon, and its place over the hero's facts, clear of the STATS panel. */
export const TIP = { w: 320, icon: 72, x: 1190 - 320 - 14, y: 100 };

/**
 * The PC Collection window (PcCollection.svelte): smaller than the Heroes
 * window and centred over it, its grid the roster's own tiles. Its coordinates
 * are the design space's: it is a Stage of its own.
 */
export const PCC_WINDOW = { x: 456, y: 186, w: 760, h: 570 };
export const PCC = {
  x: PCC_WINDOW.x + 56, titleCap: 28, countDx: 300, back: 52,
  filterY: PCC_WINDOW.y + 100, filterSize: 60, filterPitch: 72,
  gridY: PCC_WINDOW.y + 186, cols: 7, rows: 3, size: ROSTER.size, gapX: 10, pitchY: 100,
  pagerY: PCC_WINDOW.y + 500,
  perPage: 7 * 3,
};
export function pccTile(k: number): { x: number; y: number } {
  return { x: PCC.x + (k % PCC.cols) * (PCC.size + PCC.gapX), y: PCC.gridY + Math.floor(k / PCC.cols) * PCC.pitchY };
}
/** Pages for this many tiles (owned and missing), never fewer than one. */
export function pccPages(tiles: number): number {
  return Math.max(1, Math.ceil(tiles / PCC.perPage));
}

export function rosterTile(i: number): { x: number; y: number } {
  const k = i % ROSTER_PAGE;
  return { x: ROSTER.x + (k % ROSTER.cols) * (ROSTER.size + ROSTER.gapX), y: ROSTER.y + Math.floor(k / ROSTER.cols) * ROSTER.pitchY };
}
export function dollSlot(i: number): { x: number; y: number } {
  return { x: DOLL.x + (i % 3) * (DOLL.size + DOLL.gapX), y: DOLL.y + Math.floor(i / 3) * DOLL.rowPitch };
}
export function bagTile(i: number): { x: number; y: number } {
  return { x: BAG.x + (i % BAG.cols) * (BAG.size + BAG.gap), y: BAG.y + Math.floor(i / BAG.cols) * BAG.pitch };
}
/** The left edge of spell slot `i` of `count`, the row centred in PCH_PANEL. */
export function spellSlotX(i: number, count: number): number {
  const row = count * PCH_SPELLS.size + Math.max(0, count - 1) * PCH_SPELLS.gap;
  return PCH_PANEL.x + (PCH_PANEL.w - row) / 2 + i * (PCH_SPELLS.size + PCH_SPELLS.gap);
}
export function tabBox(i: number): { x: number; y: number; w: number; h: number } {
  return { x: PCH_TABS.x + i * (PCH_TABS.w + PCH_TABS.gap), y: PCH_TABS.y, w: PCH_TABS.w, h: PCH_TABS.h };
}

const RARITY_RANK: Record<string, number> = { mythical: 0, legendary: 1, epic: 2, rare: 3, common: 4 };

/** The rarities this roster holds, the rarest first: the filter offers nothing that would come up empty. */
export function rosterRarities(heroes: readonly Pick<HeroEntry, "rarity">[]): string[] {
  return [...new Set(heroes.map((h) => h.rarity).filter(Boolean))].sort((a, b) => (RARITY_RANK[a] ?? 9) - (RARITY_RANK[b] ?? 9));
}

/** The roster's own order, kept to the name holding the query (any case) and one rarity, or all. */
export function filterRoster<T extends Pick<HeroEntry, "name" | "rarity">>(heroes: readonly T[], query: string, rarity: string | null): T[] {
  const q = query.trim().toLocaleLowerCase("en");
  return heroes.filter((h) => (!rarity || h.rarity === rarity) && (!q || h.name.toLocaleLowerCase("en").includes(q)));
}

/**
 * The bag beside a hero: every piece this hero's class can wear - in one slot
 * or in all of them - except what this hero has on (that is on the
 * paperdoll). A piece another hero wears stays in: Equip moves it, and the
 * item panel says whose it is (equipFit.ts wornByOther). The order is the
 * old selector's own (shared.js gearForSelector): the highest level first.
 */
export function bagFor(
  gear: readonly GearEntry[],
  hero: Pick<HeroEntry, "heroClass" | "equipped"> | null,
  slot: GearSlot | null,
): GearEntry[] {
  if (!hero) return [];
  const worn = new Set(Object.values(hero.equipped ?? {}).filter(Boolean).map((g) => g!.id));
  return gear
    .filter((g) => !worn.has(g.id) && (!slot || g.slot === slot) && gearFitsClass(g.slot as GearSlot, g.class ?? undefined, hero.heroClass ?? undefined))
    .sort(bagOrder);
}

/** The bag's order: the highest level first, then the rarest, then the most enhanced. */
function bagOrder(a: GearEntry, b: GearEntry): number {
  return (b.requiredLevel ?? 0) - (a.requiredLevel ?? 0)
    || (RARITY_RANK[a.rarity] ?? 9) - (RARITY_RANK[b.rarity] ?? 9)
    || (b.level ?? 0) - (a.level ?? 0);
}

/**
 * INV: every piece the player owns, in one slot or in all of them, whoever
 * wears it and whatever class it is for - in the bag's own order, each with
 * the hero who has it on (null: nobody).
 */
export function inventoryFor<H extends Pick<HeroEntry, "instanceId" | "equipped">>(
  gear: readonly GearEntry[],
  heroes: readonly H[],
  slot: GearSlot | null,
): { gear: GearEntry; wornBy: H | null }[] {
  const wearer = new Map<string, H>();
  for (const h of heroes) for (const g of Object.values(h.equipped ?? {})) if (g) wearer.set(g.id, h);
  return gear
    .filter((g) => !slot || g.slot === slot)
    .sort(bagOrder)
    .map((g) => ({ gear: g, wornBy: wearer.get(g.id) ?? null }));
}

/** A piece dropped on a paperdoll slot goes in only if it is that slot's. */
export function dropsOn(g: Pick<GearEntry, "slot">, slot: string): boolean {
  return g.slot === slot;
}

/**
 * What a piece dragged over a paperdoll slot gets there: in (`ok`), or the
 * reason it does not, shown on the slot as a tooltip - with the padlock when
 * it IS the piece's slot and only the hero's class or level stands in the way
 * (the server's own refusals, equipFit.ts). Never a red error: the drop simply
 * does not happen.
 */
export type DropVerdict = { ok: true } | { ok: false; reason: string; lock: boolean };
export function dropVerdict(
  g: Pick<GearEntry, "slot" | "class" | "requiredLevel">,
  slot: string,
  hero: Pick<HeroEntry, "level" | "heroClass">,
): DropVerdict {
  if (!dropsOn(g, slot)) return { ok: false, reason: `Goes in the ${g.slot.charAt(0).toUpperCase() + g.slot.slice(1)} slot`, lock: false };
  const refusal = equipRefusal(g, hero);
  return refusal ? { ok: false, reason: equipErrorText(refusal, g), lock: true } : { ok: true };
}

export interface CompareRow { def: StatDef; text: string; positive: boolean }

/**
 * What putting `candidate` on in place of `worn` would change, stat by stat,
 * from the hero's own base stats - the old selector's comparison
 * (gearSelectorLayout.ts), for every stat row of the Equipment screen.
 */
export function compareRows(
  baseStats: Record<string, number> | null,
  worn: GearEntry | null,
  candidate: GearEntry | null,
): CompareRow[] {
  if (!baseStats || !candidate) return [];
  const before = gearContribution(baseStats, worn);
  const after = gearContribution(baseStats, candidate);
  const rows: CompareRow[] = [];
  for (const def of STAT_ROWS.flat()) {
    const d = contributionDiff(before?.[def.statKey] ?? null, after?.[def.statKey] ?? null, !!def.pct);
    if (d) rows.push({ def, ...d });
  }
  return rows;
}
