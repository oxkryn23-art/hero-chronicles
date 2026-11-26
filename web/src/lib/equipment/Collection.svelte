<script lang="ts">
  /**
   * The COLLECTION window, in DOM. A modal over the HEROES screen, opened by
   * its COLLECTION tab and closed only by its own back arrow.
   *
   * ONE ENTRY PER HERO, not per copy. A collection answers "do you have this
   * hero", so owned duplicates dedupe down to the highest-level copy — see
   * collectionCatalog.
   *
   * WHAT IS MISSING. Every hero a scroll can return (SUMMON_POOL) is
   * collectible; each one of the page's element the player does not own is a
   * mystery tile - a "?" that says how many are missing, never which (the
   * developer, 2026-10-11). Owned heroes come first, then the mysteries, then
   * bare frames.
   *
   * NO LEVEL on a tile: the collection says only whether a hero is owned
   * (the developer, 2026-10-12).
   *
   * All eight elements have a page and a medallion (light and dark since
   * 2026-11-12), so "Collected X / Y" counts every collectible hero: a hero the
   * player cannot browse to would be a Y they could never close.
   */
  import { GOLD, TEXT_UNIFIED, HERO_BLOCK, DESIGN_W, DESIGN_H, fsFromCap } from "./shared.js";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import HeroTile from "../ui/HeroTile.svelte";
  import { warmHeroAvatars, barAvatarSpecs } from "../ui/heroAvatar";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import BackButton from "../ui/BackButton.svelte";
  import type { HeroEntry } from "./heroEntries";
  import { elementIcon } from "./equipmentAssets";
  import {
    COLLECTION_WINDOW as W, COLLECTION_HEADER as H, COLLECTION_BACK as B,
    COLLECTION_FILTER as F, COLLECTION_GRID as G,
    collectionCatalog, collectionForElement, collectibleByElement,
    missingInElement, collectionTotals,
  } from "./heroesLayout";
  import { SUMMON_POOL, DEFAULT_CONFIG } from "../../../../src/game/config";

  const collectible = collectibleByElement(SUMMON_POOL, DEFAULT_CONFIG.heroes);

  let {
    heroes,
    onOpenHero,
    onClose,
  }: {
    heroes: readonly HeroEntry[];
    onOpenHero: (hero: HeroEntry, owned: boolean) => void;
    onClose: () => void;
  } = $props();

  let element = $state("fire");

  const catalog = $derived(collectionCatalog(heroes));
  const page = $derived(collectionForElement(catalog, element));
  const missing = $derived(missingInElement(catalog, element, collectible));
  const totals = $derived(collectionTotals(catalog, collectible));
  // The avatars on the page shown. Its own warm, not the bar's: Heroes paints
  // only the bar page in view, so a hero further down the roster had no
  // avatar here and drew an empty frame (2026-10-02, Frostbo on a big account).
  $effect(() => {
    const shown = page.slice(0, G.rows * G.cols);
    void warmHeroAvatars(barAvatarSpecs(shown, 0, shown.length || 1, G.size), bumpPaint);
  });

  /** Title, count, filter row and grid all share one left edge, centred on the
   *  GRID's own footprint — the widest block in the window. */
  const gridWidth = (G.cols - 1) * G.spacing + G.size;
  const contentX = W.x + (W.w - gridWidth) / 2;
  const cells = Array.from({ length: G.rows * G.cols }, (_, i) => i);
</script>

<!-- Its own layer. The scrim is transparent on purpose: the developer asked for
     the grey veil to go, because it read as a fake scene behind the window.
     The layer still blocks every press from reaching the tabs underneath. -->
