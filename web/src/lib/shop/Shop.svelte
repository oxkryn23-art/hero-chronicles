<script lang="ts">
  /**
   * The SHOP window, in DOM. Replaces ShopScene.js + ShopScene.svelte (Phaser),
   * keeping the same props, the same assets, the same geometry (shopLayout.ts,
   * carried over unchanged) and the same behaviour.
   *
   * Three tabs: DAILY SHOP (the server's shelf of 10 offers, one per account
   * and UTC day - src/game/dailyShop.ts; a card's BUY spends its Gold there,
   * and a refresh spends Gold), PREMIUM (the goods shop's Energy Refill,
   * Premium Scroll and Auto-play, all for Gold, shopOffers.ts, plus the two
   * DEV_TOOLS-gated test-grant cards parked here at the developer's own ask)
   * and ARENA SHOP (2026-10-12), the Arena's own shop moved here: the server's
   * `pvp.arenaShop` rows, paid in Arena Points through the same
   * POST /api/pvp/arena-buy as before. Gold is an in-game currency, earned in
   * play and spent here; the Shop does not sell it.
   *
   * "Click a gear card -> its stats" opens the one shared item-detail panel
   * (../itemInfo.ts), with BUY and the price. That panel was ALREADY DOM; a
   * Phaser scene could never draw it and had to ask for it.
   *
   * On the PC layout the window is the kit's (ui/PcWindow.svelte), in the full
   * box; "screen-close" stands on its X. The phone keeps the old frame, the
   * column of categories and the currency pills.
   */
  import { onMount, untrack } from "svelte";
  import type { AccountView, ArenaShopItem, CatalogView, DailyShelfView } from "../api";
  import {
    GOLD, GOLD_ACTIVE, GOLD_DIM, TEXT_PRIMARY, TEXT_SECONDARY, DESIGN_W, DESIGN_H, fsFromCap,
  } from "../equipment/shared.js";
  import { showItemInfo, hideItemInfo } from "../itemInfo";
  import { warmTints, framePairs, frameSrc } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { warmGlows } from "../ui/glow";
  import { seamSlice } from "../ui/backdrop";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import Chip from "../ui/Chip.svelte";
  import ItemTile from "../ui/ItemTile.svelte";
  import HomeButton from "../ui/HomeButton.svelte";
  import { dailyOfferRows } from "./data/dailyOffers.js";
  import ShopToolbar from "./ShopToolbar.svelte";
  import { filterCards, NO_FILTER, type ShopFilter } from "./shopFilter";
  import { cardLock, refreshLock, arenaLock } from "./shopLocks";
  import { lockHint } from "../ui/lockHint";
  import Padlock from "../ui/Padlock.svelte";
  import { pcLayout, PC_WINDOW_INSETS } from "../pcLayout";
  import { typingInto } from "../hotkeys";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcTabs from "../ui/PcTabs.svelte";
  import PcEmpty from "../ui/PcEmpty.svelte";
  import { PC_FULL_WINDOW } from "../ui/pcKit";
  import {
    PANEL, TITLE, HOME, CURRENCY, SIDEBAR, CONTENT, SEAM, CATEGORIES_LABEL,
    CATEGORIES_LINE, TABS, HEADER, ARENA_HEADER, HEADER_PC, ARENA_HEADER_PC, GRID,
    SHOP_PC, SHELF_PHONE, SHELF_PC, type ShopTab,
  } from "./shopLayout";
  import {
    dailyCards, premiumCards, arenaCards, arenaDescribes, tutorialScrollCard, countdownText, currencyIcon,
    hudIconUrl, limitLine, limitTip, type ShopCard,
  } from "./shopOffers";

  let {
    account,
    catalog,
    initialTab = "daily",
    onNavigate = () => {},
    onBuy,
    onDevGrant,
    onDevGrantGear,
    tutorialScrolls = null,
    onTutorialClaim = null,
    daily = null,
    onRefreshDaily,
    onDailyBuy,
    onDailyDue,
    onCatalogDue,
    arenaShop = [],
    onArenaBuy,
    keys = true,
  }: {
    account: AccountView;
    catalog: CatalogView | null;
    /** Today's shelf, from the server (null until it has arrived). */
    daily?: DailyShelfView | null;
    /** REFRESH: ask the server for the day's next shelf (it costs Gold). */
    onRefreshDaily?: () => void;
    /** BUY on a card: the server takes its Gold and gives its piece. */
    onDailyBuy?: (offerId: string) => void;
    /** The day's shelf has run out (midnight UTC): ask for the new one. */
    onDailyDue?: () => void;
    /** A card's daily limit has given one back: ask for the catalog again. */
    onCatalogDue?: () => void;
    /** Which tab to land on. The HUD's "+" buttons open PREMIUM directly. */
    initialTab?: ShopTab;
    /** The ARENA SHOP tab's rows (GET /api/pvp/arena-shop). */
    arenaShop?: ArenaShopItem[];
    /** Buy an Arena Shop row with Arena Points (POST /api/pvp/arena-buy). */
    onArenaBuy?: (item: string) => void;
    onNavigate?: (target: "village") => void;
    /** Spend Gold on a PREMIUM card (POST /api/shop/goods/buy). */
    onBuy?: (item: string) => void;
    onDevGrant?: () => void;
    onDevGrantGear?: () => void;
    /** How many free scrolls the tutorial is currently offering, if it is on
     *  that step. Null the rest of the time, and the card is not on the shelf. */
    tutorialScrolls?: number | null;
    /** Take the tutorial's free scrolls (the SERVER grants them — this only
     *  tells it the player pressed the card). */
    onTutorialClaim?: (() => void) | null;
    /** The PC layout's own key (Tab, the next category). Off while a
     *  tutorial step leads the player (App passes it). */
    keys?: boolean;
  } = $props();

  // The developer's own literal hex for a darkened/sold-out button (#08101C),
  // applied as a tint on the SAME frame_button every other button uses — never
  // a hand-drawn shape. Tinting is the one legitimate way this kit changes a
  // frame's look.
  const SOLD_OUT_FILL = 0x08101c;
  const ACTIVE_GOLD_TEXT = "#f5d696";
  const TITLE_GOLD = "#d6b06c";

  let activeTab = $state<ShopTab>(initialTab);
  // The shelf, its refreshes, its day and every card sold are the server's
  // (`daily`). What is this window's own: when the shelf arrived, so the
  // countdown runs from the server's `msToReset` and not from the device's clock.
  let shelfAt = $state(Date.now());
  let dueAsked = false;
  $effect(() => {
    void daily;
    shelfAt = Date.now();
    dueAsked = false;
  });
  // The catalog's daily limits count down from its arrival, as the shelf does.
  let catalogAt = $state(Date.now());
  let catalogDueAsked = false;
  $effect(() => {
    void catalog;
    catalogAt = Date.now();
    catalogDueAsked = false;
  });
  const offers = $derived(dailyOfferRows(daily?.offers));
  const refreshesLeft = $derived(daily?.refreshesLeft ?? 0);
  const refreshesPerDay = $derived(daily?.refreshesPerDay ?? 0);
  const refreshCost = $derived(daily?.refreshCost ?? 0);
  let now = $state(Date.now());
  let detailOpen = $state(false);
  let stage = $state<HTMLDivElement | null>(null);
  let resolution = $state(1);

  const cards = $derived.by<ShopCard[]>(() => {
    // The tutorial's free scrolls take the FIRST daily slot, so the pointer
    // sends the player to the top-left card rather than hunting the shelf.
    if (activeTab === "arena") return arenaCards(arenaShop, account.arena?.points ?? 0);
    return activeTab === "daily"
      ? (tutorialScrolls ? [tutorialScrollCard(tutorialScrolls), ...dailyCards(offers)] : dailyCards(offers))
      : premiumCards({
          catalog: catalog as never,
          devTools: !!account.devTools,
        });
  });
  // The PC layout's toolbar narrows and orders the shelf (shopFilter.ts); off
  // it, the shelf is the server's, in the server's order, as it always was.
  let filter = $state<ShopFilter>({ ...NO_FILTER });
  // A slot or a rarity belongs to one tab's goods: a new tab starts without them.
  // Keyed on the tab alone: the filter is read untracked, or the effect would
  // wake on its own write and never settle.
  $effect(() => { void activeTab; untrack(() => { filter = { ...filter, slot: null, rarity: null }; }); });
  // A card's detail belongs to its tab too: a PREMIUM card's panel - its BUY a
  // Gold SPEND - must not stay open over another tab's shelf.
  $effect(() => { void activeTab; untrack(() => closeDetail()); });
  const shown = $derived($pcLayout ? filterCards(cards, filter) : cards);
  const visible = $derived(shown.slice(0, GRID.cols * GRID.rows));
  const countdown = $derived(countdownText(daily ? daily.msToReset - (now - shelfAt) : 0));
  const refreshExhausted = $derived(refreshesLeft <= 0);
  // What the player can pay with, for the locks (shopLocks.ts).
  const balance = $derived({ gold: account.gold });
  const refreshLocked = $derived(refreshLock(refreshCost, refreshesLeft, balance));
  // The shelf's own limits say when they come back: its refreshes and its cards go at midnight UTC.
  const refreshTip = $derived(`${refreshesLeft}/${refreshesPerDay} refreshes left today. New ones in ${countdown}.`);
  const shelfSoldTip = $derived(`Sold out on this shelf. A new shelf in ${countdown}.`);
  // The content header: its PC geometry on the PC layout (shopLayout.ts HEADER_PC).
  const head = $derived($pcLayout ? HEADER_PC : HEADER);
  const arenaHead = $derived($pcLayout ? ARENA_HEADER_PC : ARENA_HEADER);
  // The shelf's measures (shopLayout.ts): one piece of markup draws a card on both.
  const shelf = $derived($pcLayout ? SHELF_PC : SHELF_PHONE);
  // The header's words and a dead button's line: the kit's in its window.
  const muted = $derived($pcLayout ? "var(--ob-muted)" : TEXT_SECONDARY);
  const headGold = $derived($pcLayout ? "var(--ob-head)" : TITLE_GOLD);
  const deadTint = $derived($pcLayout ? GOLD_DIM : SOLD_OUT_FILL);

  const seam = { x: SEAM.x, y: SEAM.y, w: SEAM.w, h: SEAM.h };
  const sidebarFill = { x: SIDEBAR.x + 4, y: SIDEBAR.y + 4 };
  const contentFill = { x: CONTENT.x + 4, y: CONTENT.y + 4 };

  // ------------------------------------------------------------- the bitmaps

  /** Every (frame, tint) pair and every box size this window draws. */
  async function paint(res: number) {
    const F = frameSrc;
    // Each layout warms its own frames; read before the first await, so the
    // effect that calls this wakes when the layout changes.
    if ($pcLayout) {
      // The kit draws its frames as lines (ui/pcKit.ts): only the glows are bitmaps.
      await warmGlows(["common", "rare", "epic", "legendary", "mythical", "neutral"], [SHELF_PC.slotSize]);
      bumpPaint();
      return;
    }
    const S = SHELF_PHONE;
    await warmTints(
      framePairs([
        ["frame_slot", GOLD],
        ["frame_slot", GOLD_ACTIVE],
        ["frame_button", GOLD],
        ["frame_button", GOLD_ACTIVE],
        ["frame_button", SOLD_OUT_FILL],
      ]),
    );
    const price = S.price(0, 0);
    await warmFrames(
      [
        { src: F("frame_slot"), tint: GOLD, w: S.cardW, h: S.cardH },
        { src: F("frame_slot"), tint: GOLD, w: S.slotSize, h: S.slotSize },
        { src: F("frame_button"), tint: GOLD, w: price.w, h: price.h },
        { src: F("frame_button"), tint: SOLD_OUT_FILL, w: price.w, h: price.h },
        { src: F("frame_rect"), w: PANEL.w, h: PANEL.h },
        { src: F("frame_rect"), w: SIDEBAR.w, h: SIDEBAR.h },
        { src: F("frame_rect"), w: CONTENT.w, h: CONTENT.h },
        { src: F("frame_slot"), tint: GOLD, w: HOME.size, h: HOME.size },
        { src: F("frame_button"), tint: GOLD, w: CURRENCY.w, h: CURRENCY.h },
        { src: F("frame_button"), tint: GOLD, w: TABS.w, h: TABS.h },
        { src: F("frame_button"), tint: GOLD_ACTIVE, w: TABS.w, h: TABS.h },
        { src: F("frame_button"), tint: GOLD, w: HEADER.refreshBtn.w, h: HEADER.refreshBtn.h },
        { src: F("frame_button"), tint: SOLD_OUT_FILL, w: HEADER.refreshBtn.w, h: HEADER.refreshBtn.h },
      ],
      res,
    );
    await warmGlows(
      ["common", "rare", "epic", "legendary", "mythical", "neutral"],
      [S.slotSize],
    );
    bumpPaint();
  }

  $effect(() => {
    const res = resolution;
    void paint(res);
  });

  // The countdown is the scene's own once-a-second tick, not a frame loop: only
  // the small countdown text depends on it.
  onMount(() => {
    const id = setInterval(() => {
      now = Date.now();
      // Midnight UTC: the day's shelf and its refreshes are the server's to
      // renew, so ask once.
      if (daily && !dueAsked && daily.msToReset - (now - shelfAt) <= 0) {
        dueAsked = true;
        onDailyDue?.();
      }
      // A limit that has given one back: only the server can say what is left.
      const due = (catalog?.items ?? []).some((it) => it.dailyLimit?.nextBackInMs != null && it.dailyLimit.nextBackInMs - (now - catalogAt) <= 0);
      if (due && !catalogDueAsked) {
        catalogDueAsked = true;
        onCatalogDue?.();
      }
    }, 1000);
    return () => {
      clearInterval(id);
      if (leaveTimer) clearTimeout(leaveTimer);
      hideItemInfo(undefined, "shop");
    };
  });

  // ------------------------------------------------------------- the actions

  function requestRefresh() {
    if (refreshesLeft <= 0) return; // muted and inactive; this cannot fire
    // No confirm step (the developer's ask) — one click refreshes. The server
    // takes the Gold, counts it and rolls the next shelf (dailyShop.ts). Too
    // little Gold is locked here first (refreshLock), so the server's refusal is
    // only ever a race.
    onRefreshDaily?.();
  }

  function executeBuy(card: ShopCard) {
    // A locked card's press never reaches here: its price chip and the detail
    // panel's BUY both carry cardLock (lockHint stops the press).
    if (card.kind === "arena") {
      // The server checks the points again; this only stops a press that
      // cannot succeed (the old Arena Shop's disabled button).
      if (!card.soldOut) onArenaBuy?.(card.id);
    } else if (card.kind === "catalog") {
      onBuy?.(card.id);
      // No fresh account comes back synchronously — App.svelte mutates the
      // props once its own buy() resolves, and this window re-renders from
      // them.
    } else if (card.kind === "gear") {
      // A Daily Shop card is a real Gold purchase (dailyShop.ts): the server
      // takes the price and gives the piece, or refuses (too little, sold
      // out) - App plays the sound and puts the server's shelf back here. A
      // card the player cannot afford is locked first
      // (cardLock): greyed, its reason on hover, no press (2026-10-19).
      if (!card.soldOut) onDailyBuy?.(card.id);
    }
  }

  function executeDev(card: ShopCard) {
    if (card.id === "dev-currency") onDevGrant?.();
    else if (card.id === "dev-gear") onDevGrantGear?.();
  }

  function closeDetail() {
    detailOpen = false;
    hovered = null;
    hideItemInfo(undefined, "shop");
  }

  /**
   * Where a card's detail goes: beside the card on the PC layout, which opens
   * it on a hover too; the window's centre everywhere else, as it always was.
   */
  function cardAnchor(el: Element | null) {
    return $pcLayout && el ? { element: el } : { stage: stage!, designW: DESIGN_W, x: DESIGN_W / 2, y: DESIGN_H / 2, center: true };
  }

  /**
   * A gear offer only: nothing else on a card has stats to show. `sticky` is a
   * click's detail, which stays until a press outside it; a hover's goes when
   * the pointer leaves the card and the panel (onHoverMove).
   */
  function openDetail(card: ShopCard, el: Element | null = null, sticky = true) {
    if (card.kind !== "gear" || !stage) return;
    const o = (card.raw ?? {}) as Record<string, never>;
    hideItemInfo("preview", "shop");
    detailOpen = sticky;
    showItemInfo("pinned", {
      owner: "shop",
      gear: {
        slot: o.slot, rarity: o.rarity ?? "common", class: o.class ?? null,
        requiredLevel: o.requiredLevel ?? 1, itemId: o.itemId ?? null, name: card.name,
        baseDamage: o.baseDamage, substats: o.substats ?? [],
      },
      anchor: cardAnchor(el),
      buy: {
        price: card.price ?? 0,
        currency: "gold",
        soldOutLabel: card.soldOut ? card.soldOutLabel || "SOLD OUT" : null,
        lock: cardLock(card, balance),
        onClick: () => { if (!card.soldOut) { closeDetail(); executeBuy(card); } },
      },
    });
  }

  /**
   * The item id (itemDescriptions.ts) a non-gear card sells: the catalog's own
   * id for a catalog card, the scrolls for the tutorial's free
   * card. The dev-only grant cards describe nothing.
   */
  function nonGearId(card: ShopCard): string | null {
    if (card.kind === "catalog") return card.id;
    if (card.kind === "tutorial") return "scrolls";
    if (card.kind === "arena") return arenaDescribes(card);
    return null;
  }

  /**
   * A non-gear card's detail: the same panel and the same place as a gear
   * card's, with the item's description instead of stats, and BUY where the
   * card itself sells (the price frame's own buy, unchanged).
   */
  function openItemDetail(card: ShopCard, el: Element | null = null, sticky = true) {
    const id = nonGearId(card);
    if (!id || !stage) return;
    hideItemInfo("preview", "shop");
    detailOpen = sticky;
    const sells = card.kind === "catalog";
    const own = {
      price: card.price ?? 0,
      currency: "gold",
      soldOutLabel: card.soldOut ? card.soldOutLabel || "SOLD OUT" : null,
      lock: cardLock(card, balance),
      onClick: () => { if (!card.soldOut) { closeDetail(); executeBuy(card); } },
    };
    showItemInfo("pinned", {
      owner: "shop",
      item: { id },
      anchor: cardAnchor(el),
      buy: sells ? own : null,
    });
  }

  /** Hovering a non-gear card or a currency pill previews its description beside it. */
  function previewItem(id: string | null, e: PointerEvent) {
    if (!id || detailOpen) return;
    showItemInfo("preview", { owner: "shop", item: { id }, anchor: { element: e.currentTarget as Element } });
  }
  function endPreview() {
    hideItemInfo("preview", "shop");
  }

  /** A currency pill: its description pinned beside it, closed like any detail. */
  function openPill(id: string, e: MouseEvent) {
    hideItemInfo("preview", "shop");
    detailOpen = true;
    showItemInfo("pinned", { owner: "shop", item: { id }, anchor: { element: e.currentTarget as Element } });
  }

  /** The PC layout's key: Tab moves to the next category. */
  function onKey(e: KeyboardEvent) {
    if (!$pcLayout || !keys || detailOpen || e.ctrlKey || e.altKey || e.metaKey || typingInto(e.target)) return;
    if (e.key === "Tab") {
      e.preventDefault();
      const i = TABS.keys.indexOf(activeTab);
      activeTab = TABS.keys[(i + (e.shiftKey ? TABS.keys.length - 1 : 1)) % TABS.keys.length] ?? "daily";
    }
  }

  /** The card body opens the detail; the price frame is a buy and nothing else. */
  function cardClicked(card: ShopCard, e: MouseEvent | null = null) {
    const el = (e?.currentTarget as Element | null) ?? null;
    if (card.kind === "gear") openDetail(card, el);
    else openItemDetail(card, el);
  }

  // ---- the PC layout's hover: a card's detail on a hover, as a click opens it
  // (the developer, 2026-10-17), gone when the pointer leaves the card and the
  // panel. A click still pins it; a pinned detail is left alone.
  // State, because the hovered card's line lights up on the PC layout.
  let hovered = $state.raw<{ el: Element; key: string } | null>(null);
  let leaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** How long the pointer may be off both - crossing the gap to the panel. */
  const LEAVE_MS = 160;
  function cancelLeave() {
    if (leaveTimer) clearTimeout(leaveTimer);
    leaveTimer = null;
  }
  function hoverCard(card: ShopCard, e: PointerEvent) {
    if (!$pcLayout || detailOpen) return;
    const key = `${card.kind}:${card.id}`;
    cancelLeave();
    if (hovered?.key === key) return;
    hovered = { el: e.currentTarget as Element, key };
    if (card.kind === "gear") openDetail(card, hovered.el, false);
    else openItemDetail(card, hovered.el, false);
  }
  function endHover() {
    leaveTimer = null;
    if (detailOpen || !hovered) return;
    hovered = null;
    hideItemInfo("pinned", "shop");
  }
  /** Over the card's own rectangle (its price frame included) or the panel: still hovered. */
  function onHoverMove(e: PointerEvent) {
    if (!hovered || detailOpen) return;
    const r = hovered.el.getBoundingClientRect();
    const onCard = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    const onPanel = !!(e.target as Element | null)?.closest?.("[data-ui-aside]");
    if (onCard || onPanel) cancelLeave();
    else if (!leaveTimer) leaveTimer = setTimeout(endHover, LEAVE_MS);
  }
