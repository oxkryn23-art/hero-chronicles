/**
 * The UPGRADE building's window: its metrics and its words. Modelled on the
 * Sacrifice Hall (sacrificeLayout.ts): the piece being worked on large on the
 * left, the gear list narrow on the right, two tabs - ENHANCE and RARITY.
 *
 * ─── EVERY NUMBER IS THE SERVER'S ──────────────────────────────────────────
 * Nothing here computes a chance, a cost or a stat, and nothing may. The
 * window shows what /api/upgrade/quote answered and, after a roll, what the
 * roll answered (src/game/upgrade.ts): a number the client worked out could
 * disagree with the roll, and a player would be shown odds the server never
 * gave. Until the quote answers, the window shows "…".
 */
import * as shared from "../equipment/shared.js";
export const {
  DESIGN_W, DESIGN_H, GOLD, GOLD_HEX, GOLD_ACTIVE, GOLD_DIM, TEXT_UNIFIED, TEXT_SECONDARY, TEXT_DIM,
  DIFF_POSITIVE, DIFF_NEGATIVE, RARITY_COLOR, fsFromCap,
} = shared as {
  DESIGN_W: number; DESIGN_H: number; GOLD: number; GOLD_HEX: string; GOLD_ACTIVE: number; GOLD_DIM: number;
  TEXT_UNIFIED: string; TEXT_SECONDARY: string; TEXT_DIM: string; DIFF_POSITIVE: string; DIFF_NEGATIVE: string;
  RARITY_COLOR: Record<string, string>; fsFromCap: (cap: number) => number;
};
import { ITEM_CATALOG, itemDisplayName, itemIconUrl } from "../itemIcons";
import type { EnhanceQuote, GearInstance, RarityQuote, UpgradeCost, UpgradeResult } from "../api";

export const PANEL = { x: 28, y: 28, w: DESIGN_W - 56, h: DESIGN_H - 56 };
/** LEFT: the piece being worked on. */
export const DETAIL = { x: 66, y: 124, w: 900, h: 596 };
/** RIGHT: the gear list. */
export const LIST = { x: 1000, y: 124, w: 606, h: 596 };
/**
 * BOTTOM, the whole width: every word that explains the attempt - what the
 * tab does, the chance, what a failure does, why the button is blocked - with
 * the cost and the button beside them (the developer, 2026-10-12: all the
 * explaining text at the bottom of the window).
 */
export const FOOTER = { x: 66, y: 736, w: 1540, h: 156 };
export const ROW = { h: 96, gap: 10, padX: 18 };
export const TILE = 72;
export const BIG_TILE = 150;
export const HOME_SIZE = 52;
export const TITLE_CAP = 26;
/** The two big tabs, side by side in the header between the title and the purse. */
export const TABS = { x: 316, y: 34, w: 290, h: 74, gap: 22 };
export const RESULT = { w: 620, h: 340 };

export const DETAIL_CONTENT = {
  tileX: 40, tileY: 36,
  textX: 40 + BIG_TILE + 34,
  nameDY: 8, infoDY: 58, wornDY: 92,
  statsY: 250, statRowH: 34, statLabelX: 60, statNowX: 470, statArrowX: 560, statNextX: 610,
};
export const FOOTER_CONTENT = {
  padX: 30,
  /** The headline (the chance, or why there is none) and the lines under it. */
  headY: 22, introY: 70, failY: 102,
  /** The cost column. */
  costX: 860, costHeadY: 24, costY: 56, costRowH: 28,
  btn: { w: 290, h: 66, padRight: 30 },
};
export const LIST_CONTENT = {
  headingX: 24, headingY: 24, listTop: 62, listBottom: 24,
  tileX: 12, textGap: 16, nameDY: 20, infoDY: 52, tagFromRight: 18,
};
export type Tab = "enhance" | "rarity";
export const TAB_LIST: readonly { key: Tab; label: string }[] = [
  { key: "enhance", label: "ENHANCE" },
  { key: "rarity", label: "RARITY" },
];

const RARITY_RANK: Record<string, number> = { mythical: 0, legendary: 1, epic: 2, rare: 3, common: 4 };

