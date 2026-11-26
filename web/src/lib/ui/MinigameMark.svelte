<script lang="ts">
  /**
   * The Arena's minigame mark: a gold hourglass - every minigame is a test
   * against its clock. It replaced the lightning emoji of the PC turn order's
   * marker (2026-10-18: no emoji anywhere in the game); drawn in SVG until
   * 2026-10-28, the painted one since (ui/icons/hourglass.png, the icon pack
   * the developer approved). The hourglass fills 66 % of its picture's
   * height, so the picture is drawn a size up to stand as tall as the drawn
   * one did.
   */
  import { UI_ICON } from "./uiIcons";

  let { size = 26 }: { size?: number } = $props();
  const S = $derived(Math.round(size * 1.3));
</script>

<img class="mgm" src={UI_ICON.hourglass} width={S} height={S} alt="" aria-hidden="true" data-testid="mg-icon"
  style:margin="{(size - S) / 2}px" />

<style>
  .mgm { display: block; filter: drop-shadow(0 0 3px rgba(245, 214, 150, 0.55)); }
</style>
