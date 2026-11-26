<script lang="ts">
  /**
   * The energy "+" popover: how fast energy comes back, its max and when it
   * is full (energyInfo.ts). It sits over the village's canvas, whose
   * buildings act on the RELEASE, so it stops the press and the release both
   * (blockCanvas); a press anywhere else closes it.
   */
  import { onMount } from "svelte";
  import { energyRefillInfo } from "./energyInfo";
  import { blockCanvas } from "./tutorial/blockCanvas";
  import { DEFAULT_CONFIG } from "../../../src/game/config";

  let { energy, cap, onClose }: { energy: number; cap: number; onClose: () => void } = $props();

  const info = $derived(energyRefillInfo(energy, cap, DEFAULT_CONFIG.energy.regenMs));
  let box: HTMLDivElement | undefined = $state();

  onMount(() => {
    // Armed after the press that opened it, so that press does not close it.
    const close = (e: PointerEvent) => { if (box && !box.contains(e.target as Node)) onClose(); };
    const t = setTimeout(() => window.addEventListener("pointerdown", close, true), 0);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", close, true); };
  });
</script>

<div class="energy-info" role="dialog" aria-label="Energy" bind:this={box} use:blockCanvas>
  <div class="title">Energy</div>
  <div class="row"><span>Refill</span><b>{info.rate}</b></div>
  <div class="row"><span>Capacity</span><b>{info.max}</b></div>
  <div class="full">{info.full}</div>
</div>

<style>
  /* The item panel's blue-and-gold (ItemInfo.svelte), small. */
  .energy-info {
    position: relative; z-index: 30; width: 230px; padding: 10px 14px 12px; box-sizing: border-box;
    border-radius: 9px; font-family: Manrope, sans-serif; font-size: 12.5px; color: #e6e2d6;
    background: var(--ob-win);
    border: 1px solid rgba(214, 176, 108, 0.55);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.6);
    pointer-events: auto;
  }
  .title { font: 800 14px Cinzel, serif; color: #f2dda6; text-align: center; margin-bottom: 8px; }
  .row { display: flex; justify-content: space-between; gap: 10px; margin-top: 4px; }
  .row span { color: #8b7a58; }
  :global(html.pc) .energy-info { border-radius: 0; font-size: 13px; background: var(--ob-win); border-color: var(--ob-line2); color: var(--ob-ink); }
  :global(html.pc) .energy-info .title { color: var(--ob-title); }
  :global(html.pc) .energy-info .row span { color: var(--ob-muted); }
  .full { margin-top: 8px; padding-top: 7px; border-top: 1px solid rgba(214, 176, 108, 0.14); color: #ffd867; text-align: center; }
</style>
