<script lang="ts">
  /**
   * `equipment/shared.js`'s `buildBackButton`: a gold frame_slot with a
   * gold-tinted arrow_back centred in it, at the kit's own fixed frame-to-icon
   * ratio.
   *
   * A window opened OVER another window closes one level, not to the village —
   * so it takes this arrow, and `HomeButton`'s house is reserved for the
   * buttons that really do exit to the village.
   */
  import { GOLD } from "../equipment/shared.js";
  import { KIT_BASE, tinted } from "./tint";
  import { paintTick } from "./stageContext.svelte";
  import Box from "./Box.svelte";

  // arrow_back.png's own frame-to-icon ratio, as first built in this kit
  // (frame_slot 58x58 + arrow_back 32x32) — a RATIO, never a literal 32.
  const BACK_ICON_RATIO = 32 / 58;
  const SRC = `${KIT_BASE}/buttons/arrow_back.png`;

  let {
    x,
    y,
    size,
    label = "Back",
    onclick,
  }: {
    x: number;
    y: number;
    size: number;
    label?: string;
    onclick: () => void;
  } = $props();

  const icon = $derived(Math.round(size * BACK_ICON_RATIO));
  const src = $derived.by(() => {
    paintTick();
    return tinted(SRC, GOLD);
  });
</script>

<Box {x} {y} w={size} h={size} frame="frame_slot" tint={GOLD} onclick={() => onclick()} {label}>
  {#if src}
    <img
      {src} alt=""
      style:left="{size / 2 - icon / 2}px"
      style:top="{size / 2 - icon / 2}px"
      style:width="{icon}px"
      style:height="{icon}px"
    />
  {/if}
</Box>

<style>
  img { position: absolute; display: block; object-fit: contain; pointer-events: none; }
</style>
