/**
 * GameService: the orchestration seam an API endpoint would call. It owns the
 * I/O (load account, read clock, persist) and keeps the domain pure. A single
 * idempotency store (keyed by namespaced request ids) makes every player action
 * apply-exactly-once, neutralizing double-spend/double-reward on retries.
 *
 * NOTE: the in-memory flow is synchronous and effectively atomic. A real
 * DB-backed implementation must wrap load -> op -> save -> record in one
 * transaction (and key idempotency on a unique constraint).
 */

import type { BattleInput } from "../types/io";
import type { Clock } from "./clock";
import { createAccount } from "./config";
import { energyCap, regenerate, spendEnergy } from "./energy";
import { equipGear, unequipGear, sellGear, rollGearPiece, grantGear, GEAR_SLOTS } from "./gear";
import { TUTORIAL_SELL_REASON, gearSaleLockedByTutorial } from "./tutorialGear";
import { grantTutorialGear } from "./tutorialGearRepair";
import {
  enhanceGear, quoteEnhance, quoteRarity, requireUpgradeUnlocked, upgradeRarity,
  type EnhanceQuote, type RarityQuote, type UpgradeResult,
} from "./upgrade";
import { Rng } from "../engine/rng";
import { fuseHeroes, fodderXp, type FuseResult } from "./fusion";
import { projectHeroXp, type HeroXpProjection } from "./progression";
import { heroLevelCapFor } from "./chapters";
import { sellHeroes, heroSellPrice, type HeroSellResult } from "./heroSell";
import { buildPlayerTeam } from "./heroes";
import { forgetOpenBattle, rememberOpenBattle } from "./open-battles";
import type { AccountRepository, IdempotencyStore } from "./repository";
import { runDungeon, startRun, settleRun, type RunStage } from "./run";
import { requireRegionNotComingSoon, requireStageUnlocked, type Difficulty } from "./stageGate";
import { towerDungeon } from "./tower";
import { sceneDungeon, type SceneReader } from "./scene-dungeon";
import { dungeonForRow } from "./dungeonRows";
import { summon, summonBatch } from "./summon";
import { unlockSpell } from "./spellunlock";
import { claimQuest, listAllQuests, QUEST_VISIT_PLACES, recordQuestProgress, type AllQuestsList } from "./quest";
import type {
  Account,
  DungeonDef,
  GameConfig,
  GearInstance,
  GearSlot,
  ManualSettlement,
  QuestClaimResult,
  QuestView,
  QuickPlayResult,
  Rewards,
  RunResult,
  SummonResult,
  TutorialAdvanceResult,
  TutorialFact,
  TutorialStep,
  UnlockSpellResult,
} from "./types";
import { nameHasProfanity } from "./profanity";
import { isReservedName } from "./reservedNames";
import { RunError } from "./types";
import { seedFor } from "./seed";
import { canUnlockRegion, chapterOpensComingSoon } from "./regions";
import type { NotificationStore } from "./notify";

export interface GameServiceDeps {
  accounts: AccountRepository;
  /** Stores any action result; keys are namespaced (run/summon/upgrade). */
  idempotency: IdempotencyStore<unknown>;
  clock: Clock;
  config: GameConfig;
  /**
   * The published Sprite Lab scenes: a manual battle's `location` is resolved
   * against them (a scene's roster replaces the config's for the waves it
   * covers - scene-dungeon.ts). Required, not optional: it was switched on
   * only with DEV_TOOLS until 2026-10-18, and the live game quietly fielded
   * the config's waves. A service with no scenes passes a reader that has
   * none, and says so.
   */
  officialScenes: SceneReader;
  /**
   * The bell. REQUIRED: the one thing it carries from here is the notice a
   * player gets on finishing the last chapter there is - "the next chapter is
   * coming soon" (chapterNotice below, the designer, 2026-11-12) - and a
   * service built without it would finish the chapter in silence.
   */
  notify: NotificationStore;
}

/**
 * The bell's words when a win finishes a chapter whose next region is coming
 * soon (regions.ts chapterOpensComingSoon). English, short, the chapter by its
 * own name - the designer, 2026-11-12.
 */
export function chapterComingSoonNotice(chapterName: string): string {
  return `${chapterName} is cleared. The next chapter is coming soon.`;
}

export interface RunRequest {
  accountId: string;
  dungeonId: string;
  teamHeroInstanceIds: string[];
  /** Client-supplied request id; the same id is applied at most once. */
  runId: string;
  /** Autoplay run: AI-resolved, charges the Gold fee (requires autoplay on). */
  auto?: boolean;
  /**
   * The region-menu row played, as for a manual battle (StartManualRequest's
   * `location`): its own fight and its published scene, and the row the stage
   * gate checks. Omitted = the config dungeon's waves, as a manual battle
   * started without one.
   */
  location?: number;
}

export interface UnlockAutoplayRequest {
  accountId: string;
}

export interface SetActiveTeamRequest {
  accountId: string;
  instanceIds: string[];
}

export interface SetDefenseTeamRequest {
  accountId: string;
  instanceIds: string[];
}

export interface SetHeroFavoriteRequest {
  accountId: string;
  instanceId: string;
  /** The value to SET, never a toggle — see the setter's own comment. */
  favorite: boolean;
}

export interface StartManualRequest {
  accountId: string;
  dungeonId: string;
  teamHeroInstanceIds: string[];
  /** Server-owned battle id; doubles as the idempotency key for the start. */
  battleId: string;
  /**
   * Which numbered region-stage this dungeon is being played as (client
   * already knows this — the Adventure region-menu row). Opaque: the server
   * derives WHICH region's scenes to look under from `dungeonId` itself
   * (scene-dungeon.ts's DUNGEON_REGION), never from anything else the client
   * sends.
   *
   * It is ALSO the row the stage gate checks (stageGate.ts): a row opens only
   * by clearing the one before it, so the server checks the row it is told,
   * against the dungeon it is told, against its own record.
   */
  location?: number;
  difficulty?: Difficulty;
}

/** What `startManualBattle` hands back to the manual coordinator. */
export interface ManualStartResult {
  battleInput: BattleInput;
  lootSeed: string;
  dungeonId: string;
  participantIds: string[];
  energySpent: number;
  /** The row the battle was started as; passed back to settle so a win clears it. */
  stage?: RunStage;
  /** Set only when a published scene actually changed the roster for at
   * least one wave (a location given + a scene covering it). The
   * caller should stash this and pass it back to settleManualBattle so
   * rewards are computed against the SAME roster that actually fought. */
  dungeon?: DungeonDef;
}

export interface SettleManualRequest {
  accountId: string;
  dungeonId: string;
  outcome: RunResult["outcome"];
  teamHeroInstanceIds: string[];
  lootSeed: string;
  energySpent: number;
  battleId: string;
  /** A pre-built dungeon (Tower floor) — used instead of the `config.dungeons` lookup. */
  dungeon?: DungeonDef;
  /** ManualStartResult.stage, handed back. */
  stage?: RunStage;
  /** The player gave the fight up (ManualBattles.forfeit): paid at config.forfeitShare. */
  forfeit?: boolean;
}

export interface SummonRequest {
  accountId: string;
  /** Use the free 12h roll instead of consuming a scroll. */
  free: boolean;
  /** Consume a premium scroll (better rates) instead of a classic one. */
  premium?: boolean;
  summonId: string;
}

