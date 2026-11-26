<script lang="ts">
  import type { AccountView } from "./api";
  import ResourceChips from "./ResourceChips.svelte";
  import type { Snippet } from "svelte";
  import { uiPicture } from "./sheetFormat";
  import { tutTarget } from "./tutorial/targets";

  let {
    title,
    account = null,
    onClose,
    children,
  }: {
    title: string;
    account?: AccountView | null;
    onClose: () => void;
    children?: Snippet;
  } = $props();
</script>

<div class="winwrap" role="dialog" aria-label={title}>
  <div class="win">
    <header class="whead">
      <h3>{title}</h3>
      {#if account}
        <!-- Gold / energy — the SHARED chips, so every window matches -->
        <ResourceChips {account} />
      {/if}
      <!-- No Esc cap beside the close (the developer, 2026-10-17); Esc still closes it (hotkeys.ts). -->
      <button class="x" title="Back to village" onclick={onClose} aria-label="Close" use:tutTarget={"screen-close"}>
        <img decoding="async" src={uiPicture("/ui/nelychbo2/close-x3.png")} alt="" />
      </button>
    </header>
    <div class="wbody">
      {@render children?.()}
    </div>
  </div>
</div>

<style>
  .winwrap {
    position: fixed; inset: 0; z-index: 90; display: flex; justify-content: center; align-items: flex-start;
    background: rgba(6, 5, 4, 0.66); backdrop-filter: blur(2px);
    padding: clamp(8px, 3vw, 28px) clamp(8px, 3vw, 16px); overflow-y: auto;
  }
  .win {
    width: min(920px, 100%); background: var(--panel-grad);
    border: 1.5px solid rgba(232, 196, 118, 0.5); border-radius: 16px;
    box-shadow: inset 0 1px 0 rgba(247, 224, 170, 0.16), 0 30px 70px rgba(0, 0, 0, 0.65);
    display: flex; flex-direction: column; max-height: 92dvh; overflow: hidden;
  }
  .whead {
    display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
    padding: 14px 18px; border-bottom: 1px solid rgba(232, 196, 118, 0.25);
    background: linear-gradient(180deg, rgba(232, 196, 118, 0.07), transparent);
    position: sticky; top: 0; z-index: 1;
  }
  .whead h3 { margin: 0; font: 800 21px Cinzel, serif; color: #f6e6c2; letter-spacing: 0.3px; }
  /* The ✕ is the developer's own asset (ui/nelychbo2/close-x3.png): an ornate
     silver frame WITH the X on a black interior, i.e. a whole button face.
     So the button draws no box of its own -- a border/background here would be
     a frame around a frame, the exact defect this kit has hit before. Its own
     black interior is opaque, which is why it needs no blend mode on a dark
     panel. Same footprint as the glyph it replaced. */
  .x { width: 34px; height: 34px; padding: 0; background: none; border: none; }
  .x img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .x:hover { filter: brightness(1.2); }
  .wbody { padding: 16px 18px 20px; overflow-y: auto; }
  :global(html.pc) .win { border-radius: 0; background: var(--ob-win); border-color: var(--ob-line2); }
  :global(html.pc) .whead h3 { font-weight: 700; color: var(--ob-title); }
  @media (max-width: 560px) {
    .whead h3 { font-size: 17px; flex: 1 0 100%; }
  }
</style>
