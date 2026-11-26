<script lang="ts">
  /**
   * A text field in a DOM window: the kit's frame_button with a real `<input>`
   * inside it.
   *
   * On the Phaser side this took a whole mechanism — `TextFieldOverlay.svelte`
   * puts an HTML input on top of the canvas, tracks the canvas's rect through
   * a ResizeObserver and a scroll listener, and every scene has to publish its
   * field rectangles through a `getTextFields()` method and tell the wrapper
   * when to re-read them. Phaser has no text input, so there was no other
   * honest way. Inside a DOM window there is nothing to bridge: the input sits
   * where it is laid out, and its value binds.
   *
   * It keeps the overlay's own look, including the developer's rule that focus
   * shows NOTHING but the caret — no lighter fill, no glow, and no border of
   * its own, because the frame_button behind it already draws the line.
   */
  import { GOLD } from "../equipment/shared.js";
  import Box from "./Box.svelte";

  let {
    x,
    y,
    w,
    h,
    value = $bindable(""),
    placeholder = "",
    maxlength = undefined,
    /** The redeem code and the guild tag are upper-case fields. */
    uppercase = false,
    fontSize = 15,
    label = null,
    onEnter = null,
    /** A box of wrapped text (a <textarea>) instead of one line - the guild's description. */
    multiline = false,
  }: {
    x: number;
    y: number;
    w: number;
    h: number;
    value?: string;
    placeholder?: string;
    maxlength?: number;
    uppercase?: boolean;
    fontSize?: number;
    label?: string | null;
    onEnter?: (() => void) | null;
    multiline?: boolean;
  } = $props();
</script>

<Box {x} {y} {w} {h} frame="frame_button" tint={GOLD}>
  {#if multiline}
  <textarea
    class="ui-textfield ui-textarea"
    style:width="{w}px"
    style:height="{h}px"
    style:font-size="{fontSize}px"
    {placeholder}
    {maxlength}
    aria-label={label ?? placeholder}
    {value}
    oninput={(e) => { value = (e.currentTarget as HTMLTextAreaElement).value; }}
  ></textarea>
  {:else}
  <input
    class="ui-textfield"
    style:width="{w}px"
    style:height="{h}px"
    style:font-size="{fontSize}px"
    style:text-transform={uppercase ? "uppercase" : "none"}
    {placeholder}
    {maxlength}
    aria-label={label ?? placeholder}
    {value}
    oninput={(e) => {
      const v = (e.currentTarget as HTMLInputElement).value;
      value = uppercase ? v.toUpperCase() : v;
    }}
    onkeydown={(e) => { if (e.key === "Enter") onEnter?.(); }}
  />
  {/if}
</Box>

<style>
  .ui-textfield {
    position: absolute;
    left: 0;
    top: 0;
    box-sizing: border-box;
    /* NO BORDER. The frame_button behind this input already draws the line;
       a border of its own is a second, differently-rounded one inside it. */
    border: none;
    border-radius: 0;
    background: rgba(6, 10, 20, 0.55);
    color: #d7e0ec;
    padding: 0 12px;
    font-family: Cinzel, Georgia, serif;
    letter-spacing: 1px;
    /* the caret is the ONLY focus signal, so it has to read on that dark fill */
    caret-color: #f5d696;
    /* a Box passes clicks through unless it is itself a control */
    pointer-events: auto;
  }
  .ui-textfield::placeholder { color: #5c6a80; }
  .ui-textarea {
    padding: 10px 12px;
    resize: none;
    line-height: 1.4;
    font-family: Manrope, sans-serif;
    letter-spacing: 0;
  }
  .ui-textfield:focus { outline: none; }
  /* In a PC kit window a field is a plain line of words. */
  :global(.pc-win) .ui-textfield { font-family: Manrope, sans-serif; letter-spacing: 0; background: rgba(2, 6, 14, 0.62); }
  :global(.pc-win) .ui-textfield::placeholder { color: var(--ob-muted); }
</style>
