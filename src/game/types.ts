/**
 * Core-loop domain types (build order step 3, slice 1: run pipeline).
 *
 * All state here is server-authoritative. Time and RNG are
 * injected (never `Date.now`/`Math.random` in domain logic) so energy regen,
 * loot rolls, and battles are deterministic and auditable — same as combat.
 */

import type { SuddenDeath } from "../engine/suddenDeath";
import type { Element, HeroConfig, Skill, Stats } from "../types/entities";
import type { BattleResult } from "../types/io";
import type { TurnAllowanceConfig } from "./turnAllowance";

/** Hero rarity (drives summon rates). Mythical is the top tier above legendary. */
export type Rarity = "common" | "rare" | "epic" | "legendary" | "mythical";

/**
 * Cosmetic hero class — purely a flavor/gear-restriction axis (so a caster doesn't
 * end up holding a sword). Each class replaces the generic "Attack" stat with its
 * own display label (mage=Intelligence, warrior=Strength, hunter=Dexterity,
 * cleric=Holy) — mechanically it's still just `Stats.atk` under the hood; only the
 * UI label + the class's own stat modifiers (`CLASS_MODS`, config.ts) differ.
 * Monster/enemy templates have no class (this system is playable-heroes-only).
 */
export type HeroClass = "mage" | "hunter" | "warrior" | "cleric";

/**
 * A hero definition. `base` is the level-1 stat block; HP/ATK/DEF scale by
 * `growthPct` per level above 1 (SPD/crit/acc/res stay flat — they're build
 * stats, not power-creep stats). `skills` are the 3 spells, unlocked at lvl
 * 1/5/10 by the engine input builder.
 */
export interface HeroTemplate {
  id: string;
  name: string;
  rarity: Rarity;
  /** Combat element (drives the damage triangle). */
  element: Element;
  /** Cosmetic class (playable heroes only — undefined for monster/enemy templates). */
  class?: HeroClass;
  /**
   * DISPLAY-ONLY role, for monsters. `class` cannot be used for them: a template
   * WITH a class levels on the flat-growth path and gets `CLASS_MODS` applied,
   * so assigning one to a monster would silently rebalance every dungeon. This
   * field is read by the UI alone (the "Type" row) and by nothing in combat.
   */
  role?: HeroClass;
  base: Stats;
  /** Percent added to HP/ATK/DEF per level above 1 (e.g. 8 = +8%/level). */
  growthPct: number;
  skills: Skill[];
}

/** A hero the player owns (an instance of a template at some level). */
export interface HeroInstance {
  instanceId: string;
  heroId: string;
  /** Power level (1..maxLevel). Raised for FREE by XP from participating wins. */
  level: number;
  /** XP progress toward the next level (resets on level-up). */
  xp: number;
  /**
   * How many of the 3 spells are unlocked (1..3). Spell 1 is free; unlocking
   * spell 2 / 3 costs Gold (the sink) and needs the level gate (5 / 10).
   */
  unlockedSpells: number;
  /** Equipped gear/runes (slot -> owned `GearInstance.id`). Optional for old data. */
  equipped?: EquippedGear;
  /**
   * Player-set "favourite" flag. Display-only: it changes nothing about the
   * hero, only where it sorts in a roster (BattlePrep lists favourites first).
   *
   * On the INSTANCE, not as an `Account.favouriteHeroes` id list, because a
   * hero can leave the account — sacrificed to a fusion, sold — and an id list
   * would keep a dead entry unless every one of those paths remembered to
   * prune it. Nothing has to remember anything if the flag dies with the hero.
   *
   * Optional: a field missing on an old save means "not a favourite", which is
   * the whole migration.
   */
  favorite?: boolean;
}

/**
 * The 6 equipment slots. ALL are class-restricted (a piece only equips on its
 * matching `HeroClass`) — replaces the old 5-slot weapon/armor/boots/rune1/rune2
 * (runes are gone, not additive).
 */
export type GearSlot = "weapon" | "armor" | "boots" | "gloves" | "helmet" | "ring";

/** The substat pool a gear slot may roll from — any of the 8 combat stats. */
export type GearStatKey = keyof Stats;

/** A slot -> equipped `GearInstance.id` map. */
export type EquippedGear = Partial<Record<GearSlot, string>>;

/**
 * A piece of owned gear. Rarity determines how many substats it rolled (1..5 —
 * see `GearConfig.slotCountByRarity`); each substat is a `(stat, flavor)` pair
 * unique within the item (SPD has no percent flavor — see `rollGearPiece`).
 * `class` + `requiredLevel` gate WHICH hero can equip it (matching class, hero
 * level >= requiredLevel) — enforced in `equipGear`. Weapons additionally carry an
 * innate `baseDamage` (separate from the rolled substats).
 */
export interface GearInstance {
  id: string;
  slot: GearSlot;
  rarity: Rarity;
  /** Which class this piece is restricted to. */
  class: HeroClass;
  /** Minimum HERO level (not player/account level) required to equip this piece. */
  requiredLevel: number;
  /** The art this piece is drawn with: an id in the item catalog (`itemCatalog.ts`). */
  itemId: string;
  /** Rolled substats — flat stats add directly, percent stats scale the base. */
  substats: { stat: GearStatKey; percent: boolean; value: number }[];
  /** Weapon-only innate base damage (folds into flat ATK on apply). */
  baseDamage?: number;
  /**
   * Enhancement level, 0..`gear.upgrade.enhance.maxLevel` (absent = 0). The
   * piece's own numbers above stay as they rolled; what a level adds is derived
   * from them on read (`enhancedGear`, upgrade.ts) by the server.
   */
  level?: number;
  /**
   * What the piece is worth in Gold, rolled once when it was granted
   * (`gear.price`). Absent on a piece saved before prices existed — `itemPrice`
   * then derives the same value from the same seed.
   */
  price?: number;
}

/** A player account — the unit of persistence. */
/**
 * `player`  a human-created account, connected or still a trial
 * `bot`     a seeded opponent — real Elo, on the ladder on purpose
 * `infra`   `demo` / `dev`: server plumbing, never a participant
 */
export type AccountKind = "player" | "bot" | "infra";

/** One pending friend request, either direction. */
export interface FriendRequest {
  /** The OTHER account: the sender on an incoming row, the target on an outgoing one. */
  id: string;
  /** Server clock (ms) when it was sent — what the TTL is measured from. */
  at: number;
}

/** One Arena minigame an account played (Account.minigameLog). */
export interface MinigameLogEntry {
  kind: "math" | "reaction" | "needle" | "arrows";
  passed: boolean;
  /** The time the grade used, ms from the reveal (the reaction's own ms for `reaction`); null when nothing was answered. */
  ms: number | null;
  matchId: string;
  at: number;
  /** Why it failed (minigame.ts MinigameResult) - `inhuman` is a time under the human floor. Absent on a pass and on entries before 2026-10-18. */
  reason?: "wrong" | "late" | "early" | "missed" | "absent" | "inhuman";
}

/** An account's lifetime results at one kind of Arena minigame (Account.minigameStats). */
export interface MinigameKindStats {
  played: number;
  passed: number;
  /** Results with a time (not absent, not pressed before the reaction's green): what totalMs and fastestMs are over. */
  answered: number;
  totalMs: number;
  fastestMs: number | null;
  /** Results under the human floor (minigame.ts humanFloorOf). */
  inhuman: number;
}

