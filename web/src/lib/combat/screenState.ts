/**
 * What each unit's HP bar, ATB bar, effect pills and death show while the
 * beat queue plays a response.
 *
 * `battle` is the server's state AFTER the whole response, so anything read
 * straight off it changed the moment the response landed - before the blow
 * that caused it, its number and the target's reaction, and on auto several
 * turns ahead. Since 2026-10-05 the screen keeps its own state instead:
 *
 * - once every beat has played (`settled`) it is the server's state exactly
 *   (`settledScreen`), and every reader reads the server directly;
 * - while the queue plays, only what the queue has SHOWN changes it
 *   (`withEvents`, from Battle.svelte's applyEvents - the one place a hit, a
 *   tick, a heal, an effect or a death lands): an HP event's `remainingHp`, an
 *   effect when the event that gave it or took it lands, an ally's death with
 *   the blow that killed it, a revive (`unit-revived`) with the cast that
 *   raised it;
 * - an ATB bar empties when its unit's turn has played (`withTurnPlayed`).
 *   The log carries no ATB values, so the bars that fill during a response
 *   reach the server's values when it has played, not before;
 * - every effect's TURNS LEFT (2026-10-07, the number in its pill's corner):
 *   set to the effect's duration when it is applied or renewed, one less at
 *   each start of its holder's turn (`withTurnStarted` - the engine's
 *   tickDurations runs there), gone when it expires. The server's state does
 *   not carry them, so they are the screen's alone, kept when it settles.
 *
 * A unit the screen knows nothing of yet - every unit at a battle's start, a
 * new wave's enemies - stands where the engine starts it: full HP, no
 * effects, alive, an empty gauge.
 *
 * Presentation only: the values come straight from the battle log the engine
 * already produced and from the server's own state.
 */

type LogEvent = { type: string } & Record<string, unknown>;

/** What the screen has shown so far, for one battle. */
export interface ScreenState {
  battleId: string | null;
  /** unit id -> the HP of the last HP event shown for it. */
  hp: Readonly<Record<string, number>>;
  /** unit id -> its effects, in the order they were applied. */
  effects: Readonly<Record<string, readonly string[]>>;
  /** unit ids shown dead. */
  dead: Readonly<Record<string, true>>;
  /** unit id -> its ATB gauge. */
  atb: Readonly<Record<string, number>>;
  /** unit id -> effect -> the turns it has left. */
  turns: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /**
   * unit ids whose raising (`unit-revived`) the screen has shown, for the
   * battle - kept when the screen settles, as the turns are: a raised unit
   * stays in the formation of the wave it was raised into, dead again or not
   * (Battle.svelte enemiesForRender).
   */
  raised: Readonly<Record<string, true>>;
}

export const NO_SCREEN: ScreenState = { battleId: null, hp: {}, effects: {}, dead: {}, atb: {}, turns: {}, raised: {} };

type ServerUnit = { id: string; hp: number; maxHp: number; alive: boolean; effects?: readonly string[]; atb?: number };

/**
 * The screen once every beat has played: the server's state, unit by unit -
 * and the turns left the screen counted (`was`), for the effects still on.
 */
export function settledScreen(battleId: string | null, units: readonly ServerUnit[], was: ScreenState = NO_SCREEN): ScreenState {
  const hp: Record<string, number> = {};
  const effects: Record<string, readonly string[]> = {};
  const dead: Record<string, true> = {};
  const atb: Record<string, number> = {};
  const turns: Record<string, Record<string, number>> = {};
  const counted = was.battleId === battleId ? was.turns : {};
  const raised = was.battleId === battleId ? was.raised : {};
  for (const u of units) {
    hp[u.id] = u.hp;
    effects[u.id] = [...(u.effects ?? [])];
    if (!u.alive) dead[u.id] = true;
    atb[u.id] = u.atb ?? 0;
    for (const f of u.effects ?? []) {
      const n = counted[u.id]?.[f];
      if (n !== undefined) (turns[u.id] ??= {})[f] = n;
    }
  }
  return { battleId, hp, effects, dead, atb, turns, raised };
}

const of = (screen: ScreenState, battleId: string | null): ScreenState =>
  screen.battleId === battleId ? screen : { ...NO_SCREEN, battleId };

