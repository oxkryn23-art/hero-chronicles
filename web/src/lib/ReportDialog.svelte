<script lang="ts">
  /**
   * The one report dialog, shared by every place a player can report someone.
   *
   * DOM, not a Phaser scene, on purpose: the two entry points live in different
   * worlds (the profile is a Phaser scene, the chat panel is plain markup) and a
   * Phaser dialog cannot be opened from the chat panel at all. Rendered over the
   * canvas the same way TextFieldOverlay already is.
   *
   * Drawn in the UI kit's own look (developer, 2026-09-16), modelled on the kit's
   * confirm window (confirmWindow.js, e.g. Settings > Delete account): a
   * frame_rect 9-slice over the kit's panel gradient, a gold uppercase Cinzel
   * title, and frame_button 9-slices for the categories and for CANCEL / REPORT.
   * The frames are the SAME assets the Phaser kit uses, drawn by NineSliceFrame.
   * A chosen category uses frame_button_active.png, and the inactive REPORT is
   * plain transparency: NineSliceFrame has no tint, and it only gains one once
   * more than this one place needs it. Sizes are the kit's design values at a
   * 1920-wide screen (x1.15), fixed, with a compact block for small screens.
   *
   * Category list comes from the SERVER (`GET /api/reports/categories`), never
   * a copy in here — the server validates against its own list, and a client
   * copy would drift into offering a category the server then rejects.
   */
  import { api } from "./api";
  import { playerErrorText } from "./playerError";
  import NineSliceFrame from "./NineSliceFrame.svelte";
  import { shieldCanvas } from "./shieldCanvas";

  type Category = { id: string; label: string };

  let {
    targetId = null,
    /** Reporting one chat message instead of an account. */
    messageId = null,
    targetName = "",
    /** Pre-selected category, e.g. chat-abuse when reporting a message. */
    preset = null,
    /** Extra line shown above the picker: the message being reported. */
    context = null,
    onClose,
  }: {
    targetId?: string | null;
    messageId?: string | null;
    targetName?: string;
    preset?: string | null;
    context?: string | null;
    onClose: () => void;
  } = $props();

  let categories = $state<Category[]>([]);
  let chosen = $state<string | null>(preset);
  let busy = $state(false);
  let note = $state<string | null>(null);
  let done = $state(false);

  const FRAME = "/ui/equipment_v3/frames/frame_rect.png?v=5";
  const BUTTON = "/ui/equipment_v3/frames/frame_button.png?v=3";
  const BUTTON_ACTIVE = "/ui/equipment_v3/frames/frame_button_active.png?v=3";
  /** The kit's button interior (Summon.svelte's frame_button fill). */
  const BUTTON_FILL = "#101D2F";

  $effect(() => {
    void api
      .reportCategories()
      .then((r) => (categories = r.categories))
      .catch(() => (note = "Could not load report categories."));
  });

  async function submit() {
    if (!chosen || busy) return;
    busy = true;
    note = null;
    try {
      if (messageId) await api.reportMessage(messageId, chosen);
      else if (targetId) await api.reportPlayer(targetId, chosen);
      else throw new Error("nothing to report");
      // Deliberately says nothing about what happens next: the reporter learns
      // only that it was filed (see src/server/index.ts's own comment on the
      // route). No count, no "this player has been reported N times".
      note = "Reported — thanks. We'll take a look.";
      done = true;
    } catch (e) {
      note = playerErrorText(e, "Could not report.");
    } finally {
      busy = false;
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- use:shieldCanvas: the dialog lies over a live Phaser canvas (the profile
     window, the village), and Phaser also takes a press from the window
     too. The veil covers the whole screen, so no press on
     this dialog, inside the box or outside it, reaches the scene beneath. -->
<div class="rdveil" use:shieldCanvas onclick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
  <div class="rdbox" role="dialog" aria-label="Report player">
    <div class="rdpanel"></div>
    <NineSliceFrame src={FRAME} slice={26} />

    <div class="rdtitle">Report {targetName || "player"}</div>

    {#if done}
      <div class="rdbody">
        <div class="rdnote">{note}</div>
      </div>
      <div class="rdactions one">
        <button class="rdbtn" onclick={onClose}>Close<NineSliceFrame src={BUTTON} slice={26} fillColor={BUTTON_FILL} /></button>
      </div>
    {:else}
      <div class="rdbody">
        {#if context}
          <div class="rdctx">“{context}”</div>
        {/if}
        <div class="rdwhy">What's wrong?</div>
        <div class="rdcats">
          {#each categories as c (c.id)}
            <button class="rdcat" class:on={chosen === c.id} aria-pressed={chosen === c.id} onclick={() => (chosen = c.id)}>{c.label}<NineSliceFrame
                src={chosen === c.id ? BUTTON_ACTIVE : BUTTON} slice={26} fillColor={BUTTON_FILL} /></button>
          {/each}
        </div>
        {#if note}<div class="rdnote err">{note}</div>{/if}
      </div>
      <div class="rdactions">
        <button class="rdbtn" onclick={onClose}>Cancel<NineSliceFrame src={BUTTON} slice={26} fillColor={BUTTON_FILL} /></button>
        <button class="rdbtn" disabled={!chosen || busy} onclick={submit}>{busy ? "Reporting…" : "Report"}<NineSliceFrame
            src={BUTTON_ACTIVE} slice={26} fillColor={BUTTON_FILL} /></button>
      </div>
    {/if}
  </div>
</div>

<style>
  /* Kit values (equipment/shared.js, confirmWindow.js), design px x 1.15 for a
     1920-wide screen: GOLD_HEX #d6b06c, TEXT_UNIFIED #fff, TEXT_SECONDARY
     #8c9cb6, window 620 -> 712, title 32 -> 37, body 19/17 -> 22/20, button
     240x58 -> 276x67, button label 20 -> 23. */
  .rdveil {
    position: fixed; inset: 0; z-index: 600;
    display: flex; align-items: center; justify-content: center;
    background: rgba(3, 6, 14, 0.4); padding: 16px;
  }
  /* Height is capped and the MIDDLE scrolls, so the title and the buttons are
     always on screen. Measured before this existed: five categories plus a
     quoted message is 425px, and a phone in landscape is 375px tall -- the
     title was clipped off the top and the button sat below the fold. */
  .rdbox {
    position: relative; isolation: isolate;
    width: min(712px, 94vw);
    max-height: calc(100dvh - 24px);
    padding: 34px; box-sizing: border-box;
    display: flex; flex-direction: column; gap: 18px;
    font-family: Manrope, sans-serif;
  }
  /* The kit's panel backdrop (createFramedPanel's panel_grad), inset under the
     frame's printed line by FRAME_FILL_INSET 4 with FRAME_FILL_RADIUS 6. */
  .rdpanel {
    position: absolute; inset: 4px; border-radius: 6px; z-index: -2;
    background: radial-gradient(farthest-corner at 50% 50%, rgb(3, 24, 50), rgb(1, 10, 21));
  }
  .rdbox > :global(.ns9frame) { z-index: -1; }
  .rdtitle {
    font-family: Cinzel, Georgia, serif; font-weight: 700; font-size: 37px; letter-spacing: 2px;
    color: #d6b06c; text-transform: uppercase; text-align: center; line-height: 1.15;
    overflow-wrap: anywhere;
  }
  .rdbody {
    display: flex; flex-direction: column; gap: 14px;
    overflow-y: auto; min-height: 0;
  }
  /* The reported message, quoted back so it is obvious WHICH one this is
     about. Clamped: a 200-char message must not push the buttons off-screen. */
  .rdctx {
    color: #ffffff; font-size: 20px; font-style: italic;
    max-height: 84px; overflow: hidden;
  }
  .rdwhy { color: #8c9cb6; font-size: 20px; }
  .rdcats { display: flex; flex-direction: column; gap: 10px; }
  /* A kit button: the frame_button 9-slice under the label. The frame sits at
     z-index -1 inside the button's own stacking context, so it paints over the
     (transparent) button and under its text. Never below 52px tall: a 9-slice
     must not be drawn smaller than twice its 26px inset. */
  .rdcat, .rdbtn {
    position: relative; isolation: isolate;
    background: none; border: none; border-radius: 0; cursor: var(--cursor-pointer);
    color: #ffffff; min-height: 60px;
  }
  .rdcat > :global(.ns9frame), .rdbtn > :global(.ns9frame) { z-index: -1; }
  /* Chosen vs not: frame_button_active alone is too close to frame_button to
     read at a glance (checked at 1920x1080), so the unchosen rows step back
     the way Summon's unselected cards do — a dimmed frame and the kit's
     secondary text — and the chosen row is full strength. */
  .rdcat { text-align: left; padding: 0 26px; font-size: 20px; font-weight: 600; color: #8c9cb6; }
  .rdcat > :global(.ns9frame) { opacity: 0.45; }
  .rdcat.on { color: #ffe9a8; }
  .rdcat.on > :global(.ns9frame) { opacity: 1; }
  .rdactions { display: flex; justify-content: space-between; gap: 34px; }
  .rdactions.one { justify-content: center; }
  .rdbtn {
    width: 276px; min-height: 67px;
    font-family: Cinzel, Georgia, serif; font-weight: 700; font-size: 23px;
    letter-spacing: 1px; text-transform: uppercase;
  }
  .rdcat:hover:not(:disabled), .rdbtn:hover:not(:disabled) { filter: brightness(1.15); }
  /* Inactive REPORT (no category yet): plain transparency on the same frame. */
  .rdbtn:disabled { opacity: 0.4; cursor: var(--cursor); }
  /* The PC kit: the window's lines instead of the frame art, black buttons, the chosen row's line lit. */
  :global(html.pc) .rdbox :global(.ns9frame), :global(html.pc) .rdpanel { display: none; }
  :global(html.pc) .rdbox { background: var(--ob-win); box-shadow: 0 0 0 1px #000, 0 0 0 3px var(--ob-frame-gold), 0 24px 60px rgba(0, 0, 0, 0.7), inset 0 0 0 1px var(--ob-line2); }
  :global(html.pc) .rdtitle { font-size: 28px; letter-spacing: 0.06em; color: var(--ob-title); }
  :global(html.pc) .rdwhy { font-size: 17px; color: var(--ob-muted); }
  :global(html.pc) .rdctx, :global(html.pc) .rdnote { font-size: 17px; color: var(--ob-ink); }
  :global(html.pc) .rdcat { font-size: 17px; color: var(--ob-muted); background: var(--ob-slot); box-shadow: inset 0 0 0 1px var(--ob-line); }
  :global(html.pc) .rdcat.on { color: var(--ob-title); box-shadow: inset 0 0 0 1px var(--ob-title); }
  :global(html.pc) .rdbtn { font-size: 18px; color: var(--obsidian-ink); background: var(--obsidian-fill); box-shadow: inset 0 0 0 1px var(--obsidian-line); }
  :global(html.pc) .rdnote.err { color: #e8913a; }
  .rdnote { color: #ffffff; font-size: 20px; }
  .rdnote.err { color: #e8913a; }

  /* Small screens: the same parts, sized down. Buttons stay 52px tall, the
     9-slice minimum. */
  @media (max-width: 760px), (max-height: 620px) {
    .rdbox { padding: 18px; gap: 10px; }
    .rdtitle { font-size: 22px; letter-spacing: 1px; }
    .rdbody { gap: 8px; }
    .rdwhy, .rdctx, .rdnote { font-size: 15px; }
    .rdctx { max-height: 44px; }
    .rdcats { gap: 6px; }
    .rdcat { min-height: 52px; padding: 0 20px; font-size: 15px; }
    .rdactions { gap: 12px; }
    .rdbtn { width: auto; flex: 1; min-height: 52px; font-size: 16px; }
  }
</style>