export interface SummonBatchRequest {
  accountId: string;
  /** Consume premium scrolls instead of classic ones. Batches never use the free lane. */
  premium?: boolean;
  /** Pull count (the "×10" batch); clamped to [1, 10]. */
  count?: number;
  batchId: string;
}

export interface UnlockSpellRequest {
  accountId: string;
  instanceId: string;
  unlockId: string;
}

export interface ClaimQuestRequest {
  accountId: string;
  questId: string;
  claimId: string;
}

export class GameService {
  constructor(private readonly deps: GameServiceDeps) {}

  runDungeon(req: RunRequest): RunResult {
    return this.applyOnce(`${req.accountId}:run:${req.runId}`, req.accountId, (account, now) => {
      // The same fight a manual battle at this location fields (fightAt).
      const fight = this.fightAt(req.dungeonId, req.location);
      const result = runDungeon({
        account,
        dungeonId: req.dungeonId,
        teamHeroInstanceIds: req.teamHeroInstanceIds,
        runId: req.runId,
        now,
        config: this.deps.config,
        auto: req.auto ?? false,
        ...(req.location !== undefined ? { row: req.location } : {}),
        ...(fight ? { dungeon: fight } : {}),
      });
      this.chapterNotice(account.id, result.chapterCompleted, now);
      return result;
    });
  }

  /**
   * Tell a player who has just finished a chapter whose next region is not
   * open to anyone yet that it is coming. Inside the caller's applyOnce, so a
   * replayed request does not ring twice; keyed, so a second finish (another
   * path, a restore) replaces the first rather than adding to it.
   */
  private chapterNotice(accountId: string, chapterId: string | undefined, now: number): void {
    if (!chapterId || !chapterOpensComingSoon(chapterId, this.deps.config)) return;
    const chapter = this.deps.config.progression.chapters.find((c) => c.id === chapterId);
    if (!chapter) return;
    this.deps.notify.push(accountId, "info", chapterComingSoonNotice(chapter.name), now, `chapter-coming-soon:${chapterId}`);
  }

  /**
   * The fight a battle of `dungeonId` started at `location` fields, or
   * undefined when that is the config dungeon itself. Every way a dungeon is
   * played asks this - the manual battle, the instant run, the quick play - so
   * a location fields one line-up, one boss, whoever starts it.
   *
   * The published scene's roster, where one covers at least one wave of this
   * location (scene-dungeon.ts) - on every server. Under it, the row's own
   * fight (dungeonForRow): Nelychbo 1-1 plays nelychbo-1 with enemies of its
   * own. Not dev-only - it is the game. An unknown dungeonId gives undefined
   * and falls through to startRun's own UNKNOWN_DUNGEON check unchanged.
   *
   * Public for GET /api/dungeons: a region-menu row and its team select show
   * this fight's first wave and boss, not the config's.
   */
  fightAt(dungeonId: string, location: number | undefined): DungeonDef | undefined {
    const configDungeon = this.deps.config.dungeons[dungeonId];
    if (!configDungeon) return undefined;
    const rowDef = dungeonForRow(configDungeon, location);
    const fight = sceneDungeon(rowDef, location, this.deps.config, this.deps.officialScenes) ?? rowDef;
    return fight !== configDungeon ? fight : undefined;
  }

  /**
   * Unlock web autoplay for Gold — a one-time purchase, no level gate (no
   * per-run fee afterwards). Idempotent: if already unlocked, returns success without
   * charging again.
   */
  unlockAutoplay(
    req: UnlockAutoplayRequest,
  ): { accountId: string; autoplayUnlocked: boolean; goldSpent: number } {
    const account = this.deps.accounts.get(req.accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${req.accountId}`);
    if (account.autoplayUnlocked) {
      return { accountId: account.id, autoplayUnlocked: true, goldSpent: 0 };
    }
    const { unlockCost } = this.deps.config.autoplay;
    if (account.gold < unlockCost) {
      throw new RunError(
        "NOT_ENOUGH_GOLD",
        `unlocking autoplay costs ${unlockCost} gold, have ${account.gold}`,
      );
    }
    account.gold -= unlockCost;
    account.autoplayUnlocked = true;
    recordQuestProgress(account, { kind: "purchase" }, this.deps.clock.now(), this.deps.config);
    this.deps.accounts.save(account);
    return { accountId: account.id, autoplayUnlocked: true, goldSpent: unlockCost };
  }

  /**
   * Set the active battle loadout (1–4 owned heroes). Validated exactly like a
   * battle team (`buildPlayerTeam`: size + ownership) plus a duplicate guard, so
   * a saved team is always battle-valid. Validates before persisting.
   */
  setActiveTeam(req: SetActiveTeamRequest): { accountId: string; activeTeam: string[] } {
    const account = this.deps.accounts.get(req.accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${req.accountId}`);
    if (new Set(req.instanceIds).size !== req.instanceIds.length) {
      throw new RunError("DUPLICATE_HERO", "a hero can only be in the team once");
    }
    // an EMPTY team is allowed here (the player may clear all slots); a battle
    // still needs ≥1 hero, which startRun's own buildPlayerTeam enforces.
    if (req.instanceIds.length > 0) {
      buildPlayerTeam(account, req.instanceIds, this.deps.config); // throws TEAM_TOO_LARGE / UNOWNED_HERO
    }
    account.activeTeam = [...req.instanceIds];
    this.deps.accounts.save(account);
    return { accountId: account.id, activeTeam: account.activeTeam };
  }

  /**
   * Set the Arena defense loadout — the player's PRIVATE team for the offline
   * Arena, the one that defends when this account is attacked there (the
   * Heroes screen's DEFENSE tab). Live 1v1 ranked picks its team separately.
   * Validated identically to `setActiveTeam`: same `buildPlayerTeam` call,
   * same empty-allowed exception, same duplicate guard.
   *
   * Deliberately does NOT check against `activeTeam` or `guildDefenseTeam` — a
   * hero may be on every list at once. None of them compete for the same hero
   * at the same instant, so there is no reason to force a player into
   * disjoint 4-hero rosters.
   *
   * This is the sole home for this setter — `pvp.ts`'s own `PvpService.
   * setDefenseTeam` (the old async-ladder version) has been removed.
   */
  setDefenseTeam(req: SetDefenseTeamRequest): { accountId: string; defenseTeam: string[] } {
    const account = this.teamAccount(req);
    account.defenseTeam = [...req.instanceIds];
    this.deps.accounts.save(account);
    return { accountId: account.id, defenseTeam: account.defenseTeam };
  }

  /**
   * Set the guild-war defense loadout — the roster the AI plays with when
   * defending this account in an auto-resolved guild war (`guild.ts`'s
   * `warTeam`, which falls back to `activeTeam` when this is empty; My Guild's
   * DEFENSE TEAM tab). Its own list, not the Arena's: validated and stored
   * exactly like `setDefenseTeam`, and setting one never touches the other.
   * Not tied to guild membership — a player between guilds keeps the team
   * they picked, the way the Arena team does not depend on being in a match.
   */
  setGuildDefenseTeam(req: SetDefenseTeamRequest): { accountId: string; guildDefenseTeam: string[] } {
    const account = this.teamAccount(req);
    account.guildDefenseTeam = [...req.instanceIds];
    this.deps.accounts.save(account);
    return { accountId: account.id, guildDefenseTeam: account.guildDefenseTeam };
  }

