<script lang="ts">
  /**
   * The padlock: the painted one (ui/icons/padlock.png, the icon pack the
   * developer approved on 2026-10-28), as tall as the shape it replaced - the
   * kit's drawn lock, a 24x20 body under an 8px shackle. `equipment/shared.js`'s
   * `drawPadlock` draws the same picture in the Phaser scenes.
   *
   * Until 2026-10-28 each caller tinted the drawn lock (`color`); the painted
   * one is silver and keeps its own colours everywhere.
   */
  import { UI_ICON, PADLOCK_BOX } from "./uiIcons";

  let {
    /** The lock's centre, in the parent's own coordinates. */
    cx,
    cy,
    scale = 1,
    opacity = 1,
  }: { cx: number; cy: number; scale?: number; opacity?: number } = $props();

  const S = $derived(PADLOCK_BOX * scale);
</script>

<img
  class="ui-padlock"
  src={UI_ICON.padlock}
  alt=""
  aria-hidden="true"
  style:left="{cx - S / 2}px"
  style:top="{cy - S / 2}px"
  style:width="{S}px"
  style:height="{S}px"
  style:opacity
/>

<style>
  .ui-padlock { position: absolute; display: block; pointer-events: none; }
</style>
