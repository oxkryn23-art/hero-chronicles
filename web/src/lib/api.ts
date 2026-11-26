/** Thin fetch client for the Hono API. Types mirror the server responses. */

import { withRetry } from "./retry";

// The one shared definition of how a guild lets people in — imported rather
// than retyped, so the client can never disagree with the server about it.
import type { GuildJoinPolicy, GuildRole, TutorialStep } from "../../../src/game/types";
import type { DailyShelfView, DailyBuyResult as DailyBuyView } from "../../../src/game/dailyShop";
export type { DailyShelfView, DailyBuyView };
import type { InviteFacts } from "./social/guildBrowse";
export type { GuildJoinPolicy, GuildRole };

export interface UnitView {
  id: string;
  name: string;
  side: "ally" | "enemy";
  hp: number;
  maxHp: number;
  atb: number;
  alive: boolean;
  effects: string[];
  /** Combat element (the real battle unit's, per its HeroConfig — not a
   *  display-name guess). null for an element-neutral unit. */
  element: Element | null;
  /** An ally's hero instance - display-only, set by the server
   *  (src/server/manual.ts `tagAllies`). Absent on enemies. */
  instanceId?: string;
  /** The dungeon's boss (src/engine/state.ts toView) - present, true, only on the unit its
   *  wave marks; Battle.svelte stands it as the boss (combat/enemyFormation.ts). */
  boss?: boolean;
}

export interface SkillView {
  id: string;
  name: string;
  cooldown: number;
  targetType: "enemy-single" | "all-enemies" | "ally-single" | "all-allies" | "self";
  /** Turns left until this skill is ready (0 = castable now). Present on actorSkills. */
  remaining?: number;
}

export type BattleEvent = Record<string, unknown> & { type: string; turn?: number };

export interface UnitSnapshot {
  id: string;
  name: string;
  side: "ally" | "enemy";
  hp: number;
  maxHp: number;
  alive: boolean;
  /** As on UnitView: an ally's hero instance, display-only. */
  instanceId?: string;
}

/** Reward bundle attached to a finished manual battle (energy spent at start). */
export interface ManualSettlement {
  outcome: "win" | "lose" | "draw";
  rewards: { gold: number; xp: number; scrolls: number; items: Record<string, number>; gear?: GearInstance[] };
  playerLevelUps: Array<{ level: number; rewards: { gold: number; scrolls: number } }>;
  heroLevelUps: Array<{ instanceId: string; level: number }>;
  /** The hero XP each hero that fought received, by instance (`rewards.xp`
   *  is the PLAYER's). Optional so an older server's answer still parses. */
  heroXp?: Array<{ instanceId: string; xp: number; atCap: boolean }>;
  energySpent: number;
}

export type BattleState =
  | {
      status: "awaiting";
      turn: number;
      actorId: string;
      availableSkills: SkillView[];
      /** All the actor's skills incl. on-cooldown (with `remaining`), for the skill bar. */
      actorSkills?: SkillView[];
      allies: UnitView[];
      enemies: UnitView[];
      /** Current dungeon stage / enemy wave (1-based). */
      wave: number;
      /** True when no further waves remain — the boss/final stage. */
      lastWave: boolean;
      /**
       * Who acts after the current actor, decided by the ENGINE's own ATB rule.
       * Never derive this on the client: a UnitView has `atb` but no `spd`, and
       * "highest atb" is a different rule from "fewest ticks to the threshold".
       * Optional so an older server response still parses.
       */
      nextActorId?: string | null;
      /** The next actors after the pending one, by the engine's own rule
       *  (src/engine/preview.ts) - a prediction, for the PC turn order. */
      turnOrder?: string[];
      /** What each damaging skill would deal: skill -> aimed-at unit -> hit
       *  unit -> without / with a crit (src/engine/preview.ts). Drawn only. */
      damagePreview?: Record<string, Record<string, Record<string, { min: number; max: number; kills: boolean }>>>;
      /** The name of every skill the log has used, by id - none not yet cast (src/engine/preview.ts). */
      skillNames?: Record<string, string>;
      /** Damaging skills the mode scales after the decision: the server gives
       *  them no range (no `damagePreview` entry) - nothing is drawn for them.
       *  Empty since the PvP skill checks went (2026-10-18). */
      unrangedSkills?: string[];
      /** The round the pending turn is in, and each projected turn's (src/engine/rounds.ts). */
      round?: number;
      turnRounds?: number[];
      /** The next round the Arena plays a minigame before; null outside the Arena. */
      nextMinigameRound?: number | null;
      log: BattleEvent[];
    }
  | {
      /** An Arena battle waits for its minigame (src/engine/manual.ts ManualMinigame): nobody's turn. */
      status: "minigame";
      n: number;
      round: number;
      turn: number;
      allies: UnitView[];
      enemies: UnitView[];
      wave: number;
      lastWave: boolean;
      turnOrder?: string[];
      turnRounds?: number[];
      skillNames?: Record<string, string>;
      log: BattleEvent[];
    }
  | {
      status: "finished";
      result: {
        outcome: "win" | "lose" | "draw";
        turns: number;
        log: BattleEvent[];
        finalState: UnitSnapshot[];
        survivors: { allies: string[]; enemies: string[] };
      };
      /** Present once the server has settled rewards for this manual battle. */
      rewards?: ManualSettlement;
    };

// --- PvP arena modes (casual vs NPC + ranked live queue) ---------------------

/** The Arena's minigame as the server shows it, and what a client answers (src/game/minigame.ts). */
export type { MinigameView, MinigameChallenge, MinigameAnswer } from "../../../src/game/minigame";
import type { MinigameView, MinigameChallenge, MinigameAnswer } from "../../../src/game/minigame";
import { echoQuery, rememberServerNow } from "./arena/latencyEcho";
import { setTipFacts } from "./tips";

export interface CasualDifficultyView {
  id: "easy" | "medium" | "hard";
  label: string;
  levelScale: number;
  reward: { gold: number; playerXp: number };
}

export interface CasualSettlementView {
  outcome: "win" | "lose" | "draw";
  gold: number;
  playerXp: number;
  playerLevelUps: Array<{ level: number; rewards: { gold: number; scrolls: number } }>;
}

/** A casual match: the same battle shape as PvE, plus its own settlement. */
export type CasualBattleState = BattleState & { rewards?: CasualSettlementView };

export interface CasualMatchView {
  matchId: string;
  difficulty: CasualDifficultyView["id"];
  opponentName: string;
  /** The published scene the match is fought on, drawn by the server (arenaMap.ts); null = none. */
  arenaScene?: string | null;
  state: CasualBattleState;
  /** The minigame running or just over - never its challenge. */
  minigame?: MinigameView | null;
  /** The next minigame, with its reward (the turn order marks it). */
  nextMinigame?: { n: number; round: number; reward: "fury" | "bulwark" | "haste" } | null;
  serverNow?: number;
}

export interface LiveSettlementView {
  outcome: "win" | "lose" | "draw";
  ratingBefore: number;
  ratingAfter: number;
  /** Gold credited for a ranked win (capped per day on the server); 0 on a loss, a draw, training and over the cap. */
  gold: number;
  points: number;
  /**
   * Why a WIN paid nothing (pvpRewardGate.ts): too few turns, too short a
   * fight, or these two accounts' paid wins for today are used up. Absent
   * otherwise - except "training" (the Training Bot) and "linked" (one address
   * or device), which come on every outcome: nothing moved for either side.
   */
  unrewarded?: "short-match" | "too-fast" | "pair-cap" | "linked" | "training";
  /** An event match (trial.ts): its points on the event's ladder. */
  trial?: TrialSettlementView;
}

/** The Agent's three levels (trialAgent.ts). */
export type AgentDifficulty = "apprentice" | "veteran" | "champion";

/** An event match's result for you (trial.ts TrialSettlement). */
export interface TrialSettlementView {
  outcome: "win" | "lose" | "draw";
  points: number;
  streak: number;
  total: number;
  rewardedLeft: number;
  decidedBy: "battle" | "hp" | "forfeit";
  unrewarded?: "daily-limit" | "linked-accounts" | "short-match" | "opponent-cap" | "excluded" | "event-over";
}

/** One hero of an event match's drawn four (pvp-live.ts TrialHeroView). */
export interface TrialHeroView {
  heroId: string;
  name: string;
  element: string;
  cls: string;
  rarity: string;
  level: number;
  stats: { hp: number; atk: number; def: number; spd: number };
  skills: SkillRef[];
}

