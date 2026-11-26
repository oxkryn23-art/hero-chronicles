/**
 * Quests — the F2P retention loop, across three periods (daily/weekly/
 * monthly). Quests grant energy / Gold / scrolls for playing. Progress and
 * every period's reset are 100% server-time driven (client clock never
 * trusted): the "current period index" is derived from the injected `now`,
 * and crossing a period boundary resets that ONE period's set (the other
 * two periods are untouched).
 *
 * Quest energy rewards may push energy OVER the cap on purpose — they're a
 * legitimate F2P source; regen simply won't add more until it drops back under.
 */

import type {
  Account,
  GameConfig,
  QuestClaimResult,
  QuestDef,
  QuestObjectiveKind,
  QuestPeriod,
  QuestView,
} from "./types";
import { RunError } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_MS: Record<QuestPeriod, number> = {
  daily: DAY_MS,
  weekly: DAY_MS * 7,
  monthly: DAY_MS * 30,
};

/** Progress-bearing events the quest system observes. Every one of these
 *  is fired from a REAL server-side game action, and
 *  tests/game/quest-wiring.test.ts drives each through that action:
 *    run            settleRun (every PvE path: manual, auto, quickplay, Tower)
 *    summon         summon.ts          equip          GameService.equipGear
 *    hero-level     settleRun          pvp            pvp-casual / pvp-live settle
 *    purchase       autoplay unlock, Arena shop, goods shop, Daily Shop
 *    upgrade-gear / unlock-spell / sacrifice-heroes / sell-heroes   GameService
 *    visit          GameService.recordVisit — the client's word, see QUEST_VISIT_PLACES */
export type QuestEvent =
  | { kind: "run"; won: boolean; energySpent: number; dungeonId: string; enemiesDefeated: number; boss: boolean }
  | { kind: "summon" }
  | { kind: "equip" }
  | { kind: "hero-level"; level: number }
  | { kind: "pvp"; won: boolean }
  | { kind: "purchase" }
  | { kind: "upgrade-gear" }
  | { kind: "unlock-spell" }
  | { kind: "sacrifice-heroes"; count: number }
  | { kind: "sell-heroes"; count: number }
  | { kind: "visit"; place: string };

/**
 * The screens a "visit" quest may name, and the only places the visit route
 * accepts. The server cannot see a screen open, so a visit is the client's
 * word — a closed list keeps it from being anything else.
 */
export const QUEST_VISIT_PLACES = [
  "shop", "summon", "dungeons", "character", "guild", "friends", "ranking", "event", "sacrifice", "quests",
] as const;

type ProgressEntry = { progress: number; claimed: boolean };

/** Which Account field holds a period's own reset-index counter. */
function resetIndexField(period: QuestPeriod): "dailyResetDay" | "weeklyResetIndex" | "monthlyResetIndex" {
  if (period === "daily") return "dailyResetDay";
  if (period === "weekly") return "weeklyResetIndex";
  return "monthlyResetIndex";
}

/** Which Account field holds a period's own progress/claim map. */
function questsField(period: QuestPeriod): "dailyQuests" | "weeklyQuests" | "monthlyQuests" {
  if (period === "daily") return "dailyQuests";
  if (period === "weekly") return "weeklyQuests";
  return "monthlyQuests";
}

/** The quests a period OFFERS: its config list without the parked ones
 *  (QuestDef.parked). Everything below reads this, never config.quests. */
function offered(config: GameConfig, period: QuestPeriod): QuestDef[] {
  return config.quests[period].filter((q) => !q.parked);
}

/** Server period-index for a timestamp, given the configured reset offset. */
function periodIndex(now: number, config: GameConfig, period: QuestPeriod): number {
  return Math.floor((now - config.quests.resetOffsetMs) / PERIOD_MS[period]);
}

/**
 * How long until `period`'s next reset, off the server's clock: the same
 * boundary `periodIndex` rolls over on. The client counts down from this (it
 * has no clock of its own to trust) instead of from when its window opened.
 */
export function msToQuestReset(now: number, config: GameConfig, period: QuestPeriod): number {
  const len = PERIOD_MS[period];
  const into = (((now - config.quests.resetOffsetMs) % len) + len) % len;
  return len - into;
}

