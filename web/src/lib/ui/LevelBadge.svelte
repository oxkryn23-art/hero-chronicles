<script lang="ts">
  /**
   * The hero's LEVEL on its tile, bottom-right inside the frame (levelBadge.ts):
   * a small gold "LV" before the white number. Laid over the whole tile.
   */
  import { FRAME_LINE, levelFontPx, levelCapPx } from "./levelBadge";

  let {
    level,
    /** The tile's edge, px. */
    size,
    dim = false,
  }: {
    level: number;
    size: number;
    dim?: boolean;
  } = $props();

  /** Inside the frame's line, clear of its rounded corner. */
  const inset = $derived(Math.round(FRAME_LINE + 3 + size * 0.03));
</script>

<div
  class="lvt" class:dim
  style:--fs="{levelFontPx(size)}px" style:--cap="{levelCapPx(size)}px" style:--in="{inset}px"
>
  <span class="lvt-text"><span class="lvt-cap">LV</span><span>{level}</span></span>
</div>

<style>
  .lvt { position: absolute; inset: 0; pointer-events: none; z-index: 1; }
  .lvt.dim { opacity: 0.55; }
  .lvt-text {
    position: absolute; right: var(--in); bottom: calc(var(--in) - var(--fs) * 0.12);
    display: flex; align-items: baseline; white-space: nowrap;
    font: 800 var(--fs) / 1 Manrope, sans-serif; color: #ffffff;
    font-variant-numeric: tabular-nums; letter-spacing: 0.01em;
    -webkit-text-stroke: calc(var(--fs) * 0.2) #05070b; paint-order: stroke fill;
    text-shadow: 0 calc(var(--fs) * 0.06) calc(var(--fs) * 0.14) rgba(0, 0, 0, 0.75);
  }
  .lvt-cap {
    margin-right: calc(var(--fs) * 0.14);
    font: 700 var(--cap) / 1 Cinzel, Georgia, serif; color: #ffd36b;
    letter-spacing: 0.06em;
    -webkit-text-stroke: calc(var(--cap) * 0.24) #05070b;
  }
</style>