export interface Account {
  id: string;
  /** Display name shown to other players (profile, guild rosters, friends, PvP). */
  name: string;
  gold: number;
  /** Current energy (integer). */
  energy: number;
  /** Server timestamp (ms) energy was last reconciled — regen anchor. */
  energyUpdatedAt: number;
  /**
   * Server timestamp (ms) this account was created. Optional in the TYPE only
   * (a snapshot written before the field existed has none); `hydrate` backfills
   * it to NOW on load, so nothing is ever left without one at runtime.
   *
   * Read by the account pruner, which is the reason it exists. Do NOT reuse
   * `energyUpdatedAt` for "how old is this" — it looks like a last-activity
   * stamp and is not one: `regenerate()` leaves it untouched entirely whenever
   * less than a whole energy point has banked, and when it does move it jumps
   * in quantized regen intervals rather than to the real now.
   */
  createdAt?: number;
  /** Monotonic per-account counter; seeds derive from it (anti loot-reroll). */
  runCounter: number;
  /**
   * Manual battles this account has PAID for and not yet finished.
   *
   * Battles live in memory, so a restart loses them and the energy with them.
   * This is the claim ticket: the amount, on the one row that survives, so the
   * next boot can give it back. Added at start, removed by the settlement,
   * refunded and cleared at boot. See `src/game/open-battles.ts`.
   *
   * Optional for back-compat: a snapshot written before this field existed has
   * no claims, which reads correctly as "nothing owed".
   */
  openBattles?: OpenBattle[];
  heroes: HeroInstance[];
  inventory: { scrolls: number; premiumScrolls: number; items: Record<string, number> };
  /** Owned gear/runes (equipped or not). Drops from dungeon wins. */
  gear: GearInstance[];
  /** Monotonic per-account counter for unique gear ids (anti-collision). */
  gearCounter: number;
  playerXp: number;
  playerLevel: number;
  /** Summons since the last legendary (pity counter). */
  pity: number;
  /** Monotonic per-account summon counter; summon seeds derive from it. */
  summonCounter: number;
  /**
   * Monotonic per-account counter of Upgrade-building rolls (upgrade.ts);
   * every enhance and rarity roll is seeded from it. Absent = 0 (an account
   * saved before the building existed).
   */
  upgradeCounter?: number;
  /** Server timestamp (ms) of the last free roll. 0 = never. */
  lastFreeRollAt: number;
  /** Server day index the daily quests belong to (-1 = needs first reset). */
  dailyResetDay: number;
  /** Per-quest daily progress + claim state, keyed by quest id. */
  dailyQuests: Record<string, { progress: number; claimed: boolean }>;
  /** Server week index the weekly quests belong to (-1 = needs first reset). */
  weeklyResetIndex: number;
  /** Per-quest weekly progress + claim state, keyed by quest id. */
  weeklyQuests: Record<string, { progress: number; claimed: boolean }>;
  /** Server month index (30-day period) the monthly quests belong to (-1 = needs first reset). */
  monthlyResetIndex: number;
  /** Per-quest monthly progress + claim state, keyed by quest id. */
  monthlyQuests: Record<string, { progress: number; claimed: boolean }>;
  /**
   * Whether web autoplay has been unlocked — a one-time Gold purchase (no
   * level gate). Permanent once bought; auto runs cost no per-run fee.
   */
  autoplayUnlocked: boolean;
  /**
   * The Daily Shop's refreshes used on `day` (UTC, "YYYY-MM-DD"): the shelf is
   * rolled from the account, the day and this count (dailyShop.ts). Absent, or
   * from another day, means none used today. `bought`: the offer ids this
   * shelf has sold to the account (a refresh rolls a new shelf and clears it).
   */
  dailyShop?: { day: string; refreshes: number; bought?: string[] };
  /**
   * The chosen battle loadout: 1–4 owned hero instance ids. Server-authoritative
   * source of truth for which heroes fight (manual, auto, and quick play).
   */
  activeTeam: string[];
  /**
   * The team that defends in the offline Arena when this account is attacked
   * (0–4 owned; the Heroes screen's DEFENSE tab). Private to the Arena — the
   * guild war has its own, `guildDefenseTeam`.
   */
  defenseTeam: string[];
  /**
   * The team that defends this account in a guild war (0–4 owned; My Guild's
   * DEFENSE TEAM tab). Empty falls back to `activeTeam` (`guild.ts` warTeam).
   * Old saves lack it and take a copy of `defenseTeam` on load, because until
   * the two were split that one list WAS the guild-war team.
   */
  guildDefenseTeam: string[];
  /** Arena Points earned from Arena wins, spent in the Arena shop. */
  arenaPoints: number;
  /**
   * The account's last Arena minigame results, newest last, at most
   * `pvp.minigame.logSize` (minigame.ts recordMinigameResult). The guild war
   * rolls a member's minigames at their own pass rate from it, and it is what
   * a check for inhuman times will read. Absent = none played (old saves).
   */
  minigameLog?: MinigameLogEntry[];
  /** Every Arena minigame the account played, per kind, ever (minigame.ts recordMinigameResult). */
  minigameStats?: Partial<Record<MinigameLogEntry["kind"], MinigameKindStats>>;
  /**
   * Set the first time the account's minigame results showed a pattern no
   * person makes (minigame.ts minigameReviewPattern: repeated times under the
   * human floor, or times too even): a person reviews the account, nothing is
   * done automatically. `count` is how many results came in on such a
   * pattern; each is also a line in the admin audit log (`minigame-review`)
   * and marks the account in the anti-abuse review (`minigame-inhuman`).
   */
  minigameReview?: { firstAt: number; lastAt: number; count: number };
  /** True once the player has chosen a display name (else the web prompts for one). */
  nameSet?: boolean;
  /** When the name was last set (ms). Absent on an account that never renamed. */
  nameSetAt?: number;
  /**
   * The operator took the name away (`AdminService.forceRename`): the web asks
   * for a new one as on first entry, with no rename cooldown, and `setName`
   * clears this. A flag of its own rather than `nameSet = false`, which also
   * makes an account a prune candidate (server/prune.ts).
   */
  nameForced?: boolean;
  /** Names the operator took away from this account, lower case: `setName` refuses them. */
  refusedNames?: string[];
  /**
   * What this account IS — recorded where it is created, never inferred from
   * the id. See `accountKind.ts` for the questions this answers and for the
   * prefix-sniffing bug it replaces.
   *
   * Optional in the TYPE only, for snapshots written before it existed; the
   * repository backfills on hydrate, so anything read back has one. Absent
   * means `"player"`.
   */
  kind?: AccountKind;
  /**
   * The identifier a player quotes in a support ticket — `XXXX-XXXX`, see
   * `publicCode.ts`. Assigned ONCE by the repository and never changed after:
   * not on a rename, not on anything else. Being stable is its only job, and
   * `accountId` cannot do it (it may embed an outside identifier and it feeds
   * every RNG seed - see publicCode.ts).
   *
   * Optional in the TYPE only, for snapshots written before it existed — the
   * repository backfills on hydrate, so anything read back from it has one.
   * It must NEVER be used in a seed.
   */
  publicCode?: string;
  /**
   * Uploaded profile photo, as a file name under `<DATA_DIR>/avatars/` (never a
   * client-supplied path). Absent = the generated name-seeded avatar is used.
   */
  avatarFile?: string;
  /** Wins per dungeon id (quests and stage gates read them). */
  dungeonWins: Record<string, number>;
  /**
   * World-map region ids (Start.js's own ids, e.g. "nelychbo"/"hellvorge"/"arena")
   * permanently unlocked for this account. Append-only, like `friends`/`activeTeam`.
   * The world map's own UNLOCK_RULES decide WHAT unlocks a region; this is just
   * the persisted record of which ones already have, so the reveal animation
   * never replays on a later map open.
   */
  unlockedRegions: string[];
  /**
   * Chapters finished, by id (config.progression.chapters). Append-only, and
   * written ONLY by the server, in settleRun, when the chapter's own boss is
   * beaten — it is what raises the hero level cap and opens the next region,
   * so a client that could name a chapter would hand itself both.
   * Absent on an account made before chapters existed; read it through
   * chapters.ts, never directly.
   */
  completedChapters?: string[];
  /**
   * Region-menu progress: per island (regionStages.ts key), the highest row
   * cleared on normal and on hard. Written ONLY by the server, in settleRun,
   * on a won run that named its row - it is what opens the next row and hard
   * mode (stageGate.ts). Absent on an account made before it existed; the
   * repository backfills it from `dungeonWins` on load.
   */
  stageClears?: Record<string, { normal: number; hard: number }>;
  /**
   * Normalized (uppercase) redeem codes this account has already claimed
   * (see `redeem.ts`) — append-only, so a code can never be redeemed twice by
   * the same account even if it's re-listed by the operator.
   */
  redeemedCodes: string[];
  /**
   * The shop spends of the last `SPEND_KEEP_MS` (spend.ts), one per request
   * id: the same request twice is one spend, and the daily caps count these.
   * Saved in the same record as `gold`, so a debit and its receipt cannot be
   * split by a crash.
   */
  goldSpends?: { requestId: string; what: string; gold: number; at: number; ref?: string }[];
  /** The guild this account belongs to (one at a time), if any. */
  guildId?: string;
  /** Accepted friends (account ids). */
  friends: string[];
  /**
   * Incoming friend requests awaiting accept/decline, WITH when they were
   * sent: they expire on their own after `friends.requestTtlMs`, so a full
   * inbox is 50 live requests rather than 50 forgotten ones. A snapshot
   * written before this carried bare ids; `hydrate` gives those a timestamp.
   */
  friendRequestsIn: FriendRequest[];
  /** Outgoing friend requests awaiting their response (same shape, same TTL). */
  friendRequestsOut: FriendRequest[];
  /** The friend requests this account sent over the last 24 h, to whom and when (FriendConfig.maxRequestsPerDay). */
  friendRequestsSent?: FriendRequest[];
  /**
   * The scene key of the map this account's previous Arena match was fought
   * on (arenaMap.ts): the next match's pick leaves it out, so the maps rotate.
   * Optional - an account that has played no Arena match since 2026-10-17 has
   * none, and nothing is left out.
   */
  lastArenaMap?: string;
  /** Ranked-PvP Elo rating (starts at `pvp.startRating`; floored at 0). */
  pvpRating: number;
  /** Ranked-PvP wins / losses (pvp-live.ts's live realtime queue). */
  pvpWins: number;
  pvpLosses: number;
  /**
   * Ranked-PvP Gold earned so far today + the server day it counts against
   * (`Math.floor(now / 86_400_000)`). Capped per day per account — two
   * colluding accounts trading wins can still only ever farm
   * `live.dailyGoldCap`. Absent on pre-existing saves = 0.
   */
  rankedGoldDay?: number;
  rankedGoldToday?: number;
  /**
   * Rewarded ranked wins between this account and each opponent account id,
   * EITHER way, for the server day `day` (config.pvp.live.
   * maxRewardedWinsPerPairPerDay): a paid win is counted on both accounts.
   * Absent = none today. (Until 2026-11-10 it counted only this account's own
   * wins, so a pair trading wins had the cap twice.)
   */
  rankedWinsVs?: { day: number; counts: Record<string, number> };
  /** Server times of this account's quick ranked forfeits, newest last (config.pvp.live.quickForfeit). */
  rankedQuickForfeits?: number[];
  /** Until when the ranked queue is shut for this account after quick forfeits (server ms). */
  rankedCooldownUntil?: number;
  /** Arena Shop items bought on the server day `day`, by item (ArenaShopItem.perDay). */
  arenaShopToday?: { day: number; bought: Record<string, number> };
  /**
   * The titles the launch event's final ladder gave this account (trial.ts),
   * oldest first. Absent until the first.
   */
  eventTitles?: Array<{ eventId: string; title: string; rank: number; at: number }>;
  /**
   * The Event badge the player has already seen: trial.ts `badgeKey()` as it
   * was when they opened the Event window (POST /api/trial/seen). Absent
   * until the first open.
   */
  eventSeen?: string;
  /**
   * Onboarding progress: the index of the next tutorial step to complete. New
   * accounts start at 0; the tutorial is done (and hidden) once it reaches
   * `tutorial.steps.length`. The completion reward is granted exactly once.
   */
  tutorialStep: number;
  /**
   * The tutorial is finished and its reward paid. Stored rather than derived
   * from `tutorialStep >= steps.length` because the steps list grows: when it
   * went from one step to several, every account that had finished the old one
   * would otherwise have been dropped back into the middle of the new one — and
   * paid again at its end. Backfilled in `hydrate` for snapshots older than it.
   */
  tutorialDone: boolean;
  /**
   * Where the tutorial's battle (re)started: `runCounter` and the account's
   * total wins at the moment `tutorialBattleLost` sent the tutorial back to
   * fight it again. A run or a win counts for the tutorial only above these.
   * Absent until a battle has been lost, which reads as zero for both.
   */
  tutorialBattleMark?: { runs: number; wins: number };
  /**
   * The knight's word after the first lost PvE fight (`settleRun`): "due"
   * once a PvE run is lost with the tutorial finished, "seen" once the client
   * has shown it (`POST /api/account/loss-tip-seen`). Absent until that first
   * loss. Shown once per account, whatever device it plays on.
   */
  lossTip?: "due" | "seen";
  /** Highest Tower floor cleared (0 = none; the next climb is `towerFloor + 1`). */
  towerFloor: number;
  /**
   * Server timestamp (ms) of the last guild-war reward this account was paid,
   * in any guild (config.guild.warRewardCooldownMs). Absent = never.
   */
  lastWarRewardAt?: number;
  /**
   * Server timestamp (ms) of the last guild war this account declared, or
   * that its guild declared while it led it (config.guild.warCooldownMs).
   * The guild's own `lastWarAt` went with the guild: disband, found a new one,
   * declare again. Absent = never.
   */
  lastWarDeclaredAt?: number;
}

/**
 * A guild — a named group of accounts with one leader. Stored separately from
 * accounts (its own store); an account references its guild via `Account.guildId`.
 */
/** Who may walk in: anyone, or whoever the leader accepts. */
export type GuildJoinPolicy = "open" | "request";

/**
 * A member's rank in their guild, highest first: leader > deputy > officer >
 * member. What each may do is `src/game/guildRoles.ts`.
 */
export type GuildRole = "leader" | "deputy" | "officer" | "member";

/** One pending request to join a "request" guild. */
export interface GuildJoinRequest {
  accountId: string;
  /** Server clock, ms — what the TTL is measured from. */
  at: number;
}

export interface Guild {
  id: string;
  /** Unique display name. */
  name: string;
  /** Short tag/abbreviation shown next to members (e.g. "IRON"). */
  tag: string;
  /**
   * Leader account id: the founder, until the leader hands leadership over
   * (`GuildService.transferLeadership`). The leader's rank is this field and
   * nothing else - it never appears in `roles`.
   */
  leaderId: string;
  /**
   * The ranks between leader and member, by account id. A member with no
   * entry is a plain member, so a guild saved before roles existed reads as
   * its leader plus members and needs no migration. Kept free of ex-members:
   * leaving, a kick and a transfer each clear their own entry.
   */
  roles?: Record<string, "deputy" | "officer">;
  /**
   * What the guild says about itself: plain text the leader or a deputy wrote,
   * cleaned and cut to config.guild.descriptionMaxLen on the server. Absent
   * until someone writes one.
   */
  description?: string;
  /** Member account ids (includes the leader). Join order = seniority. */
  memberIds: string[];
  createdAt: number;
  /** Server timestamp (ms) of the last war this guild declared (0 = never). */
  lastWarAt: number;
  /**
   * Server timestamp (ms) of the last war declared ON this guild. Absent on a
   * guild saved before the target cooldown existed, which reads as never.
   */
  lastAttackedAt?: number;
  /**
   * Rewarded wars with each other guild (by id), either direction, on the
   * server day `day` (config.guild.warRewardsPerGuildPairPerDay). Absent = none.
   */
  warRewardsVs?: { day: number; counts: Record<string, number> };
  /**
   * Accounts the leader kicked, with when: `join` refuses them for
   * config.guild.kickRejoinCooldownMs. Absent on guilds that never kicked.
   */
  kickedAt?: Record<string, number>;
  /**
   * How players get in. Absent reads as "open", which is what every guild
   * saved before this existed did — and the default for a new one.
   */
  joinPolicy?: GuildJoinPolicy;
  /**
   * Pending join requests, oldest first, only ever non-empty in "request"
   * mode. Bounded by config.guild.joinRequests (per guild, per account, and a
   * TTL) so a queue cannot be used to flood a leader or grow the save.
   */
  joinRequests?: GuildJoinRequest[];
  /**
   * Players the leader has invited, oldest first (the same shape as a
   * request: who, and when). An invite lets that one player in whatever the
   * join policy says. Bounded by config.guild.invites (per guild and a TTL).
   */
  invites?: GuildJoinRequest[];
  /**
   * Guild Elo — the competitive ranking, moved by guild wars (won → up, lost →
   * down; see `GuildService.declareWar`). The guild's *level* is NOT stored — it's
   * the live average of its members' player levels.
   */
  elo: number;
}

/** Loot table for a dungeon. Gold is a range; items/scrolls roll independently. */
export interface LootTable {
  goldMin: number;
  goldMax: number;
  /** Chance (percent) to drop a summon scroll. */
  scrollChance: number;
  /** Independent item drop chances. */
  items: Array<{ itemId: string; chance: number }>;
}

