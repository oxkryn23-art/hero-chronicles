<script lang="ts">
  /**
   * The design-space stage: Phaser's `Scale.FIT` + `CENTER_BOTH`, in CSS.
   *
   * Everything inside is positioned in the same 1672x941 coordinates the Phaser
   * scenes use, and the whole thing is scaled by `min(vw/1672, vh/941)` and
   * centred — so every geometry constant in the existing scenes carries over
   * unchanged, which is what makes a window a transcription rather than a
   * redesign.
   *
   * It also owns closing on a click outside the window, replacing BOTH of
   * today's mechanisms at once: `setupClickOutsideToClose` (a click that lands
   * on the canvas but outside the gold frame) and each wrapper's own letterbox
   * handler (the margin Scale.FIT leaves, which never reached Phaser's input at
   * all). In DOM there is no canvas edge, so the two cases are one.
   */
  import type { Snippet } from "svelte";
  import { DESIGN_W, DESIGN_H, PANEL } from "../equipment/shared.js";
  import { stageResolution } from "./nineSlice";
  import { provideStageResolution } from "./stageContext.svelte";
  import { stageBox, stageHud } from "../landscapeStage";
  import { PC_HUD } from "../pcLayout";
  import { battleStage } from "../combat/battlePort";

  let {
    onOutside = null,
    /**
     * The window's own panel rectangle in design coordinates. A press outside
     * it closes — the same geometric test `setupClickOutsideToClose` makes,
     * rather than asking which element was hit, so a press on a panel's empty
     * area keeps the window open exactly as it does today.
     */
    panel = PANEL,
    /**
     * A dialog is up and owns every click: `addOverlayBlocker`'s job. Any
     * press anywhere — panels included, and the letterbox margin a canvas
     * blocker never reached — dismisses it and reaches nothing underneath.
     */
    dialogOpen = false,
    onDialogDismiss = null,
    /**
     * The stage's live frame resolution (quantised, see stageResolution), so a
     * window can repaint its frames when it crosses a step.
     */
    onresolution = null,
    /**
     * The dim behind the window. Not one value for every window: the social
     * batch dims to a blue-black and the Shop to a warm one, and both were
     * chosen against their own art.
     */
    scrim = "rgba(6, 5, 4, 0.4)",
    /** The stage element, for anchoring a DOM panel in design coordinates. */
    stage = $bindable(null),
    /**
     * A layer that only SHOWS something over a live screen (the ranked turn
     * clock over a battle): it takes no press, so everything under it stays
     * pressable, and it never goes opaque on a phone.
     */
    passThrough = false,
    /**
     * This layer IS a dialog over another window (Confirm): the PC layout's
     * Esc (hotkeys.ts) leaves the window under it alone while it is up.
     */
    modal = false,
    /**
     * Draw the window in this part of the screen instead of all of it: insets
     * in px from the box the game is drawn in. The PC layout's windows
     * (pcLayout.ts PC_WINDOW_INSETS) leave its HUD in view. Null: the whole
     * box, as every window has always been drawn.
     */
    area = null,
    children,
  }: {
    onOutside?: (() => void) | null;
    panel?: { x: number; y: number; w: number; h: number };
    dialogOpen?: boolean;
    onDialogDismiss?: (() => void) | null;
    onresolution?: ((resolution: number) => void) | null;
    scrim?: string;
    stage?: HTMLDivElement | null;
    passThrough?: boolean;
    modal?: boolean;
    area?: { left: number; top: number; right: number; bottom: number } | null;
    children?: Snippet;
  } = $props();

  // The box the game is drawn in: the window on a desktop, the 1920x1080
  // landscape stage on a phone (landscapeStage.ts) - whose viewport is wider
  // or taller than the stage, and a window must fit the stage.
  let bw = $state(typeof window === "undefined" ? DESIGN_W : stageBox().width);
  let bh = $state(typeof window === "undefined" ? DESIGN_H : stageBox().height);
  function measure() {
    // a window of the fight (the match's result) in the box of combat/battlePort.ts fits that box
    const b = stage?.closest(".battleport") ? battleStage() : stageBox();
    bw = b.width;
    bh = b.height;
  }
  $effect(() => { if (stage?.closest(".battleport")) measure(); });
  // The room the window is fitted into, and where its centre falls.
  const vw = $derived(Math.max(1, bw - (area ? area.left + area.right : 0)));
  const vh = $derived(Math.max(1, bh - (area ? area.top + area.bottom : 0)));
  // A window drawn in an area starts its layer - the dim and the press that
  // closes it - past the PC HUD's own box (pcLayout.ts PC_HUD), so the HUD
  // beside it stays undimmed and its menu still opens another screen.
  // An area that does not reach past an edge of the HUD (Adventure's, which
  // has the top bar and no side menu: PC_ADVENTURE_INSETS) starts its layer at
  // that edge of the screen, so no strip of it is left undimmed.
  const clear = $derived(area ? { left: area.left >= PC_HUD.left ? PC_HUD.left : 0, top: area.top >= PC_HUD.top ? PC_HUD.top : 0 } : { left: 0, top: 0 });
  const centre = $derived(area ? { left: `${area.left - clear.left + vw / 2}px`, top: `${area.top - clear.top + vh / 2}px` } : { left: "50%", top: "50%" });

  const scale = $derived(Math.min(vw / DESIGN_W, vh / DESIGN_H));
  /**
   * On the landscape stage a window SMALLER than the design space is drawn up
   * to the village HUD factor bigger (landscapeStage.ts HUD_SCALE_VILLAGE), as far as the
   * design space has room for its panel, and its panel stays centred where it
   * was. A window that already fills the design space cannot grow without
   * being laid out again, and does not. Everywhere else - every desktop - 1.
   */
  const GROW_MARGIN = 16;
  const grow = $derived(Math.max(1, Math.min(
    stageHud(),
    (DESIGN_W - 2 * GROW_MARGIN) / panel.w,
    (DESIGN_H - 2 * GROW_MARGIN) / panel.h,
  )));
  const transform = $derived.by(() => {
    if (grow === 1) return `translate(-50%, -50%) scale(${scale})`;
    // keep the panel's centre where the ungrown window had it
    const S = scale * grow;
    const tx = (scale - S) * (panel.x + panel.w / 2 - DESIGN_W / 2);
    const ty = (scale - S) * (panel.y + panel.h / 2 - DESIGN_H / 2);
    return `translate(-50%, -50%) translate(${tx}px, ${ty}px) scale(${S})`;
  });
  const resolution = $derived(stageResolution(scale * grow));

  provideStageResolution(() => resolution);

  $effect(() => {
    onresolution?.(resolution);
  });

  /**
   * Closing is decided on the PRESS, not the click — `setupClickOutsideToClose`
   * listened on pointerdown and so does this.
   *
   * It is not a detail. A `click` fires on the nearest common ancestor of where
   * the press began and where it ended, so a drag that starts inside the window
   * and releases past its edge arrives here carrying the RELEASE point, and the
   * window closes under the player's hand. Measured on Ranking (2026-09-18):
   * press inside, release outside, window gone. That is what dragging a
   * scrollbar looks like to the DOM, and it is already reachable today with a
   * stray drag.
   */
  function outside(e: PointerEvent) {
    if (!onOutside || dialogOpen || !stage) return;
    // A panel the window itself opened beside the frame — the shared item
    // panel (ItemInfoHost) — is part of the window as far as this test is
    // concerned. It is drawn outside the stage element and lands outside the
    // panel rectangle, so without this, reading a piece's stats closed the
    // window under the player's hand.
    if ((e.target as Element | null)?.closest?.("[data-ui-aside]")) return;
    // The press, put back into design coordinates. This covers BOTH of today's
    // cases at once: a press inside the window's own area that misses the
    // panel, and the letterbox margin around it, which never reached Phaser's
    // input at all and needed each wrapper's own separate handler.
    const r = stage.getBoundingClientRect();
    if (r.width === 0) return;
    const x = ((e.clientX - r.left) / r.width) * DESIGN_W;
    const y = ((e.clientY - r.top) / r.height) * DESIGN_H;
    const inside = x >= panel.x && x <= panel.x + panel.w && y >= panel.y && y <= panel.y + panel.h;
    if (!inside) onOutside();
  }
