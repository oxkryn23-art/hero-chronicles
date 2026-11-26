<script lang="ts">
  /**
   * The Upgrade building's two tabs, ENHANCE and RARITY: big words side by
   * side, each one a control, the active one in the kit's active gold over a
   * gold rule, the other dimmed (the developer, 2026-10-12: "smarter and more
   * readable"). Picked from three variants - framed plaques, a segmented bar
   * and these words: the
   * plaques' active and idle frames read alike, the bar's active half was the
   * darker one.
   */
  import { TEXT_DIM, GOLD_HEX } from "../equipment/shared.js";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import { TABS, TAB_LIST, type Tab } from "./upgradeLayout";

  /** TabRow's own active gold, so an active tab reads the same in every window. */
  const ACTIVE_TEXT = "#f5d696";

  let {
    active,
    onSelect,
  }: {
    active: Tab;
    onSelect: (tab: Tab) => void;
  } = $props();
</script>

{#each TAB_LIST as t, i (t.key)}
  {@const on = t.key === active}
  {@const tx = TABS.x + i * (TABS.w + TABS.gap)}
  <Box x={tx} y={TABS.y} w={TABS.w} h={TABS.h} label={t.label} onclick={() => onSelect(t.key)}>
    <Label x={TABS.w / 2} y={TABS.h / 2 - 4} text={t.label} size={40} family="cinzel" weight="700" spacing={3}
      color={on ? ACTIVE_TEXT : TEXT_DIM} align="center" baseline="middle" />
  </Box>
  {#if on}
    <div class="up-tab-rule" data-tab={t.key} style:left="{tx + 30}px" style:top="{TABS.y + TABS.h - 6}px"
      style:width="{TABS.w - 60}px" style:background={GOLD_HEX}></div>
  {/if}
{/each}
<div class="up-tab-divider" style:left="{TABS.x + TABS.w + TABS.gap / 2 - 1}px" style:top="{TABS.y + 14}px"
  style:height="{TABS.h - 28}px"></div>

<style>
  .up-tab-rule { position: absolute; height: 4px; border-radius: 2px; pointer-events: none; }
  .up-tab-divider { position: absolute; width: 2px; background: #6b5a3a; pointer-events: none; }
</style>
