<script lang="ts">
  // Canvas-based 9-slice frame — replaces CSS `border-image` for the
  // frame_slot/frame_button asset family. CSS border-image proved unreliable
  // for these assets in this project: it rendered a visible dark seam right
  // at each rounded corner (chased across several rounds, each "fixed" at
  // the source-pixel level yet still visible in the developer's own real
  // browser), and once zoomed in the developer additionally reported the
  // WHOLE edge looking "broken/interrupted" on both cards — consistent with
  // a border-image corner-tile/edge-tile seam or an edge-stretch rendering
  // artifact, not a source-pixel defect (every source file was independently
  // pixel-probed clean). This component sidesteps the whole CSS border-image
  // algorithm: it draws the same 9 source regions itself via plain Canvas2D
  // `drawImage` calls — corners copied byte-for-byte (matching source/dest
  // size, so no scaling happens for them at all), edges/centre explicitly
  // stretched — which is exactly what a real nine-slice renderer (e.g.
  // Phaser's own NineSlice GameObject, which has never shown this bug
  // anywhere else in this app on the SAME source files) does under the hood.
  // No CSS border-image renderer is involved, so its quirks can't apply.
  //
  // fillColor / fillInset (optional): draws a flat backing rectangle FIRST,
  // inset by `fillInset` px on every side, BEFORE the 9-slice frame content —
  // the DOM/canvas equivalent of equipment/shared.js's `createFramedPanel`.
  // This exists because a caller's own CSS `background` (the previous way
  // Summon.svelte's cards/buttons drew their backing colour) sits on the
  // SAME box as this whole component, at its full, un-inset rectangular
  // size — but the frame asset's own printed line sits a few px IN from the
  // asset's literal edge (measured: transparent 0-3px, the line itself at
  // 4-5px, on both frame_rect.png and frame_slot.png), with everything
  // OUTSIDE the line meant to read as see-through/rounded. A full-box CSS
  // background has no such margin, so it shows through in exactly that
  // strip — squaring off the frame's own rounded corners and reading as
  // "the fill bleeds out past the border" (confirmed live, then fixed, on
  // Summon.svelte's cards/buttons/home button). `fillInset` defaults to 4 —
  // the SAME measured offset `equipment/shared.js`'s `FRAME_FILL_INSET`
  // uses; keep these two numbers in sync if either is ever re-measured.
  //
  // fillRadius: a flat inset alone only fixes the STRAIGHT edges — at the
  // frame's own ROUNDED corners, a sharp rectangular fill can never sit
  // under the line's own curve (too little inset pokes past the arc, too
  // much opens a gap on the straight sides). The fill is drawn as a rounded
  // rect instead, at fillRadius (default 6 = the SAME measured
  // FRAME_LINE_RADIUS(10) - FRAME_FILL_INSET(4) derivation
  // `equipment/shared.js`'s FRAME_FILL_RADIUS uses — keep these two numbers
  // in sync too if either is ever re-measured).
  let {
    src, slice = 26, fillColor = null, fillInset = 4, fillRadius = 6,
  }: { src: string; slice?: number; fillColor?: string | null; fillInset?: number; fillRadius?: number } = $props();

  let canvasEl = $state<HTMLCanvasElement | null>(null);
  let containerEl = $state<HTMLDivElement | null>(null);
  let loadedImg: HTMLImageElement | null = null;
  // The last size actually drawn — compared against the container's live
  // size every animation frame (see the rAF self-heal loop below) so the
  // canvas can never get permanently stuck at a stale size.
  let lastDrawnW = -1;
  let lastDrawnH = -1;

  function draw() {
    if (!canvasEl || !containerEl || !loadedImg || !loadedImg.complete || loadedImg.naturalWidth === 0) return;
    const rect = containerEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    lastDrawnW = w;
    lastDrawnH = h;
    const dpr = window.devicePixelRatio || 1;
    canvasEl.width = Math.round(w * dpr);
    canvasEl.height = Math.round(h * dpr);
    canvasEl.style.width = w + "px";
    canvasEl.style.height = h + "px";
    const ctx = canvasEl.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Backing fill, inset AND rounded — drawn BEFORE the frame, so the
    // frame's own printed line always paints on top of it. Rounded (not a
    // plain fillRect) so the fill's own corner tracks the line's curved
    // corner too, not just its straight edges — a sharp rectangle can never
    // sit correctly under a rounded corner regardless of inset (see this
    // component's own fillRadius doc comment above).
    if (fillColor) {
      const fx = fillInset, fy = fillInset;
      const fw = Math.max(0, w - fillInset * 2), fh = Math.max(0, h - fillInset * 2);
      if (fw > 0 && fh > 0) {
        ctx.fillStyle = fillColor;
        const r = Math.max(0, Math.min(fillRadius, fw / 2, fh / 2));
        ctx.beginPath();
        ctx.roundRect(fx, fy, fw, fh, r);
        ctx.fill();
      }
    }

    const iw = loadedImg.naturalWidth;
    const ih = loadedImg.naturalHeight;
    const s = Math.min(slice, Math.floor(iw / 2), Math.floor(ih / 2));
    const midSW = iw - 2 * s;
    const midSH = ih - 2 * s;
    const midDW = Math.max(0, w - 2 * s);
    const midDH = Math.max(0, h - 2 * s);

    // 4 corners — source size == dest size, always a 1:1 copy, never scaled.
    ctx.drawImage(loadedImg, 0, 0, s, s, 0, 0, s, s);
    ctx.drawImage(loadedImg, iw - s, 0, s, s, w - s, 0, s, s);
    ctx.drawImage(loadedImg, 0, ih - s, s, s, 0, h - s, s, s);
    ctx.drawImage(loadedImg, iw - s, ih - s, s, s, w - s, h - s, s, s);

    // 4 edges — stretched along one axis only.
    if (midDW > 0 && midSW > 0) {
      ctx.drawImage(loadedImg, s, 0, midSW, s, s, 0, midDW, s);
      ctx.drawImage(loadedImg, s, ih - s, midSW, s, s, h - s, midDW, s);
    }
    if (midDH > 0 && midSH > 0) {
      ctx.drawImage(loadedImg, 0, s, s, midSH, 0, s, s, midDH);
      ctx.drawImage(loadedImg, iw - s, s, s, midSH, w - s, s, s, midDH);
    }

    // centre fill — stretched both axes.
    if (midDW > 0 && midDH > 0 && midSW > 0 && midSH > 0) {
      ctx.drawImage(loadedImg, s, s, midSW, midSH, s, s, midDW, midDH);
    }
  }

  $effect(() => {
    const url = src;
    const img = new Image();
    img.onload = () => {
      loadedImg = img;
      draw();
    };
    img.src = url;
    return () => { loadedImg = null; };
  });

  $effect(() => {
    // Guarded: jsdom (the component test environment) has no ResizeObserver
    // global — matches the same guard convention already used elsewhere in
    // this project for exactly this gap. draw() still runs once on image
    // load regardless (see the effect above), so tests still exercise the
    // real drawImage logic; only later window-resize-driven redraws are
    // skipped in that environment. Kept as the FAST path — it typically
    // reacts to a real resize within a frame or two — but it is NOT the
    // only mechanism (see the rAF self-heal loop right below): a live
    // check found ResizeObserver can miss a resize entirely (reproduced
    // directly — a genuine container-size change left the canvas's own
    // buffer permanently stuck at its old size, with the observer's
    // callback never firing again for that element), leaving the canvas
    // either overflowing past its real box or not covering all of it —
    // exactly the "corners look broken / the dark interior spills past
    // its frame" defect this component exists to prevent in the first
    // place. Relying on ResizeObserver ALONE was the actual bug.
    if (!containerEl || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(containerEl);
    return () => ro.disconnect();
  });

  $effect(() => {
    // Self-heal backstop: every animation frame, compare the container's
    // OWN live measured size against whatever was last actually drawn, and
    // redraw immediately on any mismatch — regardless of whether
    // ResizeObserver fired for it. This is what makes the canvas
    // structurally incapable of staying wrong: even if a resize is missed
    // entirely (browser throttling, a backgrounded tab briefly pausing
    // layout callbacks, or any other timing edge case), the very next
    // rendered frame catches the mismatch and corrects it. The check
    // itself is a single getBoundingClientRect() read — cheap enough to
    // run unconditionally every frame; draw() (the actual work) only runs
    // when the size genuinely changed.
    if (!containerEl || typeof requestAnimationFrame === "undefined") return;
    let rafId = 0;
    function tick() {
      if (containerEl) {
        const rect = containerEl.getBoundingClientRect();
        const w = Math.max(1, Math.round(rect.width));
        const h = Math.max(1, Math.round(rect.height));
        if (w !== lastDrawnW || h !== lastDrawnH) draw();
      }
      rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  });
</script>

<div class="ns9frame" bind:this={containerEl}>
  <canvas bind:this={canvasEl}></canvas>
</div>

<style>
  .ns9frame { position: absolute; inset: 0; pointer-events: none; z-index: 0; }
  canvas { display: block; }
</style>