/** `screen` after `evs` were shown. */
export function withEvents(screen: ScreenState, battleId: string | null, evs: readonly LogEvent[]): ScreenState {
  const base = of(screen, battleId);
  let hp: Record<string, number> | null = null;
  let effects: Record<string, readonly string[]> | null = null;
  let dead: Record<string, true> | null = null;
  let turns: Record<string, Readonly<Record<string, number>>> | null = null;
  let raised: Record<string, true> | null = null;
  const setTurns = (id: string, f: string, n: number | null) => {
    const t = (turns ??= { ...base.turns });
    const mine = { ...(t[id] ?? {}) };
    if (n === null) delete mine[f];
    else mine[f] = n;
    t[id] = mine;
  };
  for (const e of evs) {
    const id = String(e.targetId ?? e.unitId);
    if ((e.type === "damage" || e.type === "heal" || e.type === "effect-tick") && typeof e.remainingHp === "number") {
      (hp ??= { ...base.hp })[id] = e.remainingHp;
    } else if (e.type === "effect-applied") {
      // No stacking (src/engine/effects.ts): a renewed effect keeps its place.
      const now = (effects ?? base.effects)[id] ?? [];
      if (!now.includes(String(e.effect))) (effects ??= { ...base.effects })[id] = [...now, String(e.effect)];
      // applied or renewed: its whole duration again
      if (typeof e.duration === "number") setTurns(id, String(e.effect), e.duration);
    } else if (e.type === "effect-expired") {
      const now = (effects ?? base.effects)[id] ?? [];
      if (now.includes(String(e.effect))) (effects ??= { ...base.effects })[id] = now.filter((f) => f !== String(e.effect));
      setTurns(id, String(e.effect), null);
    } else if (e.type === "unit-defeated") {
      (dead ??= { ...base.dead })[id] = true;
    } else if (e.type === "unit-revived") {
      // a revive (the lich, ENGINE_VERSION 13): standing again, its new HP,
      // no effects and so no turns counted for them
      const d = (dead ??= { ...base.dead });
      delete d[id];
      if (typeof e.hp === "number") (hp ??= { ...base.hp })[id] = e.hp;
      (effects ??= { ...base.effects })[id] = [];
      const t = (turns ??= { ...base.turns });
      delete t[id];
      (raised ??= { ...base.raised })[id] = true;
    }
  }
  if (!hp && !effects && !dead && !turns && !raised && base === screen) return screen;
  return { ...base, ...(hp ? { hp } : {}), ...(effects ? { effects } : {}), ...(dead ? { dead } : {}), ...(turns ? { turns } : {}), ...(raised ? { raised } : {}) };
}

/**
 * `screen` as `unitId`'s turn starts: each of its effects has a turn less
 * (the engine's tickDurations, at the start of the holder's turn). One that
 * reaches 0 is gone with its effect-expired event, a beat later.
 */
export function withTurnStarted(screen: ScreenState, battleId: string | null, unitId: string): ScreenState {
  const base = of(screen, battleId);
  const mine = base.turns[unitId];
  if (!mine) return base;
  const less: Record<string, number> = {};
  for (const [f, n] of Object.entries(mine)) less[f] = Math.max(0, n - 1);
  return { ...base, turns: { ...base.turns, [unitId]: less } };
}

/** The turns one effect has left as its pill shows them, or null when the screen has not counted it. */
export function shownTurns(u: { id: string }, effect: string, screen: ScreenState, battleId: string | null): number | null {
  if (screen.battleId !== battleId) return null;
  const n = screen.turns[u.id]?.[effect];
  // 0 only for the moment between its holder's turn starting and its expiry
  return n === undefined ? null : Math.max(1, n);
}

/** `screen` after `unitId`'s turn has played: its gauge is spent. */
export function withTurnPlayed(screen: ScreenState, battleId: string | null, unitId: string): ScreenState {
  const base = of(screen, battleId);
  return { ...base, atb: { ...base.atb, [unitId]: 0 } };
}

type Unit = { id: string; hp: number; maxHp: number; alive: boolean; effects?: readonly string[]; atb?: number };
const known = (screen: ScreenState, battleId: string | null) => screen.battleId === battleId;

/** The HP one unit's bar shows. */
export function shownHp(u: Unit, screen: ScreenState, battleId: string | null, settled: boolean): number {
  if (settled) return u.hp;
  return (known(screen, battleId) ? screen.hp[u.id] : undefined) ?? u.maxHp;
}

/** The effect pills one unit shows. */
export function shownEffects(u: Unit, screen: ScreenState, battleId: string | null, settled: boolean): readonly string[] {
  if (settled) return u.effects ?? [];
  return (known(screen, battleId) ? screen.effects[u.id] : undefined) ?? [];
}

/** Whether the screen has shown `u`'s raising - always, once the beats have played (the server raised it, then). */
export function shownRaised(u: { id: string }, screen: ScreenState, battleId: string | null, settled: boolean): boolean {
  return settled || (screen.battleId === battleId && screen.raised[u.id] === true);
}

/** Whether one unit is shown dead. */
export function shownDeadOnScreen(u: Unit, screen: ScreenState, battleId: string | null, settled: boolean): boolean {
  if (settled) return !u.alive;
  return known(screen, battleId) && screen.dead[u.id] === true;
}

/** One unit's ATB gauge as the screen shows it. */
export function shownAtb(u: Unit, screen: ScreenState, battleId: string | null, settled: boolean): number {
  if (settled) return u.atb ?? 0;
  return (known(screen, battleId) ? screen.atb[u.id] : undefined) ?? 0;
}
