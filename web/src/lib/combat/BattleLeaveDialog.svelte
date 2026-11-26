<script lang="ts">
  /**
   * A press beside a fight in the box (battlePort.ts) that would leave it: the side
   * menu, the Village row. The fight goes on behind it, and no key reaches it while
   * this is up. The tutorial's fight cannot be left: only a line, and OK.
   */
  import { DEFAULT_CONFIG } from "../../../../src/game/config";

  let { kind, pvp, onYes, onNo }: {
    /** "tutorial": nothing to choose. */
    kind: "forfeit" | "tutorial";
    /** An Arena fight: the forfeit is a loss, not a share of the rewards. */
    pvp: boolean;
    onYes: () => void;
    onNo: () => void;
  } = $props();

  const share = Math.round(DEFAULT_CONFIG.forfeitShare.goldFrac * 100);

  function keys(e: KeyboardEvent) {
    // A typed key belongs to the chat, whose box stays live: the fight's keys are what must not get through.
    e.stopPropagation();
    if (e.key === "Escape") onNo();
  }
</script>

<svelte:window onkeydowncapture={keys} />

<div class="leaveveil" data-modal>
  <div class="leavebox pc-win-frame" role="alertdialog" aria-modal="true" aria-labelledby="leave-title">
    {#if kind === "tutorial"}
      <h2 id="leave-title">Not yet</h2>
      <p>You can't leave this fight during the tutorial. Finish it first.</p>
      <div class="row"><button class="ob" onclick={onNo}>OK</button></div>
    {:else}
      <h2 id="leave-title">Forfeit this battle?</h2>
      <p>{pvp ? "You lose this match." : `You keep ${share}% of a win's rewards.`}</p>
      <div class="row">
        <button class="ob" onclick={onYes}>Yes</button>
        <button onclick={onNo}>No</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .leaveveil { position: fixed; inset: 0; z-index: 610; display: flex; align-items: center; justify-content: center; background: rgba(3, 6, 14, 0.5); font-family: Manrope, sans-serif; }
  .leavebox { width: 440px; box-sizing: border-box; padding: 26px 30px; text-align: center; --u: 0.6; position: relative; }
  h2 { margin: 0; font: 700 24px Cinzel, serif; color: var(--ob-title); }
  p { margin: 12px 0 20px; font-size: 15px; line-height: 1.4; color: #e9e3d4; }
  .row { display: flex; justify-content: center; gap: 14px; }
  button { min-width: 130px; height: 44px; font: 700 16px Cinzel, serif; color: #cfd6e2; background: var(--ob-slot); border: 1px solid var(--ob-line2); border-radius: 0; cursor: var(--cursor-pointer); }
  button:hover { color: var(--gold-hi); border-color: var(--obsidian-line); }
  button.ob { color: var(--obsidian-ink); background: var(--obsidian-fill); border-color: var(--obsidian-line); }
</style>
