<script lang="ts">
  /**
   * The one positioned box every DOM window is built from: a rectangle in the
   * 1672x941 design space, optionally carrying a nine-slice frame, a tint, and
   * the panel backdrop.
   *
   * This replaces `nineFrame` + `createFramedPanel` + `buildTile` + the frame
   * half of `buildChip` from the Phaser kit, which between them account for
   * most of what every window draws. A caller gives coordinates and names a
   * frame asset and a colour, exactly as it does today.
   *
   * The frame bitmap is painted by `warmFrames` before the window renders (see
   * nineSlice.ts for why it is a cached bitmap rather than a canvas element per
   * frame). Until it exists the box renders with no border — a frame arriving a
   * tick late, never a wrongly-scaled one.
   */
  import type { Snippet } from "svelte";
  import { tutTarget, type TutTargetParam } from "../tutorial/targets";
  import { lockHint, lockReasonOf, type LockParam } from "./lockHint";
  import { FRAME_FILL_INSET, FRAME_FILL_RADIUS } from "../equipment/shared.js";
  import { frameSrc } from "./tint";
  import { frameUrl, requestFrame, INSET } from "./nineSlice";
  import { backdropUrl, type SeamSlice } from "./backdrop";
  import { stageResolutionOf, paintTick, bumpPaint } from "./stageContext.svelte";
  import { GOLD } from "../equipment/shared.js";
  import { inPcKit, kitFrameClass, kitLine, providePcKitButton } from "./pcKit";

  // The stage's resolution comes through context rather than as a prop: every
  // box needs it and none of them should have to carry it down by hand.
  const resolution = stageResolutionOf();

  let {
    x,
    y,
    w,
    h,
    /** A frame asset key, the same one the Phaser scenes name ("frame_slot"). */
    frame = null,
    /** What Phaser would pass to `.setTint()`. */
    tint = null,
    inset = INSET,
    /**
     * The panel gradient inside the frame. `true` paints this box its own;
     * a SeamSlice paints it its share of a gradient shared across a seam.
     */
    backdrop = false,
    /** Turns the box into a control: cursor, keyboard, and a click. */
    onclick = null,
    /** Hover in and out, for a control that previews something (the item panel). */
    onpointerenter = null,
    onpointerleave = null,
    label = null,
    disabled = false,
    /**
     * Why this control cannot be used right now, or null: greyed, its press
     * goes nowhere, and the reason shows on hover / long press (lockHint.ts).
     * Unlike `disabled` it can still say why.
     */
    lock = null,
    z = null,
    /** A tutorial target id for this box, or null (see tutorial/targets.ts). */
    tut = null,
    children,
  }: {
    x: number;
    y: number;
    w: number;
    h: number;
    frame?: string | null;
    tint?: number | null;
    inset?: number;
    backdrop?: boolean | SeamSlice;
    onclick?: ((e: MouseEvent) => void) | null;
    onpointerenter?: ((e: PointerEvent) => void) | null;
    onpointerleave?: ((e: PointerEvent) => void) | null;
    label?: string | null;
    disabled?: boolean;
    lock?: LockParam;
    z?: number | null;
    tut?: TutTargetParam;
    children?: Snippet;
  } = $props();

  // In a PC kit window (PcWindow) the kit's frames are CSS lines, not 9-slices.
  const kit = inPcKit();
  const kitClass = $derived(kit ? kitFrameClass(frame) : null);
  // svelte-ignore state_referenced_locally
  if (kit && frame === "frame_button") providePcKitButton();

  const bitmap = $derived.by(() => {
    paintTick(); // the cache filling is the only thing that changes this
    return frame && !kitClass ? frameUrl({ src: frameSrc(frame), tint, w, h, inset }, resolution()) : "";
  });
  // A frame the window did not warm is painted now rather than never
  // (nineSlice.ts, requestFrame); once it exists every reader looks again.
  $effect(() => {
    if (!frame || kitClass || bitmap) return;
    void requestFrame({ src: frameSrc(frame), tint, w, h, inset }, resolution()).then((ok) => { if (ok) bumpPaint(); });
  });

  // The fill sits inset from the frame's own printed line and rounded to the
  // same arc — FRAME_FILL_INSET / FRAME_FILL_RADIUS, shared with the Phaser
  // kit so neither can be re-measured alone.
  const fill = $derived.by(() => {
    if (!backdrop || kitClass) return null;
    const fx = FRAME_FILL_INSET;
    const fw = w - fx * 2;
    const fh = h - fx * 2;
    if (fw <= 0 || fh <= 0) return null;
    if (backdrop === true) {
      return { left: fx, top: fx, w: fw, h: fh, img: { url: backdropUrl(fw, fh), left: 0, top: 0, width: fw, height: fh } };
    }
    return { left: fx, top: fx, w: fw, h: fh, img: backdrop };
  });
</script>

<div
  use:tutTarget={tut}
  use:lockHint={onclick && !disabled ? lock : null}
  class="ui-box"
  class:ui-control={!!onclick && !disabled}
  style:left="{x}px"
  style:top="{y}px"
  style:width="{w}px"
  style:height="{h}px"
  style:z-index={z === null ? undefined : z}
  role={onclick ? "button" : undefined}
  tabindex={onclick && !disabled ? 0 : undefined}
  aria-label={label ?? undefined}
  aria-disabled={onclick && disabled ? "true" : undefined}
  onclick={(e) => { if (onclick && !disabled) onclick(e); }}
  onpointerenter={(e) => onpointerenter?.(e)}
  onpointerleave={(e) => onpointerleave?.(e)}
  onkeydown={(e) => {
    if (!onclick || disabled || lockReasonOf(lock)) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onclick(e as unknown as MouseEvent); }
  }}
>
  {#if fill}
    <div
      class="ui-fill"
      style:left="{fill.left}px"
      style:top="{fill.top}px"
      style:width="{fill.w}px"
      style:height="{fill.h}px"
      style:border-radius="{FRAME_FILL_RADIUS}px"
    >
      <img
        src={fill.img.url}
        alt=""
        style:left="{fill.img.left}px"
        style:top="{fill.img.top}px"
        style:width="{fill.img.width}px"
        style:height="{fill.img.height}px"
      />
    </div>
  {/if}
  {#if kitClass}
    <div class="ui-frame {kitClass}" class:ui-kit-fill={!!backdrop} style:--kit-line={kitLine(tint, GOLD)}></div>
  {:else if bitmap}
    <div class="ui-frame" style:background-image="url({bitmap})"></div>
  {/if}
  {@render children?.()}
</div>

<style>
  /* Only a live control takes pointer input — exactly as only an interactive
     object did in Phaser. Without this, a plain box drawn over a card (its
     item tile, its label) would swallow the click meant for the card. A raw
     interactive element placed INSIDE a box inherits this and must set
     `pointer-events: auto` on itself (see Ranking's own row hit area). */
  .ui-box { position: absolute; pointer-events: none; }
  .ui-control { pointer-events: auto; cursor: var(--cursor-pointer); }
  .ui-control:focus-visible { outline: 2px solid #ffe9a8; outline-offset: 2px; }
  /* The backdrop is clipped by its own rounded box — the same job
     maskRounded() does for the Phaser panels. */
  .ui-fill { position: absolute; overflow: hidden; }
  .ui-fill img { position: absolute; display: block; }
  .ui-frame {
    position: absolute; inset: 0;
    background-size: 100% 100%;
    background-repeat: no-repeat;
    pointer-events: none;
  }
</style>
