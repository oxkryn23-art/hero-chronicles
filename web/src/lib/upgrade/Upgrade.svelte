<script lang="ts">
  /**
   * The UPGRADE building, in DOM - the Sacrifice Hall's window and kit.
   *
   * Two big tabs in the header: ENHANCE (+1..+5; a failure keeps the piece)
   * and RARITY (the next rarity; a failure DESTROYS it). Left, large: the
   * piece being worked on and its numbers now and after a success. Right,
   * narrow: the account's gear. Along the bottom: every word that explains the
   * attempt - what the tab does, the chance, what a failure does, why it is
   * blocked - with the cost and the button. The button asks only "Are you
   * sure?": everything to decide on is already on screen beside it.
   *
   * Every chance, cost and number on it is the server's (/api/upgrade/quote,
   * then the roll's own answer) - upgradeLayout.ts says why. The window asks,
   * confirms, and shows the answer; it decides nothing.
   */
  import type { AccountView, UpgradeQuote, UpgradeResult } from "../api";
  import { hudIconUrl } from "../shop/shopOffers";
  import { materialIconUrl } from "../itemIcons";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import HomeButton from "../ui/HomeButton.svelte";
  import ItemTile from "../ui/ItemTile.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import UpgradeTabs from "./UpgradeTabs.svelte";
  import {
    PANEL, DETAIL, LIST, FOOTER, ROW, TILE, BIG_TILE, HOME_SIZE, TITLE_CAP, RESULT,
    DETAIL_CONTENT as D, LIST_CONTENT as L, FOOTER_CONTENT as F, EMPTY_LIST, EMPTY_LIST_LINE_H,
    DESIGN_W, DESIGN_H, GOLD, GOLD_HEX, GOLD_ACTIVE, GOLD_DIM, TEXT_UNIFIED, TEXT_SECONDARY, TEXT_DIM,
    DIFF_POSITIVE, DIFF_NEGATIVE, RARITY_COLOR, fsFromCap,
    upgradeRows, plus, fmt, rarityName, costLines, blockedLine, failLine, tabIntro, chanceLine, CONFIRM_TEXT,
    resultText, statRows, type Tab, type Purse,
  } from "./upgradeLayout";

  let {
    account,
    onNavigate = () => {},
    onQuote,
    onEnhance,
    onRarity,
    initialTab = "enhance",
  }: {
    account: AccountView;
    onNavigate?: (target: "village") => void;
    onQuote: (gearId: string) => Promise<UpgradeQuote | null>;
    onEnhance: (gearId: string) => Promise<UpgradeResult | null>;
    onRarity: (gearId: string) => Promise<UpgradeResult | null>;
    initialTab?: Tab;
  } = $props();

  let resolution = $state(1);
  // svelte-ignore state_referenced_locally
  let tab = $state<Tab>(initialTab);
  let selectedId = $state<string | null>(null);
  let quote = $state<UpgradeQuote | null>(null);
  let quoteSeq = 0;
  let confirm = $state(false);
  let busy = $state(false);
  let result = $state<{ title: string; body: string; tone: "success" | "kept" | "destroyed" } | null>(null);

  const rows = $derived(upgradeRows(account));
  const selected = $derived(rows.find((r) => r.id === selectedId) ?? null);
  const purse = $derived<Purse>({
    gold: account.gold,
    iron: account.items?.upgradeq1 ?? 0,
    rekin: account.items?.upgradeq2 ?? 0,
  });

  // The selection survives a refresh; a piece that is gone (destroyed by a
  // failed rarity roll) hands the window to the first piece in the list.
  $effect(() => {
    if (!rows.find((r) => r.id === selectedId)) selectedId = rows[0]?.id ?? null;
  });
  // Ask the server for the selected piece, every time it or its state changes
  // (its level and rarity come back with each account refresh).
  $effect(() => {
    const id = selectedId;
    const key = selected ? `${selected.level}:${selected.rarity}:${selected.wornBy}` : "";
    void key;
    refreshQuote(id);
  });

  function refreshQuote(id: string | null) {
    quote = null;
    if (!id) return;
    const seq = ++quoteSeq;
    void onQuote(id).then((q) => { if (seq === quoteSeq) quote = q; }, () => {});
  }

  const name = $derived(selected ? selected.name : "");
  const blocked = $derived(blockedLine(tab, quote, purse));
  const ready = $derived(!!selected && !!quote && !blocked && !busy);
  const side = $derived(quote ? (tab === "enhance" ? quote.enhance : quote.rarity) : null);
  const headline = $derived(quote ? chanceLine(tab, quote) : null);
  const stats = $derived(quote
    ? statRows(side!.current, tab === "enhance" ? quote.enhance.next : quote.rarity.next)
    : []);

  async function run() {
    confirm = false;
    const id = selectedId;
    if (!id || busy) return;
    const shown = `${name}`;
    busy = true;
    try {
      const r = tab === "enhance" ? await onEnhance(id) : await onRarity(id);
      if (r) result = resultText(r, shown);
    } finally {
      busy = false;
    }
  }

  async function paint(res: number) {
    const S = frameSrc;
    await warmTints(framePairs([
      ["frame_rect", GOLD], ["frame_slot", GOLD], ["frame_slot", GOLD_ACTIVE],
      ["frame_slot", GOLD_DIM], ["frame_button", GOLD_ACTIVE], ["frame_button", GOLD_DIM],
    ]));
    await warmFrames(
      [
        { src: S("frame_rect"), tint: GOLD, w: PANEL.w, h: PANEL.h },
        { src: S("frame_rect"), w: DETAIL.w, h: DETAIL.h },
        { src: S("frame_rect"), w: LIST.w, h: LIST.h },
        { src: S("frame_rect"), w: FOOTER.w, h: FOOTER.h },
        { src: S("frame_rect"), w: RESULT.w, h: RESULT.h },
        { src: S("frame_rect"), w: 440, h: 200 }, // the shared confirm window, compact
        { src: S("frame_slot"), tint: GOLD, w: HOME_SIZE, h: HOME_SIZE },
        { src: S("frame_button"), tint: GOLD_ACTIVE, w: B.w, h: B.h },
        { src: S("frame_button"), tint: GOLD_DIM, w: B.w, h: B.h },
        { src: S("frame_button"), tint: GOLD_ACTIVE, w: 170, h: 58 }, // the compact confirm's buttons
        { src: S("frame_button"), tint: GOLD_ACTIVE, w: 240, h: 58 }, // the result's button
        { src: S("frame_slot"), tint: GOLD, w: BIG_TILE, h: BIG_TILE },
        { src: S("frame_slot"), tint: GOLD, w: TILE, h: TILE },
        { src: S("frame_slot"), tint: GOLD, w: LIST.w - ROW.padX * 2, h: ROW.h },
        { src: S("frame_slot"), tint: GOLD_ACTIVE, w: LIST.w - ROW.padX * 2, h: ROW.h },
      ],
      res,
    );
    bumpPaint();
  }
  $effect(() => {
    const res = resolution;
    void paint(res);
  });

  const B = F.btn;
  const rowW = LIST.w - ROW.padX * 2;
  const toneColor = { success: DIFF_POSITIVE, kept: GOLD_HEX, destroyed: DIFF_NEGATIVE } as const;
