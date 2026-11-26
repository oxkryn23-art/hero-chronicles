<script lang="ts">
  /**
   * The EQUIPMENT screen, in DOM. Replaces EquipmentScene.js + gearSelector.js.
   *
   * Left: the hero's block, level bar and eight stats with a running diff.
   * Centre: the hero's own render. Flanking it: the six-slot paperdoll.
   * Bottom: the roster. Over the right half, when a slot is pressed: the gear
   * selector, which moves nothing underneath it.
   *
   * WHAT A PRESS ON A SLOT DOES. A worn piece shows its stats, with REMOVE and
   * CHANGE; an empty slot opens the selector. Always opening the selector hid
   * what a hero was actually wearing, which was the developer's own correction.
   *
   * SELL IS NEVER OFFERED ON A WORN PIECE, on purpose: selling what a hero has
   * on is a trap. Take it off first — the bag's own panel has SELL. The server
   * would refuse it anyway (GEAR_EQUIPPED); this avoids the dead-end press.
   */
  import type { AccountView } from "../api";
  import {
    GOLD, GOLD_ACTIVE, GOLD_HEX, TEXT_UNIFIED, TEXT_DIM, DIFF_POSITIVE, DIFF_NEGATIVE,
    RARITY_COLOR, PANEL, HERO_BLOCK, HEROES_BAR, DESIGN_W, DESIGN_H,
    gearForSelector, fsFromCap,
  } from "./shared.js";
  import { warmTints, framePairs, frameSrc, tinted, KIT_BASE } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint, paintTick } from "../ui/stageContext.svelte";
  import { heroAvatarUrl, warmHeroAvatars, barAvatarSpecs } from "../ui/heroAvatar";
  import { frontInBox } from "../heroArt";
  import { elementIconSmall } from "./equipmentAssets";
  import { showItemInfo, hideItemInfo } from "../itemInfo";
  import Stage from "../ui/Stage.svelte";
  import { TUTORIAL_SELL_REASON, gearSaleLockedByTutorial } from "../../../../src/game/tutorialGear";
  import { DEFAULT_CONFIG } from "../../../../src/game/config";
  import { tutTarget } from "../tutorial/targets";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import ItemTile from "../ui/ItemTile.svelte";
  import HeroTile from "../ui/HeroTile.svelte";
  import HeroesBar, { DIVIDER_INSET, DIVIDER_H, CHEVRON_SRC } from "../ui/HeroesBar.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import GearSelector from "./GearSelector.svelte";
  import { equipRefusal, equipErrorText, wornByOther, offersSell } from "./equipFit";
  import { buildGear, buildHeroes, type GearEntry, type HeroEntry } from "./heroEntries";
  import {
    BACK, LEFT_X, LV, BAR, STAT, STAT_ROWS, RENDER, SLOTS, EQUIP_SLOTS, slotX,
    DETAIL_HOME, slotsBounds, onAnySlot, levelFraction, statValue, statDiff,
  } from "./equipmentLayout";
  import {
    PANEL as SELECTOR_PANEL, GRID as SELECTOR_GRID, gridX, gridWidth, viewportH,
  } from "./gearSelectorLayout";

  const ITEM_INFO_OWNER = "equipment";

  let {
    account,
    initialIndex = 0,
    onNavigate = () => {},
    onEquip,
    onUnequip,
    onSell,
    onIndexChange = () => {},
  }: {
    account: AccountView;
    initialIndex?: number;
    onNavigate?: (target: "heroes" | "village") => void;
    /** Resolves to the server's refusal code when the equip failed, null when it went through. */
    onEquip: (heroInstanceId: string, gearId: string) => Promise<string | null> | void;
    onUnequip: (heroInstanceId: string, slot: string) => void;
    onSell: (gearId: string) => void;
    /** The screen this one hands off to opens on the same hero. */
    onIndexChange?: (index: number) => void;
  } = $props();

  let resolution = $state(1);
  let stage = $state<HTMLElement | null>(null);
  let selectedId = $state<string | null>(null);
  let rosterPage = $state(0);
  let selectorSlot = $state<string | null>(null);
  let selectorSelectedId = $state<string | null>(null);
  /** The tile under the pointer, and the tile that was pressed. renderPopups
   *  turns these two alone into nought, one or two panels. */
  let hoveredGearId = $state<string | null>(null);
  let detailGearId = $state<string | null>(null);
  let confirmSell = $state<GearEntry | null>(null);

  const gear = $derived(buildGear(account));
  const heroes = $derived(buildHeroes(account, gear));
  // SELL is locked while the tutorial waits for a piece to be worn - the server refuses it too (tutorialGear.ts)
  const sellLock = $derived(!!account.tutorial && gearSaleLockedByTutorial(!account.tutorial.active, account.tutorial.step, DEFAULT_CONFIG.tutorial.steps) ? TUTORIAL_SELL_REASON : null);
  const selectedIndex = $derived(
    Math.max(0, heroes.findIndex((h) => h.instanceId === selectedId)),
  );
  const hero = $derived<HeroEntry | null>(heroes[selectedIndex] ?? null);
  // The full body, in the hero's own colours: the BAKED file (bakedArt.ts),
  // which heroEntries hands over as frontUrl - never the base's plain front.
  const heroBody = $derived(hero?.frontUrl ?? "");
  // The body takes the span the old figure filled; a raised hand or a staff
  // reaches above the box (heroArt.ts frontInBox).
  const bodyBox = frontInBox(RENDER.y, RENDER.h);

  // The selection follows the hero, not the index: gear changes never reorder
  // the roster, but a favourite toggle does.
  $effect(() => {
    if (!heroes.length) return;
    if (!selectedId || !heroes.some((h) => h.instanceId === selectedId)) {
      selectedId = heroes[Math.max(0, Math.min(initialIndex, heroes.length - 1))]!.instanceId;
    }
  });
  $effect(() => {
    onIndexChange(selectedIndex);
  });

  /**
   * Section B's baseline: captured the FIRST time each hero is viewed in this
   * visit, and diffed against on every later render — never against the last
   * change, so equipping a piece and taking it off again returns the diff to
   * nothing. Reset when the screen is left, which unmounts this component.
   */
  const baselines = new Map<string, Record<string, number>>();
  const baseline = $derived.by(() => {
    if (!hero?.stats) return null;
    if (!baselines.has(hero.instanceId)) baselines.set(hero.instanceId, { ...hero.stats });
    return baselines.get(hero.instanceId) ?? null;
  });

  // A piece that no longer exists (sold, or equipped elsewhere) cannot stay
  // selected or shown. The account refetches every few seconds, and a refresh
  // must otherwise leave the selector exactly as the player left it.
  $effect(() => {
    const has = (id: string | null) => id != null && gear.some((g) => g.id === id);
    if (selectorSelectedId && !has(selectorSelectedId)) selectorSelectedId = null;
    if (detailGearId && !has(detailGearId)) detailGearId = null;
    if (hoveredGearId && !has(hoveredGearId)) hoveredGearId = null;
  });

  const selectorItems = $derived(
    selectorSlot ? gearForSelector(gear, selectorSlot, hero?.heroClass) as GearEntry[] : [],
  );
  const selectorEquipped = $derived(
    selectorSlot ? hero?.equipped?.[selectorSlot] ?? null : null,
  );
  const selectorSelected = $derived(
    selectorItems.find((g) => g.id === selectorSelectedId) ?? null,
  );

  function selectHero(index: number) {
    const next = heroes[index];
    if (!next) return;
    selectedId = next.instanceId;
    closeSelector();
  }

  function openSelector(slot: string) {
    clearPopups();
    selectorSlot = slot;
    selectorSelectedId = hero?.equipped?.[slot]?.id ?? null;
  }

  function closeSelector() {
    selectorSlot = null;
    selectorSelectedId = null;
    clearPopups();
  }

  function pressSlot(slot: string) {
    const worn = hero?.equipped?.[slot] ?? null;
    if (worn) openWornDetail(slot);
    else openSelector(slot);
  }

  /** A worn piece's stats, opened from its own paperdoll slot. */
  function openWornDetail(slot: string) {
    const worn = hero?.equipped?.[slot];
    if (!worn) return;
    if (selectorSlot) closeSelector();
    hoveredGearId = null;
    detailGearId = worn.id;
  }

  function clearPopups() {
    hoveredGearId = null;
    detailGearId = null;
    equipError = null;
  }

  /** The line under Equip after a refused equip, for the piece it was refused for. */
  let equipError = $state<{ gearId: string; text: string } | null>(null);

  /**
   * Equip is greyed out on a piece the hero cannot wear, so this refuses
   * only what slipped past that (a double click on the tile, or the server
   * itself saying no): the piece's panel stays up with a short line under
   * its Equip, never the server's own message in a toast.
   */
  async function doEquip(g: GearEntry) {
    if (!hero) return;
    const refusal = equipRefusal(g, hero);
    if (refusal) {
      detailGearId = g.id;
      equipError = { gearId: g.id, text: equipErrorText(refusal, g) };
      return;
    }
    closeSelector();
    const failed = await onEquip(hero.instanceId, g.id);
    if (failed) {
      detailGearId = g.id;
      equipError = { gearId: g.id, text: equipErrorText(failed, g) };
    }
  }

  function doUnequip(slot: string) {
    if (!hero) return;
    closeSelector();
    onUnequip(hero.instanceId, slot);
  }

  /**
   * Selling is confirmed in the shared window, never by a second press on the
   * SELL button itself — that used to be the mechanism and it protected
   * nothing, since both presses land on the same pixel. For every rarity:
   * selling gear is irreversible however cheap the piece is.
   */
  function askSell(g: GearEntry) {
    clearPopups();
    confirmSell = g;
  }

  function runSell() {
    const g = confirmSell;
    confirmSell = null;
    if (!g) return;
    closeSelector();
    onSell(g.id);
  }

  // ---- the item panels -----------------------------------------------------
  //
  //   hover, nothing pressed   -> PREVIEW alone, at DETAIL_HOME
  //   press                    -> DETAIL (with actions) at DETAIL_HOME
  //   DETAIL up, hover another -> the DETAIL stays put and a PREVIEW opens to
  //                               its LEFT: left is what you are looking at,
  //                               right is what you have selected
  //   hover the same piece the DETAIL shows -> nothing new, so no second panel

  function infoRequest(g: GearEntry, withActions: boolean) {
    const worn = hero?.equipped?.[g.slot]?.id === g.id;
    const request: Record<string, unknown> = {
      owner: ITEM_INFO_OWNER,
      gear: g,
      anchor: { stage, designW: DESIGN_W, x: DETAIL_HOME.x, y: DETAIL_HOME.y },
      heroLevel: hero?.level,
      heroClass: hero ? hero.heroClass : undefined,
    };
    // Equip moves a piece another hero has on; the panel names who loses it.
    if (!worn) request.wornBy = wornByOther(heroes, g.id, hero?.instanceId)?.name ?? null;
    if (!withActions) return request;
    if (worn) {
      request.actions = [
        { label: "Remove", onClick: () => doUnequip(g.slot) },
        ...(selectorSlot ? [] : [{ label: "Change", primary: true, onClick: () => openSelector(g.slot) }]),
      ];
    } else {
      const blocked = hero ? equipRefusal(g, hero) != null : false;
      request.actions = [{ label: "Equip", primary: true, disabled: blocked, onClick: () => void doEquip(g) }];
      request.error = equipError?.gearId === g.id ? equipError.text : null;
      // Not on a piece another hero wears either (offersSell): the server
      // refuses that sale (GEAR_EQUIPPED) as it does the hero's own worn piece.
      if (offersSell(g, heroes)) request.sell = { amount: g.sellPrice!, lock: sellLock, onClick: () => askSell(g) };
    }
    return request;
  }

  $effect(() => {
    if (!hero || !stage) { hideItemInfo(undefined, ITEM_INFO_OWNER); return; }
    const detail = detailGearId ? gear.find((g) => g.id === detailGearId) ?? null : null;
    let preview = hoveredGearId ? gear.find((g) => g.id === hoveredGearId) ?? null : null;
    if (preview && detail && preview.id === detail.id) preview = null;

    if (detail) showItemInfo("pinned", infoRequest(detail, true) as never);
    else hideItemInfo("pinned", ITEM_INFO_OWNER);

    if (preview) {
      showItemInfo("preview", { ...infoRequest(preview, false), besidePinned: !!detail } as never);
    } else hideItemInfo("preview", ITEM_INFO_OWNER);
  });

  $effect(() => () => hideItemInfo(undefined, ITEM_INFO_OWNER));

  /**
   * A press that is not on the paperdoll, the selector or an item panel.
   *
   * Outside the whole screen leaves. Inside the selector but off the grid
   * closes just the open detail — the grid itself stays. Outside the selector
   * altogether closes the selector.
   */
  function pressedAt(e: PointerEvent) {
    if (!stage) return;
    if ((e.target as Element | null)?.closest?.("[data-ui-aside]")) return;
    const r = stage.getBoundingClientRect();
    if (r.width === 0) return;
    const x = ((e.clientX - r.left) / r.width) * DESIGN_W;
    const y = ((e.clientY - r.top) / r.height) * DESIGN_H;
    const within = (b: { x: number; y: number; w: number; h: number }) =>
      x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

    if (!selectorSlot) {
      // ON a tile, not merely within the paperdoll's bounding box — the hero
      // render and the gaps beside it are decoration, and a press on those is
      // a press on nothing (see onAnySlot()).
      if (detailGearId != null && !onAnySlot(x, y)) clearPopups();
      return;
    }
    if (within(SELECTOR_PANEL)) {
      const grid = { x: gridX, y: SELECTOR_GRID.startY, w: gridWidth, h: viewportH };
      if (detailGearId != null && !within(grid)) clearPopups();
      return;
    }
    if (within(slotsBounds())) return;
    closeSelector();
  }

  /** The centre square's own avatar — unframed, unlike a tile's. */
  function squareAvatar(size: number): string {
    paintTick();
    if (!hero?.avatarUrl) return "";
    return heroAvatarUrl({
      avatarUrl: hero.avatarUrl, avatarMaskUrl: hero.avatarMaskUrl,
      seedId: hero.heroId, element: hero.element, size, framed: false,
    });
  }

  const backIcon = $derived.by(() => {
    paintTick();
    return tinted(`${KIT_BASE}/buttons/arrow_back.png`, GOLD);
  });
  const statIcon = (key: string) => `${KIT_BASE}/icons_stats/${key}.png`;
  const slotIcon = (key: string) => `${KIT_BASE}/icons_equipment/${key}.png`;

  async function paint(res: number) {
    const F = frameSrc;
    await warmTints([
      ...framePairs([
        ["frame_rect", GOLD], ["frame_slot", GOLD], ["frame_slot", GOLD_ACTIVE],
        ["frame_button", GOLD],
      ]),
      [`${KIT_BASE}/buttons/arrow_back.png`, GOLD] as const,
      [CHEVRON_SRC, GOLD] as const,
      [frameSrc("divider"), GOLD] as const,
    ]);
    await warmFrames(
      [
        { src: F("frame_rect"), w: PANEL.w, h: PANEL.h },
        { src: F("frame_rect"), w: SELECTOR_PANEL.w, h: SELECTOR_PANEL.h },
        { src: F("frame_rect"), w: 620, h: 300 },
        { src: F("frame_slot"), tint: GOLD, w: BACK.size, h: BACK.size },
        { src: F("frame_slot"), tint: GOLD, w: SLOTS.size, h: SLOTS.size },
        { src: F("frame_slot"), tint: GOLD_ACTIVE, w: SLOTS.size, h: SLOTS.size },
        { src: F("frame_slot"), tint: GOLD, w: SELECTOR_GRID.size, h: SELECTOR_GRID.size },
        { src: F("frame_slot"), tint: GOLD, w: HEROES_BAR.tileSize, h: HEROES_BAR.tileSize },
        { src: F("frame_slot"), tint: GOLD_ACTIVE, w: HEROES_BAR.tileSize, h: HEROES_BAR.tileSize },
        { src: F("frame_button"), tint: GOLD, w: HERO_BLOCK.chip1W, h: HERO_BLOCK.chipH },
        { src: F("frame_button"), tint: GOLD, w: HERO_BLOCK.chip2W, h: HERO_BLOCK.chipH },
        { src: F("frame_button"), tint: GOLD, w: 250, h: 52 },
        { src: F("frame_button"), tint: GOLD_ACTIVE, w: 240, h: 58 },
        // The roster's divider: two fixed end-caps, a middle stretched sideways.
        { src: F("divider"), tint: GOLD, w: HEROES_BAR.dividerW, h: DIVIDER_H, inset: DIVIDER_INSET },
      ],
      res,
    );
    bumpPaint();
  }

  // The bar's avatars: the page on screen and the one after it, each tile
  // shown as it lands - never the whole roster up front (heroAvatar.ts
  // warmHeroAvatars; the same as Heroes, whose tiles share this cache).
  $effect(() => {
    void warmHeroAvatars(barAvatarSpecs(heroes, rosterPage, HEROES_BAR.tileCount, HEROES_BAR.tileSize), bumpPaint);
  });
  // The centre square stands only where a hero has no full body to show.
  $effect(() => {
    const h = hero;
    if (!h?.avatarUrl || h.frontUrl) return;
    void warmHeroAvatars([{
      avatarUrl: h.avatarUrl, avatarMaskUrl: h.avatarMaskUrl, seedId: h.heroId, element: h.element,
      size: Math.round(RENDER.h * 0.4), framed: false,
    }], bumpPaint);
  });

  $effect(() => {
    const res = resolution;
    void paint(res);
  });
