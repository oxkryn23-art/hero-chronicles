/**
 * Summoning (gacha). Server-authoritative, seeded, auditable. The seed derives
 * from the account's monotonic `summonCounter` (+ server salt), never client
 * input — so a player can't reroll for a better pull.
 *
 * Pity: the counter tracks summons since the last legendary. On the
 * `pityThreshold`-th summon since a reset, a legendary is GUARANTEED. The
 * counter resets to 0 on ANY legendary (forced or naturally rolled), so you
 * never exceed the threshold without one, and an early lucky legendary resets.
 *
 * Free roll: the 12h lane doesn't consume a scroll but is gated by a server-side
 * cooldown. Paid summons consume one scroll. Both advance the summon counter.
 */

import { Rng } from "../engine/rng";
import { recordQuestProgress } from "./quest";
import type { Account, GameConfig, Rarity, SummonResult } from "./types";
import { RunError } from "./types";
import { seedFor } from "./seed";

const RARITY_ORDER: Rarity[] = ["common", "rare", "epic", "legendary", "mythical"];

/** Roll a rarity from the configured percent rates (basis-point precision).
 *  Exported so `createAccount` can hand a new player heroes drawn by the REAL
 *  summon distribution rather than a second copy of it — a starter that "is
 *  what you summoned" has to roll the way summoning rolls. */
export function rollRarity(rng: Rng, rates: Record<Rarity, number>): Rarity {
  const roll = rng.int(10000); // 0..9999
  let cumulative = 0;
  for (const rarity of RARITY_ORDER) {
    cumulative += Math.round((rates[rarity] ?? 0) * 100);
    if (roll < cumulative) return rarity;
  }
  return "mythical"; // rounding guard (rates should sum to 100)
}

export interface SummonParams {
  account: Account;
  summonId: string;
  /** Use the free 12h roll instead of consuming a scroll. */
  free: boolean;
  /** Consume a premium scroll (better rates) instead of a classic one. Ignored if `free`. */
  premium?: boolean;
  now: number;
  config: GameConfig;
}

export function summon(params: SummonParams): SummonResult {
  const { account, summonId, free, now, config } = params;
  const premium = !free && !!params.premium;
  const { rates, premiumRates, pool, freeRollCooldownMs, pityThreshold } = config.summon;

  // --- validate (no committing mutations yet) -------------------------------
  if (free) {
    if (now - account.lastFreeRollAt < freeRollCooldownMs) {
      throw new RunError("FREE_ROLL_NOT_READY", "free roll is still on cooldown");
    }
  } else if (premium) {
    if (account.inventory.premiumScrolls < 1) {
      throw new RunError("NO_PREMIUM_SCROLLS", "no premium summon scrolls");
    }
  } else if (account.inventory.scrolls < 1) {
    throw new RunError("NO_SCROLLS", "no summon scrolls");
  }

  // --- determine outcome ----------------------------------------------------
  const nonce = account.summonCounter;
  const seed = seedFor(config.seedSalt, account.id, "summon", nonce);
  const rng = new Rng(seed);

  const pityBefore = account.pity;
  const pityForced = pityBefore + 1 >= pityThreshold;
  const rarity: Rarity = pityForced ? "legendary" : rollRarity(rng, premium ? premiumRates : rates);

  const candidates = pool[rarity];
  if (!candidates || candidates.length === 0) {
    throw new RunError("EMPTY_SUMMON_POOL", `no heroes in summon pool for ${rarity}`);
  }
  const heroId = candidates[rng.int(candidates.length)]!;

  // --- commit ---------------------------------------------------------------
  if (free) account.lastFreeRollAt = now;
  else if (premium) account.inventory.premiumScrolls -= 1;
  else account.inventory.scrolls -= 1;

  const instanceId = `sm-${nonce}`;
  account.heroes.push({ instanceId, heroId, level: 1, xp: 0, unlockedSpells: 1 });

  // pity still specifically tracks LEGENDARY (mythical is a separate, rarer roll on top)
  const pityAfter = rarity === "legendary" ? 0 : pityBefore + 1;
  account.pity = pityAfter;
  account.summonCounter += 1;

  recordQuestProgress(account, { kind: "summon" }, now, config);

  return {
    summonId,
    free,
    premium,
    rarity,
    heroId,
    instanceId,
    pityBefore,
    pityAfter,
    pityForced,
    seed,
  };
}

export interface SummonBatchParams {
  account: Account;
  batchId: string;
  /** Number of pulls (the "×10" batch — clamped by the service layer). */
  count: number;
  /** Consume premium scrolls instead of classic ones. Batches never use the free lane. */
  premium: boolean;
  now: number;
  config: GameConfig;
}

/**
 * Summon `count` times in one call (the "×10" pull) — validated up front (atomic:
 * either all `count` scrolls exist or nothing is spent), then each pull runs the
 * SAME per-pull logic as `summon()` (own seed/nonce, own pity check), so a batch
 * is just `count` sequential single pulls — deterministic + auditable like the rest.
 */
export function summonBatch(params: SummonBatchParams): SummonResult[] {
  const { account, batchId, count, premium, now, config } = params;
  const have = premium ? account.inventory.premiumScrolls : account.inventory.scrolls;
  if (have < count) {
    throw new RunError(
      premium ? "NO_PREMIUM_SCROLLS" : "NO_SCROLLS",
      `need ${count} scrolls, have ${have}`,
    );
  }
  const results: SummonResult[] = [];
  for (let i = 0; i < count; i++) {
    results.push(summon({ account, summonId: `${batchId}:${i}`, free: false, premium, now, config }));
  }
  return results;
}
