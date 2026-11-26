/**
 * The HEROES screen's metrics and its rules, carried over from HeroesScene.js.
 *
 * THE TAB COLUMN IS A DRAW-ORDER TRICK. Each tab's frame is 210px wide but
 * only 150 of it is meant to be seen: the skill panel is drawn after the tabs
 * and its own fill covers each tab's right ~60px, so the column and the panel
 * read as one continuous surface. Sizing each tab to its visible width instead
 * left every one with its own right border butting against the panel. The
 * 58px spacing (not the 64px height) is deliberate too: the tabs' dark
 * interiors blend while both gold lines survive as a ~2px seam.
 *
 * SIX TABS, THREE OF THEM ACTIONS. INFO, SKILL and DEFENSE switch the panel's
 * content and take the lit frame. COLLECTION opens a modal, EQUIPMENT leaves
 * for another screen, and FAVORITE acts on the selected hero — none of those
 * three is ever the active tab, because a sixth lit frame would read as two
 * tabs alight at once. FAVORITE carries its state in its LABEL instead.
 */
import type { HeroEntry } from "./heroEntries";
import { GEAR_TILE_SIZE, GEAR_TILE_SPACING, RARITY_RANK } from "./shared.js";

export const HOME = { x: 1548, y: 56, size: 58 };
export const RENDER = { x: 500, y: 160, h: 440 };
export const SKILL_PANEL = { x: 900, y: 140, w: 640, h: 470 };

export const TABS = {
  x: 754, frameW: 210, visibleW: 150, h: 64,
  ys: [140, 198, 256, 314, 372, 430],
  labels: ["INFO", "SKILL", "COLLECTION", "EQUIPMENT", "DEFENSE", "FAVORITE"],
};
export const TAB_CHEVRON = { w: 14, aspect: 164 / 122, gap: 4 };
/**
 * Bridges the panel's rounded top-left corner to the first tab's own top
 * border. Its colour is NOT raw GOLD: every gold line in this kit displays as
 * 0xaa732c, because the frame art is not neutral grey and tinting it GOLD
 * compounds two colour casts. A plain fill has no texture to tint, so it takes
 * the already-tinted value or reads as a brighter patch. 2px, not 1: a single
 * pixel on an antialiased curve renders with partial coverage.
 */
export const TAB_BRIDGE = { x: 901, y: 144, w: 15, h: 2, color: "#aa732c" };

export const SPELLS = {
  xs: [978, 978 + GEAR_TILE_SPACING, 978 + 2 * GEAR_TILE_SPACING],
  y: 160, size: GEAR_TILE_SIZE,
  nameX: 932, nameY: 342, nameCap: 22, descX: 932, descY: 384,
};

/**
 * The DEFENSE tab: the player's PRIVATE team for the offline Arena (live 1v1
 * ranked picks its team separately, and the guild war has its own in My
 * Guild). One centred title near the panel's top edge and the four slots
 * centred in what is left below it — the same gap above the row as under it.
 * No explanation and no hint: the title says what the tab is for.
 */
const DEFENSE_TITLE_Y = SKILL_PANEL.y + 40;
const DEFENSE_TITLE_CAP = 20;
const DEFENSE_SLOT = GEAR_TILE_SIZE;
/** Where the title's glyphs end: its middle plus half a cap-sized line. */
const DEFENSE_TITLE_BOTTOM = DEFENSE_TITLE_Y + DEFENSE_TITLE_CAP / 2;
export const DEFENSE_PANEL = {
  titleX: SKILL_PANEL.x + SKILL_PANEL.w / 2, titleY: DEFENSE_TITLE_Y, titleCap: DEFENSE_TITLE_CAP,
  slotsY: Math.round((DEFENSE_TITLE_BOTTOM + SKILL_PANEL.y + SKILL_PANEL.h) / 2 - DEFENSE_SLOT / 2),
  slotSize: DEFENSE_SLOT, slotGap: 12,
};
export const DEFENSE_MAX = 4;

/** The DEFENSE tab's one line: what to do and how far along it is. */
export function defenseTitle(count: number): string {
  return `SELECT DEFENSE TEAM ${count}/${DEFENSE_MAX}`;
}

export const COLLECTION_WINDOW = { x: 286, y: 90, w: 1100, h: 760 };
export const COLLECTION_HEADER = { titleY: 145, countY: 178 };
export const COLLECTION_BACK = { x: 1288, y: 128, size: 52 };
/**
 * One page is one element; there is no "ALL". Every element has a button and a
 * page, each with its medallion (light and dark too since 2026-11-12).
 */