  /** The defense setters' shared checks: the account, no duplicate, size and ownership. */
  private teamAccount(req: SetDefenseTeamRequest): Account {
    const account = this.deps.accounts.get(req.accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${req.accountId}`);
    if (new Set(req.instanceIds).size !== req.instanceIds.length) {
      throw new RunError("DUPLICATE_HERO", "a hero can only be in the team once");
    }
    // An EMPTY team is allowed: a player who has not picked one is not forced
    // to — the guild war falls back to the active team.
    if (req.instanceIds.length > 0) {
      buildPlayerTeam(account, req.instanceIds, this.deps.config); // throws TEAM_TOO_LARGE / UNOWNED_HERO
    }
    return account;
  }

  /**
   * Mark one owned hero as a favourite, or unmark it. Display-only — nothing
   * about the hero changes, only where it sorts in a roster.
   *
   * Takes the VALUE to set rather than toggling. A toggle would make the
   * result depend on how many times the request arrived, so a double click or
   * a retried request could land on the opposite of what the player saw.
   *
   * No cap: the designer's own call, and there is nothing to ration — a
   * favourite grants nothing, so "everything is a favourite" only degrades to
   * the ordering the player had before.
   */
  setHeroFavorite(req: SetHeroFavoriteRequest): { accountId: string; instanceId: string; favorite: boolean } {
    const account = this.deps.accounts.get(req.accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${req.accountId}`);
    const hero = account.heroes.find((h) => h.instanceId === req.instanceId);
    if (!hero) throw new RunError("UNOWNED_HERO", `hero ${req.instanceId} is not owned`);
    hero.favorite = req.favorite;
    // get() returns a CLONE, so the mutation above is on a copy until this.
    this.deps.accounts.save(account);
    return { accountId: account.id, instanceId: hero.instanceId, favorite: hero.favorite };
  }

  /**
   * Spend Arena Points on a shop item (grants gold/scrolls/energy). Moved
   * here verbatim from the old `pvp.ts`'s `PvpService.buyArena` — Arena
   * Points are earned by both casual PvP (Gold+XP faucet, no Elo) and the
   * live ranked queue (`pvp-live.ts`), so the shop that spends them can't
   * live inside a PvP-mode-specific service without leaving players of the
   * OTHER mode with points they can never spend. `pvp.ts` itself has since
   * been removed entirely — this is the sole implementation now,
   * `POST /api/pvp/arena-buy` calls this. The route path is unchanged.
   *
   * ONE PURCHASE PER REQUEST ID: the client makes one id
   * per press and sends it again on a retry, so a dropped answer retried
   * buys once; the same id for another item is refused. The answer is kept
   * in the idempotency store (in memory, like a run's) - the window that
   * matters is the request's own retry, seconds.
   */
  buyArenaItem(accountId: string, item: string, requestId: string): {
    item: string;
    arenaPoints: number;
    granted: { gold: number; scrolls: number; energy: number };
  } {
    if (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(requestId)) {
      throw new RunError("ARENA_BAD_REQUEST", "an Arena shop purchase needs a request id");
    }
    const key = `${accountId}:arena-buy:${requestId}`;
    const earlier = this.deps.idempotency.get(key) as { item: string } | undefined;
    if (earlier !== undefined && earlier.item !== item) {
      throw new RunError("ARENA_REQUEST_REUSED", "this request was already used for another purchase");
    }
    return this.applyOnce(key, accountId, (account) => this.arenaPurchase(account, item));
  }

  /** The purchase itself, on the caller's copy (applyOnce saves it). */
  private arenaPurchase(account: Account, item: string): {
    item: string;
    arenaPoints: number;
    granted: { gold: number; scrolls: number; energy: number };
  } {
    const def = this.deps.config.pvp.arenaShop.find((i) => i.item === item);
    if (!def) throw new RunError("ARENA_UNKNOWN_ITEM", `unknown arena item ${item}`);
    // A daily item (the Arena Shop's energy):
    // counted per server day on the server's clock, before the points are taken.
    const day = Math.floor(this.deps.clock.now() / 86_400_000);
    if (account.arenaShopToday?.day !== day) account.arenaShopToday = { day, bought: {} };
    const boughtToday = account.arenaShopToday.bought[item] ?? 0;
    if (def.perDay !== undefined && boughtToday >= def.perDay) {
      throw new RunError("ARENA_DAILY_LIMIT", `you have bought this ${def.perDay === 1 ? "once" : `${def.perDay} times`} today - it is back tomorrow`);
    }
    if (account.arenaPoints < def.cost) {
      throw new RunError("NOT_ENOUGH_POINTS", `need ${def.cost} Arena Points, have ${account.arenaPoints}`);
    }
    account.arenaPoints -= def.cost;
    account.arenaShopToday.bought[item] = boughtToday + 1;
    const granted = { gold: def.gold ?? 0, scrolls: def.scrolls ?? 0, energy: def.energy ?? 0 };
    account.gold += granted.gold;
    account.inventory.scrolls += granted.scrolls;
    if (granted.energy) {
      regenerate(account, this.deps.clock.now(), this.deps.config);
      account.energy += granted.energy; // a bonus; may sit above the cap and drain down
    }
    recordQuestProgress(account, { kind: "purchase" }, this.deps.clock.now(), this.deps.config);
    return { item, arenaPoints: account.arenaPoints, granted };
  }

  /**
   * Set the player's unique display name (one-time prompt; renamable later).
   * Validates length + charset and rejects a name another account already owns.
   */
  setName(req: { accountId: string; name: string }): { accountId: string; name: string } {
    const account = this.requireAccount(req.accountId);
    const name = req.name.trim();
    const { nameMin, nameMax } = this.deps.config.account;
    // Rejected, not censored. `censor()` is right for a message — it still
    // gets delivered, with asterisks. A name is permanent, unique, and follows
    // the player into every leaderboard, so "F***" as a name is the outcome to
    // prevent rather than the fix. Asked BEFORE the charset, with a code of
    // its own, so a slur written with accents is told it is not allowed
    // rather than that it holds a wrong character.
    // A name the operator took away from this account (forceRename) is refused
    // the same way: the filter may not know the word, the operator did.
    if (nameHasProfanity(name) || (account.refusedNames ?? []).includes(name.toLowerCase())) {
      throw new RunError("NAME_INAPPROPRIATE", "that name is not allowed");
    }
    if (name.length < nameMin || name.length > nameMax || !/^[A-Za-z0-9 _-]+$/.test(name)) {
      throw new RunError("NAME_INVALID", `name must be ${nameMin}-${nameMax} chars (letters, digits, space, _ or -)`);
    }
    // A name a player would read as the game or its staff (reservedNames.ts),
    // look-alike characters included. Re-saving the name the
    // account already has is not a new claim to it.
    if (isReservedName(name) && name.toLowerCase() !== account.name.toLowerCase()) {
      throw new RunError("NAME_RESERVED", "that name is reserved");
    }
    const existing = this.deps.accounts.findByName(name);
    if (existing && existing.id !== account.id) {
      throw new RunError("NAME_TAKEN", "that name is already taken");
    }
    // A change of name, not the onboarding prompt and not re-saving the same
    // one, waits out a cooldown: renaming was unlimited, so one account could
    // hold and pass on any number of names. A name the
    // operator took away is replaced at once, cooldown or not.
    const now = this.deps.clock.now();
    const { renameCooldownMs } = this.deps.config.account;
    const isRename = account.nameSet === true && account.nameForced !== true && account.name !== name;
    if (isRename) {
      const since = now - (account.nameSetAt ?? 0);
      if (account.nameSetAt !== undefined && since < renameCooldownMs) {
        const days = Math.ceil((renameCooldownMs - since) / (24 * 60 * 60 * 1000));
        throw new RunError("NAME_COOLDOWN", `you can change your name again in ${days} day(s)`);
      }
    }
    account.name = name;
    account.nameSet = true;
    account.nameSetAt = now;
    delete account.nameForced;
    this.deps.accounts.save(account);
    return { accountId: account.id, name: account.name };
  }