/** An event match's fours and opponent, while it previews and after. */
export interface TrialMatchInfo {
  mode: "pvp" | "agent";
  difficulty: AgentDifficulty | null;
  /** The Agent's portrait: a hero id whose art stands for it. */
  portrait: string | null;
  yours: TrialHeroView[];
  theirs: TrialHeroView[];
}

/** One row of the event's ladder. */
export interface TrialLadderRow {
  rank: number;
  accountId: string;
  name: string;
  points: number;
  wins: number;
  losses: number;
  bestStreak: number;
}

/** The Event window's content (GET /api/trial, trial.ts TrialView). */
export interface TrialView {
  phase: "none" | "upcoming" | "running" | "paused" | "ended";
  name: string;
  startsAt: number | null;
  endsAt: number | null;
  serverNow: number;
  ladder: TrialLadderRow[];
  me: {
    rank: number | null;
    points: number;
    wins: number;
    losses: number;
    streak: number;
    bestStreak: number;
    matches: number;
    rewardedToday: number;
    dailyLimit: number;
    excluded: boolean;
    final: { rank: number; points: number; gold: number; premiumScrolls: number; title?: string } | null;
  };
  prizes: Array<{ fromRank: number; toRank: number; gold: number; premiumScrolls: number; title?: string }>;
  participation: { minMatches: number; gold: number };
  points: { pvpWin: number; agentWin: Record<AgentDifficulty, number>; loss: number; streakStep: number; streakMax: number };
  agents: Array<{ difficulty: AgentDifficulty; name: string; portrait: string; winPoints: number }>;
}

/** The pick before a ranked fight, as you see it (pvp-live.ts LivePickView). */
export interface LivePickView {
  endsInMs: number;
  size: number;
  yours: string[];
  locked: boolean;
  /** Only whether the opponent has locked - never what they picked. */
  opponentLocked: boolean;
}

export interface LiveMatchView {
  matchId: string;
  /** "trial" = the launch event: drawn fours, the event's own ladder. */
  kind?: "ranked" | "trial";
  /** "picking" until both teams are set; `state` is null until then (an event match: its preview). */
  phase: "picking" | "fighting";
  pick?: LivePickView;
  /** An event match: both drawn fours and who the opponent is. */
  trial?: TrialMatchInfo;
  /** Which engine side YOU are. When "enemy", the client mirrors the arena. */
  youSide: "ally" | "enemy";
  opponentName: string;
  opponentRating: number;
  opponentId: string;
  opponentAvatarUrl: string | null;
  yourTurn: boolean;
  turnEndsInMs: number;
  /** The opponent has not been heard from for a few seconds (a reload, a lost connection). */
  opponentAway: boolean;
  /** While away: ms until the server settles the match as their forfeit; null while they are here. */
  opponentForfeitInMs?: number | null;
  /** Their turns in a row the AI took; at `missedTurnsBeforeForfeit` they forfeit. */
  opponentMissedTurns?: number;
  /** Their screen is still building the fight: their turns wait for them, up to the server's grace. */
  opponentLoading?: boolean;
  missedTurnsBeforeForfeit?: number;
  /** The published scene the match is fought on, the same for both players (arenaMap.ts); null = none. */
  arenaScene?: string | null;
  state: BattleState | null;
  /** The minigame running or just over - never its challenge. */
  minigame?: MinigameView | null;
  /** The next minigame, announced a round ahead, with its reward. */
  nextMinigame?: { n: number; round: number; reward: "fury" | "bulwark" | "haste" } | null;
  serverNow?: number;
  settlement?: LiveSettlementView;
}

/** The guild numbers the client shows before the server enforces them. */
export interface GuildConfigView {
  createCostGold: number;
  memberCap: number;
  minRunsForSocial: number;
  /** The longest description the server keeps; it cuts anything longer itself. */
  descriptionMaxLen: number;
}

/** The PvP numbers the client shows (the server decides everything they describe). */
export interface PvpConfigView {
  /** The Arena's minigames: on, and how long their results stay on screen. */
  minigame?: { enabled: boolean; resultMs: number };
  casualEnergyCost: number;
  turnTimeoutMs: number;
  /** What a ranked win must clear to be paid — quoted back in the result panel. */
  minTurnsForReward: number;
  minFightMs: number;
  maxRewardedWinsPerPairPerDay: number;
}

export interface RankedQueueView {
  status: "idle" | "queued" | "matched";
  /** queued: ranked's queue or the event's. */
  mode?: "ranked" | "trial";
  waitedMs?: number;
  range?: number;
  match?: LiveMatchView;
}

/** The full 8-stat block shown in unit popups / the Equipment stat bar. */
export interface UnitStat {
  hp: number; atk: number; def: number; spd: number;
  critRate: number; critDmg: number; acc: number; res: number;
}
/** A status effect a skill applies, as the engine models it. */
export interface SkillEffectRef {
  type: string;
  duration: number;
  chance: number;
  value: number | null;
  apply: "primary-target" | "self" | "all-enemies" | "all-allies";
  /** A drawn effect: every candidate (one is drawn per cast). */
  oneOf?: string[] | null;
  /** Attempted only when the cast (or, in an AoE, that target) crits. */
  onCrit?: boolean;
}

/**
 * A skill plus its REAL mechanics. There is no authored description text in
 * this project, so the spell-info popup is generated from these numbers —
 * never fabricated prose.
 */
export interface SkillRef {
  id: string;
  name: string;
  cooldown?: number;
  targetType?: string;
  hits?: number;
  damageMultiplier?: number | null;
  /** The whole spell's damage split over its hits (%); its length is the hit count. */
  hitSplit?: number[] | null;
  /** The split, and so the hit count, on a crit. */
  critHitSplit?: number[] | null;
  /** The caster heals this % of the HP its hits remove. */
  drainPct?: number | null;
  /** Every fallen ally, any wave, stands up again with this % of its max HP. */
  revivePct?: number | null;
  healMultiplier?: number | null;
  effects?: SkillEffectRef[];
}

export interface DungeonEnemy {
  heroId: string;
  level: number;
  name: string;
  element: Element | null;
  /** Display-only role for the "Type" row (monsters have no real class). */
  heroClass: HeroClass | null;
  stats: UnitStat | null;
  skills: SkillRef[];
}
export interface DungeonView {
  id: string;
  name: string;
  /** Normal-mode energy price. */
  energyCost: number;
  /** Hard-mode energy price (one price for every dungeon, config.dungeonEnergy). */
  hardEnergyCost: number;
  enemies: DungeonEnemy[];
  /** Bare monster ids this dungeon fields on a LATER wave (stages 2..N) that
   *  aren't already in `enemies` (wave 1) — a sprite-warmup hint, nothing
   *  more (no level/stats — see the server's own comment on this field).
   *  Empty for a single-wave dungeon. */
  laterWaveHeroIds: string[];
  /** The chapter's boss this fight ends on, when it is a chapter's boss
   *  fight (Lord's Grave's lich); null otherwise (src/game/regionStages.ts
   *  fightBoss). */
  boss: DungeonEnemy | null;
  /** Region-menu rows whose fight is not the config's - a published scene, or
   *  a row with a fight of its own (Nelychbo 1-1): what that row fields
   *  instead, as the battle resolves it (GameService.fightAt). A row missing
   *  here plays the fields above. */
  rows?: Record<number, LocationFight>;
}
/** What a location's fight shows before it starts: its first wave, the later waves' ids, its boss. */
export type LocationFight = Pick<DungeonView, "enemies" | "laterWaveHeroIds" | "boss">;

export type Rarity = "common" | "rare" | "epic" | "legendary" | "mythical";

/** Mirrors src/types/entities.ts's Element — see its own doc comment for the
 * ring + light/dark-pair relationship. */
export type Element = "fire" | "water" | "wind" | "earth" | "ice" | "lightning" | "light" | "dark";
/** Cosmetic hero class — gates which gear a hero can equip + relabels "Attack". */
export type HeroClass = "mage" | "hunter" | "warrior" | "cleric";
/** The 6 equipment slots. ALL are class-restricted. */
export type GearSlot = "weapon" | "armor" | "boots" | "gloves" | "helmet" | "ring";
/** The substat pool a gear slot may roll from — any of the 8 combat stats. */
export type GearStatKey = "hp" | "atk" | "def" | "spd" | "critRate" | "critDmg" | "acc" | "res";
export type EquippedGear = Partial<Record<GearSlot, string>>;

