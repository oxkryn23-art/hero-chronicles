<script lang="ts">
  /**
   * One arrow of the minigame's "5 ARROWS", turned to its direction. It
   * replaced the triangle characters, two of which (right, left) are emoji
   * characters that a phone may draw as coloured emoji (2026-10-18): no emoji
   * anywhere in the game. Drawn in SVG until 2026-10-28, the painted gold arrow
   * since (ui/icons/arrow-key.png, the icon pack the developer approved, pointing
   * up). The card's hit/miss flash still colours it: the text colour is its
   * glow. The arrow is 66 % of its picture's height, hence the size up.
   */
  import { UI_ICON } from "../ui/uiIcons";

  let { dir, size }: { dir: "up" | "right" | "down" | "left"; size: number } = $props();
  const TURN = { up: 0, right: 90, down: 180, left: 270 } as const;
  const S = $derived(Math.round(size * 1.3));
</script>

<img class="ag" src={UI_ICON.arrowKey} width={S} height={S} alt="" aria-hidden="true" data-dir={dir}
  style:margin="{(size - S) / 2}px auto" style:transform="rotate({TURN[dir]}deg)" />

<style>
  .ag { display: block; filter: drop-shadow(0 0 3px currentColor); }
</style>