/**
 * One enemy of a dungeon wave: a hero template at a level.
 *
 * `boss` marks THE boss of the fight, unit by unit (2026-10-18): it alone is
 * flagged `boss` in combat (debuffs land on it weaker, BOSS_DEBUFF_FACTOR in
 * src/engine/effects.ts) and alone gets `difficulty.bossStatMult`
 * (buildEnemyTeam). Being in the last wave makes nobody a boss - a published
 * scene puts three or four monsters there. A scene's figure is the boss when
 * the config's same wave marks that hero as its boss (scene-dungeon.ts).
 */
export interface DungeonEnemy {
  heroId: string;
  level: number;
  boss?: boolean;
}

/** A dungeon definition. Enemies reference hero templates at a level. */
export interface DungeonDef {
  id: string;
  name: string;
  energyCost: number;
  /** Wave 1 enemies (the first stage). */
  enemies: DungeonEnemy[];
  /**
   * Optional extra stages (waves 2..N): the dungeon is fought as ONE battle where
   * each cleared stage spawns the next, the last typically a boss. HP/cooldowns/ATB
   * carry over. Omit for a single-stage dungeon. The boss is the entry marked
   * `boss` (DungeonEnemy), never the whole last stage.
   */
  stages?: DungeonEnemy[][];
  loot: LootTable;
  /** Player XP granted on a win. */
  rewardXp: number;
  /** XP each participating hero gains on a win. */
  heroXp: number;
  /**
   * World-map region this dungeon sits in (Start.js ids). It is what ties a
   * dungeon to a CHAPTER: a chapter names its region, and everything the
   * chapter bounds — today the level a drop rolls at — follows from that.
   * Absent on a dungeon no chapter covers yet (the Tower's generated floors,
   * and the regions still waiting for their own chapter).
   */
  region?: string;
  /**
   * A further cut to every enemy's HP in this dungeon (buildEnemyTeam's
   * `hpScale`), on top of the difficulty multipliers. Default 1. Set through
   * a row override below, not on a dungeon of its own.
   */
  hpScale?: number;
  /**
   * A cut to every enemy's SPD in this dungeon (buildEnemyTeam's `spdScale`).
   * Default 1. Like `hpScale`, set through a row override below: today only
   * Nelychbo 1-1, the tutorial's stage, so that the player always moves first
   * there.
   */
  spdScale?: number;
  /**
   * A further factor on every enemy's ATK (buildEnemyTeam's `atkScale`), on
   * top of `difficulty.dungeonAtkMult`. Default 1. Set through a row override
   * below: Nelychbo's rows ramp the dungeon ATK in instead of meeting all of it
   * at row 3 (2026-10-29).
   */
  atkScale?: number;
  /**
   * A cut to every enemy's DEF (buildEnemyTeam's `defScale`), on top of hard
   * mode's. Default 1. Set through a row override below: Nelychbo's rows, for
   * a quicker fight (2026-11-01).
   */
  defScale?: number;
  /**
   * The LOCATION's level for gear (GearConfig.locationDrops, the designer,
   * 2026-11-12): a win drops 0-2 pieces a few levels under it. Set through a
   * row override below (Nelychbo rows 2-8). Without it a win drops by
   * `gear.dropChance` at the fight's highest enemy level (run.ts).
   */
  locationLevel?: number;
  /** The chapter's boss row: its pieces drop at `locationLevel` exactly. */
  dropsAtLocationLevel?: boolean;
  /** No gear drops here at all - Nelychbo 1-1, the tutorial's stage. */
  noGearDrop?: boolean;
  /**
   * The battle's first round is the player's whole team, then the enemies,
   * whatever their SPD (BattleInput.alliesFirst). Set through a row override
   * below: today only Nelychbo 1-1, the tutorial's stage.
   */
  alliesFirst?: boolean;
  /**
   * The level a published scene's monster fights at, by WAVE (1-based, the
   * scene's part: "8-3" is wave 3) and hero id - for a monster the scene
   * fields that this config wave does not list, or lists at another level.
   * Read only by sceneDungeon; a figure's own published `level` wins over it,
   * and without either the slot rule stands (scene-dungeon.ts levelForSlot).
   */
  sceneLevels?: Record<number, Record<string, number>>;
  /**
   * The level EVERY monster of a published scene fights at, under a figure's
   * own level and `sceneLevels`, over the slot rule. One number, so a monster
   * the operator adds to the scene later fights at the row's level too, not at
   * a config wave's slot level. Nelychbo's rows 2-8 (2026-10-29).
   */
  sceneLevel?: number;
  /**
   * Region-menu ROWS that play this dungeon with a fight of their own. The
   * dungeon (its id, loot, energy, wins, quests, autofarm) is unchanged; only
   * a battle started FROM that row fields these enemies, or the dungeon's own
   * at the row's levels and scales (dungeonRows.ts). Nelychbo 1-1, the
   * tutorial's stage (the designer, 2026-10-03), and since 2026-10-29 every
   * Nelychbo row: the chapter's difficulty curve.
   */
  rows?: Record<number, DungeonRowFight>;
}

/** A region-menu row's own fight inside its dungeon (DungeonDef.rows). */
export interface DungeonRowFight {
  /** Omitted: the dungeon's own waves (a row that only sets `sceneLevels`). */
  enemies?: DungeonEnemy[];
  /** Later waves; omitted = a single wave (the dungeon's own when `enemies` is). */
  stages?: DungeonEnemy[][];
  hpScale?: number;
  spdScale?: number;
  atkScale?: number;
  defScale?: number;
  locationLevel?: number;
  dropsAtLocationLevel?: boolean;
  noGearDrop?: boolean;
  alliesFirst?: boolean;
  /** As DungeonDef.sceneLevels, for this row only; replaces the dungeon's. */
  sceneLevels?: Record<number, Record<string, number>>;
  /** As DungeonDef.sceneLevel, for this row only; replaces the dungeon's. */
  sceneLevel?: number;
}

/**
 * One chapter of the game: a region, the boss that ends it, and the ceilings
 * that hold while it is the newest one a player has reached.
 *
 * The level cap is not a constant any more — it is whatever the player's
 * furthest chapter says. Chapter 1 (Nelychbo) caps heroes at 20 and drops gear
 * in 1..20; the next chapter raises both, and is added HERE rather than by
 * editing numbers scattered through the config.
 */
export interface ChapterDef {
  id: string;
  /** Shown to the player. */
  name: string;
  /** World-map region (Start.js id) whose dungeons belong to this chapter. */
  regionId: string;
  /** Winning this dungeon completes the chapter — the server records it. */
  bossDungeonId: string;
  /** Hero level ceiling while this is the furthest chapter reached. */
  heroLevelCap: number;
  /** The band gear dropped inside this chapter rolls its requiredLevel in. */
  dropLevels: { min: number; max: number };
  /** Chapter that must be COMPLETED first. Absent on the first chapter. */
  requires?: string;
}

export interface ProgressionConfig {
  /** In order, first chapter first. */
  chapters: ChapterDef[];
  /**
   * World-map regions that are shown but closed to EVERYONE, whatever they
   * have finished: dark on the map with a COMING SOON tag, no region menu, no
   * Drop Info, and every server path into their fights refuses them
   * (regions.ts `isComingSoon`, stageGate.ts). The designer, 2026-11-12:
   * Fenrirs (`hellvorge`) is not finished and will not be at launch - its
   * code stays, and taking its id out of this list opens it again. Windhaven
   * and Verdanthia joined it the same day: their islands read "coming soon"
   * on the map, but the server opened their rows after Nelychbo.
   */
  comingSoonRegions: readonly string[];
}

/**
 * One measured point on the difficulty curve: "this dungeon, at this hero level
 * with this much gear, should be won between minWin% and maxWin% of the time."
 * Simulated against the REFERENCE TEAM in tests/difficulty.test.ts, so it is a
 * claim about the actual game, not an abstract ratio. (It used to be simulated
 * against whatever `createAccount` handed out; since starters are summoned,
 * there is no single team every player has.)
 */
export interface DifficultyTarget {
  dungeonId: string;
  /** Every hero on the team is this level. */
  heroLevel: number;
  /** How many of the 4 heroes wear a full 6-slot set. */
  gearedHeroes: number;
  /** requiredLevel those pieces rolled at — it scales their value bands. */
  gearLevel: number;
  minWin: number;
  maxWin: number;
  /**
   * Why this row's band is NOT asserted yet, in a few words.
   *
   * Deferred, not disabled: the simulation still runs, so the row cannot rot
   * or start throwing unnoticed — only the min/max are skipped, because nobody
   * has decided what they should be. Every pending row is a balance decision
   * someone owes; delete the field the moment it is made.
   */
  pending?: string;
}

export interface DifficultyConfig {
  /**
   * Multiplies the LAST wave's enemy stats in a multi-stage dungeon. 1.0 = off.
   * A boss is made hard by its LEVEL in the dungeon table; this exists so that
   * can be tuned without moving levels, and every `targets` entry was measured
   * with it at 1.0.
   */
  bossStatMult: number;
  /**
   * Multiplies every DUNGEON enemy's HP/ATK (buildEnemyTeam's `dungeonId` param
   * — never applied to the tutorial, nelychbo-1, and never applied to a team built
   * with no dungeonId at all, e.g. PvP's own mirror-match NPC, which has its own
   * separate `pvp.difficulty.levelScale` knob).
   *
   * Exists because raising enemy HP alone (the earlier, rejected fix for
   * fights taking hundreds of turns) only ever produced FAKE difficulty: the
   * player's team already wins the underlying stat race at every gate, so a
   * bigger HP pool just made a win take longer — `DEFAULT_WAVE_MAX_TURNS`
   * (engine/state.ts) cut the fight off as a draw before it could resolve,
   * and a draw read as "not a win" in the old win% metric, LOOKING like real
   * difficulty it never was. `dungeonHpMult < 1` (a SHORTER fight) +
   * `dungeonAtkMult > 1` (real incoming damage) together make an
   * under-leveled/under-geared loss REAL and fast, while a well-prepared team
   * still wins — verified against `nelychbo-2`, the shallow gate right after
   * the tutorial. It does NOT (yet) reach `windhaven-1`/`verdanthia-1`/`hellvorge-1`: a
   * single global multiplier can't track how much faster the PLAYER's own
   * power grows with depth (more heroes geared, higher gear level) — those
   * three stay near-100%-win at every value from 5 to 30, far outside their
   * own targets. Their target bands in config.ts's own `difficulty` block are
   * set to what atk=5 ACTUALLY produces there (not the originally-intended
   * curve), flagged as waiting on a deeper balancing pass — a real, open
   * TODO, not a mistake — deeper-dungeon difficulty needs its own follow-up (most likely
   * a per-dungeon multiplier, since one global number provably can't do it —
   * see tests/difficulty.test.ts).
   */
  dungeonHpMult: number;
  /** See `dungeonHpMult` — the ATK half of the same pair. */
  dungeonAtkMult: number;
  /**
   * HP-only cut for the TUTORIAL ("nelychbo-1") specifically — separate from
   * `dungeonHpMult`/`dungeonAtkMult`, which are never applied to nelychbo-1 at
   * all (it must stay winnable by any fresh, ungeared level-1 account). The
   * tutorial was always trivially winnable (100% at every value tried) but
   * took ~88 ally-turns to grind through at its raw, unscaled enemy HP —
   * this exists purely to shorten that, never to make it harder. ATK is
   * deliberately left untouched (a lower HP pool alone can't make the
   * tutorial's own weak hits any more dangerous). 0.1 measured to land right
   * at the ~10-ally-turn target while staying 100% winnable.
   */
  tutorialHpMult: number;
  targets: DifficultyTarget[];
}

/** Summon (gacha) config. Rates are percent and must sum to 100. */
export interface SummonConfig {
  /** Classic-scroll / free-roll rates (both lanes share this table). Sum to 100. */
  rates: Record<Rarity, number>;
  /** Premium-scroll rates (better odds). Sum to 100. */
  premiumRates: Record<Rarity, number>;
  /** Summonable hero template ids per rarity. */
  pool: Record<Rarity, string[]>;
  /** Free-roll cooldown in ms (server-side; client clock not trusted). */
  freeRollCooldownMs: number;
  /** Guaranteed legendary on this many summons since the last legendary. */
  pityThreshold: number;
}

