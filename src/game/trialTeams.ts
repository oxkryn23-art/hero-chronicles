/**
 * The launch event's teams (trial.ts): every match hands both players a
 * random four at the level cap, every spell open, a full set of legendary
 * gear - and nothing of their own.
 *
 * Equal by construction, not by luck. One draw from the match's seed makes
 * the SHAPE: four slots, each a class and a rarity. A playable hero's HP,
 * ATK, DEF and SPD are its class's and rarity's (heroes.ts statsAtLevel, the
 * flat-growth table), so two heroes of one slot stand on the same core
 * numbers; what differs is their element, their kit and the few points of
 * crit, accuracy and resistance each template keeps as its own. Each slot's
 * gear is rolled once and worn by
 * both sides' hero of that slot. Each side then draws its own heroes for the
 * shape, eight different heroes in all.
 *
 * A shape always deals damage: at most one cleric (the healer), at most two
 * of any class, at least two classes. Only classed heroes take part: a
 * classless template wears no gear.
 *
 * Deterministic from the seed and the salt alone - the match records its
 * seed, so its teams can be drawn again for an audit (`drawTrialTeams`).
 */
import { Rng } from "../engine/rng";
import type { HeroConfig } from "../types/entities";
import { paceTeam } from "./arenaRules";
import { createAccount } from "./config";
import { GEAR_SLOTS, rollGearPiece, type GearDropSpec } from "./gear";
import { buildPlayerTeam } from "./heroes";
import { itemArtFor } from "./itemArt";
import { seedFor } from "./seed";
import type { EquippedGear, GameConfig, GearConfig, HeroClass, HeroInstance, Rarity } from "./types";

export const TRIAL_TEAM_SIZE = 4;

/** One slot of a shape: the class and rarity both sides' hero there has. */
export interface TrialSlot {
  cls: HeroClass;
  rarity: Rarity;
}

/** One side's four, as the match keeps it. */
export interface TrialSide {
  heroIds: string[];
  /** The engine's team, built once at the draw. */
  team: HeroConfig[];
}

export interface TrialDraw {
  shape: TrialSlot[];
  /** Index 0 plays the engine's ally side, 1 the enemy side. */
  sides: [TrialSide, TrialSide];
  level: number;
}

/** The heroes a trial may field, grouped by class and rarity: summonable and classed. */
export function trialPool(config: GameConfig): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const ids = [...new Set(Object.values(config.summon.pool).flat())].sort();
  for (const id of ids) {
    const t = config.heroes[id];
    if (!t?.class) continue;
    const key = `${t.class}:${t.rarity}`;
    out.set(key, [...(out.get(key) ?? []), id]);
  }
  return out;
}

/** Whether four classes make a team the trial fields (the header's rule). */
export function isTrialShape(classes: readonly HeroClass[]): boolean {
  const count = (c: HeroClass) => classes.filter((x) => x === c).length;
  if (count("cleric") > 1) return false;
  if (new Set(classes).size < 2) return false;
  return classes.every((c) => count(c) <= 2);
}

function shuffle<T>(rng: Rng, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** A full set of legendary gear for one class at `level`, rolled from `rng`. */
function legendarySet(rng: Rng, gear: GearConfig, cls: HeroClass, level: number): GearDropSpec[] {
  const legendaryOnly: GearConfig = {
    ...gear,
    dropRates: { common: 0, rare: 0, epic: 0, legendary: 100, mythical: 0 },
  };
  return GEAR_SLOTS.map((slot) => {
    const piece = rollGearPiece(rng, legendaryOnly, level, slot);
    if (piece.class === cls) return piece;
    // The roll drew a class at random; the piece is this slot's, and its art
    // follows its class (the numbers do not depend on it).
    const art = itemArtFor(slot, cls, piece.rarity);
    return { ...piece, class: cls, itemId: art[0]?.id ?? piece.itemId };
  });
}

/**
 * Draw a match's two fours. `seed` is the match's own (pvp-live.ts fixes it
 * at pairing); the same seed and salt always give the same draw.
 */
export function drawTrialTeams(config: GameConfig, seed: string): TrialDraw {
  const rng = new Rng(seedFor(config.seedSalt, "trial-teams", seed));
  const pool = trialPool(config);
  const level = config.heroLevel.maxLevel;
  const byClass = new Map<HeroClass, Rarity[]>();
  for (const key of [...pool.keys()].sort()) {
    const [cls, rarity] = key.split(":") as [HeroClass, Rarity];
    byClass.set(cls, [...(byClass.get(cls) ?? []), rarity]);
  }
  const classes = [...byClass.keys()];
  if (classes.length < 2) throw new Error("the trial pool needs heroes of two classes at least");

  // 1) the shape: classes until the rule holds, then a rarity per slot.
  let picked: HeroClass[] = [];
  for (let guard = 0; guard < 200; guard++) {
    picked = Array.from({ length: TRIAL_TEAM_SIZE }, () => classes[rng.int(classes.length)]!);
    if (isTrialShape(picked)) break;
  }
  if (!isTrialShape(picked)) throw new Error("no trial shape after 200 draws");
  // Two slots of one class and rarity need two heroes a side - four in all.
  const shape: TrialSlot[] = [];
  for (const cls of picked) {
    const rarities = byClass.get(cls)!.filter((r) => {
      const already = shape.filter((s) => s.cls === cls && s.rarity === r).length;
      return (pool.get(`${cls}:${r}`)?.length ?? 0) >= 2 * (already + 1);
    });
    if (rarities.length === 0) throw new Error(`the trial pool has too few ${cls} heroes`);
    shape.push({ cls, rarity: rarities[rng.int(rarities.length)]! });
  }

  // 2) each slot's gear, rolled once for both sides.
  const gearBySlot = shape.map((s) => legendarySet(rng, config.gear, s.cls, level));

  // 3) the heroes: per slot, two different ones from its bucket - one a side.
  const used = new Set<string>();
  const heroIds: [string[], string[]] = [[], []];
  shape.forEach((s) => {
    const bucket = shuffle(rng, (pool.get(`${s.cls}:${s.rarity}`) ?? []).filter((id) => !used.has(id)));
    for (const side of [0, 1] as const) {
      const id = bucket.shift();
      if (!id) throw new Error(`the trial pool ran out of ${s.cls} ${s.rarity} heroes`);
      used.add(id);
      heroIds[side].push(id);
    }
  });

  const sides = heroIds.map((ids) => ({ heroIds: ids, team: buildTrialTeam(config, ids, gearBySlot, level) })) as [TrialSide, TrialSide];
  return { shape, sides, level };
}

/**
 * The engine's team for four hero ids: built by the same path every player
 * team takes (buildPlayerTeam: class mods, then gear), on an account that
 * exists only for the call and is never saved.
 */
function buildTrialTeam(config: GameConfig, ids: string[], gearBySlot: GearDropSpec[][], level: number): HeroConfig[] {
  const account = createAccount("trial:draw", 0, config);
  const heroes: HeroInstance[] = ids.map((heroId, i) => {
    const equipped: EquippedGear = {};
    for (const spec of gearBySlot[i]!) {
      const id = `t${i}-${spec.slot}`;
      account.gear.push({ id, ...spec });
      equipped[spec.slot] = id;
    }
    return { instanceId: `t${i}`, heroId, level, xp: 0, unlockedSpells: 3, equipped };
  });
  account.heroes = heroes;
  // The Arena's pace (arenaRules.ts) here, at the draw, so the preview, the
  // fight and an audit's redraw see the same four.
  return paceTeam(buildPlayerTeam(account, heroes.map((h) => h.instanceId), config), config);
}
