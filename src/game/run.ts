/**
 * The core verb: run a dungeon. Pure domain functions over an account + config +
 * server time. Validates first (so failures never mutate state), then commits.
 *
 * Split into two reusable halves so the SAME pipeline backs both the one-shot
 * path (`runDungeon`: auto/skip/autoplay) and the interactive manual path
 * (`startRun` at battle creation, `settleRun` once the battle finishes):
 *
 *   startRun   -> validate + spend energy (+ auto fee) + derive server seeds + runCounter++
 *   (resolve the battle: all at once with a policy, OR step-by-step via manual sessions)
 *   settleRun  -> on a win grant audited loot + level-ups; always record quest progress
 *
 * Both win and loss spend energy (you can't farm by losing). Seeds derive from
 * the account's monotonic `runCounter` (+ a server-only salt), NEVER from client
 * input — so a player cannot reroll for better loot. The counter advances
 * exactly once per started run (at `startRun`).
 */

import { resolveBattle } from "../engine/index";
import type { BattleInput } from "../types/io";
import { spendEnergy, regenerate } from "./energy";
import { grantGear } from "./gear";
import { buildEnemyTeam, buildPlayerTeam } from "./heroes";
import { rollLoot, type LocationDrop } from "./loot";
import { chapterEndedBy, chapterForDungeon, recordChapterCompletion } from "./chapters";
import { grantHeroXpDetailed, reconcilePlayerLevel } from "./progression";
import { recordQuestProgress } from "./quest";
import { recordStageClear, requireStageUnlocked, type Difficulty } from "./stageGate";
import { fightEnergyCost, tutorialFightFree } from "./tutorialFight";
import type {
  Account,
  ChapterDef,
  DropLogEntry,
  DungeonDef,
  GameConfig,
  HeroLevelUp,
  HeroXpGain,
  PlayerLevelUp,
  Rewards,
  RunResult,
} from "./types";
import { RunError } from "./types";
import { seedFor } from "./seed";

export interface RunParams {
  account: Account;
  dungeonId: string;
  teamHeroInstanceIds: string[];
  runId: string;
  now: number;
  config: GameConfig;
  /**
   * Autoplay run: resolves via the AI policy (the engine default) and charges a
   * Gold fee on top of energy. Requires autoplay unlocked.
   */
  auto?: boolean;
  /** The region-menu row being played (stageGate.ts). */
  row?: number;
  difficulty?: Difficulty;
  /** The location's fight, as StartRunParams.dungeon (GameService.fightAt). */
  dungeon?: DungeonDef;
}

/** The row a run was started as - what a win records (stageGate.ts). */
export interface RunStage {
  island: string;
  row: number;
  difficulty: Difficulty;
}

export interface StartRunParams {
  account: Account;
  dungeonId: string;
  teamHeroInstanceIds: string[];
  now: number;
  config: GameConfig;
  auto?: boolean;
  /** A pre-built dungeon (e.g. a generated Tower floor) — used instead of the
   * `config.dungeons` lookup; a dungeon no region row runs (a Tower floor) is not
   * stage-gated - the Tower gates itself. */
  dungeon?: DungeonDef;
  /**
   * The region-menu row this run is played as. Omitted = the first row that
   * runs the dungeon (quickplay, autofarm: replays of content already won);
   * only a run that NAMES its row records a clear when won.
   */
  row?: number;
  /** Normal unless said otherwise; hard costs more and scales the enemies. */
  difficulty?: Difficulty;
}

/** Everything a started run needs to resolve the battle and later settle it. */
export interface StartedRun {
  dungeon: DungeonDef;
  seeds: { battle: string; loot: string };
  battleInput: BattleInput;
  energySpent: number;
  participantIds: string[];
  /** Set when the start named its row: the stage a win clears. */
  stage?: RunStage;
}

export interface SettleRunParams {
  account: Account;
  dungeon: DungeonDef;
  outcome: RunResult["outcome"];
  participantIds: string[];
  lootSeed: string;
  now: number;
  config: GameConfig;
  /** Quickplay: replace the rolled gold with the midpoint (the "average drop"). */
  averageGold?: boolean;
  /** The stage the run was started as (StartedRun.stage); a win clears it. */
  stage?: RunStage;
  /** What the start actually charged (hard costs more than `dungeon.energyCost`). */
  energySpent?: number;
  /** The player gave the fight up (QUIT): a loss paid at `config.forfeitShare`, not `defeatShare`. */
  forfeit?: boolean;
}

