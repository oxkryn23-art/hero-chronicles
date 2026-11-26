/**
 * An AccountView as the HEROES and EQUIPMENT screens consume it.
 *
 * This is EquipmentScene.svelte's own `buildGearFrom` / `buildHeroesFrom`,
 * with one difference: a DOM screen wants URLs where a Phaser scene wanted
 * texture keys, because there is no texture manager to look them up in.
 * Everything else — which fields, in what shape, and why — is unchanged.
 *
 * Kept as a module rather than inside a window, because both screens read it
 * and they must never drift into two different ideas of what a hero is.
 */
import type { AccountView, GearInstance, HeroClass, HeroView } from "../api";
import { frontOf, avatarOf, avatarMaskOf } from "../heroArt";
import { isBaked, bakedBodyUrl, tilePortraitUrl } from "../bakedArt";
import { favoritesFirst } from "../favoritesFirst";
import { itemIconUrl } from "../itemIcons";

/** Each class's own name for the "atk" stat. */
export const CLASS_LABELS: Record<HeroClass, string> = {
  mage: "Intelligence", warrior: "Strength", hunter: "Dexterity", cleric: "Holy",
};

export interface GearEntry {
  id: string;
  slot: string;
  rarity: string;
  class: string | null;
  requiredLevel?: number;
  level?: number;
  baseDamage?: number;
  substats: { stat: string; percent: boolean; value: number }[];
  sellPrice?: number;
  itemId?: string | null;
  iconUrl: string | null;
}

export interface HeroEntry {
  instanceId: string;
  heroId: string;
  name: string;
  rarity: string;
  element: string | null;
  heroClass: string | null;
  atkLabel: string;
  level: number;
  maxLevel: number;
  favorite: boolean;
  onActiveTeam: boolean;
  onDefenseTeam: boolean;
  stats: Record<string, number> | null;
  baseStats: Record<string, number> | null;
  /** Explicit, not derived from skills.length: the server already sends it,
   *  and deriving it would break silently if the list ever stops being a
   *  plain truncated array (see skillList() in src/server/index.ts). */
  unlockedSpells: number;
  maxSpells: number;
  skills: Record<string, never>[];
  equipped: Record<string, GearEntry | null>;
  portraitUrl: string | null;
  frontUrl: string | null;
  /** The composited head avatar's source art, for the heroes that have one. */
  avatarUrl: string | null;
  /** Its recolour mask, for the heads that are cut out of a sheet. */
  avatarMaskUrl: string | null;
}

export function buildGear(account: AccountView | null): GearEntry[] {
  return (account?.gear ?? []).map((g: GearInstance) => ({
    id: g.id,
    slot: g.slot,
    rarity: g.rarity,
    class: g.class ?? null,
    requiredLevel: g.requiredLevel,
    level: g.level,
    baseDamage: g.baseDamage,
    substats: g.substats ?? [],
    sellPrice: g.sellPrice,
    itemId: g.itemId,
    iconUrl: g.itemId ? itemIconUrl(g.itemId) : null,
  })) as GearEntry[];
}

/**
 * Favourites leftmost on the bar (BattlePrep's own rule). Both screens keep
 * their selection by instanceId across a refresh, so toggling a favourite
 * re-orders the bar without changing who is selected.
 */
export function buildHeroes(account: AccountView | null, gear: readonly GearEntry[]): HeroEntry[] {
  const byId = new Map(gear.map((g) => [g.id, g]));
  const active = new Set(account?.activeTeam ?? []);
  const defense = new Set(account?.defenseTeam ?? []);
  const worn = (id: string | null | undefined) => (id ? byId.get(id) ?? null : null);

  return favoritesFirst(account?.heroes ?? []).map((h: HeroView) => ({
    instanceId: h.instanceId,
    heroId: h.heroId,
    name: h.name,
    rarity: h.rarity,
    element: h.element ?? null,
    heroClass: h.class ?? null,
    atkLabel: h.class ? CLASS_LABELS[h.class] : "Attack",
    level: h.level,
    maxLevel: h.maxLevel,
    // Server-owned, not derived: HeroView.favorite is already a real boolean.
    favorite: h.favorite === true,
    // Two flags, never one merged "fielded": the DEFENSE tab tells "in this
    // team" apart from "also in the other one".
    onActiveTeam: active.has(h.instanceId),
    onDefenseTeam: defense.has(h.instanceId),
    stats: (h.stats ?? null) as Record<string, number> | null,
    baseStats: (h.baseStats ?? null) as Record<string, number> | null,
    unlockedSpells: h.unlockedSpells,
    maxSpells: h.maxSpells,
    skills: (h.skills ?? []) as Record<string, never>[],
    equipped: {
      weapon: worn(h.equipped?.weapon),
      armor: worn(h.equipped?.armor),
      boots: worn(h.equipped?.boots),
      gloves: worn(h.equipped?.gloves),
      helmet: worn(h.equipped?.helmet),
      ring: worn(h.equipped?.ring),
    },
    portraitUrl: tilePortraitUrl(h.heroId),
    frontUrl: isBaked(h.heroId) ? bakedBodyUrl(h.heroId) : frontOf(h.heroId),
    avatarUrl: avatarOf(h.heroId),
    avatarMaskUrl: avatarMaskOf(h.heroId),
  }));
}
