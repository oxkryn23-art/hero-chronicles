<script lang="ts">
  /**
   * The opponent has gone (a reload, a closed tab, a lost connection): said
   * over the fight, with the server's countdown to the forfeit it settles if
   * they stay gone (`opponentForfeitInMs`, pvp.live.matchStaleMs) and the
   * turns the AI has taken for them, of the ones that end it sooner.
   *
   * The numbers are the SERVER's, only counted down here between polls; the
   * server decides when the match ends, never this text. Takes no press.
   */
  import { onMount } from "svelte";
  import { awayText, missedText } from "./turnClock";

  let { forfeitInMs, receivedAt, missed, maxMissed }: {
    /** The server's ms to the forfeit, as of `receivedAt`. */
    forfeitInMs: number;
    /** performance.now() when that number arrived. */
    receivedAt: number;
    missed: number;
    maxMissed: number;
  } = $props();

  let now = $state(performance.now());
  const left = $derived(Math.max(0, forfeitInMs - (now - receivedAt)));
  onMount(() => {
    const id = setInterval(() => (now = performance.now()), 250);
    return () => clearInterval(id);
  });
</script>

<div class="foe-away" role="status" aria-live="polite" data-testid="opponent-away">
  <b>{awayText(left)}</b>
  <span>{missedText(missed, maxMissed)}</span>
</div>

<style>
  /* Over the fight (.battle is fixed at z-index 60) and under its windows; in the
     PC box the box is its containing block (battlePort.css `contain`). */
  .foe-away {
    /* under the turn line and the players' strip (PcBattleHud .tl, .vs), never over them */
    position: fixed; left: 50%; top: 210px; transform: translateX(-50%); z-index: 62;
    display: flex; flex-direction: column; align-items: center; gap: 2px;
    padding: 8px 18px; pointer-events: none; white-space: nowrap; max-width: calc(100% - 32px);
    background: var(--ob-tip-solid, #0b1426); border: 1px solid var(--ob-line2, rgba(220, 232, 255, 0.42));
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.6);
    color: var(--ob-ink, #f1f4fa); text-align: center;
  }
  .foe-away b { font: 700 16px Cinzel, Georgia, serif; letter-spacing: 0.08em; color: #e8a33b; }
  .foe-away span { font: 600 13px Manrope, sans-serif; color: var(--ob-muted, #c3cddc); }
</style>