/** Gear/rune drop + roll config. Drops from dungeon wins; values roll in a band. */
export interface GearConfig {
  /**
   * Chance (percent) a dungeon win drops a piece of gear - for a dungeon
   * without a `locationLevel` (the Tower, the regions outside Nelychbo, a run
   * that names no row). A location with one drops by `locationDrops` instead.
   */
  dropChance: number;
  /**
   * How a LOCATION drops gear (a region-menu row with a `locationLevel`; the
   * designer, 2026-11-12): every win 0..`maxPieces` pieces (each count equally
   * likely), rarity by `dropRates` as everywhere, each piece's level its
   * location's level minus `below.min..below.max` (each equally likely), never
   * under 1. The chapter's boss row drops at its level exactly.
   */
  locationDrops: { maxPieces: number; below: { min: number; max: number } };
  /** Fraction the rolled value may fall below the rarity high (0.2 = up to 20% lower). */
  variance: number;
  /** Drop rarity distribution (percent, sum 100) — mirrors `summon.rates` for now. */
  dropRates: Record<Rarity, number>;
  /** The least hero level a piece of each rarity requires, under any dungeon level hint. */
  requiredLevelByRarity: Record<Rarity, number>;
  /** Per-rarity multiplier on a substat's base value (common 1.0 → mythical high). */
  rarityMult: Record<Rarity, number>;
  /** How many substats a piece rolls, by rarity (common=1 .. mythical=5). */
  slotCountByRarity: Record<Rarity, number>;
  /**
   * Placeholder base value per (stat, flavor) — the band substats roll within
   * (before rarity/level scaling). SPD has no `pct` entry (flat-only stat).
   */
  statBase: Record<GearStatKey, { flat: number; pct?: number }>;
  /**
   * Chance (percent) a substat rolls the PERCENT flavor instead of flat (SPD is
   * always flat). Percent substats scale with the hero's stats, so they're the
   * long-term premium roll — keeping this under 50 makes them the rarer, chased
   * outcome (the grind driver).
   */
  pctChance: number;
  /**
   * Percent substats rolled on a WEAPON get their value band multiplied by this
   * (e.g. 1.5 = 50% higher) — god-roll %-weapons are the top grind target.
   */
  weaponPctMult: number;
  /** Weapon-only innate base damage, by rarity (before level scaling). */
  weaponBaseDamage: Record<Rarity, number>;
  /**
   * Placeholder power-scaling factor applied on top of rarity: a piece's substat/
   * baseDamage band multiplies by `(1 + levelScale * (requiredLevel - 1))`, so a
   * low-`requiredLevel` piece of a given rarity is weaker than a high-level one of
   * the SAME rarity (grinding still matters). Tune freely — placeholder for now.
   */
  levelScale: number;
  /**
   * The UPGRADE building (upgrade.ts): the recurring Gold + material sink.
   * Two actions, both rolled on the server from a seeded counter:
   *   - ENHANCE +1..+`maxLevel`: a failed roll keeps the piece and spends the cost;
   *   - RARITY: a chance at the next rarity; a failed roll DESTROYS the piece.
   */
  upgrade: {
    /** The building's unlock: the ACCOUNT's level (`playerLevel`), never a hero's. */
    unlockLevel: number;
    /** The material item ids in `inventory.items`: iron (common) and Rekin metal (rare). */
    materials: { iron: string; rekin: string };
    enhance: {
      /** The highest enhancement level, +5. */
      maxLevel: number;
      /**
       * One row per level reached: `steps[0]` is the attempt at +1, `steps[4]`
       * at +5. Gold is for a COMMON piece; `goldRarityMult` scales it.
       */
      steps: Array<{ chancePct: number; gold: number; iron: number; rekin: number }>;
      goldRarityMult: Record<Rarity, number>;
      /**
       * Percent of each number on the piece (its weapon base damage, every
       * substat) that ONE enhancement level adds, by slot. Derived on read
       * (`enhancedGear`), never written into the piece.
       */
      bonusPctBySlot: Record<GearSlot, number>;
    };
    /**
     * The attempt at the NEXT rarity, keyed by the piece's CURRENT rarity. A
     * rarity with no row (mythical) cannot go higher; a legendary of any slot
     * goes on to mythical.
     */
    rarity: Partial<Record<Rarity, { chancePct: number; gold: number; iron: number; rekin: number }>>;
  };
  /**
   * What a piece is worth in Gold (the designer's model, 2026-09-16). A piece
   * does not remember where it dropped, so its worth comes from its
   * `requiredLevel`: the level falls in a band, the band is the Gold a win in
   * its dungeons pays, and the rarity multiplies that range. A piece rolls one
   * value inside the range when it is granted and keeps it (`GearInstance.price`);
   * selling it returns `sellPct` of that.
   */
  price: {
    /**
     * Lowest level first. A piece uses the LAST band whose `fromLevel` is at or
     * below its `requiredLevel`, and that band's Gold range is the span of the
     * named dungeons' own `loot.goldMin`..`loot.goldMax` — read from the dungeons,
     * not copied, so it cannot drift from what a win really pays.
     */
    bands: { fromLevel: number; dungeons: string[] }[];
    rarityMult: Record<Rarity, number>;
    /** Share of the price a sale returns. */
    sellPct: number;
    /** Prices are whole multiples of this. */
    roundTo: number;
  };
}

/** Tower (endless) config — floors generate a scaling enemy team. */
export interface TowerConfig {
  /**
   * Whether anyone may climb at all. The world map keeps the Tower's island
   * locked (no unlock rule yet); this is that rule on the server, where
   * POST /api/tower/battle used to have no gate. The chapter progression is
   * meant to replace it with a real condition.
   */
  open: boolean;
  /** Enemy level on floor 1; +`levelPerFloor` each floor. */
  baseLevel: number;
  levelPerFloor: number;
  /** Energy per climb. */
  energyCost: number;
  /** Enemies per floor. */
  enemyCount: number;
  /** Hero ids the floor draws from (non-boss). */
  pool: string[];
  /** The boss hero id, fielded every `bossEvery` floors. */
  boss: string;
  bossEvery: number;
  /** Gold reward = `goldBase + floor × goldPerFloor` (range), scales with depth. */
  goldBase: number;
  goldPerFloor: number;
  /** Player + hero XP per cleared floor. */
  rewardXp: number;
  heroXp: number;
}

/**
 * Hero SACRIFICE + SELL config — the roster's only outflow.
 *
 * ⚠ EVERY NUMBER IN THIS BLOCK IS A BALANCE PLACEHOLDER. They are a first
 * pass, deliberately kept together in ONE place (rather than split across a
 * fuse block and a sell block) so tuning never means hunting through the file.
 * Nothing else should hardcode a sacrifice/sell number.
 *
 * Named `FuseConfig` for continuity: the sacrifice mechanic IS the pre-existing
 * fusion (`src/game/fusion.ts`) — feeding heroes into a target for XP — reached
 * under a new name from the new screen, not a second implementation of it.
 */
export interface FuseConfig {
  /** Hero XP granted per consumed fodder (flat), plus a small per-fodder-level bonus. */
  xpPerFodder: number;
  xpPerFodderLevel: number;
  /**
   * Multiplies a fodder's XP by ITS OWN rarity, so feeding a legendary is not
   * worth the same as feeding a common. Applied per fodder, then summed.
   * A hero whose template is missing (e.g. a retired one still owned by an old
   * save) falls back to 1.0 rather than throwing — see fusion.ts.
   */
  xpRarityMult: Record<Rarity, number>;
  /** Player level that unlocks the sacrifice/sell building (server-enforced). */
  unlockLevel: number;
  /**
   * Refuse any hero-CONSUMING action that would leave the account with fewer
   * than this many heroes — `sellHeroes()` and `fuseHeroes()` both check it.
   * 4 = "you must always be able to field a full battle line"; 1 would be
   * "you can never sell your very last hero". The active/defense team guard is
   * separate and always applies.
   */
  minHeroesKept: number;
  /** Gold paid for a sold hero. Mirrors gear.sell's own shape and its seeded factor. */
  sell: {
    rarityBase: Record<Rarity, number>;
    perLevel: number;
    randomRangePct: number;
  };
}

/** Battle-replay store config (capped ring buffer per account). */
export interface ReplayConfig {
  /** Max stored replays per account (oldest evicted). */
  maxPerAccount: number;
  /** A replay older than this many days is never served and its file is deleted. */
  maxAgeDays: number;
}

/** In-app notification store config (capped ring buffer per account). */
export interface NotifyConfig {
  /** Max stored notifications per account (oldest evicted). */
  max: number;
}

/** Global village chat config. */
export interface ChatConfig {
  /** Max stored messages (oldest evicted). */
  max: number;
  /** Max message length. */
  maxLen: number;
  /** Minimum ms between posts per account (anti-spam). */
  minIntervalMs: number;
  /** Most posts one account may make in a rolling minute, across every channel. */
  maxPerMinute: number;
  /** The same text (case and spacing ignored) twice within this many ms is refused as a repeat. */
  repeatWindowMs: number;
  /** Refused posts (too fast, over the minute, a repeat) within `strikeWindowMs` that start a temporary mute. */
  strikesToMute: number;
  strikeWindowMs: number;
  /** How long the temporary mute lasts. It ends by itself; the operator's own mute is separate. */
  muteMs: number;
}

/**
 * Anti-abuse thresholds (src/game/abuse.ts). Crossing one only MARKS the
 * accounts for review - nothing is ever refused or banned because of it.
 */
export interface AbuseConfig {
  /** Days an address/device sighting, a PvP result or a transfer is kept after it was last seen. */
  retentionDays: number;
  /** Distinct accounts seen on one address before they are marked. */
  sharedAddressAccounts: number;
  /** Distinct accounts seen on one /24 (IPv4) or /48 (IPv6) network. */
  sharedNetworkAccounts: number;
  /** Accounts created from one address within `signupWindowHours`. */
  signupsPerAddress: number;
  signupWindowHours: number;
  /** Distinct accounts seen with one device id. */
  sharedDeviceAccounts: number;
  /** The window PvP pairs are judged over. */
  pvpWindowDays: number;
  /** Linked accounts (same address or device): matches, and the winner's share, that mark the pair. */
  pvpLinkedMinMatches: number;
  pvpLinkedOneSidedShare: number;
  /** Any two accounts: the same, stricter, since real rivals meet often in a small player base. */
  pvpAnyMinMatches: number;
  pvpAnyOneSidedShare: number;
  /**
   * Win trading with the winner swapping sides (A beats B, B beats A, ...),
   * which the one-sided share never sees: at least `pvpTradeMinMatches`
   * decided matches in the window, each account winning at least two, and the
   * winner changing between consecutive results this share of the time or more.
   */
  pvpTradeMinMatches: number;
  pvpTradeAlternateShare: number;
  /** The same two accounts meeting this often within one server day. */
  pvpPairMatchesPerDay: number;
  /** Memory bounds. */
  maxAddressesPerAccount: number;
  maxDevicesPerAccount: number;
  maxResultsPerPair: number;
}

/**
 * Private messages between two friends (dm.ts). Every limit is per SENDER:
 * the one sending is the one who can flood, and a limit the recipient's
 * traffic could use up would let one friend silence another.
 */
export interface DmConfig {
  /** Messages kept per conversation (oldest evicted). */
  maxPerConversation: number;
  /** Max message length. */
  maxLen: number;
  /** Minimum ms between two messages from one sender, to anyone. */
  minIntervalMs: number;
  /** Max messages one sender may send in any rolling minute, to anyone. */
  maxPerMinute: number;
  /**
   * Max messages in a row to one friend who has not written back. Past it the
   * sender waits for an answer: a friend who stopped replying is not a
   * mailbox to fill.
   */
  maxUnanswered: number;
}

/**
 * Player-to-player reporting. Only OTHER players can be reported (never
 * yourself), and one report per reporter per target ever counts — so the count
 * is "how many DISTINCT players flagged this account", not how many times a
 * single griefer clicked. Once a target reaches `flagThreshold` distinct
 * reporters it is written to a review file for the operator to look at by hand;
 * nothing is ever auto-banned or auto-hidden.
 */
export interface ReportConfig {
  /** Distinct reporters needed before a target is written to the review file. */
  flagThreshold: number;
  /** Max reports one account may file per rolling day (anti-abuse). */
  maxPerReporterPerDay: number;
  /** Max stored reports (oldest evicted — the review file is the durable record). */
  max: number;
}

