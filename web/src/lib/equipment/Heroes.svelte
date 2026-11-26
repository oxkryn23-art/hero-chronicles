<script lang="ts">
  /**
   * The HEROES screen, in DOM. Replaces HeroesScene.js, heroDetail.js and the
   * Phaser wrapper that booted them — the last scene of the Overlord UI kit.
   *
   * Left: the hero, big. Right: six tabs and the panel they drive. Below: the
   * roster. INFO, SKILL and DEFENSE switch the panel; COLLECTION opens a
   * modal, EQUIPMENT leaves for the paperdoll, and FAVORITE acts on whoever is
   * shown — none of those three is ever the active tab, because a sixth lit
   * frame would read as two tabs alight at once.
   *
   * NOTHING IS UPDATED OPTIMISTICALLY. A spell unlock, a defense-team toggle
   * and a favourite all wait for the real account to come back; the busy flags
   * only stop a second press landing while one is in flight.
   */
  import type { AccountView, SkillRef } from "../api";
  import {
    GOLD, GOLD_ACTIVE, GOLD_DIM, GOLD_HEX, TEXT_UNIFIED, TEXT_DIM, DIFF_NEGATIVE,
    RARITY_COLOR, PANEL, HERO_BLOCK, HEROES_BAR, DESIGN_W, fsFromCap,
  } from "./shared.js";
  import { ELEMENT_GLOW, BODY_GLOW_PX } from "../elementGlow";
  import { warmTints, framePairs, frameSrc, tinted, KIT_BASE } from "../ui/tint";
  import { warmFrames } from "../ui/nineSlice";
  import { bumpPaint, paintTick } from "../ui/stageContext.svelte";
  import { heroAvatarUrl, warmHeroAvatars, barAvatarSpecs } from "../ui/heroAvatar";
  import { frontInBox } from "../heroArt";
  import { elementIconSmall } from "./equipmentAssets";
  import { skillIconUrl } from "../skillIcons";
  import SkillInfo from "../SkillInfo.svelte";
  import { heroStory, classRole } from "../heroLore";
  import { DEFAULT_CONFIG } from "../../../../src/game/config";
  import SpellIconArt from "../SpellIconArt.svelte";
  import Stage from "../ui/Stage.svelte";
  import Box from "../ui/Box.svelte";
  import Label from "../ui/Label.svelte";
  import Chip from "../ui/Chip.svelte";
  import HomeButton from "../ui/HomeButton.svelte";
  import HeroTile from "../ui/HeroTile.svelte";
  import HeroesBar, { DIVIDER_INSET, DIVIDER_H, CHEVRON_SRC } from "../ui/HeroesBar.svelte";
  import Padlock from "../ui/Padlock.svelte";
  import Confirm from "../ui/Confirm.svelte";
  import Collection from "./Collection.svelte";
  import HeroDetail from "./HeroDetail.svelte";
  import { buildGear, buildHeroes, type HeroEntry } from "./heroEntries";
  import {
    HOME, RENDER, SKILL_PANEL, TABS, TAB_CHEVRON, TAB_BRIDGE, SPELLS,
    DEFENSE_PANEL as D, DEFENSE_MAX,
    isContentTab, tabLabel, slotState, canUnlockNextSpell, toggleDefense, defenseTitle, type HeroTab,
  } from "./heroesLayout";

  let {
    account,
    initialIndex = 0,
    onNavigate = () => {},
    onOpenEquipment,
    onUnlockSpell,
    onSetDefenseTeam,
    onSetHeroFavorite,
    onDevGrantGear,
    onIndexChange = () => {},
  }: {
    account: AccountView;
    initialIndex?: number;
    onNavigate?: (target: "village") => void;
    onOpenEquipment: (index: number) => void;
    onUnlockSpell: (instanceId: string) => Promise<unknown>;
    onSetDefenseTeam: (instanceIds: string[]) => Promise<unknown>;
    onSetHeroFavorite: (instanceId: string, favorite: boolean) => Promise<unknown>;
    onDevGrantGear?: (() => Promise<unknown>) | null;
    onIndexChange?: (index: number) => void;
  } = $props();

  let resolution = $state(1);
  let selectedId = $state<string | null>(null);
  let rosterPage = $state(0);
  let activeTab = $state<HeroTab>("skill");
  let selectedSpell = $state(0);
  let collectionOpen = $state(false);
  let detailHero = $state<HeroEntry | null>(null);
  let unlockConfirm = $state<{ index: number; cost: number } | null>(null);
  let unlockBusy = $state(false);
  let defenseBusy = $state(false);
  let favoriteBusy = $state(false);

  const gear = $derived(buildGear(account));
  const heroes = $derived(buildHeroes(account, gear));
  const defenseTeam = $derived(account.defenseTeam ?? []);
  const spellTiers = $derived((account.spellTiers ?? []) as { requiredLevel: number; goldCost: number }[]);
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
  const defenseMode = $derived(activeTab === "defense");

  $effect(() => {
    if (!heroes.length) return;
    if (!selectedId || !heroes.some((h) => h.instanceId === selectedId)) {
      selectedId = heroes[Math.max(0, Math.min(initialIndex, heroes.length - 1))]!.instanceId;
    }
  });
  $effect(() => {
    onIndexChange(selectedIndex);
  });

  function selectHero(index: number) {
    if (defenseMode) { toggleDefenseHero(heroes[index]); return; }
    const next = heroes[index];
    if (!next) return;
    selectedId = next.instanceId;
    selectedSpell = 0;
    // Switching hero cancels a pending confirmation: it was opened for the
    // hero that is no longer shown.
    unlockConfirm = null;
  }

  function pressTab(key: string) {
    if (isContentTab(key)) { activeTab = key; return; }
    if (key === "collection") { collectionOpen = true; return; }
    if (key === "equipment") { onOpenEquipment(selectedIndex); return; }
    if (key === "favorite") void toggleFavorite();
  }

  function askUnlock(index: number, cost: number) {
    if (unlockBusy) return;
    unlockConfirm = { index, cost };
  }

  /**
   * The confirmed half — the only place the server call happens. It used to
   * arm a label that flipped in place and wait for a SECOND press on the same
   * tile, which a real double-click satisfies, so it confirmed nothing.
   */
  async function doUnlock() {
    const pending = unlockConfirm;
    unlockConfirm = null;
    if (!pending || !hero || unlockBusy) return;
    unlockBusy = true;
    try {
      await onUnlockSpell(hero.instanceId);
    } catch (e) {
      console.error("[Heroes] spell unlock failed", e);
    } finally {
      unlockBusy = false;
    }
  }

  /**
   * Add or remove one hero, then send the FULL resulting list, never a delta —
   * the same shape the active team has always used. A full team is a silent
   * no-op rather than evicting somebody.
   */
  async function toggleDefenseHero(target: HeroEntry | undefined) {
    if (!target || defenseBusy) return;
    const next = toggleDefense(defenseTeam, target.instanceId);
    if (!next) return;
    defenseBusy = true;
    try {
      await onSetDefenseTeam(next);
    } finally {
      defenseBusy = false;
    }
  }

  /**
   * Flip the SELECTED hero's flag and send the new VALUE, not a toggle. The
   * subject is the hero shown big on the left, which is visible in every tab,
   * so the action always has a visible target.
   *
   * The refresh re-orders the bar — favourites go leftmost — so afterwards the
   * bar pages to wherever that hero now is, or the hero just marked would
   * vanish from it. Only here: the account poll must never move the page.
   */
  async function toggleFavorite() {
    if (favoriteBusy || !hero) return;
    const id = hero.instanceId;
    favoriteBusy = true;
    try {
      await onSetHeroFavorite(id, !hero.favorite);
      const idx = heroes.findIndex((h) => h.instanceId === id);
      if (idx >= 0) rosterPage = Math.floor(idx / HEROES_BAR.tileCount);
    } finally {
      favoriteBusy = false;
    }
  }

  const chevron = $derived.by(() => {
    paintTick();
    return tinted(`${KIT_BASE}/buttons/chevron_bold.png`, 0xffffff);
  });
  const heroAvatar = $derived.by(() => {
    paintTick();
    if (!hero?.avatarUrl) return "";
    const size = Math.round(RENDER.h * 0.4);
    return heroAvatarUrl({
      avatarUrl: hero.avatarUrl, avatarMaskUrl: hero.avatarMaskUrl,
      seedId: hero.heroId, element: hero.element, size, framed: false,
    });
  });

  async function paint(res: number) {
    const F = frameSrc;
    await warmTints([
      ...framePairs([
        ["frame_rect", GOLD], ["frame_rect_fill", GOLD],
        ["frame_slot", GOLD], ["frame_slot", GOLD_ACTIVE], ["frame_slot", GOLD_DIM],
        ["frame_button", GOLD], ["frame_button", GOLD_ACTIVE], ["frame_button", GOLD_DIM],
      ]),
      [`${KIT_BASE}/buttons/chevron_bold.png`, 0xffffff] as const,
      [`${KIT_BASE}/buttons/arrow_back.png`, GOLD] as const,
      [CHEVRON_SRC, GOLD] as const,
      [frameSrc("divider"), GOLD] as const,
    ]);
    await warmFrames(
      [
        { src: F("frame_rect"), w: PANEL.w, h: PANEL.h },
        { src: F("frame_rect_fill"), tint: GOLD, w: SKILL_PANEL.w, h: SKILL_PANEL.h },
        { src: F("frame_rect"), w: 1100, h: 760 },
        { src: F("frame_rect"), w: 760, h: 560 },
        { src: F("frame_rect"), w: 620, h: 300 },
        { src: F("frame_slot"), tint: GOLD, w: HOME.size, h: HOME.size },
        { src: F("frame_slot"), tint: GOLD, w: 52, h: 52 },
        { src: F("frame_slot"), tint: GOLD, w: 58, h: 58 },
        { src: F("frame_button"), tint: GOLD, w: TABS.frameW, h: TABS.h },
        { src: F("frame_button"), tint: GOLD_ACTIVE, w: TABS.frameW, h: TABS.h },
        { src: F("frame_button"), tint: GOLD, w: HERO_BLOCK.chip1W, h: HERO_BLOCK.chipH },
        { src: F("frame_button"), tint: GOLD, w: HERO_BLOCK.chip2W, h: HERO_BLOCK.chipH },
        { src: F("frame_button"), tint: GOLD_DIM, w: HERO_BLOCK.chip1W, h: HERO_BLOCK.chipH },
        { src: F("frame_button"), tint: GOLD_DIM, w: HERO_BLOCK.chip2W, h: HERO_BLOCK.chipH },
        { src: F("frame_button"), tint: GOLD_ACTIVE, w: 240, h: 58 },
        { src: F("frame_slot"), tint: GOLD, w: SPELLS.size, h: SPELLS.size },
        { src: F("frame_slot"), tint: GOLD_ACTIVE, w: SPELLS.size, h: SPELLS.size },
        { src: F("frame_slot"), tint: GOLD_DIM, w: SPELLS.size, h: SPELLS.size },
        { src: F("frame_slot"), tint: GOLD, w: HEROES_BAR.tileSize, h: HEROES_BAR.tileSize },
        { src: F("frame_slot"), tint: GOLD_ACTIVE, w: HEROES_BAR.tileSize, h: HEROES_BAR.tileSize },
        { src: F("frame_slot"), tint: GOLD_DIM, w: HEROES_BAR.tileSize, h: HEROES_BAR.tileSize },
        { src: F("divider"), tint: GOLD, w: HEROES_BAR.dividerW, h: DIVIDER_H, inset: DIVIDER_INSET },
      ],
      res,
    );
    bumpPaint();
  }

  // The bar's avatars: the page on screen and the one after it, each tile
  // shown as it lands - never the whole roster up front, which froze this tab
  // for 30 s on a 70-hero account (heroAvatar.ts warmHeroAvatars).
  $effect(() => {
    void warmHeroAvatars(barAvatarSpecs(heroes, rosterPage, HEROES_BAR.tileCount, HEROES_BAR.tileSize), bumpPaint);
  });
  // The big square stands only where a hero has no full body to show, so it
  // is painted for that hero alone, when shown.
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

  const defenseSlotsX = SKILL_PANEL.x + (SKILL_PANEL.w - (DEFENSE_MAX * D.slotSize + (DEFENSE_MAX - 1) * D.slotGap)) / 2;
