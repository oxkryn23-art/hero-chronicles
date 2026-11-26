<script lang="ts">
  /**
   * The row of frame_button tabs the Phaser kit's own `buildTabRow` drew
   * (social/socialShared.js, deleted 2026-09-18): spaced width + 12 apart — the project-wide glued-frame rule, a real gap so no
   * tab's printed line ever touches its neighbour's. The active tab is
   * retinted, and a tab may carry the shared notification badge at its own
   * top-right corner.
   */
  import { GOLD, TEXT_SECONDARY } from "../equipment/shared.js";
  import Box from "./Box.svelte";
  import Label from "./Label.svelte";
  import Badge from "./Badge.svelte";

  /** The developer's own literal palette for this batch. */
  const ACTIVE_GOLD = 0xf5d696;
  const ACTIVE_GOLD_TEXT = "#f5d696";
  /** The glued-frame rule: never less than a real 12px gap. */
  const GAP = 12;

  let {
    x,
    y,
    tabW,
    tabH,
    tabs,
    activeKey,
    onSelect,
  }: {
    x: number;
    y: number;
    tabW: number;
    tabH: number;
    tabs: readonly { key: string; label: string; badge?: number }[];
    activeKey: string;
    onSelect: (key: string) => void;
  } = $props();
</script>

{#each tabs as tab, i (tab.key)}
  {@const tx = x + i * (tabW + GAP)}
  {@const active = activeKey === tab.key}
  <Box
    x={tx} y={y} w={tabW} h={tabH} frame="frame_button"
    tint={active ? ACTIVE_GOLD : GOLD}
    label={tab.label}
    onclick={() => onSelect(tab.key)}
  >
    <Label
      x={tabW / 2} y={tabH / 2} text={tab.label}
      size={15} family="cinzel" weight="700" spacing={1}
      color={active ? ACTIVE_GOLD_TEXT : TEXT_SECONDARY}
      align="center" baseline="middle"
    />
  </Box>
  <Badge x={tx + tabW - 8} y={y - 2} count={tab.badge ?? 0} />
{/each}
