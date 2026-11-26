/**
 * Manual (turn-by-turn) battle stepping via deterministic replay.
 *
 * `resolveManual(input, actions)` replays the battle from the start: enemy turns
 * are resolved by the auto policy (AI), ally turns consume the recorded
 * `actions` in order. When an ally turn is reached for which no action has been
 * recorded yet, it STOPS and returns the decision context (whose turn, usable
 * skills, valid targets) plus the log so far. The caller appends the player's
 * chosen action and replays again to advance exactly one ally turn.
 *
 * Why replay instead of a paused live battle: the engine is deterministic, so
 * the server only needs to persist `{ input, actions }`. RNG is consumed only
 * when an action resolves — the stop happens BEFORE that — so replays never
 * desync, and the visible log/past stays byte-stable. This is also the
 * anti-cheat audit trail (seed + actions = a fully replayable battle).
 */

import { capOutcome } from "./suddenDeath";
import type { Side, Skill } from "../types/entities";
import type { BattleEvent } from "../types/events";
import type { Action, BattleInput, DecisionContext, DecisionMaker, UnitView } from "../types/io";
import { nextActor, peekNextActor } from "./atb";
import { expireBlessings, type ActiveBlessing, type MinigameRecord } from "./blessings";
import { checkOutcome, finalizeResult, introUnits, type Outcome } from "./outcome";
import { autoPolicy } from "./policy";
import { Rng } from "./rng";
import { DEFAULT_WAVE_MAX_TURNS, initState, livingEnemies, markFallen, raisableAllies, spawnNextWave, toView, type BattleState, type Unit } from "./state";
import { markActed, nextMinigameRound, playMinigame, projectRounds, roundGate } from "./rounds";
import { runTurn } from "./turn";
import { damagePreview, projectTurns, usedSkillNames, type DamageEstimate } from "./preview";
import { ENGINE_VERSION } from "./version";
import type { BattleResult } from "../types/io";

/** The battle is waiting for the player to choose this ally's action. */
export interface ManualAwaiting {
  status: "awaiting";
  turn: number;
  actorId: string;
  /**
   * Which side the pending actor belongs to. Always "ally" for PvE (only allies
   * are player-controlled); in live PvP BOTH sides stop here, so this is what
   * tells the coordinator whose turn it actually is.
   */
  actorSide: Side;
  availableSkills: Skill[];
  /** ALL the actor's skills (incl. on-cooldown) + turns left, for the skill bar. */
  actorSkills: Array<{ id: string; name: string; cooldown: number; targetType: Skill["targetType"]; remaining: number }>;
  /** ALL allies (alive + dead) for rendering. */
  allies: UnitView[];
  /** ALL enemies spawned so far (alive + dead) for rendering. */
  enemies: UnitView[];
  /** Current wave/stage number (1-based). */
  wave: number;
  /** The pending actor's side's units that fell in THIS wave - what a revive
   *  would raise (raisableAllies); the AI's `fallenAllies` for an auto step. */
  raisableIds: string[];
  /** True when no further waves remain — i.e. this is the boss/final stage. */
  lastWave: boolean;
  /**
   * Who the engine WOULD pick after the pending actor — computed server-side by
   * the engine's own rule, because the client cannot derive it (a UnitView has
   * `atb` but no `spd`). A prediction: a speed change or a kill during this turn
   * can still change it. null when nobody else is alive.
   */
  nextActorId: string | null;
  /**
   * The next actors after the pending one (preview.ts projectTurns), for the
   * PC layout's turn order; its first is `nextActorId`. The same prediction,
   * further ahead, so the same caveats.
   */
  turnOrder: string[];
  /** The round of each turn in `turnOrder` (rounds.ts projectRounds), the same prediction. */
  turnRounds: number[];
  /** The round the pending turn is in (rounds.ts). */
  round: number;
  /**
   * The next round the Arena plays a minigame before (rounds.ts), or null in
   * a battle without minigames. Its marker goes before the first turn of
   * `turnOrder` whose round is this one.
   */
  nextMinigameRound: number | null;
  /** The blessings in force (blessings.ts), both sides': what `damagePreview` already counts. */
  blessings: ActiveBlessing[];
  /**
   * What each damaging skill of `availableSkills` would deal: skill id ->
   * aimed-at unit -> hit unit -> without / with a crit (preview.ts). Drawn,
   * never applied: the server still resolves the cast.
   */
  damagePreview: Record<string, Record<string, Record<string, DamageEstimate>>>;
  /**
   * The damaging skills of `availableSkills` the mode scales after the
   * decision (`ManualOpts.unranged`: a PvP skill check): they have no range,
   * so `damagePreview` has no entry for them. Empty in PvE.
   */
  unrangedSkills: string[];
  /** The name of every skill `log` has used, by id (preview.ts usedSkillNames) - never one not yet cast. */
  skillNames: Record<string, string>;
  log: BattleEvent[];
}

