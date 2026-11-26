<script lang="ts">
  /**
   * Draws the item-detail panels requested through itemInfo.ts, on top of every
   * screen — Phaser canvases included. Mounted once, in App.svelte.
   *
   * A panel follows its anchor every frame while it is open (a canvas scales
   * with the window; a DOM slot moves with its layout), stays inside the
   * viewport, and disappears while its anchor is not on screen (a hidden
   * screen's canvas measures 0x0).
   */
  import { onDestroy, untrack } from "svelte";
  import ItemInfo from "./ItemInfo.svelte";
  import { itemInfo, hideItemInfo, type ItemInfoAnchor, type ItemInfoRequest } from "./itemInfo";
  import { shieldCanvas } from "./shieldCanvas";
  import { stageBox } from "./landscapeStage";

  let pinned: ItemInfoRequest | null = $state(null);
  let preview: ItemInfoRequest | null = $state(null);
  const unsubscribe = itemInfo.subscribe((s) => { pinned = s.pinned; preview = s.preview; });
  onDestroy(unsubscribe);

  let pinnedEl: HTMLDivElement | undefined = $state();
  let previewEl: HTMLDivElement | undefined = $state();
  let pinnedPos = $state({ left: 0, top: 0, shown: false });
  let previewPos = $state({ left: 0, top: 0, shown: false });

  const MARGIN = 8;
  const GAP = 12;

  function place(anchor: ItemInfoAnchor, el: HTMLElement | undefined): { left: number; top: number; shown: boolean } {
    const w = el?.offsetWidth ?? 330;
    const h = el?.offsetHeight ?? 200;
    let left: number;
    let top: number;
    const view = stageBox();
    if ("canvas" in anchor) {
      const r = anchor.canvas.getBoundingClientRect();
      if (!anchor.canvas.isConnected || r.width === 0 || r.height === 0) return { left: 0, top: 0, shown: false };
      const scale = r.width / anchor.canvas.width;
      left = r.left + anchor.x * scale;
      top = r.top + anchor.y * scale;
      if (anchor.center) { left -= w / 2; top -= h / 2; }
    } else if ("stage" in anchor) {
      // A DOM window's design space: the element carries the scale in its own
      // measured width, the way a canvas carries it in its buffer width.
      const r = anchor.stage.getBoundingClientRect();
      if (!anchor.stage.isConnected || r.width === 0 || r.height === 0) return { left: 0, top: 0, shown: false };
      const scale = r.width / anchor.designW;
      left = r.left + anchor.x * scale;
      top = r.top + anchor.y * scale;
      if (anchor.center) { left -= w / 2; top -= h / 2; }
    } else {
      const r = anchor.element.getBoundingClientRect();
      if (!anchor.element.isConnected || r.width === 0) return { left: 0, top: 0, shown: false };
      left = r.right + GAP;
      if (left + w > view.left + view.width - MARGIN) left = r.left - GAP - w;
      top = r.top;
    }
    // Kept inside the box the game is drawn in, and placed in its own
    // coordinates: the window on a desktop (origin 0, so this is what it
    // always was), the landscape stage on a phone, which is this fixed
    // element's containing block (landscapeStage.ts).
    left = Math.max(view.left + MARGIN, Math.min(left, view.left + view.width - w - MARGIN)) - view.left;
    top = Math.max(view.top + MARGIN, Math.min(top, view.top + view.height - h - MARGIN)) - view.top;
    return { left, top, shown: true };
  }

  // An anchor that has left the document is gone for good — a screen closed
  // by destroying its Phaser game never emits the scene's "shutdown", so its
  // own cleanup never runs. Its panel is dropped here instead of lingering,
  // invisible, in the store.
  const anchorNode = (a: ItemInfoRequest["anchor"]): Element =>
    "canvas" in a ? a.canvas : "stage" in a ? a.stage : a.element;
  const detached = (r: ItemInfoRequest | null) => !!r && !anchorNode(r.anchor).isConnected;

  let raf = 0;
  function tick() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (detached(pinned)) hideItemInfo("pinned", pinned!.owner);
    if (detached(preview)) hideItemInfo("preview", preview!.owner);
    if (!pinned && !preview) return;
    pinnedPos = pinned ? place(pinned.anchor, pinnedEl) : { left: 0, top: 0, shown: false };
    if (preview) {
      let p = place(preview.anchor, previewEl);
      if (p.shown && preview.besidePinned && pinned && pinnedPos.shown) {
        const w = previewEl?.offsetWidth ?? 330;
        let left = pinnedPos.left - GAP - w;
        if (left < MARGIN) left = pinnedPos.left + (pinnedEl?.offsetWidth ?? 330) + GAP;
        p = { left, top: pinnedPos.top, shown: true };
      }
      previewPos = p;
    } else {
      previewPos = { left: 0, top: 0, shown: false };
    }
    raf = requestAnimationFrame(tick);
  }
  // Placed at once when a panel opens or changes, not on the next frame: a
  // panel that waits a frame is briefly invisible, and a click in that gap
  // goes through it.
  $effect(() => {
    void pinned; void preview; void pinnedEl; void previewEl;
    untrack(tick);
  });
  onDestroy(() => { if (raf) cancelAnimationFrame(raf); });

  // Dismissal for owners that asked for it (no scene tracking their clicks):
  // a pointerdown outside both panels, or Escape.
  function dismiss() {
    const req = pinned;
    if (!req?.dismissOnOutsideClick) return;
    hideItemInfo("pinned", req.owner);
    hideItemInfo("preview", req.owner);
    req.onDismiss?.();
  }
  function onPointerDown(e: PointerEvent) {
    if (!pinned?.dismissOnOutsideClick) return;
    const t = e.target as Node | null;
    if (t && (pinnedEl?.contains(t) || previewEl?.contains(t))) return;
    dismiss();
  }
  function onKey(e: KeyboardEvent) {
    // Taken: the PC layout's Esc (hotkeys.ts) then closes only this panel,
    // not the screen it was opened from.
    if (e.key === "Escape" && pinned?.dismissOnOutsideClick) { e.preventDefault(); dismiss(); }
  }

  // A press ON a panel must not reach the Phaser canvas underneath: see
  // shieldCanvas.ts (use:shieldCanvas on the pinned panel below).
</script>

<svelte:window onpointerdowncapture={onPointerDown} onkeydown={onKey} />

{#if pinned}
  <div class="host" data-ui-aside use:shieldCanvas bind:this={pinnedEl} style="left:{pinnedPos.left}px; top:{pinnedPos.top}px; visibility:{pinnedPos.shown ? 'visible' : 'hidden'}">
    <ItemInfo request={pinned} />
  </div>
{/if}
{#if preview}
  <div class="host preview" data-ui-aside bind:this={previewEl} style="left:{previewPos.left}px; top:{previewPos.top}px; visibility:{previewPos.shown ? 'visible' : 'hidden'}">
    <ItemInfo request={preview} preview />
  </div>
{/if}

<style>
  /* Above every Phaser screen and TextFieldOverlay's inputs (950). A preview
     never takes clicks: the mouse passing over it must not steal the hover
     from the tile underneath. */
  .host { position: fixed; z-index: 960; }
  .host.preview { pointer-events: none; }
</style>