export interface UpgradeRow {
  id: string;
  name: string;
  rarity: GearInstance["rarity"];
  level: number;
  requiredLevel: number;
  iconUrl: string;
  /** The hero wearing it, or null. A rarity roll refuses a worn piece. */
  wornBy: string | null;
}

/** "Hunter Weapon", from the catalog's own naming (itemIcons.ts). */
export function pieceName(itemId: string, slot: string): string {
  const art = ITEM_CATALOG.find((a) => a.id === itemId);
  return art ? itemDisplayName(art) : slot.charAt(0).toUpperCase() + slot.slice(1);
}

/** "+2" after a name, nothing at +0. */
export const plus = (level: number): string => (level > 0 ? ` +${level}` : "");

/**
 * Every piece the account owns, best first (rarity, then enhancement, then
 * level): the pieces worth upgrading are the ones at the top.
 */
export function upgradeRows(account: {
  gear?: readonly GearInstance[];
  heroes?: readonly { instanceId: string; name: string; equipped?: Partial<Record<string, string>> }[];
}): UpgradeRow[] {
  const wearer = new Map<string, string>();
  for (const h of account.heroes ?? []) for (const id of Object.values(h.equipped ?? {})) if (id) wearer.set(id, h.name);
  return (account.gear ?? [])
    .map((g) => ({
      id: g.id,
      name: pieceName(g.itemId, g.slot),
      rarity: g.rarity,
      level: g.level ?? 0,
      requiredLevel: g.requiredLevel,
      iconUrl: itemIconUrl(g.itemId),
      wornBy: wearer.get(g.id) ?? null,
    }))
    .sort((a, b) =>
      (RARITY_RANK[a.rarity] ?? 9) - (RARITY_RANK[b.rarity] ?? 9) || b.level - a.level || b.requiredLevel - a.requiredLevel || a.id.localeCompare(b.id));
}

/** Whole numbers, grouped. */
export function fmt(n: number | null | undefined): string {
  return Number(n || 0).toLocaleString("en-US");
}

/** A rarity in the window's capitals-free form: "Legendary". */
export const rarityName = (r: string | null | undefined): string => (r ? r.charAt(0).toUpperCase() + r.slice(1) : "");

/** What the account holds of each thing a roll costs. */
export interface Purse { gold: number; iron: number; rekin: number }

/** One line per cost item, with what the player holds and whether it is short. */
export function costLines(cost: UpgradeCost, have: Purse): { label: string; short: boolean }[] {
  const lines = [
    { label: `${fmt(cost.gold)} Gold`, need: cost.gold, have: have.gold },
    { label: `${fmt(cost.iron)} Iron`, need: cost.iron, have: have.iron },
    { label: `${fmt(cost.rekin)} Rekin Metal`, need: cost.rekin, have: have.rekin },
  ];
  return lines
    .filter((l) => l.need > 0)
    .map((l) => ({ label: `${l.label}  (you have ${fmt(l.have)})`, short: l.have < l.need }));
}

export function canAfford(cost: UpgradeCost | null, have: Purse): boolean {
  return !!cost && have.gold >= cost.gold && have.iron >= cost.iron && have.rekin >= cost.rekin;
}

/** What a failed roll does - said BEFORE the player commits, in both places it is asked. */
export function failLine(tab: Tab, level: number): string {
  return tab === "enhance"
    ? `On a failure the item stays${level > 0 ? ` at +${level}` : ""} and the cost is spent.`
    : "On a failure the item is DESTROYED and the cost is spent.";
}

/** Why the button cannot be pressed, or null when it can. */
export function blockedLine(tab: Tab, q: { enhance: EnhanceQuote; rarity: RarityQuote } | null, have: Purse): string | null {
  if (!q) return null;
  if (tab === "enhance") {
    if (q.enhance.nextLevel === null) return `This item is at +${q.enhance.maxLevel}, the highest level.`;
    return canAfford(q.enhance.cost, have) ? null : "Not enough Gold or materials.";
  }
  // Mythical is the top for every slot (the developer, 2026-10-12): the
  // server's refusal, never a rule here about which slot may go on.
  if (q.rarity.blocked === "max-rarity") return "This item is at the highest rarity.";
  if (q.rarity.blocked === "equipped") return "Unequip it first: a failed roll destroys it.";
  return canAfford(q.rarity.cost, have) ? null : "Not enough Gold or materials.";
}

