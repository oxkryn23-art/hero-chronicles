<script lang="ts">
  // The ONE shared HTML-input-over-Phaser-canvas overlay, reused by every
  // scene in the social-windows batch that needs a genuine free-text field
  // (Guild name/tag, Friends search, Event redeem-code).
  // This kit has never needed a real Phaser text field before (every prior
  // scene is read-only chrome + buttons) — Phaser has no native text input,
  // so the honest approach is a real HTML <input>, positioned via the
  // canvas's own getBoundingClientRect() (Scale.FIT resizes/repositions the
  // CANVAS ELEMENT itself in CSS to fit its container, so the canvas's own
  // rect already IS the exact on-screen box for the 1672x941 design space —
  // no separate letterbox math needed).
  import { onMount } from "svelte";

  export interface OverlayField {
    key: string;
    x: number; y: number; w: number; h: number;
    placeholder?: string;
    value: string;
    maxlength?: number;
    uppercase?: boolean;
    onInput: (v: string) => void;
    onEnter?: () => void;
  }

  let { canvas, fields }: { canvas: HTMLCanvasElement | null; fields: OverlayField[] } = $props();

  let box = $state({ left: 0, top: 0, scale: 1 });

  function recompute() {
    if (!canvas) return;
    const r = canvas.getBoundingClientRect();
    if (r.width === 0) return;
    box = { left: r.left, top: r.top, scale: r.width / 1672 };
  }

  onMount(() => {
    let ro: ResizeObserver | null = null;
    const scrollHandler = () => recompute();
    // canvas may not exist yet on first mount (Phaser boots async) — poll
    // briefly until it does, then switch to a real ResizeObserver.
    const poll = setInterval(() => {
      if (canvas) {
        clearInterval(poll);
        recompute();
        ro = new ResizeObserver(recompute);
        ro.observe(canvas);
      }
    }, 200);
    window.addEventListener("scroll", scrollHandler, true);
    window.addEventListener("resize", scrollHandler);
    return () => {
      clearInterval(poll);
      ro?.disconnect();
      window.removeEventListener("scroll", scrollHandler, true);
      window.removeEventListener("resize", scrollHandler);
    };
  });

  // Re-check whenever the caller hands us a new canvas reference (the
  // scene's own Phaser.Game finishing its async boot).
  $effect(() => {
    canvas;
    recompute();
  });
</script>

{#each fields as f (f.key)}
  <input
    class="ovinput"
    style="left:{box.left + f.x * box.scale}px; top:{box.top + f.y * box.scale}px;
           width:{f.w * box.scale}px; height:{f.h * box.scale}px;
           font-size:{Math.max(10, 15 * box.scale)}px;
           text-transform:{f.uppercase ? 'uppercase' : 'none'};"
    placeholder={f.placeholder}
    value={f.value}
    maxlength={f.maxlength}
    oninput={(e) => {
      const v = (e.currentTarget as HTMLInputElement).value;
      f.onInput(f.uppercase ? v.toUpperCase() : v);
    }}
    onkeydown={(e) => { if (e.key === "Enter") f.onEnter?.(); }}
  />
{/each}

<style>
  /* NO BORDER HERE. The field's frame is the scene's own frame_button 9-slice,
     which this input is positioned exactly on top of; a border of its own drew
     a second, differently-rounded line inside it (developer, 2026-09-16).
     Focus shows NOTHING but the caret (developer, 2026-09-18, the Shakes and
     Fidget way): the lighter fill and the gold glow that used to mark it are
     gone. A thin rule under the text was tried and rejected for the same
     reason the border was — across the field's full width it reads as that
     second frame again. */
  .ovinput {
    position: fixed; z-index: 950; box-sizing: border-box;
    background: rgba(6, 10, 20, 0.55); border: none; border-radius: 0;
    color: #d7e0ec; padding: 0 12px;
    /* the caret is the ONLY focus signal, so it has to be visible on the
       field's own dark fill */
    caret-color: #f5d696;
    font-family: "Cinzel", Georgia, serif; letter-spacing: 1px;
  }
  .ovinput::placeholder { color: #5c6a80; }
  .ovinput:focus {
    outline: none;
  }
</style>
