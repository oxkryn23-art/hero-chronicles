<script lang="ts">
  /**
   * The QUESTS window, in DOM. Replaces QuestsScene.js + its wrapper, and the
   * older DOM Quests.svelte that was parked when the scene took over.
   *
   * Three tabs, all three server-backed (src/game/quest.ts through
   * GET /api/quests + POST /api/quests/:id/claim). Progress moves off real
   * game events and CLAIM really grants — no placeholder data anywhere.
   *
   * The rows scroll. In Phaser that was a geometry mask plus a wheel handler
   * that had to test the pointer against the viewport by hand, and it was
   * wheel-only on purpose: a drag starting on a row's CLAIM zone fired that
   * zone's pointerdown regardless of what happened next, so touch-drag risked
   * an accidental claim. In DOM the list is the kit's ScrollList, a press is
   * not a drag, and dragging it works. The scene shows five rows at once,
   * and a period can offer more than five quests (the counts live in
   * config.quests and change), so the list scrolls to the rest.
   *
   * On the PC layout (2026-10-31) the three periods stand side by side instead
   * of behind tabs, each column with its own countdown and CLAIM ALL
   * (questsLayout.ts PC_QUESTS), in the kit's window (Modal `kit`, the full box).
   * The phone keeps the tabs and the old frame.
   */
  import type { AccountView, AllQuestsView } from "../api";
  import { GOLD, GOLD_DIM, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY, DIFF_POSITIVE } from "../equipment/shared.js";
  import { warmTints, framePairs, frameSrc, tinted } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint, paintTick } from "../ui/stageContext.svelte";
  import { itemInfoTrigger } from "../itemInfo";
  import Stage from "../ui/Stage.svelte";
  import Modal from "../ui/Modal.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import TabRow from "../ui/TabRow.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import PcEmpty from "../ui/PcEmpty.svelte";
  import {
    WINDOW, GOLD_HIGHLIGHT, ACTIVE_GOLD_TEXT, MUTED_TEXT, CLAIMED_FILL, TRACK_COLOR,
    TABS, TAB_KEYS, TAB_LABELS, RESET_ROW, ROWS, ROW_CONTENT, EMPTY_TAB, RESET_PERIOD,
    MUTED_ICON_TINT, QUEST_REWARD_ITEMS, REWARD_ICON_ZOOM, rewardIcon,
    PC_QUESTS, EMPTY_COLUMN, pcColumnX, formatPeriodLeft,
    rowsFor, finishedFirst, claimable, badgeCount, rowState, progressRatio, formatCountdown, nextResetAt,
    type QuestTab, type QuestRow,
  } from "./questsLayout";
  import { modalRect } from "../ui/modal";
  import { pcLayout, PC_WINDOW_INSETS } from "../pcLayout";
  import AlertBadge from "../ui/AlertBadge.svelte";

  const HOME_SIZE = 52;

  let {
    quests,
    busy = false,
    onNavigate = () => {},
    onClaim,
    onClaimAll,
  }: {
    account?: AccountView | null;
    quests: AllQuestsView | null;
    busy?: boolean;
    onNavigate?: (target: "village") => void;
    onClaim: (questId: string) => void;
    onClaimAll: (questIds: string[]) => void;
  } = $props();

  let resolution = $state(1);
  let activeTab = $state<QuestTab>("daily");
  let now = $state(Date.now());

  const rows = $derived(rowsFor(quests, activeTab));
  /** The PC layout's three columns, finished quests first in each (finishedFirst). */
  const columns = $derived(TAB_KEYS.map((key) => {
    const list = finishedFirst(rowsFor(quests, key));
    return { key, rows: list, ready: claimable(list) };
  }));
  /**
   * Where the window stands: the developer's own (300, 140) on the old layout;
   * on the PC layout centred in its area beside the village HUD, as the Shop
   * and every other PC window is.
   */
  const at = $derived($pcLayout ? null : { x: WINDOW.x, y: WINDOW.y });
  const size = $derived($pcLayout ? PC_QUESTS : WINDOW);
  const panel = $derived(modalRect(size.w, size.h, at));
  /** Every reward icon this window can draw, so the muted copies are painted
   *  before the first row asks for one (an unwarmed tint renders untinted). */
  const REWARD_ICONS = QUEST_REWARD_ITEMS.map(rewardIcon);
  /** Painted, so it re-reads once the tint cache fills — an unwarmed tint
   *  hands back the untinted url rather than waiting. */
  const mutedIcons = $derived.by(() => {
    paintTick();
    return Object.fromEntries(
      REWARD_ICONS.map((url) => [url, tinted(url, MUTED_ICON_TINT)]),
    ) as Record<string, string>;
  });
  const ready = $derived(claimable(rows));
  // The words of a row: the kit's in its window, so a muted one still reads at 1366.
  const mutedText = $derived($pcLayout ? "var(--ob-muted)" : MUTED_TEXT);
  const rowText = $derived($pcLayout ? "var(--ob-ink)" : TEXT_PRIMARY);
  const rewardIconPx = $derived($pcLayout ? PC_QUESTS.card.rewardIcon : ROW_CONTENT.rewardIconSize);

  /**
   * The countdown to each period's reset: the server's `msToReset`, counted
   * from when that answer arrived - never the device's clock against a time
   * of day, and never a full period from when the window opened (it showed
   * 720 h with ~130 h left). Re-armed by the
   * period's length when it runs out, as the server's next period is that
   * long; the reset itself is the server's either way.
   */
  let resetAt = $state<Record<QuestTab, number> | null>(null);
  $effect(() => {
    const left = quests?.msToReset;
    if (!left) return;
    const at = Date.now();
    resetAt = { daily: at + left.daily, weekly: at + left.weekly, monthly: at + left.monthly };
  });
  const countdown = $derived(resetAt ? formatCountdown(resetAt[activeTab] - now) : "-- : -- : --");

  $effect(() => {
    const id = setInterval(() => {
      now = Date.now();
      if (resetAt) for (const key of TAB_KEYS) {
        resetAt[key] = nextResetAt(resetAt[key], now, RESET_PERIOD[key]);
      }
    }, 1000);
    return () => clearInterval(id);
  });

  function claimRow(row: QuestRow) {
    if (busy) return;
    onClaim(row.id);
  }

  function claimAll(list: readonly QuestRow[] = ready) {
    if (busy || list.length === 0) return;
    onClaimAll(list.map((r) => r.id));
  }

  async function paint(res: number) {
    const F = frameSrc;
    // Read before the first await, so the effect wakes when the layout changes.
    const pc = $pcLayout;
    await warmTints(REWARD_ICONS.map((url) => [url, MUTED_ICON_TINT] as const));
    // The kit draws its frames as lines (ui/pcKit.ts): nothing more to bake.
    if (pc) {
      bumpPaint();
      return;
    }
    await warmTints(framePairs([
      ["frame_slot", GOLD], ["frame_slot", GOLD_HIGHLIGHT],
      ["frame_button", GOLD], ["frame_button", GOLD_HIGHLIGHT], ["frame_button", CLAIMED_FILL],
    ]));
    await warmFrames(
      [
        { src: F("frame_rect"), w: WINDOW.w, h: WINDOW.h },
        { src: F("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: F("frame_button"), tint: GOLD, w: TABS.w, h: TABS.h },
        { src: F("frame_button"), tint: GOLD_HIGHLIGHT, w: TABS.w, h: TABS.h },
        { src: F("frame_button"), tint: GOLD, w: RESET_ROW.claimAll.w, h: RESET_ROW.claimAll.h },
        { src: F("frame_slot"), tint: GOLD, w: ROWS.w, h: ROWS.h },
        { src: F("frame_slot"), tint: GOLD_HIGHLIGHT, w: ROWS.w, h: ROWS.h },
        { src: F("frame_button"), tint: GOLD, w: ROW_CONTENT.btnW, h: ROW_CONTENT.btnH },
        { src: F("frame_button"), tint: GOLD_HIGHLIGHT, w: ROW_CONTENT.btnW, h: ROW_CONTENT.btnH },
        { src: F("frame_button"), tint: CLAIMED_FILL, w: ROW_CONTENT.btnW, h: ROW_CONTENT.btnH },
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

<!-- CLAIM reads its own state without needing the text: the frame is lit when
     it can be pressed, dark once it has. In the kit's window every one is
     obsidian: the pressable one has the bright line and the gold word. -->
{#snippet claimButton(row: QuestRow, tone: ReturnType<typeof rowState>, x: number, y: number, w: number, h: number)}
  <Box
    {x} {y} {w} {h} frame="frame_button"
    tint={tone === "ready" ? GOLD_HIGHLIGHT : $pcLayout ? GOLD_DIM : tone === "claimed" ? CLAIMED_FILL : GOLD}
    label={tone === "claimed" ? null : `Claim: ${row.name}`}
    disabled={tone !== "ready" || busy}
    onclick={tone === "ready" ? () => claimRow(row) : null}
  >
    <Label
      x={w / 2} y={h / 2}
      text={tone === "claimed" ? "CLAIMED" : "CLAIM"}
      size={$pcLayout ? 16 : 14} family={$pcLayout ? "cinzel" : "manrope"} weight="700" spacing={1}
      color={tone === "claimed"
        ? ($pcLayout ? mutedText : TEXT_SECONDARY)
        : tone === "ready" ? ($pcLayout ? "var(--obsidian-ink)" : ACTIVE_GOLD_TEXT) : mutedText}
      align="center" baseline="middle"
    />
    <!-- the alert badge on the corner of a CLAIM that can be pressed (the developer, 2026-11-09) -->
    {#if tone === "ready"}
      <AlertBadge class="qs-alert" size={16} label="Ready to claim: {row.name}" style="position: absolute; right: -6px; top: -7px;" />
    {/if}
  </Box>
{/snippet}

<!-- Rewards: icon + amount pairs, side by side. -->
{#snippet rewardPairs(row: QuestRow, tone: ReturnType<typeof rowState>)}
  {#each row.rewards as reward (reward.itemId)}
    {@const zoom = REWARD_ICON_ZOOM[reward.itemId]}
    {@const over = (rewardIconPx * (zoom - 1)) / 2}
    <span
      class="qs-reward" style:gap="{ROW_CONTENT.rewardAmountGap}px"
      use:itemInfoTrigger={{ id: reward.itemId, owner: "quests", amount: reward.amount }}
    >
      <!-- Claimed rewards go muted by the SAME multiply the
           Phaser scene used, through the kit's tint. -->
      <img
        src={tone === "claimed"
          ? mutedIcons[reward.iconUrl] ?? reward.iconUrl
          : reward.iconUrl}
        alt=""
        style:width="{rewardIconPx * zoom}px"
        style:height="{rewardIconPx * zoom}px"
        style:margin="-{over}px"
      />
      <span style:color={tone === "claimed" ? mutedText : rowText}>
        {reward.amount}
      </span>
    </span>
  {/each}
{/snippet}

<Stage
  {panel}
  scrim="rgba(3, 6, 14, 0.4)"
  onOutside={() => onNavigate("village")}
  onresolution={(r) => (resolution = r)}
  area={$pcLayout ? PC_WINDOW_INSETS : null}
>
  <Modal
    width={size.w} height={size.h} {at}
    title="QUESTS" onClose={() => onNavigate("village")} kit={$pcLayout}
  >
    {#if $pcLayout}
      {@const C = PC_QUESTS.card}
      {#each columns as col, i (col.key)}
        {@const x = pcColumnX(i)}
        <div class="qs-pc-head" style:left="{x}px" style:top="{PC_QUESTS.y}px" style:width="{C.w - PC_QUESTS.claimAll.w - 12}px" style:height="{PC_QUESTS.headH}px">
          <div class="qs-pc-title">{TAB_LABELS[col.key]}{#if col.ready.length > 0}<AlertBadge class="qs-alert" size={16} label="{TAB_LABELS[col.key]}: a quest is ready to claim" style="margin-left: 7px; vertical-align: -1px;" />{/if}</div>
          <div class="qs-pc-reset">Resets in <b>{resetAt ? formatPeriodLeft(resetAt[col.key] - now) : "--:--:--"}</b></div>
        </div>
        <Box
          x={x + C.w - PC_QUESTS.claimAll.w} y={PC_QUESTS.y + (PC_QUESTS.headH - PC_QUESTS.claimAll.h) / 2}
          w={PC_QUESTS.claimAll.w} h={PC_QUESTS.claimAll.h}
          frame="frame_button" tint={!busy && col.ready.length > 0 ? GOLD_HIGHLIGHT : GOLD_DIM} label="Claim every finished {col.key} quest"
          disabled={busy || col.ready.length === 0}
          onclick={() => claimAll(col.ready)}
        >
          <Label
            x={PC_QUESTS.claimAll.w / 2} y={PC_QUESTS.claimAll.h / 2} text="CLAIM ALL"
            size={16} family="cinzel" weight="700" spacing={1} color={col.ready.length > 0 ? "var(--obsidian-ink)" : mutedText} align="center" baseline="middle"
          />
        </Box>
        {#if col.rows.length === 0}
          <PcEmpty x={x} y={PC_QUESTS.listY} w={C.w} h={PC_QUESTS.listH} text={EMPTY_COLUMN} />
        {:else}
          <ScrollList x={x} y={PC_QUESTS.listY} w={PC_QUESTS.listW} h={PC_QUESTS.listH} label="{TAB_LABELS[col.key]} list">
            <div class="qs-rows" style:gap="{C.gap}px">
              {#each col.rows as row (row.id)}
                {@const tone = rowState(row)}
                {@const ratio = progressRatio(row)}
                <div class="qs-row" style:width="{C.w}px" style:height="{C.h}px">
                  <Box x={0} y={0} w={C.w} h={C.h} frame="frame_slot" tint={tone === "ready" ? GOLD_HIGHLIGHT : GOLD}>
                    <div
                      class="qs-pc-name" style:left="{C.pad}px" style:top="{C.nameY}px"
                      style:width="{C.barW - C.ratioW - 8}px" style:height="{C.nameH}px"
                      style:color={tone === "claimed" ? mutedText : rowText}
                    >{row.name}</div>
                    <Label
                      x={C.w - C.pad} y={C.nameY + C.nameH / 2} text="{row.progress} / {row.target}"
                      size={16} weight="600" align="right" baseline="middle"
                      color={row.complete ? DIFF_POSITIVE : "var(--ob-muted)"}
                    />
                    <div
                      class="qs-track" style:left="{C.pad}px" style:top="{C.barY}px"
                      style:width="{C.barW}px" style:height="{C.barH}px" style:background="rgba(255, 255, 255, 0.07)"
                    >
                      {#if ratio > 0}
                        <div class="qs-fill" style:width="max({C.barH}px, {ratio * 100}%)" style:background={row.complete ? DIFF_POSITIVE : "var(--ob-head)"}></div>
                      {/if}
                    </div>
                    <div class="qs-rewards" style:left="{C.pad}px" style:top="{C.rewardsMidY}px" style:gap="{ROW_CONTENT.rewardGap}px">
                      {@render rewardPairs(row, tone)}
                    </div>
                    {@render claimButton(row, tone, C.w - C.pad - C.btn.w, C.btn.y, C.btn.w, C.btn.h)}
                  </Box>
                </div>
              {/each}
            </div>
          </ScrollList>
        {/if}
      {/each}
    {:else}
    <TabRow
      x={TABS.x} y={TABS.y} tabW={TABS.w} tabH={TABS.h}
      tabs={TAB_KEYS.map((key) => ({
        key, label: TAB_LABELS[key], badge: badgeCount(quests, key),
      }))}
      activeKey={activeTab}
      onSelect={(key) => (activeTab = key as QuestTab)}
    />

    <Label
      x={RESET_ROW.labelX} y={RESET_ROW.labelY} text="Resets in" size={15}
      color={TEXT_SECONDARY} baseline="middle"
    />
    <Label
      x={RESET_ROW.countdownX} y={RESET_ROW.countdownY} text={countdown} size={17}
      family="cinzel" weight="700" color={GOLD_HEX} baseline="middle"
    />
    <Box
      x={RESET_ROW.claimAll.x} y={RESET_ROW.claimAll.y}
      w={RESET_ROW.claimAll.w} h={RESET_ROW.claimAll.h}
      frame="frame_button" tint={GOLD} label="Claim every finished quest"
      disabled={busy || ready.length === 0}
      onclick={() => claimAll()}
    >
      <Label
        x={RESET_ROW.claimAll.w / 2} y={RESET_ROW.claimAll.h / 2} text="CLAIM ALL"
        size={14} weight="700" spacing={1} color={GOLD_HEX} align="center" baseline="middle"
      />
    </Box>

    {#if rows.length === 0}
      <!-- A blank panel reads as a broken game. -->
      <Label
        x={ROWS.viewport.x + ROWS.viewport.w / 2} y={ROWS.viewport.y + ROWS.viewport.h / 2}
        text={EMPTY_TAB} size={18} color={MUTED_TEXT} align="center" baseline="middle"
      />
    {:else}
      <ScrollList
        x={ROWS.viewport.x} y={ROWS.viewport.y} w={ROWS.viewport.w} h={ROWS.viewport.h}
        label="{TAB_LABELS[activeTab]} list"
      >
        <div
          class="qs-rows"
          style:padding-left="{ROWS.x - ROWS.viewport.x}px"
          style:padding-top="{ROWS.firstY - ROWS.viewport.y}px"
          style:gap="{ROWS.spacing - ROWS.h}px"
        >
          {#each rows as row (row.id)}
            {@const tone = rowState(row)}
            {@const ratio = progressRatio(row)}
            <div class="qs-row" style:width="{ROWS.w}px" style:height="{ROWS.h}px">
              <Box
                x={0} y={0} w={ROWS.w} h={ROWS.h} frame="frame_slot"
                tint={tone === "ready" ? GOLD_HIGHLIGHT : GOLD}
              >
                <Label
                  x={ROW_CONTENT.nameX} y={ROW_CONTENT.nameY} text={row.name}
                  size={ROW_CONTENT.nameSize} weight="700"
                  color={tone === "claimed" ? MUTED_TEXT : TEXT_PRIMARY}
                />

                <!-- The progress bar: the one place the scene drew with
                     Graphics, by the developer's own exception for it. -->
                <div
                  class="qs-track"
                  style:left="{ROW_CONTENT.barX}px" style:top="{ROW_CONTENT.barY}px"
                  style:width="{ROW_CONTENT.barW}px" style:height="{ROW_CONTENT.barH}px"
                  style:background={TRACK_COLOR}
                >
                  {#if ratio > 0}
                    <div
                      class="qs-fill"
                      style:width="max({ROW_CONTENT.barH}px, {ratio * 100}%)"
                      style:background={row.complete ? DIFF_POSITIVE : GOLD_HEX}
                    ></div>
                  {/if}
                </div>
                <Label
                  x={ROW_CONTENT.barX + ROW_CONTENT.barW + ROW_CONTENT.ratioGap}
                  y={ROW_CONTENT.barY + ROW_CONTENT.barH / 2}
                  text="{row.progress} / {row.target}" size={ROW_CONTENT.ratioSize} weight="600"
                  color={row.complete ? DIFF_POSITIVE : TEXT_SECONDARY} baseline="middle"
                />

                <!-- Rewards: icon + amount pairs, side by side. -->
                <div
                  class="qs-rewards"
                  style:left="{ROW_CONTENT.rewardsX}px" style:top="{ROWS.h / 2}px"
                  style:gap="{ROW_CONTENT.rewardGap}px"
                >
                  {@render rewardPairs(row, tone)}
                </div>

                {@render claimButton(
                  row, tone, ROWS.w - ROW_CONTENT.btnW - ROW_CONTENT.btnMarginRight,
                  (ROWS.h - ROW_CONTENT.btnH) / 2, ROW_CONTENT.btnW, ROW_CONTENT.btnH,
                )}
              </Box>
            </div>
          {/each}
        </div>
      </ScrollList>
    {/if}
    {/if}
  </Modal>
</Stage>

<style>
  .qs-pc-head { position: absolute; display: flex; flex-direction: column; justify-content: center; gap: 2px; pointer-events: none; will-change: opacity; }
  .qs-pc-title { font: 700 20px/1.2 Cinzel, Georgia, serif; letter-spacing: 1px; white-space: nowrap; color: var(--ob-head); }
  .qs-pc-reset { font: 600 16px/1.2 Manrope, sans-serif; color: var(--ob-muted); white-space: nowrap; }
  .qs-pc-reset b { font-weight: 700; font-variant-numeric: tabular-nums; color: var(--ob-head); }
  .qs-pc-name { position: absolute; display: flex; align-items: center; font: 700 18px/1 Manrope, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; will-change: opacity; }
  /* `gap`, not a margin on every row: a trailing margin on the last one
     made a list that fits look as if there were more below it. */
  .qs-rows { display: flex; flex-direction: column; }
  /* A row is its own little design space. */
  .qs-row { position: relative; flex: none; }
  .qs-track { position: absolute; border-radius: 4px; }
  .qs-fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 4px; }
  .qs-rewards {
    position: absolute; display: flex; align-items: center; transform: translateY(-50%);
    font: 700 16px Manrope, sans-serif;
  }
  /* A reward opens the item panel's description of it (itemInfoTrigger):
     it takes the pointer itself, inside a row that does not. */
  .qs-reward { display: flex; align-items: center; pointer-events: auto; cursor: var(--cursor-pointer); }
  .qs-reward img { display: block; object-fit: contain; }
</style>