/**
 * Reset ONE period's quest set if `now` falls on a new period index for it.
 * Mutates the account. Idempotent within a period. Always leaves an entry
 * for every quest of that period in config.
 *
 * Also backfills any quest id CURRENTLY in config.quests[period] that's
 * missing from this account's own entries map, even when the period index
 * hasn't changed. Without this, an account last reconciled BEFORE a quest
 * was added/renamed (a config change, not a day/week/month rollover) keeps
 * an entries map that's simply missing that id — the early-return above
 * never rebuilds it, since no rollover happened — and listQuests()'s own
 * `entries[quest.id]!.progress` read then crashes on a genuinely undefined
 * entry ("Cannot read properties of undefined (reading 'progress')"),
 * because a `!` non-null assertion is a compile-time-only claim, not a
 * runtime guarantee. Backfilling never touches an existing entry's own
 * progress/claimed state — only a rollover (below) resets those.
 */
export function reconcileQuests(account: Account, now: number, config: GameConfig, period: QuestPeriod): void {
  const idx = periodIndex(now, config, period);
  const resetField = resetIndexField(period);
  const qField = questsField(period);

  if (account[resetField] !== idx) {
    account[resetField] = idx;
    const entries: Record<string, ProgressEntry> = {};
    for (const quest of offered(config, period)) {
      entries[quest.id] = { progress: 0, claimed: false };
    }
    account[qField] = entries;
    return;
  }

  const entries = account[qField];
  for (const quest of offered(config, period)) {
    if (!entries[quest.id]) entries[quest.id] = { progress: 0, claimed: false };
  }
}

/** Back-compat alias — some callers only ever cared about daily. */
export function reconcileDailyQuests(account: Account, now: number, config: GameConfig): void {
  reconcileQuests(account, now, config, "daily");
}

/** How much a single event advances an ADDITIVE objective of a given kind
 *  (every kind except "reach-hero-level", which is a high-water-mark handled
 *  separately in recordQuestProgress below). */
function advanceBy(kind: QuestObjectiveKind, event: QuestEvent, dungeonId?: string, place?: string): number {
  switch (kind) {
    case "win-dungeons":
      return event.kind === "run" && event.won ? 1 : 0;
    case "run-dungeons":
      return event.kind === "run" ? 1 : 0;
    case "spend-energy":
      return event.kind === "run" ? event.energySpent : 0;
    case "summon":
      return event.kind === "summon" ? 1 : 0;
    case "equip-item":
      return event.kind === "equip" ? 1 : 0;
    case "win-dungeon":
      return event.kind === "run" && event.won && event.dungeonId === dungeonId ? 1 : 0;
    case "reach-hero-level":
      return 0; // handled specially below — never additive
    case "defeat-enemies":
      return event.kind === "run" && event.won ? event.enemiesDefeated : 0;
    case "defeat-boss":
      return event.kind === "run" && event.won && event.boss ? 1 : 0;
    case "play-pvp":
      return event.kind === "pvp" ? 1 : 0;
    case "win-pvp":
      return event.kind === "pvp" && event.won ? 1 : 0;
    case "buy-item":
      return event.kind === "purchase" ? 1 : 0;
    case "upgrade-gear":
      return event.kind === "upgrade-gear" ? 1 : 0;
    case "unlock-spell":
      return event.kind === "unlock-spell" ? 1 : 0;
    case "sacrifice-heroes":
      return event.kind === "sacrifice-heroes" ? event.count : 0;
    case "sell-heroes":
      return event.kind === "sell-heroes" ? event.count : 0;
    case "visit":
      return event.kind === "visit" && event.place === place ? 1 : 0;
  }
}

/**
 * Record an event against ALL THREE periods' quests at once (reconciling
 * each period's own reset first). One real game action can — and usually
 * should — progress a daily, a weekly, AND a monthly quest simultaneously.
 * Mutates the account; additive progress is clamped at each quest's target,
 * "reach-hero-level" progress is a clamped high-water-mark instead.
 */
