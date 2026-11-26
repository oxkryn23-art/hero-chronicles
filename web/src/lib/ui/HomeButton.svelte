<script lang="ts">
  /**
   * `equipment/shared.js`'s `buildHomeButton`: a gold frame_slot with
   * icon_home centred in it, at the kit's own fixed frame-to-icon ratio (so it
   * reads the same at any frame size). A house icon only ever points at the
   * village — a window opened over another window takes the back arrow
   * instead, which is what `BackButton` is for. It draws no Esc cap: outside
   * a fight no key is shown, while Esc still closes every window (the
   * developer, 2026-10-17 and 2026-10-29).
   */
  import { GOLD } from "../equipment/shared.js";
  import { KIT_BASE } from "./tint";
  import Box from "./Box.svelte";
  import type { TutTargetParam } from "../tutorial/targets";

  // icon_home.png's own frame-to-icon ratio, as first built in EquipmentScene
  // (frame_slot 58x58 + icon_home 34x34) — a RATIO, never a literal 34.
  const HOME_ICON_RATIO = 34 / 58;

  let {
    x,
    y,
    size,
    onclick,
    tut = null,
  }: { x: number; y: number; size: number; onclick: () => void; tut?: TutTargetParam } = $props();

  const icon = $derived(Math.round(size * HOME_ICON_RATIO));
</script>

<Box {x} {y} w={size} h={size} frame="frame_slot" tint={GOLD} onclick={() => onclick()} label="Back to the village" {tut}>
  <img
    src="{KIT_BASE}/icons_ui/icon_home.png"
    alt=""
    style:left="{size / 2 - icon / 2}px"
    style:top="{size / 2 - icon / 2}px"
    style:width="{icon}px"
    style:height="{icon}px"
  />
</Box>

<style>
  img { position: absolute; display: block; object-fit: contain; pointer-events: none; }
</style>
