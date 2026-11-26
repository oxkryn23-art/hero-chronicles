<script lang="ts">
  /**
   * A list that scrolls, for the windows whose content can outgrow them —
   * Friends and Guild both have server caps far above what fits.
   *
   * In Phaser this needed a mask plus per-scene drag and wheel handling, which
   * is why no window in this kit ever had one and why Friends simply drew its
   * rows past the window's bottom edge. Here it is `overflow-y: auto`.
   *
   * THE SCROLLBAR. On this Chrome it is an overlay: it takes no layout width,
   * so nothing shifts when it appears, and it is invisible except during a
   * scroll (measured 2026-09-18 — the gutter is 0px and it never made it into
   * a screenshot). `scrollbar-color` is honoured and sets it to the kit's own
   * dim gold; `::-webkit-scrollbar` is ignored entirely, so drawing a custom
   * one is a dead end.
   *
   * Because that bar is invisible most of the time, the list says there is
   * more below by fading its bottom edge, and stops saying it at the end.
   */
  import type { Snippet } from "svelte";

  let {
    x,
    y,
    w,
    h,
    /** The fade at the far edge while there is more to scroll to. */
    fade = true,
    /** "y" scrolls down the list; "x" scrolls it sideways. */
    axis = "y",
    label = null,
    /** Told the scroll offset (design px along `axis`) at mount and on every scroll: a list that loads its rows as they come into view. */
    onscrolled = null,
    children,
  }: {
    x: number;
    y: number;
    w: number;
    h: number;
    fade?: boolean;
    axis?: "y" | "x";
    label?: string | null;
    onscrolled?: ((offset: number) => void) | null;
    children?: Snippet;
  } = $props();

  let el = $state<HTMLDivElement | null>(null);
  let more = $state(false);

  function measure() {
    if (!el) return;
    // A pixel of slack: fractional scroll positions never land exactly on the
    // end, and a fade that will not switch off is worse than no fade.
    more = axis === "x"
      ? el.scrollWidth - el.clientWidth - el.scrollLeft > 1
      : el.scrollHeight - el.clientHeight - el.scrollTop > 1;
    onscrolled?.(axis === "x" ? el.scrollLeft : el.scrollTop);
  }

  /** A sideways list takes the ordinary vertical wheel — see the header. */
  function wheel(e: WheelEvent) {
    if (axis !== "x" || !el || e.deltaY === 0 || e.shiftKey) return;
    e.preventDefault();
    el.scrollLeft += e.deltaY;
    measure();
  }

  $effect(() => {
    if (!el) return;
    measure();
    // Guarded: jsdom has no ResizeObserver, the same guard this project uses
    // elsewhere. Without it the fade simply never updates on a size change,
    // which is what the scroll handler already covers for the common case.
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    return () => ro.disconnect();
  });
</script>

<div
  class="ui-scrolllist"
  style:left="{x}px"
  style:top="{y}px"
  style:width="{w}px"
  style:height="{h}px"
  role={label ? "group" : undefined}
  aria-label={label ?? undefined}
>
  <div
    class="ui-scrolllist-view" class:ui-scrolllist-x={axis === "x"}
    bind:this={el} onscroll={measure} onwheel={wheel}
  >
    {@render children?.()}
  </div>
  {#if fade && more}
    <div class="ui-scrolllist-fade" class:ui-scrolllist-fade-x={axis === "x"}></div>
  {/if}
</div>

<style>
  .ui-scrolllist { position: absolute; overflow: hidden; }
  .ui-scrolllist-view {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    overflow-x: hidden;
    /* A Box passes clicks through unless it is a control, and this sits inside
       one — so the list has to take pointer input back to receive a wheel. */
    pointer-events: auto;
    /* The one lever the browser actually honours here. */
    scrollbar-width: thin;
    scrollbar-color: #6b5a3a rgba(255, 255, 255, 0.04);
  }
  .ui-scrolllist-x { overflow-x: auto; overflow-y: hidden; }
  /* Only ever a hint that there is more past the edge: it must not eat presses
     meant for the last row under it. */
  .ui-scrolllist-fade {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 44px;
    pointer-events: none;
    background: linear-gradient(to bottom, rgba(1, 10, 21, 0), rgba(1, 10, 21, 0.85));
  }
  .ui-scrolllist-fade-x {
    left: auto;
    top: 0;
    right: 0;
    bottom: 0;
    width: 44px;
    height: auto;
    background: linear-gradient(to right, rgba(1, 10, 21, 0), rgba(1, 10, 21, 0.85));
  }
</style>
