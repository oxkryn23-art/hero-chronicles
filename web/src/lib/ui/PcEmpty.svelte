<script lang="ts">
  /** Nothing to show yet, in a kit window: a heading and a line, centred in the box it is given. */
  let {
    x, y, w, h,
    title = null,
    text,
  }: { x: number; y: number; w: number; h: number; title?: string | null; text: string } = $props();
</script>

<div class="pc-empty" style:left="{x}px" style:top="{y}px" style:width="{w}px" style:height="{h}px">
  {#if title}<b>{title}</b>{/if}
  <span>{text}</span>
</div>
