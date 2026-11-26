<script lang="ts">
  /**
   * A spell's icon, one look on every screen (the developer, 2026-11-01): a black
   * floor the file's own black lies on, the art blown up so that its lit square
   * is the tile (spellIconFit.ts), and the kit's one line on the tile's edge. No
   * colour on the edge: the caster's element as a light there (his pick E of
   * 2026-10-31) showed as a blue strip wherever the art left the edge black, on
   * Waflen's first spell.
   *
   * The icons are art on an opaque black square, so no blend is needed: their
   * black is the floor. spellIconCanvas.ts paints the art for a Phaser scene.
   *
   * Sized by its parent: it fills the box it is put in, and the host draws no
   * border or radius of its own (spellIconEdges.test.ts); a host's highlight
   * recolours the line (`--spell-line`). `dim`: not pressable now (a cooldown, a
   * blow still playing) - the art grey.
   *
   * The line is one whole screen pixel on all four sides, at any scale: an SVG
   * stroke that does not scale with the window (non-scaling-stroke) and is laid
   * on whole pixels (crispEdges), on the tile's edge. As a box-shadow inside a
   * scaled window it was one sharp pixel on two sides and two smeared ones on
   * the other two (the developer, 2026-11-02): Chrome snaps a box to the
   * window's own pixels before scaling it, never to the screen's. Half the
   * stroke lies outside the tile, over the edge's half-covered pixel, so the
   * host must not clip it (spellIconEdges.test.ts).
   *
   * `src` may be null - a spell with no icon of its own: the floor alone still
   * fills the opening (the developer, 2026-10-12: always filled, like an item
   * slot).
   */
  import { spellIconBox } from "./spellIconFit";

  let { src, dim = false }: { src: string | null; dim?: boolean } = $props();

  const box = $derived(src ? spellIconBox(src) : null);
</script>

<div class="sia" class:dim>
  <div class="floor">
    {#if src && box}<img class="art" {src} alt="" style:left="{box.left}%" style:top="{box.top}%" style:width="{box.size}%" style:height="{box.size}%" />{/if}
  </div>
  <svg class="line" aria-hidden="true"><rect x="0" y="0" width="100%" height="100%" vector-effect="non-scaling-stroke" shape-rendering="crispEdges" /></svg>
</div>

<style>
  .sia { position: absolute; inset: 0; container-type: size; }
  .floor { position: absolute; inset: 0; overflow: hidden; background: #000; }
  .art { position: absolute; display: block; max-width: none; }
  /* the kit's line (--obsidian-line, opaque so no art shows through it): one screen pixel, crisp, every side */
  .line { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
  .line rect { fill: none; stroke: var(--spell-line, var(--obsidian-line)); stroke-width: 1px; }
  .dim .art { filter: grayscale(0.85) brightness(0.65); }
</style>
