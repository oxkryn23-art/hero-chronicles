<script lang="ts">
  /**
   * The PC layout's one window: the double gold line, the corners, the title
   * row with its tabs and its X. Content is placed relative to the window, as in
   * Modal, and every Box and Label in it takes the kit's look (ui/pcKit.ts).
   * The X has Esc beside it, as every window does (hotkeys.ts); a window opened
   * from another window also has the back arrow, which returns to that one.
   */
  import type { Snippet } from "svelte";
  import { GOLD } from "../equipment/shared.js";
  import { KIT_BASE, warmTints } from "./tint";
  import { bumpPaint } from "./stageContext.svelte";
  import { tutTarget, type TutTargetParam } from "../tutorial/targets";
  import BackButton from "./BackButton.svelte";
  import PcCorners from "./PcCorners.svelte";
  import { providePcKit, PC_FULL_WINDOW, PC_HEADER_H } from "./pcKit";

  let {
    title,
    onClose,
    onBack = null,
    /** The box in the design space: the whole of it unless a window is a small one. */
    rect = PC_FULL_WINDOW,
    closeTut = null,
    /** The tabs (PcTabs) beside the title. */
    tabs,
    /** Anything else in the title row, before the X. */
    right,
    children,
  }: {
    title: string;
    onClose: () => void;
    onBack?: (() => void) | null;
    rect?: { x: number; y: number; w: number; h: number };
    closeTut?: TutTargetParam;
    tabs?: Snippet;
    right?: Snippet;
    children?: Snippet;
  } = $props();

  providePcKit();

  const BACK = 42;
  $effect(() => {
    if (!onBack) return;
    void warmTints([[`${KIT_BASE}/buttons/arrow_back.png`, GOLD] as const]).then(() => bumpPaint());
  });
</script>

<div class="pc-win pc-win-frame" style:left="{rect.x}px" style:top="{rect.y}px" style:width="{rect.w}px" style:height="{rect.h}px">
  <PcCorners />
  <header class="pc-win-head" style:height="{PC_HEADER_H}px">
    <div class="pc-win-title">{title}</div>
    {#if tabs}{@render tabs()}{/if}
    <div class="pc-win-spacer"></div>
    {#if right}{@render right()}{/if}
    {#if onBack}
      <div class="pc-win-back"><BackButton x={0} y={0} size={BACK} label="Back" onclick={() => onBack?.()} /></div>
    {/if}
    <button class="pc-win-close" aria-label="Close" title="Close" use:tutTarget={closeTut} onclick={() => onClose()}>
      <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true"><path d="M2 2 14 14M14 2 2 14" stroke="currentColor" stroke-width="1.6" fill="none" /></svg>
    </button>
  </header>
  {@render children?.()}
</div>

<style>
  .pc-win { position: absolute; pointer-events: auto; }
  .pc-win-head {
    position: absolute; left: 6px; right: 6px; top: 6px; z-index: 2; display: flex; align-items: center; gap: 22px; padding: 0 calc(var(--pc-close-gap) - 6px) 0 58px;
    background: var(--ob-head-glow);
    box-shadow: inset 0 -1px 0 var(--ob-line2);
  }
  .pc-win-title {
    flex: none; font: 700 28px/1 Cinzel, Georgia, serif; letter-spacing: 0.06em; white-space: nowrap; text-transform: uppercase;
    color: var(--ob-title);
  }
  .pc-win-spacer { flex: 1; }
  .pc-win-back { position: relative; flex: none; width: 42px; height: 42px; }
  .pc-win-close {
    flex: none; width: 42px; height: 42px; display: grid; place-items: center; padding: 0; border: 1px solid var(--ob-line2); border-radius: 0;
    background: var(--ob-close-bg); color: var(--ob-title); cursor: var(--cursor-pointer);
  }
  .pc-win-close:hover { background: var(--ob-hover); }
</style>