  /**
   * Record an uploaded profile photo. The FILE is written by the route (this
   * layer stays I/O-free); all that lands on the account is the file NAME the
   * route chose — never anything the client sent, so a crafted request can't
   * point the account at some other path. Passing null clears it back to the
   * generated avatar.
   */
  setAvatarFile(req: { accountId: string; file: string | null }): { accountId: string; avatarFile: string | null } {
    const account = this.requireAccount(req.accountId);
    if (req.file) account.avatarFile = req.file;
    else delete account.avatarFile;
    this.deps.accounts.save(account);
    return { accountId: account.id, avatarFile: account.avatarFile ?? null };
  }

  /**
   * Persist a world-map region as permanently unlocked (Start.js's own region
   * ids). Idempotent — a no-op if already unlocked, so the client can call this
   * freely whenever the map's own UNLOCK_RULES report a fresh unlock without
   * worrying about double-appending.
   */
  unlockRegion(req: { accountId: string; regionId: string }): { accountId: string; unlockedRegions: string[] } {
    const account = this.requireAccount(req.accountId);
    // The map decides when to play the reveal, but not whether the region is
    // open: the same rules (regions.ts), checked here against the server's
    // own account. Anything else used to be stored - any id, any length.
    if (!canUnlockRegion(req.regionId, account, this.deps.config)) {
      throw new RunError("REGION_LOCKED", "that region is not unlocked yet");
    }
    if (!account.unlockedRegions.includes(req.regionId)) {
      account.unlockedRegions = [...account.unlockedRegions, req.regionId];
      this.deps.accounts.save(account);
    }
    return { accountId: account.id, unlockedRegions: account.unlockedRegions };
  }

  /**
   * Dev-only: clear every world-map region unlock (a testing aid so the reveal
   * animations can be re-triggered without a fresh account). Real gameplay never
   * calls this — only the DEV_TOOLS-gated route does.
   */
  resetRegions(req: { accountId: string }): { accountId: string; unlockedRegions: string[] } {
    const account = this.requireAccount(req.accountId);
    account.unlockedRegions = [];
    this.deps.accounts.save(account);
    return { accountId: account.id, unlockedRegions: account.unlockedRegions };
  }

  /**
   * DEV ONLY (route gated on DEV_TOOLS): put the caller's account back on the
   * tutorial's first step so the whole thing can be replayed without making a
   * new account. The operator's own way to look at the tutorial in the running
   * game, which is otherwise a one-shot per account.
   *
   * It clears only the two fields the tutorial reads. What earlier runs already
   * granted — the ring, the finish reward — stays, and replaying grants them
   * again: this is a dev aid that hands things out, exactly like the other dev
   * routes, and must never be reachable on a live build.
   */
  resetTutorial(req: { accountId: string }): { accountId: string; step: number; done: boolean } {
    const account = this.requireAccount(req.accountId);
    account.tutorialStep = 0;
    account.tutorialDone = false;
    delete account.tutorialBattleMark;
    this.deps.accounts.save(account);
    return { accountId: account.id, step: account.tutorialStep, done: account.tutorialDone };
  }

  /** Equip a gear piece onto a hero slot (validates ownership, class, and level). */
  equipGear(req: { accountId: string; instanceId: string; gearId: string }): Account {
    const account = this.requireAccount(req.accountId);
    equipGear(account, req.instanceId, req.gearId, this.deps.config);
    // "Equip any item" quest progress — the only real event source for the
    // equip-item objective kind.
    recordQuestProgress(account, { kind: "equip" }, this.deps.clock.now(), this.deps.config);
    this.deps.accounts.save(account);
    return account;
  }

  /** Clear a hero's gear/rune slot. */
  unequipGear(req: { accountId: string; instanceId: string; slot: GearSlot }): Account {
    const account = this.requireAccount(req.accountId);
    unequipGear(account, req.instanceId, req.slot);
    this.deps.accounts.save(account);
    return account;
  }

  /**
   * THE UPGRADE BUILDING (upgrade.ts). A request names a piece and its own
   * request id, nothing else: the chance, the cost, the roll and the numbers
   * are all the server's. Idempotent by `upgradeId`, like a summon by its
   * `summonId` - a retried request returns the first answer and spends
   * nothing twice. Every roll, success or failure, counts for the
   * "Upgrade gear" quest.
   */
  enhanceGear(req: { accountId: string; gearId: string; upgradeId: string }): UpgradeResult {
    return this.applyOnce(`${req.accountId}:upgrade:${req.upgradeId}`, req.accountId, (account, now) => {
      requireUpgradeUnlocked(account, this.deps.config);
      const result = enhanceGear(account, req.gearId, this.deps.config);
      recordQuestProgress(account, { kind: "upgrade-gear" }, now, this.deps.config);
      return result;
    });
  }

  /** The rarity roll: a failure DESTROYS the piece (upgrade.ts, upgradeRarity). */
  upgradeRarity(req: { accountId: string; gearId: string; upgradeId: string }): UpgradeResult {
    return this.applyOnce(`${req.accountId}:upgrade:${req.upgradeId}`, req.accountId, (account, now) => {
      requireUpgradeUnlocked(account, this.deps.config);
      const result = upgradeRarity(account, req.gearId, this.deps.config);
      recordQuestProgress(account, { kind: "upgrade-gear" }, now, this.deps.config);
      return result;
    });
  }

  /**
   * What both tabs would do to a piece, without doing it. Read-only: the
   * window shows these numbers - the chance, the cost and the piece after a
   * success - and never a client-side copy of the formulas.
   */
  quoteUpgrade(req: { accountId: string; gearId: string }): { enhance: EnhanceQuote; rarity: RarityQuote } {
    const account = this.requireAccount(req.accountId);
    return {
      enhance: quoteEnhance(account, req.gearId, this.deps.config),
      rarity: quoteRarity(account, req.gearId, this.deps.config),
    };
  }