/** What the tab does, in one line: words only, never a number the server did not give. */
export function tabIntro(tab: Tab): string {
  return tab === "enhance"
    ? "Enhancing raises every number on the item, one level at a time, up to +5."
    : "A higher rarity scales the item's numbers up to it and adds the stats it lacks.";
}

/** The footer's headline: the attempt and its chance, both the quote's; null when there is none. */
export function chanceLine(tab: Tab, q: { enhance: EnhanceQuote; rarity: RarityQuote }): string | null {
  const side = tab === "enhance" ? q.enhance : q.rarity;
  if (side.chancePct === null || !side.cost) return null;
  return tab === "enhance"
    ? `To +${q.enhance.nextLevel}:  ${side.chancePct}% chance`
    : `To ${rarityName(q.rarity.to)}:  ${side.chancePct}% chance`;
}

/**
 * All the confirm window says (the developer, 2026-10-12): the chance, the
 * cost and what a failure does are already in the footer, beside the button
 * that opens it.
 */
export const CONFIRM_TEXT = "Are you sure?";

/** The result window: what happened, said so it cannot be misread. */
export function resultText(r: UpgradeResult, name: string): { title: string; body: string; tone: "success" | "kept" | "destroyed" } {
  if (r.kind === "enhance") {
    return r.success
      ? { title: "SUCCESS", body: `${name} is now +${r.after!.level}.`, tone: "success" }
      : { title: "FAILED", body: `${name} stays at +${r.before.level}. The item is kept; the cost is spent.`, tone: "kept" };
  }
  return r.success
    ? { title: "SUCCESS", body: `${name} is now ${rarityName(r.after!.rarity)}.`, tone: "success" }
    : { title: "DESTROYED", body: `The roll failed. ${name} (${rarityName(r.before.rarity)}) was destroyed.`, tone: "destroyed" };
}

/** A substat's label in this window. */
const STAT: Record<string, string> = {
  hp: "Health", atk: "Attack", def: "Defense", spd: "Speed",
  critRate: "Crit Rate", critDmg: "Crit Dmg", acc: "Accuracy", res: "Resistance",
};

export interface StatRow { label: string; now: string; next: string | null; changed: boolean }

/**
 * The stat table: the piece's numbers now and after a success, both from the
 * quote. A rarity success also adds substats the roll itself picks; those
 * show as one row naming how many.
 */
export function statRows(
  current: { substats: GearInstance["substats"]; baseDamage?: number },
  next: { substats: GearInstance["substats"]; baseDamage?: number; newSubstats?: number } | null,
): StatRow[] {
  const show = (v: number, percent: boolean) => (percent ? `+${v}%` : `+${v}`);
  const rows: StatRow[] = [];
  if (current.baseDamage !== undefined) {
    rows.push({
      label: "Base Damage", now: `${current.baseDamage}`,
      next: next?.baseDamage !== undefined ? `${next.baseDamage}` : null,
      changed: next?.baseDamage !== undefined && next.baseDamage !== current.baseDamage,
    });
  }
  current.substats.forEach((s, i) => {
    const n = next?.substats[i];
    rows.push({
      label: `${STAT[s.stat] ?? s.stat}${s.percent ? " %" : ""}`,
      now: show(s.value, s.percent),
      next: n ? show(n.value, n.percent) : null,
      changed: !!n && n.value !== s.value,
    });
  });
  if (next?.newSubstats) {
    rows.push({ label: `+${next.newSubstats} new random stat${next.newSubstats === 1 ? "" : "s"}`, now: "", next: "?", changed: true });
  }
  return rows;
}

export const EMPTY_LIST = ["No gear yet.", "Gear drops from dungeon wins."];
export const EMPTY_LIST_LINE_H = 31;