</script>

<Stage panel={PANEL} onOutside={() => onNavigate("village")} onresolution={(r) => (resolution = r)}>
  <Box x={PANEL.x} y={PANEL.y} w={PANEL.w} h={PANEL.h} frame="frame_rect" tint={GOLD} backdrop>
    <Label x={40} y={34} text="UPGRADE" size={fsFromCap(TITLE_CAP)} family="cinzel" weight="700" color={GOLD_HEX} />
    <HomeButton x={PANEL.w - 74} y={26} size={HOME_SIZE} onclick={() => onNavigate("village")} />
    <!-- What a roll spends, as one right-anchored row left of home (the
         Sacrifice Hall's gold readout, with the two materials beside it). -->
    <div class="up-purse" style:right="{74 + 28}px" style:top="12px" style:color={GOLD_HEX}>
      <span title="Gold"><img src={hudIconUrl("gold")} alt="" />{fmt(purse.gold)}</span>
      <span title="Iron"><img src={materialIconUrl("upgradeq1")} alt="" />{fmt(purse.iron)} Iron</span>
      <span title="Rekin Metal"><img src={materialIconUrl("upgradeq2")} alt="" />{fmt(purse.rekin)} Rekin</span>
    </div>
  </Box>

  <UpgradeTabs active={tab} onSelect={(k) => { tab = k; result = null; }} />

  <!-- ── LEFT: the piece ──────────────────────────────────────────────── -->
  <Box x={DETAIL.x} y={DETAIL.y} w={DETAIL.w} h={DETAIL.h} frame="frame_rect" backdrop>
    {#if !selected}
      <Label x={DETAIL.w / 2} y={DETAIL.h / 2} text="No gear to upgrade." size={20}
        color={TEXT_SECONDARY} align="center" baseline="middle" />
    {:else}
      <ItemTile x={D.tileX} y={D.tileY} size={BIG_TILE} rarity={selected.rarity} iconUrl={selected.iconUrl} />
      <Label x={D.textX} y={D.tileY + D.nameDY} text={`${selected.name.toUpperCase()}${plus(selected.level)}`}
        size={34} family="cinzel" weight="700" color={RARITY_COLOR[selected.rarity] ?? TEXT_UNIFIED} />
      <Label x={D.textX} y={D.tileY + D.infoDY}
        text={`${rarityName(selected.rarity)}  ·  Hero Lv. ${selected.requiredLevel}  ·  +${selected.level} of 5`}
        size={20} color={TEXT_UNIFIED} />
      <Label x={D.textX} y={D.tileY + D.wornDY}
        text={selected.wornBy ? `Worn by ${selected.wornBy}` : "Not worn"} size={18} color={TEXT_SECONDARY} />

      <!-- the numbers now, and after a success: the quote's, never worked out here -->
      {#if quote}
        <Label x={D.statLabelX} y={D.statsY - 30} text="STAT" size={15} family="cinzel" weight="700" color={TEXT_DIM} />
        <Label x={D.statNowX} y={D.statsY - 30} text="NOW" size={15} family="cinzel" weight="700" color={TEXT_DIM} align="right" />
        <Label x={D.statNextX} y={D.statsY - 30} text="ON SUCCESS" size={15} family="cinzel" weight="700" color={TEXT_DIM} />
        {#each stats as s, i (i)}
          {@const y = D.statsY + i * D.statRowH}
          <Label x={D.statLabelX} y={y} text={s.label} size={20} color={TEXT_UNIFIED} />
          <Label x={D.statNowX} y={y} text={s.now} size={20} color={TEXT_UNIFIED} align="right" />
          {#if s.next !== null}
            <Label x={D.statArrowX} y={y} text="->" size={20} color={TEXT_DIM} />
            <Label x={D.statNextX} y={y} text={s.next} size={20} weight="700"
              color={s.changed ? DIFF_POSITIVE : TEXT_SECONDARY} />
          {/if}
        {/each}
      {:else}
        <Label x={D.statLabelX} y={D.statsY} text="…" size={22} color={TEXT_SECONDARY} />
      {/if}
    {/if}
  </Box>

  <!-- ── BOTTOM: every word about the attempt, its cost and its button ── -->
  <Box x={FOOTER.x} y={FOOTER.y} w={FOOTER.w} h={FOOTER.h} frame="frame_rect" backdrop>
    {#if selected && quote && side}
      <!-- the chance, or - when there is none - why -->
      <Label x={F.padX} y={F.headY} text={headline ?? blocked ?? ""} size={28} family="cinzel" weight="700"
        color={headline ? TEXT_UNIFIED : TEXT_SECONDARY} />
      <Label x={F.padX} y={F.introY} text={tabIntro(tab)} size={18} color={TEXT_SECONDARY} />
      {#if headline}
        <!-- what a failure does, or why the button is blocked though there is a chance -->
        <Label x={F.padX} y={F.failY} text={blocked ?? failLine(tab, quote.enhance.level)} size={19} weight="700"
          color={blocked ? TEXT_SECONDARY : tab === "rarity" ? DIFF_NEGATIVE : GOLD_HEX} />
      {/if}
      {#if side.cost}
        <Label x={F.costX} y={F.costHeadY} text="COST" size={15} family="cinzel" weight="700" color={TEXT_DIM} />
        {#each costLines(side.cost, purse) as line, i (line.label)}
          <Label x={F.costX} y={F.costY + i * F.costRowH} text={line.label} size={18}
            color={line.short ? DIFF_NEGATIVE : TEXT_SECONDARY} />
        {/each}
      {/if}
    {:else}
      <Label x={F.padX} y={F.headY} text={selected ? "…" : "Pick a piece of gear on the right."} size={28}
        family="cinzel" weight="700" color={TEXT_SECONDARY} />
      <Label x={F.padX} y={F.introY} text={tabIntro(tab)} size={18} color={TEXT_SECONDARY} />
    {/if}
    <Box
      x={FOOTER.w - B.padRight - B.w} y={(FOOTER.h - B.h) / 2} w={B.w} h={B.h} frame="frame_button"
      tint={ready ? GOLD_ACTIVE : GOLD_DIM}
      label={tab === "enhance" ? "Enhance" : "Raise the rarity"}
      disabled={!ready}
      onclick={ready ? () => (confirm = true) : null}
    >
      <Label x={B.w / 2} y={B.h / 2} text={tab === "enhance" ? "ENHANCE" : "RAISE RARITY"} size={22}
        family="cinzel" weight="700" color={ready ? TEXT_UNIFIED : TEXT_DIM} align="center" baseline="middle" />
    </Box>
  </Box>

  <!-- ── RIGHT: the gear ──────────────────────────────────────────────── -->
  <Box x={LIST.x} y={LIST.y} w={LIST.w} h={LIST.h} frame="frame_rect" backdrop>
    <Label x={L.headingX} y={L.headingY} text="GEAR  {rows.length}" size={20} family="cinzel" weight="700" color={TEXT_SECONDARY} />
    {#if rows.length === 0}
      {#each EMPTY_LIST as line, i (line)}
        <Label x={LIST.w / 2} y={LIST.h / 2 + (i - (EMPTY_LIST.length - 1) / 2) * EMPTY_LIST_LINE_H}
          text={line} size={19} color={TEXT_SECONDARY} align="center" baseline="middle" />
      {/each}
    {/if}
  </Box>
  {#if rows.length > 0}
    <ScrollList
      x={LIST.x + ROW.padX} y={LIST.y + L.listTop} w={rowW} h={LIST.h - L.listTop - L.listBottom} label="Gear"
    >
      <div class="up-rows" style:gap="{ROW.gap}px">
        {#each rows as row (row.id)}
          {@const picked = row.id === selectedId}
          <div class="up-row" style:width="{rowW}px" style:height="{ROW.h}px">
            <Box x={0} y={0} w={rowW} h={ROW.h} frame="frame_slot" tint={picked ? GOLD_ACTIVE : GOLD}
              label={`Select ${row.name}${plus(row.level)}`} onclick={() => { selectedId = row.id; result = null; }}>
              <Label x={L.tileX + TILE + L.textGap} y={L.nameDY} text={`${row.name.toUpperCase()}${plus(row.level)}`}
                size={20} family="cinzel" weight="700" color={RARITY_COLOR[row.rarity] ?? TEXT_UNIFIED} />
              <Label x={L.tileX + TILE + L.textGap} y={L.infoDY}
                text={`${rarityName(row.rarity)} · Lv. ${row.requiredLevel}`} size={17} color={TEXT_SECONDARY} />
              {#if tab === "enhance" && row.level >= 5}
                <Label x={rowW - L.tagFromRight} y={ROW.h / 2} text="MAX" size={16} family="cinzel" weight="700"
                  color={TEXT_DIM} align="right" baseline="middle" />
              {:else if row.wornBy}
                <Label x={rowW - L.tagFromRight} y={ROW.h / 2} text="WORN" size={16} family="cinzel" weight="700"
                  color={tab === "rarity" ? TEXT_DIM : TEXT_SECONDARY} align="right" baseline="middle" />
              {/if}
            </Box>
            <ItemTile x={L.tileX} y={(ROW.h - TILE) / 2} size={TILE} rarity={row.rarity} iconUrl={row.iconUrl} />
          </div>
        {/each}
      </div>
    </ScrollList>
  {/if}
</Stage>

<!-- ── the confirmation: a small "Are you sure?" - the odds and the stake
     are in the footer, beside the button that opened it ─────────────── -->
{#if confirm && quote && selected}
  <Confirm compact title={CONFIRM_TEXT} confirmLabel="YES" onConfirm={run} onCancel={() => (confirm = false)} />
{/if}

<!-- ── the result: success, kept or destroyed, said in words ────────── -->
{#if result}
  {@const rx = Math.round((DESIGN_W - RESULT.w) / 2)}
  {@const ry = Math.round((DESIGN_H - RESULT.h) / 2)}
  <Stage panel={{ x: rx, y: ry, w: RESULT.w, h: RESULT.h }} scrim="transparent" onOutside={() => (result = null)}>
    <Box x={rx} y={ry} w={RESULT.w} h={RESULT.h} frame="frame_rect" backdrop>
      <div class="up-result" data-tone={result.tone}>
        <Label x={RESULT.w / 2} y={70} text={result.title} size={44} family="cinzel" weight="700"
          color={toneColor[result.tone]} align="center" baseline="middle" />
        {#each result.body.split(". ").map((s, i, a) => (i < a.length - 1 ? `${s}.` : s)) as line, i (i)}
          <Label x={RESULT.w / 2} y={140 + i * 32} text={line} size={21} color={TEXT_UNIFIED} align="center" baseline="middle" />
        {/each}
      </div>
      <Box x={(RESULT.w - 240) / 2} y={RESULT.h - 84} w={240} h={58} frame="frame_button" tint={GOLD_ACTIVE}
        label="OK" onclick={() => (result = null)}>
        <Label x={120} y={29} text="OK" size={20} family="cinzel" weight="700" color={TEXT_UNIFIED} align="center" baseline="middle" />
      </Box>
    </Box>
  </Stage>
{/if}

<style>
  .up-purse {
    position: absolute; display: flex; align-items: center; gap: 26px;
    font: 700 24px Cinzel, Georgia, serif;
  }
  .up-purse span { display: flex; align-items: center; gap: 10px; }
  .up-purse img { display: block; width: 28px; height: 28px; object-fit: contain; }
  .up-rows { display: flex; flex-direction: column; }
  .up-row { position: relative; flex: none; }
  .up-result { position: absolute; inset: 0; pointer-events: none; }
</style>