</script>

<svelte:window onpointerdown={pressedAt} />

<Stage
  bind:stage
  panel={PANEL}
  onOutside={() => onNavigate("village")}
  onresolution={(r) => (resolution = r)}
>
  <Box x={PANEL.x} y={PANEL.y} w={PANEL.w} h={PANEL.h} frame="frame_rect" backdrop />

  <!-- Back to HEROES — a framed arrow, not a home button: this screen is
       reached from there, not from the village. -->
  <Box
    x={BACK.x} y={BACK.y} w={BACK.size} h={BACK.size} frame="frame_slot" tint={GOLD}
    label="Back to heroes" onclick={() => onNavigate("heroes")} tut="screen-close"
  >
    {#if backIcon}
      <img
        class="eq-back" src={backIcon} alt=""
        style:left="{(BACK.size - 32) / 2}px" style:top="{(BACK.size - 32) / 2}px"
      />
    {/if}
  </Box>

  {#if hero}
    <!-- The tutorial's "here is where you read a hero" bubble points at this
         whole left column - the name, the rarity, the element/class chips, the
         level and both stat columns - rather than at any one label. The rect is
         derived from the same layout constants the labels use (HERO_BLOCK.x on
         the left, STAT.col2's own right edge, the name's cap height down to the
         divider's bottom), so moving a label moves this with it. It is inert:
         nothing under it is interactive, and it exists only to be pointed at. -->
    <div
      class="eq-statszone"
      style:left="{HERO_BLOCK.x - 16}px"
      style:top="{HERO_BLOCK.nameY - HERO_BLOCK.nameCap}px"
      style:width="{STAT.col2.diffRightX + 16 - (HERO_BLOCK.x - 16)}px"
      style:height="{STAT.dividerBottom + 10 - (HERO_BLOCK.nameY - HERO_BLOCK.nameCap)}px"
      use:tutTarget={"equip-stats"}
      role="presentation"
    ></div>
    <!-- ── left: who, and what they are worth ─────────────────────────── -->
    <Label
      x={HERO_BLOCK.x} y={HERO_BLOCK.nameY} text={hero.name}
      size={fsFromCap(HERO_BLOCK.nameCap)} family="cinzel" weight="700" color={TEXT_UNIFIED}
    />
    <Label
      x={HERO_BLOCK.x} y={HERO_BLOCK.rarityY} text={(hero.rarity || "common").toUpperCase()}
      size={fsFromCap(HERO_BLOCK.rarityCap)} weight="600" spacing={1}
      color={RARITY_COLOR[hero.rarity] ?? RARITY_COLOR.common}
    />
    {#each [
      { key: "element", x: HERO_BLOCK.chip1X, w: HERO_BLOCK.chip1W,
        text: hero.element ? hero.element.toUpperCase() : "—",
        icon: elementIconSmall(hero.element) },
      { key: "class", x: HERO_BLOCK.chip2X, w: HERO_BLOCK.chip2W,
        text: hero.heroClass ? hero.heroClass.toUpperCase() : "—", icon: null },
    ] as chip (chip.key)}
      <Box x={chip.x} y={HERO_BLOCK.chipY} w={chip.w} h={HERO_BLOCK.chipH} frame="frame_button" tint={GOLD}>
        <!-- The chip's content is centred as ONE group, never a fixed offset. -->
        <div class="eq-chip" style:width="{chip.w}px" style:height="{HERO_BLOCK.chipH}px">
          {#if chip.icon}<img src={chip.icon} alt="" />{/if}
          <span>{chip.text}</span>
        </div>
      </Box>
    {/each}

    <Label
      x={LEFT_X} y={LV.y} text="Lv. {hero.level} / {hero.maxLevel}"
      size={21} family="cinzel" weight="600" color={TEXT_UNIFIED}
    />
    <!-- No per-level XP number: the API exposes only level/maxLevel, so the
         bar uses that honest ratio rather than a fabricated one. -->
    <div class="eq-bar" style:left="{BAR.x}px" style:top="{BAR.y}px"
      style:width="{BAR.w}px" style:height="{BAR.h}px" style:background={BAR.track}>
      {#if levelFraction(hero.level, hero.maxLevel) > 0}
        <div
          class="eq-barfill"
          style:width="max({BAR.h}px, {levelFraction(hero.level, hero.maxLevel) * 100}%)"
          style:background={GOLD_HEX}
        ></div>
      {/if}
    </div>

    {#each STAT_ROWS as row, r (r)}
      {#each [{ def: row[0], col: STAT.col1 }, { def: row[1], col: STAT.col2 }] as cell (cell.def.statKey)}
        {@const y = STAT.startY + r * STAT.gap}
        {@const raw = hero.stats ? hero.stats[cell.def.statKey] ?? null : null}
        {@const diff = statDiff(raw, baseline?.[cell.def.statKey] ?? null, cell.def.pct)}
        <img
          class="eq-staticon" src={statIcon(cell.def.icon)} alt=""
          style:left="{cell.col.iconX}px" style:top="{y - 4}px"
          style:width="{STAT.iconSize}px" style:height="{STAT.iconSize}px"
        />
        <Label
          x={cell.col.labelX} y={y + 9} size={21} color={TEXT_UNIFIED} baseline="middle"
          text={cell.def.labelFrom ? (hero.atkLabel || "Attack") : (cell.def.label ?? "")}
        />
        <Label
          x={cell.col.valueRightX} y={y + 9} text={statValue(raw, cell.def.pct)}
          size={22} weight="700" color={TEXT_UNIFIED} align="right" baseline="middle"
        />
        {#if diff}
          <Label
            x={cell.col.diffRightX} y={y + 9} text={diff.text} size={16} weight="700"
            color={diff.positive ? DIFF_POSITIVE : DIFF_NEGATIVE} align="right" baseline="middle"
          />
        {/if}
      {/each}
    {/each}
    <div
      class="eq-statdivider"
      style:left="{STAT.dividerX}px" style:top="{STAT.dividerTop}px"
      style:height="{STAT.dividerBottom - STAT.dividerTop}px" style:background={STAT.dividerColor}
    ></div>

    <!-- ── centre: the hero ───────────────────────────────────────────── -->
    {#if hero.frontUrl}
      <img
        class="eq-render" src={heroBody} alt=""
        style:left="{RENDER.x}px" style:top="{bodyBox.top}px" style:height="{bodyBox.height}px"
      />
    {:else}
      <!-- No front render: the head avatar when this hero has one, otherwise
           the monogram — NOT the portrait, which is the roster tile's art.
           Same order, and the same plain gold stroke, as the Phaser
           buildHeroSquare had (removed 2026-09-30, it had no caller). -->
      {@const size = Math.round(RENDER.h * 0.4)}
      {@const sx = RENDER.x - size / 2}
      {@const sy = RENDER.y + RENDER.h / 2 - size / 2}
      {@const avatar = squareAvatar(size)}
      <div
        class="eq-square" style:left="{sx}px" style:top="{sy}px"
        style:width="{size}px" style:height="{size}px"
        style:background={avatar ? "none" : "#101d2f"}
      >
        {#if avatar}
          <img src={avatar} alt="" />
        {:else}
          <span style:font-size="{Math.round(size * 0.5)}px">
            {(hero.name || "?").charAt(0).toUpperCase()}
          </span>
        {/if}
      </div>
    {/if}

    <!-- ── the paperdoll ──────────────────────────────────────────────── -->
    {#each EQUIP_SLOTS as def (def.slot)}
      {@const x = slotX(def)}
      {@const y = SLOTS.rowY[def.row]!}
      {@const worn = hero.equipped?.[def.slot] ?? null}
      <ItemTile
        {x} {y} size={SLOTS.size} rarity={worn ? worn.rarity : null}
        iconUrl={worn?.iconUrl ?? null}
        frameTint={selectorSlot === def.slot ? GOLD_ACTIVE : GOLD}
        label={worn ? `${def.label}: ${worn.rarity} — show stats` : `${def.label}: empty — choose one`}
        onclick={() => pressSlot(def.slot)}
        tut={def.slot === "ring" ? "equip-slot-ring" : null}
      />
      {#if !worn}
        <!-- An empty slot shows the kit's own grey silhouette. No rarity, so
             no glow either. -->
        <img
          class="eq-sloticon" src={slotIcon(def.icon)} alt=""
          style:left="{x + (SLOTS.size - SLOTS.emptyIcon) / 2}px"
          style:top="{y + (SLOTS.size - SLOTS.emptyIcon) / 2}px"
          style:width="{SLOTS.emptyIcon}px" style:height="{SLOTS.emptyIcon}px"
        />
      {/if}
      <!-- The slot's name UNDER the tile, never over the item that fills it. -->
      <Label
        x={x + SLOTS.size / 2} y={y + SLOTS.size + 2} text={def.label.toUpperCase()}
        size={11} weight="700" spacing={1} color={TEXT_UNIFIED} align="center"
      />
    {/each}
  {/if}

  <!-- ── the roster ───────────────────────────────────────────────────── -->
  <HeroesBar
    {heroes} {selectedIndex} page={rosterPage}
    onSelectHero={selectHero}
    onPageChange={(p) => (rosterPage = p)}
  />

  <!-- ── the gear selector, over everything it happens to cover ───────── -->
  {#if selectorSlot && hero}
    <GearSelector
      gearSlot={selectorSlot}
      items={selectorItems}
      equippedGear={selectorEquipped}
      selectedGear={selectorSelected}
      baseStats={hero.baseStats}
      heroLevel={hero.level}
      atkLabel={hero.atkLabel}
      onSelectTile={(g) => (selectorSelectedId = g.id)}
      onEquipTile={(g) => doEquip(g)}
      onHoverTile={(g, trigger) => {
        if (trigger === "click") detailGearId = g.id;
        else hoveredGearId = g.id;
      }}
      onLeaveTile={(g) => { if (hoveredGearId === g.id) hoveredGearId = null; }}
      onConfirm={() => (selectorSelected ? doEquip(selectorSelected) : closeSelector())}
      onAutoSelect={() => { if (selectorItems.length) selectorSelectedId = selectorItems[0]!.id; }}
    />
  {/if}
</Stage>

{#if confirmSell}
  <Confirm
    body={`Sell this ${confirmSell.rarity ?? ""} ${confirmSell.slot}${confirmSell.sellPrice != null ? ` for ${confirmSell.sellPrice} Gold` : ""}?`.replace(/\s+/g, " ")}
    note="Selling is permanent."
    confirmLabel="YES"
    onConfirm={runSell}
    onCancel={() => (confirmSell = null)}
  />
{/if}

<style>
  .eq-back { position: absolute; width: 32px; height: 32px; object-fit: contain; }
  /* Inert: it is a tutorial anchor, never a control. It must still be the
     element `elementFromPoint` finds at its own centre, or the tutorial would
     never count it as visible — so it cannot be pointer-events:none. Nothing
     it covers is interactive. */
  .eq-statszone { position: absolute; background: transparent; }
  .eq-chip {
    position: absolute; left: 0; top: 0;
    display: flex; align-items: center; justify-content: center; gap: 8px;
    font: 700 15px Manrope, sans-serif; color: #ffffff;
  }
  .eq-chip img { display: block; width: 24px; height: 24px; object-fit: contain; }
  .eq-bar { position: absolute; border-radius: 5px; overflow: hidden; }
  .eq-barfill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 5px; }
  .eq-staticon { position: absolute; object-fit: contain; }
  .eq-statdivider { position: absolute; width: 1px; }
  /* Anchored by its own centre, so the render stays on the axis the paperdoll
     flanks whatever its aspect is. */
  .eq-render {
    position: absolute; object-fit: contain; width: auto;
    transform: translateX(-50%);
    /* the full body's canvas is wider than the figure; its transparent sides
       lie over the paperdoll's slots and must not take their clicks */
    pointer-events: none;
  }
  .eq-sloticon { position: absolute; object-fit: contain; pointer-events: none; }
  .eq-square {
    position: absolute; display: flex; align-items: center; justify-content: center;
    border: 2px solid rgba(214, 176, 108, 0.6);
    font-family: Cinzel, Georgia, serif; font-weight: 700; color: #ffffff;
  }
  .eq-square img { display: block; width: 100%; height: 100%; }
</style>
