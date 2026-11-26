<script lang="ts">
  /**
   * A player's portrait or a guild's emblem, inside the kit's gold slot frame
   * with the frame visible (the UI kit's rule: 2D portraits sit INSIDE a
   * painted square, never edge-to-edge).
   *
   * A portrait is inset to where the frame's printed line begins, rounded to
   * that line's arc and cover-fitted - Profile's own avatar treatment. An
   * emblem is a transparent crest, so it is contain-fitted with room around
   * it instead of being cropped.
   *
   * The caller warms `frame_slot` in its tint at `size` (its own paint()), as
   * for every other box it draws, and hands in the kit's frame numbers (GOLD,
   * FRAME_FILL_INSET, FRAME_FILL_RADIUS from equipment/shared.js).
   */
  import Box from "../ui/Box.svelte";

  let {
    x,
    y,
    size,
    src,
    kind = "portrait",
    tint,
    inset,
    radius,
  }: {
    x: number;
    y: number;
    size: number;
    src: string;
    kind?: "portrait" | "emblem";
    /** The frame's tint, and where its printed line begins and how it rounds. */
    tint: number;
    inset: number;
    radius: number;
  } = $props();

  /** An emblem's breathing room inside the line, as a share of the tile. */
  const EMBLEM_PAD = 0.09;
  const pad = $derived(kind === "emblem" ? Math.round(size * EMBLEM_PAD) : inset);
</script>

<Box {x} {y} w={size} h={size} frame="frame_slot" {tint}>
  <div
    class="sp-pic"
    class:sp-emblem={kind === "emblem"}
    style:left="{pad}px" style:top="{pad}px"
    style:width="{size - pad * 2}px" style:height="{size - pad * 2}px"
    style:border-radius={kind === "portrait" ? `${radius}px` : null}
  >
    <img {src} alt="" draggable="false" />
  </div>
</Box>

<style>
  .sp-pic { position: absolute; overflow: hidden; pointer-events: none; }
  .sp-pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .sp-emblem img { object-fit: contain; }
</style>
