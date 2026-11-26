<script lang="ts">
  /**
   * A key label for the battle's PC HUD (combat/PcBattleHud.svelte): a small
   * key cap beside the control the key presses. Only a fight shows its keys -
   * outside one no key is drawn, while every shortcut still works (the
   * developer, 2026-10-29; keyCapsOnlyInBattle.test.ts). Renders NOTHING off the PC layout -
   * not hidden by CSS but absent - so the phone's page and the old desktop
   * layout carry no extra element at all.
   *
   * The cap presses down while its key is held (`heldKey`, kept by App);
   * `corner` pins it to a corner of its positioned parent instead of flowing
   * inline.
   */
  import { pcLayout } from "../pcLayout";
  import { heldKey } from "../hotkeys";

  let {
    k,
    corner = null,
  }: {
    /** The key as drawn: "H", "Esc", "Space". */
    k: string;
    corner?: "tr" | "br" | "bl" | "tl" | null;
  } = $props();
</script>

{#if $pcLayout}
  <kbd class="kbd" class:wide={k.length > 1} class:down={$heldKey === k} data-corner={corner ?? undefined} aria-hidden="true">{k}</kbd>
{/if}

<style>
  .kbd {
    display: inline-flex; align-items: center; justify-content: center;
    min-width: 22px; height: 22px; padding: 0 6px; box-sizing: border-box;
    font: 700 11px/1 Manrope, sans-serif; letter-spacing: 0; text-transform: none;
    color: #ffe2a0;
    background: linear-gradient(180deg, #1d2f50, #0b1730);
    border: 1px solid rgba(214, 176, 108, 0.55); border-bottom-width: 3px; border-radius: 5px;
    pointer-events: none; white-space: nowrap;
    transition: transform 0.08s, border-bottom-width 0.08s;
  }
  .kbd.wide { min-width: 34px; }
  .kbd.down { transform: translateY(2px); border-bottom-width: 1px; }
  .kbd[data-corner] { position: absolute; z-index: 2; }
  .kbd[data-corner="tr"] { top: 4px; right: 4px; }
  .kbd[data-corner="br"] { bottom: 4px; right: 4px; }
  .kbd[data-corner="bl"] { bottom: 4px; left: 4px; }
  .kbd[data-corner="tl"] { top: 4px; left: 4px; }
</style>