export const COLLECTION_FILTER = {
  y: 236, size: 96, spacing: 108,
  order: ["fire", "water", "wind", "earth", "ice", "lightning", "light", "dark"],
};
export const COLLECTION_GRID = {
  y: 370, cols: 7, rows: 3, size: GEAR_TILE_SIZE, spacing: GEAR_TILE_SPACING,
};

/** The hero-detail quick-preview, a modal inside Collection's own modal. */
export const DETAIL_WINDOW = { x: 456, y: 190, w: 760, h: 560 };
export const DETAIL = {
  back: { x: DETAIL_WINDOW.x + DETAIL_WINDOW.w - 40 - 58, y: DETAIL_WINDOW.y + 38, size: 58 },
  nameX: DETAIL_WINDOW.x + 60, nameY: DETAIL_WINDOW.y + 40, nameCap: 32,
  rarityY: DETAIL_WINDOW.y + 96, rarityCap: 16,
  chipY: DETAIL_WINDOW.y + 140, chipH: 38,
  chip1X: DETAIL_WINDOW.x + 60, chip1W: 134,
  chip2X: DETAIL_WINDOW.x + 210, chip2W: 122,
  spellsHeadingY: DETAIL_WINDOW.y + 230,
  spellsY: DETAIL_WINDOW.y + 270,
};

/** Which tabs switch the panel's content; the rest are actions. */
export const CONTENT_TABS = ["info", "skill", "defense"] as const;
export type HeroTab = (typeof CONTENT_TABS)[number];

export function isContentTab(key: string): key is HeroTab {
  return (CONTENT_TABS as readonly string[]).includes(key);
}

/** FAVORITE is the one tab whose label reports state rather than naming itself. */
export function tabLabel(key: string, fallback: string, selectedIsFavorite: boolean): string {
  if (key !== "favorite") return fallback;
  return selectedIsFavorite ? "FAVORITED" : "FAVORITE";
}

export interface SpellTier {
  requiredLevel: number;
  goldCost: number;
}

export type SlotState =
  | { kind: "unlocked" }
  | { kind: "next"; tier: SpellTier; eligible: boolean; label: string; blocked: boolean; reason: string | null }
  | { kind: "locked"; reason: string };

/**
 * What one spell slot is, and — for the one slot that can be bought next —
 * whether it can be and why not.
 *
 * Only the slot RIGHT AFTER the last unlocked one has a tier that applies:
 * the engine's own rule is `tiers[unlockedSpells - 1]`. Eligibility is worked
 * out from data the screen already has (the tier table, the hero's level, the
 * account's gold — all server-sourced), never from a round-trip, and the
 * reason an ineligible slot cannot be bought is SHOWN rather than left as an
 * inert tile.
 */
export function slotState(params: {
  index: number;
  unlockedSpells: number;
  tiers: readonly SpellTier[];
  heroLevel: number;
  gold: number;
  busy: boolean;
  /**
   * How many spells this hero has at all (HeroEntry.maxSpells). Required: a
   * slot past it has nothing to unlock, and the server refuses it
   * (ALL_SPELLS_UNLOCKED) - the phone screen drew three slots for a hero of
   * two and offered the third (found 2026-10-19).
   */
  maxSpells: number;
}): SlotState {
  const { index, unlockedSpells, tiers, heroLevel, gold, busy, maxSpells } = params;
  if (index < unlockedSpells) return { kind: "unlocked" };
  if (index >= maxSpells) return { kind: "locked", reason: `This hero has ${maxSpells} spell${maxSpells === 1 ? "" : "s"}` };
  const tier = index === unlockedSpells ? tiers[unlockedSpells - 1] : undefined;
  if (!tier) return { kind: "locked", reason: `Unlock spell ${index} first` };
  const canLevel = heroLevel >= tier.requiredLevel;
  const canAfford = gold >= tier.goldCost;
  const eligible = canLevel && canAfford;
  let label: string;
  if (busy) label = "…";
  else if (!canLevel) label = `Need Lv.${tier.requiredLevel}`;
  else if (!canAfford) label = `Need ${tier.goldCost}g (have ${gold})`;
  else label = `Lv.${tier.requiredLevel} · ${tier.goldCost}g`;
  // The tooltip of a locked slot (lockHint.ts): the same order as the label.
  const reason = !canLevel
    ? `The hero needs level ${tier.requiredLevel} (now ${heroLevel})`
    : !canAfford
      ? `Needs ${tier.goldCost.toLocaleString("en-US")} gold (you have ${gold.toLocaleString("en-US")})`
      : null;
  return { kind: "next", tier, eligible, label, blocked: !eligible, reason };
}