/**
 * Player-uploaded profile photos. There is no image library on the server, so
 * the CLIENT does the crop/resize (to a square) and the server VALIDATES what
 * it receives: magic bytes for an allowed type, real pixel dimensions parsed
 * straight out of the PNG/JPEG header, and a hard byte cap. A client can
 * therefore never smuggle in a 10000x10000 image or a non-image payload.
 */
export interface AvatarConfig {
  /** Exact square size (px) the client must send; anything else is rejected. */
  size: number;
  /** Hard cap on the uploaded bytes. */
  maxBytes: number;
  /** Allowed image types (checked by magic bytes, not by a client-sent label). */
  allowedTypes: ("png" | "jpeg" | "webp")[];
}

/** Hero leveling (free, XP-driven) config. */
export interface HeroLevelConfig {
  /** XP needed per level (flat). */
  xpPerLevel: number;
  /** Hard level cap. */
  maxLevel: number;
}

/** Spell-unlock Gold-sink config. */
export interface SpellUnlockConfig {
  /**
   * Requirement to unlock the next spell. tiers[0] = unlock the 2nd spell,
   * tiers[1] = the 3rd. Each needs the hero at `requiredLevel` and costs gold.
   */
  tiers: Array<{ requiredLevel: number; goldCost: number }>;
}

/** The three quest periods this system tracks — each with its own reset
 *  cadence + its own account-side progress bucket (Account.dailyQuests /
 *  weeklyQuests / monthlyQuests). */
export type QuestPeriod = "daily" | "weekly" | "monthly";

/** A quest objective kind (progress source). "win-dungeon" needs a specific
 *  `objective.dungeonId` (a named location, e.g. "clear Nelychbo I
 *  5 times") — "win-dungeons" (plural) is any dungeon, any location.
 *  "reach-hero-level" is a high-water-mark (the highest level ANY hero has
 *  reached since the quest's own last reset), not an additive counter. */
/**
 * Gear slots ANY class can wear. The designer's own rule, written into the
 * tutorial he authored: "Rings can be equipped by any Hero, but other
 * equipment pieces may be restricted to a specific Class."
 *
 * One list, read by both sides — the server's `equipGear` and the client's
 * `gearForSelector` — so a ring can never be offered where it cannot be worn,
 * or refused where it is offered.
 */
export const CLASSLESS_GEAR_SLOTS: readonly GearSlot[] = ["ring"];

/** Whether `heroClass` may wear a piece of `slot` made for `gearClass`. */
export function gearFitsClass(
  slot: GearSlot,
  gearClass: string | undefined,
  heroClass: string | undefined,
): boolean {
  return CLASSLESS_GEAR_SLOTS.includes(slot) || gearClass === heroClass;
}

/** Whether a hero of `heroLevel` may wear a piece that needs `requiredLevel`.
 *  The server's own rule (`equipGear`); the client asks this very function
 *  before it points a player at a piece, so the two cannot disagree. */
export function gearFitsLevel(requiredLevel: number | undefined, heroLevel: number): boolean {
  return (requiredLevel ?? 1) <= heroLevel;
}

/** Whether the web asks this account for a name: on first entry, and once the operator has taken it away. */
export function accountNeedsName(a: Pick<Account, "nameSet" | "nameForced">): boolean {
  return !a.nameSet || a.nameForced === true;
}

export type QuestObjectiveKind =
  | "win-dungeons"
  | "run-dungeons"
  | "spend-energy"
  | "summon"
  | "equip-item"
  | "win-dungeon"
  | "reach-hero-level"
  /** Enemies beaten in WON PvE battles: a win means every enemy of every wave
   *  fell. A loss counts none — the reward-only path (quickplay)
   *  have no battle to count from, and a win is the one outcome all paths share. */
  | "defeat-enemies"
  /** Won PvE battles against a chapter's boss dungeon (`chapters[].bossDungeonId`). */
  | "defeat-boss"
  /** Finished PvP matches, casual or ranked (a ranked one cut short does not count). */
  | "play-pvp"
  /** Won PvP matches (a ranked win counts only when it was rewarded). */
  | "win-pvp"
  /** Anything bought: Gold (shop goods, the Daily Shop, autoplay) or Arena Points. */
  | "buy-item"
  | "upgrade-gear"
  | "unlock-spell"
  /** Heroes consumed as sacrifice fodder (counts each hero). */
  | "sacrifice-heroes"
  /** Heroes sold (counts each hero). */
  | "sell-heroes"
  /** Opening a screen, e.g. the shop. The server cannot see a screen, so this
   *  is the client's word: keep its rewards small (see `QUEST_VISIT_PLACES`). */
  | "visit";

/** A quest definition. `objective.dungeonId` is only used (and required) by
 *  the "win-dungeon" objective kind, `objective.place` by "visit". */
export interface QuestDef {
  id: string;
  description: string;
  objective: { kind: QuestObjectiveKind; target: number; dungeonId?: string; place?: string };
  reward: { energy?: number; gold?: number; scrolls?: number };
  /** Kept in config but NOT OFFERED: never added to an account's set, never
   *  listed, counted or claimable. Says why, and when it comes back. A quest
   *  whose action has no screen is a promise the player cannot keep. */
  parked?: string;
}

/** Quest config: one shared daily reset boundary + one quest list per period. */
export interface QuestConfig {
  /** Offset (ms) shifting every period's reset boundary from UTC midnight. */
  resetOffsetMs: number;
  daily: QuestDef[];
  weekly: QuestDef[];
  monthly: QuestDef[];
}

/** Player-facing view of a quest's live state, for whichever period it
 *  belongs to. */
export interface QuestView {
  id: string;
  period: QuestPeriod;
  description: string;
  target: number;
  progress: number;
  complete: boolean;
  claimed: boolean;
  reward: QuestDef["reward"];
}

/** Result of claiming a quest reward. */
export interface QuestClaimResult {
  claimId: string;
  questId: string;
  reward: { energy: number; gold: number; scrolls: number };
}

/**
 * Web autoplay config. A one-time unlock that is then permanent — no per-run
 * fee, and no level gate (the designer, 2026-11-12). Bought for Gold, through
 * the autoplay unlock route or the shop's goods (goodsShop.ts) - one price,
 * `unlockCost`, for both.
 */
export interface AutoplayConfig {
  /** One-time Gold cost to unlock autoplay (permanent; no per-run fee). */
  unlockCost: number;
}

/** Quick play: an instant, battle-free run of a dungeon the player has mastered. */
export interface QuickPlayConfig {
  /** Wins a dungeon needs before quick play unlocks for it. */
  unlockWins: number;
}

/** Account/profile config. */
export interface AccountConfig {
  /** Display-name length bounds (inclusive). */
  nameMin: number;
  nameMax: number;
  /**
   * Completed dungeon runs required before chat and founding a guild unlock.
   *
   * The point is that it cannot be waited out — a delay can. `runCounter` is
   * bumped only by a real dungeon run (never by summoning), so 1 is the
   * cheapest proof that an account belongs to somebody playing the game.
   */
  minRunsForSocial: number;
  /** How long after setting a name the account must wait to change it again (ms). */
  renameCooldownMs: number;
  /** How long a deleted account's name stays unavailable to anyone else (ms; releasedNames.ts). */
  deletedNameHoldMs: number;
  /**
   * How many unfinished manual battles one account may hold a refund claim on.
   *
   * Not a limit on play: the client holds one battle, and energy already bounds
   * the rest (a full 120 bar buys 60 starts at the cheapest dungeon). It bounds
   * the ROW, so a scripted client cannot grow one account without limit. Past
   * it the oldest claim is dropped, not the start refused — see
   * `rememberOpenBattle`.
   */
  maxOpenBattles: number;
}

/** Guild system config. */
export interface GuildConfig {
  /** Max members per guild (including the leader). */
  memberCap: number;
  /** Name length bounds (1..nameMaxLen after trim). */
  nameMaxLen: number;
  /** Tag length bounds. */
  tagMinLen: number;
  tagMaxLen: number;
  /** Gold cost to found a guild. */
  createCostGold: number;
  /** Bounds on the join-request queue of a "request" guild. */
  joinRequests: {
    /** How many guilds one account may be waiting on at once. */
    perAccount: number;
    /** How many pending requests one guild will hold. */
    perGuild: number;
    /** How long a request stays pending before it is dropped (ms). */
    ttlMs: number;
  };
  /** Bounds on the invites a leader has sent out. */
  invites: {
    /** How many invites one guild may have waiting at once. */
    perGuild: number;
    /** How long an invite stays open before it is dropped (ms). */
    ttlMs: number;
  };
  /** Elo a freshly founded guild starts at (rises/falls in guild wars). */
  startElo: number;
  /** Cooldown between wars a guild can declare (ms). */
  warCooldownMs: number;
  /** Cooldown before a guild can be the target of another war, by any guild (ms). */
  targetCooldownMs: number;
  /** Minimum time between two war rewards to the same account, in any guild (ms). */
  warRewardCooldownMs: number;
  /**
   * A war pays only when this many of its rounds COUNT: both members fielded
   * a team, and neither is linked to the other (abuse.ts, address or device) -
   * and the winning
   * guild won most of those rounds. Walkovers (a member with no team) and
   * rounds against alts decide the war's Elo, never its reward.
   */
  warMinCountedRounds: number;
  /** Rewarded wars between the same two guilds per server day, either direction. */
  warRewardsPerGuildPairPerDay: number;
  /** How long a kicked account is refused when it tries to rejoin that guild (ms). */
  kickRejoinCooldownMs: number;
  /** The longest guild description the server keeps (characters, after cleaning). */
  descriptionMaxLen: number;
  /** Guild Elo gained by the winner / lost by the loser of a war. */
  warElo: number;
  /** Gold granted to each member of the winning guild. */
  warReward: { gold: number };
}

/** Friend system config. */
export interface FriendConfig {
  /** Max accepted friends per account. */
  maxFriends: number;
  /** Max simultaneously pending outgoing requests. */
  maxPendingOut: number;
  /** Max pending incoming requests one account can hold; past it, new requests to it are refused. */
  maxPendingIn: number;
  /** How long a pending request lives before it expires on its own (ms). */
  requestTtlMs: number;
  /**
   * New requests one account may send in a rolling 24 h.
   * Every request pushes a notification to its target, and a cancel frees
   * the pending seat at once, so `maxPendingOut` alone let a sender
   * send-cancel-send the same player's feed full. Counted on
   * `Account.friendRequestsSent`, server time.
   */
  maxRequestsPerDay: number;
  /**
   * New requests to ONE player in a rolling 24 h. The total above is larger
   * than a notification feed (`notify.max`), so on its own it would still let
   * one sender fill one player's feed.
   */
  maxRequestsPerTargetPerDay: number;
}

/** One Arena-shop item (bought with Arena Points). */
export interface ArenaShopItem {
  item: string;
  cost: number; // arena points
  describe: string;
  gold?: number;
  scrolls?: number;
  energy?: number;
  /** At most this many of this item per account per server day; absent = no limit. */
  perDay?: number;
}

/**
 * PvP config, shared by both real modes (the old async attack-charge ladder
 * that used to live here has been fully removed): startRating/eloMaxDelta/
 * eloHigher/eloLower are the Elo-swing math `pvp-live.ts` (ranked) settles
 * matches with; arenaShop/minigame are shared by both casual and ranked
 * (Arena Points, earned by either mode, are spent in arenaShop; minigame is
 * the Arena's minigames both modes play); casual/live are each mode's own
 * sub-config.
 */
export interface PvpConfig {
  /** Elo every account starts at. */
  startRating: number;
  /** Hard cap on the Elo change from a single match. */
  eloMaxDelta: number;
  /**
   * Elo swing *magnitude* (a min–max range, rolled deterministically) when a
   * player's own Elo is >= their opponent's (favourite) vs < (underdog). Win
   * adds it, loss subtracts it (Elo floored at 0).
   */
  eloHigher: { min: number; max: number };
  eloLower: { min: number; max: number };
  /**
   * The pace of every Arena fight (casual, ranked, a guild war, the
   * trial): both sides' HP and DEF x these, in one place (arenaRules.ts
   * paceTeam). The one lever on how long a fight lasts and how much a hit hurts.
   */
  pace: { hpScale: number; defScale: number };
  /** Items buyable with Arena Points. */
  arenaShop: ArenaShopItem[];
  /** The Arena's minigames every 3rd round, and the blessings they win (src/game/minigame.ts). */
  minigame: MinigameConfig;
  /** Casual PvP: fight an NPC team at a chosen difficulty for Gold + XP. */
  casual: CasualPvpConfig;
  /**
   * How an Arena fight (ranked, casual, a guild war's) ends: from
   * `suddenDeath.afterTurns` unit-turns hits land harder each unit-turn and
   * heals weaker (src/engine/suddenDeath.ts); at `maxTurns` the HP left
   * decides. Read by pvpFightRules.
   */
  fight: { maxTurns: number; suddenDeath: SuddenDeath };
  /** Ranked PvP: a live realtime queue, both players connected. */
  live: LivePvpConfig;
}