/** The battle is over. */
export interface ManualFinished {
  status: "finished";
  result: BattleResult;
}

export type ManualOutcome = ManualAwaiting | ManualFinished;

/**
 * An Arena battle waits for its minigame `n` (rounds.ts): a round that plays
 * one has begun and its first turn waits on the result. Nobody's turn: the
 * field as it stands, for the screen behind the minigame.
 */
export interface ManualMinigame {
  status: "minigame";
  n: number;
  /** The round the minigame opens. */
  round: number;
  /** The last unit-turn played. */
  turn: number;
  allies: UnitView[];
  enemies: UnitView[];
  wave: number;
  lastWave: boolean;
  /** The next actors, from the round's first turn (preview.ts projectTurns). */
  turnOrder: string[];
  turnRounds: number[];
  blessings: ActiveBlessing[];
  skillNames: Record<string, string>;
  log: BattleEvent[];
}

/** What an Arena battle (`resolveArena`) can be waiting for. */
export type ArenaOutcome = ManualOutcome | ManualMinigame;

/**
 * Reserved skill id for the dev-only "instakill" testing action. It is NEVER a
 * real castable skill, so it can only enter the recorded action list via the
 * env-gated dev path (BattleSessions.cheatKill) — `submit` rejects it because it
 * isn't in any unit's available skills. Used to blitz through stages while
 * testing mobs/dungeons. Deterministic: it consumes no RNG, so replays stay stable.
 */
export const INSTAKILL_SKILL = "__instakill__";

/**
 * Reserved skill id for the dev-only "set enemies to 1 HP" testing action.
 * Same NEVER-a-real-skill guarantee as `INSTAKILL_SKILL` (rejected by normal
 * `submit()` validation; reachable only via the env-gated dev path,
 * `BattleSessions.cheatSetOneHp`). Sets every LIVING enemy's HP to 1 (never
 * kills — an enemy already at 1 HP is left untouched) so the very next hit is
 * lethal, letting a tester reach the death animation / kill-zoom without
 * grinding a real fight down. Deterministic: consumes no RNG.
 */
export const SET_ENEMIES_1HP_SKILL = "__sethp1__";

/**
 * Reserved skill id for the dev-only "lose now" testing action: the mirror of
 * `INSTAKILL_SKILL` - the ACTOR's own side falls instead of the other one, so
 * a tester can see a match's defeat screen as quickly as its victory (the
 * designer, 2026-10-12, PvP). Same NEVER-a-real-skill guarantee, recorded in
 * the action list, consumes no RNG, so replays stay stable.
 */
export const INSTALOSE_SKILL = "__instalose__";

/**
 * Reserved skill id for a player who gives a PvE fight up (a dungeon's QUIT,
 * `BattleSessions.forfeit`): on the player's turn the fight ends as a loss
 * where it stands - nobody falls, no turn is played, so the screen goes
 * straight to the defeat it settles as (the designer, 2026-10-18). A real
 * route, unlike the dev sentinels, with the same NEVER-a-real-skill guarantee:
 * `submit()` refuses it, only `forfeit()` records it. Consumes no RNG.
 */
