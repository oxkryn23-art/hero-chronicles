<script lang="ts">
  /**
   * A tab's alert badge, placed by its CENTRE (TabRow): the one alert badge
   * (ui/AlertBadge.svelte, the developer, 2026-11-09), drawn ONLY when
   * something waits behind the tab. `count` is how much does - the badge
   * never shows it; zero draws nothing.
   */
  import AlertBadge from "./AlertBadge.svelte";

  const RADIUS = 8;

  let { x, y, count, label = "Something to do here" }: { x: number; y: number; count: number; label?: string } = $props();
</script>

{#if count > 0}
  <AlertBadge
    class="ui-badge" size={RADIUS * 2} {label}
    style="position: absolute; left: {x - RADIUS}px; top: {y - RADIUS}px;"
  />
{/if}
