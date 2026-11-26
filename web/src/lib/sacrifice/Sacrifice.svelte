<script lang="ts">
  /**
   * The SACRIFICE HALL, in DOM - ONE window (redesign, 2026-10-11;
   * sacrificeLayout.ts has the sketch it follows).
   *
   * Top left: the hero that RECEIVES the XP, its name, level and XP bar, and
   * under it the small frames of the heroes about to be fed. Top right: every
   * hero that can be fed, lowest level first - a press picks it, a second
   * press puts it back, at most MAX_FODDER at once. Bottom: the HEROES bar,
   * Heroes' own, which picks the receiver; a second press on the receiver
   * empties the slot.
   *
   * Every reward number comes from the server's own quote endpoints and is
   * shown verbatim - the XP bar included, which draws the server's projection
   * of where the receiver ends up (progression.ts, projectHeroXp). A fielded
   * hero is drawn in the grid but never selectable, because the server would
   * refuse it; it may still RECEIVE the XP.
   *
   * The PC layout draws the same state and the same functions as a two-column
   * window with ONE grid of heroes (pcSacrificeLayout.ts); elsewhere nothing
   * changes.
   */
  import type { AccountView } from "../api";
  import {
    GOLD, GOLD_HEX, GOLD_ACTIVE, GOLD_DIM, TEXT_UNIFIED, TEXT_SECONDARY, TEXT_DIM,
    HEROES_BAR, fsFromCap,
  } from "../equipment/shared.js";
  import { warmHeroAvatars, barAvatarSpecs } from "../ui/heroAvatar";
  import { hudIconUrl } from "../shop/shopOffers";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import HomeButton from "../ui/HomeButton.svelte";
  import { pcLayout, PC_WINDOW_INSETS } from "../pcLayout";
  import HeroTile from "../ui/HeroTile.svelte";
  import LevelArrow from "../ui/LevelArrow.svelte";
  import HeroesBar, { DIVIDER_INSET, DIVIDER_H, CHEVRON_SRC } from "../ui/HeroesBar.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import Padlock from "../ui/Padlock.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcTabs from "../ui/PcTabs.svelte";
  import PcPanel from "../ui/PcPanel.svelte";
  import PcEmpty from "../ui/PcEmpty.svelte";
  import { PC_FULL_WINDOW } from "../ui/pcKit";
  import { DEFAULT_CONFIG } from "../../../../src/game/config";
  import { UI_ICON } from "../ui/uiIcons";
  import {
    PANEL, TARGET, FODDER_ROW, BUTTONS, GRID, MAX_FODDER, TITLE_CAP, HOME_SIZE,
    EMPTY_TARGET, EMPTY_GRID,
    fmt, isLocked, lockLabel, confirmBody, confirmNote, sellConfirmBody,
    sacrificeHeroes, fodderCandidates, barHeroes, toggleFodder, xpBar, keepLock, quoteLabel,
    type XpProjection,
  } from "./sacrificeLayout";
  import {
    RECEIVER_PANEL, SLOTS_PANEL, RESULT_PANEL, RIGHT as PC_RIGHT, RECEIVER, SLOTS, slotX, slotY, RESULT_ROWS, ACTIONS, PICKER,
    GRID_MODES, EMPTY_RECEIVER, type GridMode,
  } from "./pcSacrificeLayout";

  let {
    account,
    onNavigate = () => {},
    onSacrifice,
    onSell,
    onQuoteSacrifice,
    onQuoteSell,
  }: {
    account: AccountView;
    onNavigate?: (target: "village") => void;
    onSacrifice: (targetId: string, fodderIds: string[]) => void;
    onSell: (heroIds: string[]) => void;
    onQuoteSacrifice: (ids: string[], targetId?: string | null) => Promise<{ xp: number; projection?: XpProjection } | null>;
    onQuoteSell: (ids: string[]) => Promise<{ gold: number } | null>;
  } = $props();

  let resolution = $state(1);
  /** instanceId of the hero that RECEIVES xp. Empty until the player picks one. */
  let targetId = $state<string | null>(null);
  /** The multi-select, in the order it was picked. */
  let selected = $state<string[]>([]);
  /** The bar's page. */
  let barPage = $state(0);
  /** PC: what a press on the one grid does. It opens on the receiver, the first thing to choose. */
  let gridMode = $state<GridMode>("receiver");
  /** A pending confirmation. */
  let confirm = $state<{ kind: "sacrifice" | "sell"; ids: string[] } | null>(null);
  /** Server-quoted totals for the current selection. null = not answered yet. */
  let quotedXp = $state<number | null>(null);
  let quotedGold = $state<number | null>(null);
  let projection = $state<XpProjection | null>(null);
  let quoteSeq = 0;
  /** A ninth pick was refused: the heading says why for a moment. */
  let refusedAt = $state(0);

  const heroes = $derived(sacrificeHeroes(account));
  const heroById = (id: string | null) =>
    (id ? heroes.find((h) => h.instanceId === id) : null) ?? null;
  const target = $derived(heroById(targetId));
  const grid = $derived(fodderCandidates(heroes, targetId));
  const bar = $derived(barHeroes(heroes));
  const fodder = $derived(selected.map((id) => heroById(id)).filter((h) => h !== null));
  const model = $derived(xpBar(projection, selected.length ? quotedXp : null));
  const targetCapped = $derived(!!target && target.level >= (target.maxLevel ?? Infinity));
  const canSacrifice = $derived(!!target && !targetCapped && selected.length > 0);
  const canSell = $derived(selected.length > 0);
  // Both buttons take the picked heroes away: too few left is the server's
  // refusal, so it is a lock here (keepLock).
  const keepLocked = $derived(keepLock(account.heroes?.length ?? 0, selected.length, DEFAULT_CONFIG.fuse.minHeroesKept));

  // A receiver that is gone (sold elsewhere, or a refresh without it) empties the slot.
  $effect(() => {
    if (targetId && !heroById(targetId)) { targetId = null; refreshQuotes(); }
  });
  // Selections whose hero no longer exists go with them.
  $effect(() => {
    const live = selected.filter((id) => heroById(id));
    if (live.length !== selected.length) { selected = live; refreshQuotes(); }
  });

  function toggle(id: string) {
    const r = toggleFodder(selected, id, MAX_FODDER);
    if (r.refused) { refusedAt = Date.now(); setTimeout(() => (refusedAt = 0), 1800); return; }
    selected = r.selected;
    refreshQuotes();
  }

  /** A press on the bar: that hero receives the XP - or, pressed again, stops. */
  function pickTarget(index: number) {
    const h = bar[index];
    if (!h) return;
    if (h.instanceId === targetId) {
      targetId = null;
    } else {
      targetId = h.instanceId;
      selected = selected.filter((x) => x !== h.instanceId); // it can no longer be fodder
    }
    refreshQuotes();
  }

  /**
   * PC: a press on the grid in its receiver tab is the bar's press. A receiver
   * chosen hands the grid to the next thing to choose; a press that empties
   * the slot stays, because the next thing to choose is another receiver.
   */
  function pickReceiver(id: string) {
    const index = bar.findIndex((h) => h.instanceId === id);
    if (index < 0) return;
    pickTarget(index);
    if (targetId) gridMode = "fodder";
  }

  /** PC: the receiver's own tile empties the slot and asks for another. */
  function clearReceiver() {
    targetId = null;
    gridMode = "receiver";
    refreshQuotes();
  }

  /**
   * Ask the SERVER what the current selection is worth, and where it takes the
   * receiver. Every quote is dropped first so a stale number is never shown
   * beside a changed selection, and a late answer for an older one is ignored.
   */
  function refreshQuotes() {
    quotedXp = null;
    quotedGold = null;
    projection = null;
    const ids = [...selected];
    const tid = targetId;
    if (ids.length === 0 && !tid) return;
    const seq = ++quoteSeq;
    void onQuoteSacrifice(ids, tid).then((r) => {
      if (seq === quoteSeq) { quotedXp = r ? r.xp : null; projection = r?.projection ?? null; }
    }, () => {});
    if (ids.length === 0) return;
    void onQuoteSell(ids).then((r) => {
      if (seq === quoteSeq) quotedGold = r ? r.gold : null;
    }, () => {});
  }

  function askConfirm(kind: "sacrifice" | "sell", ids: string[]) {
    if (!ids.length) return;
    confirm = { kind, ids };
  }

  function runConfirm() {
    const pending = confirm;
    confirm = null;
    if (!pending) return;
    if (pending.kind === "sacrifice") onSacrifice(targetId!, pending.ids);
    else onSell(pending.ids);
    selected = [];
    refreshQuotes();
  }

  const confirmNames = $derived(
    (confirm?.ids ?? []).map((id) => heroById(id)?.name || id),
  );

  // The receiver's level moves after a sacrifice: ask again once the account
  // says so, keyed on the VALUE (the account is a new object every refresh).
  const targetLevel = $derived(target?.level ?? null);
  $effect(() => {
    void targetLevel;
    if (targetId && selected.length === 0) refreshQuotes();
  });

  /** The phone's frames; a PC kit window draws its own as CSS lines (ui/pcKit.ts). */
  async function paintFrames(res: number) {
    const F = frameSrc;
    await warmTints(framePairs([
      ["frame_rect", GOLD], ["frame_slot", GOLD], ["frame_slot", GOLD_ACTIVE],
      ["frame_slot", GOLD_DIM], ["frame_button", GOLD_ACTIVE], ["frame_button", GOLD_DIM],
    ]).concat([[CHEVRON_SRC, GOLD], [frameSrc("divider"), GOLD]]));
    await warmFrames(
      [
        { src: F("frame_rect"), tint: GOLD, w: PANEL.w, h: PANEL.h },
        { src: F("frame_rect"), w: 620, h: 300 }, // the shared confirm window
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_button"), tint: GOLD_ACTIVE, w: BUTTONS.w, h: BUTTONS.h },
        { src: F("frame_button"), tint: GOLD_DIM, w: BUTTONS.w, h: BUTTONS.h },
        { src: F("frame_button"), tint: GOLD_ACTIVE, w: 240, h: 58 }, // confirm's buttons
        { src: F("frame_slot"), tint: GOLD, w: TARGET.slot, h: TARGET.slot },
        { src: F("frame_slot"), tint: GOLD, w: GRID.size, h: GRID.size },
        { src: F("frame_slot"), tint: GOLD_DIM, w: GRID.size, h: GRID.size },
        { src: F("frame_slot"), tint: GOLD, w: HEROES_BAR.tileSize, h: HEROES_BAR.tileSize },
        { src: F("frame_slot"), tint: GOLD_ACTIVE, w: HEROES_BAR.tileSize, h: HEROES_BAR.tileSize },
        { src: F("frame_slot"), tint: GOLD_ACTIVE, w: GRID.size, h: GRID.size },
        // the small frames of the heroes about to be fed, and their empty slots
        { src: F("frame_slot"), tint: GOLD, w: FODDER_ROW.size, h: FODDER_ROW.size },
        { src: F("divider"), tint: GOLD, w: HEROES_BAR.dividerW, h: DIVIDER_H, inset: DIVIDER_INSET },
      ],
      res,
    );
    bumpPaint();
  }

  async function paint(res: number) {
    if (!$pcLayout) await paintFrames(res);
    // The grid, after the frames so the window is up while it paints.
    await warmHeroAvatars(heroes.filter((h) => h.avatarUrl).map((h) => ({
      ...avatarSpec(h, GRID.size),
      // a locked grid hero is a dimmed tile: its avatar is painted dimmed
      ...(isLocked(h) ? { dim: true } : {}),
    })), bumpPaint);
  }

  const avatarSpec = (h: { avatarUrl?: string | null; avatarMaskUrl?: string | null; heroId: string; element?: string | null }, size: number) => ({
    avatarUrl: h.avatarUrl!, avatarMaskUrl: h.avatarMaskUrl, seedId: h.heroId,
    element: h.element ?? null, size, framed: true,
  });
  // The receiver shows ONE hero, so it is painted for that hero when shown.
  $effect(() => {
    const t = target;
    if (t?.avatarUrl && !$pcLayout) void warmHeroAvatars([avatarSpec(t, TARGET.slot)], bumpPaint);
  });
  // The bar: the page in view and the next, as Heroes does. The PC layout has no bar.
  $effect(() => {
    if ($pcLayout) return;
    void warmHeroAvatars(barAvatarSpecs(bar.map((h) => ({ ...h, element: h.element ?? null })), barPage, HEROES_BAR.tileCount, HEROES_BAR.tileSize), bumpPaint);
  });
  // PC: the receiver tab draws a fielded hero undimmed, a size paint() warms
  // only for the heroes that can be fed; the slots draw the picked at their own.
  $effect(() => {
    if (!$pcLayout) return;
    const shown = gridMode === "receiver" ? bar.filter((h) => h.avatarUrl).map((h) => avatarSpec(h, GRID.size)) : [];
    const picked = fodder.filter((h) => h.avatarUrl).map((h) => avatarSpec(h, SLOTS.size));
    void warmHeroAvatars([...shown, ...picked], bumpPaint);
  });

  $effect(() => {
    const res = resolution;
    void paint(res);
  });

  const tx = TARGET.x + TARGET.slot + TARGET.textGap;
  const ty = TARGET.slotY;
  const barX = tx;
  const barW = TARGET.x + TARGET.slot + TARGET.textGap + TARGET.textW - barX;
  const gridRows = $derived(Math.ceil(grid.length / GRID.cols));

  /** The one grid's list: both of the phone's lists, in their own orders. */
  const pcGrid = $derived(gridMode === "receiver" ? bar : grid);
  const pcGridRows = $derived(Math.ceil(pcGrid.length / PICKER.cols));
  const pcMode = $derived(GRID_MODES.find((m) => m.key === gridMode)!);
  const pcRefused = $derived(!!refusedAt && gridMode === "fodder");
