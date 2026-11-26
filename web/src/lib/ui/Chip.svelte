<script lang="ts">
  /**
   * `equipment/shared.js`'s `buildChip`: a frame_button with an icon and a
   * label centred together as ONE group (not icon-left / text-right — that is
   * the currency pill's own different layout). Same 8px gap, same defaults.
   */
  import { GOLD, TEXT_UNIFIED } from "../equipment/shared.js";
  import Box from "./Box.svelte";

  let {
    x,
    y,
    w,
    h,
    text,
    iconUrl = null,
    iconSize = 14,
    fontSize = 15,
    bold = true,
    color = TEXT_UNIFIED,
    tint = GOLD,
    onclick = null,
    disabled = false,
    /** Why it cannot be pressed right now (Box `lock`, lockHint.ts). */
    lock = null,
    label = null,
    tut = null,
  }: {
    x: number;
    y: number;
    w: number;
    h: number;
    text: string;
    iconUrl?: string | null;
    iconSize?: number;
    fontSize?: number;
    bold?: boolean;
    color?: string;
    tint?: number;
    onclick?: ((e: MouseEvent) => void) | null;
    disabled?: boolean;
    lock?: import("./lockHint").LockParam;
    label?: string | null;
    /** Tutorial target id, passed straight through to the frame (Box). */
    tut?: import("../tutorial/targets").TutTargetParam;
  } = $props();
</script>

<Box {x} {y} {w} {h} frame="frame_button" {tint} {onclick} {disabled} {lock} label={label ?? text} {tut}>
  <div class="ui-chiprow" style:font-size="{fontSize}px" style:font-weight={bold ? 700 : 500} style:color>
    {#if iconUrl}
      <img src={iconUrl} alt="" style:width="{iconSize}px" style:height="{iconSize}px" />
    {/if}
    <span>{text}</span>
  </div>
</Box>

<style>
  .ui-chiprow {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-family: Manrope, sans-serif;
    letter-spacing: 1px;
    /* `pre`, not `nowrap`: a label can carry run-on spaces as its own spacing
       (the REFRESH button reads "REFRESH 5 / 5   50"), and HTML would collapse
       them where the canvas drew them. */
    white-space: pre;
    pointer-events: none;
    will-change: opacity; /* grayscale antialiasing, as on the canvas */
  }
  .ui-chiprow img { display: block; object-fit: contain; }
</style>
