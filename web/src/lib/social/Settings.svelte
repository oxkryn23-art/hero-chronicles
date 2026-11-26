<script lang="ts">
  /**
   * The SETTINGS window, in DOM. Replaces SettingsScene.js + its wrapper.
   *
   * Settings state comes in as a GameSettings snapshot and every change goes
   * back out through `onSetSetting(key, value)` — this window never touches
   * localStorage, so the store stays the single source of truth.
   *
   * Two sections: ACCOUNT and AUDIO - only what must be there (the developer,
   * 2026-10-11). The GRAPHICS and ANIMATION sections were removed on
   * 2026-09-14 (see settingsStore.ts), the BATTLE section's killcam switch
   * on 2026-10-11 (the killcam is always on, combat/killcam.ts). AUDIO is gated on
   * AUDIO_SETTINGS_ENABLED, which was false while there was no audio engine to
   * connect the sliders to — a control that does nothing is a live defect, not
   * a preview. There is an engine now and both values reach it.
   *
   * On the PC layout (2026-10-31) the same rows stand in framed sections, in a
   * small centred kit window (Modal `kit`); the phone keeps the one panel. It only ever opens from Profile's gear in the village: a fight's gear
   * opens CombatHudScene's own Pause window, never this one.
   */
  import type { AccountView } from "../api";
  import { GOLD, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY, DESIGN_W, DESIGN_H } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc, KIT_BASE } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { pcLayout, PC_WINDOW_INSETS } from "../pcLayout";
  import Stage from "../ui/Stage.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import Modal from "../ui/Modal.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import TextField from "../ui/TextField.svelte";
  import PcKitScope from "../ui/PcKitScope.svelte";
  import { AUDIO_SETTINGS_ENABLED } from "../featureFlags";
  import { getSettings, setSetting, type GameSettings } from "../settingsStore";
  import {
    PAD, GAP, BTN, COPY, AUDIO, HEADING, DIVIDER_COLOR, TRACK, TRACK_COLOR,
    FILL_COLOR, KNOB_COLOR, KNOB_OUTLINE, SIGN_OUT_LABEL, SIGN_OUT_CONFIRM,
    DESCRIPTION, DELETE_WIN, DELETE_WIN_PC, COPY_PC, PC_CONTENT_W,
    accountButtonWidth, clampVolume, volumeFromPointer,
  } from "./settingsLayout";

  let {
    account,
    onSignOut = () => {},
    onNavigate = () => {},
    onBack = null,
    onDeleteAccount = null,
    hasPreviousAccount = false,
    onDevLogin = () => {},
    onDevBack = () => {},
  }: {
    account: AccountView | null;
    /** Called once the player has confirmed it (SIGN_OUT_CONFIRM). */
    onSignOut?: () => void;
    onNavigate?: (target: "village") => void;
    /** Back to the Profile it was opened from (its gear). */
    onBack?: (() => void) | null;
    onDeleteAccount?: ((confirm: string | null) => Promise<{ confirmPhrase?: string; error?: string }>) | null;
    /** A session parked by the DEV row's login (devAccountSwitch.ts). */
    hasPreviousAccount?: boolean;
    onDevLogin?: () => void;
    onDevBack?: () => void;
  } = $props();

  const MUTED_TEXT = "#5c6a80";
  const ACTIVE_GOLD = 0xf5d696;
  const ACTIVE_GOLD_TEXT = "#f5d696";
  const DANGER_TEXT = "#e05555";
  const DISABLED_FILL = 0x2a3550;
  const HOME_SIZE = 52;

  let resolution = $state(1);
  /** A snapshot of the store, kept here so a change redraws the sliders. The
   *  store stays the single source of truth; this window never touches
   *  localStorage itself. */
  let settings = $state<GameSettings>(getSettings());
  function onSetSetting(key: string, value: unknown) {
    setSetting(key as keyof GameSettings, value as never);
    settings = getSettings();
  }
  let modalRectEl = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  let copyLabel = $state("COPY");

  /** Delete-window state. `deletePhrase` is what the SERVER says must be typed;
   *  null means it has not arrived, so the confirm cannot possibly match. */
  let deleteOpen = $state(false);
  let deletePhrase = $state<string | null>(null);
  let deleteTyped = $state("");
  let deleteBusy = $state(false);
  let deleteError = $state("");

  /** The widest label any account button can ever show. */
  let measureCtx: CanvasRenderingContext2D | null = null;
  function measureButton(text: string): number {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
    if (!measureCtx) return text.length * 9;
    measureCtx.font = "700 14px Manrope, sans-serif";
    return measureCtx.measureText(text).width + text.length; // + letterSpacing 1
  }
  const btnW = accountButtonWidth(measureButton, [SIGN_OUT_LABEL]);

  /** On the PC layout a button is as wide as its own words, in the kit's face at
   *  its floor. Never narrower than the labels it can change to. */
  function measureButtonPc(text: string): number {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
    if (!measureCtx) return text.length * 13;
    measureCtx.font = "700 16px Cinzel, Georgia, serif";
    return measureCtx.measureText(text).width + text.length; // + letterSpacing 1
  }
  const pcBtnW = (labels: readonly string[]) => Math.ceil(Math.max(...labels.map(measureButtonPc))) + BTN.padX * 2;

  const sectionColor = $derived($pcLayout ? "var(--ob-head)" : HEADING.color);
  const copyW = $derived($pcLayout ? (copyLabel === "PRESS CTRL+C" ? COPY_PC.wide : COPY_PC.w) : COPY.w);
  const copyH = $derived($pcLayout ? COPY_PC.h : COPY.h);
  const delWin = $derived($pcLayout ? DELETE_WIN_PC : DELETE_WIN);
  const music = $derived(clampVolume(settings.music));
  const sound = $derived(clampVolume(settings.sound));

  /** Dragging lives on the window, not the knob, so a fast pointer that leaves
   *  the handle keeps tracking and releasing anywhere ends the drag. */
  let drag: { key: string; el: HTMLElement } | null = null;
  function startDrag(e: PointerEvent, key: string) {
    const el = e.currentTarget as HTMLElement;
    drag = { key, el };
    applyPointer(e.clientX);
  }
  function applyPointer(clientX: number) {
    if (!drag) return;
    const r = drag.el.getBoundingClientRect();
    const v = volumeFromPointer(clientX, r.left, r.width);
    if (clampVolume(settings[drag.key]) !== v) onSetSetting(drag.key, v);
  }
  function nudge(key: string, by: number) {
    onSetSetting(key, clampVolume(clampVolume(settings[key]) + by));
  }

  function copySupportId() {
    const code = account?.publicCode;
    if (!code) return;
    // Best effort: clipboard access can be denied or absent (an insecure
    // origin, an old browser). The code is on screen either way.
    navigator.clipboard?.writeText(code).then(
      () => (copyLabel = "COPIED"),
      () => (copyLabel = "PRESS CTRL+C"),
    );
  }

  /** Fetches the phrase on the way in — the only moment it is needed, so the
   *  client never keeps a copy of it in sync with the account. */
  async function openDelete() {
    if (deleteOpen) return;
    deleteOpen = true;
    deleteTyped = "";
    deleteError = "";
    deleteBusy = false;
    const res = await Promise.resolve(onDeleteAccount?.(null));
    if (!deleteOpen) return;
    deletePhrase = res && typeof res.confirmPhrase === "string" ? res.confirmPhrase : null;
    if (!deletePhrase) deleteError = "Could not load the confirmation.";
  }

  async function confirmDelete() {
    if (deleteBusy || !deletePhrase) return;
    deleteBusy = true;
    deleteError = "";
    const res = await Promise.resolve(onDeleteAccount?.(deleteTyped.trim()));
    // On success the caller tears this whole screen down — there is no account
    // left to render — so only the FAILURE path has anything to do.
    if (res && res.error) {
      deleteBusy = false;
      deleteError = res.error;
    }
  }

  const deleteMatches = $derived(!!deletePhrase && deleteTyped.trim() === deletePhrase);

  /** The sign-out's confirm is up: a guest account cannot be opened again once signed out of. */
  let signOutOpen = $state(false);

  async function paint(res: number) {
    // The PC window's frames are the kit's CSS lines: nothing to bake.
    if ($pcLayout) return;
    const F = frameSrc;
    await warmTints(framePairs([
      ["frame_slot", GOLD], ["frame_button", GOLD],
      ["frame_button", ACTIVE_GOLD], ["frame_button", DISABLED_FILL],
    ]));
    await warmFrames(
      [
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_button"), tint: GOLD, w: btnW, h: BTN.h },
        { src: F("frame_button"), tint: ACTIVE_GOLD, w: btnW, h: BTN.h },
        { src: F("frame_button"), tint: DISABLED_FILL, w: btnW, h: BTN.h },
        { src: F("frame_button"), tint: GOLD, w: COPY.w, h: COPY.h },
        { src: F("frame_rect"), w: DELETE_WIN.w, h: DELETE_WIN.h },
        { src: F("frame_button"), tint: GOLD, w: DELETE_WIN.fieldW, h: DELETE_WIN.fieldH },
        { src: F("frame_button"), tint: GOLD, w: DELETE_WIN.btnW, h: DELETE_WIN.btnH },
        { src: F("frame_button"), tint: ACTIVE_GOLD, w: DELETE_WIN.btnW, h: DELETE_WIN.btnH },
        { src: F("frame_button"), tint: DISABLED_FILL, w: DELETE_WIN.btnW, h: DELETE_WIN.btnH },
      ],
      res,
    );
    bumpPaint();
  }

  $effect(() => {
    const res = resolution;
    void paint(res);
  });
