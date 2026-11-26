/**
 * Manual battle lifecycle coordinator — the seam between the pure engine-replay
 * store (BattleSessions) and the account pipeline (GameService). It enforces the
 * anti-cheat shape of an interactive battle:
 *
 *   start  -> GameService.startManualBattle  (spends energy + derives server seeds)
 *   submit -> BattleSessions.submit, then settle once it reaches "finished"
 *   settle -> GameService.settleManualBattle  (grants loot exactly once)
 *
 * Energy is committed at start (so abandoning/losing still costs). Rewards are
 * granted on the finish transition; the `settled` flag is a fast guard and the
 * service's idempotency key is the hard guarantee against double-granting.
 */

import { randomUUID } from "node:crypto";
import type { ManualOutcome } from "../engine/manual";
import type { ReplayStore } from "../game/replay";
import type { GameService } from "../game/service";
import type { RunStage } from "../game/run";
import type { Difficulty } from "../game/stageGate";
import { RunError, type DungeonDef, type GameConfig, type ManualSettlement } from "../game/types";
import type { Action } from "../types/io";
import { BattleSessions, SubmitError } from "./sessions";

/** A manual battle state, decorated with settlement rewards once it finishes. */
export type ManualState = ManualOutcome & { rewards?: ManualSettlement };

/**
 * Which hero instance each ALLY unit is, as `instanceId` on the unit -
 * DISPLAY-ONLY, added to the state the client is handed and nowhere else
 * (2026-10-03). The reward scene needs it to say WHICH hero levelled up:
 * `rewards.heroLevelUps` names instances, and a unit was only `ally-<n>`.
 *
 * Nothing in the engine sees it. The engine's units, the session's stored
 * state and the replay record are never touched; this copies the outgoing
 * state. It rests on one fact of the start path: `buildPlayerTeam` keeps the
 * team's order (game/heroes.ts) and the engine numbers the allies in that
 * order (`makeUnit`, engine/state.ts) - so `ally-<n>` is `team[n]`.
 * tests/server/manual.test.ts holds that against the units' own names.
 */
export function tagAllies<T extends { id: string; side: string }>(
  units: readonly T[],
  team: readonly string[],
): Array<T & { instanceId?: string }> {
  return units.map((u) => {
    if (u.side !== "ally") return u;
    const n = /^ally-(\d+)$/.exec(u.id);
    const instanceId = n ? team[Number(n[1])] : undefined;
    return instanceId ? { ...u, instanceId } : u;
  });
}

function withInstanceIds(state: ManualOutcome, team: readonly string[]): ManualOutcome {
  if (state.status === "awaiting") return { ...state, allies: tagAllies(state.allies, team) };
  return { ...state, result: { ...state.result, finalState: tagAllies(state.result.finalState, team) } };
}

interface BattleMeta {
  accountId: string;
  dungeonId: string;
  team: string[];
  lootSeed: string;
  battleSeed: string | number;
  energySpent: number;
  settled: boolean;
  /** When the settlement happened, for the sweep. Only ever set with `settled`. */
  settledAt?: number;
  settlement?: ManualSettlement;
  /** The region-menu row the battle was started as (stageGate.ts): a win clears it. */
  stage?: RunStage;
  /** Which start key this battle wrote, so the sweep can drop the right one. */
  startKind: "manual-start" | "tower-start";
  /** Tower floor + generated dungeon (set only for Tower climbs). */
  tower?: number;
  dungeon?: DungeonDef;
}

export interface ManualBattlesOpts {
  /** Optional: record finished battles for replay. */
  replays?: ReplayStore;
  /** For dungeon-name labels on replays. */
  config?: GameConfig;
  /**
   * The same store `GameService.applyOnce` writes to. The sweep needs it
   * because a battle's memory is NOT confined to this class: measured by object
   * identity on 100 battles, `sessions.input` and the idempotency `*-start`
   * record are ONE object (100/100), and `meta.settlement` and the
   * `manual-settle` record are ONE object (100/100). Dropping either side alone
   * frees nothing. Optional so a test can build a ManualBattles without one;
   * then the sweep simply drops less.
   */
  idempotency?: { remove(key: string): boolean };
}

/**
 * How long a settled battle's records are kept before the sweep drops them.
 *
 * Nothing needs them: the client is handed its rewards in the response to the
 * finishing action and never asks again (there is no GET call anywhere in
 * `web/src`), `submit`/`auto-step` throw BATTLE_OVER once a battle is
 * finished, and a second settlement is refused by the idempotency key even
 * with the `settled` flag forced back to false. The window exists only so a
 * player who RELOADS onto the victory screen can still be served their rewards
 * through `GET /api/battles/:id`, which is the one reader that survives the
 * finish. Five minutes is far longer than that screen lives and short enough
 * to bound the maps by "battles finished recently" instead of "battles since
 * boot": at 300 players finishing one every two minutes that is ~750 records
 * (~5 MB) held, against unbounded growth of ~61 MB an hour today.
 */
