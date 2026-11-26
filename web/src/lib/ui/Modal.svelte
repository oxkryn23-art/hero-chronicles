<script lang="ts">
  /**
   * The ONE modal window for the social batch. RANKING / GUILD / FRIENDS /
   * EVENT / PROFILE / SETTINGS all get their chrome from here
   * and add only their own content, which was the developer's own rule for the
   * Phaser version it replaced (social/socialShared.js's `buildModal`, deleted
   * 2026-09-18 with the last scene that used it): build one shared window
   * component, do not do it seven times.
   *
   * Content is laid out relative to the window, not the stage — a caller
   * positions at (0, 0) inside it — so the scenes' own `m.x + X` arithmetic
   * drops out entirely.
   *
   * The dim scrim is the layer's own background (see Stage), never a rectangle
   * drawn inside the window: in Phaser it had to be DOM because a canvas
   * rectangle stops at the letterboxed canvas edge and read as a stray
   * translucent panel floating mid-screen.
   */
  import type { Snippet } from "svelte";
  import { GOLD, GOLD_HEX, fsFromCap } from "../equipment/shared.js";
  import { modalRect } from "./modal";
  import { buildFrame } from "./nineSlice";
  import { frameSrc, warmTints, KIT_BASE } from "./tint";
  import { stageResolutionOf, bumpPaint } from "./stageContext.svelte";
  import Box from "./Box.svelte";
  import Label from "./Label.svelte";
  import HomeButton from "./HomeButton.svelte";
  import BackButton from "./BackButton.svelte";
  import PcWindow from "./PcWindow.svelte";
  import PcKitScope from "./PcKitScope.svelte";

  const BACK_SIZE = 52;
  const BACK_MARGIN_R = 40;
  const BACK_MARGIN_T = 26;
  /** Between the back arrow and the house beside it. */
  const BACK_GAP = 12;
  const TITLE_MARGIN_X = 40;
  const TITLE_MARGIN_Y = 30;
  const TITLE_CAP = 28;

  let {
    width,
    height,
    title,
    onClose,
    /**
     * A window opened from ANOTHER window (a player's profile from the
     * Ranking, a guild from the Ranking) gets a back arrow beside the house:
     * the arrow returns to that window, the house always to the village (the
     * developer, 2026-10-11). Null = no arrow; the house alone.
     */
    onBack = null,
    /**
     * The window sizes itself to its content instead of being told. Settings
     * is the one window whose size follows what is in it — the Phaser version
     * laid the content out in a container, measured it, and only then built
     * the window around it. Here the content is measured by the browser and
     * the window renders on the next tick; until then nothing is drawn, so a
     * frameless box never flashes.
     *
     * The content is rendered ONCE and measured where it stands, never into a
     * second off-screen copy: a copy duplicates every control in it — two
     * sliders carrying the same `role`, two buttons under the same label, and
     * every effect inside running twice.
     */
    autoSize = false,
    /** The padding between the content and the window's edges, when auto. */
    contentPad = { x: 36, y: 36 },
    /** Where the content starts under the title, when auto. */
    contentTop = 0,
    /** A position of its own instead of the centre — see modalRect. */
    at = null,
    rect = $bindable(null),
    /** The PC kit's window (ui/PcWindow.svelte) instead of the gold frame; the caller says when: $pcLayout. */
    kit = false,
    children,
  }: {
    width?: number;
    height?: number;
    title: string;
    onClose: () => void;
    onBack?: (() => void) | null;
    autoSize?: boolean;
    contentPad?: { x: number; y: number };
    contentTop?: number;
    at?: { x: number; y: number } | null;
    rect?: { x: number; y: number; w: number; h: number } | null;
    kit?: boolean;
    children?: Snippet;
  } = $props();

  let measuredW = $state(0);
  let measuredH = $state(0);
  const ready = $derived(!autoSize || (measuredW > 0 && measuredH > 0));

  const size = $derived(
    autoSize
      ? { w: measuredW + contentPad.x * 2, h: contentTop + measuredH + contentPad.y }
      : { w: width ?? 0, h: height ?? 0 },
  );

  // The SAME rectangle the stage closes outside of — see modal.ts.
  const box = $derived(modalRect(size.w, size.h, at));
  $effect(() => { rect = ready ? box : null; });

  const resolution = stageResolutionOf();

  // The back arrow is a tinted icon, read from the tint cache: warmed here,
  // with the one window that draws it, rather than in every caller's paint().
  $effect(() => {
    if (!onBack) return;
    void warmTints([[`${KIT_BASE}/buttons/arrow_back.png`, GOLD] as const]).then(() => bumpPaint());
  });

  /**
   * A window that sizes itself has to bake its OWN frame.
   *
   * `Box` only ever LOOKS the bitmap up (nineSlice.ts's `frameBitmap` is a
   * cache read that returns "" on a miss), and the cache key carries the exact
   * width and height. Every other window knows its size up front and warms
   * `frame_rect` at that size in its own paint(); an `autoSize` one cannot —
   * its size does not exist until the content has been measured. Settings
   * therefore drew with no gold border at all while every box INSIDE it had
   * one, because those sizes were in its warm list and the window's was not.
   *
   * So bake it here, once the measurement is in, and bump the paint tick so
   * the Box above re-reads the cache it just filled. Only the self-sizing case
   * needs this; a fixed-size window is already warmed by its own caller.
   */
  $effect(() => {
    if (!autoSize || !ready || kit) return;
    const { w, h } = box;
    const res = resolution();
    let live = true;
    void buildFrame(frameSrc("frame_rect"), w, h, { resolution: res })
      .then(() => { if (live) bumpPaint(); })
      .catch(() => { /* a frame that will not paint leaves the window borderless, as before */ });
    return () => { live = false; };
  });
