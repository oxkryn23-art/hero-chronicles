/**
 * In-memory store of active manual battles. A session holds only the immutable
 * `input` (teams + seed) and the list of recorded player `actions`; the live
 * state is always derived by replaying via `resolveManual`. Submitting an action
 * validates it against the current awaiting context before appending.
 */

import { randomUUID } from "node:crypto";
import {
  autoActionForManual,
  FORFEIT_SKILL,
  INSTAKILL_SKILL,
  resolveManual,
  SET_ENEMIES_1HP_SKILL,
  type ManualOutcome,
} from "../engine/manual";
import type { Action, BattleInput } from "../types/io";
import { skillNameIn, unitNameIn } from "../game/displayNames";

interface BattleSession {
  id: string;
  input: BattleInput;
  actions: Action[];
  /**
   * Dev-only one-shot flag (see `armForceCrit`): when true, the NEXT real
   * action submitted through `submit()` is folded into a `forceCrit: true`
   * action before it's recorded, then the flag clears itself. Never trusted
   * from the client directly — only this env-gated dev path can set it.
   */
  forceCritArmed: boolean;
}

export class SubmitError extends Error {
  constructor(
    readonly code: "BATTLE_OVER" | "SKILL_UNAVAILABLE" | "INVALID_TARGET" | "NOT_FOUND",
    message: string,
  ) {
    super(message);
  }
}

export class BattleSessions {
  private readonly sessions = new Map<string, BattleSession>();

  /**
   * Create a battle and return its id + initial state. The caller may supply the
   * id (so an outer coordinator can own it as an idempotency key); otherwise one
   * is generated.
   */
  create(input: BattleInput, id: string = randomUUID()): { id: string; state: ManualOutcome } {
    this.sessions.set(id, { id, input, actions: [], forceCritArmed: false });
    return { id, state: resolveManual(input, []) };
  }

  /**
   * Forget a battle. The `input` here is the single biggest thing this process
   * holds per battle (3,399 B of a 3,961 B session, measured), and it is the
   * SAME OBJECT the idempotency store's start record points at — so dropping
   * one without the other frees nothing. `ManualBattles.sweep` is what drops
   * them together; nothing else should call this.
   */
  forget(id: string): boolean {
    return this.sessions.delete(id);
  }

  /** How many battles are held — for the sweep's own accounting. */
  size(): number {
    return this.sessions.size;
  }

  /** Current state of a battle (replayed from its recorded actions). */
  state(id: string): ManualOutcome {
    const session = this.require(id);
    return resolveManual(session.input, session.actions);
  }

  /** Validate + record an action, returning the advanced state. */
  submit(id: string, action: Action): ManualOutcome {
    const session = this.require(id);
    const current = resolveManual(session.input, session.actions);

    if (current.status !== "awaiting") {
      throw new SubmitError("BATTLE_OVER", "battle is already finished");
    }
    if (!current.availableSkills.some((s) => s.id === action.skillId)) {
      throw new SubmitError("SKILL_UNAVAILABLE", `skill ${skillNameIn(session.input, action.skillId)} is not available`);
    }
    const validTargets = [...current.allies, ...current.enemies].map((u) => u.id);
    if (!validTargets.includes(action.targetId)) {
      throw new SubmitError("INVALID_TARGET", `invalid target ${unitNameIn([...current.allies, ...current.enemies], action.targetId)}`);
    }

    // Record the player's INTENT only: which skill, on whom. `Action` also
    // carries `power` and `forceCrit`, which the engine obeys - they are for
    // the server's own use, and a request body that sets them used to be
    // stored as-is, so one POST with a huge `power` won any PvE battle.
    const recorded: Action = { skillId: action.skillId, targetId: action.targetId };
    // Fold in a pending dev force-crit arm — one-shot, cleared the moment it's
    // consumed by a real, validated action (see `armForceCrit`).
    if (session.forceCritArmed) {
      recorded.forceCrit = true;
      session.forceCritArmed = false;
    }

    session.actions.push(recorded);
    return resolveManual(session.input, session.actions);
  }

  /**
   * The player gives the fight up: the forfeit sentinel ends it as a loss on
   * their turn (engine/manual.ts FORFEIT_SKILL). Like the dev sentinels it
   * bypasses `submit`'s validation, which refuses it as a skill; unlike them
   * it is a player's route. Throws if the battle is already finished.
   */
  forfeit(id: string): ManualOutcome {
    const session = this.require(id);
    if (resolveManual(session.input, session.actions).status !== "awaiting") {
      throw new SubmitError("BATTLE_OVER", "battle is already finished");
    }
    session.actions.push({ skillId: FORFEIT_SKILL, targetId: "*" });
    return resolveManual(session.input, session.actions);
  }

  /**
   * Dev-only: record the instakill sentinel to wipe the current enemy wave. It
   * deliberately BYPASSES `submit`'s skill/target validation (the sentinel is not
   * a real skill), so it can only be reached via the env-gated dev route — never
   * a normal `/actions` call. Throws if the battle is already finished.
   */
  cheatKill(id: string): ManualOutcome {
    const session = this.require(id);
    if (resolveManual(session.input, session.actions).status !== "awaiting") {
      throw new SubmitError("BATTLE_OVER", "battle is already finished");
    }
    session.actions.push({ skillId: INSTAKILL_SKILL, targetId: "*" });
    return resolveManual(session.input, session.actions);
  }

  /**
   * Dev-only: record the "set enemies to 1 HP" sentinel, same bypass/gating
   * as `cheatKill`. Consumes a turn (mirrors instakill) so it never
   * desynchronizes ATB — see `applySetOneHp` in the engine.
   */
  cheatSetOneHp(id: string): ManualOutcome {
    const session = this.require(id);
    if (resolveManual(session.input, session.actions).status !== "awaiting") {
      throw new SubmitError("BATTLE_OVER", "battle is already finished");
    }
    session.actions.push({ skillId: SET_ENEMIES_1HP_SKILL, targetId: "*" });
    return resolveManual(session.input, session.actions);
  }

  /**
   * Dev-only: arm a one-shot force-crit flag. It records NO action by itself
   * (the state is returned unchanged) — it only marks the session so the
   * NEXT real action the player submits through `submit()` is guaranteed to
   * crit. This keeps damage computation entirely server-side and inside the
   * normal validated `submit()` path, per the "no client-trusted side
   * channel" rule — the client just picks its real skill/target as usual.
   */
  armForceCrit(id: string): ManualOutcome {
    const session = this.require(id);
    const current = resolveManual(session.input, session.actions);
    if (current.status !== "awaiting") {
      throw new SubmitError("BATTLE_OVER", "battle is already finished");
    }
    session.forceCritArmed = true;
    return current;
  }

  /** The AI's action for the current pending turn (null if the battle is over). */
  autoAction(id: string): Action | null {
    const session = this.require(id);
    return autoActionForManual(session.input, session.actions);
  }

  private require(id: string): BattleSession {
    const session = this.sessions.get(id);
    if (!session) throw new SubmitError("NOT_FOUND", `battle ${id} not found`);
    return session;
  }
}
