<script lang="ts">
  /** For pcKit.test.ts: the kit's parts, in a kit window or out of one. */
  import { TEXT_UNIFIED } from "../equipment/shared.js";
  import Box from "./Box.svelte";
  import Label from "./Label.svelte";
  import PcKitScope from "./PcKitScope.svelte";

  let { kit = false, tint = null }: { kit?: boolean; tint?: number | null } = $props();
</script>

{#snippet parts()}
  <Box x={0} y={0} w={100} h={100} frame="frame_rect" backdrop {tint}>
    <Label x={0} y={0} text="small" size={13} />
  </Box>
  <Box x={0} y={0} w={100} h={40} frame="frame_button" onclick={() => {}}>
    <Label x={0} y={0} text="word" size={18} color={TEXT_UNIFIED} />
    <Label x={0} y={20} text="dim" size={18} color="#123456" />
  </Box>
  <Label x={0} y={0} text="plain" size={18} color={TEXT_UNIFIED} />
{/snippet}

{#if kit}
  <PcKitScope>{@render parts()}</PcKitScope>
{:else}
  {@render parts()}
{/if}
