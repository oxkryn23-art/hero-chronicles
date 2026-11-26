<script lang="ts">
  import AlertBadge from "../ui/AlertBadge.svelte";
  /**
   * The chat panel's third tab, beside VILLAGE and GUILD: the name of the
   * friend in the conversation, arrows to step to the other conversations
   * when there is more than one, and the alert badge while private messages
   * wait unread (ui/AlertBadge.svelte - never their number).
   *
   * One outlined pill holding the arrows, so the row stays the width the
   * panel has (its own design keeps every tab outlined, the active one only
   * brighter - World.svelte's `.chattabs button`, copied here because those
   * styles are scoped to World).
   */
  let {
    name,
    unread = 0,
    count = 1,
    on = false,
    onSelect,
    onStep,
  }: {
    name: string;
    /** Unread private messages, outside the conversation being read. */
    unread?: number;
    /** How many conversations there are; the arrows show from two. */
    count?: number;
    /** This tab is the open one. */
    on?: boolean;
    onSelect?: () => void;
    onStep?: (dir: -1 | 1) => void;
  } = $props();
</script>

<div class="dmtab" class:on>
  {#if count > 1}
    <button class="step" title="Previous conversation" aria-label="Previous conversation" onclick={() => onStep?.(-1)}>&#8249;</button>
  {/if}
  <button class="who" title="Messages with {name}" onclick={() => onSelect?.()}>
    <span class="nm">{name}</span>
  </button>
  {#if count > 1}
    <button class="step" title="Next conversation" aria-label="Next conversation" onclick={() => onStep?.(1)}>&#8250;</button>
  {/if}
  {#if unread > 0}<span class="dmbadge"><AlertBadge size="100%" label="Unread private messages" /></span>{/if}
</div>

<style>
  :global(html.pc) .dmtab { border-radius: 0; }
  .dmtab {
    position: relative; display: inline-flex; align-items: stretch; min-width: 0;
    border: 1px solid rgba(214, 176, 108, 0.4); border-radius: 7px;
  }
  .dmtab.on { border-color: rgba(232, 196, 118, 0.95); }
  button {
    font: 700 max(10px, calc(12 * var(--u))) Cinzel, serif; letter-spacing: 0.12em;
    text-transform: uppercase; background: transparent; border: none; color: #8b7a58;
    cursor: var(--cursor-pointer); padding: calc(7 * var(--u)) calc(12 * var(--u));
  }
  .dmtab.on button { color: #f2dda6; }
  .who { min-width: 0; display: flex; }
  /* A long name ends in an ellipsis; the tab never pushes the minimise button out. */
  .nm { max-width: calc(110 * var(--u)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .step {
    padding: 0 calc(7 * var(--u)); font-size: max(13px, calc(17 * var(--u))); line-height: 1;
    letter-spacing: 0; color: #d6b06c;
  }
  .step:hover { color: #f6e6c2; }
  /* The alert badge, on the tab's top right corner. */
  .dmbadge {
    position: absolute; top: calc(-6 * var(--u)); right: calc(-6 * var(--u));
    width: max(12px, calc(15 * var(--u))); height: max(12px, calc(15 * var(--u)));
    line-height: 0; pointer-events: none;
  }
</style>
