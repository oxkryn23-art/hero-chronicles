<script lang="ts">
  // Adventure = a FULLSCREEN Summoners-War-style world map — a live Phaser
  // scene (Start.js, see WorldMapScene.svelte + web/src/lib/world/Start.js)
  // with its own animated water + darkened-until-unlocked islands, painted
  // labels baked into the map art. HUD is deliberately minimal per the
  // developer: an energy plate top-left, a home button top-right — nothing
  // else. Both are the kit's own gold-tinted `frame_slot` square at the same
  // size, at the same inset from their own corner, so the two corners read as
  // a pair. The map has no `Stage` (it is full-bleed, not design-space), so
  // the bitmap is baked here and used as a CSS background instead of going
  // through `ui/Box.svelte`, which reads the stage's own resolution.
  // Nodes (dungeons + Arena + Tower) sit on the islands; tap a dungeon →
  // battle-prep (an overlay sheet). A row opens by clearing the one before it
  // (src/game/stageGate.ts, the server's own rule), never by level.
  import { onDestroy, onMount, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { uiPicture } from "./sheetFormat";
  import { ISLANDS, LAST_STAGE, locationName, regionName, sceneRegionOf, stageDungeonCandidates } from "../../../src/game/regionStages";
  import { hardUnlocked as hardOpenFor, isRowUnlocked, clearsOf, type Difficulty } from "../../../src/game/stageGate";
  import { isArenaOpen } from "../../../src/game/arenaGate";
  import { fightEnergyCost } from "../../../src/game/tutorialFight";
  import { mapFile } from "./world/mapAssets";
  import { isleBoxFrame, isleFrame, regionBox, NELYCHBO_ISLE } from "./world/isleFrame";
  import { DEFAULT_CONFIG } from "../../../src/game/config";
  import { placeholderTonesOn, setPlaceholderTones } from "./audio/placeholders";
  import BattlePrep from "./BattlePrep.svelte";
  import type { AdventureResume } from "./prepPlace";
  import DropInfo from "./DropInfo.svelte";
  import Padlock from "./ui/Padlock.svelte";
  import { UI_ICON } from "./ui/uiIcons";
  import SmokeBg from "./SmokeBg.svelte";
  import Loading from "./Loading.svelte";
  import PcCorners from "./ui/PcCorners.svelte";
  import { KIT_REGION_MENU } from "./featureFlags";
  import WorldMapScene from "./WorldMapScene.svelte";
  import { PC_MAP_INSETS } from "./pcLayout";
  import { open as openRegion, openRegions } from "./world/comingSoon";
  import { mapInVillage, mapHost, mapApi, mapFlying, MAP_FLY_MS, NO_MAP_HOST, mapReady as sharedReady, mapProgress as sharedProgress } from "./world/sharedMap";
  import { get } from "svelte/store";
  import { tutTarget } from "./tutorial/targets";
  import ArenaModes from "./ArenaModes.svelte";
  import { arenaMapCard, type GateId } from "./arena/arenaGates";
  import { ARENA_LOCKED } from "./social/trialEvent";
  import { pcLayout, PC_HUD } from "./pcLayout";
  // Sprite Lab and Anim Preview are dynamic imports inside a
  // DEV_SCENES block, so a release build does not carry them (devScenes.ts).
  import { DEV_SCENES } from "./devScenes";
  import { bakedMonsterAvatarUrl, MONSTER_KINDS } from "./bakedArt";
  import { warmTints, framePairs, frameSrc, tinted, KIT_BASE } from "./ui/tint";
  import { warmFrames, frameUrl } from "./ui/nineSlice";
  import { GOLD } from "./equipment/shared.js";
  import { REGIONS as WORLD_REGIONS, PLAQUES, MAP_NATIVE_H } from "./world/worldRegions.js";
  const WORLD_IDS = WORLD_REGIONS.map((r) => r.id);
  import QuestTracker from "./QuestTracker.svelte";
  import { ADVENTURE_QUESTS_KEY } from "./questPanel";
  import type {
    AccountView, DungeonView, QuestView,
    CasualDifficultyView, RankedQueueView, TrialView,
  } from "./api";

  let {
    account,
    dungeons,
    busy = false,
    lastQuick = null,
    onStartBattle,
    onQuickPlay,
    dungeonCleared,
    onClimb,
    onToggleTeam,
    casualDifficulties = [],
    rankedQueue = null,
    casualEnergyCost = 6,
    pvpError = "",
    onCasualStart,
    onRankedQueue,
    onRankedLeave,
    onClose,
    onUnlockRegion,
    onDevResetRegions,
    onDevResetTutorial,
    onMapLoadingChange = null,
    onView = null,
    onArenaShop = null,
    onLeaderboard = null,
    onTrial = null,
    loadTrial = null,
    initialView = "map",
    resume = null,
    battlesLeft = 0,
    quests,
    onClaimQuest,
    onOpenQuests,
  }: {
    account: AccountView;
    dungeons: DungeonView[];
    busy?: boolean;
    lastQuick?: string | null;
    /** `island` is the region menu it was pressed on - App hands the team select back as `resume` if the server refuses. */
    onStartBattle: (id: string, official?: { region: string; location: number } | null, difficulty?: Difficulty, island?: string) => void;
    onQuickPlay: (id: string) => void;
    dungeonCleared: (id: string) => boolean;
    onClimb: () => void;
    onToggleTeam: (instanceId: string) => void;
    /** Casual-PvP difficulties (config-driven) for the Arena modes popup. */
    casualDifficulties?: CasualDifficultyView[];
    /** Live ranked queue/match state, polled by App while the popup is open. */
    rankedQueue?: RankedQueueView | null;
    casualEnergyCost?: number;
    pvpError?: string;
    onCasualStart: (difficulty: string) => void;
    onRankedQueue: () => void;
    onRankedLeave: () => void;
    onClose: () => void;
    /** Persist a world-map region unlock through the account save layer. */
    onUnlockRegion: (regionId: string) => void;
    /** Dev-only testing aid: re-lock every world-map region (DEV_TOOLS-gated route). */
    onDevResetRegions: () => void;
    /** Dev-only: put the account back on the tutorial's first step. */
    onDevResetTutorial: () => void;
    /** Whether the world map is still booting. The tutorial waits for it: the
     *  knight's greeting belongs on the map the player can actually see, not
     *  over the loading cover. */
    onMapLoadingChange?: ((loading: boolean) => void) | null;
    /** Which part of this screen is showing - the host picks the music from it
     *  (the team select, "prep", plays the combat track). */
    onView?: ((view: "map" | "region" | "prep" | "arenamodes") => void) | null;
    /** The Arena's other gates (ArenaModes.svelte): the Shop's ARENA SHOP tab, the Ranking window, the Event window. */
    onArenaShop?: (() => void) | null;
    onLeaderboard?: (() => void) | null;
    onTrial?: (() => void) | null;
    /** The event's view for the Champion's Trial gate (GET /api/trial). */
    loadTrial?: (() => Promise<TrialView>) | null;
    /** Where the screen opens: the world map, or straight into the Arena's
     *  modes (the Event window's JOIN PVP EVENT, 2026-10-11). Read once. */
    initialView?: "map" | "arenamodes";
    /** Open on this team select instead of the map: a START BATTLE the server refused (prepPlace.ts). Read once. */
    resume?: AdventureResume | null;
    /** App's count of fights ended in the box, which leaves this screen open under them: a team select has done its work. */
    battlesLeft?: number;
    /** Today's quests for the PC panel under VILLAGE (App's, the village tracker's), null until they arrive. */
    quests: QuestView[] | null;
    /** A quest's Claim - the Quests window's own call. */
    onClaimQuest: (id: string) => void;
    /** The panel's header and lines open the Quests window, as the village's tracker does. */
    onOpenQuests: () => void;
  } = $props();

  // A throwaway dev screen — a 3D→2D "sprite lab" (viewer + render-to-PNG
  // + a Phaser 2D preview), a test for whether pre-rendered 2D is decent
  // enough on its own, without giving up the 3D GLB path.
  let showSpriteLab = $state(false);
  let showAnim = $state(false);
  // A fourth preview button opened the Overlord UI kit's Heroes/Equipment pair
  // as an overlay here, back when they were Phaser scenes reached only through
  // that wrapper. Both are DOM screens the village opens in one tap now, and
  // the preview passed no handlers at all — so its buttons would have been
  // dead. Removed with the wrapper, 2026-09-18.

  // Dungeon mapping follows the REGION CHAIN order (nightfallen is the first,
  // beatable-from-Lv1 region — the server's level gates rise along the chain).
  // Positions are no longer needed here — Start.js (the Phaser world map)
  // owns its own click-zone placement now; this is purely the island→dungeon
  // lookup the region menu / stage-select flow already depends on.
  //
  // The island -> dungeon table (ISLANDS, LAST_STAGE and the stage rule) moved
  // to src/game/regionStages.ts, unchanged. Sprite Lab needs the same answer
  // to tell the developer whether a battle started from a given location will
  // read the scene they just published, and two copies of it would drift.
  const dungeonByIsland = (key: string) => dungeons.find((d) => d.id === ISLANDS[key]?.dungeon);
  /**
   * The dungeon a specific region-menu stage row actually runs.
   *
   * The candidate ORDER is the shared rule's; the fallback down that list is
   * this component's, because only it knows which dungeons the server actually
   * sent — never leave a row dead.
   */
  const dungeonForStage = (key: string, stageNo: number) => {
    for (const id of stageDungeonCandidates(key, stageNo)) {
      const found = dungeons.find((d) => d.id === id);
      if (found) return forRow(found, stageNo);
    }
    const fallback = dungeonByIsland(key);
    return fallback ? forRow(fallback, stageNo) : fallback;
  };
  /** A row whose fight is not the config's - a published scene, or a fight
   *  of its own (Nelychbo 1-1) - shows and previews THAT fight, as the
   *  server resolves it for the battle (GameService.fightAt). */
  const forRow = (d: DungeonView, stageNo: number): DungeonView => {
    const fight = d.rows?.[stageNo];
    return fight ? { ...d, enemies: fight.enemies, laterWaveHeroIds: fight.laterWaveHeroIds, boss: fight.boss } : d;
  };
  // The player-facing REGION name (a proper noun, e.g. "Nelychbo" for
  // nightfallen) and the island's own location names both live in
  // regionStages.ts now — the victory screen needs the same two answers, and
  // this component was the only place that could give them.

  let view = $state<"map" | "region" | "prep" | "arenamodes">(
    untrack(() => (initialView === "arenamodes" && !isArenaOpen(account) ? "map" : initialView)),
  );
  /**
   * On the PC layout the village HUD (PcHud.svelte) stands over this whole
   * screen, as over the village (the developer, 2026-10-18: "not the mobile
   * version"): its top bar has the energy, so the map's own plate goes, and
   * everything this screen draws keeps clear of the bar and the side menu
   * (PC_HUD). The house stays - the way to the village it always was.
   * Since 2026-10-19 (the developer) the HUD over Adventure is its top bar
   * alone, no side menu: `--pc-left` is 0, and the way home is a labelled
   * VILLAGE button under the bar's left end instead of the corner house.
   */
  /**
   * The back arrow, beside the house: one level up. The region menu's on the
   * PC layout; the Arena's on both (its colosseum covers the map, so a press
   * outside cannot be the way back) - an open gate's panel closes first.
   */
  const backShown = $derived(($pcLayout && view === "region") || view === "arenamodes");
  /** The open Arena gate's panel (ArenaModes `panel`). */
  let arenaPanel = $state<GateId | null>(null);
  function goBack() {
    if (view === "arenamodes" && arenaPanel) { arenaPanel = null; return; }
    if (view === "arenamodes") onRankedLeave();
    arenaPanel = null;
    view = "map";
  }
  /** Leaving the Arena for another window leaves the ranked queue, as its way back to the map does. */
  const leaveFor = (go: (() => void) | null) => () => { onRankedLeave(); go?.(); };
  let regionKey = $state<string | null>(null);
  let prepDungeon = $state<DungeonView | null>(null);
  let prepStageName = $state("");
  let prepLocation = $state(1); // which region-menu stage row (1..8) → Sprite Lab "location"
  // map an Adventure region (island) to its Sprite Lab DUNGEON id. Only Nelychbo
  // (the nightfallen island) is authored today; others fall through to their own
  // key (no scene published → the battle uses its default arena).
  // SCENE_REGION_BY_ISLAND in regionStages.ts — the same mapping Sprite Lab
  // reads back the other way to find which stage rows run which dungeon.
  const officialDungeon = $derived(regionKey ? sceneRegionOf(regionKey) : "nelychbo");
  /** The placeholder-tone switch, mirrored so the button label can follow it. */
  let tonesOn = $state(placeholderTonesOn());
  function toggleTones() {
    tonesOn = !tonesOn;
    setPlaceholderTones(tonesOn);
  }
  let soonMsg = $state<string | null>(null);

  // region MENU = a floating panel on the RIGHT side of the screen, over the
  // blurred world map (the developer's `uibattle.png` header+row pieces —
  // `regionmenu-header.png` once at the top, `regionmenu-row.png` repeated
  // per stage). All 8 stages battle the region's one dungeon for now (real
  // per-stage content is a backend follow-up); stage 8 (Lord's Grave) = the
  // boss chapter. The list is a plain scrollable column (native touch/wheel
  // scroll, no visible scrollbar, no paging) — the last row is intentionally
  // allowed to run off the bottom of the panel as a scroll affordance.
  // DIFFICULTY: the painted Level pill toggles Normal ↔ Hard. Hard is the
  // same line-up with higher stats, and opens once the region's last row is
  // cleared on Normal. ROWS open one by one: row n needs row n-1 cleared, on
  // either difficulty (the developer, 2026-10-11). Both are the SERVER's
  // record (account.stageClears) read through the server's own rule
  // (src/game/stageGate.ts) - the menu only shows what a start would get.
  let regionDrop = $state(false);
  /** The region menu on the kit, in reserve (featureFlags.ts); today its art on every layout. */
  const kitMenu = $derived($pcLayout && KIT_REGION_MENU);
  let difficulty = $state<Difficulty>("normal");
  // A row's price as the server will charge it: the tutorial's own fight is
  // free while the tutorial waits on it (src/game/tutorialFight.ts, the
  // server's `tutorial.fightFree`), every other fight its dungeon's.
  const fightFree = $derived(account.tutorial?.fightFree === true);
  function rowCost(d: DungeonView, stageNo: number): number {
    return fightEnergyCost(difficulty === "hard" ? d.hardEnergyCost : d.energyCost, fightFree, { dungeonId: d.id, row: stageNo, difficulty });
  }
  // The team select reads its price off the dungeon it is handed.
  const prepView = $derived(prepDungeon && difficulty === "normal" ? { ...prepDungeon, energyCost: rowCost(prepDungeon, prepLocation) } : prepDungeon);
  const hardUnlocked = $derived(regionKey ? hardOpenFor(account, regionKey) : false);
  const regionDungeon = $derived(regionKey ? dungeonByIsland(regionKey) ?? null : null);
  /**
   * The island behind the region menu on the PC layout (the developer's pick S1,
   * 2026-10-17): the world map itself, close up on the region, with a pin on
   * each location's landmark. A row and its pin light up together; a pin opens
   * its stage as the row's Battle does. Each pin is where it stands on the map
   * (a fraction of world-map-4096), placed by hand; a region with none shows no
   * island. `focus` is the middle of the pins, put in the middle of the space
   * left of the menu - at 1366 wide a fixed share of the width hid the
   * rightmost pins under the menu.
   */
  const ISLE: Record<string, { focus: number; plaque: string; pins: readonly { x: number; y: number }[] }> = {
    nightfallen: NELYCHBO_ISLE,
  };
  const isle = $derived(regionKey ? ISLE[regionKey] ?? null : null);
  let winW = $state(typeof window === "undefined" ? 1920 : window.innerWidth);
  let winH = $state(typeof window === "undefined" ? 1080 : window.innerHeight);
  /** The map's box in the window behind the team select, or behind a menu on the whole window (ADVENTURE_IN_VILLAGE off). */
  const isleBox = $derived(isle ? isleFrame(winW, winH, isle.focus) : null);
  /**
   * The camera is on its flight onto the island: this screen is built, and not on
   * show until it lands (Start.js `landing`), so the map's picture goes on under it
   * with no change at all. Then the menu, the pins and their shade come in over it.
   */
  let arriving = $state(false);
  /** How long the shade and the menu take to go: against the flight back's start and the team select's arrival, and at once to any other view. */
  const isleOutMs = () => (sharedMap && (view === "map" || view === "prep") ? 200 : 0);
  let pinHover = $state<number | null>(null);
  /** The islands drawn over the map close up, by the map's own id (Start.js closeUpView). */
  const CLOSE_UPS = Object.fromEntries(Object.values(ISLE).map((i) => [i.plaque, i.focus]));
  const isleCleared = $derived(regionKey ? clearsOf(account, regionKey)[difficulty] : 0);
  const rowOpen = (stageNo: number) =>
    !!regionKey && isRowUnlocked(account, regionKey, stageNo, difficulty, DEFAULT_CONFIG);
  /**
   * Why a row is locked and what opens it, for its tooltip - or null when it
   * is open. A locked row, pin or Hard switch is not pressable at all (the
   * developer, 2026-10-19: no error toast and sound any more): greyed, a
   * padlock, and this on hover.
   */
  function lockReason(stageNo: number): string | null {
    if (!regionKey || rowOpen(stageNo)) return null;
    if (stageNo > 1) return `Clear ${locationName(regionKey, stageNo - 1)} to unlock`;
    return difficulty === "hard" ? `Clear ${locationName(regionKey, LAST_STAGE)} on Normal to unlock` : "This region is not open yet";
  }
  /** The Hard switch, while Hard is still shut: what opens it. */
  const hardLock = $derived(difficulty === "normal" && !hardUnlocked ? `Clear ${locationName(regionKey ?? "", LAST_STAGE)} on Normal to unlock Hard` : null);
  function toggleDifficulty() {
    if (hardLock) return;
    difficulty = difficulty === "normal" ? "hard" : "normal";
  }
  function openStage(stageNo: number) {
    if (!regionKey) return;
    const d = dungeonForStage(regionKey, stageNo);
    if (!d) return;
    // nothing locked can be pressed; the server refuses it besides
    if (!rowOpen(stageNo)) return;
    prepStageName = locationName(regionKey ?? "", stageNo);
    prepLocation = stageNo; // the Sprite Lab "location" for this battle's official scene
    prepDungeon = d;
    view = "prep";
  }

  // Back on the team select whose START the server refused (prepPlace.ts) - read
  // once, as this screen is built, so the map never shows first.
  let battlesSeen = untrack(() => battlesLeft);
  $effect(() => {
    if (battlesLeft === battlesSeen) return;
    battlesSeen = battlesLeft;
    if (untrack(() => view) === "prep") view = "region";
  });
  const resumeAt = untrack(() => resume);
  if (resumeAt) {
    regionKey = resumeAt.place.region;
    difficulty = resumeAt.place.difficulty;
    view = "region";
    openStage(resumeAt.place.stage);
  }
  onMount(() => resumeAt?.done());

  // ---- region menu layout (developer's tunable constants) -----------------
  // regionmenu-border.png (the developer's asitohleuzfinal.png, real alpha,
  // already clean/no baked leftover content) is the WHOLE window's
  // background (outer silver border, X button, DROP INFO/NORMAL, divider —
  // all baked in, shown ONCE, never cropped) — this is the ONLY thing being
  // swapped here, per the developer's "only the border, keep the rest".
  // row-frame.png (the row frame, cloned down the Y axis) and everything
  // about how a row renders are UNCHANGED below. All px values here are in
  // the NEW border art's own coordinate space (2144×2880, pixel-probed
  // fresh — a different aspect ratio than the old 1458×1993 art, so the
  // margin/start-Y/gap below are NOT the old numbers, just re-probed).
  // Panel = the panel art (1728×2304, solid-band
  // alpha → ornate thin frame + two baked top pills + divider, interior/
  // outside transparent). Pills probed at [86,401..827,623] / [899..1640]
  // (17.4-27%); rows start below the divider ~29.5%.
  const RM_BG_W = 1728, RM_BG_H = 2304;
  const RM_ROW_H = 400;
  const RM_MARGIN = 75;
  const RM_ROW_W = 1578;
  const RM_START_Y = 680;
  // rows closer together (the developer asked for the frames closer together, thrice)
  const RM_GAP = 2;
  // the developer's own prompt suggested starting at 6 for tuning; defaulted
  // to the real stage count instead so every stage (incl. the stage-8 boss)
  // stays reachable — override this constant to test a specific count.
  const RM_ROW_COUNT = LAST_STAGE;
  const RM_BOTTOM_MARGIN = 75;

  const rmMarginPct = (RM_MARGIN / RM_BG_W) * 100;
  const rmRowWPct = (RM_ROW_W / RM_BG_W) * 100;
  const rmStartYPct = (RM_START_Y / RM_BG_H) * 100;
  const rmViewportHPct = ((RM_BG_H - RM_START_Y - RM_BOTTOM_MARGIN) / RM_BG_H) * 100;
  // cqw is relative to .regionmenu's own inline-size (= RM_BG_W basis), so
  // this stays visually consistent with the row width fraction above
  const rmGapCqw = (RM_GAP / RM_BG_W) * 100;

  // custom draggable scrollbar over the masked row viewport (native
  // overflow-y still drives wheel/touch scroll; this thumb is a visual +
  // drag affordance layered on top, same pattern as BattlePrep's roster gem)
  let rmViewportEl = $state<HTMLDivElement | undefined>();
  let rmTrackEl = $state<HTMLDivElement | undefined>();
  let rmScrollFrac = $state(0);
  let rmThumbFrac = $state(1);
  let rmDragging = $state(false);
  function rmUpdateScrollState() {
    if (!rmViewportEl) return;
    const { scrollTop, scrollHeight, clientHeight } = rmViewportEl;
    const maxScroll = Math.max(1, scrollHeight - clientHeight);
    rmScrollFrac = Math.min(1, scrollTop / maxScroll);
    rmThumbFrac = Math.min(1, clientHeight / scrollHeight);
  }
  function rmThumbDrag(e: PointerEvent) {
    if (!rmDragging || !rmViewportEl) return;
    const r = rmViewportEl.getBoundingClientRect();
    const thumbH = rmThumbFrac * r.height;
    const avail = Math.max(1, r.height - thumbH);
    const thumbTop = Math.min(avail, Math.max(0, e.clientY - r.top - thumbH / 2));
    const maxScroll = rmViewportEl.scrollHeight - rmViewportEl.clientHeight;
    rmViewportEl.scrollTop = (thumbTop / avail) * maxScroll;
  }
  // measure the thumb size once the rows are laid out — otherwise rmThumbFrac
  // stays at its default 1 (a full-height silver bar) even though the content
  // is scrollable. A ResizeObserver on the TRACK (content) is reliable: it
  // fires when the rows settle their height (late aspect-ratio/container-query
  // layout), not just when the viewport box changes.
  $effect(() => {
    if (!rmTrackEl) return;
    // ResizeObserver may be absent (jsdom/tests) — the settle-timeout below is
    // the always-available fallback
    const ro = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(() => rmUpdateScrollState()) : null;
    ro?.observe(rmTrackEl);
    // belt-and-suspenders: also measure after the layout settles (the RO can
    // miss the final aspect-ratio/container-query pass in some browsers)
    const t = setTimeout(rmUpdateScrollState, 250);
    return () => { ro?.disconnect(); clearTimeout(t); };
  });

  // ---- world map (Phaser, Start.js — see WorldMapScene.svelte) -----------
  // Start.js's own internal ids match this file's ISLANDS keys EXCEPT
  // Nightfallen: Start.js (per its regions_paint.png palette) calls it
  // 'nelychbo', while this file has always called it 'nightfallen' — this
  // translation is ONLY for routing a click to the right region-menu/arena/
  // Tower screen below; account.unlockedRegions (the persisted progress)
  // stores Start.js's own world ids directly, no translation needed there.
  const WORLD_TO_ISLAND: Record<string, string> = { nelychbo: "nightfallen" };

  // region locking is enforced by the Phaser scene itself (its own `locked`
  // Set — a locked click never reaches this function at all); this just
  // routes an unlocked click to the existing region-menu / arena / Tower /
  // "Soon" screens, exactly like the old DOM plaques did.
  function openIsland(worldId: string) {
    // A closed region (world/comingSoon.ts) opens nothing - no region menu,
    // no Drop Info, no chapter card. The scene already keeps it locked; this
    // is the same answer asked again, as the Arena's is below.
    if (!openRegion(worldId)) { void worldApi?.flyHome?.(); return; }
    const key = WORLD_TO_ISLAND[worldId] ?? worldId;
    const d = dungeonByIsland(key);
    if (d) {
      regionKey = key;
      difficulty = "normal";
      view = "region";
      const landing = sharedMap ? worldApi?.scene?.landing : null;
      if (landing) {
        arriving = true;
        void landing.then(() => { arriving = false; });
      }
      return;
    }
    // The scene locks the island until the tutorial is finished; this is the
    // same answer the server gives (arenaGate.ts), asked again here.
    // (flown onto, so a refusal flies back out)
    if (key === "arena") { if (isArenaOpen(account)) view = "arenamodes"; else void worldApi?.flyHome?.(); return; }
    if (key === "aurelium") { onClimb(); return; }
    soonMsg = "Soon";
    setTimeout(() => (soonMsg = null), 1800);
  }

  /**
   * The regions whose press opens the region menu (openIsland, a dungeon on
   * the island): the camera flies onto them first (Start.js enterRegion, the
   * developer, 2026-10-19: "the player flies there"), and back out when the
   * menu closes to the map. The Arena as well since 2026-10-29: its screen is
   * the colosseum close up (ArenaModes.svelte). The Tower and the "Soon"
   * islands open at once, as before.
   */
  const flyInto = $derived(WORLD_IDS.filter((id: string) => openRegion(id) && (id === "arena" || !!dungeonByIsland(WORLD_TO_ISLAND[id] ?? id))));
  /** The world map's hover card for the Arena island (WorldMapScene `hoverInfo`). */
  const hoverInfo = $derived({ arena: arenaMapCard(account, isArenaOpen(account), ARENA_LOCKED) });
  let lastView = untrack(() => view);
  $effect(() => {
    const v = view;
    if (v === "map" && lastView !== "map") void untrack(() => worldApi)?.flyHome?.();
    lastView = v;
  });

  // ---- world map progression -----------------------------------------
  // WHAT unlocks a region lives entirely in Start.js's own UNLOCK_RULES (one
  // rule per region, in ONE place in that file) — this component's only job
  // is to (a) tell the scene which regions are ALREADY permanently unlocked
  // (account.unlockedRegions — the account's own save layer, never
  // localStorage) so the reveal animation never replays on a later map open,
  // and (b) supply the small snapshot of game-state facts the rules check
  // against, via scene.checkUnlocks(ctx), whenever the account's relevant
  // fields change (e.g. after returning to a menu post-battle, or leveling
  // up — never mid-battle, since account only refreshes once a battle result
  // lands).
  const worldProgress = $derived({ unlocked: openRegions(account.unlockedRegions ?? []) });
  // Loading cover: shown from the moment this component mounts (i.e. the
  // instant the player taps Adventure) until WorldMapScene's `onReady` fires
  // — the scene has either fully booted (map + overlays + plaques + waves
  // all built, per Start.js's own synchronous create()) or fallen back to
  // the static accessible map. Deliberately NOT extended to also wait out
  // Start.js's own unlock-reveal animation (the camera pan/zoom + "REGION
  // UNLOCKED" banner that can play right after boot, if the account
  // newly qualifies) — that animation is content meant to be SEEN, not
  // hidden behind a spinner. Since 2026-10-12 the cover does not vanish on
  // `onReady`: it runs its line to 100% and fades (Loading's `done`), so the
  // reveal waits for `mapLoading` itself to go false (checkWorldUnlocks()
  // below), never for the scene alone.
  // The map in the village (world/sharedMap.ts) is usually up already, and then
  // there is nothing to cover. A press that came first gets the cover.
  let mapLoading = $state(!(mapInVillage(get(pcLayout)) && get(sharedReady)));
  /** The map is not this screen's: it stands in the village's own screen, under this one. */
  const sharedMap = $derived(mapInVillage($pcLayout));
  /** ...and on its own view this screen draws nothing over it but its dev tools. */
  const sharedMapView = $derived(sharedMap && view === "map");
  /**
   * The region's screen in the world map's rectangle (world/isleFrame.ts regionBox, the developer,
   * 2026-11-01): the top bar, the side menu and the chat around it. It holds for the screen's fade
   * out as well, so nothing moves on the way back to the map. The team select stands in the same box.
   */
  const box = $derived(sharedMap ? regionBox(winW, winH) : null);
  const inBox = $derived(!!box && (view === "region" || view === "prep"));
  /** The map's box in the window under that screen: the camera's flight ends on the same one. */
  const isleOver = $derived(isle && box ? isleBoxFrame(winW, winH, isle.focus) : null);
  /** The scene is up: the cover is finishing. */
  let mapReady = $state(false);
  /** How far the map's boot is, 0..1 (WorldMapScene's onProgress). */
  let mapProgress = $state(0);

  // ---- the two HUD corners --------------------------------------------
  /** The size the square's bitmap is BAKED at. The rendered size comes from
   *  `--hud-square` in the CSS below, which the narrow-screen media query
   *  lowers; baking once at the larger of the two only ever downscales, which
   *  is the safe direction. */
  const HUD_SQUARE = 64;
  let hudFrame = $state("");
  /** The kit's back arrow, gold-tinted as ui/BackButton.svelte draws it: one level up, never home. */
  const BACK_ARROW = `${KIT_BASE}/buttons/arrow_back.png`;
  let backArrow = $state("");
  $effect(() => {
    // No Stage here, so no stage scale: the squares are plain CSS pixels and
    // the bitmap wants the screen's own device pixels.
    const res = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    let live = true;
    void (async () => {
      // canvas work (toDataURL, 98 ms measured) waits for the camera's move to land
      if (mapInVillage(get(pcLayout))) await new Promise((ok) => setTimeout(ok, MAP_FLY_MS + 120));
      if (!live) return;
      const src = frameSrc("frame_slot");
      await warmTints([...framePairs([["frame_slot", GOLD]]), [BACK_ARROW, GOLD]]);
      await warmFrames([{ src, tint: GOLD, w: HUD_SQUARE, h: HUD_SQUARE }], res);
      if (live) hudFrame = frameUrl({ src, tint: GOLD, w: HUD_SQUARE, h: HUD_SQUARE }, res);
      if (live) backArrow = tinted(BACK_ARROW, GOLD);
    })();
    return () => { live = false; };
  });
  // any overlay open (region menu / prep / arena / a dev-tool takeover) —
  // OR the loading cover itself, while the scene is still booting — must
  // disable the Phaser scene's own input: it hit-tests window-level pointer
  // events by COORDINATE, ignoring normal DOM z-order/occlusion (the
  // VillageScene `inert` lesson), so a click on an overlay could otherwise
  // ALSO fire a map zone underneath it.
  const mapInert = $derived(mapLoading || view !== "map" || showSpriteLab || showAnim);
  // Tell the host while the map is booting, and once more on the way out so a
  // screen closed mid-load cannot leave the tutorial waiting forever.
  $effect(() => { onMapLoadingChange?.(mapLoading); });
  $effect(() => { onView?.(view); });
  onDestroy(() => onView?.("map")); // the next visit opens on the map
  onDestroy(() => onMapLoadingChange?.(false));

  let worldApi: any = $state(null);
  $effect(() => { if (sharedMap) worldApi = $mapApi; });
  $effect(() => { if (sharedMap && $sharedReady) mapReady = true; });
  $effect(() => { if (sharedMap) mapProgress = $sharedProgress; });
  $effect(() => { if (sharedMap) mapHost.set({ inert: mapInert, flyInto, hoverInfo, onEnter: openIsland, closeUps: CLOSE_UPS }); });
  // A screen open over a map that has just come up (a resize's new game, a team select
  // returned to): the camera stands where that screen's pins expect it.
  $effect(() => {
    const scene = worldApi?.scene;
    const plaque = isle?.plaque;
    void winW; void winH;
    if (sharedMap && scene && plaque && !arriving && view === "region") scene.holdCloseUp?.(plaque);
  });
  onDestroy(() => mapHost.set(NO_MAP_HOST));

  function checkWorldUnlocks() {
    if (!worldApi || mapLoading || (sharedMap && get(mapFlying))) return;
    // The facts the shared unlock rules read (src/game/regions.ts) - the same
    // rules the server checks before it stores an unlock.
    const ctx = {
      playerLevel: account.playerLevel,
      dungeonWins: account.dungeonWins ?? {},
      // Chapters the SERVER recorded (beating a chapter's boss). Hellvorge
      // hangs off this one, so the map must read the same fact the server
      // checks before it stores the unlock.
      completedChapters: account.completedChapters ?? [],
      // The Arena opens on the finished tutorial (regions.ts).
      tutorialDone: account.tutorialDone,
    };
    // Start.js's own checkUnlocks() is self-guarding (a rule only fires while
    // its region is still locked, and unlockRegion() is scene-wide-busy-
    // guarded against overlapping animations) — this can be called freely
    // whenever the relevant account fields change with no extra dedup here.
    worldApi.checkUnlocks(ctx).then((unlocked: string[]) => {
      for (const id of unlocked) onUnlockRegion(id);
    });
  }

  $effect(() => {
    const _wins = account.dungeonWins; const _lvl = account.playerLevel; // reactive deps
    const _chapters = account.completedChapters; // ...and finishing a chapter opens a region
    const _shown = mapLoading; // ...and the cover going is the first moment a reveal may play
    const _flying = sharedMap && $mapFlying; // ...on the map in the village, the camera having landed
    checkWorldUnlocks();
  });

  // ---- world-map dev testing aids (button row gated on account.devTools —
  // these mutate real persisted account state, unlike the always-visible 3D
  // Test / Sprite Lab / Anim Preview buttons above, so they follow the same
  // devTools-gated convention as Battle.svelte's instakill button). N/H are
  // the developer's own placeholder shorthand for nelychbo/hellvorge — the
  // real flow (quest → tap Adventure → everything dark → the player does
  // something → Nelychbo reveals with its animation, Hellvorge only after
  // Nelychbo's final boss falls) is handled by Start.js's own UNLOCK_RULES;
  // this row exists purely so that flow can be tested without replaying it.
  async function devReset() {
    await onDevResetRegions();
    worldApi?.setLocked(WORLD_IDS); // re-lock the LIVE scene too — WorldMapScene
    // only applies `progress` once at boot, so the account refresh alone
    // wouldn't visually re-lock an already-booted map.
  }
  async function devOpen(id: string) {
    if (!worldApi) return;
    await worldApi.scene.unlockRegion(id); // plays the real reveal animation
    onUnlockRegion(id); // persist through the same real endpoint checkUnlocks uses
  }
</script>

<svelte:window bind:innerWidth={winW} bind:innerHeight={winH} onpointermove={rmThumbDrag} onpointerup={() => (rmDragging = false)} />

<div class="advwrap" class:kitm={kitMenu} class:shared={sharedMap} class:sharedmap={sharedMapView} class:inbox={inBox} class:pc={$pcLayout} style:--box-k={box?.k} class:pcback={$pcLayout && backShown} class:withback={!$pcLayout && backShown} class:arenapanel={view === "arenamodes" && !!arenaPanel} class:pcprep={$pcLayout && view === "prep"} style:--pc-top="{PC_HUD.top}px" style:--pc-left="0px">
  <div class="advmap" role="application" aria-label="Adventure map">
    <!-- the live Phaser world map (Start.js — see WorldMapScene.svelte +
         web/src/lib/world/Start.js). Replaces the old DOM map + its own
         animated-sea CSS entirely. -->
    {#if !sharedMap}
    <WorldMapScene
      progress={worldProgress}
      {flyInto}
      {hoverInfo}
      onEnter={openIsland}
      onReady={() => (mapReady = true)}
      onProgress={(p) => (mapProgress = Math.max(mapProgress, p))}
      inert={mapInert}
      bind:api={worldApi}
    />
    {/if}
  </div>

  {#if mapLoading}
    <!-- covers the boot gap (WebGL init + Phaser scene create()) — dismissed
         the instant the map itself is ready, deliberately BEFORE any
         unlock-reveal cinematic that might follow (see mapLoading's own
         comment above). -->
    <!-- With the map in the village's screen: in the map's own rectangle, the HUD and the chat around it. -->
    <div class="maploading" class:inrect={sharedMap}
      style:left={sharedMap ? `${PC_MAP_INSETS.left}px` : null} style:top={sharedMap ? `${PC_MAP_INSETS.top}px` : null}>
      <Loading message="Loading adventure…" progress={mapProgress} ceiling={0.95} done={mapReady} onFinished={() => (mapLoading = false)} />
    </div>
  {/if}

  <!-- minimal HUD: energy only + close. -->
  <!-- top-left: the bolt in its own gold square, the count on a plate run out
       of its right edge. Same square, same inset and same gold as the home
       button in the opposite corner. Not on the PC layout: the HUD's top bar
       counts the energy there. -->
  {#if !$pcLayout}
  <div class="energychip">
    <div class="hudsquare" style:background-image={hudFrame ? `url(${hudFrame})` : "none"}>
      <img class="ebolt" src="/hud/energy.png" alt="" />
    </div>
    <div class="ebar"><span>{account.energy}/{account.energyCap}</span></div>
  </div>
  {/if}
  {#if backShown}
    <!-- one level up, to the world map: the kit's arrow (ui/BackButton.svelte),
         the house beside it still the way to the village. No key cap. -->
    <button
      class="hudsquare backbtn" onclick={goBack} aria-label={view === "arenamodes" && arenaPanel ? "Back to the Arena" : "Back to the map"}
      style:background-image={hudFrame && !$pcLayout ? `url(${hudFrame})` : "none"}
    >
      {#if backArrow}<img src={backArrow} alt="" />{/if}
    </button>
  {/if}
  {#if $pcLayout}
    <!-- The PC layout's way home (the developer, 2026-10-19: "a clear button
         back to the village"): a labelled button under the top bar's left
         end, where the side menu's VILLAGE row stood, instead of the corner
         house. Esc goes home as it did (hotkeys.ts); no key cap on a house. -->
    <!-- Over the map in the village the side menu has its own VILLAGE row. -->
    {#if !sharedMapView && !inBox}
    <button class="villagebtn" onclick={onClose} aria-label="Back to the village" use:tutTarget={"screen-close"}>
      <span class="vbarrow" aria-hidden="true"></span>
      <img src="{KIT_BASE}/icons_ui/icon_home.png" alt="" />
      <span>Village</span>
    </button>
    {/if}
    {#if view === "map" && !mapLoading && quests && !sharedMap}
      <!-- Today's quests under VILLAGE (the developer, 2026-10-19): the village
           tracker's own panel, alone, foldable. Only over the world map - the
           region close-up has pins on this side. Its width keeps it left of
           every region plaque at every PC size (measured: the nearest, at
           1366, starts 223 px in). A press on it stops here: the map's Phaser
           input listens on the window, and must not see it. -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="advquests" onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()}
        onmousedown={(e) => e.stopPropagation()} onmouseup={(e) => e.stopPropagation()}
        ontouchstart={(e) => e.stopPropagation()} ontouchend={(e) => e.stopPropagation()}>
        <QuestTracker {quests} onOpen={onOpenQuests} onClaim={onClaimQuest} foldKey={ADVENTURE_QUESTS_KEY} wrap />
      </div>
    {/if}
  {:else}
  <!-- top-right: the kit's own home button, not a ✕. A house is where every
       other screen's way out lives, and at this size it does not get lost on
       a map this big (the ✕ it replaces was 42px). -->
  <button
    class="hudsquare homebtn" onclick={onClose} aria-label="Back to the village" use:tutTarget={"screen-close"}
    style:background-image={hudFrame ? `url(${hudFrame})` : "none"}
  >
    <img src="{KIT_BASE}/icons_ui/icon_home.png" alt="" />
  </button>
  {/if}
  {#if DEV_SCENES && account.devTools}
    <!-- Throwaway dev tools (none of them in a release build: devScenes.ts) — the developer's Sprite Lab etc.
         Gated behind devTools like every other dev affordance: these
         were previously ALWAYS visible to real players, and one tap on
         "Sprite Lab" downloads a 25-53 MB .glb model. That is not something
         a player should be able to trigger by accident. -->
    <button class="test3d" onclick={() => (showSpriteLab = true)} aria-label="Sprite lab">Sprite Lab</button>
    <button class="test3d baker" onclick={() => (showAnim = true)} aria-label="Anim preview">Anim Preview</button>
  {/if}
  {#if account.devTools}
    <!-- world-map unlock testing row (N = nelychbo, H = hellvorge — the
         developer's own placeholder shorthand for the two regions currently
         wired up). Mutates real account state, so gated like Battle.svelte's
         instakill button rather than always-visible like the 3 buttons above. -->
    <div class="test3d worldtest">
      <!-- Synthetic placeholder cues. OFF for everyone by default (see
           audio/placeholders.ts): of ~35 cues only three have a recording, so
           "on" means the battle drones and every unfinished cue beeps. It is
           here rather than in Settings because the only reason to want it is
           checking that a cue fires at all while wiring one up. -->
      <button
        onclick={toggleTones}
        aria-label="Synthetic placeholder sounds"
        aria-pressed={tonesOn}
      >{tonesOn ? "Tones on" : "Tones off"}</button>
      <button onclick={devReset} aria-label="Reset region unlocks">↺ Reset</button>
      <!-- Replay the 18-step tutorial. It starts in the VILLAGE, so the coach
           that comes back points at this screen's home button first - which is
           the tutorial's own way of sending a player where a step belongs. -->
      <button onclick={onDevResetTutorial} aria-label="Replay the tutorial">Tutorial</button>
      <button onclick={() => devOpen("nelychbo")} aria-label="Open Nelychbo">Open N</button>
      <button onclick={() => devOpen("hellvorge")} aria-label="Open Hellvorge">Open H</button>
    </div>
  {/if}

  {#if DEV_SCENES && showSpriteLab}{#await import("./SpriteLab.svelte") then { default: SpriteLab }}<SpriteLab onClose={() => (showSpriteLab = false)} />{/await}{/if}
  {#if DEV_SCENES && showAnim}{#await import("./SpriteAnim.svelte") then { default: SpriteAnim }}<SpriteAnim onClose={() => (showAnim = false)} />{/await}{/if}
  {#if lastQuick}<div class="toast gold">{lastQuick}</div>{/if}
  {#if soonMsg}<div class="toast gold">{soonMsg}</div>{/if}

  <!-- the island (PC layout, S1): behind the region menu, and - blurred, the
       picked stage lit - behind the team select (P3) -->
  {#snippet isleLayer(behind: boolean)}
      {#if $pcLayout && isle && regionKey && isleBox}
        <!-- With the map in the village its own canvas is the picture, at this very box: the
             flight onto the island ends here, so nothing jumps. Blurred behind the team
             select the picture is a plain image, as it is with no map under this screen. -->
        {@const over = sharedMap && !behind}
        {@const f = over && isleOver ? isleOver : isleBox}
        {@const from = over && box ? box.rect : { left: 0, top: 0 }}
        <div class="isle" class:behind class:over class:arriving inert={behind}>
          <div class="isleimg" style:background-image={over ? null : `url(${mapFile(4096, 'jpg')})`} style:--mh="{f.mh}px" style:height="{f.mh}px" style:left="{f.left - from.left}px" style:top="{f.top - from.top}px" style:--k={over && box ? box.k : 1}>
            <!-- the map's own plaque, named as the world map names it (WorldMapScene .fbregion) -->
            {#if !over && PLAQUES[isle.plaque]}
              {@const q = PLAQUES[isle.plaque]}
              <span class="isleplq" style:left="{q.cx * 100}%" style:top="{q.cy * 100}%" style:--fs={q.fontPx / MAP_NATIVE_H}>{regionName(regionKey).toUpperCase()}</span>
            {/if}
            {#each isle.pins as p, i (i)}
              {@const stageNo = i + 1}
              {@const boss = stageNo === LAST_STAGE}
              {@const bossOf = dungeonForStage(regionKey, stageNo)?.boss}
              {@const bossArt = bossOf ? bakedMonsterAvatarUrl(bossOf.heroId, MONSTER_KINDS.teamSelect) : null}
              {@const why = lockReason(stageNo)}
              <button class="pin" class:done={stageNo <= isleCleared} class:cur={!why && stageNo > isleCleared} class:lock={!!why}
                class:boss class:hl={!why && (pinHover === stageNo || (behind && prepLocation === stageNo))} style:left="{p.x * 100}%" style:top="{p.y * 100}%"
                aria-label={why ? `${stageNo}. ${locationName(regionKey, stageNo)} - locked. ${why}` : `${stageNo}. ${locationName(regionKey, stageNo)}`} aria-disabled={why ? "true" : undefined}
                onclick={(e) => { e.stopPropagation(); if (!why) openStage(stageNo); }}
                onpointerenter={() => (pinHover = stageNo)} onpointerleave={() => { if (pinHover === stageNo) pinHover = null; }}>
                {#if stageNo <= isleCleared}<span class="ck">Cleared</span>{/if}
                <span class="gem">{#if bossArt}<img src={bossArt} alt="" />{:else if !why}<b>{stageNo}</b>{/if}{#if why}<span class="lockat"><Padlock cx={0} cy={0} scale={0.85} /></span>{/if}</span>
                <span class="nm">{locationName(regionKey, stageNo)}</span>
                {#if why}<span class="locktip" role="tooltip"><b>Locked</b>{why}</span>{/if}
              </button>
            {/each}
          </div>
        </div>
      {/if}
    {/snippet}
  {#if view === "region" && regionKey && regionDungeon}
    <!-- region MENU v2 (the developer's "back to the original two-image
         approach"): asitohleiguess_.png is the WHOLE window's background,
         shown ONCE full (its own outer silver border/X/DROP-INFO/NORMAL/
         divider all baked in, top-to-bottom-to-sides — never cropped).
         row-frame.png is a single row FRAME, cloned identically (no
         stretch, no 9-slice) down the Y axis, inset inside the bg's own
         border by RM_MARGIN so that border stays visible around them. The
         clones live in a masked, custom-scrollable viewport (native wheel/
         touch scroll + a draggable thumb) so rows sliding past the top/
         bottom hide behind the mask instead of overlapping the header. -->
    <!-- click ANYWHERE outside the panel (and outside its own interactive
         content, which stops propagation below) closes it back to the map —
         replaces the old ✕ button. pointer-events is enabled here (was
         none), so this is scoped to z-index 3 — below the persistent HUD
         (.energychip/.close at z-index 4), so those stay clickable through
         this backdrop; still above the (inert while this view is open) map
         underneath. -->
    <div class="regionwrap" class:inrect={!!box} class:arriving role="presentation" onclick={() => (view = "map")} out:fade|global={{ duration: isleOutMs() }}
      style:left={box ? `${box.rect.left}px` : null} style:top={box ? `${box.rect.top}px` : null} style:width={box ? `${box.rect.width}px` : null} style:height={box ? `${box.rect.height}px` : null}
      style:padding={box ? `${box.pad.top}px ${box.pad.side}px ${box.pad.bottom}px` : null} style:--rm-w={box ? `${box.menuW}px` : null}>
      {@render isleLayer(false)}
      <div class="regionmenu" class:pc-win-frame={kitMenu} role="dialog" aria-label={regionName(regionKey)} onclick={(e) => e.stopPropagation()}>
        {#if kitMenu}<PcCorners />{/if}
        <!-- living smoke as the panel's INTERIOR backdrop — clipped by
             `.rmframemask` (inset to JUST inside the silver frame's outer
             line, overflow:hidden) so the dark fog fills only the inside of
             the frame and NEVER extends into the margin outside it (the
             developer's "no black around the border"). It's the FIRST child
             so it sits BEHIND the frame image; `showArt:false` = pure fog,
             no reproduced image. No-WebGL/test envs fall back to the mask's
             own solid CSS backing (also clipped to inside the frame). -->
        <!-- denser + wider-patch fog, ONLY on this scene (per-instance knob).
             The canvas is rendered at 1/4 linear scale of the panel's own
             design size. It used to be the FULL RM_BG_W x RM_BG_H
             (1728x2304 = 3.98 M px) for a panel that is never wider than
             ~420 CSS px (~236 k px on screen) — a ~17x oversample of the
             single most expensive shader in the app (~1200 ALU ops/px, run
             every frame). The fog is soft, low-frequency noise, so a quarter-
             resolution buffer upscaled by the browser is visually
             indistinguishable while costing 16x less fill. -->
        <div class="rmframemask">
          <SmokeBg showArt={false} width={Math.round(RM_BG_W / 4)} height={Math.round(RM_BG_H / 4)} density={1.1} />
        </div>
        <!-- ONLY this border/background image changed (the developer's
             asitohleuzfinal.png) — its solid-black interior/surroundings were
             luma-keyed to TRANSPARENT so the asset is JUST the silver frame;
             the dark interior now comes from the clipped smoke above, and
             everything OUTSIDE the frame is transparent (the map shows). The
             row art, row layout, squares, battle button and scrollbar below
             are byte-for-byte the same as before. -->
        <!-- frame = the developer's own corrected render (all 4 corner
             ornaments intact — the previous file had a cut-off top-right
             ornament), same 1728×2304 resolution/aspect as before so no
             layout constants below needed changing. Real alpha extracted
             from the source's glow-lines-on-black render via luma-as-alpha
             (bright lines opaque, solid black interior/outside transparent)
             — same technique already used for the frame it replaces. The
             old file is kept on disk as regionmenu-border_old.png. -->
        {#if !kitMenu}<img class="rmbg" decoding="async" src={uiPicture("/ui/nelychbo2/regionmenu-border.png?v=9")} alt="" />{/if}
        <!-- ✕ removed — closing is now click-anywhere-outside-the-panel
             (see .regionwrap's own onclick above); Drop Info still closes
             only via its own OK (see DropInfo.svelte, unchanged). -->
        <h2 class="rmtitle">{regionName(regionKey)}</h2>
        <!-- transparent hit areas over finalverze's own baked pills -->
        <button class="rmdropinfo" aria-label="Drop Info" title="Drop Info" onclick={() => (regionDrop = true)}>
          <span>Drop Info</span>
        </button>
        <!-- Normal ↔ Hard toggle. It had a ▾ hinting at a dropdown that does
             not exist; removed. -->
        <button class="rmdiff" class:locked={!!hardLock} onclick={toggleDifficulty} aria-disabled={hardLock ? "true" : undefined}
          title={hardLock ? undefined : "Switch difficulty"} aria-label={hardLock ? `Level - Hard is locked. ${hardLock}` : "Level"}>
          <span>{difficulty === "hard" ? "Hard" : "Normal"}</span>
          {#if hardLock}<span class="locktip" role="tooltip"><b>Hard is locked</b>{hardLock}</span>{/if}
        </button>

        <div
          class="rmviewport"
          bind:this={rmViewportEl}
          onscroll={rmUpdateScrollState}
          style="left:{rmMarginPct}%; top:{rmStartYPct}%; width:{rmRowWPct}%; height:{rmViewportHPct}%;"
        >
          <div class="rmtrack" bind:this={rmTrackEl}>
            {#each Array(RM_ROW_COUNT) as _, i (i)}
              {@const stageNo = i + 1}
              {@const label = locationName(regionKey ?? "", stageNo)}
              <!-- a late stage can run a different dungeon than the region's
                   default, so the preview + energy cost must follow the row,
                   not the region (see dungeonForStage) -->
              {@const rowD = (regionKey ? dungeonForStage(regionKey, stageNo) : null) ?? regionDungeon}
              {@const why = lockReason(stageNo)}
              <div class="rmrowclone" class:locked={!!why} class:hl={pinHover === stageNo} style={i > 0 ? `margin-top:${rmGapCqw}cqw` : ""}
                   role="presentation" onpointerenter={() => (pinHover = stageNo)} onpointerleave={() => { if (pinHover === stageNo) pinHover = null; }}>
                {#if !kitMenu}<img class="rmrowimg" decoding="async" src={uiPicture("/ui/nelychbo2/regionmenu-row.png?v=7")} alt="" />{/if}
                <span class="rmrowtitle">{stageNo}. {label}</span>
                <!-- the row's fight's first wave, as the battle fields it (forRow);
                     a square it does not fill stays an empty frame -->
                <div class="rmsquares">
                  {#each Array(4) as _, si (si)}
                    {@const e = rowD.enemies[si]}
                    {@const art = e ? bakedMonsterAvatarUrl(e.heroId, MONSTER_KINDS.row) : null}
                    <div class="rmsquare">
                      {#if art}<img class="rmsqart" src={art} alt="" />{/if}
                      {#if !kitMenu}<img class="rmsqframe" src="/ui/nelychbo2/slot-frame.png" alt="" />{/if}
                    </div>
                  {/each}
                </div>
                <!-- the row frame has NO baked bolt, so we render our own -->
                <span class="rmcost"><img class="rmbolt" src="/hud/energy.png" alt="" />{rowCost(rowD, stageNo)}</span>
                <!-- Battle = the developer's 43be80fa gem pill (it belongs
                     right where the "Battle" label is) -->
                <button class="rmbattle" aria-label={why ? `Locked. ${why}` : "Battle"} title={why ? undefined : "Battle"} disabled={!!why}
                        onclick={() => openStage(stageNo)} use:tutTarget={`stage-${stageNo}`}>
                  {#if !kitMenu}<img class="rmpillbg" decoding="async" src={uiPicture("/ui/nelychbo2/regionmenu-pill.png")} alt="" />{/if}
                  {#if why}
                    <!-- ui/Padlock.svelte's picture, sized by the pill rather than in px -->
                    <img class="pilllock ui-padlock" src={UI_ICON.padlock} alt="" aria-hidden="true" />
                  {:else}<span>Battle</span>{/if}
                </button>
                {#if why}<span class="locktip" role="tooltip"><b>Locked</b>{why}</span>{/if}
              </div>
            {/each}
          </div>
        </div>

        <!-- draggable scrollbar thumb, in the margin strip to the right of
             the row viewport (native wheel/touch scroll already works on
             .rmviewport; this is the visual + drag affordance on top). Shown
             ONLY when the rows actually overflow AND no modal floats over the
             menu — otherwise it's a stray silver line sticking out to the
             right of the Drop Info window (the developer's complaint). -->
        {#if rmThumbFrac < 0.995 && !regionDrop}
          <div class="rmscrollbar" style="left:{rmMarginPct + rmRowWPct + 1}%; top:{rmStartYPct}%; height:{rmViewportHPct}%;">
            <div
              class="rmthumb" class:dragging={rmDragging}
              style="height:{rmThumbFrac * 100}%; top:{rmScrollFrac * (1 - rmThumbFrac) * 100}%"
              onpointerdown={(e) => { e.preventDefault(); rmDragging = true; }}
            ></div>
          </div>
        {/if}
      </div>
    </div>
    {#if regionDrop}
      <!-- `contain` makes this box the containing block of its fixed layer, as `.battleport` does for a fight -->
      <div class="dropbox" class:inrect={!!box} style:left={box ? `${box.rect.left}px` : null} style:top={box ? `${box.rect.top}px` : null} style:width={box ? `${box.rect.width}px` : null} style:height={box ? `${box.rect.height}px` : null}
        style:--drop-w={box ? `${box.dropW}px` : null}>
        <DropInfo region={regionKey ?? undefined} onClose={() => (regionDrop = false)} />
      </div>
    {/if}
  {:else if view === "prep" && prepDungeon}
    <!-- fullscreen art team select (normal / boss variant) -->
    {#if box}
      <!-- In the map's rectangle: the map's own canvas stays the picture, where the flight left it, under the region's own shade; no pins, the panel is what is pressed. -->
      <div class="prepbox" style:left="{box.rect.left}px" style:top="{box.rect.top}px" style:width="{box.rect.width}px" style:height="{box.rect.height}px">
        {#if isle}<div class="isle over"></div>{/if}
      </div>
    {:else}
      {@render isleLayer(true)}
      {#if $pcLayout && !isle}
        <!-- a region with no island close-up: the world map, blurred and dimmed, under the window -->
        <div class="prepdim"></div>
      {/if}
    {/if}
    <BattlePrep {account} dungeon={prepView ?? prepDungeon} region={regionKey ?? undefined} regionName={regionName(regionKey)} stageName={prepStageName} {difficulty} {busy} onStartBattle={(id) => onStartBattle(id, { region: officialDungeon, location: prepLocation }, difficulty, regionKey ?? undefined)} {onToggleTeam} onCancel={() => (view = "region")} pc={$pcLayout} {box} outMs={() => (box && view === "region" ? 200 : 0)} />
  {:else if view === "arenamodes"}
    <!-- Tapping the Arena island: the mode cards (ranked live queue,
         casual-vs-NPC, the event). Its shop is a tab of the Shop since 2026-10-12. -->
    <ArenaModes
      {account}
      difficulties={casualDifficulties}
      queue={rankedQueue}
      energyCost={casualEnergyCost}
      {busy}
      error={pvpError}
      pvpOpen={isArenaOpen(account)}
      {loadTrial}
      onCasual={onCasualStart}
      onQueue={onRankedQueue}
      onLeaveQueue={onRankedLeave}
      onTrial={leaveFor(onTrial)}
      onShop={leaveFor(onArenaShop)}
      onLeaderboard={leaveFor(onLeaderboard)}
      onClose={() => { onRankedLeave(); view = "map"; }}
      onHome={() => { onRankedLeave(); onClose(); }}
      bind:panel={arenaPanel}
    />
  {/if}
</div>

<style>
  /* fullscreen overlay (like Summon/Profile — NOT inside Window) */
  .advwrap { position: fixed; inset: 0; z-index: 30; background: #06090f; }
  /* the map under this is the one in the village's own screen; nothing of this
     screen stops a press on it, or on the chat beside it */
  .advwrap.shared { background: transparent; }
  .advwrap.sharedmap { pointer-events: none; }
  .advwrap.sharedmap > :global(*) { pointer-events: auto; }
  .advwrap.sharedmap > .advmap { pointer-events: none; }

  .advmap {
    position: absolute; inset: 0; overflow: hidden;
    user-select: none;
  }

  /* covers the whole screen (incl. the HUD chips) while the world-map scene
     boots — same fullscreen-loading look as App.svelte's own `.fsload`. */
  /* no backdrop of its own: <Loading> paints the screen, and fades at the end */
  .maploading {
    position: absolute; inset: 0; z-index: 400;
    display: grid; place-items: center;
  }
  .maploading.inrect { position: fixed; right: 0; bottom: 0; contain: layout paint; container-type: size; }

  /* minimal HUD */
  /* One inset and one square size for BOTH corners — the two are meant to
     read as a pair, so neither number is written twice. */
  .energychip, .homebtn, .backbtn { --hud-inset: 18px; --hud-square: 64px; }

  /* The shared gold square. Its bitmap is baked in the script above and set
     as a background here; until it exists the square simply has none, which
     is the same "a frame arrives a tick late rather than wrongly scaled" rule
     ui/Box.svelte follows. */
  .hudsquare {
    position: relative; flex: none;
    width: var(--hud-square); height: var(--hud-square);
    background-repeat: no-repeat; background-size: 100% 100%;
    display: flex; align-items: center; justify-content: center;
  }
  /* icon_home.png's own frame-to-icon ratio, as ui/HomeButton.svelte uses it
     (frame_slot 58 carrying a 34 icon) — a RATIO, never a literal, so the
     bolt and the house fill their squares identically at any size. */
  .hudsquare img {
    width: calc(var(--hud-square) * 34 / 58);
    height: calc(var(--hud-square) * 34 / 58);
  }

  .energychip {
    position: absolute; top: var(--hud-inset); left: var(--hud-inset); z-index: 4;
    display: inline-flex; align-items: center;
  }
  /* Run out from UNDER the square's right edge, so the two read as one piece
     rather than a square with a pill parked next to it. */
  .ebar {
    margin-left: -10px; padding: 9px 18px 9px 22px; border-radius: 0 999px 999px 0;
    background: linear-gradient(180deg, rgba(20,18,14,0.88), rgba(8,8,6,0.93));
    border: 1px solid rgba(232,196,118,0.4); border-left: none;
    font: 800 17px Cinzel, serif; color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,0.9);
  }
  .ebolt { object-fit: contain; filter: drop-shadow(0 1px 3px rgba(0,0,0,0.8)); }
  /* The way out is a house, the same one every other screen uses, drawn on
     the same gold square as the energy plate opposite it. It replaces an
     ornate silver ✕ (ui/nelychbo2/close-x3.png, 42px) that read as its own
     separate piece of art and was too small to find on a map this size. The
     button draws no box of its own — the square IS the box. */
  .homebtn {
    position: absolute; top: var(--hud-inset); right: var(--hud-inset); z-index: 4;
    padding: 0; border: none; cursor: var(--cursor-pointer); background-color: transparent;
  }
  .homebtn img { display: block; object-fit: contain; filter: drop-shadow(0 1px 3px rgba(0,0,0,0.8)); }
  .homebtn:hover { filter: brightness(1.15); }
  /* The back arrow: the same square, left of the house by the gap the dev
     pills keep from it. arrow_back.png's own ratio (ui/BackButton.svelte). */
  .backbtn {
    position: absolute; top: var(--hud-inset); right: calc(var(--hud-inset) + var(--hud-square) + 10px); z-index: 4;
    padding: 0; border: none; cursor: var(--cursor-pointer); background-color: transparent;
  }
  .backbtn img {
    width: calc(var(--hud-square) * 32 / 58); height: calc(var(--hud-square) * 32 / 58);
    display: block; object-fit: contain; filter: drop-shadow(0 1px 3px rgba(0,0,0,0.8));
  }
  .backbtn:hover { filter: brightness(1.15); }

  /* Clears the home button, whatever size it is set to above. */
  .test3d {
    position: absolute; top: 14px; right: calc(18px + 64px + 10px); z-index: 4;
    font: 700 12px Manrope, sans-serif; color: #f3e2bf; cursor: var(--cursor-pointer);
    background: linear-gradient(180deg, rgba(20,18,14,0.85), rgba(8,8,6,0.9));
    border: 1px solid rgba(232,196,118,0.45); border-radius: 999px; padding: 9px 14px;
  }
  .test3d:hover { border-color: rgba(232,196,118,0.85); color: #fff; }
  .test3d.baker { top: 54px; }
  .test3d.worldtest { top: 174px; display: flex; gap: 6px; padding: 0; background: none; border: none; }
  .test3d.worldtest button {
    font: 700 12px Manrope, sans-serif; color: #f3e2bf; cursor: var(--cursor-pointer);
    background: linear-gradient(180deg, rgba(20,18,14,0.85), rgba(8,8,6,0.9));
    border: 1px solid rgba(232,196,118,0.45); border-radius: 999px; padding: 9px 12px;
  }
  .test3d.worldtest button:hover { border-color: rgba(232,196,118,0.85); color: #fff; }
  .toast {
    position: absolute; top: 70px; left: 50%; transform: translateX(-50%); z-index: 8;
    padding: 8px 16px; border-radius: 10px; font-size: 14px; white-space: nowrap;
  }
  .toast.gold { background: rgba(14,16,22,0.9); border: 1px solid var(--gold); color: var(--gold); }

  /* region MENU: a floating panel pinned to the RIGHT edge of the screen —
     the live Phaser world map (WorldMapScene, `inert` while this is open)
     shows through the rest of the viewport (per the developer's ask: menu on
     the right, map behind). `pointer-events: auto` (was none) + the onclick
     in the markup is the outside-click-to-close backdrop; z-index dropped
     6→3 so it stays BELOW the persistent HUD (.energychip/.close, z-index 4)
     — those must stay clickable even while this panel covers the screen —
     while still above the (inert while this view is open) map underneath.
     `.regionmenu` itself stops click propagation, so clicks on the actual
     panel/its buttons never reach this backdrop's close handler. */
  .regionwrap {
    position: absolute; inset: 0; z-index: 3;
    display: flex; align-items: center; justify-content: flex-end;
    padding: 3vh 3vw; pointer-events: auto;
  }
  .regionmenu {
    pointer-events: auto;
    position: relative;
    /* the WHOLE bg (now 2144×2880 — the new border art's own aspect) is
       shown, so the panel's own aspect must match it exactly (no crop) —
       width is capped 3 ways so it never exceeds 90vh in height either
       (the 3rd term = the width that makes height == 90vh at this ratio). */
    width: min(560px, 92vw, calc(90vh * (1728 / 2304)));
    aspect-ratio: 1728 / 2304;
    container-type: inline-size;
    filter: drop-shadow(0 18px 40px rgba(0,0,0,0.6));
  }
  /* regionmenu-border.png = the ENTIRE window's background, shown ONCE,
     full, never cropped — its own outer silver border (top/sides/bottom),
     X button, DROP INFO/NORMAL pills and divider are all baked in. The
     container's aspect-ratio exactly matches the image's own, so
     width/height 100% causes zero distortion. The image's own solid black
     interior/surroundings were luma-keyed to transparency (new alpha =
     min(old alpha, max(R,G,B)) — black → alpha 0, bright silver linework
     stays fully opaque) so ONLY the ornate frame itself is visible; the dark
     interior comes from `.rmframemask`'s clipped smoke BEHIND this image, and
     everything OUTSIDE the frame stays transparent (the map shows through). */
  .rmbg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  /* centered vertically in the band between the top silver frame line
     (~2%) and the DROP INFO / NORMAL pills (top 17.08%): box height 9%,
     so top = 2 + ((17.08-2)-9)/2 ≈ 5% gives ~equal 3% gaps above & below */
  /* title centered in the band above the pills */
  .rmtitle {
    position: absolute; left: 0; top: 4%; width: 100%; height: 11%; margin: 0;
    display: flex; align-items: center; justify-content: center;
    font-family: Cinzel, serif; font-weight: 900; letter-spacing: 0.08em;
    color: #eef1f6; font-size: 9.6cqw; text-align: center;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    text-shadow: 0 2px 10px #000, 0 0 26px rgba(150,180,220,0.45);
    pointer-events: none;
  }
  /* the new render's two baked top pills (probed L4-48.9% / L51.1-96%,
     T17.4-27%) — text centred in them, plus the developer's nudges:
     Drop Info up, Normal left + slightly up */
  .rmdropinfo, .rmdiff {
    position: absolute; height: 9.6%; padding: 0;
    background: transparent; border: none; cursor: var(--cursor-pointer);
    display: flex; align-items: center; justify-content: center;
  }
  /* ends where .rmdiff starts; the padding keeps its word where 44.9 % centred it */
  .rmdropinfo { left: 4%; width: 44.2%; padding-left: 0.7%; top: 16.2%; }
  .rmdiff { left: 48.2%; width: 44.9%; top: 16.3%; gap: 1%; } /* "Normal" nudged left (~4px total) */
  .rmdropinfo span, .rmdiff span {
    font-family: Cinzel, serif; font-weight: 700; letter-spacing: 0.06em; color: #fff;
    text-shadow: 0 1px 3px #000; font-size: 4.2cqw; text-transform: uppercase;
  }
  /* Drop Info label a touch smaller than Normal (developer tuning) */
  .rmdropinfo span { font-size: 3.8cqw; }
  .rmdropinfo:hover span, .rmdiff:hover span { color: #fff; }

  /* the panel's whole dark interior (fixed smoke backdrop for BOTH the header
     band and the scrolling rows) — clipped to JUST inside the silver frame's
     outer line (measured: L/R ~48px=2.24%, straight top ~56px, bottom ~44px
     of the 2144×2880 art) so the fog fills the frame interior but NEVER the
     margin outside it. overflow:hidden does the clip; the solid CSS bg is the
     no-WebGL/test fallback (also clipped, so still no outside-frame black).
     It's a non-scrolling sibling BEFORE .rmviewport, so it stays fixed while
     rows scroll over it (`.rmrowimg` screen-blends against it). */
  .rmframemask {
    position: absolute; inset: 2.4% 3% 2.4% 3%;
    overflow: hidden; border-radius: 3%;
    pointer-events: none; background: #0b0b0d;
  }
  .rmviewport {
    position: absolute; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain;
    scrollbar-width: none; -ms-overflow-style: none;
  }
  .rmviewport::-webkit-scrollbar { display: none; }
  .rmtrack { display: flex; flex-direction: column; }
  /* row-frame.png cloned identically — no stretch, no 9-slice, just Y-axis
     copies at their own true aspect ratio */
  .rmrowclone { position: relative; width: 100%; flex-shrink: 0; aspect-ratio: 2244 / 701; }
  /* A row not yet open (stageGate.ts): dimmed and desaturated, still pressable
     so the toast can say what opens it. No lock art exists yet. */
  .rmrowclone.locked > :not(.locktip) { filter: grayscale(0.85) brightness(0.55); }
  .rmrowclone.locked .rmbattle { cursor: var(--cursor); }
  .rmrowclone.locked .rmbattle:hover { filter: grayscale(0.85) brightness(0.55); }
  /* the lock as tall as the drawn one was (58 % of the pill, the shape 91 %
     of its box): the painted lock is 65 % of its picture */
  .pilllock { position: relative; z-index: 1; height: 81%; width: auto; filter: drop-shadow(0 1px 2px #000); }
  /* the padlock where a pin's number would be: a zero box at its centre (ui/Padlock centres on it) */
  .lockat { position: absolute; left: 50%; top: 50%; width: 0; height: 0; z-index: 1; }
  /* a locked thing's tooltip: why, and what opens it - on hover, nothing to press */
  .locktip {
    position: absolute; z-index: 5; pointer-events: none; opacity: 0; transition: opacity 0.15s;
    display: flex; flex-direction: column; gap: 2px; padding: 6px 12px; border-radius: 6px; white-space: nowrap;
    font: 600 13px Manrope, sans-serif; color: #e9e3d4; text-transform: none; letter-spacing: 0;
    background: rgba(2, 10, 22, 0.96); border: 1px solid rgba(214, 176, 108, 0.6); box-shadow: 0 6px 16px rgba(0, 0, 0, 0.6);
  }
  .locktip b { font: 700 12px Cinzel, serif; letter-spacing: 0.08em; text-transform: uppercase; color: #d6b06c; }
  .rmrowclone .locktip { left: 50%; top: 6%; translate: -50% 0; }
  .rmrowclone.locked:hover .locktip, .pin.lock:hover .locktip, .rmdiff.locked:hover .locktip { opacity: 1; }
  .rmdiff.locked { cursor: var(--cursor); }
  .rmdiff.locked > span:not(.locktip) { opacity: 0.6; }
  .rmdiff.locked:hover > span:not(.locktip) { color: inherit; }
  /* over the pill's own span rule (.rmdiff span): the tooltip keeps the tooltip's type, anchored to the pill's right edge so it stays on screen */
  .rmdiff span.locktip {
    left: auto; right: 0; top: calc(100% + 6px); translate: none; text-align: left;
    font: 600 13px Manrope, sans-serif; color: #e9e3d4; text-transform: none; letter-spacing: 0; text-shadow: none;
  }
  .rmrowclone.hl:not(.locked) { filter: drop-shadow(0 0 10px rgba(111, 240, 222, 0.75)); }

  /* ---- the island behind the menu (PC layout, S1) ----------------------
     The map is drawn as tall as the region it shows needs to fill the height
     (Nelychbo's band is the lowest 43% of world-map-4096), bottom on the bottom
     edge, its `--focus` point in the middle of the space left of the menu
     (world/isleFrame.ts). Pins are fractions
     of the map, so they stay on their landmarks at any window size. */
  .isle { position: absolute; inset: 0; overflow: hidden; container-type: size; background: #04070c; }
  /* arriving from the camera's flight onto the island: the close-up fades in over it */
  .isle:not(.behind) { animation: islein 0.28s ease-out both; }
  @keyframes islein { from { opacity: 0; } }
  /* The map's own canvas is the picture (`over`): this is its shade and the pins, no
     image and no background of its own. brightness(0.82) of the image is 18% black. */
  .isle.over { background: none; animation: none; transition: opacity 0.28s ease-out; }
  .isle.over::before { content: ""; position: absolute; inset: 0; background: rgba(0, 0, 0, 0.18); pointer-events: none; }
  .isle.over .isleimg { filter: none; }
  /* not 0: a layer at 0 is not drawn until it shows, and that first draw was an 85 ms frame */
  .isle.over.arriving { opacity: 0.001; }
  /* The screen is built under the flight and on show when it lands. */
  .regionwrap.arriving { pointer-events: none; }
  .regionmenu { transition: opacity 0.28s ease-out; }
  .regionwrap.arriving .regionmenu { opacity: 0.001; }
  .isle::after { content: ""; position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(90deg, transparent 50%, rgba(0, 0, 0, 0.7) 68%), radial-gradient(ellipse 60% 70% at 32% 55%, transparent 50%, rgba(0, 0, 0, 0.55)); }
  /* its height and left: world/isleFrame.ts, the camera's own numbers */
  .isleimg { position: absolute; aspect-ratio: 4096 / 2284; background-size: 100% 100%; filter: brightness(0.82) saturate(0.9); }
  /* behind the team select: blurred and dimmed, the picked stage's pin lit */
  .isle.behind { position: fixed; z-index: 39; }
  .isle.behind .isleimg { filter: blur(3px) brightness(0.5) saturate(0.85); }
  .isleplq { position: absolute; translate: -50% -50%; pointer-events: none; white-space: nowrap; line-height: 1;
    font: 900 calc(var(--fs) * var(--mh)) Cinzel, Georgia, serif; color: #14100a; text-shadow: 0 0 0.18em #fbeecb; }
  .pin { position: absolute; transform: translate(-50%, -50%) scale(var(--k, 1)); padding: 0; border: 0; background: none; cursor: var(--cursor-pointer); z-index: 1;
    display: flex; flex-direction: column; align-items: center; }
  .pin .gem { position: relative; width: 58px; height: 58px; transform: rotate(45deg); overflow: hidden; display: grid; place-items: center;
    background: radial-gradient(circle, #0c1a22, #020507); border: 3px solid #c9d2dc; box-shadow: 0 0 0 2px #2a2f36, 0 0 0 4px #8d96a4, 0 6px 14px rgba(0, 0, 0, 0.8); }
  .pin .gem b { transform: rotate(-45deg); font: 800 24px Cinzel, serif; color: #eef1f6; }
  .pin .gem img { position: absolute; inset: -22%; width: 144%; height: 144%; transform: rotate(-45deg); object-fit: cover; filter: grayscale(0.7) brightness(0.55); }
  .pin .nm { margin-top: 12px; padding: 4px 18px; white-space: nowrap; background: url(/ui/nelychbo2/regionmenu-pill.png) center / 100% 100% no-repeat;
    /* its lossless WebP where the browser takes one (sheetFormat.ts uiPicture); the line above otherwise */
    background-image: image-set(url(/ui/nelychbo2/regionmenu-pill.webp) type("image/webp"), url(/ui/nelychbo2/regionmenu-pill.png) type("image/png"));
    font: 700 14px Cinzel, serif; color: #e8ecf2; text-shadow: 0 1px 2px #000; }
  .pin .ck { position: absolute; left: 50%; top: -26px; transform: translateX(-50%); white-space: nowrap; font: 800 12px Manrope, sans-serif; color: #6ff0de; text-shadow: 0 1px 3px #000; }
  .pin.done .gem { border-color: #6ff0de; box-shadow: 0 0 0 2px #0f3a36, 0 0 0 4px #3fb8aa, 0 0 18px rgba(63, 230, 210, 0.55); }
  .pin.cur .gem { width: 72px; height: 72px; border-color: #fff; background: radial-gradient(circle, #1b6f6a, #031615);
    box-shadow: 0 0 0 2px #0f3a36, 0 0 0 5px #6ff0de, 0 0 36px rgba(111, 240, 222, 0.9), 0 0 80px rgba(111, 240, 222, 0.35); }
  .pin.cur .nm { color: #fff; }
  .pin.lock { cursor: var(--cursor); }
  /* inside the diamond, turned back upright */
  .pin .gem .lockat { transform: rotate(-45deg); }
  .pin .locktip { left: 50%; bottom: calc(100% + 4px); translate: -50% 0; }
  .pin.lock .gem { border-color: #5b626d; background: #07090c; box-shadow: 0 0 0 2px #15181c, 0 0 0 4px #3a4049; }
  .pin.lock .gem b, .pin.lock .nm { color: #8a919c; }
  .pin.boss .gem { width: 92px; height: 92px; }
  .pin.hl .gem { box-shadow: 0 0 0 2px #0f3a36, 0 0 0 5px #6ff0de, 0 0 36px rgba(111, 240, 222, 0.9); }
  .pin.hl .nm { filter: drop-shadow(0 0 8px rgba(111, 240, 222, 0.8)); }
  /* screen-blended (not plain opaque) so each row's own black backing
     doesn't fully occlude the smoke canvas underneath — its silver/gold
     linework glows against the smoke instead of flatly covering it */
  .rmrowimg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; mix-blend-mode: screen; }
  /* new empty gem frame (2244×701, inner content ~x8-92% / y13-87%) — the
     stage content is laid out INSIDE it, clear of the frame + the mid-side/
     top/bottom jewels. Stage name top-left, 4 enemy squares below it, cost +
     Battle centred on the right. */
  .rmrowtitle {
    position: absolute; left: 9.5%; top: 16.5%; width: 48%;
    display: block;
    font-family: Cinzel, serif; font-weight: 800; color: #e3e7ee; font-size: 5cqw;
    text-shadow: 0 1px 4px #000; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  /* squares flush left (matching the frame's own inner left border, measured
     directly on row-frame.png at x≈50/1350=3.7%) and touching each other
     ("nalepeny"), bottom-aligned to the frame's own inner bottom border
     ("the gray line" — measured at y≈371/400=92.75%, i.e. bottom:7.25%) */
  .rmsquares { position: absolute; left: 7%; bottom: 15%; width: 46%; display: flex; gap: 0.8%; }
  .rmsquare { position: relative; flex: 1 1 0; aspect-ratio: 1; }
  .rmsqart {
    position: absolute; inset: 8%; width: 84%; height: 84%; object-fit: cover;
    border-radius: 3px;
  }
  .rmsqframe { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  /* cost = our own bolt icon + the number, centred in the right portion above
     the Battle button */
  .rmcost {
    position: absolute; left: 58%; width: 30%; top: 20%; height: 22%;
    display: flex; align-items: center; justify-content: center; gap: 1.5%;
    font-family: Cinzel, serif; font-weight: 800; color: #ffd982;
    text-shadow: 0 1px 3px #000; font-size: 5.4cqw;
  }
  .rmbolt { height: 90%; width: auto; object-fit: contain; }
  /* Battle button = the developer's 43be80fa gem pill image (only HERE, per
     his call), centred in the right portion below the cost */
  .rmbattle {
    position: absolute; left: 56.5%; width: 37%; top: 41%; height: 48%;
    padding: 0; background: transparent; border: none;
    cursor: var(--cursor-pointer); display: flex; align-items: center; justify-content: center;
  }
  .rmpillbg {
    position: absolute; inset: 0; width: 100%; height: 100%;
    object-fit: fill; pointer-events: none; z-index: 0;
  }
  /* plain text — no gold CSS glow (it bled around Drop Info's silver border
     when the modal floats over this scene) */
  .rmbattle span {
    position: relative; z-index: 1;
    font-family: Cinzel, serif; font-weight: 800; letter-spacing: 0.12em; color: #eef1f6;
    text-shadow: 0 1px 3px #000; font-size: 3.9cqw; text-transform: uppercase;
  }
  .rmbattle:hover { filter: brightness(1.25); }
  .rmbattle:hover span { color: #fff; }

  /* draggable scrollbar thumb, in the margin strip beside the row viewport */
  .rmscrollbar {
    position: absolute; width: 0.8%;
    background: rgba(255,255,255,0.08); border-radius: 999px;
  }
  .rmthumb {
    position: absolute; left: 0; width: 100%; border-radius: 999px;
    background: rgba(205,218,232,0.55); cursor: var(--cursor-pointer);
  }
  .rmthumb:hover, .rmthumb.dragging { background: rgba(205,218,232,0.85); }
  /* the game's own pointer (app.css), held as well as hovered: there is no
     gilded grab hand, and the system's would be the one native cursor left */
  .rmthumb.dragging { cursor: var(--cursor-pointer); }
  @media (max-width: 560px), (max-height: 520px) {
    .regionwrap { justify-content: center; padding: 2vh 2vw; }
    .regionmenu { width: min(420px, 96vw, calc(90vh * (2144 / 2880))); }
  }
  /* One square shrinks both corners, and the dev pills clear whatever it is. */
  @media (max-width: 560px), (max-height: 520px) {
    .energychip, .homebtn { --hud-inset: 12px; --hud-square: 46px; }
    .ebar { padding: 6px 13px 6px 17px; font-size: 14px; }
    .test3d { right: calc(12px + 46px + 8px); }
  }
  /* ---- the PC layout: the village HUD over the screen (PC_HUD) ----------
     The corner squares, the dev pills and the toasts sit under the HUD's top
     bar; the region menu below the squares, its island and the team select
     in the space right of the side menu. `--rm-w` is the menu's width, which
     the island's free space is measured from (world/isleFrame.ts has the same numbers). */
  .advwrap.pc {
    --rm-top: calc(var(--pc-top) + 18px + 64px + 14px);
    --rm-w: min(560px, calc((100vh - var(--rm-top) - 18px) * (1728 / 2304)));
  }
  .advwrap.pc .homebtn, .advwrap.pc .backbtn { top: calc(var(--pc-top) + var(--hud-inset)); }
  /* no house in the corner on PC (the VILLAGE button stands in for it): the
     back arrow takes the corner, the dev pills clear the one square */
  .advwrap.pc .backbtn { right: var(--hud-inset); }
  .advwrap.pc .test3d { margin-top: var(--pc-top); right: 18px; }
  .advwrap.pcback .test3d { right: calc(18px + 64px + 10px); }
  /* the Arena's back arrow beside the house off the PC layout: the dev pills clear both */
  /* an open Arena gate's panel stands where they hang */
  .advwrap.pc.arenapanel .test3d:not(.worldtest) { display: none; }
  .advwrap.withback .test3d { right: calc(var(--hud-inset, 18px) + 2 * var(--hud-square, 64px) + 20px); }
  .advwrap.pc .backbtn { background-color: transparent; background-image: var(--obsidian-fill) !important; box-shadow: inset 0 0 0 1px var(--obsidian-line), 0 6px 18px rgba(0, 0, 0, 0.5); }
  .advwrap.pc .backbtn:hover { filter: brightness(1.2); }
  .villagebtn {
    position: absolute; top: calc(var(--pc-top) + 18px); left: 18px; z-index: 4;
    display: flex; align-items: center; gap: 10px; height: 56px; padding: 0 22px 0 14px; box-sizing: border-box;
    border-radius: 0; border: 1px solid var(--obsidian-line); background: var(--obsidian-fill);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.5); cursor: var(--cursor-pointer);
    font: 700 18px Cinzel, serif; letter-spacing: 0.08em; text-transform: uppercase; color: var(--obsidian-ink);
    transition: border-color 0.12s, filter 0.12s, transform 0.18s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .villagebtn img { width: 34px; height: 34px; object-fit: contain; filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.8)); }
  /* a chevron pointing back, drawn as a box's two borders: no glyph, no emoji */
  .vbarrow { width: 10px; height: 10px; border-left: 3px solid #d6b06c; border-bottom: 3px solid #d6b06c; transform: rotate(45deg); margin: 0 2px 0 6px; }
  .villagebtn:hover { border-color: #ffe2a0; filter: brightness(1.1); transform: translateX(-2px); }
  /* the team select is a window with no backdrop here: the dev pills go, not stand behind it */
  .advwrap.pcprep .test3d { display: none; }
  /* the dev row: top-left of the free space, off the region menu's pills */
  /* the dev row: bottom-left, the quest panel has the space under VILLAGE */
  .advwrap.sharedmap .test3d.worldtest { left: auto !important; right: 18px !important; }
  .advwrap.pc .test3d.worldtest { top: auto; bottom: 18px; left: calc(var(--pc-left) + 18px); right: auto; margin-top: 0; }
  /* the quest panel: under VILLAGE, as narrow as keeps it left of the plaques (1366: 200 px, the plaques from 223 px) */
  .advquests { position: absolute; z-index: 4; left: 18px; top: calc(var(--pc-top) + 18px + 56px + 12px); width: clamp(200px, 14.6vw, 320px); }
  .advwrap.pc .toast { top: calc(var(--pc-top) + 70px); left: calc(var(--pc-left) + (100% - var(--pc-left)) / 2); }
  .advwrap.pc .regionwrap { padding: var(--rm-top) 3vw 18px; }
  .advwrap.pc .regionmenu { width: var(--rm-w); }
  /* The region menu on the PC kit, in reserve (featureFlags.ts): the same box and places (world/isleFrame.ts reads its width),
     the art's frame, rows, squares and pills as the kit's lines; its smoke stays. */
  .advwrap.pc.kitm .regionmenu { filter: none; }
  .advwrap.pc.kitm .rmframemask { inset: 7px; border-radius: 0; background: var(--ob-deep); }
  .advwrap.pc.kitm .rmtitle { font-weight: 700; font-size: 7.4cqw; color: var(--ob-title); text-shadow: 0 1px 3px #000; }
  .advwrap.pc.kitm .rmdropinfo, .advwrap.pc.kitm .rmdiff { top: 16.2%; height: 8.6%; border-radius: 0; background: var(--obsidian-fill); box-shadow: inset 0 0 0 1px var(--obsidian-line); }
  .advwrap.pc.kitm .rmdropinfo { left: 5%; width: 43.5%; }
  .advwrap.pc.kitm .rmdiff { left: 51.5%; width: 43.5%; }
  .advwrap.pc.kitm .rmdropinfo span, .advwrap.pc.kitm .rmdiff > span:not(.locktip) { font-size: max(13px, 3.8cqw); color: var(--obsidian-ink); text-shadow: none; }
  .advwrap.pc.kitm .rmdropinfo:hover, .advwrap.pc.kitm .rmdiff:not(.locked):hover { filter: brightness(1.2); }
  .advwrap.pc.kitm .rmrowclone { background: var(--ob-slot); box-shadow: inset 0 0 0 1px var(--ob-line2); }
  .advwrap.pc.kitm .rmrowclone.hl:not(.locked) { filter: none; box-shadow: inset 0 0 0 1px #ffe2a0; }
  .advwrap.pc.kitm .rmrowtitle { color: var(--ob-title); text-shadow: none; }
  .advwrap.pc.kitm .rmsquare { background: var(--ob-slot); box-shadow: inset 0 0 0 1px var(--ob-line2); }
  .advwrap.pc.kitm .rmsqart { border-radius: 0; }
  .advwrap.pc.kitm .rmcost { color: var(--ob-title); }
  .advwrap.pc.kitm .rmbattle { border-radius: 0; background: var(--obsidian-fill); box-shadow: inset 0 0 0 1px var(--obsidian-line); }
  .advwrap.pc.kitm .rmbattle span { color: var(--obsidian-ink); text-shadow: none; font-size: max(13px, 3.9cqw); }
  .advwrap.pc.kitm .rmscrollbar { border-radius: 0; background: rgba(0, 0, 0, 0.25); }
  .advwrap.pc.kitm .rmthumb { border-radius: 0; background: var(--ob-line2); }
  .advwrap.pc.kitm .rmthumb:hover, .advwrap.pc.kitm .rmthumb.dragging { background: var(--ob-title); }
  .advwrap.pc.kitm .locktip { border-radius: 0; background: var(--ob-tip); border-color: var(--ob-line2); color: var(--ob-ink); }
  .advwrap.pc.kitm .locktip b { font-size: 13px; color: var(--ob-head); }
  .advwrap.pc.kitm .toast { border-radius: 0; }
  /* A narrow PC window draws the island smaller (the side menu takes its
     share), so the pins are drawn smaller with it, or neighbours touch. */
  @media (max-width: 1599px) {
    .advwrap.pc .pin .gem { width: 44px; height: 44px; border-width: 2px; }
    .advwrap.pc .pin .gem b { font-size: 18px; }
    .advwrap.pc .pin.cur .gem { width: 54px; height: 54px; }
    .advwrap.pc .pin.boss .gem { width: 68px; height: 68px; }
    .advwrap.pc .pin .nm { margin-top: 8px; padding: 3px 12px; font-size: 12px; }
    .advwrap.pc .pin .ck { top: -20px; font-size: 11px; }
  }
  /* ---- the region's screen in the map's rectangle (world/isleFrame.ts regionBox) ------
     Its box and padding are inline; a pin is scaled whole, its text kept readable under
     that scale: the name and the tooltip never under what a window's small print keeps. */
  .regionwrap.inrect { inset: auto; box-sizing: border-box; }
  .prepbox { position: fixed; z-index: 3; }
  /* against the region's shade fading out under it: the picture stays as bright as it was */
  .prepbox .isle.over { animation: islein 0.2s ease-out both; }
  .advwrap.inbox .backbtn { --hud-inset: calc(18px * var(--box-k)); --hud-square: calc(64px * var(--box-k)); }
  .advwrap.inbox .test3d.worldtest { left: auto !important; right: 18px !important; }
  .advwrap.pc .isle.over .pin .nm { font-size: calc(max(12px, 14px * var(--k)) / var(--k)); }
  .advwrap.pc .isle.over .pin .ck { font-size: calc(max(11px, 12px * var(--k)) / var(--k)); }
  .advwrap.pc .isle.over .pin .locktip { font-size: calc(13px / var(--k)); }
  .advwrap.pc .isle.over .pin .locktip b { font-size: calc(12px / var(--k)); }
  /* the first pin stands near the box's left edge: its tooltip stays in the box */
  .isle.over .pin:first-of-type .locktip { left: 0; translate: -18% 0; }
  .dropbox { display: contents; }
  .dropbox.inrect { display: block; position: fixed; contain: layout paint; z-index: 5; pointer-events: none; }
  .dropbox.inrect > :global(*) { pointer-events: auto; }
  .prepdim { position: absolute; inset: 0; z-index: 39; background: rgba(2, 5, 10, 0.55); backdrop-filter: blur(4px); }
</style>
