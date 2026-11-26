/**
 * What a player knows a thing BY - for every place a refusal names it.
 *
 * The server's refusals reach the player word for word (ErrorToast, the
 * battle's notice), and they used to name things by their internal ids:
 * "g-6 requires hero level 6 (have 1)", "skill lena.smite is not available".
 * A refusal names a thing the
 * way the screen the player is looking at names it.
 *
 * An id is only ever handed back for a thing that does not exist - a request
 * that names no skill or unit at all, which only a hand-made request sends.
 * There is no name for nothing.
 */
import { ITEM_CATALOG, type ItemArt } from "./itemCatalog";
import { ITEM_NAMES } from "./itemNames";
import type { GearInstance, GearSlot, HeroClass } from "./types";
import type { BattleInput, UnitView } from "../types/io";

const SLOT_NAME: Record<GearSlot, string> = {
  weapon: "Weapon", armor: "Armor", boots: "Boots", gloves: "Gloves", helmet: "Helmet", ring: "Ring",
};
const CLASS_NAME: Record<HeroClass, string> = { mage: "Mage", hunter: "Hunter", warrior: "Warrior", cleric: "Cleric" };

/**
 * An item's name: its art's own (itemNames.ts), else the plain one. Moved here
 * from web/src/lib/itemIcons.ts (2026-10-11) so the shop's cards and the
 * server's refusals use one name.
 */
export function itemDisplayName(art: ItemArt): string {
  return ITEM_NAMES[art.id] ?? plainItemName(art);
}

/**
 * A plain name built from what an item IS - every item's name until the
 * authored ones (itemNames.ts, 2026-10-11), and still the name of an art that
 * table does not know. A piece three or more classes can wear is named by its
 * slot alone: "Mage & Cleric & Hunter Gloves" does not fit a shop card.
 */
export function plainItemName(art: ItemArt): string {
  const kind = art.id.includes("-mask-") ? "Mask" : SLOT_NAME[art.slot];
  const who = art.classes.length >= 3 ? "" : `${art.classes.map((c) => CLASS_NAME[c]).join(" & ")} `;
  return `${art.tier === "mythical" ? "Mythical " : ""}${who}${kind}`;
}

/** A gear piece's name: its art's, or its slot's for a piece whose art the catalog has lost. */
export function gearDisplayName(gear: Pick<GearInstance, "slot" | "itemId">): string {
  const art = ITEM_CATALOG.find((a) => a.id === gear.itemId);
  return art ? itemDisplayName(art) : SLOT_NAME[gear.slot];
}

/** A hero's name, by its template id (a hero instance's `heroId`). */
export function heroDisplayName(heroes: Readonly<Record<string, { name: string }>>, heroId: string): string {
  return heroes[heroId]?.name ?? "this hero";
}

/** A skill's name, from the fight's own copy of every fighter's kit. */
export function skillNameIn(input: BattleInput, skillId: string): string {
  for (const team of [input.allies, input.enemies, ...(input.enemyWaves ?? [])]) {
    for (const unit of team) {
      const skill = unit.skills.find((s) => s.id === skillId);
      if (skill) return skill.name;
    }
  }
  return skillId;
}

/** A fighter's name, from the units the fight is showing. */
export function unitNameIn(units: readonly UnitView[], unitId: string): string {
  return units.find((u) => u.id === unitId)?.name ?? unitId;
}