export const FORFEIT_SKILL = "__forfeit__";

/** Internal control-flow signal: the recorded decision is the player giving up (FORFEIT_SKILL). */
class Forfeited {}

/** Internal control-flow signal: an ally decision is needed but unrecorded. */
class NeedDecision {
  constructor(readonly ctx: DecisionContext) {}
}

/**
 * Wipe the current enemy wave (dev instakill). Logs a turn + a `skill-used`
 * + lethal hits + deaths.
 *
 * The `skill-used` is NOT decoration. The client groups a log into "beats"
 * (`toBeats` in Battle.svelte) and only appends to an open beat when that
 * beat was opened by a `skill-used` — deliberately, so unrelated events
 * can't attach themselves to a cast. Without one, each of this function's
 * own events became its own beat: 4 enemies = 8 beats. Two consequences,
 * both measured 2026-09-02 on Nelychbo with 4 enemies:
 *   - the killing-blow hook fires on the LAST `unit-defeated` beat only (it
 *     is the one with `battle-end` queued behind it), so it reported ONE
 *     victim of four, with a null attackerId/skillId.
 *   - playback cost 4 x `deathWaitMs` (~9.6s) instead of one (2.4s), since
 *     that wait is taken per beat and MAXed within a beat.
 * With the marker, all four deaths land in one beat and both go away.
 *
 * `INSTAKILL_SKILL` names no real skill, on purpose. Verified before adding
 * this that no client consumer resolves a `skill-used`'s id against
 * anything: the swing animation is requested as a hardcoded `anim:"attack"`
 * (Battle.svelte) and `playSwing` resolves the CLIP from that, never from
 * the skill id; `swingRequest` carries no skill id at all; and the hook's
 * own `skillId` ends up in `playKillingBlowPlaceholder`, whose body is a
 * single camera flash that reads none of its fields. The only other reader
 * is `describeEvent`, which prints it to the console.
 */
function applyInstakill(state: BattleState, actor: Unit): void {
  state.turn += 1;
  state.log.push({ type: "turn-start", turn: state.turn, unitId: actor.id });
  const victims = livingEnemies(state, actor.side);
  state.log.push({
    type: "skill-used", turn: state.turn, sourceId: actor.id,
    skillId: INSTAKILL_SKILL, targetIds: victims.map((v) => v.id),
  });
  for (const enemy of victims) {
    const dmg = enemy.hp;
    enemy.hp = 0;
    markFallen(state, enemy);
    state.log.push({
      type: "damage", turn: state.turn, sourceId: actor.id, targetId: enemy.id,
      hitIndex: 0, amount: dmg, crit: false, remainingHp: 0,
    });
    state.log.push({ type: "unit-defeated", turn: state.turn, unitId: enemy.id });
  }
}

/** The actor's own side falls (dev "lose now"), logged like an instakill. */
function applyInstalose(state: BattleState, actor: Unit): void {
  state.turn += 1;
  state.log.push({ type: "turn-start", turn: state.turn, unitId: actor.id });
  const victims = state.units.filter((u) => u.alive && u.side === actor.side);
  state.log.push({
    type: "skill-used", turn: state.turn, sourceId: actor.id,
    skillId: INSTALOSE_SKILL, targetIds: victims.map((v) => v.id),
  });
  for (const unit of victims) {
    const dmg = unit.hp;
    unit.hp = 0;
    markFallen(state, unit);
    state.log.push({
      type: "damage", turn: state.turn, sourceId: actor.id, targetId: unit.id,
      hitIndex: 0, amount: dmg, crit: false, remainingHp: 0,
    });
    state.log.push({ type: "unit-defeated", turn: state.turn, unitId: unit.id });
  }
}

