<script lang="ts">
  /**
   * The window's four corners: filigree on the double line, the mock's own drawing (kit.js `corner`).
   * Each corner's class is its OWN (`pc-wc-*`), never a bare `tl` / `bl`: those are other things' names
   * - the fight's turn line `.tl`, which pcKit.css blurs behind in the PC box, and index.html's boot
   * splash `.bl` (size containment, its own `--u`). Under those names the top-left corner of a fight's
   * skill card was a blurred square over its title's first letter, and every window's bottom-left
   * corner was drawn 0 px wide (2026-11-10).
   */
  const CORNERS = ["pc-wc-tl", "pc-wc-tr", "pc-wc-bl", "pc-wc-br"] as const;
</script>

{#each CORNERS as c (c)}
  <svg class="pc-win-corner {c}" viewBox="0 0 96 96" fill="none" stroke="currentColor" stroke-linecap="round" aria-hidden="true">
    <path d="M3 93V16Q3 3 16 3h77" stroke-width="2.4" />
    <path d="M9 93V22Q9 9 22 9h71" stroke-width=".9" />
    <path d="M9 44c13 1 21-6 18-16-2-7-11-6-11 0 0 4 4 5 6 3" stroke-width="1.5" />
    <path d="M44 9c1 13-6 21-16 18-7-2-6-11 0-11 4 0 5 4 3 6" stroke-width="1.5" />
    <path d="M27 27c9 2 16 9 18 18M9 62c7-1 11-5 12-11M62 9c-1 7-5 11-11 12" stroke-width="1.1" />
    <path d="M15 15l5-1-1 5z" fill="currentColor" stroke="none" />
  </svg>
{/each}
