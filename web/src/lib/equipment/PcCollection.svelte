<script lang="ts">
  /**
   * The COLLECTION window of the PC layout (pcLayout.ts), opened by the PC
   * Heroes window's COLLECTION tab. The same collection as Collection.svelte
   * - one entry per hero, the mystery tiles, all eight element pages, no
   * level on a tile (see its header for why) - drawn the PC Heroes way: a
   * smaller window over the Heroes window, the roster's tiles and its page
   * arrows (the developer, 2026-10-17: the old grid did not fit its frame).
   *
   * It is a dialog over the Heroes window (Stage `modal`): Esc and a press
   * outside it close it and leave Heroes open, and its back arrow does too.
   */
  import { GOLD, TEXT_UNIFIED, GOLD_HEX, fsFromCap } from "./shared.js";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import HeroTile from "../ui/HeroTile.svelte";
  import BackButton from "../ui/BackButton.svelte";
  import PcPager from "./PcPager.svelte";
  import { warmHeroAvatars, barAvatarSpecs } from "../ui/heroAvatar";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { PC_WINDOW_INSETS } from "../pcLayout";
  import PcWindow from "../ui/PcWindow.svelte";
  import type { HeroEntry } from "./heroEntries";
  import { elementIcon } from "./equipmentAssets";
  import {
    COLLECTION_FILTER as F, collectionCatalog, collectionForElement, collectibleByElement,
    missingInElement, collectionTotals,
  } from "./heroesLayout";
  import { PCC_WINDOW as W, PCC, pccTile, pccPages } from "./pcHeroesLayout";
  import { SUMMON_POOL, DEFAULT_CONFIG } from "../../../../src/game/config";

  const collectible = collectibleByElement(SUMMON_POOL, DEFAULT_CONFIG.heroes);

  let {
    heroes,
    onOpenHero,
    onClose,
    /** A window over this one (the hero preview) owns Esc while it is up. */
    covered = false,
  }: {
    heroes: readonly HeroEntry[];
    onOpenHero: (hero: HeroEntry, owned: boolean) => void;
    onClose: () => void;
    covered?: boolean;
  } = $props();

  let element = $state("fire");
  let page = $state(0);

  const catalog = $derived(collectionCatalog(heroes));
  const owned = $derived(collectionForElement(catalog, element));
  const missing = $derived(missingInElement(catalog, element, collectible));
  const totals = $derived(collectionTotals(catalog, collectible));
  const pages = $derived(pccPages(owned.length + missing));
  const cells = Array.from({ length: PCC.perPage }, (_, i) => i);

  $effect(() => { if (page > pages - 1) page = pages - 1; });
  // The avatars on the page shown (Collection.svelte says why it warms its own).
  $effect(() => {
    void warmHeroAvatars(barAvatarSpecs(owned, page, PCC.perPage, PCC.size), bumpPaint);
  });

  function pick(el: string) {
    element = el;
    page = 0;
  }
  function onKey(e: KeyboardEvent) {
    if (e.key !== "Escape" || covered || e.defaultPrevented) return;
    // Taken here, so the village's Esc (hotkeys.ts) leaves the Heroes window open.
    e.preventDefault();
    onClose();
  }
</script>

<svelte:window onkeydown={onKey} />

<Stage panel={W} scrim="transparent" area={PC_WINDOW_INSETS} modal onOutside={covered ? null : onClose}>
  <PcWindow title="Collection" rect={W} {onClose}>
    {#snippet right()}<span class="pcc-count">Collected {totals.owned} / {totals.total}</span>{/snippet}
  <!-- PCC's coordinates are the design space's: this puts them back on the window. -->
  <div class="pcc-origin" style:left="{-W.x}px" style:top="{-W.y}px">
  {#each F.order as el, i (el)}
    {@const icon = elementIcon(el)}
    <button
      class="pcc-filter" aria-label="{el} heroes" aria-pressed={element === el}
      style:left="{PCC.x + i * PCC.filterPitch}px" style:top="{PCC.filterY}px"
      style:width="{PCC.filterSize}px" style:height="{PCC.filterSize}px"
      onclick={() => pick(el)}
    >
      {#if icon}
        <img src={icon} alt="" style:width="{PCC.filterSize - 6}px" style:height="{PCC.filterSize - 6}px" style:transform="scale({element === el ? 1.12 : 1})" />
      {:else}
        <span class="pcc-filter-name" class:on={element === el}>{el.toUpperCase()}</span>
      {/if}
    </button>
  {/each}

  {#each cells as k (k)}
    {@const i = page * PCC.perPage + k}
    {@const hero = owned[i]}
    {@const pos = pccTile(k)}
    {#if hero}
      <HeroTile x={pos.x} y={pos.y} size={PCC.size} {hero} inset={6} aura={false} label="{hero.name} details" onclick={() => onOpenHero(hero, true)} />
    {:else if i < owned.length + missing}
      <Box x={pos.x} y={pos.y} w={PCC.size} h={PCC.size} frame="frame_slot" tint={GOLD}>
        <div class="pcc-mystery" aria-label="Undiscovered hero">?</div>
      </Box>
    {:else}
      <Box x={pos.x} y={pos.y} w={PCC.size} h={PCC.size} frame="frame_slot" tint={GOLD} />
    {/if}
  {/each}

  <PcPager x={PCC.x} y={PCC.pagerY} {page} {pages} onstep={(d) => (page = Math.max(0, Math.min(pages - 1, page + d)))} />
  </div>
  </PcWindow>
</Stage>

<style>
  .pcc-origin { position: absolute; width: 0; height: 0; }
  .pcc-count { font: 600 16px Manrope, sans-serif; color: var(--ob-ink); white-space: nowrap; }
  .pcc-filter {
    position: absolute; pointer-events: auto;
    background: none; border: none; padding: 0;
    display: flex; align-items: center; justify-content: center;
  }
  .pcc-filter img { display: block; object-fit: contain; transition: transform 0.12s; }
  .pcc-filter-name { font: 700 16px Cinzel, Georgia, serif; letter-spacing: 1px; color: #cfc6b0; }
  .pcc-filter-name.on { color: #ffffff; text-shadow: 0 0 8px rgba(242, 221, 166, 0.6); }
  /* Collection.svelte's mystery, at the roster's tile size. */
  .pcc-mystery {
    position: absolute; inset: 14%;
    display: flex; align-items: center; justify-content: center;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(70, 52, 110, 0.38) 0%, rgba(20, 14, 30, 0.2) 55%, transparent 72%);
    font-family: Cinzel, serif; font-weight: 700; font-size: 38px; line-height: 1;
    color: #b8955a;
    text-shadow: 0 0 10px rgba(150, 120, 230, 0.55), 0 2px 3px rgba(0, 0, 0, 0.85);
    animation: pcc-mystery-breathe 3.2s ease-in-out infinite;
    pointer-events: none;
  }
  @keyframes pcc-mystery-breathe {
    0%, 100% { opacity: 0.62; }
    50% { opacity: 0.95; }
  }
</style>
