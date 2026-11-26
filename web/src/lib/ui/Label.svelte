<script lang="ts">
  /**
   * A line of text placed the way a Phaser `Text` object is: a point plus an
   * origin. `setOrigin(0, 0)` is align "left" / baseline "top", `setOrigin(0.5)`
   * is "center" / "middle", `setOrigin(1, 0.5)` is "right" / "middle" — so a
   * scene's own coordinates transcribe directly.
   *
   * Canvas and DOM rasterise glyphs differently and place baselines from two
   * different measurements, so a label can land a pixel or two from where the
   * canvas put it. The developer accepted that (2026-09-18): assets, layout, kit
   * rules and behaviour must match, not the individual pixels.
   */
  import { TEXT_UNIFIED } from "../equipment/shared.js";
  import { inPcKit, inPcKitButton, PC_TEXT_FLOOR } from "./pcKit";

  let {
    x,
    y,
    text,
    size,
    /** The two families the app loads; "cinzel" is its display face. */
    family = "manrope",
    weight = "400",
    color = "#d7e0ec",
    spacing = 0,
    align = "left",
    baseline = "top",
    opacity = 1,
    z = null,
  }: {
    x: number;
    y: number;
    text: string | number;
    size: number;
    family?: "manrope" | "cinzel";
    weight?: string;
    color?: string;
    spacing?: number;
    align?: "left" | "center" | "right";
    baseline?: "top" | "middle" | "bottom";
    opacity?: number;
    z?: number | null;
  } = $props();

  // In a PC kit window: never under the text floor, and a button's plain word is gold.
  const kit = inPcKit();
  const kitButton = inPcKitButton();
  const px = $derived(kit ? Math.max(size, PC_TEXT_FLOOR) : size);
  const ink = $derived(kitButton && color === TEXT_UNIFIED ? "var(--obsidian-ink)" : color);

  const tx = $derived(align === "center" ? "-50%" : align === "right" ? "-100%" : "0");
  const ty = $derived(baseline === "middle" ? "-50%" : baseline === "bottom" ? "-100%" : "0");
</script>

<div
  class="ui-label"
  class:ui-cinzel={family === "cinzel"}
  style:left="{x}px"
  style:top="{y}px"
  style:font-size="{px}px"
  style:font-weight={weight}
  style:color={ink}
  style:letter-spacing="{spacing}px"
  style:transform="translate({tx}, {ty})"
  style:opacity={opacity === 1 ? undefined : opacity}
  style:z-index={z === null ? undefined : z}
>{text}</div>

<style>
  .ui-label {
    position: absolute;
    font-family: Manrope, sans-serif;
    line-height: 1;
    /* `pre` so a label's own run-on spacing survives — HTML collapses runs of
       spaces, a canvas draws them. */
    white-space: pre;
    pointer-events: none;
    /* Canvas text is antialiased in grayscale; DOM text would otherwise get
       Chrome's LCD subpixel antialiasing and carry colour fringes the rest of
       the window does not have (measured: 188 of channel spread against the
       canvas's 95). Its own compositing layer puts it back on grayscale. */
    will-change: opacity;
  }
  .ui-cinzel { font-family: Cinzel, Georgia, serif; }
</style>
