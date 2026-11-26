<script lang="ts">
  /** A framed part of a kit window, with its title centred on a line and its content placed relative to it. */
  import type { Snippet } from "svelte";
  import Box from "./Box.svelte";

  let {
    x, y, w, h,
    title = null,
    /** Beside the title, on the right: a count, a small control. */
    aside,
    children,
  }: {
    x: number; y: number; w: number; h: number;
    title?: string | null;
    aside?: Snippet;
    children?: Snippet;
  } = $props();
</script>

<Box {x} {y} {w} {h} frame="frame_rect" backdrop>
  {#if title}<div class="pc-panel-head">{title}</div>{/if}
  {#if aside}<div class="pc-panel-aside">{@render aside()}</div>{/if}
  {@render children?.()}
</Box>
