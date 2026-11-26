/**
 * The extra time a live PvP turn gets for the screen to catch up.
 *
 * The turn clock starts on the server the moment the previous action is
 * recorded. The player whose turn it now is cannot act at that moment: their
 * client learns of the action on its next poll, then plays it - the approach,
 * the swing, the hits, a death - with its input locked until the last beat
 * has played (Battle.svelte's `sequencePlaying` gate). All of that used to
 * come out of the player's 20 s.
 *
 * So the server adds an allowance to the turn's deadline, derived ONLY from
 * what it already knows: the events the action produced. Nothing the client
 * says counts - a client cannot ask for more time by claiming its animation
 * ran long. The allowance has a cap, so no log can stretch a turn without end.
 *
 * The beat lengths are measured, not guessed: a live ranked match between two
 * accounts, the time from the poll that delivered the opponent's action to the
 * moment the input unlocked, per beat kind. The grouping into beats is the
 * client's own: Battle.svelte's `toBeats` breaks a beat at every
 * `BEAT_BREAK` event, and a death belongs to the beat it happened in.
 */
import type { BattleEvent } from "../types/events";

export interface TurnAllowanceConfig {
  /** The battle speed the 1x beat lengths below are divided by (the client paces every beat by its speed). */
  atSpeed: number;
  /** The poll interval plus a round trip: how late, at worst, the client hears of the action. Not paced. */
  pollMs: number;
  /** The fight's opening: the entry screen and the first beats (`battle-start`). 1x ms. */
  startMs: number;
  /** One cast: approach, swing, hits, return (`skill-used`). 1x ms. */
  castMs: number;
  /** A beat in which at least one unit died: the death take and its fade. 1x ms, once per beat. */
  deathMs: number;
  /** One damage-over-time or regen tick shown at a turn's start (`effect-tick`). 1x ms. */
  tickMs: number;
  /** A stunned unit's skipped turn (`turn-skipped`). 1x ms. */
  skipMs: number;
  /** The most a turn can ever be extended by, whatever the log holds. */
  capMs: number;
}

/** Battle.svelte's BEAT_BREAK: the events that start a new beat on screen. */
const BEAT_BREAK: ReadonlySet<BattleEvent["type"]> = new Set([
  "skill-used", "turn-start", "turn-skipped", "wave-start", "battle-start", "battle-end",
]);

/**
 * The allowance, in ms, for a turn that starts after `events` - the log the
 * action that started it appended. Deterministic: the same events always give
 * the same number.
 */
export function turnAllowanceMs(events: readonly BattleEvent[], cfg: TurnAllowanceConfig): number {
  let anim = 0;
  let deathInBeat = false;
  for (const ev of events) {
    if (BEAT_BREAK.has(ev.type)) deathInBeat = false;
    switch (ev.type) {
      case "battle-start": anim += cfg.startMs; break;
      case "skill-used": anim += cfg.castMs; break;
      case "effect-tick": anim += cfg.tickMs; break;
      case "turn-skipped": anim += cfg.skipMs; break;
      case "unit-defeated":
        // an area attack kills several at once: their takes play together
        if (!deathInBeat) anim += cfg.deathMs;
        deathInBeat = true;
        break;
      default: break;
    }
  }
  const total = cfg.pollMs + anim / Math.max(1, cfg.atSpeed);
  return Math.round(Math.min(cfg.capMs, Math.max(0, total)));
}
