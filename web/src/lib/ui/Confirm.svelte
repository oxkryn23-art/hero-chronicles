<script lang="ts">
  /**
   * The ONE confirm window for irreversible actions, in DOM — the twin of
   * `equipment/confirmWindow.js`, which still serves the Phaser screens that
   * have not moved yet (EquipmentScene, HeroesScene).
   *
   * It exists because of what it replaced: a label that flipped in place
   * ("SELL — 435" -> "CONFIRM SELL?"). A genuine double-click lands both clicks
   * on the same spot, so that "confirmation" confirmed nothing. This is a real
   * window with two clearly separated buttons.
   *
   * IT RENDERS STRINGS, and deliberately knows nothing about batches. Sacrifice
   * confirms a SELECTION and must open ONE window for the whole selection,
   * never one per hero — that property lives in the CALLER, which composes the
   * summary and renders this once, so it cannot be lost by an edit here. Do not
   * add an `ids` prop to "help".
   *
   * AFFIRMATIVE LEFT, CANCEL RIGHT — one order for every confirm in the game
   * (the developer's ask, 2026-09-09).
   *
   * IT BRINGS ITS OWN LAYER. The window under it must not be reachable while
   * this is up, and the layer is what guarantees that — including the
   * letterbox margin around the stage, which a blocker drawn inside the design
   * space never covered. The layer is transparent, not a dim: a dim drawn
   * inside a letterboxed canvas showed as a translucent rectangle with
   * undimmed strips beside it. A press outside the window does NOTHING, by
   * design — an accidental miss-click must never silently discard a
   * confirmation.
   */
  import {
    GOLD_ACTIVE, GOLD_HEX, TEXT_UNIFIED, TEXT_SECONDARY, DESIGN_W, DESIGN_H,
  } from "../equipment/shared.js";
  import Stage from "./Stage.svelte";
  import Box from "./Box.svelte";
  import Label from "./Label.svelte";
  import PcKitScope from "./PcKitScope.svelte";
  import { confirmBodyParts } from "./confirmBody";

  const FULL = { win: { w: 620, h: 300 }, btn: { w: 240, h: 58, pad: 30, bottom: 84 }, titleY: 44 };
  /**
   * The small window: a title and the two buttons, no body - for a screen
   * that already says, beside the button that opened it, everything there is
   * to decide (the Upgrade building, the developer's ask of 2026-10-12).
   */
  const COMPACT = { win: { w: 440, h: 200 }, btn: { w: 170, h: 58, pad: 30, bottom: 82 }, titleY: 54 };

  let {
    title = "CONFIRM",
    body = "",
    /** The small window: title and buttons only (COMPACT). */
    compact = false,
    /** An optional second line under the body, e.g. "Calculating reward…". */
    note = null,
    confirmLabel,
    cancelLabel = "NO",
    /** Over a PC kit window (ui/PcWindow.svelte): the same look as the window under it. */
    kit = false,
    /**
     * Pictures the body places inline: `{gold}` in the body is drawn as
     * `icons.gold`. Still strings in, so the caller still composes the text.
     */
    icons = {},
    onConfirm,
    onCancel = () => {},
    /**
     * The part of the screen the window under it is drawn in (ui/Stage.svelte
     * `area`), so the confirm stands centred over that window - on the PC
     * layout, beside the village HUD. Null: the whole box.
     */
    area = null,
    /** The confirm button's tutorial target, when a tutorial step names it. */
    confirmTut = null,
  }: {
    area?: { left: number; top: number; right: number; bottom: number } | null;
    title?: string;
    body?: string;
    compact?: boolean;
    note?: string | null;
    confirmLabel: string;
    cancelLabel?: string;
    kit?: boolean;
    icons?: Record<string, string>;
    onConfirm: () => void;
    onCancel?: () => void;
    confirmTut?: string | null;
  } = $props();

  // svelte-ignore state_referenced_locally
  const { win: WIN, btn: BTN, titleY } = compact ? COMPACT : FULL;
  const x = Math.round((DESIGN_W - WIN.w) / 2);
  const y = Math.round((DESIGN_H - WIN.h) / 2);
  const btnY = WIN.h - BTN.bottom;
  /** The body cut at its `{name}` tokens: text, and the icons it names. */
  const bodyParts = $derived(confirmBodyParts(body, icons));
</script>

{#snippet win()}
  <Box {x} {y} w={WIN.w} h={WIN.h} frame="frame_rect" backdrop>
    <Label
      x={WIN.w / 2} y={titleY} text={title} size={32} family="cinzel" weight="700"
      color={GOLD_HEX} align="center" baseline="middle"
    />
    {#if body}
      <div class="ui-confirm-body" style:top="104px" style:width="{WIN.w - 80}px" style:color={TEXT_UNIFIED}>
        {#each bodyParts as part, i (i)}{#if "icon" in part}<img class="ui-confirm-icon" src={part.icon} alt="" />{:else}{part.text}{/if}{/each}
      </div>
    {/if}
    {#if note}
      <div class="ui-confirm-note" style:top="168px" style:width="{WIN.w - 80}px" style:color={TEXT_SECONDARY}>
        {note}
      </div>
    {/if}

    <Box
      x={BTN.pad} y={btnY} w={BTN.w} h={BTN.h}
      frame="frame_button" tint={GOLD_ACTIVE} label={confirmLabel} onclick={onConfirm} tut={confirmTut}
    >
      <Label
        x={BTN.w / 2} y={BTN.h / 2} text={confirmLabel} size={20}
        family="cinzel" weight="700" color={TEXT_UNIFIED} align="center" baseline="middle"
      />
    </Box>
    <Box
      x={WIN.w - BTN.pad - BTN.w} y={btnY} w={BTN.w} h={BTN.h}
      frame="frame_button" tint={GOLD_ACTIVE} label={cancelLabel} onclick={onCancel}
    >
      <Label
        x={BTN.w / 2} y={BTN.h / 2} text={cancelLabel} size={20}
        family="cinzel" weight="700" color={TEXT_UNIFIED} align="center" baseline="middle"
      />
    </Box>
  </Box>
{/snippet}

<Stage panel={{ x: 0, y: 0, w: DESIGN_W, h: DESIGN_H }} scrim="transparent" modal {area}>
  {#if kit}
    <!-- Solid: what lies under a dialog must not read through its words. -->
    <div class="pc-kit-solid"><PcKitScope>{@render win()}</PcKitScope></div>
  {:else}
    {@render win()}
  {/if}
</Stage>

<style>
  .ui-confirm-body,
  .ui-confirm-note {
    position: absolute;
    left: 40px;
    text-align: center;
    font-family: Manrope, sans-serif;
    white-space: pre-line;
    transform: translateY(-50%);
  }
  .ui-confirm-body { font-size: 19px; line-height: 1.42; }
  .ui-confirm-icon { display: inline-block; width: 1.25em; height: 1.25em; vertical-align: -0.28em; object-fit: contain; }
  .ui-confirm-note { font-size: 17px; line-height: 1.3; }
</style>