  /**
   * DEV-ONLY: roll a batch of REAL gear — the exact same `rollGearPiece`
   * mechanic real dungeon-win drops use, seeded off the account's own
   * `gearCounter` (never Math.random) — directly onto the account, so the
   * operator can exercise equip/sell without waiting on real drops. Real
   * gameplay never calls this — only the DEV_TOOLS-gated route does (mirrors
   * resetRegions's own doc note above).
   *
   * Two modes: `count` (default) rolls that many pieces with a fully random
   * slot each (the original "broad assortment" grant); `perSlot`, when given,
   * ignores `count` and instead grants exactly that many pieces of EVERY one
   * of the 6 slot types (guaranteed coverage — e.g. `perSlot: 5` -> 30 pieces,
   * 5 helmets/5 armors/5 boots/5 weapons/5 gloves/5 rings), via
   * `rollGearPiece`'s own `forceSlot` param so each piece's substats/
   * baseDamage still roll correctly for that forced slot.
   */
  grantTestGear(req: { accountId: string; count?: number; perSlot?: number }): Account {
    const account = this.requireAccount(req.accountId);
    const startCounter = account.gearCounter;
    if (req.perSlot != null) {
      let i = 0;
      for (const slot of GEAR_SLOTS) {
        for (let j = 0; j < req.perSlot; j++, i++) {
          const rng = new Rng(seedFor(this.deps.config.seedSalt, account.id, "devgear", startCounter, i));
          const requiredLevel = 1 + (i % 10);
          const spec = rollGearPiece(rng, this.deps.config.gear, requiredLevel, slot);
          grantGear(account, spec, this.deps.config);
        }
      }
    } else {
      const n = req.count ?? 24;
      for (let i = 0; i < n; i++) {
        const rng = new Rng(seedFor(this.deps.config.seedSalt, account.id, "devgear", startCounter, i));
        const requiredLevel = 1 + (i % 10);
        const spec = rollGearPiece(rng, this.deps.config.gear, requiredLevel);
        grantGear(account, spec, this.deps.config);
      }
    }
    this.deps.accounts.save(account);
    return account;
  }

  /** Sell a gear piece for Gold (removes it — must be unequipped first). */
  sellGear(req: { accountId: string; gearId: string }): { account: Account; price: number } {
    const account = this.requireAccount(req.accountId);
    if (gearSaleLockedByTutorial(account.tutorialDone, account.tutorialStep, this.deps.config.tutorial.steps)) {
      throw new RunError("TUTORIAL_GEAR_LOCKED", TUTORIAL_SELL_REASON);
    }
    const price = sellGear(account, req.gearId, this.deps.config);
    this.deps.accounts.save(account);
    return { account, price };
  }

  /**
   * Fuse duplicate heroes into a target: each fodder grants the target hero XP
   * (→ levels). Fodder is consumed. Guards prevent eating a team-equipped hero or
   * the target itself (protection against accidental loss).
   */
  fuseHeroes(req: { accountId: string; targetId: string; fodderIds: string[] }): FuseResult {
    const account = this.requireAccount(req.accountId);
    this.requireSacrificeUnlocked(account);
    const result = fuseHeroes(account, req.targetId, req.fodderIds, this.deps.config);
    recordQuestProgress(account, { kind: "sacrifice-heroes", count: req.fodderIds.length }, this.deps.clock.now(), this.deps.config);
    this.deps.accounts.save(account);
    return result;
  }

  /**
   * Sell heroes for Gold — the roster's other outflow. Same level gate as
   * sacrifice: both live in the same building, so one gate covers the screen.
   */
  sellHeroes(req: { accountId: string; heroIds: string[] }): HeroSellResult {
    const account = this.requireAccount(req.accountId);
    this.requireSacrificeUnlocked(account);
    const result = sellHeroes(account, req.heroIds, this.deps.config);
    recordQuestProgress(account, { kind: "sell-heroes", count: req.heroIds.length }, this.deps.clock.now(), this.deps.config);
    this.deps.accounts.save(account);
    return result;
  }

  /**
   * Quote the XP a set of fodder WOULD grant, without consuming anything.
   * Read-only. Exists for the same reason quoteHeroSale does: the screen must
   * show the SERVER's number before the player commits, never a client-side
   * copy of the formula that could drift from it.
   */
  quoteSacrifice(req: { accountId: string; fodderIds: string[]; targetId?: string | null }): {
    xp: number;
    perHero: { instanceId: string; xp: number }[];
    /** Present when a target was named: where that hero would end up. */
    projection?: HeroXpProjection & { targetId: string };
  } {
    const account = this.requireAccount(req.accountId);
    const perHero = [];
    for (const id of req.fodderIds) {
      const hero = account.heroes.find((h) => h.instanceId === id);
      if (!hero) throw new RunError("UNOWNED_HERO", `account does not own hero ${id}`);
      perHero.push({ instanceId: id, xp: fodderXp(hero, this.deps.config) });
    }
    const xp = perHero.reduce((sum, p) => sum + p.xp, 0);
    if (!req.targetId) return { xp, perHero };
    const target = account.heroes.find((h) => h.instanceId === req.targetId);
    if (!target) throw new RunError("UNOWNED_HERO", `account does not own hero ${req.targetId}`);
    return {
      xp,
      perHero,
      projection: { targetId: target.instanceId, ...projectHeroXp(account, target, xp, this.deps.config) },
    };
  }

  /**
   * Quote what a set of heroes WOULD pay, without selling them. Read-only:
   * touches no account state and never saves. Exists so the screen's
   * "Sell xN — 3,400 gold" summary is the SERVER's number, never a client-side
   * re-implementation of the price formula that could drift from it.
   */
  quoteHeroSale(req: { accountId: string; heroIds: string[] }): { gold: number; prices: { instanceId: string; gold: number }[] } {
    const account = this.requireAccount(req.accountId);
    const prices = [];
    for (const id of req.heroIds) {
      const hero = account.heroes.find((h) => h.instanceId === id);
      if (!hero) throw new RunError("UNOWNED_HERO", `account does not own hero ${id}`);
      prices.push({ instanceId: id, gold: heroSellPrice(account, hero, this.deps.config) });
    }
    return { gold: prices.reduce((sum, p) => sum + p.gold, 0), prices };
  }

  /**
   * The sacrifice/sell building's own unlock, enforced HERE rather than in the
   * client: hiding the building in the village is presentation, this is the
   * rule. Same shape as every other level gate in the project (run.ts:113).
   */
  // NOTE: playerLevel is the ACCOUNT's level (the project has no separate
  // `accountLevel` field — this is it), never any hero's own level.
  private requireSacrificeUnlocked(account: { playerLevel: number }): void {
    const need = this.deps.config.fuse.unlockLevel;
    if (account.playerLevel < need) {
      throw new RunError(
        "SACRIFICE_LOCKED",
        `the sacrifice hall unlocks at player level ${need} (you are ${account.playerLevel})`,
      );
    }
  }

