/**
 * The game domain's public surface: the service and its types.
 */

export { GameService } from "./service";
export type {
  GameServiceDeps,
  RunRequest,
  SummonRequest,
  UnlockSpellRequest,
  ClaimQuestRequest,
} from "./service";
export {
  InMemoryAccountRepository,
  InMemoryIdempotencyStore,
} from "./repository";
export type { AccountRepository, IdempotencyStore } from "./repository";
export { systemClock, fixedClock } from "./clock";
export type { Clock } from "./clock";
export { DEFAULT_CONFIG, createAccount } from "./config";
export { runDungeon } from "./run";
export { summon } from "./summon";
export { unlockSpell } from "./spellunlock";
export {
  reconcileQuests,
  reconcileDailyQuests,
  recordQuestProgress,
  listQuests,
  listAllQuests,
  listDailyQuests,
  claimQuest,
} from "./quest";
export type { QuestEvent } from "./quest";
export {
  reconcilePlayerLevel,
  playerLevelForXp,
  grantHeroXp,
} from "./progression";
export { regenerate, spendEnergy } from "./energy";
export { rollLoot } from "./loot";
export {
  buildHeroConfig,
  statsAtLevel,
  activeSkills,
  autoUnlockCountForLevel,
} from "./heroes";

export type {
  Account,
  HeroInstance,
  HeroTemplate,
  Rarity,
  GameConfig,
  DungeonDef,
  LootTable,
  Rewards,
  DropLogEntry,
  RunResult,
  PlayerLevelUp,
  HeroLevelUp,
  SummonConfig,
  SummonResult,
  UnlockSpellResult,
  HeroLevelConfig,
  SpellUnlockConfig,
  PlayerConfig,
  QuestConfig,
  QuestDef,
  QuestView,
  QuestClaimResult,
  QuestObjectiveKind,
  QuestPeriod,
  RunErrorCode,
} from "./types";
export { RunError } from "./types";
