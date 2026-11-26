<script lang="ts">
  /**
   * The PC Heroes window's page arrows (PcHeroes.svelte): the roster's, the
   * bag's and the PC Collection's are this one control, so they look and
   * behave alike (the developer, 2026-10-17: "arrows like Heroes"). Positioned
   * in design coordinates inside a ui/Stage; `count` draws "2 / 4" between
   * the arrows, and the bag draws none.
   */
  import type { Snippet } from "svelte";

  let {
    x,
    y,
    width = null,
    page,
    pages,
    count = true,
    label = "page",
    canPrev = null,
    canNext = null,
    end = false,
    onstep,
    children,
  }: {
    x: number;
    y: number;
    /** A row this wide, the arrows at its start; null: just the arrows. */
    width?: number | null;
    /** 0-based. */
    page: number;
    pages: number;
    count?: boolean;
    /** What a page is, for the arrows' names: "Previous {label}". */
    label?: string;
    /** Whether each arrow can step, when that is not a page count's answer (the bag scrolls by rows). */
    canPrev?: boolean | null;
    canNext?: boolean | null;
    /** In a row of `width`, the arrows at its end, whatever the count's width: the PC Heroes panels' headings. */
    end?: boolean;
    onstep: (dir: 1 | -1) => void;
    /** Whatever else the row carries after the arrows (the roster's Tab key). */
    children?: Snippet;
  } = $props();
</script>

<div class="pc-pager" style:left="{x}px" style:top="{y}px" style:width={width != null ? `${width}px` : undefined} style:justify-content={end ? "flex-end" : undefined}>
  <button aria-label="Previous {label}" disabled={!(canPrev ?? page > 0)} onclick={() => onstep(-1)}>&lsaquo;</button>
  {#if count}<span>{page + 1} / {Math.max(1, pages)}</span>{/if}
  <button aria-label="Next {label}" disabled={!(canNext ?? page < pages - 1)} onclick={() => onstep(1)}>&rsaquo;</button>
  {@render children?.()}
</div>

<style>
  .pc-pager { position: absolute; display: flex; align-items: center; gap: 12px; pointer-events: auto; font: 600 15px Manrope, sans-serif; color: #8c9cb6; }
  .pc-pager button { width: 38px; height: 34px; padding: 0; font: 700 22px/1 Manrope, sans-serif; color: #d6b06c; background: #04122a; border: 1px solid rgba(214, 176, 108, 0.55); border-radius: 6px; }
  :global(.pc-win) .pc-pager { font-size: 16px; }
  :global(.pc-win) .pc-pager button { border-radius: 0; background: var(--obsidian-fill); border-color: var(--ob-line2); }
  .pc-pager button:hover:not(:disabled) { border-color: #f5d696; color: #f5d696; }
</style>