  /**
   * Begin a manual battle: validate + spend energy + derive server seeds (the
   * battle's energy cost is committed up front, so abandoning/losing still
   * costs). Idempotent by battleId → a retried start never double-spends.
   */
  startManualBattle(req: StartManualRequest): ManualStartResult {
    return this.applyOnce(
      `${req.accountId}:manual-start:${req.battleId}`,
      req.accountId,
      (account, now) => {
        // The location's fight: its published scene over the row's own
        // fight (fightAt).
        const sceneDef = this.fightAt(req.dungeonId, req.location);
        const started = startRun({
          account,
          dungeonId: req.dungeonId,
          teamHeroInstanceIds: req.teamHeroInstanceIds,
          now,
          config: this.deps.config,
          auto: false,
          difficulty: req.difficulty ?? "normal",
          ...(req.location !== undefined ? { row: req.location } : {}),
          ...(sceneDef ? { dungeon: sceneDef } : {}),
        });
        // The claim ticket for the energy just spent: the battle itself only
        // exists in memory, so this is what lets a restart give it back.
        rememberOpenBattle(account, req.battleId, started.energySpent, this.deps.config);
        return {
          battleInput: started.battleInput,
          lootSeed: started.seeds.loot,
          dungeonId: req.dungeonId,
          participantIds: started.participantIds,
          energySpent: started.energySpent,
          ...(started.stage ? { stage: started.stage } : {}),
          ...(sceneDef ? { dungeon: sceneDef } : {}),
        };
      },
    );
  }

  /**
   * Settle a finished manual battle: grant loot/level-ups on a win, record quest
   * progress. Idempotent by battleId → rewards are granted exactly once even if
   * the finish transition is observed more than once.
   */
  settleManualBattle(req: SettleManualRequest): ManualSettlement {
    return this.applyOnce(
      `${req.accountId}:manual-settle:${req.battleId}`,
      req.accountId,
      (account, now) => {
        const dungeon = req.dungeon ?? this.deps.config.dungeons[req.dungeonId];
        if (!dungeon) throw new RunError("UNKNOWN_DUNGEON", `unknown dungeon ${req.dungeonId}`);
        const settled = settleRun({
          account,
          dungeon,
          outcome: req.outcome,
          participantIds: req.teamHeroInstanceIds,
          lootSeed: req.lootSeed,
          now,
          config: this.deps.config,
          energySpent: req.energySpent,
          ...(req.stage ? { stage: req.stage } : {}),
          ...(req.forfeit ? { forfeit: true } : {}),
        });
        // Part of the settlement, not a separate step: a battle that paid out
        // must not also be refunded, and the two happen in one account write.
        forgetOpenBattle(account, req.battleId);
        this.chapterNotice(account.id, settled.chapterCompleted?.id, now);
        return {
          outcome: req.outcome,
          rewards: settled.rewards,
          dropLog: settled.dropLog,
          playerLevelUps: settled.playerLevelUps,
          heroLevelUps: settled.heroLevelUps,
          heroXp: settled.heroXp,
          energySpent: req.energySpent,
        };
      },
    );
  }

  /**
   * An UNSETTLED manual battle is dropped without a result (the tutorial's
   * fight left by a reload, which the tutorial fights again from its start -
   * ManualBattles.abandonTutorial): its energy goes back now, exactly as the
   * next boot would give it back (open-battles.ts refundAbandonedBattles) -
   * regen reconciled first, up to the cap and never down to it, the claim
   * cleared in the same write. Nothing is paid; once only (the claim and the
   * key both say so). Returns the energy given back.
   */
  abandonManualBattle(req: { accountId: string; battleId: string }): number {
    return this.applyOnce(`${req.accountId}:manual-abandon:${req.battleId}`, req.accountId, (account, now) => {
      const claim = account.openBattles?.find((b) => b.battleId === req.battleId);
      if (!claim) return 0;
      regenerate(account, now, this.deps.config);
      const before = account.energy;
      account.energy = Math.max(account.energy, Math.min(energyCap(account, this.deps.config), account.energy + Math.max(0, claim.energySpent)));
      forgetOpenBattle(account, req.battleId);
      return account.energy - before;
    });
  }

  /**
   * Start a Tower climb battle: generates the next floor (`towerFloor + 1`),
   * spends energy, and returns the manual-battle inputs PLUS the floor + the
   * generated dungeon (so the coordinator can settle it). Idempotent by battleId.
   */
  startTowerBattle(req: { accountId: string; battleId: string }): ManualStartResult & {
    floor: number;
    dungeon: DungeonDef;
  } {
    // Before anything is spent or recorded - see TowerConfig.open.
    if (!this.deps.config.tower.open) {
      throw new RunError("TOWER_LOCKED", "the Tower is not open yet");
    }
    return this.applyOnce(`${req.accountId}:tower-start:${req.battleId}`, req.accountId, (account, now) => {
      const floor = account.towerFloor + 1;
      const dungeon = towerDungeon(floor, this.deps.config);
      const started = startRun({
        account,
        dungeonId: dungeon.id,
        teamHeroInstanceIds: account.activeTeam,
        now,
        config: this.deps.config,
        auto: false,
        dungeon,
      });
      rememberOpenBattle(account, req.battleId, started.energySpent, this.deps.config);
      return {
        battleInput: started.battleInput,
        lootSeed: started.seeds.loot,
        dungeonId: dungeon.id,
        participantIds: started.participantIds,
        energySpent: started.energySpent,
        floor,
        dungeon,
      };
    });
  }

  /** Record a Tower-floor clear (raises `towerFloor` to `floor`; idempotent). */
  advanceTower(req: { accountId: string; floor: number }): { towerFloor: number } {
    const account = this.requireAccount(req.accountId);
    if (req.floor > account.towerFloor) {
      account.towerFloor = req.floor;
      this.deps.accounts.save(account);
    }
    return { towerFloor: account.towerFloor };
  }

  summon(req: SummonRequest): SummonResult {
    return this.applyOnce(`${req.accountId}:summon:${req.summonId}`, req.accountId, (account, now) =>
      summon({
        account,
        summonId: req.summonId,
        free: req.free,
        premium: req.premium ?? false,
        now,
        config: this.deps.config,
      }),
    );
  }

  /** The "×10" pull — ten sequential summons in one call (own seed/pity each). */
  summonBatch(req: SummonBatchRequest): SummonResult[] {
    const count = Math.min(10, Math.max(1, req.count ?? 10));
    return this.applyOnce(`${req.accountId}:summonx10:${req.batchId}`, req.accountId, (account, now) =>
      summonBatch({
        account,
        batchId: req.batchId,
        count,
        premium: req.premium ?? false,
        now,
        config: this.deps.config,
      }),
    );
  }

  unlockSpell(req: UnlockSpellRequest): UnlockSpellResult {
    return this.applyOnce(`${req.accountId}:unlock:${req.unlockId}`, req.accountId, (account, now) => {
      const result = unlockSpell({
        account,
        unlockId: req.unlockId,
        instanceId: req.instanceId,
        config: this.deps.config,
      });
      recordQuestProgress(account, { kind: "unlock-spell" }, now, this.deps.config);
      return result;
    });
  }

  /**
   * The player opened a screen (`QUEST_VISIT_PLACES`). The server cannot see
   * that happen, so this is the client's word — which is why the place has to
   * be on the closed list and why a visit quest should pay little.
   */
  recordVisit(req: { accountId: string; place: string }): { ok: true } {
    if (!(QUEST_VISIT_PLACES as readonly string[]).includes(req.place)) {
      throw new RunError("QUEST_UNKNOWN_PLACE", `unknown place ${req.place}`);
    }
    const account = this.requireAccount(req.accountId);
    recordQuestProgress(account, { kind: "visit", place: req.place }, this.deps.clock.now(), this.deps.config);
    this.deps.accounts.save(account);
    return { ok: true };
  }

