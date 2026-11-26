/**
 * BATTLE EVENT QUEUE — "which log entries are NEW since I last looked?"
 *
 * WHY THIS EXISTS
 * `Battle.svelte` renders declaratively from the current `battle` state: it can
 * see WHAT things are (hp, atb, effects) but never that something HAPPENED. Its
 * only backward glance is `lastHit`, which scans the log from the end and keeps
 * a single most-recent damage/heal/effect-tick — so "A just attacked B" has
 * nowhere to hook, and a movement/attack animation has nothing to fire on.
 *
 * `SpriteLab.svelte`'s live-battle loop already solved this with a two-line
 * incremental slice (`state.log.slice(logIdx)`), because it drives the engine
 * itself and knows exactly when the log grew. This module is that mechanism,
 * extracted so both renderers share ONE implementation.
 *
 * SCOPE: bookkeeping only. No animation, no timing, no throttling, no
 * knowledge of any event type's meaning. It answers one question and stops.
 *
 * GENERIC OVER THE EVENT TYPE on purpose — the two callers do not share one:
 *   - Battle.svelte uses api.ts's loose wire shape
 *     (`Record<string, unknown> & { type: string }`), because the log arrives
 *     as JSON from the server.
 *   - SpriteLab.svelte uses src/types/events.ts's precise engine union,
 *     because it runs the engine in-process.
 * Constraining to `{ type: string }` is enough for the queue's own job and lets
 * each caller keep its own, more useful type on the returned events.
 */

/** The least this queue needs to know about an event. */
export type QueueableEvent = { type: string };

export type BattleEventQueue<E extends QueueableEvent> = {
  /**
   * Hand it the CURRENT full log; get back only the entries appended since the
   * previous call. Safe to call on every render — an unchanged log returns [].
   */
  consume(log: readonly E[] | null | undefined): E[];
  /** Forget everything consumed so far (a new battle starts from zero). */
  reset(): void;
  /** How many entries have been consumed — for tests/diagnostics. */
  readonly consumed: number;
};

export function createEventQueue<E extends QueueableEvent>(): BattleEventQueue<E> {
  let idx = 0;

  return {
    consume(log) {
      if (!log) return [];
      // A SHORTER log than we have already consumed can only mean a different
      // battle (Play Again, a new dungeon run) whose log restarted from zero —
      // start over rather than returning nothing forever.
      //
      // Deliberately a LENGTH check, never object identity: Battle.svelte's log
      // arrives as fresh JSON on every server response, so `log[i] === previous`
      // is false even when the content is the same prefix. An identity check
      // would therefore re-emit the entire log on every single poll.
      if (idx > log.length) idx = 0;
      if (idx === log.length) return [];
      const fresh = log.slice(idx) as E[];
      idx = log.length;
      return fresh;
    },
    reset() {
      idx = 0;
    },
    get consumed() {
      return idx;
    },
  };
}