/**
 * Set every living enemy's HP to 1 (dev testing). Logs a turn + a damage
 * event per enemy actually reduced — no `unit-defeated`, nobody dies here.
 */
function applySetOneHp(state: BattleState, actor: Unit): void {
  state.turn += 1;
  state.log.push({ type: "turn-start", turn: state.turn, unitId: actor.id });
  for (const enemy of livingEnemies(state, actor.side)) {
    if (enemy.hp <= 1) continue; // already at (or below) the target — nothing to log
    const dmg = enemy.hp - 1;
    enemy.hp = 1;
    state.log.push({
      type: "damage", turn: state.turn, sourceId: actor.id, targetId: enemy.id,
      hitIndex: 0, amount: dmg, crit: false, remainingHp: 1,
    });
  }
}

/** A turn has been played: the round and the blessings move on. */
function afterTurn(state: BattleState, actor: Unit): void {
  markActed(state, actor.id);
  expireBlessings(state);
}

function waitForMinigame(state: BattleState, n: number): ManualMinigame {
  const all = state.units.map(toView);
  const turnOrder = projectTurns(state);
  return {
    status: "minigame",
    n,
    round: state.round,
    turn: state.turn,
    allies: all.filter((u) => u.side === "ally"),
    enemies: all.filter((u) => u.side === "enemy"),
    wave: state.wave,
    lastWave: state.pendingWaves.length === 0,
    turnOrder,
    turnRounds: projectRounds(state, null, turnOrder),
    blessings: state.blessings.map((b) => ({ ...b })),
    skillNames: usedSkillNames(state),
    log: state.log,
  };
}

function finish(seed: string | number, state: BattleState, outcome: Outcome): ManualFinished {
  state.log.push({ type: "battle-end", turn: state.turn, outcome });
  return { status: "finished", result: finalizeResult(seed, state, outcome) };
}

/**
 * The units a skill may legally be aimed at, derived from an awaiting state.
 *
 * The engine already refuses an illegal target (it falls back to the default
 * policy), but a caller that wants to REJECT the request instead of silently
 * substituting a different move needs the same rule up front — otherwise a
 * self-buff aimed at an enemy quietly becomes "the engine picked something for
 * you", and any skill-check bonus attached to it is dropped with it.
 */
export function validTargetsFor(state: ManualAwaiting, skill: Skill): string[] {
  const mine = state.actorSide === "ally" ? state.allies : state.enemies;
  const theirs = state.actorSide === "ally" ? state.enemies : state.allies;
  const alive = (us: UnitView[]) => us.filter((u) => u.alive).map((u) => u.id);
  switch (skill.targetType) {
    case "self":
      return [state.actorId];
    case "ally-single":
    case "all-allies":
      return alive(mine);
    case "enemy-single":
    case "all-enemies":
      return alive(theirs);
  }
}

/** Knobs for non-PvE uses of the same replay machinery. */
export interface ManualOpts {
  /**
   * Sides whose turns STOP and wait for a recorded action. Defaults to
   * `["ally"]` (PvE: the player plays allies, the AI plays enemies). Live PvP
   * passes both sides, so every turn is a real player's choice and the single
   * ordered `actions` list stays the whole audit trail.
   */
  controlled?: Side[];
  /**
   * Replaces `autoPolicy` for the sides that are NOT controlled. Casual PvP uses
   * it to give the NPC its own skill-check `power`. It MUST be deterministic
   * (same input -> same action) or replays desync.
   */
  policy?: DecisionMaker;
  /**
   * The casts this mode scales AFTER the decision - the PvP skill check's
   * `Action.power`, decided by the player's reaction (the game's own
   * `checkKindFor`, from the server config). Their damage has no range the
   * engine can predict, so the awaiting state hands out none for them
   * (preview.ts damagePreview, `unrangedSkills`). Absent in PvE.
   */
  unranged?: (skillId: string) => boolean;
}