/**
 * Whether `hero` can unlock its next spell right now: there is one left for
 * it (`maxSpells`, which the server caps the same way) and its tier's level
 * and price are met - `slotState`'s own answer for that slot. The tutorial's
 * skill step points only at such a hero and such a slot, so it never leads
 * to an unlock the server refuses.
 */
export function canUnlockNextSpell(
  hero: { unlockedSpells: number; maxSpells: number; level: number },
  tiers: readonly SpellTier[],
  gold: number,
): boolean {
  const state = slotState({
    index: hero.unlockedSpells, unlockedSpells: hero.unlockedSpells, tiers, heroLevel: hero.level, gold, busy: false,
    maxSpells: hero.maxSpells,
  });
  return state.kind === "next" && state.eligible;
}

/**
 * The defense team after toggling one hero: already in it comes out, not in it
 * goes in — unless the team is full, which is a silent no-op rather than
 * evicting somebody. The FULL resulting list goes to the server, never a
 * delta, mirroring how the active team has always worked.
 */
export function toggleDefense(team: readonly string[], instanceId: string): string[] | null {
  if (team.includes(instanceId)) return team.filter((id) => id !== instanceId);
  if (team.length >= DEFENSE_MAX) return null;
  return [...team, instanceId];
}

/**
 * The collection's catalog: ONE entry per distinct hero, keeping the highest
 * level copy. A collection answers "do you have this hero", not "how many
 * copies" — and the best copy is the reasonable one to show.
 */
export function collectionCatalog(heroes: readonly HeroEntry[]): HeroEntry[] {
  const byHeroId = new Map<string, HeroEntry>();
  for (const h of heroes) {
    const seen = byHeroId.get(h.heroId);
    if (!seen || h.level > seen.level) byHeroId.set(h.heroId, h);
  }
  return [...byHeroId.values()];
}

/** One element's page, rarity descending, ties broken by catalog order. */
export function collectionForElement(
  catalog: readonly HeroEntry[],
  element: string,
): HeroEntry[] {
  return catalog
    .filter((h) => h.element === element)
    .map((hero, i) => ({ hero, i }))
    .sort((a, b) =>
      ((RARITY_RANK as Record<string, number>)[a.hero.rarity] ?? 5)
      - ((RARITY_RANK as Record<string, number>)[b.hero.rarity] ?? 5)
      || a.i - b.i)
    .map((e) => e.hero);
}

/**
 * Every hero a player can collect, by element: whatever a scroll can return
 * (the summon pool, every tier). Takes the pool and the templates as
 * arguments so a test can hand it made-up ones; Collection passes the live
 * SUMMON_POOL.
 */
export function collectibleByElement(
  pool: Readonly<Record<string, readonly string[]>>,
  templates: Readonly<Record<string, { element?: string | null }>>,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const ids of Object.values(pool)) {
    for (const id of ids) {
      const el = templates[id]?.element;
      if (!el) continue;
      if (!out.has(el)) out.set(el, new Set());
      out.get(el)!.add(id);
    }
  }
  return out;
}

/**
 * How many heroes of `element` the player still lacks: the collectible ones
 * not in their catalog. A hero they own that no scroll returns (a starter)
 * counts as collected and never as missing. Collection draws one mystery tile
 * per missing hero (the developer, 2026-10-11: "how many are missing, not
 * which").
 */
export function missingInElement(
  catalog: readonly HeroEntry[],
  element: string,
  collectible: ReadonlyMap<string, ReadonlySet<string>>,
): number {
  const owned = new Set(catalog.map((h) => h.heroId));
  let n = 0;
  for (const id of collectible.get(element) ?? []) if (!owned.has(id)) n++;
  return n;
}

/** Collected / collectible over the whole collection, owned extras included. */
export function collectionTotals(
  catalog: readonly HeroEntry[],
  collectible: ReadonlyMap<string, ReadonlySet<string>>,
): { owned: number; total: number } {
  const owned = new Set(catalog.map((h) => h.heroId));
  const all = new Set(owned);
  for (const ids of collectible.values()) for (const id of ids) all.add(id);
  return { owned: owned.size, total: all.size };
}