export interface GearInstance {
  id: string;
  slot: GearSlot;
  rarity: Rarity;
  /** Which class this piece is restricted to. */
  class: HeroClass;
  /** Minimum HERO level (not player level) required to equip this piece. */
  requiredLevel: number;
  /** The art this piece is drawn with — an id in the item catalog (see itemIcons.ts). */
  itemId: string;
  /** Rolled substats — 1 (common) to 5 (mythical), each a distinct (stat, flavor). */
  substats: { stat: GearStatKey; percent: boolean; value: number }[];
  /** Weapon-only innate base damage (folds into ATK). */
  baseDamage?: number;
  /** Enhancement level, 0..5 (the Upgrade building). The numbers above are
   *  already AT this level: the server adds what it gives (gear.ts enhancedGear). */
  level?: number;
  /** Gold this piece would sell for right now (server-computed, deterministic per piece). */
  sellPrice?: number;
}

export interface HeroView {
  instanceId: string;
  heroId: string;
  name: string;
  rarity: Rarity;
  element: Element | null;
  /** Cosmetic class (null for anything without one — playable heroes always have one). */
  class: HeroClass | null;
  /** Player-set favourite. Display-only: it decides sort order in a roster
   *  (BattlePrep lists favourites first) and nothing else. */
  favorite: boolean;
  level: number;
  maxLevel: number;
  unlockedSpells: number;
  maxSpells: number;
  equipped: EquippedGear;
  /** Geared 8-stat block + unlocked skills, for the unit detail popup. */
  stats: UnitStat | null;
  /** The SAME 8-stat block WITHOUT gear applied — lets the Equipment screen's
   *  gear selector simulate a candidate item's full stat impact client-side. */
  baseStats: UnitStat | null;
  skills: SkillRef[];
}

export interface ChatMessage {
  id: string;
  /** null once the author deleted their account — the message itself stays. */
  accountId: string | null;
  name: string;
  text: string;
  createdAt: number;
}

/** A chat poll's answer: either what is new, or "start over from this". */
export interface ChatDelta {
  /** true = `messages` is the whole buffer and replaces what you have. */
  full: boolean;
  rev: number;
  cursor: number;
  messages: ChatMessage[];
}

/** A private-message poll's answer (src/game/dm.ts DmDelta). Same contract as ChatDelta, no revision. */
export interface DmDelta {
  full: boolean;
  cursor: number;
  messages: ChatMessage[];
}

/** One of the caller's conversations with a friend. */
export interface DmConversation {
  /** The friend's account id. */
  id: string;
  name: string;
  unread: number;
  lastAt: number;
}

export interface DmListView {
  conversations: DmConversation[];
  unread: number;
}

export interface NotificationItem {
  id: string;
  type: "arena-attacked" | "war-result" | "info";
  text: string;
  createdAt: number;
  read: boolean;
}

export interface ReplaySummary {
  id: string;
  kind: "manual" | "arena";
  opponent: string;
  outcome: "win" | "lose" | "draw";
  turns: number;
  createdAt: number;
}
export interface ReplayDetail extends ReplaySummary {
  accountId: string;
  battle: {
    seed: string | number;
    outcome: "win" | "lose" | "draw";
    turns: number;
    log: BattleEvent[];
    survivors: { allies: string[]; enemies: string[] };
    finalState: UnitSnapshot[];
  };
}

export interface HeroSellResult {
  gold: number;
  sold: string[];
  prices: { instanceId: string; gold: number }[];
}

export interface HeroSellQuote {
  gold: number;
  prices: { instanceId: string; gold: number }[];
}

// --- the Upgrade building (src/game/upgrade.ts; the shapes are the server's) ---
export interface UpgradeCost {
  gold: number;
  /** Iron (`upgradeq1`) and Rekin metal (`upgradeq2`) counts. */
  iron: number;
  rekin: number;
}
/** A piece's numbers as the server computes them, at a given enhancement level. */
export interface GearNumbers {
  requiredLevel: number;
  substats: GearInstance["substats"];
  baseDamage?: number;
}
export interface EnhanceQuote {
  gearId: string;
  level: number;
  maxLevel: number;
  nextLevel: number | null;
  chancePct: number | null;
  cost: UpgradeCost | null;
  current: GearNumbers;
  next: GearNumbers | null;
  onFail: "kept";
}
export interface RarityQuote {
  gearId: string;
  from: Rarity;
  to: Rarity | null;
  chancePct: number | null;
  cost: UpgradeCost | null;
  blocked: "max-rarity" | "equipped" | null;
  current: GearNumbers;
  next: (GearNumbers & { newSubstats: number }) | null;
  onFail: "destroyed";
}
export interface UpgradeQuote {
  enhance: EnhanceQuote;
  rarity: RarityQuote;
}
export interface UpgradeResult {
  kind: "enhance" | "rarity";
  gearId: string;
  success: boolean;
  destroyed: boolean;
  chancePct: number;
  cost: UpgradeCost;
  before: { level: number; rarity: Rarity };
  after: { level: number; rarity: Rarity } | null;
  gear: GearInstance | null;
  roll: number;
}

export interface FuseResult {
  targetId: string;
  levelBefore: number;
  levelAfter: number;
  xpGained: number;
  consumed: string[];
  levelUps: Array<{ instanceId: string; level: number }>;
}

export interface QuickPlayView {
  runId: string;
  dungeonId: string;
  energySpent: number;
  rewards: { gold: number; xp: number; scrolls: number; items: Record<string, number>; gear: GearInstance[] };
  dropLog: unknown[];
  playerLevelUps: Array<{ level: number; rewards: { gold: number; scrolls: number } }>;
  heroLevelUps: Array<{ instanceId: string; level: number }>;
}

/** What a redeemed code grants — mirrors `RedeemCodeReward` in game/redeem.ts. */
export interface RedeemCodeReward {
  gold?: number;
  scrolls?: number;
  premiumScrolls?: number;
  energy?: number;
  items?: Record<string, number>;
}

/** Another player's public profile — what `GET /api/players/:id` returns. */
export interface PublicProfile {
  accountId: string;
  name: string;
  playerLevel: number;
  pvpRating: number;
  guild: { id: string; name: string; tag: string } | null;
  avatarUrl: string | null;
}

export interface AccountView {
  id: string;
  name: string;
  /** True until the player has chosen a unique display name (web prompts for one). */
  needsName: boolean;
  /** Uploaded profile photo URL, or null when the generated avatar is used. */
  avatarUrl: string | null;
  /** Local dev tools enabled server-side (e.g. the instakill button). Off in live builds. */
  devTools: boolean;
  gold: number;
  energy: number;
  energyCap: number;
  scrolls: number;
  premiumScrolls: number;
  playerLevel: number;
  guild: { id: string; name: string; tag: string } | null;
  pvpRating: number;
  pvpWins: number;
  pvpLosses: number;
  /** The offline Arena's private defense team (the Heroes screen's DEFENSE tab). */
  defenseTeam: string[];
  /** The guild-war defense team (My Guild's DEFENSE TEAM tab), stored apart from the Arena one. */
  guildDefenseTeam: string[];
  arena: { points: number };
  playerXp: number;
  playerXpPerLevel: number;
  /** Player level that unlocks the Sacrifice Hall (config.fuse.unlockLevel). */
  sacrificeUnlockLevel: number;
  /** Player level that unlocks the Upgrade building (config.gear.upgrade.unlockLevel). */
  upgradeUnlockLevel: number;
  playerMaxLevel: number;
  autoplayUnlocked: boolean;
  /** The autoplay unlock's Gold price (config.autoplay.unlockCost). */
  autoplayUnlockCost: number;
  pity: number;
  pityThreshold: number;
  freeRollReady: boolean;
  freeRollInMs: number;
  spellTiers: Array<{ requiredLevel: number; goldCost: number }>;
  activeTeam: string[];
  /** The support identifier shown in profile settings (`XXXX-XXXX`). */
  publicCode: string | null;
  /** Wins per dungeon — quick play unlocks at `quickPlayUnlockWins`. */
  dungeonWins: Record<string, number>;
  /** World-map region ids (Start.js's own ids) permanently unlocked. */
  unlockedRegions: string[];
  /** Chapters finished, server-written (config.progression.chapters ids). */
  completedChapters?: string[];
  /** Region-menu progress, server-written: per island the highest row cleared
   *  on normal and on hard (src/game/stageGate.ts). */
  stageClears: Record<string, { normal: number; hard: number }>;
  /** The onboarding tutorial is finished - the Arena opens on it. */
  tutorialDone: boolean;
  /** The knight's word after the first lost PvE fight is waiting to be shown. */
  lossTipDue?: boolean;
  /** Wins a dungeon needs before its quick play unlocks. */
  quickPlayUnlockWins: number;
  /** Owned gear/runes (equipped or not), each at its enhancement level. */
  gear: GearInstance[];
  /** Material/item counts (upgradeq1/upgradeq2: the Upgrade building's iron and Rekin metal). */
  items: Record<string, number>;
  /** Tower progress: highest floor cleared + the next floor to climb. */
  tower: { floor: number; next: number };
  /** In-app notification feed (unread count + items). */
  notifications: { unread: number; items: NotificationItem[] };
  /** What waits behind the village's side icons (src/game/badges.ts). */
  /**
   * What waits behind the village's icons (src/game/badges.ts): counts, and
   * the Event's unseen news as its key. The HUD draws one badge for any of
   * them (alerts.ts), never the number.
   */
  badges?: { quests: number; friends: number; guild: number; event?: string | null };
  /** The launch event while it runs (trial.ts notice): the village's notice. */
  event?: { name: string; endsAt: number } | null;
  /** Titles the event's final ladder gave this account. */
  eventTitles?: Array<{ eventId: string; title: string; rank: number; at: number }>;
  /** Onboarding tutorial state (active until all steps are done). */
  tutorial: {
    active: boolean;
    step: number;
    totalSteps: number;
    /** The step to show, straight from the server's config (see TutorialStep). */
    current: TutorialStep | null;
    /** The tutorial's own fight starts free now (src/game/tutorialFight.ts); absent from an older server. */
    fightFree?: boolean;
  };
  heroes: HeroView[];
}