/** An Arena battle: the replay's knobs plus the minigames' results. */
export interface ArenaOpts extends ManualOpts {
  /**
   * Every minigame played so far, by `n` - the battle's input like `actions`,
   * stored with it, so `{ input, actions, minigames }` replays the match
   * exactly. A minigame round with no record here stops the replay
   * (`status: "minigame"`) before its first turn.
   */
  minigames: readonly MinigameRecord[];
}

/** A PvE or casual replay: the battle has no minigames, so it waits only on a turn. */
export function resolveManual(input: BattleInput, actions: Action[], opts: ManualOpts = {}): ManualOutcome {
  const out = replay(input, actions, opts, null);
  if (out.status === "minigame") throw new Error("a battle without minigames stopped for one");
  return out;
}

/** An Arena replay: it also waits on each minigame (`status: "minigame"`). */
export function resolveArena(input: BattleInput, actions: Action[], opts: ArenaOpts): ArenaOutcome {
  return replay(input, actions, opts, opts.minigames);
}

function replay(
  input: BattleInput,
  actions: Action[],
  opts: ManualOpts,
  minigames: readonly MinigameRecord[] | null,
): ArenaOutcome {
  const controlled = opts.controlled ?? (["ally"] as Side[]);
  const policy = opts.policy ?? autoPolicy;
  const rng = new Rng(input.seed);
  const maxTurns = input.maxTurns ?? DEFAULT_WAVE_MAX_TURNS;
  const state = initState(input.allies, input.enemies, rng, maxTurns, input.enemyWaves, input.alliesFirst);
  state.logRounds = minigames !== null;
  if (input.suddenDeath) state.suddenDeath = input.suddenDeath;

  state.log.push({ type: "battle-start", engineVersion: ENGINE_VERSION, units: introUnits(state) });

  let next = 0;
  const decide: DecisionMaker = (ctx) => {
    if (!controlled.includes(ctx.actor.side)) return policy(ctx); // AI-played side
    if (next < actions.length) {
      // The player gave up at this decision: the fight ends here, the turn's
      // start already logged as the awaiting state showed it.
      if (actions[next]!.skillId === FORFEIT_SKILL) throw new Forfeited();
      return actions[next++]!; // recorded player choice
    }
    throw new NeedDecision(ctx); // stop here and ask the player
  };

  try {
    while (true) {
      const decided = checkOutcome(state);
      // Multi-stage: a cleared wave with a stage remaining spawns the next pack.
      if (decided === "win" && state.pendingWaves.length > 0) {
        spawnNextWave(state);
        continue;
      }
      if (decided) return finish(input.seed, state, decided);
      // Per-wave cap — see DEFAULT_WAVE_MAX_TURNS's own doc comment and the
      // matching check in engine/index.ts.
      if (state.turn - state.waveStartTurn >= maxTurns) return finish(input.seed, state, capOutcome(state));
      const due = roundGate(state);
      if (due !== null && minigames !== null) {
        const record = minigames.find((m) => m.n === due);
        if (!record) return waitForMinigame(state, due);
        playMinigame(state, due, record.grants);
      }
      const actor = nextActor(state);
      if (!actor) return finish(input.seed, state, "draw");
      // Dev instakill: a recorded sentinel on a controlled unit's turn wipes the
      // wave (no normal turn, no RNG) — the loop then spawns the next stage or wins.
      if (controlled.includes(actor.side) && actions[next]?.skillId === INSTAKILL_SKILL) {
        next += 1;
        applyInstakill(state, actor);
        afterTurn(state, actor);
        continue;
      }
      // Dev "lose now": the same sentinel shape, the actor's own side falls.
      if (controlled.includes(actor.side) && actions[next]?.skillId === INSTALOSE_SKILL) {
        next += 1;
        applyInstalose(state, actor);
        afterTurn(state, actor);
        continue;
      }
      // Dev "set 1 HP": same sentinel shape, but the wave stays alive at 1 HP
      // each so the player's very next real hit is the killing blow.
      if (controlled.includes(actor.side) && actions[next]?.skillId === SET_ENEMIES_1HP_SKILL) {
        next += 1;
        applySetOneHp(state, actor);
        afterTurn(state, actor);
        continue;
      }
      runTurn(state, actor, decide);
      afterTurn(state, actor);
    }
  } catch (err) {
    if (err instanceof Forfeited) return finish(input.seed, state, "lose");
    if (err instanceof NeedDecision) {
      // The decision ctx sees only living units; for RENDERING we expose ALL units
      // (dead = faded, every wave so far) split by side.
      const all = state.units.map(toView);
      const actorUnit = state.units.find((u) => u.id === err.ctx.actor.id)!;
      const turnOrder = projectTurns(state);
      return {
        status: "awaiting",
        turn: state.turn,
        actorId: err.ctx.actor.id,
        actorSide: err.ctx.actor.side,
        availableSkills: err.ctx.availableSkills,
        actorSkills: actorUnit.skills.map((s) => ({
          id: s.id, name: s.name, cooldown: s.cooldown, targetType: s.targetType,
          remaining: actorUnit.cooldowns[s.id] ?? 0,
        })),
        allies: all.filter((u) => u.side === "ally"),
        enemies: all.filter((u) => u.side === "enemy"),
        wave: state.wave,
        raisableIds: raisableAllies(state, err.ctx.actor.side).map((u) => u.id),
        lastWave: state.pendingWaves.length === 0,
        nextActorId: peekNextActor(state)?.id ?? null,
        turnOrder,
        turnRounds: projectRounds(state, actorUnit.id, turnOrder),
        round: state.round,
        nextMinigameRound: minigames === null ? null : nextMinigameRound(state.round),
        blessings: state.blessings.map((b) => ({ ...b })),
        damagePreview: damagePreview(state, actorUnit, err.ctx.availableSkills, opts.unranged),
        unrangedSkills: err.ctx.availableSkills
          .filter((s) => (s.damageMultiplier ?? 0) > 0 && opts.unranged?.(s.id))
          .map((s) => s.id),
        skillNames: usedSkillNames(state),
        log: state.log,
      };
    }
    throw err;
  }
}