/**
 * The Arena's minigames (src/game/minigame.ts): before the first turn of every
 * 3rd round (src/engine/rounds.ts) both players get the same one at the same
 * moment; each who passes wins the announced blessing for their side
 * (src/engine/blessings.ts). The server draws the challenge, keeps it until
 * `revealAt` and measures the time itself. Every number is a placeholder.
 */
export interface MinigameConfig {
  /** Off: ranked and casual play with no minigames at all. */
  enabled: boolean;
  /** The 3-2-1 on screen before the challenge is revealed, ms. */
  countdownMs: number;
  /** How long both screens show the results before the fight goes on; the next turn's clock starts after it. */
  resultMs: number;
  /** The most of ONE leg of a player's latency the server takes off its own measure, ms. */
  latencyCapMs: number;
  /** A client's own time is taken only within this much of the server's measure, ms. */
  clientToleranceMs: number;
  /** How many round-trip samples a player's latency is the median of. */
  rttSamples: number;
  /** How many of the latest `serverNow` values handed to an account its echo may name (minigame.ts LatencyTracker). */
  echoKept: number;
  /** a x b, a and b in min..max with the product at most maxProduct; pick the answer among `choices` within limitMs. */
  math: { limitMs: number; minFactor: number; maxFactor: number; maxProduct: number; choices: number };
  /** Wait for green: it comes delayMin..delayMax after the reveal; a press minMs..maxMs after it passes. */
  reaction: { delayMinMs: number; delayMaxMs: number; minMs: number; maxMs: number };
  /** One press while the needle sweeps (eased, sweepMs a way): within passZone of the zone's centre. */
  needle: { sweepMs: number; passZone: number; targetSpread: number; limitMs: number };
  /** `count` arrows, each pressed within perArrowMs of the one before, all of them right. */
  arrows: { count: number; perArrowMs: number };
  /**
   * The fastest a person answers, ms from the reveal (the reaction's is its
   * own `reaction.minMs`, after green): a would-be pass under it is no pass,
   * and counts toward the review mark (`review`; minigame.ts humanFloorOf). The
   * arrows' floor is `arrowEach` per arrow, for all of them.
   */
  humanFloorMs: { math: number; needle: number; arrowEach: number };
  /**
   * When an account is marked for review (minigame.ts minigameReviewPattern):
   * a pattern, never one result. One time under the floor is still no pass,
   * but it marks nothing alone - a person has a lucky reaction now and then.
   */
  review: {
    /** `minUnderFloor` results under the human floor among the account's last `window`. */
    window: number;
    minUnderFloor: number;
    /**
     * Times too even to be a person's: at least `minSamples` would-be passes
     * of one kind among the account's last `window` results, with a spread
     * (standard deviation / mean) under `maxCv`. Not the needle: its time
     * follows where the zone is, so a perfect hand's times vary anyway.
     */
    steady: { window: number; minSamples: number; maxCv: number };
  };
  /** A bot never plays a minigame: it rolls one, at these chances. */
  bots: {
    /** The ranked queue bot, "Training Bot" (LivePvpConfig.queueBot). */
    queue: number;
    /** Guild war: the member's own pass rate over their last `window` results, pulled toward `prior` with `priorWeight`, clamped. */
    guild: { window: number; prior: number; priorWeight: number; min: number; max: number };
  };
  /** Results kept per account (Account.minigameLog). */
  logSize: number;
}

/** One casual-PvP difficulty (vs an NPC team). */
export interface CasualDifficulty {
  id: "easy" | "medium" | "hard";
  label: string;
  /** NPC team level = the player's own average hero level x this. */
  levelScale: number;
  /** The NPC's chance to pass each of the Arena's minigames (it rolls, it never plays). */
  minigamePass: number;
  /** Rewards on a win (a loss pays nothing). */
  reward: { gold: number; playerXp: number };
}

/** Casual PvP config. */
export interface CasualPvpConfig {
  /** Energy spent to start a casual match (gates the Gold faucet). */
  energyCost: number;
  difficulties: CasualDifficulty[];
}

/**
 * Ranked PvP: a live realtime queue. Both players are connected and take real
 * turns against each other; the loser's team is NOT an AI-run defense snapshot.
 *
 * Transport is polling, not websockets — for a turn-based game the two are
 * indistinguishable to the player (the minigame runs locally, only its result
 * is sent), reconnect is free, and it works anywhere plain HTTP does. The
 * match state below is deliberately transport-agnostic so a websocket can be
 * dropped in later without a rewrite.
 */
/** The Agent's three levels (trialAgent.ts). */
export type AgentDifficulty = "apprentice" | "veteran" | "champion";

/**
 * The launch event (trial.ts): every match
 * hands both players a random four at the level cap with legendary gear, of
 * the same classes and rarities - the player's own heroes and gear take no
 * part. Every number here is a placeholder for the designer to approve.
 */
export interface TrialConfig {
  /** The event's name in the Event window and the notifications. */
  name: string;
  /** How long an event runs once started, when nothing names its end. */
  durationDays: number;
  /** The look at both fours before the fight (the pick phase of a live match). */
  previewMs: number;
  points: {
    /** A win over another player. */
    pvpWin: number;
    /** A win over the Agent, by its level. */
    agentWin: Record<AgentDifficulty, number>;
    /** The consolation of a loss that was fought (at least `minTurnsForReward`). */
    loss: number;
    /** Added to a win for every win before it in the current streak... */
    streakStep: number;
    /** ...up to this much. */
    streakMax: number;
  };
  /** Matches a server day that earn points; past it a match is played for nothing. */
  dailyRewardedMatches: number;
  /** Wins over one opponent a server day that earn points (win trading). */
  maxRewardedWinsVsOpponentPerDay: number;
  /** Unit-turns a match must last for a loss to console or a win to pay. */
  minTurnsForReward: number;
  /** Nobody to pair with this long: the Agent takes the queued player. */
  queueAgentAfterMs: number;
  /** The Agent's level when it answers the queue. */
  queueAgentDifficulty: AgentDifficulty;
  /**
   * The Agent, by level: its name and portrait (a hero's id), how often it
   * plays a worse move than its best (percent of its turns, drawn from its own
   * seed - never the battle's), how often it passes an Arena minigame, and
   * how long it takes over a turn once the screen has played the last one.
   */
  agents: Record<AgentDifficulty, { name: string; portrait: string; mistakePct: number; minigamePass: number; thinkMs: number }>;
  /** What the final ladder pays, by rank (inclusive ranges, first match wins). */
  prizes: Array<{ fromRank: number; toRank: number; gold: number; premiumScrolls: number; title?: string }>;
  /** Everyone outside `prizes` who played at least `minMatches` matches. */
  participation: { minMatches: number; gold: number };
  /** Rows of the ladder the Event window shows. */
  ladderSize: number;
}

export interface LivePvpConfig {
  /** Seconds a player has to act before the server takes the AI's turn for them. */
  turnTimeoutMs: number;
  /**
   * On top of `turnTimeoutMs`: the time the client needs to play the action
   * that started the turn, derived from that action's events and capped
   * (turnAllowance.ts). The player's own 20 s starts when the screen is ready.
   */
  turnAllowance: TurnAllowanceConfig;
  /**
   * A ranked match opens with a pick: each
   * player picks up to four of their own heroes within this long. Whatever is
   * not picked by then is completed from the player's favourites, then the
   * active team, then the roster (seeded, so a replay is reproducible).
   */
  pickMs: number;
  /** A queued player is matched with anyone within this Elo… */
  queueRange: number;
  /** …widened by this much per second spent waiting… */
  queueWidenPerSec: number;
  /** …up to this cap (after which anyone is a valid opponent). */
  queueRangeMax: number;
  /** Dropped from the queue after this long with no poll (client closed the tab). */
  queueStaleMs: number;
  /** Match is force-settled if a player stops polling for this long mid-match. */
  matchStaleMs: number;
  /** Not heard from this long, a player shows to the other as disconnected (with the countdown to `matchStaleMs`). */
  awayAfterMs: number;
  /** Consecutive auto-taken turns before the absent player forfeits. */
  autoTurnsBeforeForfeit: number;
  /**
   * A player whose screen has not built the fight yet (no POST .../loaded)
   * has no turn taken for them by the AI until this long after the fight
   * started: their turn's deadline is pushed to then, and the opponent sees
   * them as loading. Capped, so a client that never says it is ready cannot
   * stall a match (at 1.5 s latency and
   * 200 KB/s the fight took ~2 minutes to build and the match was lost on
   * auto-taken turns before the player saw it).
   */
  loadGraceMs: number;
  /** Gold credited to the winner (the competitive earn). */
  winGold: number;
  /** Arena Points granted per ranked win (same currency as the async arena). */
  winPoints: number;
  /**
   * Unit-turns (both sides) a match must reach before its winner is rewarded
   * at all - Elo, points or Gold. The loser loses Elo either way.
   */
  minTurnsForReward: number;
  /**
   * The fight (from the end of the pick to the end) must have lasted this long
   * on the server's clock before a win pays anything - a script plays 12
   * unit-turns in 2 s, a person needs well over a minute (pvpRewardGate.ts).
   */
  minFightMs: number;
  /**
   * Moves each player made themselves (not auto-taken by the server) before a
   * fight that ended on the field pays its winner. A fight the loser left (a
   * forfeit after the start, gone, turns auto-taken) asks only the winner for one.
   */
  minOwnTurns: number;
  /**
   * Rewarded wins between the SAME two accounts per server day, both
   * directions together (A over B and B over A count against one number).
   */
  maxRewardedWinsPerPairPerDay: number;
  /**
   * Losing a ranked match by forfeit (pressed, gone, turns auto-taken) before
   * `minTurnsForReward` unit-turns is a quick forfeit; `max` of them within
   * `windowMs` shut the ranked queue for `cooldownMs` (Elo tanking, smurfing).
   */
  quickForfeit: { max: number; windowMs: number; cooldownMs: number };
  /**
   * Max Gold one account can earn from ranked wins in a single server day: the
   * ceiling on what a pair of colluding accounts trading wins can extract.
   */
  dailyGoldCap: number;
  /**
   * The queue bot, "Training Bot" (pvp-live.ts QueueBotConfig): a player
   * alone in the queue for `afterMs` fights a mirror of their pick, as a
   * training match - no Elo, Gold or Arena Points. It locks its pick
   * `pickDelayMs` into the pick and moves `moveDelayMs` into its turns.
   */
  queueBot: { afterMs: number; pickDelayMs: number; moveDelayMs: number };
}

/**
 * A fact the SERVER checks before a tutorial step may complete. A step without
 * one completes on the client's word — nothing is paid for those, and the only
 * reward sits behind the last step, which the service additionally gates on a
 * played run.
 */
export type TutorialFact =
  /** The account owns at least one hero (the tutorial x10 has been opened). */
  | "has-heroes"
  /** The account has started a run since the tutorial's battle began - for
   *  the first time, or again after `tutorialBattleLost` sent it back
   *  (`runCounter` above `Account.tutorialBattleMark.runs`). */
  | "run-played"
  /** At least one hero is marked as a favourite. */
  | "has-favorite"
  /** At least one hero wears at least one piece of gear. */
  | "gear-equipped"
  /** At least one hero has unlocked a spell beyond its first (`unlockSpell`). */
  | "spell-unlocked";

/** One line of a tutorial conversation (the client's `Dialogue.svelte` shape). */
export interface TutorialLine {
  speaker?: string;
  /** Hero/monster name for a drawn stand-in portrait (web `Sprite.svelte`). */
  sprite?: string;
  /** Portrait image URL (e.g. "/ui/portraits/guide.webp"); wins over `sprite`. */
  portrait?: string;
  text: string;
  /** The line on the PC layout, where the screen it talks about looks different (as TutorialTarget.pcText). */
  pcText?: string;
}

/**
 * One place a "point" step can send the player, and what to say while it does.
 * `id` names a target the web client registers (`web/src/lib/tutorial/targets.ts`).
 */