  claimQuest(req: ClaimQuestRequest): QuestClaimResult {
    return this.applyOnce(`${req.accountId}:claim:${req.claimId}`, req.accountId, (account, now) =>
      claimQuest(account, req.questId, req.claimId, now, this.deps.config),
    );
  }

  /** Live quests, all three periods at once (reconciles each period's own
   *  reset boundary and persists any reset). */
  listQuests(accountId: string): AllQuestsList {
    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);
    const views = listAllQuests(account, this.deps.clock.now(), this.deps.config);
    this.deps.accounts.save(account);
    return views;
  }

  getAccount(id: string): Account | undefined {
    return this.deps.accounts.get(id);
  }

  /** Load an account or throw UNKNOWN_ACCOUNT (for verbs that must have one). */
  private requireAccount(id: string): Account {
    const account = this.deps.accounts.get(id);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${id}`);
    return account;
  }

  /**
   * Account view with energy regen reconciled to now. Use this for the
   * client-facing snapshot so displayed energy is always current.
   *
   * READ-ONLY, deliberately. It used to `save()` the regenerated account, which
   * made a GET a write: the web client polls this every 4s, so one idle player
   * dirtied the accounts store forever, and the 3s persistence flush then
   * rewrote the WHOLE 5.1MB snapshot to record ~154KB of change. Measured: with
   * every client disconnected the state file stops changing entirely.
   *
   * Dropping the write is safe because `regenerate()` derives everything from
   * `energy`, `energyUpdatedAt` and now — the repository hands back a CLONE, so
   * the caller still sees current energy while the stored row is untouched, and
   * the next read recomputes the same answer from the same anchor.
   *
   * The one case worth stating, since it is the one that could have banked
   * regen time: at the cap `regenerate()` moves the anchor to now so overflow
   * time is not banked. Not persisting that here changes nothing, because every
   * path that SPENDS energy re-runs `regenerate()` against the stored anchor
   * immediately before `spendEnergy()` and persists the result — run.ts,
   * pvp-casual.ts and quickPlay in this file. The anchor a spend acts
   * on is therefore always fresh regardless of how many times it was read.
   */
  snapshotAccount(accountId: string): Account {
    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);
    regenerate(account, this.deps.clock.now(), this.deps.config);
    return account;
  }

  /** Get an account, creating + persisting a fresh one if it doesn't exist yet. */
  ensureAccount(accountId: string): Account {
    const existing = this.deps.accounts.get(accountId);
    if (existing) return existing;
    const account = createAccount(accountId, this.deps.clock.now(), this.deps.config);
    this.deps.accounts.save(account);
    return account;
  }

  /**
   * Web quickplay — the mastered-content shortcut. A dungeon must be
   * cleared `quickPlay.unlockWins`×, then this DISPENSES one
   * run's reward with NO battle: spend energy → settle as a win granting the
   * **average** gold (midpoint) plus the normal seeded scroll/item/gear drops.
   * Idempotent by `runId` (a retry returns the same result, energy spent once).
   */
  quickPlay(req: { accountId: string; dungeonId: string; runId: string }): QuickPlayResult {
    return this.applyOnce(`${req.accountId}:quickplay:${req.runId}`, req.accountId, (account, now) => {
      const dungeon = this.deps.config.dungeons[req.dungeonId];
      if (!dungeon) throw new RunError("UNKNOWN_DUNGEON", `unknown dungeon ${req.dungeonId}`);
      requireRegionNotComingSoon(req.dungeonId, this.deps.config);

      const { unlockWins } = this.deps.config.quickPlay;
      const cleared = account.dungeonWins[req.dungeonId] ?? 0;
      if (cleared < unlockWins) {
        throw new RunError(
          "QUICKPLAY_LOCKED",
          `beat ${dungeon.name} ${unlockWins}× first to unlock quickplay (cleared ${cleared})`,
        );
      }

      regenerate(account, now, this.deps.config);
      if (account.energy < dungeon.energyCost) {
        throw new RunError("NOT_ENOUGH_ENERGY", `need ${dungeon.energyCost} energy, have ${account.energy}`);
      }

      // Reward-only, no battle: seed loot from the monotonic runCounter like a real run.
      const nonce = account.runCounter;
      const lootSeed = seedFor(this.deps.config.seedSalt, account.id, "run", nonce, "loot");
      spendEnergy(account, dungeon.energyCost);
      account.runCounter += 1;

      const settled = settleRun({
        account,
        dungeon,
        outcome: "win",
        participantIds: account.activeTeam,
        lootSeed,
        now,
        config: this.deps.config,
        averageGold: true,
      });
      this.chapterNotice(account.id, settled.chapterCompleted?.id, now);

      return {
        runId: req.runId,
        dungeonId: req.dungeonId,
        energySpent: dungeon.energyCost,
        rewards: settled.rewards,
        dropLog: settled.dropLog,
        playerLevelUps: settled.playerLevelUps,
        heroLevelUps: settled.heroLevelUps,
      };
    });
  }

  /**
   * Advance the onboarding tutorial by one step. Lenient + safe to re-call — a
   * wrong or duplicate stepId is a no-op, so a double click can't double-grant.
   *
   * The client says when a step is done, and for most steps its word is enough:
   * a conversation read or a card dismissed pays nothing. A step with
   * `requires` completes only on what the server itself sees (TutorialFact),
   * and so does the LAST step, which pays the reward: it needs a played run
   * whatever the config says. That second gate is the original security fix
   * (one request from a fresh guest used to collect the reward) and
   * is kept in code rather than trusted to the order of the steps.
   */
  advanceTutorial(req: { accountId: string; stepId: string }): TutorialAdvanceResult {
    const account = this.deps.accounts.get(req.accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${req.accountId}`);
    const steps = this.deps.config.tutorial.steps;

    if (account.tutorialDone || account.tutorialStep >= steps.length) {
      return { step: account.tutorialStep, done: true, reward: null };
    }
    const current = steps[account.tutorialStep]!;
    const stay = { step: account.tutorialStep, done: false, reward: null };
    if (current.id !== req.stepId) return stay; // wrong/stale step
    if (current.requires && !tutorialFactHolds(account, current.requires)) return stay;
    // A battle step that hands something over (the chest's ring) is the
    // battle's reward: it needs a win the server recorded since the battle
    // (re)started. Without it a fight lost on purpose was walked to the chest
    // on the client's word, `tutorialBattleLost` sent it back, and every loop
    // paid another ring (2026-10-18).
    if (current.battle && current.grant && tutorialWins(account) <= (account.tutorialBattleMark?.wins ?? 0)) return stay;
    const last = account.tutorialStep === steps.length - 1;
    if (last && !tutorialFactHolds(account, "run-played")) return stay;

    account.tutorialStep += 1;
    const gear = this.grantTutorialStep(account, current);
    let reward: TutorialAdvanceResult["reward"] = null;
    if (last) {
      const r = this.deps.config.tutorial.reward;
      const grant = { gold: r.gold ?? 0, scrolls: r.scrolls ?? 0, energy: r.energy ?? 0 };
      account.gold += grant.gold;
      account.inventory.scrolls += grant.scrolls;
      account.energy += grant.energy; // a bonus; may sit above the cap and drain down
      account.tutorialDone = true;
      reward = grant;
    }
    this.deps.accounts.save(account);
    return { step: account.tutorialStep, done: last, reward, ...(gear ? { gear } : {}) };
  }

  /**
   * What a step hands over as it completes: the chest step's ring, the Shop's
   * free scrolls (the ones a new account no longer starts with). Called only
   * by a move that has just taken the account PAST the step, and every such
   * move refuses an id that is not the current step - so nobody farms a
   * second batch by asking twice.
   */
  private grantTutorialStep(account: Account, step: TutorialStep): GearInstance | undefined {
    const gear = step.grant?.gear ? grantTutorialGear(account, step.grant.gear, this.deps.config) : undefined;
    if (step.grant?.scrolls) account.inventory.scrolls += step.grant.scrolls;
    if (step.grant?.gold) account.gold += step.grant.gold;
    if (step.grant?.heroLevel) raiseTeamLevel(account, step.grant.heroLevel, this.deps.clock.now(), this.deps.config);
    return gear;
  }

  /**
   * The client is in the village on one of the tutorial's `battle` steps: the
   * fight or the reward screens it talks about are gone (a reload, a fight
   * left early, a defeat). Where the tutorial goes is decided HERE, from what
   * the server itself saw:
   *
   *  - the battle was WON since it (re)started: its loot is already on the
   *    account - a manual battle settles on the server the moment it
   *    finishes, the chest is only the client's way of showing it - so the
   *    tutorial moves past the remaining battle steps, handing over what they
   *    grant (the chest step's ring) exactly as completing them would;
   *  - otherwise the battle is lost: back to `tutorial.battleFrom` to fight
   *    it again with the usual guidance, and the mark moves so that only a
   *    NEW run and a NEW win count from there (`run-played`, the next call).
   *
   * Anything else is a no-op, like a wrong id on `advanceTutorial`: a step
   * that is not current, or not a battle step. Nothing here can be farmed -
   * going back passes no grant, and going forward needs a win the server
   * recorded itself.
   */
  tutorialBattleLost(req: { accountId: string; stepId: string }): TutorialAdvanceResult {
    const account = this.requireAccount(req.accountId);
    const tutorial = this.deps.config.tutorial;
    const steps = tutorial.steps;
    if (account.tutorialDone || account.tutorialStep >= steps.length) {
      return { step: account.tutorialStep, done: true, reward: null };
    }
    const stay = { step: account.tutorialStep, done: false, reward: null };
    const current = steps[account.tutorialStep]!;
    if (current.id !== req.stepId || !current.battle) return stay;

    if (tutorialWins(account) > (account.tutorialBattleMark?.wins ?? 0)) {
      let gear: GearInstance | undefined;
      // never past the LAST step: that one also pays the finish reward, and
      // only `advanceTutorial` may do that
      while (account.tutorialStep < steps.length - 1 && steps[account.tutorialStep]!.battle) {
        gear = this.grantTutorialStep(account, steps[account.tutorialStep]!) ?? gear;
        account.tutorialStep += 1;
      }
      this.deps.accounts.save(account);
      return { step: account.tutorialStep, done: false, reward: null, ...(gear ? { gear } : {}) };
    }

    const from = steps.findIndex((s) => s.id === tutorial.battleFrom);
    if (from < 0 || from >= account.tutorialStep) return stay; // only ever BACK
    account.tutorialStep = from;
    account.tutorialBattleMark = { runs: account.runCounter, wins: tutorialWins(account) };
    this.deps.accounts.save(account);
    return { step: account.tutorialStep, done: false, reward: null };
  }

  /**
   * The client has shown the knight's word after the first lost PvE fight
   * (Account.lossTip, set by settleRun). "due" becomes "seen"; anything else
   * is left as it is, so the word is never shown before a loss, nor twice.
   * The word comes with `config.firstLossScrolls` Basic Scrolls, handed over
   * in that same step from "due" to "seen" - so exactly once per account:
   * a repeated or concurrent ask finds "seen" and grants nothing, and an
   * account with no loss has nothing "due".
   */
  lossTipSeen(accountId: string): { lossTipDue: boolean; scrolls: number } {
    const account = this.requireAccount(accountId);
    let scrolls = 0;
    if (account.lossTip === "due") {
      account.lossTip = "seen";
      scrolls = this.deps.config.firstLossScrolls;
      account.inventory.scrolls += scrolls;
      this.deps.accounts.save(account);
    }
    return { lossTipDue: false, scrolls };
  }

  /**
   * Run `op` against the account exactly once for `idemKey`: cached result on
   * replay, else load -> op (mutates) -> save -> record.
   */
  private applyOnce<T>(idemKey: string, accountId: string, op: (account: Account, now: number) => T): T {
    const cached = this.deps.idempotency.get(idemKey);
    if (cached !== undefined) return cached as T;

    const account = this.deps.accounts.get(accountId);
    if (!account) throw new RunError("UNKNOWN_ACCOUNT", `unknown account ${accountId}`);

    const result = op(account, this.deps.clock.now());

    this.deps.accounts.save(account);
    this.deps.idempotency.record(idemKey, result);
    return result;
  }
}

