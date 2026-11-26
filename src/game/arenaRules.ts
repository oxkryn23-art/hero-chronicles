/**
 * The footing of every Arena fight - casual, ranked, a guild war and the
 * Champion's Trial: the fight rules (pvpFight.ts - sudden death and the
 * HP decision at the cap) and THE PACE, `config.pvp.pace`: both sides' HP and
 * DEF x its two numbers, here and nowhere else (paceTeam).
 *
 * It is the one lever on how long a fight lasts and how much a hit hurts. It
 * took the place of three (2026-11-01): the Arena's HP x0.5, the trial's DEF
 * x0.3 at its draw, and a guild war with neither. Sudden death is no lever on
 * the length: it only ends the rare fight that would not end. Healing is a
 * share of max HP, so it shrinks with the HP; damage does not. DEF is
 * DEF_CONST / (DEF_CONST + def) of a hit, so its scale counts most where DEF
 * stands high - the gear of the level cap (at DEF 305 only 9 % of a hit got
 * through).
 *
 * PvE never comes through here. Measured with tools/draw_sim/pace.ts.
 */
import type { HeroConfig } from "../types/entities";
import type { BattleInput } from "../types/io";
import { pvpFightRules } from "./pvpFight";
import type { GameConfig } from "./types";

export function arenaInput(allies: HeroConfig[], enemies: HeroConfig[], seed: string, config: GameConfig): BattleInput {
  return {
    allies: paceTeam(allies, config),
    enemies: paceTeam(enemies, config),
    seed,
    ...pvpFightRules(config),
  };
}

/** A team at the Arena's pace. A trial's fours take it at their draw (trialTeams.ts), so the preview shows the fight's numbers. */
export function paceTeam(team: HeroConfig[], config: GameConfig): HeroConfig[] {
  const { hpScale, defScale } = config.pvp.pace;
  return team.map((h) => ({
    ...h,
    stats: {
      ...h.stats,
      hp: Math.max(1, Math.round(h.stats.hp * hpScale)),
      def: Math.round(h.stats.def * defScale),
    },
  }));
}