export interface TutorialTarget {
  id: string;
  text: string;
  /**
   * The line on the PC layout, where the control it names is drawn
   * differently: the PC battle HUD has one SPEED button (not 1x / 2x / 3x)
   * and puts the skills by the acting hero (not bottom right). Left out, the
   * PC layout shows `text` too.
   */
  pcText?: string;
}

/**
 * One onboarding-tutorial step. Three kinds, one per way the client shows it:
 *  - "dialogue": a conversation at the bottom of the screen (tap to advance).
 *  - "info": a card with a title and descriptive text, and a Continue button.
 *  - "point": a pointer at one control, with everything else locked. `targets`
 *    is a PATH, outermost first (village button -> screen -> the control); the
 *    client points at the deepest one currently on screen, so a player who
 *    backs out is led back in rather than stranded. It ends on `requires` when
 *    it has one, else when the player presses its LAST target.
 *
 * Target ids the web client registers today. This list goes stale the moment
 * someone adds a target and forgets it here; the real set is every
 * `use:tutTarget={...}` and `registerTarget(...)` in web/src.
 *   village, map:  village-summon, map-<region> (map-nelychbo, map-hellvorge)
 *   navigation:    nav-<tab> (nav-dungeons, nav-character, nav-shop, ...),
 *                  screen-close
 *   summon:        summon-basic, summon-x10
 *   adventure:     stage-<n> (stage-1), prep-roster, prep-start
 *   battle:        battle-enemy, battle-ally, battle-<hud zone>
 *                  (battle-skill0..2, battle-auto, battle-gear,
 *                  battle-speed1..3)
 *   victory chest: chest-open, chest-continue
 *   heroes:        heroes-hero, heroes-<tab> (heroes-favorite,
 *                  heroes-equipment), heroes-hero-skill (every tile whose
 *                  hero can unlock its next spell), heroes-spell-unlock,
 *                  heroes-unlock-confirm
 *   equipment:     equip-slot-ring, equip-gear-tile, equip-confirm,
 *                  item-action
 */
export interface TutorialStep {
  id: string;
  kind: "dialogue" | "info" | "point";
  title: string;
  body: string;
  /** "dialogue" only: the conversation. */
  lines?: TutorialLine[];
  /**
   * "dialogue"/"info" only: where it is shown. Default "village" (which waits
   * for the player to be back in the village); "battle" waits for a fight;
   * "anywhere" shows on whatever screen the player is on.
   */
  at?: "village" | "battle" | "anywhere";
  /** "point" only: the path of controls to point at, outermost first. */
  targets?: TutorialTarget[];
  /** "point" only: who says the pointer's caption, drawn as a conversation bar. */
  speaker?: string;
  sprite?: string;
  portrait?: string;
  /**
   * Draw the step's hint ON the thing it talks about instead of dimming the
   * screen around one control:
   *  - "enemies": a downward arrow over every targetable enemy, so the player
   *    picks whichever they like (a ring around ONE enemy both chose for them
   *    and had to be cropped to a sprite that moves).
   *  - "bars": a highlight around every unit's HP/turn bars, for the step that
   *    explains them.
   * A marked step draws no dim and no ring. It still lists its `targets`, which
   * is what notices the press that completes it.
   */
  mark?: "enemies" | "bars";
  /**
   * Say NOTHING while this step's target is not on screen yet, instead of
   * falling back to `body`. For a step that waits on something playing out —
   * the summon animation finishing, the last enemy falling — so its
   * instruction appears with the thing it names rather than over the wait.
   * The escape hatch is unchanged: no target still means no dim and no block.
   */
  quiet?: boolean;
  /**
   * The step is DONE once the player is in the village (no screen open): it
   * only exists to get them out of a screen. Without it a reload strands the
   * player - it lands them in the village, with nothing open to close, on a
   * step that ends only on a press of that screen's way out. Client-side
   * (TutorialCoach), on the client's word like any pointer step without
   * `requires`; never give it one that also has `requires`.
   */
  endsInVillage?: boolean;
  /**
   * The step belongs to the tutorial's battle: the fight itself and the
   * rewards after it. A player in the village on such a step has lost the
   * screen it talks about (a reload, a fight left early, a defeat). The
   * server then decides where the tutorial goes (`tutorialBattleLost`):
   * past the rewards if the battle was won - its loot is already on the
   * account - and otherwise back to `TutorialConfig.battleFrom` to fight it
   * again with the usual guidance.
   */
  battle?: boolean;
  /**
   * A leftover: the step pointed at the Shop, which a removed client layout
   * did not have; there the client completed it on its own, without drawing
   * it (what it grants still arrives, since the server hands that over on
   * completion whoever asks). No client acts on it now. Only for a step the
   * client's word completes: never with `requires` or `battle`.
   */
  webOnly?: boolean;
  /**
   * The step points at something the PC layout's Heroes window does not have:
   * the EQUIPMENT tab of the Heroes/Equipment pair the phone layout keeps
   * (equipment/PcHeroes.svelte shows the paperdoll beside the hero). On the PC
   * layout the client completes it on its own, without drawing it, as
   * `webOnly` once did. Same limits: never with `requires` or
   * `battle`.
   */
  skipOnPc?: boolean;
  /**
   * "point" only: the step asks the player to LOOK at its last target, not to
   * press it. It ends on a mouse resting on that target, a press anywhere on
   * it (a phone has no hover - a tap is how a finger looks), or on its own
   * once the target has been on screen for `LOOK_MS` (TutorialCoach.svelte),
   * so a player who reads and waits is not left wondering what to press.
   * Never with `requires`: the client's word is what ends it.
   */
  look?: boolean;
  /** What the server must see before this step completes (see TutorialFact). */
  requires?: TutorialFact;
  /**
   * Granted once, when this step completes. The equipment steps need a piece
   * to teach on and the dungeon's own drop is a 35% roll, so the tutorial
   * hands one over rather than leaving that step unreachable for most players.
   *  - `heroLevel`: every hero of the account's active team - the four who
   *    just fought the tutorial's battle - is raised to at least this level
   *    (never above the account's cap, never lowered), with no XP banked.
   *  - `gold`: added to the account, as the finish reward is.
   */
  grant?: { gear?: GearSlot; scrolls?: number; heroLevel?: number; gold?: number };
}

/** Tutorial config: the ordered steps + a one-time completion reward. */
export interface TutorialConfig {
  steps: TutorialStep[];
  /** Where a LOST tutorial battle is fought again from (a step id before the
   *  first `battle` step). See `TutorialStep.battle`. */
  battleFrom: string;
  reward: { gold?: number; scrolls?: number; energy?: number };
}

/** Result of advancing the tutorial (the completion reward is set on the final step). */
export interface TutorialAdvanceResult {
  step: number;
  done: boolean;
  reward: { gold: number; scrolls: number; energy: number } | null;
  /** The piece this step handed over (`grant.gear`), so the client can show it
   *  in the reward panel with the fight's own drops. Absent on every other step. */
  gear?: GearInstance;
}

/**
 * The shop's goods (goodsShop.ts), priced in Gold. The autoplay unlock's
 * price is `AutoplayConfig.unlockCost`.
 */
export interface PurchaseConfig {
  /** Energy refill: a price that rises with each buy in a day, and a daily cap. */
  energyRefill: { energy: number; basePrice: number; priceStep: number; maxPerDay: number };
  /** Premium summon scrolls. No daily limit (the designer, 2026-11-12). */
  premiumScroll: { scrolls: number; price: number };
}

/** Player level (XP pacing) config. */
export interface PlayerConfig {
  /** Total XP per level (level = 1 + floor(totalXp / xpPerLevel)). */
  xpPerLevel: number;
  maxLevel: number;
  /** Granted once per level gained. */
  levelReward: { gold: number; scrolls: number };
}

/** The four core combat stats that grow with hero level (crit/acc/res/critDmg
 * stay flat identity stats, set per template + shaped by CLASS_MODS). */
export interface CoreStatBlock {
  hp: number;
  atk: number;
  def: number;
  spd: number;
}

/**
 * Flat-growth leveling model for PLAYABLE (classed) heroes:
 * `stat = baseByRarity[rarity] + gainByClass[class] × rarityGainMult[rarity] × (level-1)`.
 * Class defines the SHAPE (which stats grow — mage stacks ATK, warrior DEF/HP),
 * rarity defines the SCALE (a mythical starts higher AND grows faster). SPD/HP
 * grow with level here, unlike the legacy % model. Monster/enemy templates are
 * classless and keep the legacy `growthPct` path in `statsAtLevel`.
 */
export interface LevelingConfig {
  /** Level-1 core stat block by rarity. */
  baseByRarity: Record<Rarity, CoreStatBlock>;
  /** Flat per-level gains by class (the class's stat shape). RES also grows a
   * touch per level (ACC and crit stats never do). */
  gainByClass: Record<HeroClass, CoreStatBlock & { res: number }>;
  /** Multiplier on the per-level gains by rarity (mythical grows faster). */
  rarityGainMult: Record<Rarity, number>;
  /**
   * Small flat bonus added to BOTH ACC and RES by rarity (a light rarity perk —
   * crit stats deliberately get NO rarity scaling at all).
   */
  accResBonusByRarity: Record<Rarity, number>;
}

/** Tunable economy + content config (placeholder numbers live in config.ts). */
export interface GameConfig {
  /**
   * `cap` is the level-1 maximum; every `slotEveryLevels` player levels add one
   * permanent slot on top of it (`energyCap` in energy.ts is the one reader).
   */
  energy: { regenMs: number; cap: number; slotEveryLevels: number };
  /**
   * What a dungeon run costs, by difficulty - one price for every config
   * dungeon (the designer, 2026-10-11). `DungeonDef.energyCost` still holds the
   * normal price per dungeon so generated fights (Tower floors) keep their own.
   */
  dungeonEnergy: { normal: number; hard: number };
  /**
   * Hard mode: the same line-up as normal, boss included, with every enemy's
   * stats multiplied. Unlocked per region by clearing its normal chain.
   */
  hardMode: { statMult: number };
  /**
   * What a LOST PvE fight still pays, as a share of what winning it pays: the
   * gold of a win's average roll (the midpoint of goldMin..goldMax), the
   * player XP (`rewardXp`) and each fighting hero's XP (`heroXp`), each
   * rounded down. Never loot, and nothing inside the tutorial (settleRun).
   */
  defeatShare: { goldFrac: number; xpFrac: number };
  /**
   * The same for a fight the player GAVE UP (a dungeon's QUIT,
   * ManualBattles.forfeit): its own share, apart from a loss's - a quit must
   * not pay what a fight lost to the end does. Never loot, never a clear,
   * nothing inside the tutorial.
   */
  forfeitShare: { goldFrac: number; xpFrac: number };
  /**
   * Basic Scrolls the knight hands over with his word after the FIRST lost
   * PvE fight after the tutorial (Account.lossTip): once per account, on the
   * server, when the client says the word was shown (`lossTipSeen`).
   */
  firstLossScrolls: number;
  starting: { energy: number; gold: number };
  /** Server-only salt mixed into derived seeds (keeps loot unpredictable). */
  seedSalt: string;
  heroes: Record<string, HeroTemplate>;
  leveling: LevelingConfig;
  dungeons: Record<string, DungeonDef>;
  /** Chapters: the level cap and drop band grow with the story (see ChapterDef). */
  progression: ProgressionConfig;
  /** Difficulty-curve targets + the boss knob (see DifficultyConfig). */
  difficulty: DifficultyConfig;
  summon: SummonConfig;
  gear: GearConfig;
  tower: TowerConfig;
  fuse: FuseConfig;
  replay: ReplayConfig;
  notify: NotifyConfig;
  chat: ChatConfig;
  abuse: AbuseConfig;
  dm: DmConfig;
  reports: ReportConfig;
  avatar: AvatarConfig;
  heroLevel: HeroLevelConfig;
  spellUnlock: SpellUnlockConfig;
  player: PlayerConfig;
  quests: QuestConfig;
  autoplay: AutoplayConfig;
  purchases: PurchaseConfig;
  quickPlay: QuickPlayConfig;
  guild: GuildConfig;
  friends: FriendConfig;
  pvp: PvpConfig;
  /** The launch event in the Arena (trial.ts): random equal teams, its own ladder. */
  trial: TrialConfig;
  tutorial: TutorialConfig;
  account: AccountConfig;
}