/** Every win the account has, over all dungeons (`settleRun` counts them). */
function tutorialWins(account: Account): number {
  return Object.values(account.dungeonWins).reduce((sum, n) => sum + n, 0);
}

/** Whether the server can see `fact` on this account (see TutorialFact). */
export function tutorialFactHolds(account: Account, fact: TutorialFact): boolean {
  switch (fact) {
    case "has-heroes":
      return account.heroes.length > 0;
    case "run-played":
      return account.runCounter > (account.tutorialBattleMark?.runs ?? 0);
    case "has-favorite":
      return account.heroes.some((h) => h.favorite === true);
    case "gear-equipped":
      return account.heroes.some((h) => Object.keys(h.equipped ?? {}).length > 0);
    case "spell-unlocked":
      return account.heroes.some((h) => h.unlockedSpells > 1);
  }
}

/**
 * The tutorial's reward for its battle (`grant.heroLevel`): every hero of the
 * active team - the four the player took into 1-1, which a run fields from
 * `activeTeam` - is raised to `level`, so the second spell (its tier's
 * `requiredLevel`) can be unlocked in the steps after it. Never above the
 * account's own cap, never lowered, and the XP into the new level starts at
 * zero, as a level reached by XP does.
 */
function raiseTeamLevel(account: Account, level: number, now: number, config: GameConfig): void {
  const target = Math.min(level, heroLevelCapFor(account, config));
  // A team with none of the account's heroes in it - emptied after the
  // fight, which the team screen allows - falls back to the first four:
  // `unlock-skill` needs someone at the level, or it can never be passed.
  const team = account.activeTeam.some((id) => account.heroes.some((h) => h.instanceId === id))
    ? account.activeTeam
    : account.heroes.slice(0, 4).map((h) => h.instanceId);
  for (const id of team) {
    const hero = account.heroes.find((h) => h.instanceId === id);
    if (!hero || hero.level >= target) continue;
    hero.level = target;
    hero.xp = 0;
    // A level is a level however it was reached: the "reach level X" quests
    // count it, as they count one reached in a fight (settleRun).
    recordQuestProgress(account, { kind: "hero-level", level: target }, now, config);
  }
}