export interface TutorialAdvanceResult {
  step: number;
  done: boolean;
  reward: { gold: number; scrolls: number; energy: number } | null;
  /** The piece the step handed over (the chest step's ring). */
  gear?: GearInstance;
}

/** One of the goods shop's items (src/game/goodsShop.ts), priced in Gold. */
export interface CatalogItemView {
  item: string;
  /** In Gold. */
  price: number;
  available: boolean;
  perDay: number;
  usedToday: number;
  describe: string;
  /** Server-authored reason it can't be bought (SOLD OUT TODAY / OWNED / LEVEL n). */
  unavailableLabel?: string;
  /** A real daily allowance (src/game/goodsShop.ts); `nextBackInMs` runs from this answer's arrival. */
  dailyLimit?: { left: number; perDay: number; nextBackInMs: number | null };
}
export interface CatalogView {
  items: CatalogItemView[];
}
/** A goods buy's answer: `replayed` when this request id had already bought it. */
export interface GoodsBuyView {
  item: string;
  goldSpent: number;
  /** The Gold balance after the spend. */
  gold: number;
  replayed: boolean;
}

export interface SummonResultView {
  summonId: string;
  free: boolean;
  premium: boolean;
  rarity: Rarity;
  heroId: string;
  name: string;
  instanceId: string;
  pityBefore: number;
  pityAfter: number;
  pityForced: boolean;
}

export type QuestPeriod = "daily" | "weekly" | "monthly";

export interface QuestView {
  id: string;
  period: QuestPeriod;
  description: string;
  target: number;
  progress: number;
  complete: boolean;
  claimed: boolean;
  reward: { energy?: number; gold?: number; scrolls?: number };
}

export interface AllQuestsView {
  daily: QuestView[];
  weekly: QuestView[];
  monthly: QuestView[];
  /** Until each period's next reset, in ms, from the server's clock (src/game/quest.ts).
   *  Absent only on App's empty list before the first answer arrives. */
  msToReset?: Record<QuestPeriod, number>;
}

// --- guilds -----------------------------------------------------------------
export interface GuildListItem {
  id: string;
  name: string;
  tag: string;
  leaderName: string;
  memberCount: number;
  memberCap: number;
  level: number;
  elo: number;
  /** "open" (walk in) or "request" (the leader accepts). */
  joinPolicy: GuildJoinPolicy;
}

/** One request this player has waiting, from their own side. */
export interface GuildJoinRequestView {
  guildId: string;
  guildName: string;
  requestedAt: number;
  pending: number;
}

// --- leaderboards -----------------------------------------------------------
export interface PlayerRankRow {
  rank: number;
  id: string;
  name: string;
  level: number;
  /** An uploaded photo, or null - socialArt.ts's playerAvatar picks a stand-in. */
  avatarUrl?: string | null;
  elo: number;
  wins: number;
  losses: number;
}
export interface GuildRankRow {
  rank: number;
  id: string;
  name: string;
  tag: string;
  level: number;
  elo: number;
  memberCount: number;
}
export type PlayerSort = "elo" | "level";
export interface GuildMemberView {
  id: string;
  name: string;
  level: number;
  /** An uploaded photo, or null - socialArt.ts's playerAvatar picks a stand-in. */
  avatarUrl?: string | null;
  isLeader: boolean;
  /** Their rank (src/game/guildRoles.ts). */
  role: GuildRole;
  /** Their ranked Elo. Absent from a server older than 2026-10-18. */
  elo?: number;
  /** Online and last seen (src/game/presence.ts). Absent from a server older than 2026-11-12. */
  presence?: Presence;
}
export interface GuildJoinRequestRow {
  accountId: string;
  name: string;
  level: number;
  /** An uploaded photo, or null - socialArt.ts's playerAvatar picks a stand-in. */
  avatarUrl?: string | null;
  /** When they asked (server clock, ms). */
  at: number;
}

export interface GuildView {
  id: string;
  name: string;
  tag: string;
  leaderId: string;
  leaderName: string;
  memberCount: number;
  memberCap: number;
  level: number;
  elo: number;
  members: GuildMemberView[];
  /** How players get in. */
  joinPolicy: GuildJoinPolicy;
  /** The guild's own words, plain text ("" when nobody has written any). */
  description: string;
  /** The caller's own rank - present only when the caller is a member. */
  myRole?: GuildRole;
  /** Who is waiting — present only when the caller may answer requests. */
  joinRequests?: GuildJoinRequestRow[];
  /** Invitations still open — present only when the caller may invite. */
  invites?: GuildJoinRequestRow[];
  createdAt: number;
}
/** An invitation waiting for this player (GET /api/guilds/invites/mine). */
export type GuildInviteView = InviteFacts;
export interface WarReport {
  myGuild: string;
  targetGuild: string;
  myWins: number;
  theirWins: number;
  outcome: "win" | "lose" | "draw";
  eloDelta: number;
  /** The Gold paid to each winning member. */
  reward: number;
  /** Why the war paid nobody (guild.ts WarReport.unrewarded); absent when it paid or drew. */
  unrewarded?: "no-contest" | "guild-pair-cap";
  battles: Array<{ attacker: string; defender: string; outcome: "win" | "lose" | "draw" }>;
}

// --- friends ----------------------------------------------------------------
export interface FriendRow {
  id: string;
  name: string;
  level: number;
  /** An uploaded photo, or null - socialArt.ts's playerAvatar picks a stand-in. */
  avatarUrl?: string | null;
  /** How long a pending request has waited (ms). Absent on a friend row. */
  waitingMs?: number;
  /** Online and last seen, from the server's sessions - friend rows only (src/game/presence.ts). */
  presence?: Presence;
}
/**
 * Whether a player is online and how long ago they were last seen, measured
 * on the server (src/game/presence.ts). `lastSeenAgoMs: null` = the server
 * does not know since when.
 */
export interface Presence {
  online: boolean;
  lastSeenAgoMs: number | null;
}
export interface FriendsView {
  /** How many incoming requests this account can hold at once. */
  maxIncoming: number;
  friends: FriendRow[];
  incoming: FriendRow[];
  outgoing: FriendRow[];
}

/** GET /api/stats: the landing page's counts. */
export interface StatsView {
  total: number;
  live: number;
}

// --- arena shop --------------------------------------------------------------
export interface ArenaShopItem {
  item: string;
  cost: number;
  describe: string;
  gold?: number;
  scrolls?: number;
  energy?: number;
}

/** The server's sacrifice quote. `projection` is there when a target was
 *  named: where that hero would stand after the XP (progression.ts). */
export interface SacrificeQuote {
  xp: number;
  perHero: { instanceId: string; xp: number }[];
  projection?: {
    targetId: string;
    levelBefore: number;
    xpBefore: number;
    levelAfter: number;
    xpAfter: number;
    xpPerLevel: number;
    maxLevel: number;
  };
}