</script>

{#if $pcLayout}
  <!-- The kit's full window, beside the village HUD (ui/PcWindow.svelte). -->
  <Stage
    panel={PC_FULL_WINDOW} scrim="rgba(3, 6, 14, 0.4)" area={PC_WINDOW_INSETS}
    onOutside={() => onNavigate("village")}
    onresolution={(r) => (resolution = r)}
  >
    <PcWindow title="Sacrifice Hall" onClose={() => onNavigate("village")} rect={PC_FULL_WINDOW}>
      {#snippet tabs()}
        <PcTabs tabs={GRID_MODES} active={gridMode} onSelect={(k) => (gridMode = k as GridMode)} />
      {/snippet}

      <!-- ── left: what is about to happen ─────────────────────────────── -->
      <PcPanel x={RECEIVER_PANEL.x} y={RECEIVER_PANEL.y} w={RECEIVER_PANEL.w} h={RECEIVER_PANEL.h} title="Receives the XP">
        {#if !target}
          <Box
            x={RECEIVER.tileX} y={RECEIVER.tileY} w={RECEIVER.tile} h={RECEIVER.tile} frame="frame_slot" tint={GOLD}
            label="Choose the hero that receives the XP" onclick={() => (gridMode = "receiver")}
          />
          <div class="sc-pc-empty" style:left="{RECEIVER.textX}px" style:top="{RECEIVER.tileY}px" style:width="{RECEIVER.textW}px" style:height="{RECEIVER.tile}px">{EMPTY_RECEIVER}</div>
        {:else}
          <HeroTile
            x={RECEIVER.tileX} y={RECEIVER.tileY} size={RECEIVER.tile} hero={target}
            inset={Math.round(RECEIVER.tile * 0.13)} glyphSize={Math.round(RECEIVER.tile * 0.3)}
            level={target.level}
            label="Remove {target.name} and choose another" onclick={clearReceiver}
          />
          <div class="sc-pc-name" style:left="{RECEIVER.textX}px" style:top="{RECEIVER.nameY}px" style:width="{RECEIVER.textW}px">{target.name || "?"}</div>
          <div class="sc-level sc-pc-level" style:left="{RECEIVER.textX}px" style:top="{RECEIVER.levelY}px">
            <span>Lv. {target.level}</span>
            {#if model && model.levelsGained > 0}
              <span class="sc-arrow"><LevelArrow h={16} /></span>
              <span class="sc-levelto">Lv. {target.level + model.levelsGained}</span>
            {/if}
          </div>
          <div
            class="sc-bar sc-pc-bar" style:left="{RECEIVER.textX}px" style:top="{RECEIVER.barY}px"
            style:width="{RECEIVER.textW}px" style:height="{RECEIVER.barH}px"
          >
            {#if model}
              <div class="sc-bar-base" style:width="{model.base * 100}%"></div>
              <div class="sc-bar-fill" class:capped={model.atCap} style:left="{model.base * 100}%" style:width="{model.fill * 100}%"></div>
            {/if}
          </div>
          <div class="sc-numbers sc-pc-numbers" style:left="{RECEIVER.textX}px" style:top="{RECEIVER.numbersY}px" style:width="{RECEIVER.textW}px">
            <span>{model ? model.progress : "…"}</span>
          </div>
          {#if targetCapped}
            <div class="sc-note" style:left="{RECEIVER.noteX}px" style:top="{RECEIVER.noteY}px" style:width="{RECEIVER.noteW}px">
              At the level cap. Choose another hero to receive the XP.
            </div>
          {:else if model && model.atCap && selected.length > 0}
            <div class="sc-note" style:left="{RECEIVER.noteX}px" style:top="{RECEIVER.noteY}px" style:width="{RECEIVER.noteW}px">
              Reaches the level cap. XP past it is lost.
            </div>
          {/if}
        {/if}
      </PcPanel>

      <PcPanel x={SLOTS_PANEL.x} y={SLOTS_PANEL.y} w={SLOTS_PANEL.w} h={SLOTS_PANEL.h} title="To be sacrificed">
        {#snippet aside()}<span class="sc-pc-count">{selected.length} / {MAX_FODDER}</span>{/snippet}
        {#each Array.from({ length: MAX_FODDER }, (_, i) => i) as i (i)}
          {@const h = fodder[i] ?? null}
          {#if h}
            <HeroTile
              x={slotX(i)} y={slotY(i)} size={SLOTS.size} hero={h}
              inset={Math.round(SLOTS.size * 0.13)} glyphSize={Math.round(SLOTS.size * 0.3)}
              level={h.level}
              label="Put {h.name} back" onclick={() => toggle(h.instanceId)}
            />
          {:else}
            <Box x={slotX(i)} y={slotY(i)} w={SLOTS.size} h={SLOTS.size} frame="frame_slot" tint={GOLD_DIM} />
          {/if}
        {/each}
      </PcPanel>

      <!-- The server's quotes, verbatim: a dash with nothing picked, "…" until it answers. -->
      <PcPanel x={RESULT_PANEL.x} y={RESULT_PANEL.y} w={RESULT_PANEL.w} h={RESULT_PANEL.h} title="Result">
        {#each [
          { key: "Sacrifice gives", value: quoteLabel(quotedXp, selected.length, "XP") },
          { key: "Sale pays", value: quoteLabel(quotedGold, selected.length, "gold") },
        ] as row, i (row.key)}
          <div class="sc-pc-result" style:left="{RESULT_ROWS.x}px" style:top="{RESULT_ROWS.y + i * RESULT_ROWS.rowH}px" style:width="{RESULT_ROWS.w}px" style:height="{RESULT_ROWS.rowH}px">
            <span>{row.key}</span><b class:sc-pc-result-on={selected.length > 0}>{row.value}</b>
          </div>
        {/each}

        {#each [
          { label: "SACRIFICE ALL", x: ACTIONS.x, on: canSacrifice, run: () => askConfirm("sacrifice", [...selected]) },
          { label: "SELL ALL", x: ACTIONS.x + ACTIONS.w + ACTIONS.gap, on: canSell, run: () => askConfirm("sell", [...selected]) },
        ] as action (action.label)}
          <Box
            x={action.x} y={ACTIONS.y} w={ACTIONS.w} h={ACTIONS.h} frame="frame_button"
            tint={action.on ? GOLD : GOLD_DIM}
            label={action.label} disabled={!action.on}
            lock={keepLocked}
            onclick={action.on ? action.run : null}
          >
            <Label
              x={ACTIONS.w / 2} y={ACTIONS.h / 2} text={action.label} size={17} family="cinzel" weight="700"
              color={action.on ? "var(--obsidian-ink)" : TEXT_DIM} align="center" baseline="middle"
            />
          </Box>
        {/each}
      </PcPanel>

      <!-- ── right: the one grid; the tab in the title row says what a press on it does ── -->
      <PcPanel x={PC_RIGHT.x} y={PC_RIGHT.y} w={PC_RIGHT.w} h={PC_RIGHT.h} title={pcMode.title}>
        {#snippet aside()}<span class="sc-pc-hint" class:sc-pc-refused={pcRefused}>{pcRefused ? `Up to ${MAX_FODDER} heroes at a time` : pcMode.hint}</span>{/snippet}
        {#if pcGrid.length === 0}
          <PcEmpty x={0} y={0} w={PC_RIGHT.w} h={PC_RIGHT.h} title={EMPTY_GRID[0]} text={EMPTY_GRID[1] ?? ""} />
        {:else}
          <ScrollList x={PICKER.x} y={PICKER.y} w={PICKER.w + PICKER.bar} h={PICKER.h} label="Heroes">
            <div class="sc-grid" style:width="{PICKER.w}px" style:height="{pcGridRows * PICKER.spacing - PICKER.gap}px">
              {#each pcGrid as hero, i (hero.instanceId)}
                {@const x = (i % PICKER.cols) * PICKER.spacing}
                {@const y = Math.floor(i / PICKER.cols) * PICKER.spacing}
                {@const asReceiver = gridMode === "receiver"}
                {@const locked = !asReceiver && isLocked(hero)}
                {@const order = selected.indexOf(hero.instanceId)}
                {@const lit = asReceiver ? hero.instanceId === targetId : order >= 0}
                <HeroTile
                  {x} {y} size={PICKER.size} {hero} dim={locked} selected={lit}
                  dot={asReceiver && !!hero.favorite}
                  inset={Math.round(PICKER.size * 0.13)} glyphSize={Math.round(PICKER.size * 0.3)}
                  level={hero.level}
                  label={asReceiver
                    ? (lit ? `Remove ${hero.name} as the receiver` : `Choose ${hero.name} to receive the XP`)
                    : locked ? `${hero.name} - ${lockLabel(hero)}` : `${order >= 0 ? "Unselect" : "Select"} ${hero.name}`}
                  onclick={asReceiver ? () => pickReceiver(hero.instanceId) : locked ? null : () => toggle(hero.instanceId)}
                />
                {#if locked}
                  <div class="sc-lock" style:left="{x}px" style:top="{y}px" style:width="{PICKER.size}px" style:height="{PICKER.size}px">
                    <Padlock cx={PICKER.size / 2} cy={PICKER.size / 2 - 4} scale={0.8} />
                  </div>
                {:else if lit}
                  <div class="sc-pick" style:left="{x}px" style:top="{y}px" style:width="{PICKER.size}px" style:height="{PICKER.size}px">
                    <img src={UI_ICON.checkmark} alt="" aria-hidden="true" width={Math.round(PICKER.size * 0.6)} height={Math.round(PICKER.size * 0.6)} />
                  </div>
                {/if}
              {/each}
            </div>
          </ScrollList>
        {/if}
      </PcPanel>

      <!-- A kit panel's fill is see-through, the Confirm's too: the window goes dark under what stands over it. -->
      {#if confirm}<div class="sc-pc-dim"></div>{/if}
    </PcWindow>
  </Stage>
{:else}
<!-- Elsewhere the whole screen, as it always was. -->
<Stage
  panel={PANEL}
  onOutside={() => onNavigate("village")}
  onresolution={(r) => (resolution = r)}
>
  <Box x={PANEL.x} y={PANEL.y} w={PANEL.w} h={PANEL.h} frame="frame_rect" tint={GOLD} backdrop>
    <Label
      x={40} y={34} text="SACRIFICE HALL" size={fsFromCap(TITLE_CAP)}
      family="cinzel" weight="700" color={GOLD_HEX}
    />
    <HomeButton x={PANEL.w - 74} y={26} size={HOME_SIZE} onclick={() => onNavigate("village")} />
    <!-- The gold rides the home button's own row, centred on it - the same
         box, so the two can never sit on different lines again (it was 14px
         above the button and the title). -->
    <div
      class="sc-gold" style:right="{74 + 24}px" style:top="26px" style:height="{HOME_SIZE}px"
      style:color={GOLD_HEX}
    >
      <img src={hudIconUrl("gold")} alt="" />
      <span>{fmt(account.gold)}</span>
    </div>
  </Box>

  <!-- ── the receiver ─────────────────────────────────────────────────── -->
  <Label
    x={TARGET.x} y={TARGET.headingY} text="RECEIVES THE XP"
    size={20} family="cinzel" weight="700" color={TEXT_SECONDARY}
  />
  {#if !target}
    <Box x={TARGET.x} y={ty} w={TARGET.slot} h={TARGET.slot} frame="frame_slot" tint={GOLD} />
    <div class="sc-hint" style:left="{tx}px" style:top="{ty + 40}px" style:width="{TARGET.textW}px">
      {EMPTY_TARGET}
    </div>
  {:else}
    <HeroTile
      x={TARGET.x} y={ty} size={TARGET.slot} hero={target}
      inset={Math.round(TARGET.slot * 0.13)} glyphSize={Math.round(TARGET.slot * 0.3)}
      level={target.level}
      label="{target.name} - press again in the bar to remove"
    />
    <Label
      x={tx} y={ty + TARGET.nameDY} text={(target.name || "?").toUpperCase()}
      size={36} family="cinzel" weight="700" color={TEXT_UNIFIED}
    />
    <!-- Level, and where the selection takes it. -->
    <div class="sc-level" style:left="{tx}px" style:top="{ty + TARGET.levelDY}px">
      <span>Lv. {target.level}</span>
      {#if model && model.levelsGained > 0}
        <span class="sc-arrow"><LevelArrow h={18} /></span>
        <span class="sc-levelto">Lv. {target.level + model.levelsGained}</span>
      {/if}
    </div>

    <div
      class="sc-bar" style:left="{barX}px" style:top="{ty + TARGET.barDY}px"
      style:width="{barW}px" style:height="{TARGET.barH}px"
    >
      {#if model}
        <div class="sc-bar-base" style:width="{model.base * 100}%"></div>
        <div
          class="sc-bar-fill" class:capped={model.atCap}
          style:left="{model.base * 100}%" style:width="{model.fill * 100}%"
        ></div>
      {/if}
    </div>
    <div class="sc-numbers" style:left="{tx}px" style:top="{ty + TARGET.numbersDY}px" style:width="{TARGET.textW}px">
      <span>{model ? model.progress : "…"}</span>
      {#if selected.length > 0}
        <span class="sc-gain">{quotedXp === null ? "…" : `+${fmt(quotedXp)} XP`}</span>
      {/if}
    </div>
    {#if targetCapped}
      <div class="sc-note" style:left="{tx}px" style:top="{ty + TARGET.noteDY}px" style:width="{TARGET.textW}px">
        At the level cap. Choose another hero to receive the XP.
      </div>
    {:else if model && model.atCap && selected.length > 0}
      <div class="sc-note" style:left="{tx}px" style:top="{ty + TARGET.noteDY}px" style:width="{TARGET.textW}px">
        Reaches the level cap. XP past it is lost.
      </div>
    {/if}
  {/if}

  <!-- ── the heroes about to be fed ─────────────────────────────────────── -->
  <Label
    x={FODDER_ROW.x} y={FODDER_ROW.headingY} text="TO BE SACRIFICED  {selected.length} / {MAX_FODDER}"
    size={18} family="cinzel" weight="700" color={TEXT_SECONDARY}
  />
  {#each Array.from({ length: MAX_FODDER }, (_, i) => i) as i (i)}
    {@const h = fodder[i] ?? null}
    {@const x = FODDER_ROW.x + i * (FODDER_ROW.size + FODDER_ROW.gap)}
    {#if h}
      <HeroTile
        {x} y={FODDER_ROW.y} size={FODDER_ROW.size} hero={h}
        inset={Math.round(FODDER_ROW.size * 0.13)} glyphSize={Math.round(FODDER_ROW.size * 0.3)}
        level={h.level}
        label="Put {h.name} back" onclick={() => toggle(h.instanceId)}
      />
    {:else}
      <!-- An empty slot is a bare frame, never a hole: the row keeps its shape. -->
      <Box {x} y={FODDER_ROW.y} w={FODDER_ROW.size} h={FODDER_ROW.size} frame="frame_slot" tint={GOLD_DIM} />
    {/if}
  {/each}

  {#each [
    { label: "SACRIFICE ALL", x: BUTTONS.x, on: canSacrifice, run: () => askConfirm("sacrifice", [...selected]) },
    { label: "SELL ALL", x: BUTTONS.x + BUTTONS.w + BUTTONS.gap, on: canSell, run: () => askConfirm("sell", [...selected]) },
  ] as action (action.label)}
    <Box
      x={action.x} y={BUTTONS.y} w={BUTTONS.w} h={BUTTONS.h} frame="frame_button"
      tint={action.on ? GOLD_ACTIVE : GOLD_DIM}
      label={action.label} disabled={!action.on}
      lock={keepLocked}
      onclick={action.on ? action.run : null}
    >
      <Label
        x={BUTTONS.w / 2} y={BUTTONS.h / 2} text={action.label} size={20} family="cinzel" weight="700"
        color={action.on ? TEXT_UNIFIED : TEXT_DIM} align="center" baseline="middle"
      />
    </Box>
  {/each}

  <!-- ── the heroes that can be fed ─────────────────────────────────────── -->
  <Label
    x={GRID.x} y={GRID.headingY} text="CHOOSE HEROES TO SACRIFICE"
    size={20} family="cinzel" weight="700" color={TEXT_SECONDARY}
  />
  <Label
    x={GRID.x + GRID.w} y={GRID.headingY + 2} align="right"
    text={refusedAt ? `Up to ${MAX_FODDER} heroes at a time` : "Lowest level first"}
    size={16} color={refusedAt ? "#ff9a7a" : TEXT_DIM}
  />
  {#if grid.length === 0}
    {#each EMPTY_GRID as line, i (line)}
      <Label
        x={GRID.x + GRID.w / 2} y={GRID.y + GRID.h / 2 + (i - 0.5) * 31}
        text={line} size={19} color={TEXT_SECONDARY} align="center" baseline="middle"
      />
    {/each}
  {:else}
    <ScrollList x={GRID.x} y={GRID.y} w={GRID.w + 8} h={GRID.h} label="Heroes to sacrifice">
      <div class="sc-grid" style:width="{GRID.w}px" style:height="{gridRows * GRID.spacing - (GRID.spacing - GRID.size)}px">
        {#each grid as hero, i (hero.instanceId)}
          {@const locked = isLocked(hero)}
          {@const order = selected.indexOf(hero.instanceId)}
          {@const x = (i % GRID.cols) * GRID.spacing}
          {@const y = Math.floor(i / GRID.cols) * GRID.spacing}
          <HeroTile
            {x} {y} size={GRID.size} {hero} dim={locked} selected={order >= 0}
            inset={Math.round(GRID.size * 0.13)} glyphSize={Math.round(GRID.size * 0.3)}
            level={hero.level}
            label={locked ? `${hero.name} - ${lockLabel(hero)}` : `${order >= 0 ? "Unselect" : "Select"} ${hero.name}`}
            onclick={locked ? null : () => toggle(hero.instanceId)}
          />
          {#if locked}
            <div class="sc-lock" style:left="{x}px" style:top="{y}px" style:width="{GRID.size}px" style:height="{GRID.size}px">
              <Padlock cx={GRID.size / 2} cy={GRID.size / 2 - 4} scale={0.8} />
            </div>
          {:else if order >= 0}
            <!-- Picked: the picture darkened and a gold check over it - no
                 number, so it cannot be read as the hero's level. -->
            <div
              class="sc-pick"
              style:left="{x}px" style:top="{y}px" style:width="{GRID.size}px" style:height="{GRID.size}px"
            >
              <!-- the painted check (ui/icons/checkmark.png, the icon pack of
                   2026-10-28): 67 % of its picture, so 0.6 of the tile makes
                   the drawn check's 0.42 -->
              <img src={UI_ICON.checkmark} alt="" aria-hidden="true" width={Math.round(GRID.size * 0.6)} height={Math.round(GRID.size * 0.6)} />
            </div>
          {/if}
        {/each}
      </div>
    </ScrollList>
  {/if}

  <!-- ── the bar: who receives the XP ─────────────────────────────────── -->
  <HeroesBar
    heroes={bar}
    selectedIndex={-1}
    selectedIds={targetId ? [targetId] : []}
    page={barPage}
    dotFor={(h) => !!(h as { favorite?: boolean }).favorite}
    firstTut={null}
    onSelectHero={pickTarget}
    onPageChange={(p) => (barPage = p)}
  />
</Stage>
{/if}

<!-- ── the confirmation ───────────────────────────────────────────────── -->
{#if confirm}
  <Confirm
    title={confirm.kind === "sell" ? "SELL" : "SACRIFICE"}
    body={confirm.kind === "sell" ? sellConfirmBody(quotedGold) : confirmBody(confirmNames)}
    note={confirm.kind === "sacrifice" ? confirmNote(quotedXp, confirm.ids.length) : null}
    icons={{ gold: hudIconUrl("gold") }}
    confirmLabel="YES"
    onConfirm={runConfirm}
    onCancel={() => (confirm = null)}
    kit={$pcLayout}
    area={$pcLayout ? PC_WINDOW_INSETS : null}
  />
{/if}

<style>
  .sc-pc-empty { position: absolute; display: flex; align-items: center; font: 500 17px/1.4 Manrope, sans-serif; color: var(--ob-muted); pointer-events: none; }
  .sc-pc-name { position: absolute; font: 700 24px/1.3 Cinzel, Georgia, serif; color: var(--ob-title); text-transform: uppercase; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
  .sc-pc-level { font-size: 20px; color: var(--ob-ink); }
  .sc-pc-numbers { font-size: 16px; color: var(--ob-muted); }
  .sc-pc-count, .sc-pc-hint { font: 600 16px Manrope, sans-serif; letter-spacing: 0; text-transform: none; color: var(--ob-muted); }
  .sc-pc-refused { color: #ff9a7a; }
  .sc-pc-result { position: absolute; display: flex; align-items: center; justify-content: space-between; font: 600 17px Manrope, sans-serif; color: var(--ob-muted); box-shadow: inset 0 -1px 0 var(--ob-line); pointer-events: none; }
  .sc-pc-result b { font-weight: 700; color: var(--ob-muted); }
  .sc-pc-result b.sc-pc-result-on { color: var(--ob-title); }
  .sc-bar.sc-pc-bar { border-radius: 0; background: var(--ob-slot); box-shadow: inset 0 0 0 1px var(--ob-line2); }
  :global(.pc-win) .sc-pick::before { border-radius: 0; }
  .sc-pc-dim { position: absolute; inset: 0; z-index: 3; background: rgba(3, 7, 15, 0.88); pointer-events: none; }
  .sc-gold {
    position: absolute; display: flex; align-items: center; gap: 12px;
    font: 700 26px Cinzel, Georgia, serif;
  }
  .sc-gold img { display: block; width: 28px; height: 28px; object-fit: contain; }
  .sc-hint, .sc-note, .sc-numbers, .sc-level { position: absolute; font-family: Manrope, sans-serif; }
  .sc-hint { font-size: 20px; line-height: 1.4; color: #a9b4c6; }
  .sc-note { font-size: 16px; line-height: 1.35; color: #e0b46a; }
  .sc-level { display: flex; align-items: baseline; gap: 12px; font-size: 24px; color: #ffffff; }
  .sc-arrow { display: flex; align-self: center; }
  .sc-levelto { color: #ffd36b; font-weight: 700; }
  .sc-bar {
    position: absolute; overflow: hidden; border-radius: 4px; box-sizing: border-box;
    background: #0a111d; box-shadow: inset 0 0 0 2px #6b5a3a;
  }
  .sc-bar-base, .sc-bar-fill { position: absolute; top: 2px; bottom: 2px; }
  .sc-bar-base { left: 2px; background: #7d6a44; }
  .sc-bar-fill { background: linear-gradient(#ffe39a, #e0aa45); transition: width 0.25s ease-out, left 0.25s ease-out; }
  .sc-bar-fill.capped { background: linear-gradient(#ffd36b, #f0a030); }
  .sc-numbers { display: flex; justify-content: space-between; font-size: 17px; color: #a9b4c6; }
  .sc-gain { color: #ffd36b; font-weight: 700; }
  .sc-grid { position: relative; }
  .sc-lock { position: absolute; pointer-events: none; }
  /* Picked for the sacrifice: the frame's own line lit (HeroTile `selected`),
     the picture darkened inside it, a check in the middle. Over the level
     number (z 1) - a picked hero is spoken for. */
  .sc-pick {
    position: absolute; pointer-events: none; z-index: 2;
    display: flex; align-items: center; justify-content: center;
  }
  .sc-pick::before {
    content: ""; position: absolute; inset: 7px; border-radius: 6px;
    background: rgba(5, 7, 12, 0.62);
  }
  .sc-pick img { position: relative; display: block; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.8)); }
</style>