<Stage panel={{ x: 0, y: 0, w: DESIGN_W, h: DESIGN_H }} scrim="transparent">
  <Box x={W.x} y={W.y} w={W.w} h={W.h} frame="frame_rect" backdrop>
    <!-- Centred in the WHOLE window, unlike everything else here, and sized
         exactly like the hero's own name on the screen behind it. -->
    <Label
      x={W.w / 2} y={H.titleY - W.y} text="COLLECTION"
      size={fsFromCap(HERO_BLOCK.nameCap)} family="cinzel" weight="700" spacing={2}
      color="#d6b06c" align="center" baseline="middle"
    />
    <Label
      x={contentX - W.x} y={H.countY - W.y}
      text="Collected {totals.owned} / {totals.total}" size={17}
      color={TEXT_UNIFIED} baseline="middle"
    />
    <BackButton
      x={B.x - W.x} y={B.y - W.y} size={B.size}
      label="Back to heroes" onclick={onClose}
    />
  </Box>

  <!-- The element medallions are already circular with transparent corners,
       so they sit loose rather than boxed in a frame. Selected = the icon
       itself a touch larger; there is no frame left to recolour. An element
       with no medallion would show its name instead (none since 2026-11-12). -->
  {#each F.order as el, i (el)}
    {@const icon = elementIcon(el)}
    <button
      class="col-filter" aria-label="{el} heroes" aria-pressed={element === el}
      style:left="{contentX + i * F.spacing}px" style:top="{F.y}px"
      style:width="{F.size}px" style:height="{F.size}px"
      onclick={() => (element = el)}
    >
      {#if icon}
        <img
          src={icon} alt=""
          style:width="{F.size - 8}px" style:height="{F.size - 8}px"
          style:transform="scale({element === el ? 1.12 : 1})"
        />
      {:else}
        <span class="col-filter-name" class:on={element === el}>{el.toUpperCase()}</span>
      {/if}
    </button>
  {/each}

  {#each cells as i (i)}
    {@const hero = page[i]}
    {@const x = contentX + (i % G.cols) * G.spacing}
    {@const y = G.y + Math.floor(i / G.cols) * G.spacing}
    {#if hero}
      <!-- Collection's own look: an 8px inset, no element aura, no level. -->
      <HeroTile
        {x} {y} size={G.size} {hero} inset={8} aura={false}
        label="{hero.name} details" onclick={() => onOpenHero(hero, true)}
      />
    {:else if i < page.length + missing}
      <!-- A hero of this element the player has not found yet: how many,
           never which. -->
      <Box {x} {y} w={G.size} h={G.size} frame="frame_slot" tint={GOLD}>
        <div class="col-mystery" aria-label="Undiscovered hero">?</div>
      </Box>
    {:else}
      <!-- Nothing left to find on this page: a bare empty frame, the same
           treatment the roster's own filler slots use. -->
      <Box {x} {y} w={G.size} h={G.size} frame="frame_slot" tint={GOLD} />
    {/if}
  {/each}
</Stage>

<style>
  .col-filter {
    position: absolute; pointer-events: auto;
    background: none; border: none; padding: 0; cursor: var(--cursor-pointer);
    display: flex; align-items: center; justify-content: center;
  }
  .col-filter img { display: block; object-fit: contain; }
  .col-filter-name {
    font: 700 15px Cinzel, Georgia, serif; letter-spacing: 1px; color: #cfc6b0;
  }
  .col-filter-name.on { color: #ffffff; text-shadow: 0 0 8px rgba(242, 221, 166, 0.6); }
  /* The mystery: a dim hollow inside the frame and a smoky gold "?" that
     breathes slowly, so a missing hero reads as hidden, not as an empty slot. */
  .col-mystery {
    position: absolute; inset: 14%;
    display: flex; align-items: center; justify-content: center;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(70, 52, 110, 0.38) 0%, rgba(20, 14, 30, 0.2) 55%, transparent 72%);
    font-family: Cinzel, serif; font-weight: 700; font-size: 58px; line-height: 1;
    color: #b8955a;
    text-shadow: 0 0 10px rgba(150, 120, 230, 0.55), 0 2px 3px rgba(0, 0, 0, 0.85);
    animation: col-mystery-breathe 3.2s ease-in-out infinite;
    pointer-events: none;
  }
  @keyframes col-mystery-breathe {
    0%, 100% { opacity: 0.62; }
    50% { opacity: 0.95; }
  }
</style>