</script>

<svelte:window onresize={() => { measure(); requestAnimationFrame(measure); }} />

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="ui-layer" class:ui-pass={passThrough} data-modal={modal ? "" : undefined} style:left={clear.left ? `${clear.left}px` : undefined} style:top={clear.top ? `${clear.top}px` : undefined} style:background={passThrough ? "none" : scrim} onpointerdown={outside}>
  <div class="ui-stage" bind:this={stage} style:transform={transform} style:--stage-scale={scale * grow} style:left={centre.left} style:top={centre.top}>
    {@render children?.()}
  </div>
  {#if dialogOpen}
    <div class="ui-blocker" onpointerdown={() => onDialogDismiss?.()}></div>
  {/if}
</div>

<style>
  /* Desktop: dimmed but see-through, so the real village peeks through around
     the gold frame — the same treatment every window layer has today. Mobile
     has no room to show the village nicely, so it goes opaque. */
  .ui-layer { position: absolute; inset: 0; overflow: hidden; }
  /* No room to show the village nicely on a phone, so it goes opaque there —
     and that overrides whatever scrim the window asked for. */
  @media (max-width: 560px) {
    .ui-layer:not(.ui-pass) { background: #030812 !important; }
  }
  .ui-pass { pointer-events: none; }
  .ui-stage {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 1672px;
    height: 941px;
    transform-origin: center;
  }
  /* Invisible, and over everything in the window — the dialog itself is drawn
     above this layer by the host that owns it. */
  .ui-blocker { position: absolute; inset: 0; }
</style>
