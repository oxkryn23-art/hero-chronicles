<script lang="ts">
  /**
   * The gear selector, in DOM. Replaces gearSelector.js.
   *
   * A PURE OVERLAY: it is drawn over the Equipment screen and nothing beneath
   * it moves. The hero render, the paperdoll and the roster keep their own
   * fixed coordinates whether this is open or not — the developer's own rule,
   * and the reason this panel is simply allowed to cover the paperdoll's right
   * column.
   *
   * Header: this ONE slot's comparison, never the hero's totals. Grid: four
   * columns of the bag, filtered to the slot and the hero's class, always at
   * least three rows so a near-empty bag still reads as a grid rather than a
   * ragged stub.
   *
   * A single click selects (and opens that piece's detail); a double click
   * equips it outright.
   */
  import {
    GOLD, GOLD_HEX, TEXT_UNIFIED, TEXT_DIM, DIFF_POSITIVE, DIFF_NEGATIVE,
    GEAR_SLOT_LABEL, fsFromCap,
  } from "./shared.js";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import ItemTile from "../ui/ItemTile.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import type { GearEntry } from "./heroEntries";
  import { gearFitsLevel } from "../../../../src/game/types";
  import {
    PANEL, STAT_ROWS, HEADER_STATS, HEADER_TITLE, GRID, BUTTONS,
    gridWidth, gridX, viewportH, buttonsX, PCT_STATS, DBL_CLICK_MS,
    gearContribution, candidateOf, contributionLabel, contributionDiff, statLabel, rowsNeeded,
  } from "./gearSelectorLayout";

  let {
    /** Named gearSlot, not slot: `slot` is reserved as a Svelte attribute and
     *  can only ever take a static value. */
    gearSlot,
    items,
    equippedGear,
    selectedGear,
    baseStats,
    heroLevel,
    atkLabel = null,
    onSelectTile,
    onEquipTile,
    onHoverTile,
    onLeaveTile,
    onConfirm,
    onAutoSelect,
  }: {
    gearSlot: string;
    items: readonly GearEntry[];
    equippedGear: GearEntry | null;
    selectedGear: GearEntry | null;
    baseStats: Record<string, number> | null;
    /** The hero's level: the tutorial points only at pieces they can wear.
     *  Required, not optional - without it that check cannot be made. */
    heroLevel: number;
    atkLabel?: string | null;
    onSelectTile: (gear: GearEntry) => void;
    onEquipTile: (gear: GearEntry) => void;
    onHoverTile: (gear: GearEntry, trigger: "hover" | "click") => void;
    onLeaveTile: (gear: GearEntry) => void;
    onConfirm: () => void;
    onAutoSelect: () => void;
  } = $props();

  /** GOLD_ACTIVE as CSS — the selected tile's ring. */
  const GOLD_ACTIVE_HEX = "#ffe9a8";

  const candidate = $derived(candidateOf(selectedGear, equippedGear));
  const currentStats = $derived(gearContribution(baseStats, equippedGear));
  const previewStats = $derived(candidate ? gearContribution(baseStats, candidate) : null);
  const rows = $derived(rowsNeeded(items.length));
  const tiles = $derived(
    Array.from({ length: rows * GRID.cols }, (_, i) => ({ i, gear: items[i] ?? null })),
  );
  /**
   * The tutorial's equip step leads tile -> CONFIRM -> Equip, and may only
   * ever lead to a piece the server will then put on this hero. Every tile is
   * a target, ready only when the hero can wear it: the bag is sorted by
   * required level HIGHEST first, so "tile 0" was a ring the tutorial's own
   * fight had dropped above level 1 whenever it dropped one, and the step
   * could not be finished.
   */
  const wearable = (g: GearEntry | null) => !!g && gearFitsLevel(g.requiredLevel, heroLevel);

  /**
   * Double-click is tracked here rather than per tile: every selection
   * re-renders the grid, and a timestamp living on a tile would not survive
   * that rebuild between the two clicks.
   */
  let lastClick: { id: string; at: number } | null = null;
  function pressTile(gear: GearEntry) {
    const now = Date.now();
    if (lastClick && lastClick.id === gear.id && now - lastClick.at < DBL_CLICK_MS) {
      lastClick = null;
      onEquipTile(gear);
      return;
    }
    lastClick = { id: gear.id, at: now };
    onSelectTile(gear);
    // A click's own detail stays open — unlike a hover's, which closes again
    // as soon as the pointer leaves.
    onHoverTile(gear, "click");
  }
</script>

