<script lang="ts">
  /** For itemTileFill.test.ts: an item tile in a kit window or out of one. */
  import ItemTile from "./ItemTile.svelte";
  import PcKitScope from "./PcKitScope.svelte";

  let { kit = false, rarity, size }: { kit?: boolean; rarity: string; size: number } = $props();
</script>

{#if kit}
  <PcKitScope><ItemTile x={0} y={0} {size} {rarity} /></PcKitScope>
{:else}
  <ItemTile x={0} y={0} {size} {rarity} />
{/if}