export interface SettledRun {
  rewards: Rewards;
  dropLog: DropLogEntry[];
  playerLevelUps: PlayerLevelUp[];
  heroLevelUps: HeroLevelUp[];
  /** Hero XP received per hero that fought (grantHeroXpDetailed): a win's, or the
   *  loss's share of it (config.defeatShare). Empty on a loss in the tutorial. */
  heroXp: HeroXpGain[];
  /** Set only when THIS win finished a chapter (the client shows it). */
  chapterCompleted?: ChapterDef;
}

const NO_REWARDS: Rewards = { gold: 0, xp: 0, scrolls: 0, items: {}, gear: [] };

/**
 * Validate a run and commit its costs: spend energy, derive the server seeds,
 * advance `runCounter`. Throws (without mutating) on any failure. Returns the
 * battle input + the loot seed + participants so the caller can resolve the
 * battle (now or interactively) and later settle it.
 */
export function startRun(params: StartRunParams): StartedRun {
  const { account, dungeonId, teamHeroInstanceIds, now, config, auto = false, row } = params;
  const difficulty: Difficulty = params.difficulty ?? "normal";

  // --- reconcile + validate (no committing mutations yet) -------------------
  regenerate(account, now, config);

  const dungeon = params.dungeon ?? config.dungeons[dungeonId];
  if (!dungeon) throw new RunError("UNKNOWN_DUNGEON", `unknown dungeon ${dungeonId}`);

  // The gate is the ROW's, never the player's level (the designer,
  // 2026-10-11): a row opens by clearing the one before it, hard by clearing
  // the normal chain (stageGate.ts). It is the CONFIG dungeon's id whoever
  // built the fight - a row's own fight (dungeonRows.ts) or a published scene
  // is still that dungeon. A generated one (the Tower's floors) runs on no
  // region row and gates itself; it has no hard mode.
  const gate = requireStageUnlocked(account, dungeon.id, row, difficulty, config);
  if (!gate && difficulty === "hard") {
    throw new RunError("BAD_STAGE", `${dungeonId} has no hard mode`);
  }
  const hard = difficulty === "hard";
  const statMult = hard ? config.hardMode.statMult : 1;
  // The tutorial's own fight is free while the tutorial waits on it (tutorialFight.ts).
  const energyCost = fightEnergyCost(
    hard ? config.dungeonEnergy.hard : dungeon.energyCost,
    tutorialFightFree(account, config),
    { dungeonId: dungeon.id, row, difficulty, auto },
  );

  const playerTeam = buildPlayerTeam(account, teamHeroInstanceIds, config);
  // dungeon.id: opts every REAL dungeon run into difficulty.dungeonHpMult/
  // dungeonAtkMult (buildEnemyTeam is a no-op for "nelychbo-1", the tutorial).
  // Hard: the same line-up, boss included, with higher stats (statMult).
  const enemyTeam = buildEnemyTeam(dungeon.enemies, config, dungeon.id, dungeon.hpScale ?? 1, statMult, dungeon.spdScale ?? 1, dungeon.atkScale ?? 1, dungeon.defScale ?? 1);
  // Multi-stage dungeons: stages 2..N become enemy waves in the same battle.
  // The boss is the entry marked `boss` (DungeonEnemy.boss) - the only unit
  // difficulty.bossStatMult touches; the rest of its wave, and a fight with
  // no mark at all, fight at their own stats.
  const enemyWaves = (dungeon.stages ?? []).map((stage) =>
    buildEnemyTeam(stage, config, dungeon.id, dungeon.hpScale ?? 1, statMult, dungeon.spdScale ?? 1, dungeon.atkScale ?? 1, dungeon.defScale ?? 1));

  if (account.energy < energyCost) {
    throw new RunError(
      "NOT_ENOUGH_ENERGY",
      `need ${energyCost} energy, have ${account.energy}`,
    );
  }

  // Autoplay gating: must be unlocked (one-time purchase, no level gate). No
  // per-run fee. Validated here so a failure never mutates the account.
  if (auto && !account.autoplayUnlocked) {
    throw new RunError("AUTOPLAY_LOCKED", "autoplay is not unlocked");
  }

  // --- commit ---------------------------------------------------------------
  const nonce = account.runCounter;
  const seeds = {
    battle: seedFor(config.seedSalt, account.id, "run", nonce, "battle"),
    loot: seedFor(config.seedSalt, account.id, "run", nonce, "loot"),
  };

  spendEnergy(account, energyCost);
  account.runCounter += 1; // each started run consumes a unique nonce

  return {
    dungeon,
    seeds,
    battleInput: {
      allies: playerTeam,
      enemies: enemyTeam,
      seed: seeds.battle,
      ...(enemyWaves.length ? { enemyWaves } : {}),
      ...(dungeon.alliesFirst ? { alliesFirst: true } : {}),
    },
    energySpent: energyCost,
    participantIds: teamHeroInstanceIds,
    ...(gate && row !== undefined ? { stage: gate } : {}),
  };
}

