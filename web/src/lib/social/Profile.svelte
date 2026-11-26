<script lang="ts">
  /**
   * The PROFILE window, in DOM. Replaces ProfileScene.js + its wrapper.
   *
   * REAL data throughout, straight off AccountView: the name, the player
   * level, the arena rating and the guild. Nothing on this screen is
   * fabricated except the achievements, which have NO backend of any kind —
   * see PLACEHOLDER_ACHIEVEMENTS.
   *
   * The upload and the report dialog used to live in the Phaser wrapper
   * because a scene cannot own a file picker or a DOM dialog. They live here
   * now, next to the button that triggers them.
   *
   * On the PC layout (2026-10-31) it is the kit's full window: the player on
   * the left and the achievements in a large grid on the right
   * (profileLayout.ts PC_PROFILE). The tiles keep their padlocks there too:
   * there is still no achievement system to light one. The phone
   * keeps the old window.
   */
  import { api, type AccountView, type PublicProfile } from "../api";
  import { fileToAvatarDataUrl, pickImageFile } from "../avatarUpload";
  import ReportDialog from "../ReportDialog.svelte";
  import { GOLD, GOLD_HEX, TEXT_SECONDARY, fsFromCap } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { UI_ICON } from "../ui/uiIcons";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { modalRect } from "../ui/modal";
  import { pcLayout, PC_WINDOW_INSETS } from "../pcLayout";
  import Stage from "../ui/Stage.svelte";
  import Modal from "../ui/Modal.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import Padlock from "../ui/Padlock.svelte";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcPanel from "../ui/PcPanel.svelte";
  import { PC_FULL_WINDOW } from "../ui/pcKit";
  import { playerAvatar } from "./socialArt";
  import {
    WINDOW, AVATAR, NAME, LEVEL, ACTION, CARDS, CARD_VALUE_CAP, CARD_CAPTION_SIZE,
    CARD_VALUE_PAD, ACH, TOP_BTN, GEAR_ICON_BOX, AVATAR_PHOTO, gearButtonX, fitFontSize, PC_PROFILE,
    WINDOW_NO_ACHIEVEMENTS,
  } from "./profileLayout";
  import { ACHIEVEMENTS_VISIBLE } from "../featureFlags";
  import { playerXpPercent } from "../playerXp";

  let {
    account,
    viewing = null,
    onNavigate = () => {},
    onBack = null,
    onAccountChanged = () => {},
    onError = () => {},
  }: {
    account: AccountView;
    /** Another player's public profile — when set, this is THEIR profile. */
    viewing?: PublicProfile | null;
    onNavigate?: (target: "village" | "settings") => void;
    /** Back to the window this profile was opened from (Ranking, a guild's
     *  roster). Null = opened from the village: the house alone. */
    onBack?: (() => void) | null;
    /** Called after a successful photo upload so the caller can refresh. */
    onAccountChanged?: () => void;
    /** A failed upload. App shows it in the one ErrorToast every error goes to
     *  — it used to be a small grey status line styled like "Photo updated.",
     *  which was easy to miss. */
    onError?: (message: string) => void;
  } = $props();

  const NAME_GOLD = "#f6e6c2";
  const HOME_SIZE = 52;

  /**
   * PLACEHOLDER achievement set — there is NO achievements backend in this
   * project (nothing server-side tracks or exposes them, and no achievement
   * art exists in any asset folder). This fixed list exists only so the
   * section has something to render; `unlocked` is hard-coded, NOT derived
   * from any real player state. Delete it and read a real AccountView field
   * the moment an achievements system exists.
   */
  const PLACEHOLDER_ACHIEVEMENTS = [
    { id: "first-win", label: "First Win", unlocked: true },
    { id: "first-summon", label: "First Summon", unlocked: true },
    { id: "gear-up", label: "Fully Geared", unlocked: false },
    { id: "arena-rise", label: "Arena Climber", unlocked: false },
    { id: "guild-born", label: "Guild Founder", unlocked: false },
    { id: "region-two", label: "Second Region", unlocked: false },
    { id: "tower-ten", label: "Tower Floor 10", unlocked: false },
    { id: "collector", label: "Collector", unlocked: false },
  ];

  let actionNote = $state("");
  /** The uploaded photo currently shown, so a change re-renders it. */
  let photoUrl = $state<string | null>(null);
  let reportTarget = $state<{ id: string; name: string } | null>(null);
  let resolution = $state(1);

  const who = $derived(viewing ?? account);
  const isOther = $derived(!!viewing);
  const P = PC_PROFILE;
  // ACHIEVEMENTS_VISIBLE off: both windows shrink to what is left, no empty room where the tiles stood.
  const size = ACHIEVEMENTS_VISIBLE ? WINDOW : WINDOW_NO_ACHIEVEMENTS;
  const pcRect = ACHIEVEMENTS_VISIBLE ? PC_FULL_WINDOW : P.compact;
  const panel = $derived($pcLayout ? pcRect : modalRect(size.width, size.height));

  /** An uploaded photo wins; without one, the same stand-in portrait the
   *  Ranking, the guild roster and the friend list show for this player
   *  (socialArt.ts), not a generic picture of nobody. */
  const avatarSrc = $derived(
    photoUrl ?? (who ? playerAvatar({ id: viewing ? viewing.accountId : account.id, avatarUrl: who.avatarUrl }) : "/hud/profile.png"),
  );

  const guildValue = $derived(
    who ? (who.guild ? who.guild.name.toUpperCase() : "NO GUILD") : "—",
  );

  /** The kit's own text measurement, so a long guild name steps down to fit
   *  instead of being cut. */
  let measureCtx: CanvasRenderingContext2D | null = null;
  function measureCinzel(text: string, px: number): number {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
    if (!measureCtx) return 0;
    measureCtx.font = `700 ${px}px Cinzel, Georgia, serif`;
    return measureCtx.measureText(text).width;
  }
  const guildFontSize = $derived(
    fitFontSize(guildValue, CARDS.w - CARD_VALUE_PAD, fsFromCap(CARD_VALUE_CAP), measureCinzel),
  );

  // The PC layout's left column: a name and a guild step down to fit their room.
  const nameText = $derived((who?.name || "—").toUpperCase());
  const pcNameSize = $derived(fitFontSize(nameText, P.nameMax, P.nameStart, measureCinzel, P.nameMin));
  const pcGuildSize = $derived(fitFontSize(guildValue, P.cards.valueMax, P.cards.valueStart, measureCinzel, P.cards.valueMin));
  /** Only an own account carries its XP; a public profile has no bar to draw. */
  const xpPct = $derived(viewing ? null : playerXpPercent(account.playerXp, account.playerLevel, account.playerXpPerLevel, account.playerMaxLevel));

  /** Own profile: crop the picked file to a square and upload it. */
  async function pickAvatar() {
    const file = await pickImageFile();
    if (!file) return;
    actionNote = "Uploading…";
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      const res = await api.setAvatar(dataUrl);
      actionNote = "Photo updated.";
      photoUrl = res.avatarUrl ?? null;
      onAccountChanged();
    } catch (e) {
      actionNote = "";
      onError(e instanceof Error ? e.message : "Upload failed.");
    }
  }

  /**
   * Another player's profile: open the report dialog. Five categories now, so
   * the button can no longer BE the category — what someone objects to on a
   * profile is usually the picture, but it can just as easily be the name, and
   * only they know which. Reporting never punishes the target (game/report.ts).
   */
  function reportPlayer() {
    const id = viewing?.accountId;
    if (!id) return;
    reportTarget = { id, name: viewing?.name ?? "" };
  }

  async function paint(res: number) {
    // The PC window's frames are the kit's CSS lines: nothing to bake.
    if ($pcLayout) return;
    const F = frameSrc;
    await warmTints(framePairs([["frame_slot", GOLD], ["frame_button", GOLD]]));
    await warmFrames(
      [
        { src: F("frame_rect"), w: size.width, h: size.height },
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_slot"), tint: GOLD, w: AVATAR.size, h: AVATAR.size },
        { src: F("frame_slot"), tint: GOLD, w: CARDS.w, h: CARDS.h },
        { src: F("frame_slot"), tint: GOLD, w: ACH.size, h: ACH.size },
        { src: F("frame_button"), tint: GOLD, w: ACTION.w, h: ACTION.h },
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

<Stage {panel} scrim="rgba(3, 6, 14, 0.4)" onOutside={() => (onBack ? onBack() : onNavigate("village"))} onresolution={(r) => (resolution = r)} area={$pcLayout ? PC_WINDOW_INSETS : null}>
  {#if $pcLayout}
    <PcWindow title="Profile" rect={pcRect} onClose={() => onNavigate("village")} {onBack}>
      <!-- The settings gear, beside the X. Your own profile only: there are no
           settings to open on someone else's. -->
      {#snippet right()}
        {#if !isOther}
          <button class="pf-gearbtn" aria-label="Settings" title="Settings" onclick={() => onNavigate("settings")}>
            <img src={UI_ICON.settingsGold} alt="" />
          </button>
        {/if}
      {/snippet}

      <!-- The player. -->
      <PcPanel x={P.side.x} y={P.side.y} w={P.side.w} h={P.side.h}>
        <Box x={P.photo.x} y={P.photo.y} w={P.photo.size} h={P.photo.size} frame="frame_slot" tint={GOLD}>
          <div
            class="pf-photo"
            style:left="{P.photo.inset}px" style:top="{P.photo.inset}px"
            style:width="{P.photo.size - P.photo.inset * 2}px"
            style:height="{P.photo.size - P.photo.inset * 2}px"
          >
            <img src={avatarSrc} alt="" />
          </div>
        </Box>
        <Label x={P.side.w / 2} y={P.nameY} text={nameText} size={pcNameSize} family="cinzel" weight="700" spacing={1} color="var(--ob-title)" align="center" baseline="middle" />
        <Label x={P.side.w / 2} y={P.levelY} text="LEVEL {who?.playerLevel ?? '—'}" size={17} family="cinzel" weight="700" spacing={2} color="var(--ob-head)" align="center" baseline="middle" />
        {#if xpPct !== null}
          <div class="pf-xp" style:left="{P.xp.x}px" style:top="{P.xp.y}px" style:width="{P.xp.w}px" style:height="{P.xp.h}px">
            <div class="pf-xpfill" style:width="{xpPct}%" style:background={GOLD_HEX}></div>
          </div>
        {/if}
        <!-- Your own profile changes the photo; someone else's reports them. -->
        <Box
          x={P.action.x} y={P.action.y} w={P.action.w} h={P.action.h} frame="frame_button" tint={GOLD}
          label={isOther ? "Report player" : "Change photo"}
          onclick={isOther ? reportPlayer : pickAvatar}
        >
          <Label
            x={P.action.w / 2} y={P.action.h / 2} text={isOther ? "REPORT PLAYER" : "CHANGE PHOTO"}
            size={16} family="cinzel" weight="700" spacing={1} color="var(--obsidian-ink)" align="center" baseline="middle"
          />
        </Box>
        {#if actionNote}
          <!-- Beside the button, centred on it: under it this line was easy to miss. -->
          <Label
            x={P.action.x + P.action.w + P.action.noteGap} y={P.action.y + P.action.h / 2}
            text={actionNote} size={16} color="var(--ob-muted)" baseline="middle"
          />
        {/if}
      </PcPanel>

      <!-- Both values are REAL AccountView fields; a dash only ever means the
           account itself has not loaded. A long guild name steps down, and
           wraps at the floor rather than being cut. -->
      {#each [{ value: `${who?.pvpRating ?? "—"}`, caption: "Arena Elo", size: 26, cinzel: false }, { value: guildValue, caption: "Guild", size: pcGuildSize, cinzel: true }] as card, i (card.caption)}
        <Box x={P.cards.x + i * (P.cards.w + P.cards.gap)} y={P.cards.y} w={P.cards.w} h={P.cards.h} frame="frame_slot" tint={GOLD}>
          <div class="pf-card">
            <b class:cinzel={card.cinzel} style:font-size="{card.size}px">{card.value}</b>
            <span>{card.caption}</span>
          </div>
        </Box>
      {/each}

      <!-- The achievements: hidden while ACHIEVEMENTS_VISIBLE is off (featureFlags.ts). -->
      {#if ACHIEVEMENTS_VISIBLE}
      <PcPanel x={P.grid.x} y={P.grid.y} w={P.grid.w} h={P.grid.h} title="Achievements">
        {#each PLACEHOLDER_ACHIEVEMENTS as ach, i (ach.id)}
          {@const tx = P.grid.pad + (i % 4) * (P.grid.tileW + P.grid.tileGap)}
          {@const ty = P.grid.headH + P.grid.pad + Math.floor(i / 4) * (P.grid.tileH + P.grid.tileGap)}
          <!-- Locked, every one of them: see the phone's tiles below. -->
          <Box x={tx} y={ty} w={P.grid.tileW} h={P.grid.tileH} frame="frame_slot" tint={GOLD} label={ach.label}>
            <Padlock cx={P.grid.tileW / 2} cy={P.grid.tileH / 2 - 24} scale={P.lockScale} />
            <Label x={P.grid.tileW / 2} y={P.grid.tileH / 2 + 62} text={ach.label} size={16} family="cinzel" weight="700" color="var(--ob-muted)" align="center" baseline="middle" />
          </Box>
        {/each}
      </PcPanel>
      {/if}
    </PcWindow>
  {:else}
  <Modal width={size.width} height={size.height} title="PROFILE" onClose={() => onNavigate("village")} {onBack}>
    <!-- The settings gear, immediately left of the home button. Your own
         profile only: there are no settings to open on someone else's. -->
    {#if !isOther}
      <Box
        x={gearButtonX(size.width)} y={TOP_BTN.marginT} w={TOP_BTN.size} h={TOP_BTN.size}
        frame="frame_slot" tint={GOLD} label="Settings" onclick={() => onNavigate("settings")}
      >
        <img
          class="pf-gear" src={UI_ICON.settingsGold} alt=""
          style:left="{TOP_BTN.size / 2 - GEAR_ICON_BOX / 2}px"
          style:top="{TOP_BTN.size / 2 - GEAR_ICON_BOX / 2}px"
          style:width="{GEAR_ICON_BOX}px" style:height="{GEAR_ICON_BOX}px"
        />
      </Box>
    {/if}

    <!-- avatar: the photo sits inside the frame's gold line (AVATAR_PHOTO),
         rounded, then cover-fitted so it is never squashed -->
    <Box x={AVATAR.x} y={AVATAR.y} w={AVATAR.size} h={AVATAR.size} frame="frame_slot" tint={GOLD}>
      <div
        class="pf-photo"
        style:left="{AVATAR_PHOTO.inset}px" style:top="{AVATAR_PHOTO.inset}px"
        style:width="{AVATAR.size - AVATAR_PHOTO.inset * 2}px"
        style:height="{AVATAR.size - AVATAR_PHOTO.inset * 2}px"
        style:border-radius="{AVATAR_PHOTO.radius}px"
      >
        <img src={avatarSrc} alt="" />
      </div>
    </Box>

    <Label
      x={NAME.x} y={NAME.y} text={(who?.name || "—").toUpperCase()}
      size={fsFromCap(NAME.cap)} family="cinzel" weight="700" spacing={1} color={NAME_GOLD}
    />
    <Label
      x={LEVEL.x} y={LEVEL.y} text="LEVEL {who?.playerLevel ?? '—'}"
      size={LEVEL.size} weight="700" spacing={2} color={GOLD_HEX}
    />

    <!-- Your own profile changes the photo; someone else's reports them. Never
         both: you cannot report yourself, or change their picture. -->
    <Box
      x={ACTION.x} y={ACTION.y} w={ACTION.w} h={ACTION.h} frame="frame_button" tint={GOLD}
      label={isOther ? "Report player" : "Change photo"}
      onclick={isOther ? reportPlayer : pickAvatar}
    >
      <Label
        x={ACTION.w / 2} y={ACTION.h / 2} text={isOther ? "REPORT PLAYER" : "CHANGE PHOTO"}
        size={13} weight="700" spacing={1.2} color="#ffffff" align="center" baseline="middle"
      />
    </Box>
    {#if actionNote}
      <Label
        x={ACTION.x + ACTION.w + ACTION.noteGap} y={ACTION.y + ACTION.h / 2}
        text={actionNote} size={ACTION.noteSize} color={TEXT_SECONDARY} baseline="middle"
      />
    {/if}

    <!-- Both values are REAL AccountView fields; a dash only ever means the
         account itself has not loaded. -->
    {#each [{ value: `${who?.pvpRating ?? "—"}`, caption: "ARENA ELO", size: fsFromCap(CARD_VALUE_CAP) }, { value: guildValue, caption: "GUILD", size: guildFontSize }] as card, i (card.caption)}
      {@const cx = CARDS.x + i * (CARDS.w + CARDS.gap)}
      <Box x={cx} y={CARDS.y} w={CARDS.w} h={CARDS.h} frame="frame_slot" tint={GOLD}>
        <Label
          x={CARDS.w / 2} y={44} text={card.value} size={card.size}
          family="cinzel" weight="700" color={NAME_GOLD} align="center" baseline="middle"
        />
        <Label
          x={CARDS.w / 2} y={82} text={card.caption} size={CARD_CAPTION_SIZE}
          weight="700" spacing={2} color={TEXT_SECONDARY} align="center" baseline="middle"
        />
      </Box>
    {/each}

    {#if ACHIEVEMENTS_VISIBLE}
    <Label
      x={ACH.headingX} y={ACH.headingY} text="ACHIEVEMENTS" size={ACH.headingSize}
      weight="700" spacing={2.5} color={TEXT_SECONDARY}
    />
    <!-- EVERY tile shows the padlock for now. The unlocked look is deliberately
         not drawn: there is no achievements backend, so "unlocked" would not
         mean anything. `unlocked` is still carried in the data, so restoring a
         real look later is a change to this block alone. -->
    {#each PLACEHOLDER_ACHIEVEMENTS as ach, i (ach.id)}
      {@const ax = ACH.tileX + i * ACH.spacing}
      <Box x={ax} y={ACH.tileY} w={ACH.size} h={ACH.size} frame="frame_slot" tint={GOLD} label={ach.label}>
        <Padlock cx={ACH.size / 2} cy={ACH.size / 2} />
      </Box>
    {/each}
    {/if}
  </Modal>
  {/if}
</Stage>

{#if reportTarget}
  <ReportDialog
    targetId={reportTarget.id}
    targetName={reportTarget.name}
    preset="inappropriate-profile"
    onClose={() => (reportTarget = null)}
  />
{/if}

<style>
  /* the kit's gear in the house's gold: GEAR_ICON_FILTER baked into its own file */
  .pf-gear { position: absolute; display: block; object-fit: contain; pointer-events: none; }
  .pf-photo { position: absolute; overflow: hidden; pointer-events: none; }
  /* cover-fit: fill the square, crop the overflow, never squash a photo */
  .pf-photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
  /* ---- the PC window ---- */
  .pf-gearbtn {
    flex: none; width: 42px; height: 42px; display: grid; place-items: center; padding: 0; border: 1px solid var(--ob-line2); border-radius: 0;
    background: rgba(0, 0, 0, 0.25); cursor: var(--cursor-pointer);
  }
  .pf-gearbtn:hover { background: var(--ob-hover); }
  .pf-gearbtn img { display: block; width: 26px; height: 26px; object-fit: contain; }
  .pf-xp { position: absolute; border-radius: 4px; background: rgba(2, 6, 14, 0.7); box-shadow: inset 0 0 0 1px var(--ob-line); pointer-events: none; }
  .pf-xpfill { height: 100%; border-radius: 4px; }
  .pf-card {
    position: absolute; inset: 0; padding: 0 12px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    text-align: center; pointer-events: none;
  }
  .pf-card b { font: 800 26px/1.15 Manrope, sans-serif; color: var(--ob-ink); font-variant-numeric: tabular-nums; }
  .pf-card b.cinzel { font-family: Cinzel, Georgia, serif; font-weight: 700; line-height: 1.1; }
  .pf-card span { font: 600 16px/1.15 Manrope, sans-serif; color: var(--ob-muted); }
</style>