</script>

<svelte:window
  onpointermove={(e) => drag && applyPointer(e.clientX)}
  onpointerup={() => (drag = null)}
/>

<Stage
  panel={modalRectEl ?? { x: 0, y: 0, w: DESIGN_W, h: DESIGN_H }}
  scrim="rgba(3, 6, 14, 0.4)"
  onOutside={() => (onBack ? onBack() : onNavigate("village"))}
  dialogOpen={deleteOpen || signOutOpen}
  onresolution={(r) => (resolution = r)}
  area={$pcLayout ? PC_WINDOW_INSETS : null}
>
  <Modal
    title="SETTINGS" onClose={() => onNavigate("village")} {onBack}
    autoSize contentPad={{ x: PAD.side, y: $pcLayout ? PAD.bottomPc : PAD.bottom }} contentTop={96}
    bind:rect={modalRectEl} kit={$pcLayout}
  >
    <!-- On the PC layout each section stands in its own thin gold line
         (`st-sec`, drawn by CSS: the window's size follows its content, so
         nothing here can be a baked frame). Off it a section is no box at all. -->
    <div class="st-content" class:st-pc={$pcLayout} style:min-width={$pcLayout ? `${PC_CONTENT_W}px` : null}>
      <section class="st-sec">
      <div class="st-heading" style:color={sectionColor} style:letter-spacing="{HEADING.letterSpacing}px">ACCOUNT</div>

      <div class="st-desc" style:margin-top="{GAP.heading}px">
        <div>{DESCRIPTION.guest}</div>
      </div>

      <div class="st-buttons" style:margin-top="{GAP.line}px" style:gap="{BTN.gap}px">
        {#each [
          { label: SIGN_OUT_LABEL, enabled: true, all: [SIGN_OUT_LABEL], highlighted: false, run: () => (signOutOpen = true), lock: null },
        ] as b (b.label)}
          {@const w = $pcLayout ? pcBtnW(b.all) : btnW}
          <div class="st-btnslot" style:width="{w}px" style:height="{BTN.h}px">
            <Box
              x={0} y={0} {w} h={BTN.h} frame="frame_button"
              tint={!b.enabled ? DISABLED_FILL : b.highlighted ? ACTIVE_GOLD : GOLD}
              label={b.label} disabled={!b.enabled} onclick={b.enabled ? b.run : null} lock={b.lock}
            >
              {#if $pcLayout}
                <Label
                  x={w / 2} y={BTN.h / 2} text={b.label} size={16} family="cinzel" weight="700" spacing={1}
                  color={b.enabled ? "var(--obsidian-ink)" : "var(--ob-muted)"} align="center" baseline="middle"
                />
              {:else}
              <Label
                x={btnW / 2} y={BTN.h / 2} text={b.label} size={14} weight="700" spacing={1}
                color={!b.enabled ? MUTED_TEXT : b.highlighted ? ACTIVE_GOLD_TEXT : TEXT_PRIMARY}
                align="center" baseline="middle"
              />
              {/if}
            </Box>
          </div>
        {/each}
      </div>

      <div class="st-support" style:margin-top="{GAP.line}px">
        {#if account?.publicCode}
          <!-- The identifier a player quotes in a support ticket. NOT the
               account id: that feeds every RNG seed. This one is random and
               never changes. -->
          <span class="st-sublabel">Support ID:</span>
          <span class="st-code selectable">{account.publicCode}</span>
          <div class="st-btnslot" style:width="{copyW}px" style:height="{copyH}px">
            <Box x={0} y={0} w={copyW} h={copyH} frame="frame_button" tint={GOLD} label="Copy support ID" onclick={copySupportId}>
              {#if $pcLayout}
                <Label x={copyW / 2} y={copyH / 2} text={copyLabel} size={16} family="cinzel" weight="700" spacing={1} color="var(--obsidian-ink)" align="center" baseline="middle" />
              {:else}
              <Label x={COPY.w / 2} y={COPY.h / 2} text={copyLabel} size={12} weight="700" spacing={1} color={TEXT_PRIMARY} align="center" baseline="middle" />
              {/if}
            </Box>
          </div>
        {/if}
        {#if onDeleteAccount}
          <!-- A text link at the far right, away from the button row, looking
               like nothing else here: the one action that cannot be undone. -->
          <button class="st-delete" style:color={DANGER_TEXT} onclick={openDelete}>Delete account</button>
        {/if}
      </div>

      </section>

      {#if AUDIO_SETTINGS_ENABLED}
        <section class="st-sec">
        {#if !$pcLayout}<div class="st-divider" style:margin="{GAP.section}px 0" style:background={DIVIDER_COLOR}></div>{/if}
        <div class="st-heading" style:color={sectionColor} style:letter-spacing="{HEADING.letterSpacing}px">AUDIO</div>

        {#each [{ key: "music", label: "Music", icon: "icon_music", value: music }, { key: "sound", label: "Sound", icon: "icon_sound", value: sound }] as row, i (row.key)}
          <div
            class="st-audio" style:margin-top="{i === 0 ? GAP.heading : GAP.row}px"
            style:height="{AUDIO.rowH}px"
            style:min-width="{AUDIO.labelW + AUDIO.minTrackW + AUDIO.valueW}px"
          >
            <div class="st-audiolabel" style:width="{AUDIO.labelW}px" style:gap="{AUDIO.iconGap}px">
              <!-- Already the kit's own gold (pixel-checked), so never tinted:
                   multiplying a tint onto an already-coloured asset only
                   darkens it and flattens its shading. -->
              <img src="{KIT_BASE}/icons_audio/{row.icon}.png" alt="" style:height="{AUDIO.iconSize}px" />
              <span>{row.label}</span>
            </div>
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div
              class="st-track"
              role="slider"
              tabindex="0"
              aria-label="{row.label} volume"
              aria-valuemin="0" aria-valuemax="100" aria-valuenow={row.value}
              style:height="{TRACK.hitH}px" style:--st-overhang="{-TRACK.hitPad}px"
              onpointerdown={(e) => startDrag(e, row.key)}
              onkeydown={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); nudge(row.key, -5); }
                if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); nudge(row.key, 5); }
              }}
            >
              <div class="st-bar" style:height="{TRACK.h}px" style:background={$pcLayout ? "rgba(2, 6, 14, 0.8)" : TRACK_COLOR}>
                <div class="st-fill" style:width="max({TRACK.h}px, {row.value}%)" style:background={FILL_COLOR}></div>
                <div
                  class="st-knob"
                  style:left="{row.value}%"
                  style:width="{TRACK.knobOuter * 2}px" style:height="{TRACK.knobOuter * 2}px"
                  style:background={KNOB_OUTLINE}
                >
                  <span style:width="{TRACK.knobInner * 2}px" style:height="{TRACK.knobInner * 2}px" style:background={KNOB_COLOR}></span>
                </div>
              </div>
            </div>
            <span class="st-value" style:width="{AUDIO.valueW}px" style:color={$pcLayout ? "var(--ob-ink)" : GOLD_HEX}>{row.value}</span>
          </div>
        {/each}
        </section>
      {/if}

      <!-- On the PC layout a framed section with nothing in it is not drawn. -->
      {#if account?.devTools && (!$pcLayout || account.id !== "dev" || hasPreviousAccount)}
        <!-- DEV_TOOLS servers only (account.devTools); without the flag this
             row is not rendered and /api/dev/login 404s. devAccountSwitch.ts
             parks the current session before the switch. -->
        <section class="st-sec st-sec-dev">
        {#if !$pcLayout}<div class="st-divider" style:margin="{GAP.section}px 0" style:background={DIVIDER_COLOR}></div>{/if}
        <div class="st-heading" style:color={sectionColor} style:letter-spacing="{HEADING.letterSpacing}px">DEV</div>
        <div class="st-devrow" style:margin-top="{GAP.heading}px" style:gap="{GAP.section}px">
          {#if account.id !== "dev"}
            <button class="st-devbtn st-switch" onclick={onDevLogin}>LOG IN AS DEV</button>
          {/if}
          {#if hasPreviousAccount}
            <button class="st-devbtn st-switch" onclick={onDevBack}>Back to previous account</button>
          {/if}
        </div>
        </section>
      {/if}
    </div>
  </Modal>
</Stage>

{#if signOutOpen}
  <Confirm
    kit={$pcLayout} area={$pcLayout ? PC_WINDOW_INSETS : null}
    title={SIGN_OUT_CONFIRM.title} body={SIGN_OUT_CONFIRM.body}
    confirmLabel={SIGN_OUT_CONFIRM.yes} cancelLabel={SIGN_OUT_CONFIRM.no}
    onConfirm={() => { signOutOpen = false; onSignOut(); }}
    onCancel={() => (signOutOpen = false)}
  />
{/if}

{#if deleteOpen}
  {#snippet deleteBody()}
    <Label x={delWin.w / 2} y={34} text="DELETE ACCOUNT" size={28} family="cinzel" weight="700" spacing={2} color={DANGER_TEXT} align="center" />
    <!-- What actually goes, in the order a player cares about. No "you
         can restore it within N days": there is no such thing here. -->
    <Label x={40} y={86} text="This removes your heroes, gear, gold and progress for good." size={15} color={$pcLayout ? "var(--ob-ink)" : TEXT_PRIMARY} />
    <Label x={40} y={110} text="It cannot be undone." size={15} color={$pcLayout ? "var(--ob-ink)" : TEXT_PRIMARY} />
    <Label x={40} y={150} text={deletePhrase ? `Type ${deletePhrase} to confirm` : "Loading…"} size={14} color={$pcLayout ? "var(--ob-muted)" : TEXT_SECONDARY} />
    <TextField
      x={40} y={176} w={delWin.fieldW} h={delWin.fieldH}
      bind:value={deleteTyped} placeholder={deletePhrase ?? ""} maxlength={40} fontSize={$pcLayout ? 16 : 15}
      label="Type the confirmation phrase" onEnter={confirmDelete}
    />
    {#if deleteError}
      <Label x={40} y={226} text={deleteError} size={13} color={DANGER_TEXT} />
    {/if}
    <Box
      x={40} y={delWin.h - delWin.btnH - 30} w={delWin.btnW} h={delWin.btnH}
      frame="frame_button" tint={GOLD} label="Cancel" onclick={() => (deleteOpen = false)}
    >
      <Label x={delWin.btnW / 2} y={delWin.btnH / 2} text="CANCEL" size={14} weight="700" spacing={1} color={$pcLayout ? "var(--obsidian-ink)" : TEXT_PRIMARY} align="center" baseline="middle" />
    </Box>
    <Box
      x={delWin.w - 40 - delWin.btnW} y={delWin.h - delWin.btnH - 30}
      w={delWin.btnW} h={delWin.btnH} frame="frame_button"
      tint={deleteMatches && !deleteBusy ? ACTIVE_GOLD : DISABLED_FILL}
      label="Delete forever" disabled={!deleteMatches || deleteBusy}
      onclick={deleteMatches && !deleteBusy ? confirmDelete : null}
    >
      <Label
        x={delWin.btnW / 2} y={delWin.btnH / 2}
        text={deleteBusy ? "DELETING…" : "DELETE FOREVER"} size={14} weight="700" spacing={1}
        color={deleteMatches && !deleteBusy ? DANGER_TEXT : $pcLayout ? "var(--ob-muted)" : MUTED_TEXT} align="center" baseline="middle"
      />
    </Box>
  {/snippet}
  <!-- No dim behind this dialog at all: the developer's own call. It has its own
       backdrop and reads on its own, as the equipment confirm window does. -->
  <div class="st-deletelayer">
    <div class="st-deletewin" style:width="{delWin.w}px" style:height="{delWin.h}px">
      <Stage panel={{ x: 0, y: 0, w: DESIGN_W, h: DESIGN_H }} scrim="transparent" area={$pcLayout ? PC_WINDOW_INSETS : null}>
        {#if $pcLayout}
          <!-- The kit's frame, solid over the window under it: `pc-win` goes one
               level in, because on the stage's own child it would blur the layer
               (pcKit.css), and this dialog has no dim of its own. -->
          <PcKitScope>
            <div
              class="pc-win-frame st-delpc"
              style:left="{Math.round((DESIGN_W - delWin.w) / 2)}px" style:top="{Math.round((DESIGN_H - delWin.h) / 2)}px"
              style:width="{delWin.w}px" style:height="{delWin.h}px"
            >
              <div class="pc-win st-delbody">{@render deleteBody()}</div>
            </div>
          </PcKitScope>
        {:else}
        <Box
          x={Math.round((DESIGN_W - DELETE_WIN.w) / 2)} y={Math.round((DESIGN_H - DELETE_WIN.h) / 2)}
          w={DELETE_WIN.w} h={DELETE_WIN.h} frame="frame_rect" backdrop
        >
          {@render deleteBody()}
        </Box>
        {/if}
      </Stage>
    </div>
  </div>
{/if}

<style>
  .st-content { display: flex; flex-direction: column; align-items: stretch; font-family: Manrope, sans-serif; }
  .st-heading { font-weight: 700; font-size: 14px; }
  .st-desc { font-size: 15px; color: #8c9cb6; line-height: 1.35; }
  .st-buttons { display: flex; }
  /* A Box is absolutely positioned; this is the space it occupies in flow. */
  .st-btnslot { position: relative; flex: none; }
  .st-support { display: flex; align-items: center; gap: 10px; }
  .st-sublabel { font-size: 13px; color: #8c9cb6; }
  .st-code { font-weight: 700; font-size: 15px; color: #d6b06c; letter-spacing: 2px; }
  .st-delete { margin-left: auto; background: none; border: none; padding: 0; cursor: var(--cursor-pointer);
    font: 700 14px Manrope, sans-serif; }
  .st-devrow { display: flex; align-items: center; }
  .st-devbtn { font: 700 12px Manrope, sans-serif; letter-spacing: 1px; color: #d7e0ec;
    text-decoration: none; border: 1px solid #d6b06c; border-radius: 8px; padding: 5px 12px; }
  /* The DEV row's buttons (the killcam's switch, which it was made for, is gone). */
  .st-switch { background: none; cursor: var(--cursor-pointer); min-width: 64px; }
  .st-divider { height: 1px; }
  /* min-width comes from AUDIO (labelW + minTrackW + valueW), inline. */
  .st-audio { display: flex; align-items: center; }
  .st-audiolabel { display: flex; align-items: center; flex: none; font-weight: 600; font-size: 16px; color: #d7e0ec; }
  .st-audiolabel img { display: block; object-fit: contain; }
  /* The band, not the bar: see TRACK.hitH in settingsLayout.ts. ::before
     carries the overhang past both ends, where the knob's outer half sits at 0
     and at 100 — it hit-tests as the track and leaves its box alone, so the
     0-100 mapping still reads the track's own rect. */
  .st-track { position: relative; flex: 1; cursor: var(--cursor-pointer); }
  .st-track::before { content: ""; position: absolute; top: 0; bottom: 0;
    left: var(--st-overhang); right: var(--st-overhang); }
  .st-track:focus-visible { outline: 2px solid #ffe9a8; outline-offset: 6px; }
  .st-bar { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-50%); border-radius: 4px; }
  .st-fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; }
  .st-knob { position: absolute; top: 50%; transform: translate(-50%, -50%); border-radius: 50%;
    display: flex; align-items: center; justify-content: center; }
  .st-knob span { display: block; border-radius: 50%; }
  .st-value { flex: none; text-align: right; font-weight: 700; font-size: 16px; }
  /* A section is no box off the PC layout: its rows stay the content's own, and
     the phone's window draws exactly as it did. */
  .st-sec { display: contents; }
  /* The PC layout: the kit's lines and colours, and nothing under its text floor
     (a window scales to 0.66 at 1366). */
  .st-pc .st-sec { display: block; padding: 0 18px 16px; border: 1px solid var(--ob-line2); background: var(--ob-panel); }
  .st-pc .st-sec + .st-sec, .st-pc .st-sec-dev { margin-top: 16px; }
  .st-pc .st-heading { margin: 0 -18px; padding: 12px 18px; text-align: center; font: 700 17px Cinzel, Georgia, serif; box-shadow: inset 0 -1px 0 var(--ob-line); }
  .st-pc .st-desc { font-size: 16px; color: var(--ob-ink); }
  .st-pc .st-buttons { justify-content: space-between; }
  .st-pc .st-sublabel { font-size: 16px; color: var(--ob-muted); }
  .st-pc .st-code { font: 700 16px Cinzel, Georgia, serif; color: var(--ob-head); letter-spacing: 1px; }
  .st-pc .st-delete { font-size: 16px; }
  .st-pc .st-devbtn { font: 700 16px Cinzel, Georgia, serif; color: var(--obsidian-ink); background: var(--obsidian-fill); border: 1px solid var(--ob-line2); border-radius: 0; padding: 8px 16px; }
  .st-pc .st-audiolabel { color: var(--ob-ink); }
  /* The dialog over it, in the kit's frame. */
  .st-delpc { position: absolute; }
  .st-delbody { position: absolute; inset: 0; }
  .st-deletelayer { position: absolute; inset: 0; }
  .st-deletewin { display: contents; }
</style>
