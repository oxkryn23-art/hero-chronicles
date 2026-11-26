<script lang="ts">
  /**
   * The end of a PvP match - casual, ranked or the event: VICTORY / DEFEAT / DRAW,
   * what it paid (Elo, Gold, Arena Points, or Gold and XP), why it paid
   * nothing when it did not, and CONTINUE. The PvE chest and defeat screens
   * are their own (ChestReward, Battle.svelte).
   *
   * The village kit, like every Arena window since 2026-10-12 (the developer:
   * nothing in the Arena keeps a look of its own): Stage + Modal, a
   * frame_slot per row, a frame_button CONTINUE. The house leaves the result
   * too - there is nothing else to go back to.
   *
   * On the PC layout Enter is CONTINUE and Esc the house: the village's
   * shortcuts do not run in a fight, so the result keeps its own. Neither
   * draws a key cap (the developer, 2026-10-17: the keys stay, their labels
   * go, on every match result).
   */
  import type { PvpResultPanel } from "../Battle.svelte";
  import { GOLD, TEXT_PRIMARY, TEXT_SECONDARY, DIFF_NEGATIVE } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { modalRect } from "../ui/modal";
  import Stage from "../ui/Stage.svelte";
  import Modal from "../ui/Modal.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import { RESULT, resultLayout } from "./arenaLayout";
  import { pcLayout } from "../pcLayout";

  let {
    result,
    onExit,
    modal = false,
  }: {
    result: PvpResultPanel;
    onExit: () => void;
    /** Drawn over a village window (a match won in the pick, App), not over a
     *  fight: a dialog to that window, so its Esc leaves the window alone. */
    modal?: boolean;
  } = $props();

  /** The kit's own palette, as the other Arena windows use it. */
  const ACTIVE_GOLD = 0xf5d696;
  const ACTIVE_GOLD_TEXT = "#f5d696";
  const WARN_TEXT = "#e8a33b";
  const HOME_SIZE = 52;
  /** The outcome in its own colour: gold for a win, red for a loss, grey for a draw. */
  const OUTCOME_COLOR = { win: ACTIVE_GOLD_TEXT, lose: DIFF_NEGATIVE, draw: TEXT_SECONDARY } as const;

  let resolution = $state(1);
  const L = $derived(resultLayout(result.rows.length, !!result.note));
  const panel = $derived(modalRect(L.width, L.height));

  async function paint(res: number, w: number, h: number) {
    // The PC window's frames are the kit's CSS lines: nothing to bake.
    if ($pcLayout) return;
    const F = frameSrc;
    await warmTints(framePairs([
      ["frame_slot", GOLD],
      ["frame_button", ACTIVE_GOLD],
    ]));
    await warmFrames(
      [
        { src: F("frame_rect"), w, h },
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_slot"), tint: GOLD, w: L.row.w, h: L.row.h },
        { src: F("frame_button"), tint: ACTIVE_GOLD, w: L.button.w, h: L.button.h },
      ],
      res,
    );
    bumpPaint();
  }

  $effect(() => {
    const res = resolution;
    void paint(res, L.width, L.height);
  });

  /** The PC layout's keys: both leave the result, as the two buttons do. */
  function onKey(e: KeyboardEvent) {
    if (!$pcLayout || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); onExit(); }
  }
</script>

<svelte:window onkeydown={onKey} />

<Stage {panel} scrim="rgba(3, 6, 14, 0.4)" onresolution={(r) => (resolution = r)} {modal}>
  <Modal kit={$pcLayout} width={L.width} height={L.height} title="MATCH RESULT" onClose={onExit}>
    <Label
      x={L.width / 2} y={RESULT.outcomeY} text={result.title} size={52} family="cinzel" weight="700" spacing={3}
      color={OUTCOME_COLOR[result.outcome]} align="center" baseline="middle"
    />
    {#each result.rows as row, i (row.label)}
      <Box x={L.row.x} y={L.rowY(i)} w={L.row.w} h={L.row.h} frame="frame_slot" tint={GOLD}>
        <div class="mr-row">
          <span class="mr-label" style:color={TEXT_SECONDARY}>{row.label}</span>
          <b class="mr-value" style:color={TEXT_PRIMARY}>{#if row.icon}<img src="/hud/{row.icon}.png" alt={row.icon} />{/if}{row.value}</b>
        </div>
      </Box>
    {/each}
    {#if result.note}
      <p class="mr-note" style:left="{L.row.x}px" style:top="{L.noteY}px" style:width="{L.row.w}px" style:height="{RESULT.noteH}px" style:color={WARN_TEXT}>
        {result.note}
      </p>
    {/if}
    <Box x={L.button.x} y={L.button.y} w={L.button.w} h={L.button.h} frame="frame_button" tint={ACTIVE_GOLD} label="Continue" onclick={onExit}>
      <Label
        x={L.button.w / 2} y={L.button.h / 2} text="CONTINUE" size={17} family="cinzel" weight="700" spacing={1}
        color={$pcLayout ? "var(--obsidian-ink)" : ACTIVE_GOLD_TEXT} align="center" baseline="middle"
      />
    </Box>
  </Modal>
</Stage>

<style>
  .mr-row {
    position: absolute; inset: 0 24px; display: flex; align-items: center; justify-content: space-between; gap: 18px;
    font: 400 16px Manrope, sans-serif; white-space: nowrap; pointer-events: none;
  }
  .mr-value { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; font-size: 17px; }
  /* An inline currency icon, the ResourceChips treatment: a square box sized to its line. */
  .mr-value img { width: 1.15em; height: 1.15em; object-fit: contain; }
  :global(html.pc) .mr-note { font-size: 16px; }
  .mr-note {
    position: absolute; margin: 0; display: flex; align-items: center; justify-content: center; text-align: center;
    font: 700 15px/1.35 Manrope, sans-serif; pointer-events: none;
  }
</style>
