<script lang="ts" module>
  /** INV stays on until the player presses it again - across heroes and across closing the window. */
  let inventoryRemembered = false;
</script>

<script lang="ts">
  /**
   * The HEROES window of the PC layout (pcLayout.ts; pcHeroesLayout.ts holds
   * its geometry). One window, three columns: the roster with its search | the
   * hero, the Heroes tabs, the stats and the spells | the paperdoll and the bag.
   *
   * It is the old Heroes and Equipment screens side by side, not a new set of
   * rules: the same entries (heroEntries.ts), the same refusals (equipFit.ts),
   * the same item panel (itemInfo.ts), the same confirms, and the same calls
   * out to App - equip, unequip, sell, a spell unlock, the defense team, a
   * favourite. What is new is how the pieces get there: a piece is dragged
   * from the bag onto its slot (or double-clicked) - onto a worn one too, which
   * swaps them, as Equip does - and a worn piece dragged back to the bag comes
   * off. Hovering a piece compares it with what the hero has on in that slot -
   * beside it, and in the STATS panel. INV, beside the bag's filter, shows
   * every piece the player owns, with who wears it.
   *
   * App shows it on the PC layout, the tutorial's included (2026-10-19). The
   * tutorial's targets are the old screens' ids on this window's own controls,
   * so the developer's script reads the same here: the first roster tile is
   * "heroes-hero", FAVORITE is "heroes-favorite", the STATS panel
   * "equip-stats", the ring slot, a ring in the bag and the item panel's Equip
   * the equip step's path, and the SKILL tab ("heroes-skill"), the locked slot
   * and its YES the skill step's. Heroes' EQUIPMENT tab has no counterpart
   * here: that step passes on its own (TutorialStep.skipOnPc).
   *
   * Its chrome is the kit's window (ui/PcWindow.svelte); "screen-close" stands on its X.
   */
  import type { AccountView, SkillRef } from "../api";
  import {
    GOLD, GOLD_ACTIVE, GOLD_DIM, GOLD_HEX, TEXT_UNIFIED, TEXT_DIM, DIFF_POSITIVE, DIFF_NEGATIVE,
    RARITY_COLOR, DESIGN_W,
  } from "./shared.js";
  import { warmTints, framePairs, frameSrc, KIT_BASE } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint } from "../ui/stageContext.svelte";
  import { heroAvatarUrl, warmHeroAvatars, barAvatarSpecs } from "../ui/heroAvatar";
  import { showLockTip, hideLockTip } from "../ui/lockHint";
  import { elementIconSmall } from "./equipmentAssets";
  import { skillIconUrl } from "../skillIcons";
  import { skillReach, skillCooldown, skillEffectLine } from "../skillCard";
  import { skillLore } from "../skillLore";
  import SkillInfo from "../SkillInfo.svelte";
  import SpellIconArt from "../SpellIconArt.svelte";
  import { kitLine } from "../ui/pcKit";
  import { heroStory, classRole } from "../heroLore";
  import { heroClassLine } from "./heroClassLine";
  import { DEFAULT_CONFIG } from "../../../../src/game/config";
  import { showItemInfo, hideItemInfo } from "../itemInfo";
  import { ITEM_CATALOG, itemDisplayName } from "../itemIcons";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import TextField from "../ui/TextField.svelte";
  import ScrollList from "../ui/ScrollList.svelte";
  import HeroTile from "../ui/HeroTile.svelte";
  import ItemTile from "../ui/ItemTile.svelte";
  import Padlock from "../ui/Padlock.svelte";
  import { UI_ICON } from "../ui/uiIcons";
  import Confirm from "../ui/Confirm.svelte";
  import PcCollection from "./PcCollection.svelte";
  import PcPager from "./PcPager.svelte";
  import HeroDetail from "./HeroDetail.svelte";
  import { buildGear, buildHeroes, type GearEntry, type HeroEntry } from "./heroEntries";
  import { equipRefusal, wornByOther, offersSell, equipErrorText } from "./equipFit";
  import { STAT_ROWS, levelFraction, statValue } from "./equipmentLayout";
  import { slotState, toggleDefense, defenseTitle, DEFENSE_MAX, tabLabel, canUnlockNextSpell } from "./heroesLayout";
  import { TUTORIAL_SELL_REASON, gearSaleLockedByTutorial } from "../../../../src/game/tutorialGear";
  import { tutTarget, type TutTargetParam } from "../tutorial/targets";
  import { modalRect } from "../ui/modal";
  import { PC_WINDOW_INSETS } from "../pcLayout";
  import PcWindow from "../ui/PcWindow.svelte";
  import PcTabs from "../ui/PcTabs.svelte";
  import PcPanel from "../ui/PcPanel.svelte";
  import { typingInto } from "../hotkeys";
  import type { GearSlot } from "../../../../src/game/types";
  import {
    PCH_WINDOW, TOOLS, ROSTER_PANEL, ROSTER, ROSTER_PAGE, HERO, FAVORITE, PCH_TABS, PCH_PANEL,
    PCH_STATS_BOX, PCH_SKILLS_BOX, PCH_SKILLS, PCH_STATS, PCH_SPELLS, PCH_DEFENSE, DOLL_PANEL, DOLL, DOLL_ORDER, BAG_PANEL, BAG,
    TIP, rosterTile, dollSlot, bagTile, bagFor, inventoryFor, dropVerdict, spellSlotX, compareRows, filterRoster, rosterRarities, type PcHeroTab,
  } from "./pcHeroesLayout";

  const OWNER = "pc-heroes";

  let {
    account,
    initialIndex = 0,
    onClose,
    onIndexChange = () => {},
    onUnlockSpell,
    onSetDefenseTeam,
    onSetHeroFavorite,
    onEquip,
    onUnequip,
    onSell,
  }: {
    account: AccountView;
    initialIndex?: number;
    onClose: () => void;
    onIndexChange?: (index: number) => void;
    onUnlockSpell: (instanceId: string) => Promise<unknown>;
    onSetDefenseTeam: (instanceIds: string[]) => Promise<unknown>;
    onSetHeroFavorite: (instanceId: string, favorite: boolean) => Promise<unknown>;
    /** Resolves to the server's refusal code when the equip failed, null when it went through. */
    onEquip: (heroInstanceId: string, gearId: string) => Promise<string | null> | void;
    onUnequip: (heroInstanceId: string, slot: string) => void;
    onSell: (gearId: string) => void;
  } = $props();

  let resolution = $state(1);
  let stage = $state<HTMLDivElement | null>(null);
  let selectedId = $state<string | null>(null);
  let page = $state(0);
  let query = $state("");
  let rarity = $state<string | null>(null);
  let tab = $state<PcHeroTab>("stats");
  let selectedSpell = $state(0);
  let bagSlot = $state<GearSlot | null>(null);
  let bagRow = $state(0);
  let collectionOpen = $state(false);
  let detailHero = $state<HeroEntry | null>(null);
  let unlockConfirm = $state<{ index: number; cost: number } | null>(null);
  let confirmSell = $state<GearEntry | null>(null);
  let busy = $state({ unlock: false, defense: false, favorite: false });
  /**
   * The bag piece under the pointer, the one dragged and where from (the bag,
   * or a paperdoll slot on its way back to the bag), the slot it is over, and
   * the pressed one.
   */
  let hovered = $state<GearEntry | null>(null);
  let dragged = $state<GearEntry | null>(null);
  let dragFrom = $state<"bag" | "slot">("bag");
  let overSlot = $state<string | null>(null);
  let overBag = $state(false);
  let inventory = $state(inventoryRemembered);
  let detailId = $state<string | null>(null);
  let equipError = $state<{ gearId: string; text: string } | null>(null);

  const gear = $derived(buildGear(account));
  const heroes = $derived(buildHeroes(account, gear));
  // SELL is locked while the tutorial waits for a piece to be worn - the server refuses it too (tutorialGear.ts)
  const sellLock = $derived(!!account.tutorial && gearSaleLockedByTutorial(!account.tutorial.active, account.tutorial.step, DEFAULT_CONFIG.tutorial.steps) ? TUTORIAL_SELL_REASON : null);
  const selectedIndex = $derived(Math.max(0, heroes.findIndex((h) => h.instanceId === selectedId)));
  const hero = $derived<HeroEntry | null>(heroes[selectedIndex] ?? null);
  const defenseTeam = $derived(account.defenseTeam ?? []);
  const spellTiers = $derived((account.spellTiers ?? []) as { requiredLevel: number; goldCost: number }[]);
  const rarities = $derived(rosterRarities(heroes));
  /** A rarity the roster no longer holds (its last hero was fed away) filters nothing. */
  const rarityOn = $derived(rarity && rarities.includes(rarity) ? rarity : null);
  const listed = $derived(filterRoster(heroes, query, rarityOn));
  const pages = $derived(Math.max(1, Math.ceil(listed.length / ROSTER_PAGE)));
  const onPage = $derived(listed.slice(page * ROSTER_PAGE, (page + 1) * ROSTER_PAGE));
  /** The spells this hero has: the locked ones are the SKILL tab's. */
  const spells = $derived(hero ? (hero.skills as unknown as SkillRef[]).slice(0, hero.unlockedSpells ?? hero.skills.length) : []);
  /** The bag beside the hero, or with INV on every piece the player owns, each with who wears it. */
  const listedGear = $derived(inventory ? inventoryFor(gear, heroes, bagSlot) : bagFor(gear, hero, bagSlot).map((g) => ({ gear: g, wornBy: null })));
  const bag = $derived(listedGear.map((e) => e.gear));
  const wornByOf = $derived(new Map(listedGear.map((e) => [e.gear.id, e.wornBy])));
  const bagRows = $derived(Math.max(1, Math.ceil(bag.length / BAG.cols)));
  const bagMaxRow = $derived(Math.max(0, bagRows - BAG.rows));
  const bagShown = $derived(bag.slice(bagRow * BAG.cols, (bagRow + BAG.rows) * BAG.cols));
  /** The piece being weighed - dragged, or hovered - against the one worn in its slot. */
  const weighed = $derived(dragged ?? hovered);
  const weighedWorn = $derived(weighed && hero ? hero.equipped?.[weighed.slot] ?? null : null);
  const compare = $derived(compareRows(hero?.baseStats ?? null, weighedWorn, weighed));
  const compareByKey = $derived(new Map(compare.map((r) => [r.def.statKey, r])));

  $effect(() => {
    if (!heroes.length) return;
    if (!selectedId || !heroes.some((h) => h.instanceId === selectedId)) {
      const i = Math.max(0, Math.min(initialIndex, heroes.length - 1));
      selectedId = heroes[i]!.instanceId;
      page = Math.floor(i / ROSTER_PAGE);
    }
  });
  $effect(() => { onIndexChange(selectedIndex); });
  // A changed search starts at its first page; compared by hand, so the opening
  // page the effect above chose is not reset by this one's first run.
  let lastFilter = "|";
  $effect(() => {
    const now = `${query}|${rarityOn ?? ""}`;
    if (now !== lastFilter) { lastFilter = now; page = 0; }
  });
  $effect(() => { if (page >= pages) page = pages - 1; });
  $effect(() => { if (bagRow > bagMaxRow) bagRow = bagMaxRow; });
  // A piece that no longer exists (sold, or equipped) cannot stay hovered or shown.
  $effect(() => {
    const has = (g: GearEntry | null) => !!g && gear.some((x) => x.id === g.id);
    if (hovered && !has(hovered)) hovered = null;
    if (detailId && !gear.some((x) => x.id === detailId)) detailId = null;
  });

  /** The tutorial's skill step points only at a hero who can unlock now, as on the old Heroes screen. */
  const canUnlock = (h: HeroEntry | null) => !!h && canUnlockNextSpell(h, spellTiers, account.gold);
  /**
   * A tab's tutorial target. SKILL when the selected hero can unlock a spell and its slots are not shown (the old
   * screen opens on SKILL and needs no such step); STATS stands in for the
   * stats panel when another tab hides it, so the stats step is never a
   * pointer at nothing.
   */
  const tabTut = (key: string): TutTargetParam => {
    if (key === "skill") return { id: "heroes-skill", ready: tab !== "skill" && (tab === "defense" || canUnlock(hero)) };
    if (key === "stats") return { id: "equip-stats", ready: tab !== "stats" };
    return null;
  };

  const nameOf = (g: GearEntry) => {
    const art = g.itemId ? ITEM_CATALOG.find((a) => a.id === g.itemId) : null;
    return art ? itemDisplayName(art) : `${cap(g.rarity)} ${cap(g.slot)}`;
  };
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const statIcon = (key: string) => `${KIT_BASE}/icons_stats/${key}.png`;
  const slotIcon = (key: string) => `${KIT_BASE}/icons_equipment/${key}.png`;

  // ---- the roster -------------------------------------------------------------
  function selectHero(next: HeroEntry) {
    if (tab === "defense") { void toggleDefenseHero(next); return; }
    selectedId = next.instanceId;
    selectedSpell = 0;
    unlockConfirm = null;
    clearItem();
  }
  /** Tab walks the heroes the search leaves, so it never lands on one out of sight. */
  function stepHero(dir: 1 | -1) {
    if (!listed.length) return;
    const at = listed.findIndex((h) => h.instanceId === selectedId);
    const i = (at + dir + listed.length) % listed.length;
    selectedId = listed[i]!.instanceId;
    page = Math.floor(i / ROSTER_PAGE);
    clearItem();
  }
  function nextRarity() {
    const options: (string | null)[] = [null, ...rarities];
    rarity = options[(options.indexOf(rarityOn) + 1) % options.length] ?? null;
  }

  // ---- the Heroes tabs (Heroes.svelte's own flows) -------------------------
  function pressTab(key: string) {
    if (key === "collection") { collectionOpen = true; return; }
    tab = key as PcHeroTab;
  }
  async function toggleFavorite() {
    if (busy.favorite || !hero) return;
    const id = hero.instanceId;
    busy.favorite = true;
    try {
      await onSetHeroFavorite(id, !hero.favorite);
      const idx = listed.findIndex((h) => h.instanceId === id);
      if (idx >= 0) page = Math.floor(idx / ROSTER_PAGE);
    } finally { busy.favorite = false; }
  }
  async function toggleDefenseHero(target: HeroEntry) {
    if (busy.defense) return;
    const next = toggleDefense(defenseTeam, target.instanceId);
    if (!next) return;
    busy.defense = true;
    try { await onSetDefenseTeam(next); } finally { busy.defense = false; }
  }
  async function doUnlock() {
    const pending = unlockConfirm;
    unlockConfirm = null;
    if (!pending || !hero || busy.unlock) return;
    busy.unlock = true;
    try { await onUnlockSpell(hero.instanceId); } catch (e) { console.error("[PcHeroes] spell unlock failed", e); } finally { busy.unlock = false; }
  }

  // ---- the gear (Equipment.svelte's own flows) -----------------------------
  async function doEquip(g: GearEntry) {
    if (!hero) return;
    // A piece this hero cannot wear opens its panel, where Equip is greyed and
    // the unmet requirement says why - no red error for what the client knew.
    if (equipRefusal(g, hero)) { detailId = g.id; equipError = null; return; }
    if (hero.equipped?.[g.slot]?.id === g.id) return;
    clearItem();
    const failed = await onEquip(hero.instanceId, g.id);
    if (failed) { detailId = g.id; equipError = { gearId: g.id, text: equipErrorText(failed, g) }; }
  }
  function clearItem() { detailId = null; equipError = null; hovered = null; }
  function pressSlot(slot: GearSlot) {
    const worn = hero?.equipped?.[slot] ?? null;
    if (worn) { hovered = null; detailId = worn.id; return; }
    detailId = null;
    bagSlot = bagSlot === slot ? null : slot;
    bagRow = 0;
  }

  function infoRequest(g: GearEntry) {
    const worn = hero?.equipped?.[g.slot]?.id === g.id;
    const request: Record<string, unknown> = {
      owner: OWNER, gear: g, heroLevel: hero?.level, heroClass: hero ? hero.heroClass : undefined,
      anchor: { stage, designW: DESIGN_W, x: window_.x + PCH_PANEL.x + 40, y: window_.y + 130 },
      // Esc and a press outside close it (ItemInfoHost), as in the old Equipment.
      dismissOnOutsideClick: true,
      onDismiss: clearItem,
    };
    if (worn) {
      request.actions = [{ label: "Remove", onClick: () => { if (hero) { clearItem(); onUnequip(hero.instanceId, g.slot); } } }];
    } else {
      request.wornBy = wornByOther(heroes, g.id, hero?.instanceId)?.name ?? null;
      const blocked = hero ? equipRefusal(g, hero) != null : false;
      request.actions = [{ label: "Equip", primary: true, disabled: blocked, onClick: () => void doEquip(g) }];
      request.error = equipError?.gearId === g.id ? equipError.text : null;
      if (offersSell(g, heroes)) request.sell = { amount: g.sellPrice!, lock: sellLock, onClick: () => { clearItem(); confirmSell = g; } };
    }
    return request;
  }
  $effect(() => {
    const d = detailId ? gear.find((g) => g.id === detailId) ?? null : null;
    if (d && stage) showItemInfo("pinned", infoRequest(d) as never);
    else hideItemInfo("pinned", OWNER);
  });
  $effect(() => () => hideItemInfo(undefined, OWNER));

  // ---- drag and drop -----------------------------------------------------------
  // A bag piece onto a slot equips it - onto a worn one too: the server puts
  // the new piece on and the old one goes back to the bag, as Equip does
  // (gear.ts equipGear). A slot the piece cannot go in shows why as the lock's
  // tooltip and takes no drop. A worn piece dragged onto the bag comes off.
  function dragStart(e: DragEvent, g: GearEntry, from: "bag" | "slot" = "bag") {
    dragged = g;
    dragFrom = from;
    hovered = null;
    detailId = null;
    e.dataTransfer?.setData("text/plain", g.id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  }
  function dragEnd() { dragged = null; overSlot = null; overBag = false; hideLockTip(); }
  const verdictOn = (slot: string) => (dragged && hero && dragFrom === "bag" ? dropVerdict(dragged, slot, hero) : null);
  function dragOver(e: DragEvent, slot: string) {
    const v = verdictOn(slot);
    if (!v) return;
    if (overSlot !== slot) {
      overSlot = slot;
      if (v.ok) hideLockTip();
      else showLockTip(e.currentTarget as HTMLElement, v.reason);
    }
    if (!v.ok) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  }
  function dragLeave(e: DragEvent, slot: string) {
    if (overSlot !== slot) return;
    overSlot = null;
    hideLockTip(e.currentTarget as HTMLElement);
  }
  function drop(e: DragEvent, slot: string) {
    e.preventDefault();
    const g = dragged;
    const v = verdictOn(slot);
    dragEnd();
    if (g && v?.ok) void doEquip(g);
  }
  function bagOver(e: DragEvent) {
    if (!dragged || dragFrom !== "slot") return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    overBag = true;
  }
  function bagDrop(e: DragEvent) {
    e.preventDefault();
    const g = dragged;
    const from = dragFrom;
    dragEnd();
    if (g && hero && from === "slot" && hero.equipped?.[g.slot]?.id === g.id) { clearItem(); onUnequip(hero.instanceId, g.slot); }
  }

  function onKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey || typingInto(e.target)) return;
    if (collectionOpen || detailHero || unlockConfirm || confirmSell) return;
    if (e.key === "Tab") { e.preventDefault(); stepHero(e.shiftKey ? -1 : 1); }
  }
  function onWheel(e: WheelEvent) {
    e.preventDefault();
    bagRow = Math.max(0, Math.min(bagMaxRow, bagRow + Math.sign(e.deltaY)));
  }

  // ---- paint --------------------------------------------------------------------
  /** INV's mark of who wears a piece: the roster tile's own avatar (a baked kind), else the hero's portrait. */
  const faceOf = (h: HeroEntry): string =>
    (h.avatarUrl ? heroAvatarUrl({ avatarUrl: h.avatarUrl, avatarMaskUrl: h.avatarMaskUrl, seedId: h.heroId, element: h.element, size: ROSTER.size, framed: true }) : "")
    || h.portraitUrl || "";
  async function paint(res: number) {
    const F = frameSrc;
    await warmTints(framePairs([
      ["frame_rect", GOLD], ["frame_slot", GOLD], ["frame_slot", GOLD_ACTIVE], ["frame_slot", GOLD_DIM],
      ["frame_button", GOLD], ["frame_button", GOLD_ACTIVE],
    ]));
    await warmFrames([
      { src: F("frame_rect"), w: PCH_WINDOW.width, h: PCH_WINDOW.height },
      { src: F("frame_rect"), w: ROSTER_PANEL.w, h: ROSTER_PANEL.h },
      { src: F("frame_rect"), w: PCH_PANEL.w, h: PCH_PANEL.h },
      { src: F("frame_rect"), w: PCH_STATS_BOX.w, h: PCH_STATS_BOX.h },
      { src: F("frame_rect"), w: PCH_SKILLS_BOX.w, h: PCH_SKILLS_BOX.h },
      { src: F("frame_rect"), w: DOLL_PANEL.w, h: DOLL_PANEL.h },
      { src: F("frame_rect"), w: BAG_PANEL.w, h: BAG_PANEL.h },
      { src: F("frame_slot"), tint: GOLD, w: ROSTER.size, h: ROSTER.size },
      { src: F("frame_slot"), tint: GOLD_ACTIVE, w: ROSTER.size, h: ROSTER.size },
      { src: F("frame_slot"), tint: GOLD, w: DOLL.size, h: DOLL.size },
      { src: F("frame_slot"), tint: GOLD_ACTIVE, w: DOLL.size, h: DOLL.size },
      { src: F("frame_slot"), tint: GOLD, w: BAG.size, h: BAG.size },
      { src: F("frame_slot"), tint: GOLD, w: TIP.icon, h: TIP.icon },
      { src: F("frame_slot"), tint: GOLD, w: PCH_SKILLS.icon, h: PCH_SKILLS.icon },
      { src: F("frame_slot"), tint: GOLD, w: PCH_SPELLS.size, h: PCH_SPELLS.size },
      { src: F("frame_slot"), tint: GOLD_ACTIVE, w: PCH_SPELLS.size, h: PCH_SPELLS.size },
      { src: F("frame_slot"), tint: GOLD_DIM, w: PCH_SPELLS.size, h: PCH_SPELLS.size },
      { src: F("frame_slot"), tint: GOLD, w: PCH_DEFENSE.size, h: PCH_DEFENSE.size },
      { src: F("frame_button"), tint: GOLD, w: PCH_TABS.w, h: PCH_TABS.h },
      { src: F("frame_button"), tint: GOLD_ACTIVE, w: PCH_TABS.w, h: PCH_TABS.h },
      { src: F("frame_button"), tint: GOLD, w: FAVORITE.w, h: FAVORITE.h },
      { src: F("frame_button"), tint: GOLD_ACTIVE, w: FAVORITE.w, h: FAVORITE.h },
      { src: F("frame_button"), tint: GOLD, w: TOOLS.searchW, h: TOOLS.h },
      { src: F("frame_button"), tint: GOLD, w: TOOLS.rarityW, h: TOOLS.h },
    ], res);
    bumpPaint();
  }
  $effect(() => { void paint(resolution); });
  $effect(() => {
    void warmHeroAvatars(barAvatarSpecs(listed, page, ROSTER_PAGE, ROSTER.size), bumpPaint);
  });

  const defenseX = (i: number) => PCH_PANEL.x + (PCH_PANEL.w - (DEFENSE_MAX * PCH_DEFENSE.size + (DEFENSE_MAX - 1) * PCH_DEFENSE.gap)) / 2 + i * (PCH_DEFENSE.size + PCH_DEFENSE.gap);
  const window_ = modalRect(PCH_WINDOW.width, PCH_WINDOW.height);
  // The comparison sits over the hero's facts, beside the bag and clear of the
  // STATS panel, whose own numbers show the same change.
  const tipBox = $derived(weighed && bagShown.some((g) => g.id === weighed.id) ? { x: TIP.x, y: TIP.y } : null);