</script>

<Stage
  panel={PANEL}
  onOutside={() => onNavigate("village")}
  onresolution={(r) => (resolution = r)}
>
  <Box x={PANEL.x} y={PANEL.y} w={PANEL.w} h={PANEL.h} frame="frame_rect" backdrop />
  <HomeButton x={HOME.x} y={HOME.y} size={HOME.size} onclick={() => onNavigate("village")} tut="screen-close" />

  {#if hero}
    <!-- ── the hero, big ───────────────────────────────────────────────── -->
    <Label
      x={HERO_BLOCK.x} y={HERO_BLOCK.nameY} text={hero.name}
      size={fsFromCap(HERO_BLOCK.nameCap)} family="cinzel" weight="700" color={TEXT_UNIFIED}
    />
    <Label
      x={HERO_BLOCK.x} y={HERO_BLOCK.rarityY} text={(hero.rarity || "common").toUpperCase()}
      size={fsFromCap(HERO_BLOCK.rarityCap)} weight="600" spacing={1}
      color={RARITY_COLOR[hero.rarity] ?? RARITY_COLOR.common}
    />
    <Chip
      x={HERO_BLOCK.chip1X} y={HERO_BLOCK.chipY} w={HERO_BLOCK.chip1W} h={HERO_BLOCK.chipH}
      iconUrl={elementIconSmall(hero.element)} iconSize={24}
      text={hero.element ? hero.element.toUpperCase() : "—"}
    />
    <Chip
      x={HERO_BLOCK.chip2X} y={HERO_BLOCK.chipY} w={HERO_BLOCK.chip2W} h={HERO_BLOCK.chipH}
      text={hero.heroClass ? hero.heroClass.toUpperCase() : "—"}
    />

    {#if hero.frontUrl}
      <!-- The full-body render, with the element's own glow around it. -->
      <img
        class="hr-render" src={heroBody} alt=""
        style:left="{RENDER.x}px" style:top="{bodyBox.top}px" style:height="{bodyBox.height}px"
        style:filter={hero.element && ELEMENT_GLOW[hero.element as never]
          ? `drop-shadow(0 0 ${BODY_GLOW_PX}px ${ELEMENT_GLOW[hero.element as never]})`
          : "none"}
      />
    {:else}
      {@const size = Math.round(RENDER.h * 0.4)}
      <div
        class="hr-square"
        style:left="{RENDER.x - size / 2}px" style:top="{RENDER.y + RENDER.h / 2 - size / 2}px"
        style:width="{size}px" style:height="{size}px"
        style:background={heroAvatar ? "none" : "#101d2f"}
      >
        {#if heroAvatar}
          <img src={heroAvatar} alt="" />
        {:else}
          <span style:font-size="{Math.round(size * 0.5)}px">
            {(hero.name || "?").charAt(0).toUpperCase()}
          </span>
        {/if}
      </div>
    {/if}
  {/if}

  <!-- ── the tabs, drawn wide so the panel can cover their right edge ──── -->
  {#each TABS.ys as y, i (TABS.labels[i])}
    {@const key = TABS.labels[i]!.toLowerCase()}
    {@const label = tabLabel(key, TABS.labels[i]!, !!hero?.favorite)}
    {@const active = activeTab === key}
    <Box
      x={TABS.x} {y} w={TABS.frameW} h={TABS.h} frame="frame_button"
      tint={active ? GOLD_ACTIVE : GOLD} label={label} onclick={() => pressTab(key)}
      tut={key === "favorite" || key === "equipment"
        ? { id: `heroes-${key}`, inset: { right: (TABS.frameW - TABS.visibleW) / TABS.frameW } }
        : null}
    >
      <!-- Centred in the VISIBLE band, never the full 210px frame. EQUIPMENT
           is the one tab that leaves for another screen, so it carries a
           "leads elsewhere" chevron — laid out in the same row as the label so
           it is gapped from the text's own real edge, never a fixed offset
           that could drift onto it. Untinted white, like the label itself. -->
      <div class="hr-tab" style:width="{TABS.visibleW}px" style:height="{TABS.h}px">
        <span>{label}</span>
        {#if key === "equipment" && chevron}
          <img
            src={chevron} alt=""
            style:margin-left="{TAB_CHEVRON.gap}px"
            style:width="{TAB_CHEVRON.w}px" style:height="{TAB_CHEVRON.w * TAB_CHEVRON.aspect}px"
          />
        {/if}
      </div>
    </Box>
  {/each}

  <!-- The panel, AFTER the tabs: its own fill is what hides their right
       edges, which is the whole reason they are drawn 210 wide. -->
  <Box
    x={SKILL_PANEL.x} y={SKILL_PANEL.y} w={SKILL_PANEL.w} h={SKILL_PANEL.h}
    frame="frame_rect_fill" tint={GOLD}
  >
    <!-- Bridges the panel's rounded corner to the first tab's top line. -->
    <div
      class="hr-bridge"
      style:left="{TAB_BRIDGE.x - SKILL_PANEL.x}px" style:top="{TAB_BRIDGE.y - SKILL_PANEL.y}px"
      style:width="{TAB_BRIDGE.w}px" style:height="{TAB_BRIDGE.h}px"
      style:background={TAB_BRIDGE.color}
    ></div>
  </Box>

  <!-- ── the panel's content ─────────────────────────────────────────── -->
  {#if activeTab === "info"}
    <Label
      x={SPELLS.nameX} y={SPELLS.y} text="INFO" size={22} family="cinzel" weight="700"
      spacing={1} color={TEXT_UNIFIED}
    />
    {#if hero}
      <!-- The hero's story and its class's role: placeholders (heroLore.ts).
           A monster has no class; its display-only role stands in. -->
      {@const cls = hero.heroClass ?? DEFAULT_CONFIG.heroes[hero.heroId]?.role ?? null}
      {@const role = classRole(cls)}
      <div class="hr-info" style:left="{SPELLS.nameX}px" style:top="{SPELLS.y + 48}px" style:width="{SKILL_PANEL.w - 64}px">
        <p class="hr-story">{heroStory(hero.heroId, hero.name, hero.element)}</p>
        {#if role && cls}
          <h3>ROLE · {cls.toUpperCase()}</h3>
          <p>{role}</p>
        {/if}
      </div>
    {/if}
  {:else if activeTab === "defense"}
    <Label
      x={D.titleX} y={D.titleY} text={defenseTitle(defenseTeam.length)} size={fsFromCap(D.titleCap)}
      family="cinzel" weight="700" spacing={2} color={GOLD_HEX} align="center" baseline="middle"
    />
    {#each Array.from({ length: DEFENSE_MAX }, (_, i) => i) as i (i)}
      {@const x = defenseSlotsX + i * (D.slotSize + D.slotGap)}
      {@const slotHero = heroes.find((h) => h.instanceId === defenseTeam[i]) ?? null}
      {#if slotHero}
        <!-- Not "selected": a lit frame already means "the hero I am viewing"
             everywhere else here, and reusing it would collide with that.
             A press takes the hero off the team (the developer, 2026-10-12). -->
        <HeroTile
          {x} y={D.slotsY} size={D.slotSize} hero={slotHero} level={slotHero.level ?? null}
          label="Remove {slotHero.name} from the defense team"
          onclick={() => void toggleDefenseHero(slotHero)}
        />
      {:else}
        <Box {x} y={D.slotsY} w={D.slotSize} h={D.slotSize} frame="frame_slot" tint={GOLD} />
      {/if}
    {/each}
  {:else if hero}
    {#each SPELLS.xs as x, i (i)}
      {@const canUnlock = canUnlockNextSpell(hero, spellTiers, account.gold)}
      {@const state = slotState({
        index: i,
        unlockedSpells: hero.unlockedSpells ?? hero.skills.length,
        tiers: spellTiers,
        heroLevel: hero.level,
        gold: account.gold,
        busy: unlockBusy,
        maxSpells: hero.maxSpells || 5,
      })}
      {@const maxSpells = hero.maxSpells || 5}
      {#if state.kind === "unlocked"}
        <Box
          {x} y={SPELLS.y} w={SPELLS.size} h={SPELLS.size} frame="frame_slot"
          tint={i === selectedSpell ? GOLD_ACTIVE : GOLD}
          label="Spell {i + 1}" onclick={() => (selectedSpell = i)}
        >
          <!-- The spell's own icon (skillIcons.ts) in its socket; a spell with
               none still gets the socket, so the tile is never empty. -->
          {@const icon = skillIconUrl((hero.skills[i] as { id?: string } | undefined)?.id)}
          <!-- the whole opening of the slot frame: inside its gold line,
               which (drawn as a 9-slice) ends ~6 % in, rounded like it -->
          <div
            class="hr-spellicon"
            style:left="{SPELLS.size * 0.06}px" style:top="{SPELLS.size * 0.06}px"
            style:width="{SPELLS.size * 0.88}px" style:height="{SPELLS.size * 0.88}px"
          ><SpellIconArt src={icon} /></div>
          <Label
            x={138} y={122} text="{i + 1}/{maxSpells}" size={14} weight="700"
            color={TEXT_UNIFIED} align="right"
          />
        </Box>
      {:else}
        <Box
          {x} y={SPELLS.y} w={SPELLS.size} h={SPELLS.size} frame="frame_slot" tint={GOLD_DIM}
          label={state.kind === "next" && state.eligible ? `Unlock spell ${i + 1}` : null}
          tut={state.kind === "next" ? { id: "heroes-spell-unlock", ready: canUnlock && !unlockBusy } : null}
          onclick={unlockBusy
            ? null
            : state.kind === "next" && state.eligible
              ? () => askUnlock(i, state.tier.goldCost)
              : () => {}}
          lock={unlockBusy ? null : state.reason}
        >
          <Padlock cx={SPELLS.size / 2} cy={SPELLS.size * 0.36} scale={1.5} />
          <Label
            x={138} y={122} text="{i + 1}/{maxSpells}" size={14} weight="700"
            color={TEXT_DIM} align="right"
          />
          <div
            class="hr-slotnote"
            style:left="6px" style:top="{SPELLS.size * 0.72}px" style:width="{SPELLS.size - 12}px"
            style:color={state.kind === "next" && state.blocked && !unlockBusy ? DIFF_NEGATIVE : TEXT_DIM}
          >
            {state.kind === "next" ? state.label : "Locked"}
          </div>
        </Box>
      {/if}
    {/each}

    {@const spell = hero.skills[selectedSpell] as SkillRef | undefined}
    {#if spell}
      <!-- The spell window, drawn in place as text alone (SkillInfo inline):
           its icon is the gold slot's above. -->
      <div class="hr-spellcard" style:left="{SPELLS.nameX}px" style:top="{SPELLS.nameY}px" style:width="{SKILL_PANEL.w - 64}px">
        <SkillInfo skill={spell} inline />
      </div>
    {/if}
  {/if}

  <!-- ── the roster ───────────────────────────────────────────────────── -->
  <!-- Under DEFENSE the same bar switches to toggle mode. The dot means two
       different things in the two modes — "also on your active team" there,
       "favourite" everywhere else — which is a deliberate reuse: they never
       appear together, and a SECOND marker has been tried twice and reverted. -->
  <HeroesBar
    {heroes}
    selectedIndex={defenseMode ? -1 : selectedIndex}
    page={rosterPage}
    selectedIds={defenseMode ? defenseTeam : null}
    dotFor={defenseMode ? (h) => !!h.onActiveTeam : (h) => !!h.favorite}
    onSelectHero={selectHero}
    onPageChange={(p) => (rosterPage = p)}
    skillReady={defenseMode ? null : (bar) => {
      const h = heroes.find((x) => x.instanceId === bar.instanceId);
      return !!h && canUnlockNextSpell(h, spellTiers, account.gold);
    }}
  />

  {#if onDevGrantGear}
    <!-- Dev only. -->
    <button class="hr-devgrant" onclick={() => void onDevGrantGear?.()}>Grant Test Gear</button>
  {/if}
</Stage>

{#if collectionOpen}
  <Collection
    {heroes}
    onOpenHero={(h) => (detailHero = h)}
    onClose={() => (collectionOpen = false)}
  />
{/if}
{#if detailHero}
  <HeroDetail hero={detailHero} onClose={() => (detailHero = null)} />
{/if}
{#if unlockConfirm}
  <Confirm
    body="Learn this Skill for {unlockConfirm.cost} Gold?"
    note="You have {account.gold} Gold."
    confirmLabel="YES"
    onConfirm={doUnlock}
    onCancel={() => (unlockConfirm = null)}
    confirmTut="heroes-unlock-confirm"
  />
{/if}

<style>
  /* pointer-events: none - the full body's canvas is wider than the figure,
     and its transparent sides must not swallow clicks meant for the tabs */
  .hr-render { position: absolute; object-fit: contain; width: auto; transform: translateX(-50%); pointer-events: none; }
  .hr-square {
    position: absolute; display: flex; align-items: center; justify-content: center;
    border: 2px solid rgba(214, 176, 108, 0.6);
    font-family: Cinzel, Georgia, serif; font-weight: 700; color: #ffffff;
  }
  .hr-square img { display: block; width: 100%; height: 100%; }
  .hr-bridge { position: absolute; }
  .hr-tab {
    position: absolute; left: 0; top: 0;
    display: flex; align-items: center; justify-content: center;
    font: 700 15px Cinzel, Georgia, serif; letter-spacing: 1px; color: #ffffff;
  }
  .hr-tab img { display: block; object-fit: contain; }
  .hr-slotnote {
    position: absolute; font-family: Manrope, sans-serif; color: #7c8698;
  }
  .hr-slotnote { font-size: 13px; font-weight: 700; text-align: center; line-height: 1.2; }
  .hr-spellicon { position: absolute; overflow: hidden; border-radius: 6px; pointer-events: none; }
  .hr-spellcard { position: absolute; }
  .hr-info { position: absolute; font-family: Manrope, sans-serif; color: #ffffff; }
  .hr-info p { margin: 0; font-size: 17px; line-height: 1.5; }
  .hr-info .hr-story { font-style: italic; color: #d7dde6; }
  .hr-info h3 {
    margin: 26px 0 8px; font: 700 18px Cinzel, Georgia, serif; letter-spacing: 1px; color: #d6b06c;
  }
  .hr-devgrant {
    position: absolute; left: 12px; top: -20px; pointer-events: auto;
    font: 600 12px Manrope, sans-serif; color: #d7e0ec;
    background: rgba(8, 16, 28, 0.9); border: 1px solid #6b5a3a; border-radius: 6px;
    padding: 4px 10px; cursor: var(--cursor-pointer);
  }
</style>
