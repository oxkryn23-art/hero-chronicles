<script module lang="ts">
  /**
   * The bottom HEROES bar, as `equipment/shared.js`'s `buildHeroesBar` drew
   * it (the Phaser version, removed 2026-09-30 with nothing left calling it): the heading, the stretched divider beside it, ten hero tiles and a
   * chevron on each side.
   *
   * The row's own geometry was SOLVED rather than eyeballed (HEROES_BAR's own
   * comment): the outer panel's inner edges are 54 and 1618, and with a 20px
   * gap between an arrow and its nearest tile that leaves 32px of margin on
   * both sides. Those numbers are imported, not restated.
   *
   * Paging is CLAMPED, not wrapped — the developer's own ask. The roster starts
   * at page 0 and stops at the last page; an out-of-range request re-clamps to
   * the boundary instead of circling round.
   *
   * `geometry` swaps HEROES_BAR for another bar of the same shape — My Guild's
   * DEFENSE TEAM tab draws a smaller copy of this bar inside its own panel.
   */
  import { GOLD, GOLD_HEX, HEROES_BAR, fsFromCap } from "../equipment/shared.js";
  import { frameSrc, tinted, KIT_BASE } from "./tint";
  import { frameUrl } from "./nineSlice";
  import { paintTick, stageResolutionOf } from "./stageContext.svelte";
  import Box from "./Box.svelte";
  import Label from "./Label.svelte";
  import HeroTile from "./HeroTile.svelte";

  /** divider.png's own slice: two fixed end-caps, a middle stretched sideways. */
  export const DIVIDER_INSET = { left: 80, top: 0, right: 80, bottom: 0 };
  export const DIVIDER_H = 24;
  /** The paging arrow. One texture; "previous" is it rotated 180°. */
  export const CHEVRON_SRC = `${KIT_BASE}/buttons/chevron_next.png`;

  /** Everything the bar is laid out from: HEROES_BAR, or a smaller copy of it. */
  export type HeroesBarGeometry = typeof HEROES_BAR;
</script>

<script lang="ts">
  interface BarHero {
    instanceId: string;
    name?: string | null;
    element?: string | null;
    portraitUrl?: string | null;
    level?: number | null;
  }

  let {
    heroes,
    selectedIndex,
    page = 0,
    /**
     * Lights a SET of tiles instead of one index — the DEFENSE tab, where the
     * same bar means "who is on the team" rather than "who am I looking at".
     */
    selectedIds = null,
    /** The tile's one corner dot. What it means is the caller's to decide. */
    dotFor = null,
    geometry = HEROES_BAR,
    /** The first tile's tutorial target; only the Heroes screen's own bar has one. */
    firstTut = "heroes-hero",
    /**
     * Which tiles are the tutorial's `heroes-hero-skill`: every hero that can
     * unlock its next spell now. Null: none (every bar but the Heroes screen's).
     */
    skillReady = null,
    onSelectHero,
    onPageChange,
  }: {
    heroes: readonly BarHero[];
    selectedIndex: number;
    page?: number;
    selectedIds?: readonly string[] | null;
    dotFor?: ((hero: BarHero) => boolean) | null;
    geometry?: HeroesBarGeometry;
    firstTut?: "heroes-hero" | null;
    skillReady?: ((hero: BarHero) => boolean) | null;
    onSelectHero: (index: number) => void;
    onPageChange: (page: number) => void;
  } = $props();

  const B = $derived(geometry);
  const resolution = stageResolutionOf();

  const pageCount = $derived(Math.max(1, Math.ceil(heroes.length / B.tileCount)));
  const shownPage = $derived(Math.max(0, Math.min(page, pageCount - 1)));
  const start = $derived(shownPage * B.tileCount);
  const slots = $derived(
    Array.from({ length: B.tileCount }, (_, i) => ({ i, hero: heroes[start + i] ?? null })),
  );

  const divider = $derived.by(() => {
    paintTick();
    return frameUrl(
      { src: frameSrc("divider"), tint: GOLD, w: B.dividerW, h: DIVIDER_H, inset: DIVIDER_INSET },
      resolution(),
    );
  });
  const chevron = $derived.by(() => {
    paintTick();
    return tinted(CHEVRON_SRC, GOLD);
  });
</script>

<Label
  x={B.headingX} y={B.headingY} text="HEROES" size={fsFromCap(B.headingCap)}
  family="cinzel" weight="700" spacing={3} color={GOLD_HEX} baseline="middle"
/>
{#if divider}
  <!-- Beside the heading, never above it: the developer asked for no line
       over the HEROES heading, only this one next to it. -->
  <img
    class="ui-heroesbar-divider" src={divider} alt=""
    style:left="{B.dividerX}px" style:top="{B.dividerY - DIVIDER_H / 2}px"
    style:width="{B.dividerW}px" style:height="{DIVIDER_H}px"
  />
{/if}

{#each slots as slot (slot.i)}
  {@const x = B.tileX + slot.i * B.spacing}
  {#if slot.hero}
    <HeroTile
      tut={[
        slot.i === 0 ? firstTut : null,
        skillReady ? { id: "heroes-hero-skill", ready: skillReady(slot.hero) } : null,
      ]}
      {x} y={B.tileY} size={B.tileSize} hero={slot.hero}
      selected={selectedIds
        ? selectedIds.includes(slot.hero.instanceId)
        : start + slot.i === selectedIndex}
      dot={dotFor ? dotFor(slot.hero) : false}
      label={slot.hero.name ?? "Hero"}
      level={slot.hero.level ?? null}
      onclick={() => onSelectHero(start + slot.i)}
    />
  {:else}
    <!-- An empty slot is a bare frame, never a hole: the row keeps its shape. -->
    <Box {x} y={B.tileY} w={B.tileSize} h={B.tileSize} frame="frame_slot" tint={GOLD} />
  {/if}
{/each}

{#each [
  { key: "prev", x: B.chevronPrevX, to: shownPage - 1, flip: true, label: "Previous heroes" },
  { key: "next", x: B.chevronX, to: shownPage + 1, flip: false, label: "More heroes" },
] as arrow (arrow.key)}
  <!-- One texture, the "previous" arrow being it rotated 180° — the
       developer's own ask; there was no way to page backward before. -->
  <button
    class="ui-heroesbar-arrow" aria-label={arrow.label}
    style:left="{arrow.x - B.chevronW / 2}px"
    style:top="{B.tileY + B.tileSize / 2 - (B.chevronW * 1.27) / 2}px"
    style:width="{B.chevronW}px" style:height="{B.chevronW * 1.27}px"
    onclick={() => onPageChange(arrow.to)}
  >
    {#if chevron}
      <img src={chevron} alt="" style:transform={arrow.flip ? "rotate(180deg)" : "none"} />
    {/if}
  </button>
{/each}

<style>
  .ui-heroesbar-divider { position: absolute; display: block; }
  .ui-heroesbar-arrow {
    position: absolute; pointer-events: auto;
    background: none; border: none; padding: 0; cursor: var(--cursor-pointer);
  }
  .ui-heroesbar-arrow img { display: block; width: 100%; height: 100%; object-fit: contain; }
</style>