export const SETTLED_BATTLE_TTL_MS = 5 * 60 * 1000;

/** How often the sweep runs. Well under the TTL, so nothing outlives it by much. */
export const SWEEP_INTERVAL_MS = 60 * 1000;

export class ManualBattles {
  private readonly sessions = new BattleSessions();
  private readonly meta = new Map<string, BattleMeta>();
  private sweepTimer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly game: GameService,
    private readonly opts: ManualBattlesOpts = {},
  ) {}

  /**
   * Start a manual battle. May throw RunError (energy / lock / team).
   * `location` (the numbered region-stage the client is on) is opaque here —
   * only startManualBattle/sceneDungeon interpret it, and only when the
   * server's scene-aware mode is on.
   */
  start(
    accountId: string,
    dungeonId: string,
    team: string[],
    location?: number,
    difficulty: Difficulty = "normal",
  ): { battleId: string; state: ManualState } {
    const battleId = randomUUID();
    const started = this.game.startManualBattle({
      accountId,
      dungeonId,
      teamHeroInstanceIds: team,
      battleId,
      difficulty,
      ...(location !== undefined ? { location } : {}),
    });
    const { state } = this.sessions.create(started.battleInput, battleId);
    this.meta.set(battleId, {
      accountId,
      dungeonId: started.dungeonId,
      team: started.participantIds,
      lootSeed: started.lootSeed,
      battleSeed: started.battleInput.seed,
      energySpent: started.energySpent,
      settled: false,
      startKind: "manual-start",
      ...(started.stage ? { stage: started.stage } : {}),
      // set whenever a scene actually changed the roster, same field Tower
      // already uses — maybeSettle's own threading below is unmodified and
      // already generic over "is this set", not Tower-specific.
      ...(started.dungeon ? { dungeon: started.dungeon } : {}),
    });
    return { battleId, state: this.maybeSettle(battleId, state) };
  }

  /** Start a Tower climb (the next floor). Same lifecycle as a manual battle, but
   * the dungeon is a generated floor and a win advances the player's Tower floor. */
  startTower(accountId: string): { battleId: string; floor: number; state: ManualState } {
    const battleId = randomUUID();
    const started = this.game.startTowerBattle({ accountId, battleId });
    const { state } = this.sessions.create(started.battleInput, battleId);
    this.meta.set(battleId, {
      accountId,
      dungeonId: started.dungeonId,
      team: started.participantIds,
      lootSeed: started.lootSeed,
      battleSeed: started.battleInput.seed,
      energySpent: started.energySpent,
      settled: false,
      startKind: "tower-start",
      tower: started.floor,
      dungeon: started.dungeon,
    });
    return { battleId, floor: started.floor, state: this.maybeSettle(battleId, state) };
  }

  /**
   * The battle, if it is `accountId`'s. The same opaque NOT_FOUND for a battle
   * that does not exist and one that belongs to someone else, so an id reveals
   * nothing. Reading, moving and auto-stepping used to skip this - only the dev
   * routes asked - so anyone holding a battle id could watch or play it for its
   * owner.
   */
  private requireOwn(battleId: string, accountId: string): void {
    const m = this.meta.get(battleId);
    if (!m || m.accountId !== accountId) {
      throw new SubmitError("NOT_FOUND", `battle ${battleId} not found`);
    }
  }

  /**
   * The account's newest battle still being fought - what a reload, a closed
   * tab or another window comes back to (GET /api/resume). Null when every
   * battle of theirs has settled. The state is the server's own: the board,
   * the turn, the cooldowns, the HP, as the battle's log has them.
   */
  openFor(accountId: string): { battleId: string; dungeonId: string; stage: RunStage | null; tower: number | null; state: ManualState } | null {
    let found: string | null = null;
    // A Map keeps its insertion order: the last match is the newest start.
    for (const [id, m] of this.meta) if (m.accountId === accountId && !m.settled) found = id;
    if (!found) return null;
    const m = this.meta.get(found)!;
    const state = this.state(found, accountId);
    if (state.status === "finished") return null; // settles on the way (maybeSettle) - nothing to come back to
    return { battleId: found, dungeonId: m.dungeonId, stage: m.stage ?? null, tower: m.tower ?? null, state };
  }

  /**
   * Drop every battle of `accountId` that has not settled, giving its energy
   * back now (GameService.abandonManualBattle) - for the tutorial's fight,
   * which a reload sends back to its start (tutorialBattleLost) rather than
   * resuming: the battle it leaves can then never pay, and the player has
   * not paid for it. Returns how many were dropped.
   */
  abandonOpen(accountId: string): number {
    let dropped = 0;
    for (const [battleId, m] of this.meta) {
      if (m.accountId !== accountId || m.settled) continue;
      this.game.abandonManualBattle({ accountId, battleId });
      this.meta.delete(battleId);
      this.sessions.forget(battleId);
      this.opts.idempotency?.remove(`${accountId}:${m.startKind}:${battleId}`);
      dropped += 1;
    }
    return dropped;
  }

  /** Current state (decorated with cached rewards if already finished). */
  state(battleId: string, accountId: string): ManualState {
    this.requireOwn(battleId, accountId);
    return this.decorate(battleId, this.sessions.state(battleId));
  }

  /** Submit an action, settling rewards on the finish transition. */
  submit(battleId: string, accountId: string, action: Action): ManualState {
    this.requireOwn(battleId, accountId);
    return this.maybeSettle(battleId, this.sessions.submit(battleId, action));
  }

  /**
   * The player gives up (a dungeon's or a Tower floor's QUIT): the battle ends
   * as a loss where it stands and settles as one, at a quit's own share of
   * Gold and XP (`config.forfeitShare`, smaller than a loss's `defeatShare`)
   * outside the tutorial, nothing inside it, no loot, no clear
   * (GameService.settleManualBattle). The energy was spent at start.
   */
  forfeit(battleId: string, accountId: string): ManualState {
    this.requireOwn(battleId, accountId);
    return this.maybeSettle(battleId, this.sessions.forfeit(battleId), { forfeit: true });
  }

  /**
   * Take the AI's turn for the player (in-battle autoplay). Requires the account
   * to have unlocked autoplay. The AI action is computed + applied server-side,
   * so it can't be forged and the battle stays deterministic.
   */
  autoStep(battleId: string, accountId: string): ManualState {
    this.requireOwn(battleId, accountId);
    const account = this.game.getAccount(accountId);
    if (!account?.autoplayUnlocked) {
      throw new RunError("AUTOPLAY_LOCKED", "autoplay is not unlocked");
    }
    const action = this.sessions.autoAction(battleId);
    if (!action) return this.state(battleId, accountId); // already finished
    return this.submit(battleId, accountId, action);
  }

  /**
   * Dev-only: instakill the current enemy wave of the caller's OWN battle. Scoped
   * to the owner (a mismatched account can't touch someone else's battle) and only
   * ever reached via the env-gated dev route. Settles on the finishing transition.
   */
  instakill(battleId: string, accountId: string): ManualState {
    const m = this.meta.get(battleId);
    // Same opaque NOT_FOUND for missing OR not-yours (don't leak battle existence).
    if (!m || m.accountId !== accountId) {
      throw new SubmitError("NOT_FOUND", `battle ${battleId} not found`);
    }
    return this.maybeSettle(battleId, this.sessions.cheatKill(battleId));
  }

  /**
   * Dev-only: set every living enemy in the caller's OWN battle to 1 HP, so
   * the next real hit is a killing blow (for testing the death animation /
   * kill-zoom without grinding a real fight down). Same owner-scoping as
   * `instakill`; never settles by itself (nobody dies from this).
   */
  setOneHp(battleId: string, accountId: string): ManualState {
    const m = this.meta.get(battleId);
    if (!m || m.accountId !== accountId) {
      throw new SubmitError("NOT_FOUND", `battle ${battleId} not found`);
    }
    return this.maybeSettle(battleId, this.sessions.cheatSetOneHp(battleId));
  }

  /**
   * Dev-only: arm a one-shot "next attack crits" flag on the caller's OWN
   * battle. The state is returned unchanged — it only takes effect once the
   * player submits their next real action (see `BattleSessions.armForceCrit`).
   */
  armForceCrit(battleId: string, accountId: string): ManualState {
    const m = this.meta.get(battleId);
    if (!m || m.accountId !== accountId) {
      throw new SubmitError("NOT_FOUND", `battle ${battleId} not found`);
    }
    return this.maybeSettle(battleId, this.sessions.armForceCrit(battleId));
  }

  /** How many battles this process is holding — for the crash report. */
  count(): number {
    return this.meta.size;
  }

  /**
   * Drop the records of battles that settled longer than `ttlMs` ago.
   *
   * THE ONE SAFETY RULE: only a battle whose `settled` flag is true is ever
   * touched. Dropping an UNSETTLED battle's meta makes `maybeSettle` a no-op
   * (it reads `this.meta.get(battleId)` and returns early when there is none),
   * so the player finishes the fight and is paid nothing — verified by a test
   * that deletes a live battle's meta and asserts the gold never moves. Energy
   * is not lost with it: the `openBattles` claim on the account outlives this
   * process entirely and is refunded at the next boot.
   *
   * All three records go together or not at all, because two of them are the
   * same objects (see ManualBattlesOpts.idempotency).
   *
   * Deliberately NOT persisted. Every one of these maps is in-memory, so a
   * restart already drops them all; there is nothing for a sweep to resume.
   */
  sweep(now: number = Date.now(), ttlMs: number = SETTLED_BATTLE_TTL_MS): number {
    let dropped = 0;
    for (const [battleId, m] of this.meta) {
      // THE RULE, in one place so there is one thing to delete and one test
      // that fails when you do: a battle is only ever touched once it has
      // SETTLED, and only once its window has passed. `settledAt` is written in
      // the same statement as `settled`, so the undefined case is a record from
      // before this existed and is left alone rather than guessed at.
      if (!m.settled || m.settledAt === undefined || now - m.settledAt < ttlMs) continue;
      this.meta.delete(battleId);
      this.sessions.forget(battleId);
      this.opts.idempotency?.remove(`${m.accountId}:${m.startKind}:${battleId}`);
      this.opts.idempotency?.remove(`${m.accountId}:manual-settle:${battleId}`);
      dropped += 1;
    }
    return dropped;
  }

  /**
   * Run the sweep on a timer. NOT on a request: a scan of every held battle
   * inside whichever call happened to arrive would bill one arbitrary player
   * for everyone else's cleanup. `unref()`d, like the backup timer, so it can
   * never be the reason a process refuses to exit.
   */
  startSweeping(intervalMs = SWEEP_INTERVAL_MS, ttlMs = SETTLED_BATTLE_TTL_MS): void {
    this.stopSweeping();
    this.sweepTimer = setInterval(() => this.sweep(Date.now(), ttlMs), intervalMs);
    this.sweepTimer.unref?.();
  }

  stopSweeping(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = undefined;
  }

  /**
   * What a SETTLED battle was, for the activity log (index.ts): null while it
   * is still being fought, or for an id of another account. Read-only.
   */
  settledInfo(
    battleId: string,
    accountId: string,
  ): { dungeonId: string; outcome: string; energySpent: number; gold: number; island?: string; row?: number; difficulty?: string; tower?: number } | null {
    const m = this.meta.get(battleId);
    if (!m || m.accountId !== accountId || !m.settled || !m.settlement) return null;
    return {
      dungeonId: m.dungeonId,
      outcome: m.settlement.outcome,
      energySpent: m.energySpent,
      gold: m.settlement.rewards.gold,
      ...(m.stage ? { island: m.stage.island, row: m.stage.row, difficulty: m.stage.difficulty } : {}),
      ...(m.tower !== undefined ? { tower: m.tower } : {}),
    };
  }

  /** Grant rewards once when a battle first reaches "finished". */
  private maybeSettle(battleId: string, state: ManualOutcome, how: { forfeit?: boolean } = {}): ManualState {
    const m = this.meta.get(battleId);
    if (m && !m.settled && state.status === "finished") {
      m.settlement = this.game.settleManualBattle({
        accountId: m.accountId,
        dungeonId: m.dungeonId,
        outcome: state.result.outcome,
        teamHeroInstanceIds: m.team,
        lootSeed: m.lootSeed,
        energySpent: m.energySpent,
        battleId,
        ...(m.dungeon ? { dungeon: m.dungeon } : {}), // Tower: settle the generated floor
        ...(m.stage ? { stage: m.stage } : {}),
        ...(how.forfeit ? { forfeit: true } : {}),
      });
      m.settled = true;
      m.settledAt = Date.now();
      // Tower: a win advances the player's highest floor.
      if (m.tower !== undefined && state.result.outcome === "win") {
        this.game.advanceTower({ accountId: m.accountId, floor: m.tower });
      }
      // Record the finished battle for replay (newest-first capped ring buffer).
      const r = state.result;
      this.opts.replays?.record({
        id: `manual-${battleId}`,
        accountId: m.accountId,
        kind: "manual",
        opponent: this.opts.config?.dungeons[m.dungeonId]?.name ?? m.dungeonId,
        outcome: r.outcome,
        turns: r.turns,
        createdAt: Date.now(),
        battle: {
          seed: m.battleSeed,
          outcome: r.outcome,
          turns: r.turns,
          log: r.log,
          survivors: r.survivors,
          finalState: r.finalState,
        },
      });
    }
    return this.decorate(battleId, state);
  }

  private decorate(battleId: string, state: ManualOutcome): ManualState {
    const m = this.meta.get(battleId);
    const tagged = m ? withInstanceIds(state, m.team) : state;
    if (tagged.status === "finished" && m?.settlement) return { ...tagged, rewards: m.settlement };
    return tagged;
  }
}
