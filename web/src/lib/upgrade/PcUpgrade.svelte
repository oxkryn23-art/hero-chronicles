<script lang="ts">
  /**
   * The UPGRADE building on the PC layout (pcLayout.ts; pcUpgradeLayout.ts
   * holds its geometry): the kit's full window (ui/PcWindow.svelte), laid out in
   * the order of the work - the two tabs, the gear, the piece, the attempt.
   *
   * It is Upgrade.svelte's flow, not new rules: the same rows, the same quote
   * from the server for the piece picked (/api/upgrade/quote), the same
   * "Are you sure?" and the same result window, all with upgradeLayout.ts's
   * words. Every chance, cost and number on it is the server's; the window
   * asks, confirms and shows the answer, and decides nothing. App shows it on
   * the PC layout; the phone keeps Upgrade.svelte.
   */
  import type { AccountView, UpgradeQuote, UpgradeResult } from "../api";
  import { hudIconUrl } from "../shop/shopOffers";
  import { materialIconUrl } from "../itemIcons";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import ItemTile from "../ui/ItemTile.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcTabs from "../ui/PcTabs.svelte";
  import PcPanel from "../ui/PcPanel.svelte";
  import PcEmpty from "../ui/PcEmpty.svelte";
  import PcKitScope from "../ui/PcKitScope.svelte";
  import { PC_FULL_WINDOW } from "../ui/pcKit";
  import { PC_WINDOW_INSETS } from "../pcLayout";
  import {
    RESULT, DESIGN_W, DESIGN_H, GOLD_HEX, GOLD_ACTIVE, GOLD_DIM, TEXT_UNIFIED, TEXT_SECONDARY, TEXT_DIM,
    DIFF_POSITIVE, DIFF_NEGATIVE, RARITY_COLOR, TAB_LIST, EMPTY_LIST,
    upgradeRows, plus, fmt, rarityName, costLines, blockedLine, failLine, tabIntro, chanceLine, CONFIRM_TEXT,
    resultText, statRows, type Tab, type Purse,
  } from "./upgradeLayout";
  import {
    PURSE, LIST, LIST_CONTENT as L, ROW, DETAIL, DETAIL_CONTENT as D,
    FOOTER, FOOTER_CONTENT as F, tableShift,
  } from "./pcUpgradeLayout";

  let {
    account,
    onClose,
    onQuote,
    onEnhance,
    onRarity,
    initialTab = "enhance",
  }: {
    account: AccountView;
    onClose: () => void;
    onQuote: (gearId: string) => Promise<UpgradeQuote | null>;
    onEnhance: (gearId: string) => Promise<UpgradeResult | null>;
    onRarity: (gearId: string) => Promise<UpgradeResult | null>;
    initialTab?: Tab;
  } = $props();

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
  // Ask the server for the selected piece, every time it or its state changes.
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

  const B = F.btn;
  const rowW = LIST.w - L.padX * 2;
  /** A short table in the middle of its panel; three rows while the quote is on its way. */
  const shift = $derived(tableShift(stats.length || 3));
  const toneColor = { success: DIFF_POSITIVE, kept: GOLD_HEX, destroyed: DIFF_NEGATIVE } as const;
  const chips = $derived([
    { key: "gold", title: "Gold", icon: hudIconUrl("gold"), text: fmt(purse.gold) },
    { key: "iron", title: "Iron", icon: materialIconUrl("upgradeq1"), text: `${fmt(purse.iron)} Iron` },
    { key: "rekin", title: "Rekin Metal", icon: materialIconUrl("upgradeq2"), text: `${fmt(purse.rekin)} Rekin` },
  ]);
</script>