/**
 * The action the auto policy (AI) would take for the current pending ally turn,
 * or `null` if the battle is already finished. Reuses the SAME `autoPolicy` the
 * engine runs for enemies / one-shot auto-resolve, so an auto-stepped battle is
 * byte-identical to a one-shot auto resolve. Server-authoritative — the client
 * cannot forge the AI's move; it just asks the server to take the AI's turn.
 */
export function autoActionForManual(
  input: BattleInput,
  actions: Action[],
  opts: ManualOpts | ArenaOpts = {},
): Action | null {
  const state = replay(input, actions, opts, "minigames" in opts ? opts.minigames : null);
  if (state.status !== "awaiting") return null;
  // The pending actor can be on EITHER side once both sides are controlled
  // (live PvP), so look through both lists rather than assuming an ally.
  const actor = [...state.allies, ...state.enemies].find((u) => u.id === state.actorId)!;
  // The awaiting state exposes ALL units (dead included, for rendering) split by
  // battle side. A DecisionContext wants only LIVING units, relative to the
  // ACTOR — which is the other way round when the actor is on the enemy side.
  const living = (us: UnitView[]) => us.filter((u) => u.alive);
  const mine = actor.side === "ally" ? state.allies : state.enemies;
  const theirs = actor.side === "ally" ? state.enemies : state.allies;
  return (opts.policy ?? autoPolicy)({
    turn: state.turn,
    actor,
    availableSkills: state.availableSkills,
    allies: living(mine),
    enemies: living(theirs),
    fallenAllies: mine.filter((u) => state.raisableIds.includes(u.id)),
  });
}
