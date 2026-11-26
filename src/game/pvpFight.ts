/**
 * The rules every Arena fight is played under - ranked, casual, a
 * guild war's (config.pvp.fight): the turn cap and the sudden death before it
 * (src/engine/suddenDeath.ts). One place, so no mode can draw on time where
 * the others cannot.
 */
import type { BattleInput } from "../types/io";
import type { GameConfig } from "./types";

export function pvpFightRules(config: GameConfig): Pick<BattleInput, "maxTurns" | "suddenDeath"> {
  const { maxTurns, suddenDeath } = config.pvp.fight;
  return { maxTurns, suddenDeath: { ...suddenDeath } };
}