<Stage panel={PC_FULL_WINDOW} scrim="rgba(3, 6, 14, 0.4)" area={PC_WINDOW_INSETS} onOutside={onClose}>
 <PcWindow title="Upgrade" {onClose} rect={PC_FULL_WINDOW}>
  {#snippet tabs()}
    <PcTabs tabs={TAB_LIST} active={tab} onSelect={(k) => { tab = k as Tab; result = null; }} />
  {/snippet}
  {#snippet right()}
    <div class="pu-chips">
      {#each chips as c (c.key)}
        <div class="pu-chip" title={c.title}><img src={c.icon} alt="" style:width="{PURSE.iconSize}px" style:height="{PURSE.iconSize}px" /><span>{c.text}</span></div>
      {/each}
    </div>
  {/snippet}

  <!-- ── LEFT: the gear ─────────────────────────────────────────────── -->
  <PcPanel x={LIST.x} y={LIST.y} w={LIST.w} h={LIST.h} title="Gear">
    {#snippet aside()}<span class="pu-count">{rows.length}</span>{/snippet}
    {#if rows.length === 0}
      <PcEmpty x={0} y={0} w={LIST.w} h={LIST.h} title={EMPTY_LIST[0]} text={EMPTY_LIST[1] ?? ""} />
    {/if}
  </PcPanel>
  {#if rows.length > 0}
    <ScrollList x={LIST.x + L.padX} y={LIST.y + L.listTop} w={rowW} h={LIST.h - L.listTop - L.listBottom} label="Gear">
      <div class="pu-rows" style:gap="{ROW.gap}px">
        {#each rows as row (row.id)}
          {@const picked = row.id === selectedId}
          <div class="pu-row" style:width="{rowW}px" style:height="{ROW.h}px">
            <Box x={0} y={0} w={rowW} h={ROW.h} frame="frame_slot" tint={picked ? GOLD_ACTIVE : null}
              label={`Select ${row.name}${plus(row.level)}`} onclick={() => { selectedId = row.id; result = null; }}>
              <Label x={ROW.tileX + ROW.tile + ROW.textGap} y={ROW.nameDY} text={`${row.name.toUpperCase()}${plus(row.level)}`}
                size={18} family="cinzel" weight="700" color={RARITY_COLOR[row.rarity] ?? TEXT_UNIFIED} />
              <Label x={ROW.tileX + ROW.tile + ROW.textGap} y={ROW.infoDY}
                text={`${rarityName(row.rarity)} · Lv. ${row.requiredLevel}`} size={16} color={TEXT_SECONDARY} />
              {#if tab === "enhance" && row.level >= 5}
                <Label x={rowW - ROW.tagFromRight} y={ROW.h / 2} text="MAX" size={16} family="cinzel" weight="700"
                  color={TEXT_DIM} align="right" baseline="middle" />
              {:else if row.wornBy}
                <Label x={rowW - ROW.tagFromRight} y={ROW.h / 2} text="WORN" size={16} family="cinzel" weight="700"
                  color={tab === "rarity" ? TEXT_DIM : TEXT_SECONDARY} align="right" baseline="middle" />
              {/if}
            </Box>
            <ItemTile x={ROW.tileX} y={(ROW.h - ROW.tile) / 2} size={ROW.tile} rarity={row.rarity} iconUrl={row.iconUrl} />
          </div>
        {/each}
      </div>
    </ScrollList>
  {/if}

  <!-- ── the piece: what the tab does, tile and name, its numbers now and on a success ── -->
  <PcPanel x={DETAIL.x} y={DETAIL.y} w={DETAIL.w} h={DETAIL.h} title={TAB_LIST.find((t) => t.key === tab)?.label}>
    <div class="pu-intro" style:top="{D.introY}px" style:width="{DETAIL.w}px">{tabIntro(tab)}</div>
    {#if !selected}
      <PcEmpty x={0} y={0} w={DETAIL.w} h={DETAIL.h} text="No gear to upgrade." />
    {:else}
      <ItemTile x={D.columnX - D.tile / 2} y={D.tileY} size={D.tile} rarity={selected.rarity} iconUrl={selected.iconUrl} />
      <Label x={D.columnX} y={D.nameY} text={`${selected.name.toUpperCase()}${plus(selected.level)}`} align="center"
        size={28} family="cinzel" weight="700" color={RARITY_COLOR[selected.rarity] ?? TEXT_UNIFIED} />
      <Label x={D.columnX} y={D.infoY} text={`${rarityName(selected.rarity)}  ·  Hero Lv. ${selected.requiredLevel}  ·  +${selected.level} of 5`}
        size={17} color={TEXT_UNIFIED} align="center" />
      <Label x={D.columnX} y={D.wornY} text={selected.wornBy ? `Worn by ${selected.wornBy}` : "Not worn"} size={16} color={TEXT_SECONDARY} align="center" />

      <!-- the quote's numbers, never worked out here -->
      <Label x={D.labelX} y={shift + D.tableHeadY} text="STAT" size={16} family="cinzel" weight="700" spacing={1} color={TEXT_DIM} />
      <Label x={D.nowRight} y={shift + D.tableHeadY} text="NOW" size={16} family="cinzel" weight="700" spacing={1} color={TEXT_DIM} align="right" />
      <Label x={D.nextRight} y={shift + D.tableHeadY} text="ON SUCCESS" size={16} family="cinzel" weight="700" spacing={1} color={TEXT_DIM} align="right" />
      <div class="pu-rule" style:left="{D.labelX}px" style:top="{shift + D.tableHeadY + D.ruleDY}px" style:width="{D.nextRight - D.labelX}px"></div>
      {#if quote}
        {#each stats as s, i (i)}
          {@const y = shift + D.tableY + i * D.rowH}
          <Label x={D.labelX} {y} text={s.label} size={20} color={TEXT_UNIFIED} />
          <Label x={D.nowRight} {y} text={s.now} size={20} weight="700" color={TEXT_UNIFIED} align="right" />
          {#if s.next !== null}
            <Label x={D.arrowX} {y} text="->" size={20} color={TEXT_DIM} align="center" />
            <Label x={D.nextRight} {y} text={s.next} size={20} weight="700" color={s.changed ? DIFF_POSITIVE : TEXT_SECONDARY} align="right" />
          {/if}
          {#if i < stats.length - 1}
            <div class="pu-rule pu-rule-faint" style:left="{D.labelX}px" style:top="{y + D.rowRuleDY}px" style:width="{D.nextRight - D.labelX}px"></div>
          {/if}
        {/each}
      {:else}
        <Label x={D.labelX} y={shift + D.tableY} text="…" size={20} color={TEXT_SECONDARY} />
      {/if}
    {/if}
  </PcPanel>

  <!-- ── the attempt: its chance, what a failure does, the cost, the button ── -->
  <PcPanel x={FOOTER.x} y={FOOTER.y} w={FOOTER.w} h={FOOTER.h}>
    {#if selected && quote && side}
      <Label x={F.padX} y={F.headY} text={headline ?? blocked ?? ""} size={26} family="cinzel" weight="700"
        color={headline ? TEXT_UNIFIED : TEXT_SECONDARY} />
      {#if headline}
        <div class="pu-fail" style:left="{F.padX}px" style:top="{F.failY}px" style:width="{F.costX - F.padX * 2}px"
          style:color={blocked ? TEXT_SECONDARY : tab === "rarity" ? DIFF_NEGATIVE : GOLD_HEX}>{blocked ?? failLine(tab, quote.enhance.level)}</div>
      {/if}
      {#if side.cost}
        <Label x={F.costX} y={F.costHeadY} text="COST" size={16} family="cinzel" weight="700" spacing={1} color={TEXT_DIM} />
        {#each costLines(side.cost, purse) as line, i (line.label)}
          <Label x={F.costX} y={F.costY + i * F.costRowH} text={line.label} size={17} color={line.short ? DIFF_NEGATIVE : TEXT_SECONDARY} />
        {/each}
      {/if}
    {:else}
      <Label x={F.padX} y={F.headY} text={selected ? "…" : "Pick a piece of gear on the left."} size={26}
        family="cinzel" weight="700" color={TEXT_SECONDARY} />
    {/if}
    <Box
      x={FOOTER.w - B.padRight - B.w} y={FOOTER.h - B.padBottom - B.h} w={B.w} h={B.h} frame="frame_button"
      tint={ready ? GOLD_ACTIVE : GOLD_DIM}
      label={tab === "enhance" ? "Enhance" : "Raise the rarity"}
      disabled={!ready}
      onclick={ready ? () => (confirm = true) : null}
    >
      <Label x={B.w / 2} y={B.h / 2} text={tab === "enhance" ? "ENHANCE" : "RAISE RARITY"} size={22}
        family="cinzel" weight="700" color={ready ? "var(--obsidian-ink)" : TEXT_DIM} align="center" baseline="middle" />
    </Box>
  </PcPanel>

  <!-- A kit panel's fill is see-through, the Confirm's too: the window goes dark under what stands over it. -->
  {#if (confirm && quote && selected) || result}<div class="pu-dim"></div>{/if}
 </PcWindow>
</Stage>

{#if confirm && quote && selected}
  <Confirm kit compact title={CONFIRM_TEXT} confirmLabel="YES" onConfirm={run} onCancel={() => (confirm = false)} area={PC_WINDOW_INSETS} />
{/if}

{#if result}
  {@const rx = Math.round((DESIGN_W - RESULT.w) / 2)}
  {@const ry = Math.round((DESIGN_H - RESULT.h) / 2)}
  <Stage panel={{ x: rx, y: ry, w: RESULT.w, h: RESULT.h }} scrim="transparent" area={PC_WINDOW_INSETS} modal onOutside={() => (result = null)}>
    <PcKitScope>
      <Box x={rx} y={ry} w={RESULT.w} h={RESULT.h}>
        <!-- The window's own opaque fill: a kit panel's is see-through, and this one stands over the numbers. -->
        <div class="pu-result pc-win-frame" data-tone={result.tone}>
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
    </PcKitScope>
  </Stage>
{/if}

<style>
  .pu-chips { display: flex; align-items: center; gap: 12px; }
  .pu-chip { display: flex; align-items: center; gap: 10px; height: 42px; box-sizing: border-box; padding: 0 16px 0 12px;
    background: rgba(0, 0, 0, 0.25); box-shadow: inset 0 0 0 1px var(--ob-line2);
    font: 700 16px Manrope, sans-serif; color: var(--ob-ink); white-space: nowrap; }
  .pu-chip img { display: block; object-fit: contain; }
  .pu-count { font: 700 16px Manrope, sans-serif; color: var(--ob-muted); }
  .pu-intro { position: absolute; left: 0; text-align: center; font: 500 17px/1.3 Manrope, sans-serif; color: var(--ob-muted); pointer-events: none; }
  .pu-rows { display: flex; flex-direction: column; }
  .pu-row { position: relative; flex: none; }
  .pu-rule { position: absolute; height: 1px; background: var(--ob-line2); pointer-events: none; }
  .pu-rule-faint { background: var(--ob-line); }
  .pu-fail { position: absolute; font: 700 18px/1.35 Manrope, sans-serif; pointer-events: none; }
  .pu-result { position: absolute; inset: 0; pointer-events: none; }
  .pu-dim { position: absolute; inset: 0; z-index: 3; background: rgba(3, 7, 15, 0.88); pointer-events: none; }
</style>