/** Result of a single web quickplay (instant, no battle, average loot). */
export interface QuickPlayResult {
  runId: string;
  dungeonId: string;
  energySpent: number;
  rewards: Rewards;
  dropLog: DropLogEntry[];
  playerLevelUps: PlayerLevelUp[];
  heroLevelUps: HeroLevelUp[];
}

/** One unfinished manual battle and what its start cost. */
export interface OpenBattle {
  battleId: string;
  energySpent: number;
}

/** What a run granted. Zeroed on a loss. */
export interface Rewards {
  gold: number;
  xp: number;
  scrolls: number;
  items: Record<string, number>;
  /** Gear/runes dropped this run (granted to `account.gear`). */
  gear: GearInstance[];
}

/** One granted drop, for the auditable drop log. */
export type DropLogEntry =
  | { kind: "gold"; amount: number }
  | { kind: "scroll"; amount: number }
  | { kind: "item"; itemId: string; amount: number }
  | { kind: "gear"; slot: GearSlot; rarity: Rarity; class: HeroClass; requiredLevel: number; itemId: string; substatCount: number };

/** A player level gained, with the reward granted for it. */
export interface PlayerLevelUp {
  level: number;
  rewards: { gold: number; scrolls: number };
}

/** A hero level gained from participation XP. */
export interface HeroLevelUp {
  instanceId: string;
  level: number;
}

/** The hero XP one hero received from a win: the dungeon's `heroXp`, or 0 for
 *  a hero already at the account's level cap (grantHeroXp skips those). */
export interface HeroXpGain {
  instanceId: string;
  xp: number;
  /** Already at the account's level cap before this win, so it took nothing
   *  - the reward scene says "MAX" rather than "+0". A hero that REACHES the
   *  cap with this win received its XP and is not marked. */
  atCap: boolean;
}

/** Result of a dungeon run (the full audit trail). */
export interface RunResult {
  runId: string;
  dungeonId: string;
  outcome: "win" | "lose" | "draw";
  energySpent: number;
  rewards: Rewards;
  dropLog: DropLogEntry[];
  /** Player levels gained from this run's XP (usually empty). */
  playerLevelUps: PlayerLevelUp[];
  /** Hero levels gained by the participating team (usually empty). */
  heroLevelUps: HeroLevelUp[];
  /** Full deterministic battle log from the engine. */
  battle: BattleResult;
  /** Server-derived seeds (persist for replay/audit). */
  seeds: { battle: string; loot: string };
  /** The chapter id THIS win finished, if it finished one (settleRun). */
  chapterCompleted?: string;
}

/**
 * Reward bundle from settling a manual battle. Energy was already spent when the
 * battle started; this is what a win granted, or what a loss paid (a share of
 * the win's gold and XP, no loot - config.defeatShare, or config.forfeitShare for a fight
 * given up; nothing in the tutorial). Mirrors the
 * reward fields of `RunResult` so the web shows manual + autoplay loot the same.
 */
export interface ManualSettlement {
  outcome: "win" | "lose" | "draw";
  rewards: Rewards;
  dropLog: DropLogEntry[];
  playerLevelUps: PlayerLevelUp[];
  heroLevelUps: HeroLevelUp[];
  /** What each hero that fought received, by instance - the reward scene
   *  shows it per hero (`rewards.xp` is the PLAYER's XP). Empty on a loss in
   *  the tutorial. */
  heroXp: HeroXpGain[];
  energySpent: number;
}

/** Result of unlocking a hero's next spell (Gold sink). */
export interface UnlockSpellResult {
  unlockId: string;
  instanceId: string;
  /** 0-based index of the newly unlocked spell (1 = 2nd spell, 2 = 3rd). */
  spellIndex: number;
  spellId: string;
  goldSpent: number;
}

/** Result of a single summon (the audit trail). */
export interface SummonResult {
  summonId: string;
  /** True if this used the 12h free roll; false if it consumed a scroll. */
  free: boolean;
  /** True if a premium scroll (better rates) was consumed; false = classic/free. */
  premium: boolean;
  rarity: Rarity;
  /** The summoned hero's template id and the new owned instance id. */
  heroId: string;
  instanceId: string;
  /** Pity counter before/after (after = 0 iff a legendary was pulled). */
  pityBefore: number;
  pityAfter: number;
  /** True if the legendary was forced by pity rather than rolled. */
  pityForced: boolean;
  /** Server-derived seed (persist for replay/audit). */
  seed: string;
}

/** Built engine input team (internal helper type). */
export type Team = HeroConfig[];

/** Typed domain errors so the service/API can map them to responses. */
export type RunErrorCode =
  | "QUICKPLAY_LOCKED"
  | "SPEND_BAD_REQUEST"
  | "SPEND_REQUEST_REUSED"
  | "PURCHASE_UNKNOWN_ITEM"
  | "PURCHASE_CAP_REACHED"
  | "PURCHASE_ALREADY_OWNED"
  | "UNKNOWN_DUNGEON"
  | "TOWER_LOCKED"
  | "REGION_LOCKED"
  | "REGION_COMING_SOON"
  | "EMPTY_TEAM"
  | "TEAM_TOO_LARGE"
  | "UNOWNED_HERO"
  | "DUPLICATE_HERO"
  | "NOT_ENOUGH_ENERGY"
  | "UNKNOWN_ACCOUNT"
  | "DAILY_SHOP_NO_REFRESHES"
  | "DAILY_SHOP_UNKNOWN_OFFER"
  | "DAILY_SHOP_SOLD_OUT"
  | "DAILY_SHOP_NOT_FOR_GEMS"
  | "NO_SCROLLS"
  | "NO_PREMIUM_SCROLLS"
  | "FREE_ROLL_NOT_READY"
  | "EMPTY_SUMMON_POOL"
  | "DUNGEON_LOCKED"
  /** A start named a region row that does not run its dungeon, or hard on a dungeon with no rows. */
  | "BAD_STAGE"
  /** A gear sale while the tutorial still waits for a piece to be worn (tutorialGear.ts). */
  | "TUTORIAL_GEAR_LOCKED"
  | "PVP_NO_LISTENER"
  | "NOT_ENOUGH_GOLD"
  | "SPELL_LEVEL_LOCKED"
  | "ALL_SPELLS_UNLOCKED"
  | "QUEST_NOT_FOUND"
  | "QUEST_UNKNOWN_PLACE"
  | "QUEST_INCOMPLETE"
  | "QUEST_ALREADY_CLAIMED"
  | "AUTOPLAY_LOCKED"
  // Account deletion (game/account-delete.ts). Same rule as the migration
  // codes above: each of these REFUSES rather than tidying on the way through.
  | "DELETE_NOT_A_PLAYER"
  | "DELETE_NO_PHRASE"
  | "DELETE_CONFIRM_MISMATCH"
  | "DELETE_BANNED"
  | "DELETE_OPEN_REPORT"
  | "DELETE_LIVE_MATCH"
  | "BANNED"
  | "GUILD_NOT_FOUND"
  | "GUILD_NAME_TAKEN"
  | "GUILD_TAG_TAKEN"
  | "NAME_RESERVED"
  | "GUILD_NAME_INVALID"
  /** The guild name or tag holds a word of the profanity list (profanity.ts). */
  | "GUILD_NAME_INAPPROPRIATE"
  | "ALREADY_IN_GUILD"
  | "NOT_IN_GUILD"
  | "GUILD_FULL"
  | "GUILD_NO_RIGHT"
  | "GUILD_RANK_TOO_LOW"
  | "GUILD_ROLE_SELF"
  | "GUILD_ROLE_UNCHANGED"
  | "GUILD_ROLE_INVALID"
  | "GUILD_LEADER_MUST_TRANSFER"
  | "GUILD_DESCRIPTION_INVALID"
  | "GUILD_KICK_SELF"
  | "GUILD_NOT_MEMBER"
  | "GUILD_KICKED"
  | "GUILD_NOT_REQUEST_ONLY"
  | "GUILD_ALREADY_REQUESTED"
  | "GUILD_REQUESTS_FULL"
  | "TOO_MANY_GUILD_REQUESTS"
  | "GUILD_REQUEST_NOT_FOUND"
  | "GUILD_POLICY_INVALID"
  | "GUILD_INVITE_NOT_FOUND"
  | "GUILD_INVITE_SELF"
  | "GUILD_ALREADY_INVITED"
  | "GUILD_INVITES_FULL"
  | "FRIEND_REQUEST_INBOX_FULL"
  | "WAR_SELF"
  | "WAR_COOLDOWN"
  | "WAR_TARGET_COOLDOWN"
  | "FRIEND_SELF"
  | "FRIEND_NOT_FOUND"
  | "ALREADY_FRIENDS"
  | "FRIEND_REQUEST_EXISTS"
  | "FRIEND_REQUEST_NOT_FOUND"
  | "NOT_FRIENDS"
  | "FRIEND_LIMIT"
  | "PVP_UNKNOWN_OPPONENT"
  | "PVP_NO_ATTACKS"
  | "ARENA_UNKNOWN_ITEM"
  | "NOT_ENOUGH_POINTS"
  | "GEAR_NOT_FOUND"
  | "GEAR_SLOT_MISMATCH"
  | "GEAR_EQUIPPED"
  | "GEAR_MAX_LEVEL"
  | "GEAR_WRONG_CLASS"
  | "GEAR_LEVEL_TOO_LOW"
  | "NOT_ENOUGH_MATERIALS"
  | "FUSE_INVALID"
  | "FUSE_HERO_IN_TEAM"
  // Selling heroes (heroSell.ts). Kept distinct from the FUSE_* codes so the
  // client can tell which of the two outflows rejected the request.
  | "HERO_SELL_INVALID"
  | "HERO_SELL_IN_TEAM"
  | "HERO_SELL_LAST"
  | "FUSE_LAST"
  | "SACRIFICE_LOCKED"
  // The Upgrade building (upgrade.ts).
  | "UPGRADE_LOCKED"
  | "UPGRADE_MAX_RARITY"
  | "CHAT_BANNED"
  | "CHAT_EMPTY"
  | "CHAT_RATE_LIMITED"
  | "CHAT_REPEAT"
  | "CHAT_MUTED"
  | "DM_EMPTY"
  | "DM_TOO_LONG"
  | "DM_RATE_LIMITED"
  | "DM_UNANSWERED"
  | "SOCIAL_LOCKED"
  | "NAME_TAKEN"
  | "NAME_COOLDOWN"
  | "NAME_INVALID"
  /** The name holds a word of the profanity list (profanity.ts). */
  | "NAME_INAPPROPRIATE"
  | "REPORT_SELF"
  | "REPORT_DUPLICATE"
  | "REPORT_RATE_LIMITED"
  | "REPORT_UNKNOWN_CATEGORY"
  | "REPORT_SUBJECT_GONE"
  | "REPORT_NOTE_REQUIRED"
  | "UNKNOWN_REPORT_CASE"
  | "AVATAR_TOO_LARGE"
  | "AVATAR_BAD_FORMAT"
  | "AVATAR_BAD_SIZE"
  | "REDEEM_INVALID"
  | "ADMIN_BAD_GRANT"
  | "FRIEND_DAILY_LIMIT"
  | "ARENA_BAD_REQUEST"
  | "ARENA_REQUEST_REUSED"
  | "REDEEM_NOT_FOUND"
  | "REDEEM_EXPIRED"
  | "REDEEM_EXHAUSTED"
  | "REDEEM_ALREADY_USED"
  | "REDEEM_RATE_LIMITED"
  | "PVP_UNKNOWN_DIFFICULTY"
  | "PVP_MATCH_NOT_FOUND"
  | "PVP_NOT_YOUR_TURN"
  | "PVP_MATCH_OVER"
  | "PVP_COOLDOWN"
  | "ARENA_DAILY_LIMIT"
  | "PVP_PICKING"
  | "PVP_PICK_OVER"
  // the launch event (trial.ts)
  | "PVP_NOT_TRIAL"
  | "TRIAL_NOT_RUNNING"
  | "TRIAL_EXCLUDED"
  | "TRIAL_FINALIZED"
  | "TRIAL_NONE"
  | "TRIAL_BAD_REQUEST"
  | "PVP_PICK_LOCKED"
  | "PVP_MINIGAME"
  | "PVP_NO_MINIGAME"
  | "PVP_MINIGAME_CLOSED"
  | "PVP_ALREADY_QUEUED"
  | "PVP_ALREADY_IN_MATCH"
  | "PVP_NO_TEAM"
  | "PVP_LOCKED";

export class RunError extends Error {
  constructor(
    readonly code: RunErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RunError";
  }
}