/**
 * Settle a resolved run: on a win, roll + grant audited loot and apply level-ups
 * (player + participating heroes); on a loss after the tutorial, grant the
 * share of the win's gold and XP `config.defeatShare` names (no loot);
 * always record daily-quest progress. Energy was
 * already spent at `startRun`. Mutates the account; returns the reward bundle.
 */
export function settleRun(params: SettleRunParams): SettledRun {
  const { account, dungeon, outcome, participantIds, lootSeed, now, config, averageGold, stage } = params;

  let rewards: Rewards = NO_REWARDS;
  let dropLog: DropLogEntry[] = [];
  let playerLevelUps: PlayerLevelUp[] = [];
  let heroLevelUps: HeroLevelUp[] = [];
  let heroXp: HeroXpGain[] = [];
  let chapterCompleted: ChapterDef | undefined;

  if (outcome === "win") {
    // Gear power-scaling signal where the dungeon has no location level: its
    // toughest enemy level across all waves.
    const allWaveEnemies = [dungeon.enemies, ...(dungeon.stages ?? [])].flat();
    const gearRequiredLevel = Math.max(1, ...allWaveEnemies.map((e) => e.level));
    // A location (a row with a level of its own) drops 0-2 pieces under its
    // level, 1-1 none (gear.locationDrops, the designer, 2026-11-12).
    const location: LocationDrop | undefined = dungeon.noGearDrop
      ? "none"
      : dungeon.locationLevel !== undefined
        ? { level: dungeon.locationLevel, exact: !!dungeon.dropsAtLocationLevel }
        : undefined;
    // Gear drops for WHERE it dropped: a chapter's dungeons roll inside that
    // chapter's band (config.progression.chapters). A dungeon no chapter
    // covers — the Tower, and the regions still outside the table — keeps the
    // old behaviour, which is the dungeon's own difficulty alone.
    const band = chapterForDungeon(dungeon, config)?.dropLevels;
    const roll = rollLoot(dungeon.loot, dungeon.rewardXp, lootSeed, config.gear, gearRequiredLevel, band, location);
    rewards = roll.rewards;
    dropLog = roll.log;
    if (averageGold) {
      // Quickplay grants the statistical average gold (midpoint), not a random roll.
      const mid = Math.floor((dungeon.loot.goldMin + dungeon.loot.goldMax) / 2);
      rewards.gold = mid;
      dropLog = dropLog.map((e) => (e.kind === "gold" ? { kind: "gold", amount: mid } : e));
    }
    grantRewards(account, rewards);
    // Gear drops: assign ids, grant them, and record them for the audit log + return.
    if (roll.gearDrops.length) {
      rewards.gear = roll.gearDrops.map((spec) => grantGear(account, spec, config));
      dropLog = [
        ...dropLog,
        ...rewards.gear.map((gear): DropLogEntry => ({
          kind: "gear",
          slot: gear.slot,
          rarity: gear.rarity,
          class: gear.class,
          requiredLevel: gear.requiredLevel,
          itemId: gear.itemId,
          substatCount: gear.substats.length,
        })),
      ];
    }
    // Player XP just changed — apply any level-ups (and their rewards).
    playerLevelUps = reconcilePlayerLevel(account, config);
    // Only the heroes that fought gain XP.
    ({ levelUps: heroLevelUps, gained: heroXp } = grantHeroXpDetailed(account, participantIds, dungeon.heroXp, config));
    // Track clears — gates quick play (must beat a dungeon `quickPlay.unlockWins`×).
    account.dungeonWins[dungeon.id] = (account.dungeonWins[dungeon.id] ?? 0) + 1;
    // A chapter is finished by beating its boss HERE, on the server's own
    // battle — the level cap and the next region both hang off this record.
    chapterCompleted = recordChapterCompletion(account, dungeon.id, config);
    // The row it was played as is cleared: the next row (or hard) opens.
    if (stage) recordStageClear(account, stage);
  } else if (account.tutorialDone) {
    // A lost fight still pays a share of the win's gold and XP
    // (config.defeatShare) - never loot, and never inside the tutorial,
    // whose lost battle is its own to handle (it sends the player back to
    // fight it again). No clear is recorded: the row stays where it was.
    // A fight given up pays its own, smaller share (config.forfeitShare).
    const { goldFrac, xpFrac } = params.forfeit ? config.forfeitShare : config.defeatShare;
    const winGold = Math.floor((dungeon.loot.goldMin + dungeon.loot.goldMax) / 2);
    rewards = {
      gold: Math.floor(winGold * goldFrac),
      xp: Math.floor(dungeon.rewardXp * xpFrac),
      scrolls: 0,
      items: {},
      gear: [],
    };
    if (rewards.gold > 0) dropLog = [{ kind: "gold", amount: rewards.gold }];
    grantRewards(account, rewards);
    playerLevelUps = reconcilePlayerLevel(account, config);
    ({ levelUps: heroLevelUps, gained: heroXp } = grantHeroXpDetailed(account, participantIds, Math.floor(dungeon.heroXp * xpFrac), config));
    // The first PvE fight lost after the tutorial: the knight says a word
    // about it, once (Account.lossTip).
    if (account.lossTip === undefined) account.lossTip = "due";
  }

  // Quest progress, every period (both win and loss count toward run/energy
  // objectives; dungeonId feeds "clear a SPECIFIC dungeon N times" quests).
  // A win means every enemy of every wave fell. A BOSS is the dungeon a
  // chapter names as its boss (config.progression.chapters) - not any dungeon
  // with `stages`: the tutorial nelychbo-1 has stages and no boss.
  const waves = [dungeon.enemies, ...(dungeon.stages ?? [])];
  recordQuestProgress(
    account,
    {
      kind: "run",
      won: outcome === "win",
      energySpent: params.energySpent ?? dungeon.energyCost,
      dungeonId: dungeon.id,
      enemiesDefeated: outcome === "win" ? waves.reduce((n, w) => n + w.length, 0) : 0,
      boss: chapterEndedBy(dungeon.id, config) !== undefined,
    },
    now,
    config,
  );
  // "Reach level X with any hero" quests — one event per hero that leveled
  // up this run (a high-water-mark, so firing it once per entry is safe:
  // Math.max in recordQuestProgress means order/repeats never matter).
  for (const levelUp of heroLevelUps) {
    recordQuestProgress(account, { kind: "hero-level", level: levelUp.level }, now, config);
  }

  return { rewards, dropLog, playerLevelUps, heroLevelUps, heroXp, ...(chapterCompleted ? { chapterCompleted } : {}) };
}