// --- session (x-session header; persisted in localStorage) -------------------
const SESSION_KEY = "hc_session";
let sessionToken: string | null =
  typeof localStorage !== "undefined" ? localStorage.getItem(SESSION_KEY) : null;

export function setSession(token: string): void {
  sessionToken = token;
  try { localStorage.setItem(SESSION_KEY, token); } catch { /* ignore */ }
}
export function clearSession(): void {
  sessionToken = null;
  try { localStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
}
export function hasSession(): boolean {
  return !!sessionToken;
}
/** The token itself — only for devAccountSwitch.ts, which parks it to come back to. */
export function currentSession(): string | null {
  return sessionToken;
}

/**
 * This browser's device id (`x-device`): a random id made once and kept in
 * localStorage. The server stores it only as a hash, beside the accounts it
 * has seen it with (src/game/abuse.ts), so the operator can see several
 * accounts played from one browser. It says nothing about the person, and a
 * browser that refuses storage simply sends a new one each load.
 */
const DEVICE_KEY = "hc_device";
const deviceId: string = (() => {
  try {
    const kept = localStorage.getItem(DEVICE_KEY);
    if (kept && /^[A-Za-z0-9_-]{16,64}$/.test(kept)) return kept;
    const made = crypto.randomUUID().replace(/-/g, "");
    localStorage.setItem(DEVICE_KEY, made);
    return made;
  } catch {
    return "";
  }
})();

/**
 * This PAGE's id (`x-tab`), made fresh on every load - a reload is a new
 * window, and that is what it is to the server: one window plays a fight
 * (src/server/tabClaims.ts). Never stored: a duplicated tab copies
 * sessionStorage, and two windows with one id would both be "the" window.
 */
export const TAB_ID: string = (() => {
  try {
    return `t${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  } catch {
    return `t${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`.slice(0, 32);
  }
})();

/**
 * Who hears that a fight of this account is played in another window
 * (BATTLE_OTHER_TAB): App sends the player back to the menu. Told from any
 * request - a poll that swallows its errors included.
 */
let otherTabListener: ((message: string) => void) | null = null;
export function onBattleElsewhere(fn: ((message: string) => void) | null): void {
  otherTabListener = fn;
}

const rawFetch = fetch; // captured so the session wrapper below isn't self-recursive
/**
 * What the player reads when the server cannot be reached at all - the
 * browser's own "Failed to fetch" (Chrome), "NetworkError when attempting to
 * fetch resource." (Firefox) or "Load failed" (Safari) said nothing a player
 * could act on (the tutorial's steps 7, 13, 19 and every toast after a drop).
 */
export const CONNECTION_LOST_MESSAGE = "Connection lost. Check your connection and try again.";
export const CONNECTION_LOST = "CONNECTION_LOST";

/** fetch's own rejection for a request that never got an answer (not an abort, which is the caller's). */
function unreachable(e: unknown): boolean {
  return e instanceof TypeError;
}

/** A GET is asked again this long after a dropped connection, before the error stands. */
export const GET_RETRY_WAITS_MS = [500, 1500] as const;

/**
 * fetch + the x-session header (when we have a session) + the device id + this page's id.
 * A request the server never answered rejects with an ApiError(CONNECTION_LOST);
 * a GET - which changes nothing - is asked again first (GET_RETRY_WAITS_MS).
 */
function req(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (sessionToken) headers.set("x-session", sessionToken);
  if (deviceId) headers.set("x-device", deviceId);
  headers.set("x-tab", TAB_ID);
  const send = () =>
    rawFetch(path, { ...init, headers }).catch((e: unknown) => {
      throw unreachable(e) ? new ApiError(CONNECTION_LOST_MESSAGE, CONNECTION_LOST, 0) : e;
    });
  if ((init.method ?? "GET").toUpperCase() !== "GET") return send();
  return withRetry(send, { waits: GET_RETRY_WAITS_MS, retryIf: (e) => e instanceof ApiError && e.code === CONNECTION_LOST });
}

/** An API failure that keeps the server's own error CODE, not just its text. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** An Arena response: remember its `serverNow` for the next request's echo (arena/latencyEcho.ts). */
function heardNow<T extends { serverNow?: number }>(v: T): T {
  rememberServerNow(v.serverNow);
  return v;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    if (res.status === 401) clearSession(); // stale session -> force re-auth
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    // The code matters to callers: RATE_LIMITED is transient and worth retrying,
    // where every other failure is a real refusal. Throwing a bare Error (as
    // this did) made the two indistinguishable, so the autoplay loop treated a
    // momentary 429 as "autoplay is not unlocked" and switched itself off.
    if (body.code === "BATTLE_OTHER_TAB") otherTabListener?.(body.error ?? "This fight is being played in another window.");
    throw new ApiError(body.error ?? `HTTP ${res.status}`, body.code ?? null, res.status);
  }
  return res.json() as Promise<T>;
}

/** What GET /api/resume hands back: the fight this account is in, the server's own state of it. */
export type ResumeView =
  | { kind: "live"; match: LiveMatchView }
  | { kind: "casual"; match: CasualMatchView }
  | {
      kind: "pve";
      battleId: string;
      dungeonId: string;
      /** The region-menu row it was started as; null for a Tower floor. */
      stage: { island: string; row: number; difficulty: "normal" | "hard" } | null;
      tower: number | null;
      state: BattleState;
    }
  | { kind: null };

export const api = {
  dungeons: () => req("/api/dungeons").then(json<DungeonView[]>),
  // The loading screen's tips quote the server's own numbers (tips.ts setTipFacts).
  account: () => req("/api/account").then(json<AccountView>).then((a) => { setTipFacts(a); return a; }),
  // `location` is the numbered region-stage (Adventure's region-menu row) —
  // lets the server look for a published Sprite Lab scene for THIS dungeon's
  // own roster (scene-dungeon.ts, on every server). Purely opaque to the
  // client. It is also the row the server's stage gate checks
  // (src/game/stageGate.ts).
  startBattle: (dungeonId: string, team?: string[], location?: number, difficulty: "normal" | "hard" = "normal") =>
    req("/api/battles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dungeonId, team, location, difficulty }),
    }).then(json<{ battleId: string; state: BattleState }>),
  towerBattle: () =>
    req("/api/tower/battle", { method: "POST" }).then(
      json<{ battleId: string; floor: number; state: BattleState }>,
    ),
  submit: (battleId: string, skillId: string, targetId: string) =>
    req(`/api/battles/${battleId}/actions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ skillId, targetId }),
    }).then(json<BattleState>),
  unlockAutoplay: () =>
    req("/api/autoplay/unlock", { method: "POST" }).then(
      json<{ accountId: string; autoplayUnlocked: boolean; goldSpent: number }>,
    ),
  autoStep: (battleId: string) =>
    req(`/api/battles/${battleId}/auto-step`, { method: "POST" }).then(json<BattleState>),
  /** Give a PvE fight up (QUIT): the server settles it as a loss - the finished state, with the defeat's rewards. */
  forfeit: (battleId: string) =>
    req(`/api/battles/${battleId}/forfeit`, { method: "POST" }).then(json<BattleState>),
  /** Dev-only (DEV_TOOLS): one-shot the current enemy wave of your own battle. */
  instakill: (battleId: string) =>
    req(`/api/battles/${battleId}/instakill`, { method: "POST" }).then(json<BattleState>),
  /** Dev-only (DEV_TOOLS): set every living enemy in your own battle to 1 HP. */
  setOneHp: (battleId: string) =>
    req(`/api/battles/${battleId}/dev-sethp1`, { method: "POST" }).then(json<BattleState>),
  /** Dev-only (DEV_TOOLS): arm your battle's next attack as a guaranteed crit. */
  armForceCrit: (battleId: string) =>
    req(`/api/battles/${battleId}/dev-forcecrit`, { method: "POST" }).then(json<BattleState>),
  /** Dev-only (DEV_TOOLS): credit gold and scrolls to your own account (free test currency). */
  devGrant: () =>
    req("/api/dev/grant", { method: "POST" }).then(
      json<{ gold: number; scrolls: number; premiumScrolls: number }>,
    ),
  /** Sprite Lab (DEV_TOOLS): mirror the developer's map folder (assets/Combat/maps/UpscaleOff)
   *  into web/public + rebuild the picker index from it (idempotent; follows renames and deletes). */
  syncBackgrounds: () =>
    req("/api/dev/sync-backgrounds", { method: "POST" }).then(
      json<{ count: number; backgrounds: { label: string; url: string; picker?: boolean }[]; found: boolean; added: string[]; removed: string[] }>,
    ),
  /** Sprite Lab: all server-synced authored battle scenes (keyed dungeon-loc-part). */
  officialScenes: () => req("/api/official-scenes").then(json<Record<string, unknown>>),
  /**
   * Sprite Lab / Try Spells (DEV_TOOLS): publish PART of a scene - what this
   * step changed. The server applies it onto the scene it holds
   * (src/game/official-scene-patch.ts) and answers with the scene it made.
   * There is no whole-scene publish here on purpose: built from a browser's
   * own copy, it put back whatever that copy happened to hold.
   */
  patchOfficialScene: (key: string, patch: unknown) =>
    req("/api/official-scenes/patch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, patch }),
    }).then(json<{ ok: boolean; scene: Record<string, unknown> }>),
  summon: (free: boolean, premium: boolean = false) =>
    req("/api/summon", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ free, premium, summonId: crypto.randomUUID() }),
    }).then(json<SummonResultView>),
  /** The "×10" pull — ten sequential summons in one call (revealed one-by-one client-side). */
  summonX10: (premium: boolean = false) =>
    req("/api/summon/x10", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ premium, batchId: crypto.randomUUID() }),
    }).then(json<{ batchId: string; pulls: SummonResultView[] }>),
  unlockSpell: (instanceId: string) =>
    req("/api/spells/unlock", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceId, unlockId: crypto.randomUUID() }),
    }).then(json<{ instanceId: string; spellIndex: number; spellId: string; goldSpent: number }>),
  setTeam: (instanceIds: string[]) =>
    req("/api/team", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceIds }),
    }).then(json<{ accountId: string; activeTeam: string[] }>),
  // The offline Arena's defense team (POST /api/team/defense) - until the
  // guild war got its own (setGuildDefenseTeam below) this one list was the
  // guild-war team too. This object used to
  // ALSO have a second property literally named `setDefenseTeam` — the old
  // async-PvP-ladder arena defense team (POST /api/pvp/defense) — and a
  // later duplicate key silently wins in JS, so THIS one was being shadowed
  // by that arena one, and every call here actually hit /api/pvp/defense
  // (found live — an empty-team removal 400'd, since the arena route
  // rejects an empty team while this one deliberately allows it; a
  // non-empty add happened to 200 either way, which is what made the bug
  // hide during the very first test). No lint rule caught it — this repo
  // has no ESLint at all (no config, no dep in either package.json) and
  // `tsc --noEmit` did not flag it either (confirmed empirically: it passed
  // clean with the duplicate key still in place). `no-dupe-keys`-class lint
  // coverage would be worth adding at some point. Fixed at the time by
  // renaming the arena one to `setArenaDefenseTeam`; that whole old-ladder
  // property has since been removed outright, so this is now simply the
  // only `setDefenseTeam` in the object — no more collision possible.
  // Mark/unmark ONE hero as a favourite (POST /api/heroes/favorite). Takes the
  // value to set, never a toggle — see the server-side setter's own comment:
  // a toggle's result would depend on how many times the request arrived.
  setHeroFavorite: (instanceId: string, favorite: boolean) =>
    req("/api/heroes/favorite", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceId, favorite }),
    }).then(json<{ accountId: string; instanceId: string; favorite: boolean }>),
  setDefenseTeam: (instanceIds: string[]) =>
    req("/api/team/defense", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceIds }),
    }).then(json<{ accountId: string; defenseTeam: string[] }>),
  // The guild-war defense team (POST /api/team/guild-defense): its own list,
  // validated and stored exactly like the Arena one above.
  setGuildDefenseTeam: (instanceIds: string[]) =>
    req("/api/team/guild-defense", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceIds }),
    }).then(json<{ accountId: string; guildDefenseTeam: string[] }>),
  unlockRegion: (regionId: string) =>
    req("/api/account/unlock-region", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ regionId }),
    }).then(json<{ accountId: string; unlockedRegions: string[] }>),
  /** Dev-only (DEV_TOOLS-gated server route, 404 in prod): re-lock every world-map region. */
  resetRegions: () =>
    req("/api/dev/reset-regions", { method: "POST" }).then(json<{ accountId: string; unlockedRegions: string[] }>),
  /** Dev-only (DEV_TOOLS-gated server route, 404 in prod): put this account
   *  back on the tutorial's first step so the walk can be replayed. */
  resetTutorial: () =>
    req("/api/dev/reset-tutorial", { method: "POST" }).then(json<{ accountId: string; step: number; done: boolean }>),
  /** Dev-only (DEV_TOOLS-gated server route, 404 in prod): create or repair
   *  the unlimited `dev` account and mint a session for it. No body: the
   *  server's own default roster. */
  devLogin: () =>
    req("/api/dev/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    }).then(json<{ accountId: string; token: string }>),
  // --- gear / runes ---
  equipGear: (instanceId: string, gearId: string) =>
    req("/api/gear/equip", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceId, gearId }),
    }).then(json<{ ok: boolean }>),
  unequipGear: (instanceId: string, slot: GearSlot) =>
    req("/api/gear/unequip", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ instanceId, slot }),
    }).then(json<{ ok: boolean }>),
  sellGear: (gearId: string) =>
    req("/api/gear/sell", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gearId }),
    }).then(json<{ ok: boolean; price: number }>),
  /** Dev-only (DEV_TOOLS-gated server route, 404 in prod): grant a batch of
   *  real, server-rolled gear. No args -> 24 random-slot pieces; `{perSlot}`
   *  -> exactly that many of EVERY one of the 6 slot types instead. */
  devGrantGear: (opts?: { perSlot?: number }) =>
    req("/api/dev/grant-gear", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(opts ?? {}),
    }).then(json<{ ok: boolean }>),
  // --- hero outflow: sacrifice (XP) + sell (gold) ---
  // This is the ONLY client entry to the fuse/sacrifice mechanic. There used
  // to be a second one, `fuseHeroes` -> POST /api/heroes/fuse, whose route was
  // a duplicated handler of this one (identical body, both calling
  // game.fuseHeroes with the same arguments) — both were deleted 2026-09-03
  // after the client function turned out to have zero callers. The server-side
  // `game.fuseHeroes` is untouched; only the second name for it is gone.
  sacrificeHeroes: (targetId: string, fodderIds: string[]) =>
    req("/api/heroes/sacrifice", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetId, fodderIds }),
    }).then(json<FuseResult>),
  sellHeroes: (heroIds: string[]) =>
    req("/api/heroes/sell", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ heroIds }),
    }).then(json<HeroSellResult>),
  // Read-only previews. The screen shows what THESE return, never a
  // client-side re-implementation of the price/XP formula.
  quoteSacrifice: (fodderIds: string[], targetId: string | null = null) =>
    req("/api/heroes/sacrifice/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(targetId ? { fodderIds, targetId } : { fodderIds }),
    }).then(json<SacrificeQuote>),
  quoteHeroSale: (heroIds: string[]) =>
    req("/api/heroes/sell/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ heroIds }),
    }).then(json<HeroSellQuote>),
  // --- the Upgrade building ---
  // The ONLY client entry to it. A roll sends the piece and a fresh request id
  // (a retry of the same id is the same roll on the server) - never a chance,
  // a level or a number: those are the server's, and it reads nothing else.
  upgradeQuote: (gearId: string) =>
    req("/api/upgrade/quote", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gearId }),
    }).then(json<UpgradeQuote>),
  upgradeEnhance: (gearId: string) =>
    req("/api/upgrade/enhance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gearId, upgradeId: crypto.randomUUID() }),
    }).then(json<UpgradeResult>),
  upgradeRarity: (gearId: string) =>
    req("/api/upgrade/rarity", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ gearId, upgradeId: crypto.randomUUID() }),
    }).then(json<UpgradeResult>),
  // --- web quickplay ---
  quickPlay: (dungeonId: string) =>
    req("/api/quickplay", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dungeonId, runId: crypto.randomUUID() }),
    }).then(json<QuickPlayView>),
  // --- replays ---
  replays: () => req("/api/replays").then(json<ReplaySummary[]>),
  replay: (id: string) => req(`/api/replays/${id}`).then(json<ReplayDetail>),
  // --- notifications ---
  notifications: () =>
    req("/api/notifications").then(json<{ unread: number; items: NotificationItem[] }>),
  readNotifications: () =>
    req("/api/notifications/read", { method: "POST" }).then(json<{ ok: boolean }>),
  // --- chat (channel: "village" global, or "guild") ---
  /**
   * A chat poll. `since`/`rev` come from the previous answer; the server
   * decides whether it can serve a delta and says so with `full` — which the
   * caller MUST be able to take at ANY poll, not only the first. See
   * ChatStore.delta for every reason it happens.
   *
   * There is no helper for the old whole-buffer shape any more. The SERVER
   * still answers a request with no `since` that way, for a build already
   * sitting in somebody's browser cache; nothing this bundle does needs it.
   */
  chatSince: (channel: "village" | "guild", since: number, rev: number) =>
    req(`/api/chat?channel=${channel}&since=${since}&rev=${rev}`).then(json<ChatDelta>),
  sendChat: (text: string, channel: "village" | "guild" = "village") =>
    req("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, channel }),
    }).then(json<ChatMessage>),
  // --- private messages between friends (src/game/dm.ts) ---
  dmList: () => req("/api/dm").then(json<DmListView>),
  dmSince: (friendId: string, since: number) =>
    req(`/api/dm/${encodeURIComponent(friendId)}?since=${since}`).then(json<DmDelta>),
  sendDm: (friendId: string, text: string) =>
    req(`/api/dm/${encodeURIComponent(friendId)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    }).then(json<ChatMessage>),
  readDm: (friendId: string) =>
    req(`/api/dm/${encodeURIComponent(friendId)}/read`, { method: "POST" }).then(json<{ unread: number }>),
  catalog: () => req("/api/shop/goods").then(json<CatalogView>),
  // The Daily Shop's shelf: the server's, one per account and UTC day.
  dailyShop: () => req("/api/shop/daily").then(json<DailyShelfView>),
  // Every Gold spend names WHAT and a request id, never a price; one press is
  // one request id, so a resend of the same press is one spend (spend.ts).
  refreshDailyShop: (requestId: string) =>
    req("/api/shop/daily/refresh", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId }),
    }).then(json<DailyShelfView>),
  buyDailyOffer: (offerId: string, requestId: string) =>
    req("/api/shop/daily/buy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ offerId, requestId }),
    }).then(json<DailyBuyView>),
  buyItem: (item: string, requestId: string) =>
    req("/api/shop/goods/buy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ item, requestId }),
    }).then(json<GoodsBuyView>),
  quests: () => req("/api/quests").then(json<AllQuestsView>),
  claimQuest: (questId: string) =>
    req(`/api/quests/${questId}/claim`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claimId: crypto.randomUUID() }),
    }).then(json<{ questId: string; reward: { energy: number; gold: number; scrolls: number } }>),

  // --- guilds ---
  guilds: () => req("/api/guilds").then(json<GuildListItem[]>),
  // What founding one costs, so the CREATE button can say so up front.
  guildConfig: () => req("/api/guilds/config").then(json<GuildConfigView>),
  myGuild: () => req("/api/guilds/mine").then(json<GuildView | null>),
  // A specific guild's full detail (real members incl. name/level/leader) —
  // used by the Guild Detail screen for MY GUILD / SHOW GUILD / a search hit.
  guild: (id: string) => req(`/api/guilds/${id}`).then(json<GuildView>),
  // Take back a request you sent, and empty the incoming inbox in one go.
  cancelFriendRequest: (toId: string) =>
    req(`/api/friends/requests/${toId}/cancel`, { method: "POST" }).then(json<{ status: "cancelled" }>),
  clearFriendRequests: () =>
    req("/api/friends/requests/clear", { method: "POST" }).then(json<{ cleared: number }>),
  // Ask to join a "request only" guild, and take it back again.
  requestGuildJoin: (guildId: string) =>
    req(`/api/guilds/${guildId}/request`, { method: "POST" }).then(json<GuildJoinRequestView>),
  cancelGuildJoinRequest: (guildId: string) =>
    req(`/api/guilds/${guildId}/request/cancel`, { method: "POST" }).then(json<{ guildId: string; cancelled: boolean }>),
  myGuildRequests: () => req("/api/guilds/requests/mine").then(json<GuildJoinRequestView[]>),
  // Invitations: the leader sends (by name) and takes back; the invited
  // player accepts or declines. The server re-checks every one (guild.ts).
  myGuildInvites: () => req("/api/guilds/invites/mine").then(json<GuildInviteView[]>),
  inviteToGuild: (name: string) =>
    req("/api/guilds/invites", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }).then(json<GuildView>),
  cancelGuildInvite: (memberId: string) =>
    req("/api/guilds/invites/cancel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId }),
    }).then(json<GuildView>),
  acceptGuildInvite: (guildId: string) =>
    req(`/api/guilds/${guildId}/invite/accept`, { method: "POST" }).then(json<GuildView>),
  declineGuildInvite: (guildId: string) =>
    req(`/api/guilds/${guildId}/invite/decline`, { method: "POST" }).then(json<{ guildId: string; declined: boolean }>),
  // Leader-only, all four; the server re-checks every one (guild.ts).
  setGuildJoinPolicy: (policy: GuildJoinPolicy) =>
    req("/api/guilds/policy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ policy }),
    }).then(json<GuildView>),
  acceptGuildRequest: (memberId: string) =>
    req("/api/guilds/requests/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId }),
    }).then(json<GuildView>),
  declineGuildRequest: (memberId: string) =>
    req("/api/guilds/requests/decline", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId }),
    }).then(json<GuildView>),
  // Ranks, leadership, disbanding and the description (src/game/guildRoles.ts
  // says who may; the server asks the caller's own rank every time).
  setGuildRole: (memberId: string, role: GuildRole) =>
    req("/api/guilds/role", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId, role }),
    }).then(json<GuildView>),
  transferGuildLeadership: (memberId: string) =>
    req("/api/guilds/transfer", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId }),
    }).then(json<GuildView>),
  disbandGuild: () =>
    req("/api/guilds/disband", { method: "POST" }).then(json<{ guildId: string; disbanded: true }>),
  setGuildDescription: (text: string) =>
    req("/api/guilds/description", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    }).then(json<GuildView>),
  kickGuildMember: (memberId: string) =>
    req("/api/guilds/kick", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId }),
    }).then(json<GuildView>),
  createGuild: (name: string, tag: string) =>
    req("/api/guilds", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, tag }),
    }).then(json<GuildView>),
  joinGuild: (id: string) => req(`/api/guilds/${id}/join`, { method: "POST" }).then(json<GuildView>),
  leaveGuild: () =>
    req("/api/guilds/leave", { method: "POST" }).then(
      json<{ accountId: string; guildId: string; disbanded: boolean }>,
    ),
  guildWar: (targetGuildId: string) =>
    req("/api/guilds/war", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetGuildId }),
    }).then(json<WarReport>),

  // --- friends ---
  friends: () => req("/api/friends").then(json<FriendsView>),
  addFriend: (name: string) =>
    req("/api/friends/requests", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }).then(json<{ status: "requested" | "friends" }>),
  acceptFriend: (fromId: string) =>
    req(`/api/friends/requests/${fromId}/accept`, { method: "POST" }).then(json<{ status: string }>),
  declineFriend: (fromId: string) =>
    req(`/api/friends/requests/${fromId}/decline`, { method: "POST" }).then(json<{ status: string }>),
  removeFriend: (id: string) =>
    req(`/api/friends/${id}/remove`, { method: "POST" }).then(json<{ status: string }>),

  // --- arena shop --- (the old async-ladder pvpOpponents/pvpChallenge/
  // setArenaDefenseTeam trio that used to live here has been removed
  // entirely — see setDefenseTeam above for the naming-collision history)
  arenaShop: () => req("/api/pvp/arena-shop").then(json<ArenaShopItem[]>),
  /** `requestId`: one per press, the same on a retry - the server buys once per id. */
  arenaBuy: (item: string, requestId: string) =>
    req("/api/pvp/arena-buy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ item, requestId }),
    }).then(json<{ item: string; arenaPoints: number; granted: { gold: number; scrolls: number; energy: number } }>),

  // --- casual pvp (vs an NPC mirror team; Gold + XP) ---
  pvpConfig: () => req("/api/pvp/config").then(json<PvpConfigView>),
  casualDifficulties: () => req("/api/pvp/casual/difficulties").then(json<CasualDifficultyView[]>),
  casualStart: (difficulty: string) =>
    req("/api/pvp/casual/start", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ difficulty }),
    }).then(json<CasualMatchView>),
  /** The fight this account is in, if any - a reload's way back into it (GET /api/resume); this window plays it from now on. */
  resume: () => req("/api/resume").then(json<ResumeView>),
  casualState: (matchId: string) =>
    req(`/api/pvp/casual/${matchId}${echoQuery()}`).then(json<CasualMatchView>).then(heardNow),
  casualAct: (matchId: string, skillId: string, targetId: string) =>
    req(`/api/pvp/casual/${matchId}/act`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ skillId, targetId }),
    }).then(json<CasualMatchView>).then(heardNow),
  /** A minigame's challenge: the server holds this request until its reveal. */
  minigameChallenge: (mode: "casual" | "ranked", matchId: string, n: number) =>
    req(`/api/pvp/${mode}/${matchId}/minigame/${n}${echoQuery()}`)
      .then(json<{ challenge: MinigameChallenge | null; serverNow: number }>).then(heardNow),
  minigameAnswer: (mode: "casual" | "ranked", matchId: string, n: number, answer: MinigameAnswer) =>
    req(`/api/pvp/${mode}/${matchId}/minigame/${n}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(answer),
    }).then(json<CasualMatchView & LiveMatchView>).then(heardNow),
  /** Dev-only (DEV_TOOLS): end your own casual match now as a win or a loss. */
  casualDevEnd: (matchId: string, outcome: "win" | "lose") =>
    req(`/api/pvp/casual/${matchId}/dev-end`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ outcome }),
    }).then(json<CasualMatchView>),
  /** Dev-only (DEV_TOOLS): end your own ranked match now as your win or loss. */
  rankedDevEnd: (matchId: string, outcome: "win" | "lose") =>
    req(`/api/pvp/ranked/${matchId}/dev-end`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ outcome }),
    }).then(json<LiveMatchView>),
  casualForfeit: (matchId: string) =>
    req(`/api/pvp/casual/${matchId}/forfeit`, { method: "POST" }).then(json<CasualSettlementView>),

  // --- ranked pvp (live realtime queue; Elo + Gold) ---
  rankedQueue: () => req("/api/pvp/ranked/queue", { method: "POST" }).then(json<RankedQueueView>),
  rankedLeave: () => req("/api/pvp/ranked/leave", { method: "POST" }).then(json<RankedQueueView>),
  /** The one endpoint the client polls — it also drives the server state machine. */
  rankedPoll: () => req(`/api/pvp/ranked/poll${echoQuery()}`).then(json<RankedQueueView>).then((q) => {
    rememberServerNow(q.match?.serverNow);
    return q;
  }),
  rankedAct: (matchId: string, skillId: string, targetId: string) =>
    req(`/api/pvp/ranked/${matchId}/act`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ skillId, targetId }),
    }).then(json<LiveMatchView>).then(heardNow),
  /** The pick: sent as it changes, then once more with `lock`. */
  rankedPick: (matchId: string, heroIds: string[], lock: boolean) =>
    req(`/api/pvp/ranked/${encodeURIComponent(matchId)}/pick`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ heroIds, lock }),
    }).then(json<LiveMatchView>),
  rankedForfeit: (matchId: string) =>
    req(`/api/pvp/ranked/${matchId}/forfeit`, { method: "POST" }).then(json<LiveMatchView>),
  /** This screen has built the fight: the server's grace for loading ends for you (pvp-live.ts loaded). */
  rankedLoaded: (matchId: string) =>
    req(`/api/pvp/ranked/${encodeURIComponent(matchId)}/loaded`, { method: "POST" }).then(json<LiveMatchView>),

  // --- the launch event (trial.ts); its matches run on the ranked routes above ---
  trial: () => req("/api/trial").then(json<TrialView>),
  trialQueue: () => req("/api/trial/queue", { method: "POST" }).then(json<RankedQueueView>),
  trialAgent: (difficulty: AgentDifficulty) =>
    req("/api/trial/agent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ difficulty }),
    }).then(json<RankedQueueView>),
  /** The preview is over for you: the fight starts once both are ready. */
  trialReady: (matchId: string) =>
    req(`/api/pvp/ranked/${encodeURIComponent(matchId)}/ready`, { method: "POST" }).then(json<LiveMatchView>),

  // --- leaderboards ---
  leaderboardGuilds: () => req("/api/leaderboard/guilds").then(json<GuildRankRow[]>),
  leaderboardPlayers: (sort: PlayerSort) =>
    req(`/api/leaderboard/players?sort=${sort}`).then(json<PlayerRankRow[]>),

  /** Tell the server a screen was opened, for "visit" quests. Best-effort. */
  questVisit: (place: string) =>
    req("/api/quests/visit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ place }),
    }).then(json<{ ok: true }>),

  // --- tutorial ---
  advanceTutorial: (stepId: string) =>
    req("/api/tutorial/advance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stepId }),
    }).then(json<TutorialAdvanceResult>),
  /** In the village on a `battle` step: the server moves the tutorial on
   *  (the battle was won) or back to fight it again (it was lost). */
  tutorialBattleLost: (stepId: string) =>
    req("/api/tutorial/battle-lost", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stepId }),
    }).then(json<TutorialAdvanceResult>),

  /** The knight's word after the first lost PvE fight has been shown (AccountView.lossTipDue). */
  /** The Event window was opened while its badge stood for `key` (alerts.ts, src/game/trial.ts markSeen). */
  trialSeen: (key: string) =>
    req("/api/trial/seen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) }).then(json<{ ok: true }>),
  lossTipSeen: () =>
    req("/api/account/loss-tip-seen", { method: "POST" }).then(json<{ lossTipDue: boolean; scrolls: number }>),

  // --- profile photo ---
  /** Upload a cropped square photo (a data URL). Pass null to clear it. */
  setAvatar: (dataUrl: string | null) =>
    req("/api/account/avatar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataUrl }),
    }).then(json<{ accountId: string; avatarFile: string | null; avatarUrl?: string }>),

  // --- other players / reporting ---
  /** Another player's PUBLIC profile (no inventory/energy/currencies). */
  player: (accountId: string) =>
    req(`/api/players/${encodeURIComponent(accountId)}`).then(json<PublicProfile>),

  reportCategories: () =>
    req("/api/reports/categories").then(json<{ categories: { id: string; label: string }[] }>),

  /**
   * Report ANOTHER player. Never punishes them — it only counts (see report.ts).
   *
   * Returns `{ ok: true }` and nothing else on purpose: the reporter must not
   * learn how many others reported the same target, or whether their report
   * crossed the developer's review threshold.
   */
  reportPlayer: (targetAccountId: string, category: string) =>
    req("/api/reports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetAccountId, category }),
    }).then(json<{ ok: true }>),

  /**
   * Report one chat MESSAGE. Only the id goes over the wire: the server reads
   * the author and the text out of its own copy, so a client cannot invent
   * what was said or pin it on somebody else.
   */
  reportMessage: (messageId: string, category: string) =>
    req("/api/reports", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId, category }),
    }).then(json<{ ok: true }>),

  // --- redeem codes (operator-defined via the admin CLI; see game/redeem.ts) ---
  redeemCode: (code: string) =>
    req("/api/redeem", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    }).then(json<{ reward: RedeemCodeReward; code: string }>),

  // --- account name ---
  setName: (name: string) =>
    req("/api/account/name", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    }).then(json<{ accountId: string; name: string }>),

  // --- auth / sessions ---
  stats: () => req("/api/stats").then(json<StatsView>),
  // JSON on purpose: /api/auth/* refuses anything else, so another site cannot
  // make a visitor's browser create an account without a CORS preflight.
  guest: () =>
    req("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } }).then(
      json<{ token: string; accountId: string }>,
    ),
  /**
   * Sign out. Drops the token SERVER-side too — clearing localStorage alone
   * leaves a token that stays valid for its whole TTL, which is exactly the
   * one someone would want revoked.
   */
  logout: () => req("/api/auth/logout", { method: "POST" }).then(json<{ ok: boolean }>),
  // The exact phrase the player has to type back to delete their account. Comes
  // from the server so the client never derives it — the two could otherwise
  // disagree about what counts as confirmation.
  deleteAccountPhrase: () =>
    req("/api/account/delete").then(json<{ confirmPhrase: string }>),
  deleteAccount: (confirm: string) =>
    req("/api/account/delete", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm }),
    }).then(json<{ ok: boolean }>),
};
