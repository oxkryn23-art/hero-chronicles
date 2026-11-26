<script lang="ts">
  /**
   * The Shop's PC toolbar (pcLayout.ts, shopFilter.ts): in the content header
   * a slot filter, a rarity filter and a sort. The search field it had in the
   * window's header is gone for now (the developer, 2026-10-17); shopFilter
   * still takes a query, nothing sets one. Placed in the window like every other
   * piece of it (shopLayout.ts, TOOLBAR). The Shop mounts it only on the PC layout.
   *
   * Every control draws the kit's one gold line and recolours it on hover and
   * focus - never a second outline or a glow (the UI kit's rule).
   */
  import type { GearSlot } from "../../../../src/game/types";
  import { RARITY_ORDER, SORT_LABELS, type ShopFilter, type ShopSort } from "./shopFilter";
  import { TOOLBAR } from "./shopLayout";

  let {
    filter = $bindable(),
    gearFilters,
    shown,
    total,
  }: {
    filter: ShopFilter;
    /** The slot and rarity filters: only a tab of gear has slots and rarities. */
    gearFilters: boolean;
    shown: number;
    total: number;
  } = $props();

  const SLOTS: GearSlot[] = ["weapon", "helmet", "armor", "gloves", "boots", "ring"];
  const SORTS = Object.keys(SORT_LABELS) as ShopSort[];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
</script>

{#if gearFilters}
  <select class="tb-select" aria-label="Slot" style:left="{TOOLBAR.slots.x}px" style:top="{TOOLBAR.row.y}px" style:width="{TOOLBAR.slots.w}px" style:height="{TOOLBAR.h}px"
    value={filter.slot ?? ""} onchange={(e) => (filter = { ...filter, slot: ((e.currentTarget as HTMLSelectElement).value || null) as GearSlot | null })}>
    <option value="">All slots</option>
    {#each SLOTS as s (s)}<option value={s}>{cap(s)}</option>{/each}
  </select>
  <select class="tb-select" aria-label="Rarity" style:left="{TOOLBAR.rarity.x}px" style:top="{TOOLBAR.row.y}px" style:width="{TOOLBAR.rarity.w}px" style:height="{TOOLBAR.h}px"
    value={filter.rarity ?? ""} onchange={(e) => (filter = { ...filter, rarity: (e.currentTarget as HTMLSelectElement).value || null })}>
    <option value="">All rarities</option>
    {#each RARITY_ORDER as r (r)}<option value={r}>{cap(r)}</option>{/each}
  </select>
{/if}

<select class="tb-select" aria-label="Sort" style:left="{gearFilters ? TOOLBAR.sort.x : TOOLBAR.sortAlone.x}px" style:top="{TOOLBAR.row.y}px" style:width="{TOOLBAR.sort.w}px" style:height="{TOOLBAR.h}px"
  value={filter.sort} onchange={(e) => (filter = { ...filter, sort: (e.currentTarget as HTMLSelectElement).value as ShopSort })}>
  {#each SORTS as s (s)}<option value={s}>{SORT_LABELS[s]}</option>{/each}
</select>

{#if shown !== total}
  <div class="tb-count" style:left="{TOOLBAR.count.x}px" style:top="{TOOLBAR.count.y}px">Showing {shown} of {total}</div>
{/if}

<style>
  .tb-select, .tb-count { position: absolute; box-sizing: border-box; pointer-events: auto; }
  /* The browser's arrow does not take the kit's gold: its own chevron instead. */
  .tb-select {
    appearance: none; padding: 0 32px 0 14px; font: 600 16px Manrope, sans-serif; color: var(--ob-ink);
    background: #0a0f1a url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%23d6b06c' stroke-width='1.6'/%3E%3C/svg%3E") no-repeat right 12px center;
    border: 1px solid var(--ob-line2); border-radius: 0; outline: none; cursor: var(--cursor-pointer);
    transition: border-color 0.12s;
  }
  .tb-select:hover, .tb-select:focus { border-color: var(--ob-title); }
  .tb-select option { background: #0a0f1a; color: var(--ob-ink); }
  .tb-count { font: 500 16px/44px Manrope, sans-serif; color: var(--ob-muted); white-space: nowrap; pointer-events: none; }
</style>