</script>

<svelte:window onkeydown={onKey} />

<Stage
  bind:stage
  panel={window_}
  scrim="rgba(3, 6, 14, 0.4)"
  area={PC_WINDOW_INSETS}
  onOutside={onClose}
  onresolution={(r) => (resolution = r)}
>
  <PcWindow title="Heroes" {onClose} closeTut="screen-close" rect={window_}>

    <!-- ── A: the roster ─────────────────────────────────────────────────── -->
    <TextField x={TOOLS.x} y={TOOLS.y} w={TOOLS.searchW} h={TOOLS.h} bind:value={query} placeholder="Search heroes" maxlength={24} label="Search heroes" />
    {@const rarityText = rarityOn ? rarityOn.toUpperCase() : "ALL RARITIES"}
    <Box x={TOOLS.rarityX} y={TOOLS.y} w={TOOLS.rarityW} h={TOOLS.h} frame="frame_button" tint={GOLD} label="Rarity shown: {rarityText}" onclick={nextRarity}>
      <Label x={TOOLS.rarityW / 2} y={TOOLS.h / 2} text={rarityText} size={16} weight="700" color={TEXT_UNIFIED} align="center" baseline="middle" />
    </Box>
    <Box x={ROSTER_PANEL.x} y={ROSTER_PANEL.y} w={ROSTER_PANEL.w} h={ROSTER_PANEL.h} frame="frame_rect" backdrop />
    <div class="pch-head" style:left="{ROSTER.x}px" style:top="{ROSTER_PANEL.headY - 14}px">
      <span>COLLECTION</span>
      <b>{listed.length === heroes.length ? `${heroes.length}` : `${listed.length} / ${heroes.length}`}</b>
    </div>
    <PcPager x={ROSTER.x + 170} y={ROSTER_PANEL.headY - 17} width={ROSTER_PANEL.w - (ROSTER.x - ROSTER_PANEL.x) * 2 - 170} end {page} {pages}
      onstep={(d) => (page = Math.max(0, Math.min(pages - 1, page + d)))} />
    {#each onPage as h, k (h.instanceId)}
      {@const pos = rosterTile(k)}
      <HeroTile
        x={pos.x} y={pos.y} size={ROSTER.size} hero={h} level={h.level}
        selected={tab === "defense" ? defenseTeam.includes(h.instanceId) : h.instanceId === hero?.instanceId}
        dot={tab === "defense" ? h.onActiveTeam : h.favorite}
        label={tab === "defense" ? `${defenseTeam.includes(h.instanceId) ? "Remove" : "Add"} ${h.name} ${defenseTeam.includes(h.instanceId) ? "from" : "to"} the defense team` : h.name}
        tut={[
          k === 0 ? "heroes-hero" : null,
          tab === "defense" ? null : { id: "heroes-hero-skill", ready: canUnlock(h) },
        ]}
        onclick={() => selectHero(h)}
      />
    {/each}
    {#if listed.length === 0}
      <Label x={ROSTER_PANEL.x + ROSTER_PANEL.w / 2} y={ROSTER_PANEL.y + ROSTER_PANEL.h / 2} text="No hero matches." size={16} color={TEXT_DIM} align="center" baseline="middle" />
    {/if}

    {#if hero}
      <!-- ── B: the hero ───────────────────────────────────────────────── -->
      <!-- No portrait and no element word (the developer, 2026-11-02): the
           roster's tile shows the hero, the medallion its element, and the
           line says only the class the server equips by (heroClassLine.ts). -->
      <Label x={HERO.x} y={HERO.rarityY} text={(hero.rarity || "common").toUpperCase()} size={14} weight="700" spacing={1} color={RARITY_COLOR[hero.rarity] ?? RARITY_COLOR.common} />
      <div class="pch-name" style:left="{HERO.x}px" style:top="{HERO.nameY}px" style:width="{HERO.w}px" style:font-size="{HERO.nameSize}px">{hero.name}</div>
      <div class="pch-meta" style:left="{HERO.x}px" style:top="{HERO.metaY}px" style:width="{FAVORITE.x - HERO.x - 12}px" style:height="{HERO.metaH}px">
        <!-- every element has a medallion (equipmentAssets.ts); a name that is none shows only the class -->
        {#if elementIconSmall(hero.element)}<img src={elementIconSmall(hero.element)} alt="" style:width="{HERO.iconSize}px" style:height="{HERO.iconSize}px" />{/if}
        <span>{heroClassLine(hero.heroClass, hero.heroId)}</span>
      </div>
      {@const favLabel = tabLabel("favorite", "FAVORITE", !!hero.favorite)}
      <Box x={FAVORITE.x} y={FAVORITE.y} w={FAVORITE.w} h={FAVORITE.h} frame="frame_button" tint={hero.favorite ? GOLD_ACTIVE : GOLD} label={favLabel} onclick={() => void toggleFavorite()} tut="heroes-favorite">
        <div class="pch-tab" style:width="{FAVORITE.w}px" style:height="{FAVORITE.h}px" style:color={hero.favorite ? "#f5d696" : "#ffffff"}>{favLabel}</div>
      </Box>
      <Label x={HERO.x} y={HERO.lvY} text="Lv. {hero.level} / {hero.maxLevel}" size={18} family="cinzel" weight="600" color={TEXT_UNIFIED} />
      <div class="pch-bar" style:left="{HERO.x}px" style:top="{HERO.barY}px" style:width="{HERO.w}px">
        <div style:width="max(8px, {levelFraction(hero.level, hero.maxLevel) * 100}%)" style:background={GOLD_HEX}></div>
      </div>

      <div class="pch-tabs" style:left="{PCH_TABS.x}px" style:top="{PCH_TABS.y}px" style:width="{PCH_PANEL.w}px">
        <PcTabs active={tab} onSelect={pressTab} tabs={PCH_TABS.keys.map((key, i) => ({ key, label: PCH_TABS.labels[i]!, tut: tabTut(key) }))} />
      </div>

      {#if tab === "stats"}
        <Box x={PCH_STATS_BOX.x} y={PCH_STATS_BOX.y} w={PCH_STATS_BOX.w} h={PCH_STATS_BOX.h} frame="frame_rect" backdrop />
        {#each STAT_ROWS as row, r (r)}
          {#each row as def, c (def.statKey)}
            {@const x = c === 0 ? PCH_STATS.col1 : PCH_STATS.col2}
            {@const y = PCH_STATS.y + r * PCH_STATS.pitch}
            {@const mid = y + PCH_STATS.pitch / 2}
            {@const d = compareByKey.get(def.statKey)}
            <img class="pch-staticon" src={statIcon(def.icon)} alt="" style:left="{x}px" style:top="{mid - PCH_STATS.iconSize / 2}px" style:width="{PCH_STATS.iconSize}px" />
            <Label x={x + 34} y={mid} size={16} color={TEXT_UNIFIED} baseline="middle" text={def.labelFrom ? (hero.atkLabel || "Attack") : (def.label ?? "")} />
            <!-- The change a weighed piece would make goes BEFORE the number, as
                 the item panel's "+N" beside SELL reads (the developer, 2026-10-17). -->
            {#if d}
              <Label x={x + PCH_STATS.colW - PCH_STATS.valueW} y={mid} size={15} weight="700" color={d.positive ? DIFF_POSITIVE : DIFF_NEGATIVE} align="right" baseline="middle" text={d.text} />
            {/if}
            <Label x={x + PCH_STATS.colW} y={mid} size={18} weight="700" color={TEXT_UNIFIED} align="right" baseline="middle" text={statValue(hero.stats?.[def.statKey] ?? null, def.pct)} />
            {#if r < STAT_ROWS.length - 1}
              <div class="pch-statline" style:left="{x}px" style:top="{y + PCH_STATS.pitch}px" style:width="{PCH_STATS.colW}px"></div>
            {/if}
          {/each}
        {/each}
        <!-- What the tutorial's stats step points at: the whole panel, over its
             numbers so the pointer finds it at the centre. Inert - nothing in
             the STATS panel is pressable - as the old Equipment's eq-statszone. -->
        <div class="pch-statszone" role="presentation" use:tutTarget={"equip-stats"}
          style:left="{PCH_STATS_BOX.x}px" style:top="{PCH_STATS_BOX.y}px" style:width="{PCH_STATS_BOX.w}px" style:height="{PCH_STATS_BOX.h}px"></div>

        <!-- The spells this hero has, to read. Unlocking stays on the SKILL tab, the tutorial's way there. -->
        <PcPanel x={PCH_SKILLS_BOX.x} y={PCH_SKILLS_BOX.y} w={PCH_SKILLS_BOX.w} h={PCH_SKILLS_BOX.h} title="Skills" />
        <ScrollList x={PCH_SKILLS.x} y={PCH_SKILLS.y} w={PCH_SKILLS.w} h={PCH_SKILLS.h} label="Spells">
          <div class="pch-skillrows" style:height="{spells.length * (PCH_SKILLS.rowH + PCH_SKILLS.rowGap)}px">
            {#each spells as s, i (s.id ?? i)}
              {@const y = i * (PCH_SKILLS.rowH + PCH_SKILLS.rowGap)}
              {@const iconAt = (PCH_SKILLS.rowH - PCH_SKILLS.icon) / 2}
              <!-- PCH_SKILLS.iconX in from the list's edge: the list clips, and half the icon's line lies outside the icon -->
              <Box x={PCH_SKILLS.iconX} y={y + iconAt} w={PCH_SKILLS.icon} h={PCH_SKILLS.icon} frame="frame_slot" tint={GOLD}>
                <div class="pch-spellicon">
                  <SpellIconArt src={skillIconUrl(s.id)} />
                </div>
              </Box>
              <div class="pch-skill" style:left="{PCH_SKILLS.iconX + PCH_SKILLS.icon + 14}px" style:top="{y}px" style:width="{PCH_SKILLS.w - PCH_SKILLS.iconX - PCH_SKILLS.icon - 22}px" style:height="{PCH_SKILLS.rowH}px">
                <div class="top"><b>{s.name}</b><span>{skillCooldown(s)}</span></div>
                <p>{skillReach(s)}{skillEffectLine(s) ? ` · ${skillEffectLine(s)}` : skillLore(s.id) ? ` · ${skillLore(s.id)}` : ""}</p>
              </div>
            {/each}
          </div>
        </ScrollList>
      {:else}
        <Box x={PCH_PANEL.x} y={PCH_PANEL.y} w={PCH_PANEL.w} h={PCH_PANEL.h} frame="frame_rect" backdrop />
      {/if}

      {#if tab === "info"}
        {@const cls = hero.heroClass ?? DEFAULT_CONFIG.heroes[hero.heroId]?.role ?? null}
        {@const role = classRole(cls)}
        <div class="pch-info" style:left="{PCH_STATS.col1}px" style:top="{PCH_PANEL.y + 24}px" style:width="{PCH_PANEL.w - 40}px" style:height="{PCH_PANEL.h - 44}px">
          <p class="story">{heroStory(hero.heroId, hero.name, hero.element)}</p>
          {#if role && cls}<h3>ROLE · {cls.toUpperCase()}</h3><p>{role}</p>{/if}
        </div>
      {:else if tab === "skill"}
        {@const slotCount = Math.min(5, hero.maxSpells || 5)}
        {#each Array.from({ length: slotCount }, (_, i) => i) as i (i)}
          {@const x = spellSlotX(i, slotCount)}
          {@const state = slotState({ index: i, unlockedSpells: hero.unlockedSpells ?? hero.skills.length, tiers: spellTiers, heroLevel: hero.level, gold: account.gold, busy: busy.unlock, maxSpells: hero.maxSpells || 5 })}
          {#if state.kind === "unlocked"}
            <Box {x} y={PCH_SPELLS.y} w={PCH_SPELLS.size} h={PCH_SPELLS.size} frame="frame_slot" tint={i === selectedSpell ? GOLD_ACTIVE : GOLD} label="Spell {i + 1}" onclick={() => (selectedSpell = i)}>
              <div class="pch-spellicon" style:--spell-line={i === selectedSpell ? kitLine(GOLD_ACTIVE, GOLD) : undefined}>
                <SpellIconArt src={skillIconUrl((hero.skills[i] as { id?: string } | undefined)?.id)} />
              </div>
            </Box>
          {:else}
            <Box {x} y={PCH_SPELLS.y} w={PCH_SPELLS.size} h={PCH_SPELLS.size} frame="frame_slot" tint={GOLD_DIM}
              label={state.kind === "next" && state.eligible ? `Unlock spell ${i + 1}` : null}
              tut={state.kind === "next" ? { id: "heroes-spell-unlock", ready: canUnlock(hero) && !busy.unlock } : null}
              onclick={busy.unlock ? null : state.kind === "next" && state.eligible ? () => (unlockConfirm = { index: i, cost: state.tier.goldCost }) : () => {}}
              lock={busy.unlock ? null : state.reason}>
              <Padlock cx={PCH_SPELLS.size / 2} cy={PCH_SPELLS.size * 0.4} scale={1.1} />
            </Box>
          {/if}
        {/each}
        {@const spell = hero.skills[selectedSpell] as SkillRef | undefined}
        {#if spell}
          <div class="pch-spellcard" style:left="{PCH_PANEL.x + PCH_SPELLS.textInset}px" style:top="{PCH_SPELLS.textY}px" style:width="{PCH_PANEL.w - 2 * PCH_SPELLS.textInset}px" style:max-height="{PCH_SPELLS.textH}px"><SkillInfo skill={spell} inline /></div>
        {/if}
      {:else if tab === "defense"}
        <Label x={PCH_PANEL.x + PCH_PANEL.w / 2} y={PCH_DEFENSE.titleY} text={defenseTitle(defenseTeam.length)} size={18} family="cinzel" weight="700" spacing={2} color={GOLD_HEX} align="center" baseline="middle" />
        {#each Array.from({ length: DEFENSE_MAX }, (_, i) => i) as i (i)}
          {@const slotHero = heroes.find((h) => h.instanceId === defenseTeam[i]) ?? null}
          {#if slotHero}
            <HeroTile x={defenseX(i)} y={PCH_DEFENSE.slotsY} size={PCH_DEFENSE.size} hero={slotHero} level={slotHero.level} label="Remove {slotHero.name} from the defense team" onclick={() => void toggleDefenseHero(slotHero)} />
          {:else}
            <Box x={defenseX(i)} y={PCH_DEFENSE.slotsY} w={PCH_DEFENSE.size} h={PCH_DEFENSE.size} frame="frame_slot" tint={GOLD} />
          {/if}
        {/each}
        <Label x={PCH_PANEL.x + PCH_PANEL.w / 2} y={PCH_DEFENSE.slotsY + PCH_DEFENSE.size + 34} text="Pick heroes in the roster to add or remove them." size={15} color={TEXT_DIM} align="center" baseline="middle" />
      {/if}

      <!-- ── C: the paperdoll ──────────────────────────────────────────── -->
      <PcPanel x={DOLL_PANEL.x} y={DOLL_PANEL.y} w={DOLL_PANEL.w} h={DOLL_PANEL.h} title="Equipment" />
      {#each DOLL_ORDER as def, i (def.slot)}
        {@const pos = dollSlot(i)}
        {@const worn = hero.equipped?.[def.slot] ?? null}
        {@const verdict = verdictOn(def.slot)}
        {@const can = !!verdict?.ok}
        <ItemTile x={pos.x} y={pos.y} size={DOLL.size} rarity={worn ? worn.rarity : null} iconUrl={worn?.iconUrl ?? null}
          frameTint={can || bagSlot === def.slot ? GOLD_ACTIVE : GOLD}
          tut={def.slot === "ring" ? "equip-slot-ring" : null}
          label={worn ? `${def.label}: ${worn.rarity} — show stats` : `${def.label}: empty — show what fits`}
          onclick={() => pressSlot(def.slot)} />
        {#if !worn}
          <img class="pch-sloticon" src={slotIcon(def.icon)} alt="" style:left="{pos.x + DOLL.size / 2 - 26}px" style:top="{pos.y + DOLL.size / 2 - 26}px" />
        {:else}
          {#if worn.level}
            <Label x={pos.x + DOLL.size - 9} y={pos.y + DOLL.size - 24} text="+{worn.level}" size={14} weight="800" color="#ffffff" align="right" />
          {/if}
          <!-- The worn piece itself, to drag back to the bag; a press still opens it. -->
          <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
          <div class="pch-worn" class:lifted={dragged?.id === worn.id} draggable="true" aria-hidden="true"
            style:left="{pos.x}px" style:top="{pos.y}px" style:width="{DOLL.size}px" style:height="{DOLL.size}px"
            onclick={() => pressSlot(def.slot)}
            ondragstart={(e) => dragStart(e, worn, "slot")} ondragend={dragEnd}></div>
        {/if}
        <!-- The drop zone over the slot: only while a bag piece is dragged, so the slot's own press works otherwise. -->
        {#if dragged && dragFrom === "bag" && verdict}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="pch-drop" class:can class:over={overSlot === def.slot} class:dim={!can}
            style:left="{pos.x}px" style:top="{pos.y}px" style:width="{DOLL.size}px" style:height="{DOLL.size}px"
            ondragenter={(e) => dragOver(e, def.slot)} ondragover={(e) => dragOver(e, def.slot)} ondragleave={(e) => dragLeave(e, def.slot)} ondrop={(e) => drop(e, def.slot)}>
            {#if !verdict.ok && verdict.lock}<Padlock cx={DOLL.size / 2} cy={DOLL.size / 2} scale={1.2} />{/if}
          </div>
        {/if}
        <Label x={pos.x + DOLL.size / 2} y={pos.y + DOLL.size + 3} text={def.label} size={13} weight="600" color={TEXT_DIM} align="center" />
      {/each}

      <!-- ── C: the bag ─────────────────────────────────────────────────── -->
      <Box x={BAG_PANEL.x} y={BAG_PANEL.y} w={BAG_PANEL.w} h={BAG_PANEL.h} frame="frame_rect" backdrop />
      <!-- INV: every piece the player owns, worn ones too, until it is pressed again. -->
      <div class="pch-filter" style:left="{BAG.x}px" style:top="{BAG.filterY}px">
        <button class="inv" class:on={inventory} aria-pressed={inventory} title="All your gear"
          onclick={() => { inventory = inventoryRemembered = !inventory; bagRow = 0; }}>INV</button>
      </div>
      <div class="pch-filter" role="group" aria-label="Bag slot" style:left="{BAG.filterX}px" style:top="{BAG.filterY}px">
        <button class:on={bagSlot === null} aria-pressed={bagSlot === null} onclick={() => { bagSlot = null; bagRow = 0; }}>All</button>
        {#each DOLL_ORDER as def (def.slot)}
          <button class="ic" class:on={bagSlot === def.slot} title={def.label} aria-label={def.label} aria-pressed={bagSlot === def.slot}
            onclick={() => { bagSlot = bagSlot === def.slot ? null : def.slot; bagRow = 0; }}><img src={slotIcon(def.icon)} alt="" /></button>
        {/each}
      </div>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="pch-bagwheel" style:left="{BAG.x}px" style:top="{BAG.y}px" style:width="{BAG.cols * BAG.size + (BAG.cols - 1) * BAG.gap}px" style:height="{BAG.rows * BAG.pitch}px" onwheel={onWheel}></div>
      {#each bagShown as g, i (g.id)}
        {@const pos = bagTile(i)}
        {@const wearer = wornByOf.get(g.id) ?? null}
        <ItemTile x={pos.x} y={pos.y} size={BAG.size} rarity={g.rarity} iconUrl={g.iconUrl} />
        <!-- INV: who wears the piece, as that hero's face in its corner -->
        {#if wearer}
          <div class="pch-wearer" title="Worn by {wearer.name}" style:left="{pos.x + 3}px" style:top="{pos.y + 3}px">
            {#if faceOf(wearer)}<img src={faceOf(wearer)} alt="" />{:else}<span>{wearer.name.charAt(0)}</span>{/if}
          </div>
        {/if}
        <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
        <!-- The tutorial's ring: any ring in the bag the hero can wear (equipRefusal,
             the refusal Equip itself is held back by), never a position. -->
        <div class="pch-piece" class:lifted={dragged?.id === g.id} draggable="true" role="button" tabindex="-1"
          aria-label="{nameOf(g)}{wearer ? ` - worn by ${wearer.name}` : ""} - drag onto its slot"
          use:tutTarget={g.slot === "ring" ? { id: "equip-gear-tile", ready: equipRefusal(g, hero) == null } : null}
          style:left="{pos.x}px" style:top="{pos.y}px" style:width="{BAG.size}px" style:height="{BAG.size}px"
          onpointerenter={() => { if (!dragged) hovered = g; }} onpointerleave={() => { if (hovered?.id === g.id) hovered = null; }}
          onclick={() => { hovered = null; detailId = g.id; }} ondblclick={() => void doEquip(g)}
          ondragstart={(e) => dragStart(e, g)} ondragend={dragEnd}></div>
        {#if g.level}<Label x={pos.x + BAG.size - 8} y={pos.y + BAG.size - 22} text="+{g.level}" size={13} weight="800" color="#ffffff" align="right" />{/if}
      {/each}
      <!-- A worn piece dragged off its slot comes off here, anywhere on the bag. -->
      {#if dragged && dragFrom === "slot"}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="pch-bagdrop" class:over={overBag}
          style:left="{BAG_PANEL.x}px" style:top="{BAG.y - 8}px" style:width="{BAG_PANEL.w}px" style:height="{BAG_PANEL.y + BAG_PANEL.h - BAG.y + 8}px"
          ondragenter={bagOver} ondragover={bagOver} ondragleave={() => (overBag = false)} ondrop={bagDrop}></div>
      {/if}
      {#if bag.length === 0}
        <Label x={BAG_PANEL.x + BAG_PANEL.w / 2} y={BAG.y + 120} text={inventory ? (bagSlot ? `No ${cap(bagSlot)} pieces yet.` : "No gear yet.") : bagSlot ? `Nothing for ${cap(bagSlot)} in the bag.` : "The bag is empty."} size={16} color={TEXT_DIM} align="center" baseline="middle" />
      {:else}
        <!-- The roster's arrows, without its count (the developer, 2026-10-17);
             the wheel over the bag still moves it a row at a time. -->
        <PcPager x={BAG.pagerX} y={BAG.pagerY} page={0} pages={1} count={false} label="bag page"
          canPrev={bagRow > 0} canNext={bagRow < bagMaxRow} onstep={(d) => (bagRow = Math.max(0, Math.min(bagMaxRow, bagRow + d * BAG.rows)))} />
      {/if}

      <!-- ── the comparison, beside the piece being weighed ─────────────── -->
      <!-- The piece's icon and the hero's own numbers, each change before the
           number it changes (the developer, 2026-10-17). What is worn now is not
           shown: it said no more than a name and a rarity. -->
      {#if weighed && tipBox && !detailId}
        <div class="pch-tip" style:left="{tipBox.x}px" style:top="{tipBox.y}px" style:width="{TIP.w}px">
          <div class="icon" style:width="{TIP.icon}px" style:height="{TIP.icon}px">
            <ItemTile x={0} y={0} size={TIP.icon} rarity={weighed.rarity} iconUrl={weighed.iconUrl} />
            {#if weighed.level}<Label x={TIP.icon - 7} y={TIP.icon - 21} text="+{weighed.level}" size={13} weight="800" color="#ffffff" align="right" />{/if}
          </div>
          {#if compare.length}
            <div class="rows">
              {#each compare as r (r.def.statKey)}
                <span>{r.def.labelFrom ? (hero.atkLabel || "Attack") : r.def.label}</span>
                <i style:color={r.positive ? DIFF_POSITIVE : DIFF_NEGATIVE}>{r.text}</i>
                <b>{statValue(hero.stats?.[r.def.statKey] ?? null, r.def.pct)}</b>
              {/each}
            </div>
          {:else}
            <div class="same">No change to any stat.</div>
          {/if}
          {#if wornByOf.get(weighed.id)}
            <div class="worn">Worn by {wornByOf.get(weighed.id)!.name}</div>
          {/if}
          {#if equipRefusal(weighed, hero)}
            <div class="warn"><img src={UI_ICON.padlock} alt="" />{equipErrorText(equipRefusal(weighed, hero)!, weighed)}</div>
          {/if}
        </div>
      {/if}
    {/if}
  </PcWindow>
</Stage>

{#if collectionOpen}
  <PcCollection {heroes} covered={!!detailHero} onOpenHero={(h) => (detailHero = h)} onClose={() => (collectionOpen = false)} />
{/if}
{#if detailHero}
  <HeroDetail hero={detailHero} onClose={() => (detailHero = null)} />
{/if}
{#if unlockConfirm}
  <Confirm kit body="Learn this Skill for {unlockConfirm.cost} Gold?" note="You have {account.gold} Gold." confirmLabel="YES" confirmTut="heroes-unlock-confirm" onConfirm={doUnlock} onCancel={() => (unlockConfirm = null)} />
{/if}
{#if confirmSell}
  <Confirm kit
    body={`Sell this ${confirmSell.rarity ?? ""} ${confirmSell.slot}${confirmSell.sellPrice != null ? ` for ${confirmSell.sellPrice} Gold` : ""}?`.replace(/\s+/g, " ")}
    note="Selling is permanent." confirmLabel="YES"
    onConfirm={() => { const g = confirmSell; confirmSell = null; if (g) onSell(g.id); }}
    onCancel={() => (confirmSell = null)} />
{/if}

<style>
  .pch-tabs { position: absolute; pointer-events: auto; }
  .pch-head { position: absolute; display: flex; align-items: baseline; gap: 12px; height: 28px; line-height: 28px; white-space: nowrap; pointer-events: none; }
  .pch-head span { font: 700 17px/28px Cinzel, Georgia, serif; letter-spacing: 2px; color: #d6b06c; }
  .pch-head b { font: 700 16px/28px Manrope, sans-serif; color: #a2adbd; font-variant-numeric: tabular-nums; }
  .pch-name { position: absolute; font-family: Cinzel, Georgia, serif; font-weight: 700; line-height: 1.2; color: #f6e3b6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
  .pch-meta { position: absolute; display: flex; align-items: center; gap: 10px; font: 600 16px Manrope, sans-serif; color: #d7dde6; white-space: nowrap; pointer-events: none; }
  .pch-meta img { object-fit: contain; }
  .pch-bar { position: absolute; height: 8px; border-radius: 4px; overflow: hidden; background: #142138; }
  .pch-bar > div { height: 100%; border-radius: 4px; }
  .pch-tab { position: absolute; left: 0; top: 0; display: flex; align-items: center; justify-content: center; font: 700 16px Cinzel, Georgia, serif; letter-spacing: 0.5px; }
  .pch-staticon { position: absolute; object-fit: contain; }
  .pch-statline { position: absolute; height: 1px; background: rgba(199, 154, 78, 0.22); pointer-events: none; }
  .pch-statszone { position: absolute; pointer-events: auto; }
  .pch-skillrows { position: relative; }
  .pch-skill { position: absolute; display: flex; flex-direction: column; justify-content: center; gap: 3px; min-width: 0; pointer-events: none; }
  .pch-skill .top { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
  .pch-skill b { font: 700 17px/1.2 Cinzel, Georgia, serif; letter-spacing: 0.5px; color: #eef1f6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pch-skill span { flex: none; font: 600 16px/1.2 Manrope, sans-serif; color: #a2adbd; white-space: nowrap; }
  .pch-skill p { margin: 0; font: 500 16px/1.3 Manrope, sans-serif; color: #d3d7de; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pch-info { position: absolute; overflow-y: auto; pointer-events: auto; font-family: Manrope, sans-serif; color: #fff; }
  .pch-info p { margin: 0; font-size: 17px; line-height: 1.5; }
  .pch-info .story { font-style: italic; color: #d7dde6; }
  .pch-info h3 { margin: 18px 0 6px; font: 700 16px Cinzel, Georgia, serif; letter-spacing: 1px; color: #d6b06c; }
  /* the tile's whole box up to the kit's 1 px line */
  .pch-spellicon { position: absolute; inset: 0; pointer-events: none; }
  /* centred under the centred slots, the same margin either side */
  .pch-spellcard { position: absolute; overflow-y: auto; pointer-events: auto; }
  .pch-spellcard :global(.skillinfo) { text-align: center; }
  .pch-spellcard :global(.sitop) { justify-content: center; }
  .pch-spellcard :global(.sihead) { align-items: center; }
  .pch-sloticon { position: absolute; width: 52px; height: 52px; object-fit: contain; opacity: 0.35; pointer-events: none; }
  .pch-drop { position: absolute; pointer-events: auto; border-radius: 10px; transition: transform 0.12s, background 0.12s; }
  .pch-drop.dim { background: rgba(2, 8, 18, 0.55); }
  .pch-drop.over.can { background: rgba(245, 214, 150, 0.14); transform: scale(1.06); }
  .pch-worn { position: absolute; pointer-events: auto; cursor: var(--cursor-pointer); border-radius: 10px; }
  .pch-worn.lifted { background: rgba(2, 8, 18, 0.6); }
  .pch-bagdrop { position: absolute; pointer-events: auto; transition: background 0.12s; }
  .pch-bagdrop.over { background: rgba(245, 214, 150, 0.08); box-shadow: inset 0 0 0 1px var(--ob-line2); }
  .pch-wearer { position: absolute; width: 30px; height: 30px; border-radius: 50%; overflow: hidden; pointer-events: none; box-shadow: 0 0 0 1px #d6b06c, 0 2px 4px rgba(0, 0, 0, 0.7); background: var(--ob-deep); display: grid; place-items: center; font: 700 16px Cinzel, serif; color: #f6e3b6; }
  .pch-wearer img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .pch-filter { position: absolute; display: flex; pointer-events: auto; border: 1px solid rgba(214, 176, 108, 0.55); border-radius: 0; overflow: hidden; background: #04122a; }
  .pch-filter button { box-sizing: border-box; width: 36px; height: 34px; padding: 0; border: 0; border-radius: 0; background: none; border-right: 1px solid rgba(214, 176, 108, 0.3); font: 700 16px Manrope, sans-serif; color: #8c9cb6; display: grid; place-items: center; }
  .pch-filter button:first-child { width: 40px; }
  .pch-filter button.inv { width: 48px; }
  .pch-filter button:last-child { border-right: 0; }
  .pch-filter button img { width: 22px; height: 22px; object-fit: contain; opacity: 0.6; }
  .pch-filter button:hover, .pch-filter button.on { color: #f5d696; background: rgba(214, 176, 108, 0.16); }
  .pch-filter button:hover img, .pch-filter button.on img { opacity: 1; }
  .pch-bagwheel { position: absolute; pointer-events: auto; }
  .pch-piece { position: absolute; pointer-events: auto; cursor: var(--cursor-pointer); border-radius: 10px; transition: transform 0.15s cubic-bezier(0.2, 0.8, 0.2, 1), background 0.15s; }
  .pch-piece:hover { background: rgba(245, 214, 150, 0.1); transform: translateY(-3px); }
  .pch-piece.lifted { background: rgba(2, 8, 18, 0.6); }
  .pch-tip {
    position: absolute; z-index: 5; box-sizing: border-box; padding: 12px 14px; pointer-events: none;
    display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; align-items: start;
    background: linear-gradient(180deg, rgba(8, 24, 48, 0.98), rgba(2, 10, 22, 0.98)); border: 1px solid var(--ob-line2); border-radius: 0;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.7); font: 500 16px Manrope, sans-serif; color: #d7e0ec;
  }
  .pch-tip .icon { position: relative; }
  .pch-tip .rows { display: grid; grid-template-columns: 1fr auto auto; gap: 5px 10px; align-items: baseline; }
  .pch-tip .rows i { font: 800 16px Manrope, sans-serif; font-style: normal; text-align: right; }
  .pch-tip .rows b { font: 800 16px Manrope, sans-serif; color: #ffffff; text-align: right; min-width: 44px; }
  .pch-tip .same { align-self: center; font-size: 16px; color: #8c9cb6; }
  /* a requirement the hero does not meet: the lock and its reason, never a red error */
  .pch-tip .warn { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; font-size: 16px; color: #d7e0ec; }
  .pch-tip .warn img { width: 20px; height: 20px; object-fit: contain; }
  .pch-tip .worn { grid-column: 1 / -1; font-size: 16px; color: #8c9cb6; }
</style>
