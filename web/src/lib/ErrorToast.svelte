<script lang="ts" module>
  /** How long a notice stays: long enough to read two short sentences. */
  export const NOTICE_MS = 5000;
  /** With a press offered, a little longer to reach it. */
  export const NOTICE_ACTION_MS = 8000;
</script>

<script lang="ts">
  // The one place a failed action is shown to the player - App.svelte's
  // `error`, which every action and data load in the game sets, a fight's
  // refusals included (the fight's own red line was a second look for the
  // same thing until 2026-11-11). Its words come from lib/playerError.ts:
  // a short sentence, never a code, an id or "HTTP 502".
  //
  // FIXED, ABOVE EVERY SCREEN, TOP CENTRE. Under the village it once pushed
  // the world down; under an overlay screen it was painted beneath it.
  // z-index 1200 clears every game layer (the Adventure map's 900) and the
  // dev tools' 1000. Top centre is the PC bar's empty middle and the phone
  // HUD's: it covers no control (measured over every kind of notice).
  //
  // GOES BY ITSELF after NOTICE_MS (longer with a press to offer), held while
  // the pointer is on it; its X closes it at once. A new failure - App sets a
  // new notice object - starts the clock again.
  //
  // THE KIT'S LOOK: the solid tooltip glass (--ob-tip-solid, a notice is read
  // over a live scene) with the pale line, a failure's red only as the accent
  // bar on its left. A press it offers (REFILL, SHOP) is the cure
  // one press away, never a retry: retrying is
  // the player's own tap again.
  import type { PlayerNotice } from "./playerError";

  let {
    notice,
    onDismiss,
    onAction,
  }: {
    notice: PlayerNotice;
    onDismiss: () => void;
    onAction?: (to: NonNullable<PlayerNotice["action"]>["to"]) => void;
  } = $props();

  let held = $state(false);
  $effect(() => {
    const ms = notice.action ? NOTICE_ACTION_MS : NOTICE_MS;
    if (held) return;
    const t = setTimeout(onDismiss, ms);
    return () => clearTimeout(t);
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="errortoast"
  role="alert"
  onpointerenter={() => (held = true)}
  onpointerleave={() => (held = false)}
>
  <span class="errortext">{notice.text}</span>
  {#if notice.action && onAction}
    <button
      class="erroraction"
      type="button"
      onclick={() => {
        const to = notice.action!.to;
        onDismiss();
        onAction(to);
      }}>{notice.action.label}</button>
  {/if}
  <button class="errorclose" type="button" aria-label="Dismiss" onclick={onDismiss}><img src="/ui/nelychbo2/close-x2.png" alt="" /></button>
</div>

<style>
  .errortoast {
    position: fixed;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 1200;
    display: flex;
    align-items: center;
    gap: 12px;
    box-sizing: border-box;
    width: max-content;
    max-width: min(560px, calc(100vw - 32px));
    min-height: 46px;
    border-radius: 0;
    padding: 8px 8px 8px 18px;
    background: var(--ob-tip-solid, linear-gradient(180deg, #0e182c, #081020));
    border: 1px solid var(--ob-line2, rgba(220, 232, 255, 0.42));
    border-left: 4px solid #e0564c;
    color: var(--ob-ink, #f1f4fa);
    font-family: Manrope, sans-serif;
    font-size: 15px;
    font-weight: 600;
    line-height: 1.35;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
    animation: errorin 0.16s ease-out;
  }
  @keyframes errorin { from { opacity: 0; translate: 0 -6px; } to { opacity: 1; translate: 0 0; } }
  .errortext {
    overflow-wrap: anywhere;
  }
  .erroraction {
    flex: none;
    height: 30px;
    padding: 0 14px;
    border-radius: 0;
    border: 1px solid var(--ob-head, #f0d595);
    background: rgba(240, 213, 149, 0.12);
    color: var(--ob-title, #fbefd2);
    font-family: inherit;
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.06em;
    cursor: var(--cursor-pointer);
  }
  .erroraction:hover {
    background: rgba(240, 213, 149, 0.24);
  }
  .errorclose {
    flex: none;
    width: 30px;
    height: 30px;
    padding: 0;
    border-radius: 0;
    border: 1px solid var(--ob-line2, rgba(220, 232, 255, 0.42));
    background: var(--ob-close-bg, rgba(0, 0, 0, 0.3));
    cursor: var(--cursor-pointer);
  }
  .errorclose:hover {
    background: var(--ob-hover, rgba(220, 232, 255, 0.12));
  }
  /* the kit's close mark (ui/nelychbo2/close-x2.png, 129 x 110) in place of
     the text "×" */
  .errorclose img { display: block; width: 16px; height: auto; margin: auto; pointer-events: none; }
  /* The phone's stage is the 1920 x 1080 page scaled to the screen: at 15 px
     the sentence read at about 7 px. Twice the size there, as the stage's
     other overlays are (lib/landscapeStage.css, the lock tooltip in app.css). */
  :global(html.ls-stage) .errortoast {
    top: 20px;
    /* wider and it reaches the profile plaque on the left (measured 2026-11-11) */
    max-width: 900px;
    min-height: 88px;
    gap: 22px;
    padding: 14px 14px 14px 32px;
    border-left-width: 8px;
    font-size: 30px;
  }
  :global(html.ls-stage) .erroraction { height: 60px; padding: 0 28px; font-size: 26px; }
  :global(html.ls-stage) .errorclose { width: 60px; height: 60px; }
  :global(html.ls-stage) .errorclose img { width: 30px; }
</style>