<Box x={PANEL.x} y={PANEL.y} w={PANEL.w} h={PANEL.h} frame="frame_rect" backdrop>
  <Label
    x={PANEL.w / 2} y={HEADER_TITLE.y - PANEL.y}
    text="{(GEAR_SLOT_LABEL[gearSlot] ?? gearSlot).toUpperCase()} COMPARISON"
    size={fsFromCap(HEADER_TITLE.cap)} family="cinzel" weight="700" spacing={2}
    color={GOLD_HEX} align="center" baseline="middle"
  />

  {#if !currentStats}
    <!-- No baseStats at all: a plain X rather than fabricated zeroes. -->
    <Label
      x={HEADER_STATS.col1.labelX - PANEL.x} y={HEADER_STATS.startY - PANEL.y} text="X"
      size={30} family="cinzel" weight="700" color={TEXT_DIM}
    />
  {:else}
    {#each STAT_ROWS as row, r (r)}
      {#each [
        { key: row[0], col: HEADER_STATS.col1 },
        { key: row[1], col: HEADER_STATS.col2 },
      ] as cell (cell.key)}
        {@const y = HEADER_STATS.startY + r * HEADER_STATS.gap - PANEL.y}
        {@const pct = PCT_STATS.has(cell.key)}
        {@const current = currentStats[cell.key] ?? null}
        {@const diff = previewStats ? contributionDiff(current, previewStats[cell.key] ?? null, pct) : null}
        <Label
          x={cell.col.labelX - PANEL.x} y={y} text={statLabel(cell.key, atkLabel)}
          size={17} color={TEXT_UNIFIED} baseline="middle"
        />
        <Label
          x={cell.col.valueRightX - PANEL.x} y={y} text={contributionLabel(current, pct)}
          size={19} weight="700" color={current === null ? TEXT_DIM : TEXT_UNIFIED}
          align="right" baseline="middle"
        />
        {#if diff}
          <Label
            x={cell.col.diffRightX - PANEL.x} y={y} text={diff.text} size={17} weight="700"
            color={diff.positive ? DIFF_POSITIVE : DIFF_NEGATIVE}
            align="right" baseline="middle"
          />
        {/if}
      {/each}
    {/each}
  {/if}

  {#each [
    { key: "auto", x: buttonsX, label: "AUTO SELECT", run: onAutoSelect },
    { key: "confirm", x: buttonsX + BUTTONS.w + BUTTONS.gap, label: "CONFIRM", run: onConfirm },
  ] as action (action.key)}
    <Box
      x={action.x - PANEL.x} y={BUTTONS.y - PANEL.y} w={BUTTONS.w} h={BUTTONS.h}
      frame="frame_button" tint={GOLD} label={action.label} onclick={action.run}
      tut={action.key === "confirm" ? { id: "equip-confirm", ready: wearable(selectedGear) } : null}
    >
      <Label
        x={BUTTONS.w / 2} y={BUTTONS.h / 2} text={action.label} size={18} weight="700"
        spacing={1} color={GOLD_HEX} align="center" baseline="middle"
      />
    </Box>
  {/each}
</Box>

<!-- The grid scrolls, clipped to a viewport that stops short of the buttons,
     so a scrolled tile can never draw over them. -->
<ScrollList
  x={gridX - 6} y={GRID.startY - 6} w={gridWidth + 12} h={viewportH + 6}
  label="{GEAR_SLOT_LABEL[gearSlot] ?? gearSlot} in your bag"
>
  <div class="gs-grid" style:width="{gridWidth}px" style:padding="6px">
    {#each tiles as tile (tile.i)}
      {@const col = tile.i % GRID.cols}
      {@const row = Math.floor(tile.i / GRID.cols)}
      <div
        class="gs-cell"
        style:left="{col * GRID.spacing}px" style:top="{row * GRID.rowPitch}px"
        style:width="{GRID.size}px"
      >
        {#if tile.gear}
          {@const g = tile.gear}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            onpointerenter={() => onHoverTile(g, "hover")}
            onpointerleave={() => onLeaveTile(g)}
          >
            <ItemTile
              tut={{ id: "equip-gear-tile", ready: wearable(g) }}
              x={0} y={0} size={GRID.size} rarity={g.rarity}
              iconUrl={g.iconUrl}
              label="{g.rarity} {g.slot}"
              onclick={() => pressTile(g)}
            />
            {#if selectedGear && selectedGear.id === g.id}
              <!-- A separate ring INSIDE the tile, never touching a
                   neighbour's own border. -->
              <div
                class="gs-ring"
                style:left="4px" style:top="4px"
                style:width="{GRID.size - 8}px" style:height="{GRID.size - 8}px"
                style:border-color={GOLD_ACTIVE_HEX}
              ></div>
            {/if}
            <!-- The required level goes UNDER the tile: at full icon size the
                 item fills it and a caption on top would cover it. -->
            <div class="gs-caption" style:top="{GRID.size + 2}px" style:width="{GRID.size}px">
              Lv.{g.requiredLevel ?? 1}
            </div>
          </div>
        {:else}
          <!-- An empty tile is a bare frame, never hidden. -->
          <Box x={0} y={0} w={GRID.size} h={GRID.size} frame="frame_slot" tint={GOLD} />
        {/if}
      </div>
    {/each}
  </div>
</ScrollList>

<style>
  .gs-grid { position: relative; box-sizing: content-box; }
  .gs-cell { position: absolute; }
  .gs-ring {
    position: absolute; border: 3px solid; border-radius: 4px; pointer-events: none;
  }
  .gs-caption {
    position: absolute; text-align: center;
    font: 700 13px Manrope, sans-serif; color: #7c8698;
  }
</style>