</script>

<svelte:window onkeydown={onKey} onpointermove={onHoverMove} />

<Stage
  bind:stage
  area={$pcLayout ? PC_WINDOW_INSETS : null}
  panel={$pcLayout ? PC_FULL_WINDOW : undefined}
  scrim={$pcLayout ? "rgba(3, 6, 14, 0.4)" : undefined}
  onOutside={() => onNavigate("village")}
  dialogOpen={detailOpen}
  onDialogDismiss={closeDetail}
  onresolution={(r) => (resolution = r)}
>
  {#if $pcLayout}
    <PcWindow title="Shop" onClose={() => onNavigate("village")} closeTut="screen-close" rect={PC_FULL_WINDOW}>
      {#snippet tabs()}
        <PcTabs
          tabs={TABS.keys.map((key, i) => ({ key, label: TABS.labels[i]! }))}
          active={activeTab}
          onSelect={(key) => (activeTab = key as typeof activeTab)}
        />
      {/snippet}
      {@render content()}
    </PcWindow>
  {:else}
  <!-- outer panel -->
  <Box x={PANEL.x} y={PANEL.y} w={PANEL.w} h={PANEL.h} frame="frame_rect" backdrop />
  <Label
    x={TITLE.x} y={TITLE.y} text="SHOP" size={fsFromCap(TITLE.cap)}
    family="cinzel" weight="700" color={TITLE_GOLD} spacing={2}
  />
  <HomeButton x={HOME.x} y={HOME.y} size={HOME.size} onclick={() => onNavigate("village")} tut="screen-close" />

  <!-- currency pills: icon left, value right-aligned (not buildChip's centred
       group — the header's own deliberately simpler layout) -->
  {#each [[CURRENCY.energyX, "energy", `${account.energy ?? 0} / ${account.energyCap ?? 0}`], [CURRENCY.goldX, "gold", `${account.gold ?? 0}`]] as [px, icon, value] (icon)}
    {@const pillId = icon as string}
    <!-- Hover previews what the currency is; a click pins it beside the pill. -->
    <Box
      x={px as number} y={CURRENCY.y} w={CURRENCY.w} h={CURRENCY.h} frame="frame_button" tint={GOLD}
      onclick={(e) => openPill(pillId, e)}
      onpointerenter={(e) => previewItem(pillId, e)}
      onpointerleave={endPreview}
      label={`${pillId} details`}
    >
      <img
        class="shop-pillicon" src={hudIconUrl(icon as string)} alt=""
        style:left="{CURRENCY.iconX - CURRENCY.iconSize / 2}px"
        style:top="{CURRENCY.h / 2 - CURRENCY.iconSize / 2}px"
        style:width="{CURRENCY.iconSize}px" style:height="{CURRENCY.iconSize}px"
      />
    </Box>
    <Label
      x={(px as number) + CURRENCY.w - CURRENCY.valueInset} y={CURRENCY.y + CURRENCY.h / 2}
      text={value as string} size={CURRENCY.valueSize} weight="700" color={TEXT_PRIMARY}
      align="right" baseline="middle"
    />
  {/each}

  <!-- the sidebar and the content panel share ONE gradient across the seam;
       each clips its own slice of it (maskRounded's job on the Phaser side) -->
  <Box
    x={SIDEBAR.x} y={SIDEBAR.y} w={SIDEBAR.w} h={SIDEBAR.h} frame="frame_rect"
    backdrop={seamSlice(seam, sidebarFill)}
  />
  <Box
    x={CONTENT.x} y={CONTENT.y} w={CONTENT.w} h={CONTENT.h} frame="frame_rect"
    backdrop={seamSlice(seam, contentFill)}
  />

  <!-- sidebar -->
  <Label
    x={SIDEBAR.x + SIDEBAR.w / 2} y={CATEGORIES_LABEL.y} text="CATEGORIES"
    size={CATEGORIES_LABEL.size} weight="600" color={TEXT_SECONDARY} spacing={2}
    align="center" baseline="middle"
  />
  <div
    class="shop-divider"
    style:left="{CATEGORIES_LINE.x1}px"
    style:top="{CATEGORIES_LINE.y - 0.5}px"
    style:width="{CATEGORIES_LINE.x2 - CATEGORIES_LINE.x1}px"
    style:background={CATEGORIES_LINE.color}
  ></div>
  {#each TABS.keys as key, i (key)}
    <Box
      x={TABS.x} y={TABS.ys[i]} w={TABS.w} h={TABS.h} frame="frame_button"
      tint={activeTab === key ? GOLD_ACTIVE : GOLD}
      label={TABS.labels[i]}
      onclick={() => (activeTab = key)}
    >
      <!-- inside its own control, so the tab has one hit target and takes its
           accessible name from what it actually says -->
      <Label
        x={TABS.w / 2} y={TABS.h / 2} text={TABS.labels[i]}
        size={15} family="cinzel" weight="700" spacing={1}
        color={activeTab === key ? ACTIVE_GOLD_TEXT : TEXT_SECONDARY}
        align="center" baseline="middle"
      />
    </Box>
  {/each}

  {@render content()}
  {/if}
</Stage>

{#snippet content()}
  <!-- content header: PREMIUM is a static catalog with no rotation concept, so
       this whole row is simply omitted there -->
  {#if activeTab === "daily"}
    <Label
      x={head.refreshLabelX} y={head.refreshLabelY} text="Refreshes in"
      size={head.refreshLabelSize} color={muted} baseline="middle"
    />
    <Label
      x={head.countdownX} y={head.countdownY} text={countdown}
      size={head.countdownSize} family="cinzel" weight="700" color={headGold}
      baseline="middle"
    />
    <!-- the cost (Gold icon + price) at the button's left edge, the label right of it
         (the developer's layout, 2026-10-10); exhausted, only the label -->
    <Box
      x={head.refreshBtn.x} y={head.refreshBtn.y}
      w={head.refreshBtn.w} h={head.refreshBtn.h}
      frame="frame_button" tint={refreshExhausted ? deadTint : GOLD}
      onclick={requestRefresh}
      lock={refreshExhausted ? refreshTip : refreshLocked ?? { reason: refreshTip, dim: false, pass: true }}
      label={`Refresh ${refreshesLeft} / ${refreshesPerDay}`}
    >
      <!-- On the PC layout the price is the loud part: what a refresh costs
           is what the player must see (the developer, 2026-10-17). -->
      <div class="shop-refresh" class:pc={$pcLayout} class:spent={refreshExhausted} style:color={$pcLayout && !refreshExhausted ? "var(--obsidian-ink)" : muted}>
        {#if !refreshExhausted}
          <span class="shop-refresh-cost">
            <img src={hudIconUrl("gold")} alt="" />{refreshCost}
          </span>
        {/if}
        <span class="shop-refresh-label">REFRESH {refreshesLeft} / {refreshesPerDay}</span>
      </div>
    </Box>
  {/if}

  {#if activeTab === "arena"}
    <Label
      x={arenaHead.labelX} y={arenaHead.labelY} text="Arena Points"
      size={arenaHead.labelSize} color={muted} baseline="middle"
    />
    <Label
      x={arenaHead.valueX} y={arenaHead.valueY} text={`${account.arena?.points ?? 0}`}
      size={arenaHead.valueSize} family="cinzel" weight="700" color={headGold}
      baseline="middle"
    />
  {/if}

  {#if $pcLayout}
    <ShopToolbar bind:filter gearFilters={activeTab === "daily"} shown={shown.length} total={cards.length} />
    {#if visible.length === 0}
      <PcEmpty
        {...SHOP_PC.empty}
        text={cards.length > 0 ? "Nothing on this shelf matches." : "Nothing on this shelf right now."}
      />
    {/if}
  {/if}

  <!-- the card grid -->
  <!-- keyed by kind AND id: cards of different kinds may share an id -->
  {#each visible as card, i (`${card.kind}:${card.id}`)}
    {@const pos = shelf.at(i)}
    {@const price = shelf.price(pos.x, pos.y)}
    {@const infoId = card.kind === "gear" ? null : nonGearId(card)}
    <Box
      x={pos.x} y={pos.y} w={shelf.cardW} h={shelf.cardH} frame="frame_slot"
      tint={hovered?.key === `${card.kind}:${card.id}` ? GOLD_ACTIVE : GOLD}
      onclick={card.kind === "gear" || infoId ? (e) => cardClicked(card, e) : null}
      onpointerenter={$pcLayout ? (card.kind === "gear" || infoId ? (e) => hoverCard(card, e) : null) : infoId ? (e) => previewItem(infoId, e) : null}
      onpointerleave={!$pcLayout && infoId ? endPreview : null}
      label={card.kind === "gear" || infoId ? `${card.name} details` : null}
    />
    <ItemTile
      x={pos.x + (shelf.cardW - shelf.slotSize) / 2} y={pos.y + shelf.slotOffsetY}
      size={shelf.slotSize} rarity={card.tileRarity} iconUrl={card.iconUrl}
    />
    <Label
      x={pos.x + shelf.cardW / 2} y={pos.y + shelf.nameOffsetY} text={card.name}
      size={shelf.nameSize} weight="700" color={TEXT_PRIMARY} align="center" baseline="middle"
    />
    {#if card.sub}
      <Label
        x={pos.x + shelf.cardW / 2} y={pos.y + shelf.subOffsetY} text={card.sub}
        size={shelf.subSize} weight="600" color={card.subColor} spacing={1}
        align="center" baseline="middle"
      />
    {/if}

    {#if card.kind === "arena"}
      <!-- Paid in Arena Points: their icon and the number (the icon pack of
           2026-10-28; until then the price said PTS), darkened while the
           player has fewer points than it costs. -->
      <Chip
        x={price.x} y={price.y} w={price.w} h={price.h}
        iconUrl="/hud/arena-points.png" iconSize={22}
        text={`${card.price}`} fontSize={shelf.priceFont}
        color={TEXT_PRIMARY}
        lock={arenaLock(card.price ?? 0, account.arena?.points ?? 0)}
        label={`Buy ${card.name} for ${card.price} Arena Points`}
        onclick={() => executeBuy(card)}
      />
    {:else if card.soldOut}
      <Box x={price.x} y={price.y} w={price.w} h={price.h} frame="frame_button" tint={deadTint} />
      <Label
        x={price.x + price.w / 2} y={price.y + price.h / 2} text={card.soldOutLabel || "SOLD OUT"}
        size={shelf.soldFont} weight="700" color={muted} spacing={1} align="center" baseline="middle"
      />
      {#if card.kind === "gear"}
        <!-- A shelf's card sells once: when the next shelf comes, on hover. Nothing to press. -->
        <div
          class="shop-soldtip" role="note" aria-label={shelfSoldTip} use:lockHint={{ reason: shelfSoldTip, dim: false }}
          style:left="{price.x}px" style:top="{price.y}px" style:width="{price.w}px" style:height="{price.h}px"
        ></div>
      {/if}
    {:else if card.kind === "tutorial"}
      <!-- The tutorial's own free slot. The chip carries the pointer target,
           because that is the thing the step tells the player to press. -->
      <Chip
        x={price.x} y={price.y} w={price.w} h={price.h}
        text={card.freeLabel || "FREE"} fontSize={shelf.actionFont}
        color={$pcLayout ? "var(--obsidian-ink)" : undefined}
        label={`Take ${card.name}`}
        tut="shop-free-scrolls"
        onclick={() => onTutorialClaim?.()}
      />
    {:else if card.kind === "dev"}
      <!-- Dev grants execute directly, no confirm — as the old Shop.svelte's
           own dev buttons did. -->
      <Chip
        x={price.x} y={price.y} w={price.w} h={price.h}
        text={card.freeLabel || "GRANT"} fontSize={shelf.actionFont} color={$pcLayout ? "var(--obsidian-ink)" : undefined} onclick={() => executeDev(card)}
      />
    {:else}
      <!-- Clicking the price frame buys immediately (the developer's rule), and
           must NOT also pop the detail — so it is its own control on top of the
           card, not a region of it. -->
      <Chip
        x={price.x} y={price.y} w={price.w} h={price.h}
        text={`${card.price}`} iconUrl={hudIconUrl(currencyIcon(card.currency))}
        iconSize={shelf.priceIcon} fontSize={shelf.priceFont} color={TEXT_PRIMARY}
        label={`Buy ${card.name} for ${card.price}`}
        lock={cardLock(card, balance)}
        onclick={() => executeBuy(card)}
      />
    {/if}

    {#if card.limit}
      {@const tip = limitTip(card.limit, now - catalogAt)}
      <!-- A daily limit (the server's): what is left on the card, when it gives
           one back on hover. Spent, the whole card is locked and says so. -->
      {#if card.limit.left <= 0}
        <div
          class="shop-cardlock" role="note" aria-label={tip} use:lockHint={{ reason: tip, dim: false }}
          style:left="{pos.x}px" style:top="{pos.y}px" style:width="{shelf.cardW}px" style:height="{shelf.cardH}px"
        ><Padlock cx={shelf.cardW / 2} cy={shelf.slotOffsetY + shelf.slotSize / 2} scale={2} /></div>
      {/if}
      <div
        class="shop-limit" class:spent={card.limit.left <= 0} role="note" aria-label={tip} use:lockHint={{ reason: tip, dim: false }}
        class:centred={shelf.limit.centred}
        style:left="{pos.x + shelf.limit.x}px" style:top="{pos.y + shelf.limit.y}px" style:font-size="{shelf.subSize}px"
      >{limitLine(card.limit)}</div>
    {/if}
  {/each}
{/snippet}

<style>
  .shop-limit {
    position: absolute; padding: 4px 9px; line-height: 1; white-space: nowrap; font-family: Manrope, sans-serif; font-weight: 700;
    border: 1px solid var(--obsidian-line); background: var(--ob-glass); color: var(--obsidian-ink); pointer-events: auto;
  }
  .shop-limit.centred { transform: translateX(-50%); }
  .shop-limit.spent { color: #a2adbd; border-color: rgba(214, 176, 108, 0.3); }
  .shop-soldtip { position: absolute; pointer-events: auto; }
  .shop-cardlock { position: absolute; background: rgba(3, 6, 14, 0.62); pointer-events: auto; }
  .shop-divider { position: absolute; height: 1px; }
  .shop-pillicon { position: absolute; display: block; object-fit: contain; pointer-events: none; }
  .shop-refresh {
    position: absolute; inset: 0; display: flex; align-items: center;
    padding: 0 14px; font-family: Manrope, sans-serif; font-size: 15px;
    font-weight: 500; letter-spacing: 1px; white-space: nowrap;
    pointer-events: none; will-change: opacity;
  }
  .shop-refresh-cost { display: flex; align-items: center; gap: 6px; }
  .shop-refresh-cost img { display: block; width: 16px; height: 16px; object-fit: contain; }
  /* the label takes the rest of the button and sits a little right of its middle */
  .shop-refresh-label { flex: 1; text-align: center; padding-left: 14px; }
  .shop-refresh.spent .shop-refresh-label { padding-left: 0; }
  /* PC: the price big and bright, the count small beside it. */
  .shop-refresh.pc { padding: 0 12px; justify-content: center; gap: 10px; letter-spacing: 0.5px; }
  .shop-refresh.pc .shop-refresh-cost { gap: 5px; font: 800 18px/1 Manrope, sans-serif; color: var(--obsidian-ink); letter-spacing: 0; }
  .shop-refresh.pc .shop-refresh-cost img { width: 20px; height: 20px; }
  .shop-refresh.pc .shop-refresh-label { flex: 0 1 auto; padding-left: 10px; border-left: 1px solid var(--ob-line2); font: 700 16px/1 Cinzel, Georgia, serif; }
  .shop-refresh.pc.spent .shop-refresh-label { padding-left: 0; border-left: 0; }
</style>
