<script lang="ts">
  /**
   * The ONE item slot, as `equipment/shared.js`'s `buildItemTile` draws it: the
   * gold frame_slot, the rarity glow over its interior, and the item's icon on
   * top. `item` may be null for an empty slot — the frame alone.
   *
   * The glow is the SAME painter the Phaser kit uses (`rarityGlow.ts`), which
   * already produces a canvas; here it becomes an image instead of a texture.
   * Nothing about it was reimplemented.
   *
   * In a PC kit window the frame is a CSS line on the tile's edge (ui/pcKit.ts),
   * so the glow fills the tile up to that line, as it fills the printed frame's
   * interior everywhere else (the developer, 2026-11-01: no empty rim).
   */
  import { GOLD, ITEM_ICON_SIZE, GEAR_TILE_SIZE } from "../equipment/shared.js";
  import Box from "./Box.svelte";
  import type { TutTargetParam } from "../tutorial/targets";
  import { glowUrl } from "./glow";
  import { paintTick } from "./stageContext.svelte";
  import { rarityOutline } from "../rarityGlow";
  import { inPcKit } from "./pcKit";

  const kit = inPcKit();

  let {
    x,
    y,
    size,
    /** A gear piece's rarity, or "neutral" for anything without one. */
    rarity = null,
    iconUrl = null,
    frameTint = GOLD,
    iconSize = null,
    iconOffsetY = 0,
    onclick = null,
    tut = null,
    label = null,
  }: {
    x: number;
    y: number;
    size: number;
    rarity?: string | null;
    iconUrl?: string | null;
    frameTint?: number;
    iconSize?: number | null;
    iconOffsetY?: number;
    onclick?: ((e: MouseEvent) => void) | null;
    tut?: TutTargetParam;
    label?: string | null;
  } = $props();

  const icon = $derived(iconSize ?? Math.round((size * ITEM_ICON_SIZE) / GEAR_TILE_SIZE));
  // The glow keeps its shards off the icon it sits under (glow.ts).
  const glow = $derived.by(() => (
    paintTick(),
    rarity ? glowUrl(rarity, size, iconUrl ? { iconUrl, iconSize: icon, offsetY: iconOffsetY } : null, kit) : ""
  ));
  // A gear piece's rarity hairline, always on (rarityGlow.ts); none for "neutral".
  const outline = $derived(rarityOutline(rarity));
</script>

<Box {x} {y} w={size} h={size} frame="frame_slot" tint={frameTint} {onclick} {label} {tut}>
  {#if glow}
    <!-- Under the frame: the glow fills the slot's interior, the printed line
         sits on top of it, exactly as the Phaser draw order has it. -->
    <img class="ui-glow" class:ui-glow-kit={kit} src={glow} alt="" style:width="{size}px" style:height="{size}px" />
  {/if}
  {#if iconUrl}
    <img
      class="ui-icon"
      decoding="async"
      src={iconUrl}
      alt=""
      style:left="{size / 2 - icon / 2}px"
      style:top="{size / 2 - icon / 2 + iconOffsetY}px"
      style:width="{icon}px"
      style:height="{icon}px"
      style:filter={outline}
    />
  {/if}
</Box>

<style>
  .ui-glow { position: absolute; left: 0; top: 0; display: block; pointer-events: none; }
  /* The kit's line is drawn under the tile's children, 1 px on its edge: the glow stops at it. */
  .ui-glow-kit { clip-path: inset(1px); }
  .ui-icon { position: absolute; display: block; object-fit: contain; pointer-events: none; }
</style>