/** One-shot run: start -> resolve (engine default policy) -> settle. */
export function runDungeon(params: RunParams): RunResult {
  const { account, runId, dungeonId, now, config } = params;

  const started = startRun(params);
  const battle = resolveBattle(started.battleInput);
  const settled = settleRun({
    account,
    dungeon: started.dungeon,
    outcome: battle.outcome,
    participantIds: started.participantIds,
    lootSeed: started.seeds.loot,
    now,
    config,
    energySpent: started.energySpent,
    ...(started.stage ? { stage: started.stage } : {}),
  });

  return {
    runId,
    dungeonId,
    outcome: battle.outcome,
    energySpent: started.energySpent,
    rewards: settled.rewards,
    dropLog: settled.dropLog,
    playerLevelUps: settled.playerLevelUps,
    heroLevelUps: settled.heroLevelUps,
    battle,
    seeds: started.seeds,
    ...(settled.chapterCompleted ? { chapterCompleted: settled.chapterCompleted.id } : {}),
  };
}

/** Apply rewards to the account (gold, player XP, scrolls, items). */
function grantRewards(account: Account, rewards: Rewards): void {
  account.gold += rewards.gold;
  account.playerXp += rewards.xp;
  account.inventory.scrolls += rewards.scrolls;
  for (const [itemId, qty] of Object.entries(rewards.items)) {
    account.inventory.items[itemId] = (account.inventory.items[itemId] ?? 0) + qty;
  }
}