export function recordQuestProgress(
  account: Account,
  event: QuestEvent,
  now: number,
  config: GameConfig,
): void {
  for (const period of ["daily", "weekly", "monthly"] as const) {
    reconcileQuests(account, now, config, period);
    const entries = account[questsField(period)];
    for (const quest of offered(config, period)) {
      const entry = entries[quest.id]!;
      if (entry.claimed) continue; // no need to keep progressing a claimed quest

      if (quest.objective.kind === "reach-hero-level") {
        if (event.kind === "hero-level") {
          entry.progress = Math.max(entry.progress, Math.min(quest.objective.target, event.level));
        }
        continue;
      }

      const gain = advanceBy(quest.objective.kind, event, quest.objective.dungeonId, quest.objective.place);
      if (gain === 0) continue;
      entry.progress = Math.min(quest.objective.target, entry.progress + gain);
    }
  }
}

/** Finds a quest def by id across all three periods, returning which period
 *  it belongs to — quest ids are globally unique (each period's own id
 *  prefix, e.g. "daily-", "weekly-", "monthly-"), so a bare quest id alone is
 *  enough to resolve both the def AND the account bucket it lives in, with
 *  no separate period param needed anywhere in the public API. */
function findQuestAndPeriod(config: GameConfig, questId: string): { quest: QuestDef; period: QuestPeriod } {
  for (const period of ["daily", "weekly", "monthly"] as const) {
    const quest = offered(config, period).find((q) => q.id === questId);
    if (quest) return { quest, period };
  }
  throw new RunError("QUEST_NOT_FOUND", `unknown quest ${questId}`);
}

/** Live view of one period's quests (reconciles that period first). Mutates
 *  the account. */
export function listQuests(account: Account, now: number, config: GameConfig, period: QuestPeriod): QuestView[] {
  reconcileQuests(account, now, config, period);
  const entries = account[questsField(period)];
  return offered(config, period).map((quest) => {
    const entry = entries[quest.id]!;
    return {
      id: quest.id,
      period,
      description: quest.description,
      target: quest.objective.target,
      progress: entry.progress,
      complete: entry.progress >= quest.objective.target,
      claimed: entry.claimed,
      reward: quest.reward,
    };
  });
}

/** All three periods at once — the shape the web client fetches (one
 *  round-trip covers every tab, switching tabs client-side needs no extra
 *  request) — and how long until each one resets. */
export function listAllQuests(account: Account, now: number, config: GameConfig): AllQuestsList {
  return {
    daily: listQuests(account, now, config, "daily"),
    weekly: listQuests(account, now, config, "weekly"),
    monthly: listQuests(account, now, config, "monthly"),
    msToReset: {
      daily: msToQuestReset(now, config, "daily"),
      weekly: msToQuestReset(now, config, "weekly"),
      monthly: msToQuestReset(now, config, "monthly"),
    },
  };
}

export interface AllQuestsList {
  daily: QuestView[];
  weekly: QuestView[];
  monthly: QuestView[];
  /** Until each period's next reset, in ms, from the server's clock. */
  msToReset: Record<QuestPeriod, number>;
}

/** Back-compat alias. */
export function listDailyQuests(account: Account, now: number, config: GameConfig): QuestView[] {
  return listQuests(account, now, config, "daily");
}

/**
 * Claim a completed quest's reward (any period — resolved from the id
 * alone, see findQuestAndPeriod). Reconciles that quest's own period first,
 * validates completeness and that it isn't already claimed, then grants the
 * reward (energy may exceed the cap). Mutates the account.
 */
export function claimQuest(
  account: Account,
  questId: string,
  claimId: string,
  now: number,
  config: GameConfig,
): QuestClaimResult {
  const { quest, period } = findQuestAndPeriod(config, questId);
  reconcileQuests(account, now, config, period);
  const entry = account[questsField(period)][quest.id]!;

  if (entry.progress < quest.objective.target) {
    throw new RunError("QUEST_INCOMPLETE", `quest "${quest.description}" is not complete`);
  }
  if (entry.claimed) {
    throw new RunError("QUEST_ALREADY_CLAIMED", `quest "${quest.description}" already claimed`);
  }

  const reward = {
    energy: quest.reward.energy ?? 0,
    gold: quest.reward.gold ?? 0,
    scrolls: quest.reward.scrolls ?? 0,
  };

  account.energy += reward.energy; // may exceed cap (intended F2P source)
  account.gold += reward.gold;
  account.inventory.scrolls += reward.scrolls;
  entry.claimed = true;

  return { claimId, questId, reward };
}
