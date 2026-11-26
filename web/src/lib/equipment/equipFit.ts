/**
 * Whether a hero can put a piece on, asked with the server's own two rules
 * (`equipGear`: class, then level), and the short line the item panel shows
 * under its Equip button when an equip is refused anyway.
 *
 * The panel greys Equip out whenever `equipRefusal` names a reason, so the
 * line is only ever seen when the server refuses something the client let
 * through (the developer's ask, 2026-10-10: a disabled button as games have,
 * and a small line under it, never the raw server message in a toast).
 */
import { gearFitsClass, gearFitsLevel, type GearSlot } from "../../../../src/game/types";

export interface FitGear {
  slot: string;
  class?: string | null;
  requiredLevel?: number | null;
}

export interface FitHero {
  level: number;
  heroClass?: string | null;
}

export type EquipRefusal = "class" | "level";

/** Why `hero` cannot wear `gear`, or null when the server would accept it. */
export function equipRefusal(gear: FitGear, hero: FitHero): EquipRefusal | null {
  if (!gearFitsClass(gear.slot as GearSlot, gear.class ?? undefined, hero.heroClass ?? undefined)) return "class";
  if (!gearFitsLevel(gear.requiredLevel ?? undefined, hero.level)) return "level";
  return null;
}

/**
 * The hero, other than `heroInstanceId`, who is wearing `gearId` - the one an
 * equip here takes it off (`equipGear` moves a worn piece; until 2026-10-12 it
 * refused it as GEAR_EQUIPPED_ELSEWHERE and the panel said only "Could not
 * equip this item").
 */
export function wornByOther<H extends { instanceId: string; equipped?: Record<string, { id: string } | null> | null }>(
  heroes: readonly H[], gearId: string, heroInstanceId: string | null | undefined,
): H | null {
  return heroes.find((h) => h.instanceId !== heroInstanceId
    && Object.values(h.equipped ?? {}).some((g) => g?.id === gearId)) ?? null;
}

/**
 * Whether the item panel offers SELL: a piece with a price that NO hero has
 * on. The server's `sellGear` refuses a worn piece (GEAR_EQUIPPED), whoever
 * wears it; the panel used to offer it on a piece another hero was wearing.
 */
export function offersSell(
  gear: { id: string; sellPrice?: number | null },
  heroes: readonly { instanceId: string; equipped?: Record<string, { id: string } | null> | null }[],
): boolean {
  return gear.sellPrice != null && wornByOther(heroes, gear.id, null) === null;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The line under Equip for a refusal: the client's own reason, or the server's code. */
export function equipErrorText(reason: EquipRefusal | string | null, gear: FitGear): string {
  if (reason === "level" || reason === "GEAR_LEVEL_TOO_LOW") return `Requires hero level ${gear.requiredLevel ?? 1}`;
  if (reason === "class" || reason === "GEAR_WRONG_CLASS") return gear.class ? `${cap(gear.class)} only` : "Wrong class for this hero";
  return "Could not equip this item";
}