</script>

{#if kit}
  {#if ready}
    <PcWindow {title} {onClose} {onBack} rect={box}>
      {#if !autoSize}{@render children?.()}{/if}
    </PcWindow>
  {/if}
{:else if ready}
  <Box x={box.x} y={box.y} w={box.w} h={box.h} frame="frame_rect" backdrop>
    <Label
      x={TITLE_MARGIN_X} y={TITLE_MARGIN_Y} text={title.toUpperCase()}
      size={fsFromCap(TITLE_CAP)} family="cinzel" weight="700" color={GOLD_HEX} spacing={2}
    />
    <!-- The PC layout's window: a second, fainter line inside the frame (the developer's style B, 2026-10-31). -->
    <div class="ui-modal-line" aria-hidden="true"></div>
    <HomeButton
      x={box.w - BACK_SIZE - BACK_MARGIN_R} y={BACK_MARGIN_T} size={BACK_SIZE}
      onclick={onClose}
    />
    {#if onBack}
      <BackButton
        x={box.w - BACK_SIZE * 2 - BACK_GAP - BACK_MARGIN_R} y={BACK_MARGIN_T} size={BACK_SIZE}
        label="Back" onclick={() => onBack?.()}
      />
    {/if}
    {#if !autoSize}
      {@render children?.()}
    {/if}
  </Box>
{/if}

{#if autoSize}
  <!-- The one copy of the content: measured on the first tick, hidden until
       the window it sizes exists, then moved onto it. `max-content` is what
       makes the two moments agree — the width it reports does not depend on
       how much room is left where it happens to stand. -->
  <div
    class="ui-modal-content" class:ui-modal-unplaced={!ready}
    style:left="{ready ? box.x + contentPad.x : 0}px"
    style:top="{ready ? box.y + contentTop : 0}px"
    bind:clientWidth={measuredW} bind:clientHeight={measuredH}
  >
    {#if kit}
      <PcKitScope>{@render children?.()}</PcKitScope>
    {:else}
      {@render children?.()}
    {/if}
  </div>
{/if}

<style>
  .ui-modal-line { display: none; }
  :global(html.pc) .ui-modal-line { display: block; position: absolute; inset: 9px; border: 1px solid rgba(199, 154, 78, 0.38); border-radius: 6px; pointer-events: none; }
  .ui-modal-content { position: absolute; width: max-content; pointer-events: auto; }
  /* Laid out, so it can be measured; not shown, because the window it belongs
     on has not been drawn yet. */
  .ui-modal-unplaced { visibility: hidden; pointer-events: none; }
</style>
