<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { get } from "svelte/store";
  import {
    api,
    setSession,
    hasSession,
    clearSession,
    currentSession,
    type AccountView,
    type BattleState,
    type DungeonView,
    type SummonResultView,
    type QuestView,
    type AllQuestsView,
    type CatalogView,
    type DailyShelfView,
    type GuildView,
    type GuildConfigView,
    type GuildJoinPolicy,
    type GuildRole,
    type GuildJoinRequestView,
    type GuildInviteView,
    type GuildListItem,
    type WarReport,
    type FriendsView,
    type ArenaShopItem,
    type GuildRankRow,
    type PlayerRankRow,
    type GearSlot,
    type GearInstance,
    type ReplaySummary,
    type ReplayDetail,
    type ChatMessage,
    type PublicProfile,
    type CasualDifficultyView,
    type PvpConfigView,
    type RankedQueueView,
    type MinigameView,
    type MinigameAnswer,
    type CasualMatchView,
    type LiveMatchView,
    type ResumeView,
    type StatsView,
    ApiError,
    onBattleElsewhere,
  } from "./lib/api";
  import { play as playAudio, playMusic, stopMusic, dimMusic, currentMusic, equipCue } from "./lib/audio";
  import { playerAvatar } from "./lib/social/socialArt";
  import { switchToDev, backToPrevious, previousSession } from "./lib/social/devAccountSwitch";
  import { guildErrorText } from "./lib/social/guildErrors";
  import { migrateBestTimes } from "./lib/legacyBestTimes";
  import { seedOfficialCache, readOfficialScene } from "./lib/officialScene";
  import { readSpeed, writeSpeed } from "./lib/battleSpeed";
  import {
    idleSheetUrls, prefetchSprites, unitsFromState,
    PREFETCH_TIMEOUT_MS, MIN_LOADING_MS, type PreloadUnit,
  } from "./lib/spritePreload";
  // Every dev scene below is compiled out of a release build (lib/devScenes.ts):
  // each is a dynamic import() inside a DEV_SCENES block, because a static
  // import ships the module whether or not anything mounts it.
  import { DEV_SCENES } from "./lib/devScenes";
  // dev test scenes: open ?fliptest=1 (flip test), ?anim=1 (anim preview),
  // ?worldmap=1 (fog-of-war world map) or ?spritetest=1 (SW-camera 3v3
  // formation preview) directly
  let fliptest = $state(typeof location !== "undefined" && new URLSearchParams(location.search).has("fliptest") && DEV_SCENES);
  // ?screen=<tab> opens a window directly, same dev convention as the scenes
  // above. Used to reach the Sacrifice Hall before its village building
  // exists; harmless afterwards (it only ever sets an activeScreen the nav
  // could set anyway, and every server guard still applies).
  const screenParam = typeof location !== "undefined" ? new URLSearchParams(location.search).get("screen") : null;
  let animtest = $state(typeof location !== "undefined" && new URLSearchParams(location.search).has("anim") && DEV_SCENES);
  let worldmaptest = $state(typeof location !== "undefined" && new URLSearchParams(location.search).has("worldmap") && DEV_SCENES);
  let spritetest = $state(typeof location !== "undefined" && new URLSearchParams(location.search).has("spritetest") && DEV_SCENES);
  // ?spritelab=1 — Sprite Lab WITHOUT a session or the API server ("offline"):
  // the component's only prop is onClose, its layouts live in localStorage and
  // Test Live imports the engine client-side; its three server touches all
  // degrade on their own (sync-maps shows a message, the publish overwrite
  // check warns + proceeds, the publish itself is localStorage-first with a
  // best-effort server sync). The one thing it could never do offline was be
  // REACHED — the normal path runs through the village, which needs a login.
  let spritelabtest = $state(typeof location !== "undefined" && new URLSearchParams(location.search).has("spritelab") && DEV_SCENES);
  import Loading from "./lib/Loading.svelte";
  import LocationIntro from "./lib/LocationIntro.svelte";
  import { introSeen, locationIntroFor, markIntroSeen, preloadLettering, type LocationIntroInfo } from "./lib/locationIntro";
  import Battle, { type PvpResultPanel } from "./lib/Battle.svelte";
  import RankedPick from "./lib/arena/RankedPick.svelte";
  import { arenaReturn } from "./lib/arena/arenaReturn";
  import TrialPreview from "./lib/arena/TrialPreview.svelte";
  import OpponentAway from "./lib/arena/OpponentAway.svelte";
  import { tilePortraitUrl } from "./lib/bakedArt";
  import TurnClock from "./lib/arena/TurnClock.svelte";
  import Summon from "./lib/Summon.svelte";
  import Adventure from "./lib/Adventure.svelte";
  import Heroes from "./lib/equipment/Heroes.svelte";
  import Equipment from "./lib/equipment/Equipment.svelte";
  import Shop from "./lib/shop/Shop.svelte";
  import type { ShopTab } from "./lib/shop/shopLayout";
  import Sacrifice from "./lib/sacrifice/Sacrifice.svelte";
  import Upgrade from "./lib/upgrade/Upgrade.svelte";
  import Quests from "./lib/quests/Quests.svelte";
  import Ranking from "./lib/social/Ranking.svelte";
  import { createBusyGate } from "./lib/ui/busyGate";
  import Guild from "./lib/social/Guild.svelte";
  import GuildDetail from "./lib/social/GuildDetail.svelte";
  import PcGuild from "./lib/social/PcGuild.svelte";
  import PcGuildHall from "./lib/social/PcGuildHall.svelte";
  import { liveResultPanel, pickLeftPanel } from "./lib/arena/matchPanel";
  import MatchResult from "./lib/arena/MatchResult.svelte";
  import { shieldCanvas } from "./lib/shieldCanvas";
  import Friends from "./lib/social/Friends.svelte";
  import { mergeDmTabs, stepDm, focusDm, dmBadge, type DmTab } from "./lib/chat/dmTabs";
  import Event from "./lib/social/Event.svelte";
  import { eventNews, eventSeenHere, hideAlerts, listIsStale, markEventSeen } from "./lib/alerts";
  import { CUT_SHORT_LINES, sentBack } from "./lib/tutorial/cutShort";
  import Profile from "./lib/social/Profile.svelte";
  import Settings from "./lib/social/Settings.svelte";
  import ItemInfoHost from "./lib/ItemInfoHost.svelte";
  // (An older, unrelated DOM Settings.svelte — an in-battle modal — was
  // deleted as dead code: its own showSettings flag could never become true,
  // since neither World's nor Battle's onSettings callback prop was ever
  // invoked anywhere. The in-battle gear button opens CombatHudScene's own
  // internal Pause window; social/Settings.svelte above is the village one.)
  // (The old DOM Profile.svelte was deleted; social/Profile.svelte is the one.)
  import World from "./lib/World.svelte";
  import ErrorToast from "./lib/ErrorToast.svelte";
  import { playerError, playerErrorText, type PlayerNotice } from "./lib/playerError";
  import { energyLock, dungeonEnergyCost } from "./lib/energyLock";
  import { redeemErrorMessage, redeemSuccessMessage } from "./lib/redeemMessages";
  import { scheduleWindowPreload } from "./lib/windowPreload";
  import Landing from "./lib/Landing.svelte";
  import { backCloses } from "./lib/landing/playWindows";
  import NameEntry, { nameErrorText, type NameLook } from "./lib/NameEntry.svelte";
  import Window from "./lib/Window.svelte";
  import TutorialCoach from "./lib/tutorial/TutorialCoach.svelte";
  import Dialogue from "./lib/Dialogue.svelte";
  import { lossTipLines, showLossTip } from "./lib/tutorial/lossTip";
  import { ARENA_LOCKED_MESSAGE, isArenaOpen } from "../../src/game/arenaGate";
  import { villageTargets } from "./lib/tutorial/villageTargets";
  import { skippedOnPc } from "./lib/tutorial/pcSkip";
  import { tutorialBattleHold } from "./lib/tutorial/battleHold";
  import { prepPlaceOf, type AdventureResume } from "./lib/prepPlace";
  import { QUEST_VISIT_PLACES } from "../../src/game/quest";
  import { battleTitle, isChapterBossDungeon, sceneRegionOf } from "../../src/game/regionStages";
  import { hotkeyAction, heldKey, keyName } from "./lib/hotkeys";
  import { pcLayoutActive, pcLayout, pcHudBeside, pcPickArea } from "./lib/pcLayout";
  import PcHud from "./lib/PcHud.svelte";
  import { mapApi, mapInVillage, mapFlying, villageHold, MAP_FLY_MS } from "./lib/world/sharedMap";
  import { afterFight, battleInViewport, battlePortBox, confirmLeave, leaveKind, PORT_FADE_MS } from "./lib/combat/battlePort";
  import BattleLeaveDialog from "./lib/combat/BattleLeaveDialog.svelte";
  import PcHeroes from "./lib/equipment/PcHeroes.svelte";
  import PcUpgrade from "./lib/upgrade/PcUpgrade.svelte";
  import { mirrorBlessingEvents } from "./lib/combat/pcBattle";
  import { paceAutoStep } from "./lib/combat/autoPace";
  import { finishSplash, splashPresent, splashStage } from "./lib/boot/bootSplash";

  type Phase = "loading" | "landing" | "name" | "home" | "battle";
  // Top-level village hubs (each opens its OWN window). Tower/Arena/Replays live
  // inside Adventure; Heroes/Gear inside Character.
  type Tab =
    | "dungeons" | "character" | "shop" | "event"
    | "summon" | "quests" | "guild" | "friends" | "ranking" | "profile" | "settings"
    | "sacrifice" | "upgrade";

  const SCREEN_TITLES: Record<Tab, string> = {
    dungeons: "Adventure", character: "Equipment", shop: "Shop", event: "Event",
    summon: "Summon", quests: "Quests", guild: "Guild", friends: "Friends", ranking: "Ranking",
    profile: "Profile", settings: "Settings", sacrifice: "Sacrifice Hall", upgrade: "Upgrade",
  };
  let activeScreen = $state<Tab | null>((screenParam as Tab | null) ?? null);
  /**
   * Which of the two character screens is up, and on whom.
   *
   * They were one Phaser.Game switching scenes, and a flag kept that game
   * mounted forever because re-booting it — a WebGL context plus ~55 image
   * decodes — was the "not instant, takes a moment" the developer flagged.
   * Both halves are DOM since 2026-09-18, so there is nothing left to re-boot
   * and nothing to keep mounted; only the selected hero still has to travel
   * between them.
   */
  let characterView = $state<"heroes" | "equipment">("heroes");
  let characterIndex = $state(0);
  $effect(() => {
    // Leaving the pair puts it back on HEROES — to the player the two are one
    // screen, entered from the village at its own front door.
    if (activeScreen !== "character") characterView = "heroes";
  });

  let phase = $state<Phase>("loading");
  let loadingMsg = $state("Loading game…");
  /**
   * 0..1 while the pre-battle sprite prefetch is running, else null (the
   * loading screen falls back to its indeterminate sweep — see Loading.svelte).
   * Reset to null by every entry point that owns the loading screen, so a
   * finished battle's leftover 1.0 can never be shown by an unrelated later
   * "loading" phase (e.g. the initial boot).
   */
  let loadingProgress = $state<number | null>(null);
  /** One entry into a fight is ONE fill of the loading ring, across both of
   *  its screens: the sprite prefetch takes the first PREFETCH_SHARE, the
   *  scene's own warm-up the rest. The value only ever grows within an entry,
   *  so the second screen picks up where the first left off. */
  const PREFETCH_SHARE = 0.3;
  /** The same for entering the game, in the stages a cold boot was measured
   *  to spend its time in (2026-10-03): the account and dungeon list, then the
   *  game engine's own module (6.5 MB, the longest wait, and it cannot report
   *  bytes), then the village's files, then its first frame. */
  const BOOT_DATA_SHARE = 0.2;
  const BOOT_ENGINE_END = 0.65;
  const BOOT_VILLAGE_END = 0.97;
  const grow = (p: number) => (loadingProgress = Math.max(loadingProgress ?? 0, Math.min(1, p)));
  /** Where the stage the load is in now ends: the ring creeps toward it while
   *  the stage reports nothing, never past it (loadingRing.ts). */
  let loadingCeiling = $state<number | null>(null);

  /* ── pre-battle warm-up ───────────────────────────────────────────────────
     The loading screen used to end the moment the SERVER answered, but the
     sprite scene only starts working then: Phaser boots (~1s) and the wave's
     sheets are fetched, decoded and uploaded (~2s) with the battle already on
     screen — so the fight opened on an empty arena with nothing but HP/ATB
     bars for ~3s (measured).

     This keeps that same loading screen up until the scene reports its units
     are genuinely drawn. It has to be an OVERLAY, not `phase = "loading"`:
     the scene can only report once it exists, and it only exists once
     <Battle> is mounted, which needs phase === "battle" — holding the phase
     would deadlock. So the phase flips as before and the loader is layered
     over it, which is also what the player should see: one loading screen,
     ending when the scene does. */
  let battleWarming = $state(false);
  /** The Adventure world map is still booting (Adventure.svelte's own cover).
   *  The tutorial says nothing until it is up — the knight's greeting belongs
   *  on the map, and a pointer at a plaque under a loading cover points at
   *  nothing the player can press. */
  let advMapLoading = $state(false);
  /** The map's loading cover has come up and gone since Adventure opened: its
   *  music may start (the developer, 2026-10-12 - never under the cover). */
  let advMapShown = $state(false);
  $effect(() => { if (activeScreen !== "dungeons") advMapShown = false; });
  /**
   * The village is still coming up, and the loading screen stays over it.
   *
   * `phase = "home"` used to be set the moment the SERVER answered, which is
   * about a second before Phaser has drawn the island: entering the game — and
   * a brand-new account finishing its name — landed on a half-built village
   * with the water and clouds popping in underneath. Worse for a new account,
   * because the tutorial's first line opened over that.
   *
   * Same shape as `battleWarming` right above, and for the same reason it is
   * an OVERLAY rather than `phase = "loading"`: the scene only exists once
   * <World> is mounted, which needs phase === "home", so holding the phase
   * would deadlock.
   */
  let villageWarming = $state(false);
  let villageWarmTimer: ReturnType<typeof setTimeout> | null = null;
  /** The ceiling, for the same reason the battle warm-up has one: a stalled
   *  scene must not cost the player the game. Generous against a ~1s real
   *  path — this ends the WAIT, and the village draws whenever it draws. */
  const VILLAGE_WARM_MS = 8000;
  function startVillageWarm() {
    grow(BOOT_DATA_SHARE);
    if ((loadingCeiling ?? 0) < BOOT_ENGINE_END) loadingCeiling = BOOT_ENGINE_END;
    villageWarming = true;
    villageWarmDone = false;
    if (villageWarmTimer) clearTimeout(villageWarmTimer);
    villageWarmTimer = setTimeout(() => {
      if (!villageWarming) return;
      console.error("[village] never reported ready — showing it anyway.");
      villageDrawn = true;
      endVillageWarm();
    }, VILLAGE_WARM_MS);
  }
  /** The village is drawn (or the ceiling passed): the cover runs to 100% and
   *  fades (Loading's `done`), and villageWarming ends when it has gone. */
  let villageWarmDone = $state(false);
  function endVillageWarm() {
    if (villageWarmTimer) { clearTimeout(villageWarmTimer); villageWarmTimer = null; }
    if (villageWarming) villageWarmDone = true;
    // a resumed session's boot: index.html's splash covered the way here and ends with this cover
    finishSplash();
  }
  function villageWarmFinished() {
    villageWarmDone = false;
    villageWarming = false;
  }
  /**
   * The village has been drawn since <World> last mounted - or the warm-up gave
   * up waiting for it. Its music waits for this AND for the cover to be gone
   * (the developer, 2026-10-12): coming back from a fight there is no cover, and
   * the track used to start over a village still popping in.
   */
  let villageDrawn = $state(false);
  function villageReady() {
    villageDrawn = true;
    endVillageWarm();
  }
  let warmTimer: ReturnType<typeof setTimeout> | null = null;
  /** Hard ceiling. A plain setTimeout ON PURPOSE — the failure this guards
   *  against (a stalled scene) can also be a stalled render loop, which is
   *  exactly what would keep a requestAnimationFrame-based timer from ever
   *  firing. 6s against a ~2.9s measured real path.
   *
   *  WHAT IT DOES NOT DO ANY MORE: end the warm-up. It used to just set
   *  `battleWarming = false`, so on any load slower than 6s the player was
   *  shown the scene mid-build — units missing, others standing wherever they
   *  were before the layout pass. That is the thing the loading screen exists
   *  to prevent, and a timer is not evidence the scene is ready. The only
   *  thing that ends the warm-up now is the scene saying so (endWarm, via
   *  onSpritesReady). The ceiling turns the screen into a REPORT instead. */
  const WARM_TIMEOUT_MS = 6000;
  /**
   * THE HARD LIMIT, and the only way out of a wait that has none of its own.
   *
   * Phaser's `loader.timeout` defaults to 0 and this game never sets it (no
   * `loader:` block in BattleSpriteScene.svelte's game config), and the scene
   * only ever marks a sheet failed from inside the loader's own COMPLETE
   * handler. So a request that neither finishes nor errors — a hung socket, a
   * proxy that accepts and never answers — fires nothing at all: the key never
   * reaches `ready` or `failed`, `_notDrawn()` keeps returning it, and with the
   * ceiling no longer revealing anything the player would wait for ever.
   *
   * 20s: comfortably past the ~2.9s measured real path and past the 6s
   * ceiling, long enough that a genuinely slow link finishes on its own rather
   * than being offered a broken-looking fight it did not need.
   *
   * It offers a BUTTON. Nothing here reveals the scene on its own — a
   * half-built fight is the player's decision, which is the whole point of the
   * change above.
   */
  const WARM_STUCK_MS = 20000;
  /** True once the ceiling has passed with the scene still not drawn. Changes
   *  what the loading screen says; never what it covers. */
  let warmOverdue = $state(false);
  /** True once the hard limit has passed: the way out is offered, not taken. */
  let warmStuck = $state(false);
  let stuckTimer: ReturnType<typeof setTimeout> | null = null;
  /** The scene's own latest answer to "what are you still waiting for", pushed
   *  up on every pass that is not ready yet (BattleSpriteScene's _notDrawn). */
  let warmPending = $state<{ id: string; char: string; why: string }[]>([]);
  /* The bar only ever moves FORWARD. Phaser reports progress per loader BATCH
     and wave 1 can genuinely take two (measured: 33→100, then 0→100 again),
     which would otherwise visibly snap back to empty halfway through. */
  function beginWarm(msg: string) {
    battleStartPlayed = false;
    locIntro = null;
    locIntroHolding = false;
    loadingMsg = msg;
    // The prefetch's share is done by now (the server has answered): the
    // ring carries on from there rather than going back to a spinner.
    grow(PREFETCH_SHARE);
    loadingCeiling = 1;
    battleWarming = true;
    warmDone = false;
    warmOverdue = false;
    warmStuck = false;
    warmPending = [];
    if (warmTimer) clearTimeout(warmTimer);
    if (stuckTimer) clearTimeout(stuckTimer);
    stuckTimer = setTimeout(() => { stuckTimer = null; warmStuck = true; }, WARM_STUCK_MS);
    warmTimer = setTimeout(() => {
      warmTimer = null;
      warmOverdue = true;
      // Named, because "the battle took a while to open" is unactionable and
      // this is the one moment the answer is known.
      console.warn(
        `[battle] still not drawn after ${WARM_TIMEOUT_MS}ms — waiting on: ` +
          (warmPending.length
            ? warmPending.map((u) => `${u.char || u.id} (${u.why})`).join(", ")
            : "the scene has not reported yet"),
      );
    }, WARM_TIMEOUT_MS);
  }
  /** `battle.start` has sounded for this battle. Once per battle, at the first
   *  moment the scene is fully drawn and the loading screen goes - or, for a
   *  region fight, with its LocationIntro, the moment the title is put on the
   *  page (its `onShow`): played here it came ~0.5 s before the title. */
  let battleStartPlayed = true;
  /** A region fight's opening title (LocationIntro), shown once the loading
   *  screen goes; null for the Tower and PvP, which have no region. */
  let locIntro = $state<LocationIntroInfo | null>(null);
  /** This location's card was shown to this account before: the short one. */
  let locIntroShort = $state(false);
  /** True while that title still holds the battle's first turn (startHeld). */
  let locIntroHolding = $state(false);
  /** The scene is drawn: the loading screen runs its line to 100% and fades
   *  (Loading's `done`). The battle stays held under it until warmFinished. */
  let warmDone = $state(false);
  function endWarm() {
    if (warmTimer) { clearTimeout(warmTimer); warmTimer = null; }
    if (stuckTimer) { clearTimeout(stuckTimer); stuckTimer = null; }
    warmOverdue = false;
    warmStuck = false;
    warmPending = [];
    warmDone = true;
  }
  /** The loading screen is gone (the developer, 2026-10-12: at 100%, and only
   *  then the location title and its sound - they used to start under it). */
  function warmFinished() {
    tellLoaded();
    if (!battleStartPlayed) {
      battleStartPlayed = true;
      locIntro = locationIntroFor(pvpMode ? null : battleOfficial);
      locIntroShort = !!(locIntro && account && introSeen(account.id, locIntro.key));
      locIntroHolding = !!locIntro;
      if (!locIntro) playAudio("battle.start");
    }
    warmDone = false;
    battleWarming = false;
  }
  /**
   * The player took the way out. Reveals the scene in whatever state it is in
   * — which is exactly what the ceiling used to do behind their back — and
   * says on the way past what was still missing, so a stuck sheet leaves a
   * trace rather than just a strange-looking fight.
   */
  function continueAnyway() {
    console.warn(
      `[battle] revealed by the player after ${WARM_STUCK_MS}ms — still missing: ` +
        (warmPending.length
          ? warmPending.map((u) => `${u.char || u.id} (${u.why})`).join(", ")
          : "nothing the scene reported"),
    );
    endWarm();
  }
  /**
   * A live match's screen has built the fight (or the player went in without
   * it): the server stops waiting for this screen (pvp-live.ts loaded,
   * loadGraceMs) - before this, no turn of ours is taken by the AI inside its
   * grace. Once per match; a failure is harmless (the grace simply runs out).
   */
  let loadedSentFor: string | null = null;
  function tellLoaded() {
    if (pvpMode !== "ranked" || !pvpMatchId || loadedSentFor === pvpMatchId) return;
    loadedSentFor = pvpMatchId;
    void api.rankedLoaded(pvpMatchId).catch(() => {});
  }
  /**
   * A live match's cover is bounded by the SERVER's clock, not by the player's
   * patience: when it is our turn and less than
   * LIVE_REVEAL_LEFT_MS of it is left, the fight is shown as it is - a fighter
   * whose sheet is still on its way can be pressed already (its slot is the
   * target) and appears when the sheet lands. Better than a turn the AI plays.
   */
  const LIVE_REVEAL_LEFT_MS = 8000;
  $effect(() => {
    if (!battleWarming || warmDone || pvpMode !== "ranked" || !turnClock?.yourTurn) return;
    const left = turnClock.endsInMs - (performance.now() - turnClock.at);
    const t = setTimeout(() => {
      console.warn("[battle] revealed by the turn clock: the server's deadline for this turn is close");
      endWarm();
    }, Math.max(0, left - LIVE_REVEAL_LEFT_MS));
    return () => clearTimeout(t);
  });
  /** What the loading screen says once the ceiling has passed: the same screen,
   *  now telling the player what it is waiting for rather than pretending. */
  const warmMessage = $derived(
    !warmOverdue
      ? loadingMsg
      : warmPending.length
        ? `Still loading ${warmPending.length} of the fighters…`
        : "Still loading…",
  );
  let error = $state<PlayerNotice | null>(null);

  let dungeons = $state<DungeonView[]>([]);
  let account = $state<AccountView | null>(null);

  let battleId = $state<string | null>(null);
  let battle = $state<BattleState | null>(null);
  let battleArea = $state(1); // map number for the in-battle "area-stage" label
  let battleName = $state(""); // victory-screen title (dungeon / tower floor)
  let battleDungeonId = $state<string | null>(null); // null = a Tower battle
  let battleDifficulty = $state<"normal" | "hard">("normal");
  let battleOfficial = $state<{ region: string; location: number } | null>(null); // Sprite Lab scene lookup
  let battleIsland = $state<string | null>(null); // the region menu this fight was started from (prepPlace.ts)
  /** The fight on screen was come back to (resumeFight), not started here: Battle opens on its state, no replay. */
  let battleResumed = $state(false);
  /**
   * A team select to reopen: set when the server refuses a START BATTLE, so
   * the player lands back on it with their team instead of on the world map
   * (prepPlace.ts). Adventure calls `done` once it has opened there.
   */
  let advResume = $state<AdventureResume | null>(null);
  let busy = $state(false);

  // In-battle autoplay: the AI takes the player's turns, advanced live by the
  // client at the chosen speed. `autoLooping` guards against a second loop.
  let autoOn = $state(false);
  // One speed per kind of fight (battleSpeed.ts): the Arena's starts at 2x, a dungeon's at 1x.
  // `speed`, the one in force, is derived below pvpMode.
  let speedPve = $state(readSpeed("pve"));
  let speedPvp = $state(readSpeed("pvp"));
  let autoLooping = false;
  const DELAYS: Record<number, number> = { 1: 900, 2: 450, 3: 150 };

  let tab = $state<Tab>("dungeons");
  let quests = $state<AllQuestsView>({ daily: [], weekly: [], monthly: [] });
  let catalog = $state<CatalogView | null>(null);
  /** The Daily Shop's shelf: the server's, one per account and UTC day. */
  let dailyShelf = $state<DailyShelfView | null>(null);
  let lastPull = $state<SummonResultView | null>(null);
  let lastBatch = $state<{ batchId: string; pulls: SummonResultView[] } | null>(null);
  /** This session's pulls, newest first - the PC Summon window's "Last summons" (the server keeps no list). */
  let recentPulls = $state<SummonResultView[]>([]);
  const RECENT_PULLS_KEPT = 10;
  let actionBusy = $state(false);
  /**
   * Sign out and go back to the landing page.
   *
   * The server call comes FIRST and its failure is swallowed: whatever happens
   * to it, this device must end up signed out, and a session token left behind
   * on a server we could not reach is a smaller problem than a client that
   * refuses to let go of one.
   *
   * Every account is a guest of its browser, so signing out leaves it for good:
   * Settings asks the player first (SIGN_OUT_CONFIRM in settingsLayout.ts).
   */
  async function signOut() {
    try { await api.logout(); } catch { /* sign out locally regardless */ }
    clearSession();
    account = null as unknown as AccountView;
    activeScreen = null;
    stats = await api.stats().catch(() => null);
    phase = "landing";
  }

  /**
   * Delete this account, for good. Two calls behind one prop because the scene
   * needs both and they are the same conversation:
   *  - `null`   -> ask the server which phrase the player has to type back
   *  - a string -> send it, and on success end up exactly where signing out ends
   *
   * The refusals (e.g. an open report) come back as
   * an `ApiError` carrying the server's own message; handing that message
   * straight to the scene is the point, since each one names what the player
   * has to do first. Nothing is cleared locally on a failure — the account is
   * still there.
   */
  async function deleteMyAccount(confirm: string | null) {
    if (confirm === null) {
      try {
        return await api.deleteAccountPhrase();
      } catch (e) {
        return { error: playerErrorText(e, "Could not load the confirmation.") };
      }
    }
    try {
      await api.deleteAccount(confirm);
    } catch (e) {
      return { error: playerErrorText(e, "Could not delete the account.") };
    }
    // Deliberately no api.logout() first: the account and every session on it
    // are already gone server-side, so there is nothing left to revoke.
    clearSession();
    account = null as unknown as AccountView;
    activeScreen = null;
    stats = await api.stats().catch(() => null);
    phase = "landing";
    return { ok: true };
  }

  /**
   * Settings' DEV row (DEV_TOOLS servers only). A full reload after the swap,
   * not enterGame(): nothing of the account being left may survive into the
   * next one, and a fresh boot is the one path that guarantees it.
   */
  async function devLogin() {
    try {
      await switchToDev({
        storage: localStorage, current: currentSession(), currentAccountId: account?.id ?? null,
        login: api.devLogin, setSession,
      });
      location.reload();
    } catch (e) {
      error = playerError(e);
    }
  }
  function devBack() {
    if (backToPrevious(localStorage, setSession)) location.reload();
  }

  /**
   * The village polls every 4s and both polls used to swallow every failure.
   * A rate limit therefore looked like nothing at all: energy, gold and chat
   * simply stopped moving, with no message and nothing to do about it. That is
   * a worse experience than an error, because a frozen screen reads as a broken
   * game rather than as a wait.
   *
   * The limit is keyed on the CLIENT ADDRESS, not the account, so hitting it
   * usually means several people share one connection — a phone network, an
   * office, a household — rather than that this player did anything. The
   * wording says that, and says the wait is temporary, because both are true
   * and the player can neither fix it nor needs to.
   *
   * Tracked per poll rather than as one flag: the two run independently, and a
   * single boolean would be set by one and cleared by the other depending on
   * which finished last.
   */
  let accountPollThrottled = $state(false);
  let chatPollThrottled = $state(false);
  const pollThrottled = $derived(accountPollThrottled || chatPollThrottled);

  /** True if this failure was the rate limiter rather than something real. */
  const isThrottle = (e: unknown) => e instanceof ApiError && e.code === "RATE_LIMITED";

  /** Light account refresh (so what changed on the server shows up in the village). */
  async function refreshAccount() {
    try {
      account = await api.account();
      accountPollThrottled = false;
    } catch (e) {
      if (isThrottle(e)) accountPollThrottled = true;
      // Anything else stays best-effort: a one-off network blip during a
      // background refresh is not worth a banner.
    }
  }

  // landing + auth
  let stats = $state<StatsView | null>(null);
  let authBusy = $state(false);
  let nameBusy = $state(false);
  let nameError = $state<string | null>(null);
  /** The name window's look (NameEntry.svelte's NameLook): graphite, the
   *  landing's own black and silver, picked of three previews - swapping is
   *  this one word. */
  const NAME_LOOK: NameLook = "graphite";
  // (authError removed — landing/auth errors now surface via the global `error` banner)

  // tutorial reward toast
  let tutorialReward = $state<{ gold: number; scrolls: number; energy: number } | null>(null);
  // The ring the tutorial's chest step hands over, with the fight it was handed
  // over in: the reward panel shows it among that fight's drops (it is not a
  // drop of the run itself, so the run's rewards never list it).
  let tutorialGearDrop = $state<{ battleId: string | null; gear: GearInstance } | null>(null);

  // social + pvp
  let myGuild = $state<GuildView | null>(null);
  let guildList = $state<GuildListItem[]>([]);
  // What founding a guild costs — fetched with the guild screen, never guessed
  // here, so the button shows the same number the server charges.
  let guildConfig = $state<GuildConfigView | null>(null);
  // This player's own join requests (server-held), with when each was sent.
  // Drives the browse row's age line and its CANCEL; refreshed with
  // everything else after any guild action.
  let pendingRequests = $state<GuildJoinRequestView[]>([]);
  /** Invitations waiting for this player (shown first in Browse guilds). */
  let guildInvites = $state<GuildInviteView[]>([]);
  let lastWar = $state<WarReport | null>(null);
  let friendsData = $state<FriendsView | null>(null);
  let arenaShop = $state<ArenaShopItem[]>([]);
  let rankGuilds = $state<GuildRankRow[]>([]);
  let rankPlayers = $state<PlayerRankRow[]>([]);

  // --- PvP arena modes: casual (vs NPC) + ranked (live realtime queue) -------
  // A PvP battle reuses the SAME <Battle> component as PvE — only the submit
  // target, the skill-check hook and the result panel differ.
  let pvpConfig = $state<PvpConfigView | null>(null);
  let casualDiffs = $state<CasualDifficultyView[]>([]);
  let rankedQueue = $state<RankedQueueView | null>(null);
  /** performance.now() when `rankedQueue` arrived: the Event window counts a search on from it. */
  let rankedQueueAt = $state(0);
  /** The match on screen is the launch event's (trial.ts): leaving its result goes back to the Event window. */
  let pvpTrial = false;
  let pvpError = $state("");
  /** Which mode the battle on screen belongs to (null = a PvE battle). */
  let pvpMode = $state<"casual" | "ranked" | null>(null);
  /** The battle speed in force: the Arena's own in every PvP mode, else the dungeons'. */
  const speed = $derived(pvpMode ? speedPvp : speedPve);
  /** The map the server drew for the PvP match on screen (arenaMap.ts); null = the default formation. */
  let pvpArenaScene = $state<string | null>(null);
  let pvpMatchId = $state<string | null>(null);
  /** For ranked: which engine side we are, so the arena can be mirrored. */
  let pvpSide = $state<"ally" | "enemy">("ally");
  let pvpPanel = $state<PvpResultPanel | null>(null);
  /** A ranked match still in its pick (the server's view, and when it arrived). */
  let rankedPick = $state<{ view: import("./lib/api").LiveMatchView; at: number } | null>(null);
  /** A match won before its battle began - the opponent left the pick (matchPanel.ts). */
  let pickResult = $state<PvpResultPanel | null>(null);
  /** The ranked turn clock over the battle: the server's numbers, and when they arrived. */
  let turnClock = $state<{ yourTurn: boolean; endsInMs: number; at: number; opponentAway: boolean; opponentLoading?: boolean } | null>(null);
  /** A live match's opponent gone (a reload, a lost connection): the server's countdown to their forfeit. */
  let foeAway = $state<{ forfeitInMs: number; at: number; missed: number; maxMissed: number } | null>(null);
  /** Who the PvP fight on screen is against, as the server names them (the PC battle HUD's strip). */
  let pvpFoe = $state<{ id: string; name: string; rating: number | null; avatarUrl: string | null } | null>(null);
  let rankedTimer: ReturnType<typeof setTimeout> | null = null;

  // 2026-08-29 warmUp fix: pure pass-through to <Battle>'s own
  // futureWaveHeroIds prop, straight from the dungeon's OWN already-fetched
  // metadata (see DungeonView.laterWaveHeroIds' own doc comment). Gated on
  // `!pvpMode` — NOT just on battleDungeonId being set, since
  // casualStart()/applyRanked() never reset battleDungeonId at all; without
  // this guard, a player who fights a PvE dungeon and then queues PvP
  // without another PvE run in between would carry that stale dungeon's
  // future-wave ids into the PvP match (harmless — a few wasted sheet
  // fetches for monsters that can never appear there — but wrong). Tower
  // (battleDungeonId null) already falls through to [] on its own.
  const futureWaveHeroIds = $derived(
    !pvpMode && battleDungeonId ? (dungeons.find((d) => d.id === battleDungeonId)?.laterWaveHeroIds ?? []) : [],
  );

  /**
   * Another player's profile, when you tapped their row in Ranking. Null = the
   * Profile screen shows YOUR OWN. This is the entry point that makes the
   * report button reachable (you can only report someone else).
   */
  let viewingPlayer = $state<PublicProfile | null>(null);
  /**
   * The window that profile was opened from, where its back arrow returns:
   * the Ranking, or a guild's roster (the guild window stays as it was under
   * it). Its house always goes to the village (the developer, 2026-10-11).
   */
  let profileFrom = $state<"ranking" | "guild" | null>(null);
  async function openPlayerProfile(accountId: string) {
    if (!account || accountId === account.accountId) return; // your own row -> nothing to report
    try {
      viewingPlayer = await api.player(accountId);
      profileFrom = activeScreen === "guild" ? "guild" : "ranking";
      activeScreen = "profile";
    } catch (e) {
      error = playerError(e);
    }
  }
  function backFromProfile() {
    viewingPlayer = null;
    activeScreen = profileFrom ?? "ranking";
    profileFrom = null;
  }

  // replays + quickplay
  let replayList = $state<ReplaySummary[]>([]);
  let replayDetail = $state<ReplayDetail | null>(null);
  let lastQuick = $state<string | null>(null);

  // chat (polled while on the home/village screen) — village (global) or guild
  let chatMessages = $state<ChatMessage[]>([]);
  let chatBusy = $state(false);
  let chatError = $state<string | null>(null);
  let chatChannel = $state<"village" | "guild" | "dm">("village");
  /** Same cap the server keeps, so trimming locally lands on the same messages. */
  const CHAT_MAX = 80;
  /**
   * A revision no channel can have: they start at 0 and only go up. Sending it
   * is how a first load asks for the whole buffer without a second request, and
   * without a "first time?" branch that would then be the only place `full` is
   * handled — the point is that `full` is ordinary and can arrive at any poll.
   */
  const CHAT_NO_REV = -1;
  /**
   * Where this client is in each channel, kept PER CHANNEL rather than as one
   * shared pair. A single cursor would be asked against whichever channel
   * happened to be open, which is exactly how a delta protocol loses messages;
   * keeping both also means coming back to a channel costs only what arrived
   * while it was closed, instead of the whole buffer again.
   */
  const chatSeen: Record<string, { since: number; rev: number; messages: ChatMessage[] }> = {};

  /**
   * Poll the open channel.
   *
   * The server answers with a delta, or with `full` whenever it cannot prove
   * this client's position is still covered — a message was deleted, the world
   * was reset, or this client has been away longer than the 80-message buffer.
   * Both outcomes are normal and both are handled on every poll.
   */
  async function loadChat() {
    if (chatChannel === "dm") return loadDm();
    const ch = chatChannel;
    const seen = chatSeen[ch] ?? { since: 0, rev: CHAT_NO_REV, messages: [] };
    try {
      const d = await api.chatSince(ch, seen.since, seen.rev);
      const merged = d.full ? d.messages : seen.messages.concat(d.messages);
      // Trim to the server's own cap: eviction deliberately does not force a
      // reload, so this is what keeps the two views on the same messages.
      chatSeen[ch] = {
        since: d.cursor,
        rev: d.rev,
        messages: merged.length > CHAT_MAX ? merged.slice(merged.length - CHAT_MAX) : merged,
      };
      if (chatChannel === ch) chatMessages = chatSeen[ch]!.messages;
      chatPollThrottled = false;
    } catch (e) {
      if (isThrottle(e)) chatPollThrottled = true;
      // Anything else stays best-effort — see refreshAccount.
    }
  }

  // Private messages (src/game/dm.ts): the chat panel's third tab names one
  // friend's conversation, and its arrows step through the others
  // (chat/dmTabs.ts decides the order and which one it names).
  let dmTabs = $state<DmTab[]>([]);
  let dmActiveId = $state<string | null>(null);
  /** Conversations opened from the Friends window, kept while still empty. */
  const dmOpened = new Map<string, string>();
  /** Where this client is in each conversation - chatSeen's twin, per friend. */
  const dmSeen: Record<string, { since: number; messages: ChatMessage[] }> = {};
  /** The kept conversation length, as the server keeps it (config.dm). */
  const DM_MAX = 100;
  /** The panel is open (World reports it): only then is a conversation READ. */
  let chatPanelOpen = $state(true);
  /** Bumped to make World open its panel (a MESSAGE press in Friends). */
  let chatFocus = $state(0);
  const dmReading = $derived(chatChannel === "dm" && chatPanelOpen);
  const dmTab = $derived(dmTabs.find((t) => t.id === dmActiveId) ?? null);

  async function loadDmList() {
    try {
      const v = await api.dmList();
      dmTabs = mergeDmTabs(dmTabs, v.conversations, dmOpened);
      dmActiveId = focusDm(dmTabs, dmActiveId, chatChannel === "dm", v.conversations);
      if (!dmActiveId && chatChannel === "dm") void selectChatChannel("village");
    } catch {
      // Best effort, like the chat poll.
    }
  }

  /** Forget a conversation the server will not open any more (no longer friends). */
  function dropDm(id: string) {
    dmOpened.delete(id);
    delete dmSeen[id];
    dmTabs = dmTabs.filter((t) => t.id !== id);
    if (dmActiveId === id) dmActiveId = dmTabs.length ? dmTabs[dmTabs.length - 1]!.id : null;
    if (chatChannel === "dm") {
      if (dmActiveId) chatMessages = dmSeen[dmActiveId]?.messages ?? [];
      else void selectChatChannel("village");
    }
  }

  async function loadDm() {
    const id = dmActiveId;
    if (!id) return;
    const seen = dmSeen[id] ?? { since: 0, messages: [] };
    try {
      const d = await api.dmSince(id, seen.since);
      const merged = d.full ? d.messages : seen.messages.concat(d.messages);
      dmSeen[id] = { since: d.cursor, messages: merged.length > DM_MAX ? merged.slice(merged.length - DM_MAX) : merged };
      if (chatChannel === "dm" && dmActiveId === id) chatMessages = dmSeen[id]!.messages;
      chatPollThrottled = false;
      // Read only what is on screen: the panel open on this conversation.
      const t = dmTabs.find((x) => x.id === id);
      if (t && t.unread > 0 && dmReading && dmActiveId === id) {
        await api.readDm(id);
        dmTabs = dmTabs.map((x) => (x.id === id ? { ...x, unread: 0 } : x));
      }
    } catch (e) {
      if (isThrottle(e)) chatPollThrottled = true;
      else if (e instanceof ApiError && e.code === "NOT_FRIENDS") dropDm(id);
    }
  }

  /** The tab's arrows: the next conversation, opened. */
  async function stepDmTab(dir: -1 | 1) {
    const next = stepDm(dmTabs, dmActiveId, dir);
    if (!next) return;
    dmActiveId = next;
    chatError = null;
    if (chatChannel !== "dm") chatChannel = "dm";
    chatMessages = dmSeen[next]?.messages ?? [];
    await loadDm();
  }

  /** Friends' MESSAGE: back to the village, chat open on that friend. */
  async function messageFriend(id: string, name: string) {
    if (!dmTabs.some((t) => t.id === id)) {
      dmOpened.set(id, name);
      dmTabs = [...dmTabs, { id, name, unread: 0 }];
    }
    dmActiveId = id;
    closeScreen();
    chatFocus += 1;
    chatError = null;
    chatChannel = "dm";
    chatMessages = dmSeen[id]?.messages ?? [];
    await loadDm();
  }

  /** Switch the chat channel (Village / Guild / the message tab) and reload. */
  async function selectChatChannel(ch: "village" | "guild" | "dm") {
    if (ch === chatChannel) return;
    if (ch === "dm" && !dmActiveId) return;
    chatChannel = ch;
    chatError = null;
    // Show what is already known for that channel while the poll runs, instead
    // of blanking: on a first visit that is nothing, which is what it did
    // before, and on a return it is the conversation as it was left.
    chatMessages = (ch === "dm" ? dmSeen[dmActiveId!] : chatSeen[ch])?.messages ?? [];
    await loadChat();
  }
  async function sendChat(text: string) {
    const t = text.trim();
    if (!t || chatBusy) return;
    chatBusy = true;
    chatError = null;
    try {
      if (chatChannel === "dm") {
        if (!dmActiveId) return;
        await api.sendDm(dmActiveId, t);
        await Promise.all([loadDm(), loadDmList()]);
      } else {
        await api.sendChat(t, chatChannel);
        await loadChat();
      }
    } catch (e) {
      chatError = playerErrorText(e);
    } finally {
      chatBusy = false;
    }
  }
  /**
   * Music follows the screen, in ONE place rather than at every transition —
   * there are eight assignments to `phase` and wiring each would guarantee one
   * of them was eventually missed. `playMusic` is idempotent for a cue already
   * playing, so this re-running costs nothing.
   *
   * It is also what makes the browser's autoplay policy survivable: the first
   * call almost always happens BEFORE the player has clicked anything, so the
   * engine REMEMBERS the request and starts it on the first gesture rather
   * than dropping it. Without that, music would never play after a reload and
   * the engine would look broken.
   */
  //
  // WHICH TRACK (the developer, 2026-10-02): the village everywhere in the
  // village and its windows; the world map on the Adventure screen (the map,
  // a region, the arena menus); the combat track from the team select on, and
  // it carries ON through the loading screen into the fight - one track that
  // does not restart. A loading screen that is not on the way into a battle
  // (the login) is silent.
  //
  // WHEN (the developer, 2026-10-12): a scene's track starts once its loading
  // screen has GONE - not under it. The combat track that is already playing
  // from the team select still carries on through the battle's loading screen;
  // one that is not (the Tower, the arena) waits for the screen to go.
  $effect(() => {
    if (phase === "battle") {
      if (!battleWarming) playMusic("music.combat");
      else if (currentMusic() !== "music.combat") stopMusic();
    } else if (phase === "home" && mapStage && activeScreen !== "dungeons") {
      playMusic("music.worldmap"); // a window opened from the map
    } else if (phase === "home" && activeScreen === "dungeons") {
      if (advView === "prep") playMusic("music.combat");
      else if (advMapShown && !$mapFlying) playMusic("music.worldmap");
      else stopMusic();
    } else if (phase === "home") {
      if (villageDrawn && !villageWarming) playMusic("music.village");
      else stopMusic();
    } else if (phase === "loading" && currentMusic() === "music.combat") return;
    else stopMusic();
  });
  $effect(() => { if (phase !== "home" && !portPhase) villageDrawn = false; });
  /** Which part of the Adventure screen is showing (its own `view`), for the music. */
  let advView = $state<string>("map");
  /** Where Adventure opens: the map, or the Arena (the Event's JOIN PVP EVENT). */
  let adventureView = $state<"map" | "arenamodes">("map");

  /**
   * The tutorial plays over a quiet bed.
   *
   * A player inside the tutorial CANNOT turn the music down: the coach locks
   * the UI to the control it is pointing at, and Settings is never one of them
   * — so the first hour is the one stretch of the game where the volume is not
   * the player's to choose. It is theirs again the moment the tutorial ends.
   *
   * `dimMusic` and not `duckMusic` on purpose: the tutorial walks through the
   * summon screen, which ducks on entry and restores to FULL when it is
   * destroyed, and sharing one multiplier would let that restore undo this.
   */
  const TUTORIAL_MUSIC = 0.4 * 0.4; // the slider pulled down 60%; gain is slider² (sliderToGain)
  const TUTORIAL_MUSIC_FADE_MS = 600;
  $effect(() => {
    dimMusic(account?.tutorial.active ? TUTORIAL_MUSIC : 1, TUTORIAL_MUSIC_FADE_MS);
  });
  // No alert badge anywhere while the tutorial runs (alerts.ts hideAlerts).
  $effect(() => {
    hideAlerts(!!account?.tutorial.active);
  });

  $effect(() => {
    // Not under a battle's loading cover either: in the PC box the village's
    // 4 s polls (account, chat, messages) ran on beside the fight's sheets and,
    // on a slow link, stacked up in front of them (2.3 MB
    // in the minute a ranked fight took to build at 200 KB/s).
    if ((phase !== "home" && !portPhase) || battleWarming) return;
    void loadChat();
    void loadDmList();
    // Poll chat + the account so what changed on the server appears in the village.
    // The message list too: it is what puts a new conversation's tab up.
    const id = setInterval(() => { void loadChat(); void loadDmList(); void refreshAccount(); }, 4000);
    return () => clearInterval(id);
  });

  // Loading screens (tip + bar) for transitions that may take a moment.
  let contentLoading = $state(false);
  let contentLoadMsg = $state("Loading…");
  /**
   * The loading overlay waits 150ms before showing itself. Against a local
   * server the data behind these screens arrives in 17-58ms, so it used to be
   * on screen for a few frames and read as a flicker; over a slow link the
   * same wait is ~330ms and the indicator is worth having. See ui/busyGate.ts,
   * including why simply removing it is wrong.
   */
  const contentBusy = createBusyGate((shown) => { contentLoading = shown; });
  /**
   * A load is in flight. Separate from `contentLoading`, which is the DELAYED
   * indicator: for the first 150ms neither is drawn, and a window must not be
   * drawn either — it would render from whatever props it still has, which is
   * how Friends came to say "No friends yet" to a player who has forty. While
   * this is true the previous screen simply stays.
   */
  let contentPending = $state(false);
  const minDelay = (ms: number) => new Promise((r) => setTimeout(r, ms));

  /**
   * The loading screen's sprite half: warm the browser cache with the idle
   * sheets this fight is about to need, so `<BattleSpriteScene>` (which only
   * mounts once phase === "battle", i.e. AFTER this screen is gone) resolves
   * them from cache instead of the network. Bounded and never-throwing by
   * construction — see spritePreload.ts. Feeds `loadingProgress` so the bar is
   * real rather than decorative.
   *
   * Deliberately NOT awaited on its own: every call site races it against the
   * work it is hiding (the server round-trip) via Promise.all, so a fully
   * cached entry costs nothing beyond that call's own minimum-display floor.
   */
  async function prefetchFor(units: PreloadUnit[], timeoutMs: number, opts?: { quiet?: boolean }) {
    const urls = idleSheetUrls(units);
    if (urls.length === 0) return;
    await prefetchSprites(urls, {
      timeoutMs,
      // `quiet` = warm the cache without driving the bar. Used for a pass that
      // runs BEFORE the full roster is known (Tower), so the one pass that does
      // report can count every sheet and the bar only ever moves forward.
      onProgress: opts?.quiet ? undefined : (done, total) => { if (total) grow(PREFETCH_SHARE * (done / total)); },
    });
  }

  /** The player's own active team, as prefetch units. Known client-side before
   *  any battle call is made, so it can be warmed in parallel with it. */
  function myTeamUnits(): PreloadUnit[] {
    if (!account) return [];
    const byInstance = new Map(account.heroes.map((h) => [h.instanceId, h.heroId]));
    return account.activeTeam
      .map((id) => byInstance.get(id))
      .filter((c): c is string => !!c)
      .map((char) => ({ char, side: "ally" as const }));
  }
  /**
   * Server-synced Sprite Lab scenes, pulled into the cache so a real battle
   * sees them regardless of port or browser (best-effort — falls back to the
   * local copy). Fetched on the way into ADVENTURE rather than at login: the
   * payload measured 2.08MB, which was the single largest thing a cold start
   * pulled, and the village never reads it. Adventure is the earliest screen
   * that leads to a battle, so this still lands well before anything needs it.
   *
   * Once per session, and never awaited — a player who opens Adventure twice
   * should not pay twice, and one who is only browsing should not wait at all.
   */
  let officialScenesWarm: Promise<void> | null = null;
  /** The longest a region fight waits for them before it starts on what it has. */
  const SCENES_WAIT_MS = 8000;
  function warmOfficialScenes(): Promise<void> {
    // the warm in flight, or done: an Arena entry awaits the same one (its map is a scene)
    officialScenesWarm ??= api.officialScenes().then(seedOfficialCache, () => {
      officialScenesWarm = null; // a failed warm may be retried on the next visit
    });
    return officialScenesWarm;
  }

  /** The tabs that read something from the server when they open. */
  const TAB_NEEDS_LOAD = new Set<Tab>(["quests", "dungeons", "shop", "guild", "friends", "ranking"]);

  const TAB_LOADING: Partial<Record<Tab, string>> = {
    quests: "Loading quests…",
    dungeons: "Loading adventure…",
    event: "Loading rewards…",
    shop: "Loading the shop…",
    guild: "Loading guilds…",
    friends: "Loading friends…",
    ranking: "Loading rankings…",
  };

  // Best times saved under the dungeon ids before their rename move once.
  onMount(() => { try { migrateBestTimes(localStorage); } catch { /* no storage */ } });
  onMount(load);

  async function load() {
    phase = "loading";
    loadingMsg = "Loading…";
    loadingProgress = null; // nothing measurable yet: the ring just turns
    loadingCeiling = null;
    error = null;
    // Resume a stored session if it still resolves; else show the landing page.
    if (hasSession()) {
      try {
        await enterGame();
        return;
      } catch {
        /* stale session: a 401 already cleared it (api.json) — fall through */
      }
    }
    const counts = api.stats().catch(() => null);
    // Under index.html's splash the landing mounts at once, so its picture is
    // decoding while the server's numbers are on their way; the splash goes once
    // both are in (below). Without a splash the page waits for the numbers as it
    // always did - the counts row never pops in under the eye.
    if (splashPresent()) phase = "landing";
    stats = await counts;
    statsSettled = true;
    phase = "landing";
  }

  /* index.html's boot splash (lib/boot/bootSplash.ts): over the app until its
     first real screen is drawn. Its line follows the load the loading screens
     follow; the landing ends it once its picture is decoded and the server's
     numbers are in (a name window over it does not wait for the numbers); the
     village's warm-up ends it with its own cover (endVillageWarm). */
  let landingDrawn = $state(false);
  let statsSettled = $state(false);
  $effect(() => {
    if (loadingProgress !== null) splashStage(loadingProgress, loadingCeiling, loadingMsg);
  });
  $effect(() => {
    const onLanding = phase === "landing" || phase === "name";
    if (onLanding && landingDrawn && (statsSettled || phase === "name")) finishSplash();
    // any other screen than the landing or a loading screen: nothing to wait for
    else if (!onLanding && phase !== "loading" && !(phase === "home" && villageWarming)) finishSplash();
  });

  /** Load the game world for the current session and show the home screen. */
  function bootLoading() {
    loadingMsg = "Entering Hero Chronicles…";
    loadingProgress = 0;
    loadingCeiling = BOOT_DATA_SHARE;
    phase = "loading";
  }
  async function enterGame() {
    // From the landing page, the page stays up (its PLAYs busy) while the
    // account is fetched: a brand-new account's name window opens OVER it
    // (the developer, 2026-10-12), and a loading screen flashed in between
    // would only take the page away to put it back.
    const fromLanding = phase === "landing";
    if (!fromLanding) bootLoading();
    const [d, a] = await Promise.all([api.dungeons(), api.account()]);
    dungeons = d;
    account = a;
    // A brand-new account picks a unique name before the village.
    if (a.needsName) {
      // a session resumed at boot never fetched the landing's numbers
      if (!stats) void api.stats().then((s) => (stats = s), () => {});
      phase = "name";
      return;
    }
    if (fromLanding) bootLoading();
    grow(BOOT_DATA_SHARE);
    loadingCeiling = BOOT_ENGINE_END;
    // The loading screen stays up, as an overlay, until the island is drawn.
    startVillageWarm();
    phase = "home";
    void resumeFight(); // a fight a reload (a closed tab, another window) left: straight back into it
  }

  /** Submit the chosen display name (unique, 3–15). On success → village + intro. */
  async function submitName(name: string) {
    if (nameBusy) return;
    nameBusy = true;
    nameError = null;
    try {
      await api.setName(name);
      account = await api.account();
      bootLoading();
      startVillageWarm();
      phase = "home";
    } catch (e) {
      // the player reads a plain sentence, never the server's own message
      nameError = nameErrorText(e instanceof ApiError ? e.code : null);
    } finally {
      nameBusy = false;
    }
  }

  /** PLAY: a guest session, then the name window (a new account) or the village. */
  async function guestPlay() {
    if (authBusy) return;
    authBusy = true;
    error = null;
    try {
      // A guest whose name window was closed (closeNameWindow) is still this browser's: the same account again,
      // not a second empty one - the server limits how many a connection may make.
      if (!(hasSession() && account?.needsName)) {
        const { token } = await api.guest();
        setSession(token);
      }
      await enterGame();
    } catch (e) {
      error = playerError(e);
      phase = "landing";
    } finally {
      authBusy = false;
    }
  }

  /**
   * The name window closed (its X, Esc, the dimmed page, Back): back to the landing. The session stays - the
   * account exists already - so the next PLAY opens the same window for the same account (guestPlay).
   */
  function closeNameWindow() {
    if (phase !== "name" || nameBusy) return;
    nameError = null;
    phase = "landing";
  }

  // The browser's Back closes the name window, not the page (playWindows.ts).
  const playBack = backCloses(window, () => closeNameWindow());
  $effect(() => { playBack.set(phase === "name"); });
  onDestroy(() => playBack.destroy());

  /** Close the active feature window → back to the village. */
  /** A window a gate of the Arena opened closes back to the Arena (arena/arenaReturn.ts). */
  const arenaBack = arenaReturn();
  async function fromArena(t: Tab, opts?: Parameters<typeof onNav>[1]) {
    await onNav(t, opts);
    arenaBack.opened(t);
  }

  function closeScreen() {
    const backToArena = arenaBack.closing(activeScreen);
    const backToMap = mapInVillage($pcLayout) && mapBehind && activeScreen !== "dungeons";
    // to the village, off the map: the camera's move lands on the frame the village froze on
    if (mapStage && !backToMap && !backToArena) { villageHold.set("sleep"); mapFlying.set(true); }
    activeScreen = null;
    viewingPlayer = null; // never leave a foreign profile pinned behind a close
    profileFrom = null;
    // ...nor a guild's own window: the next Guild open starts at the list.
    guildDetail = null;
    error = null;
    if (backToArena) void onNav("dungeons", { adventureView: "arenamodes" });
    else if (backToMap) void onNav("dungeons");
  }

  /**
   * A window opened from the world map (the map in the village, world/sharedMap.ts)
   * closes back to it, whichever window it became on the way (the side menu
   * switches them), and the map stays behind it in the meantime. The village is
   * one press further: the side menu's VILLAGE, from anywhere.
   */
  let mapBehind = $state(false);
  $effect(() => { if (activeScreen === null) mapBehind = false; });
  function goVillage() {
    mapBehind = false;
    arenaBack.forget();
    closeScreen();
  }

  /**
   * Which Shop tab to land on. The HUD's own energy "+" button sells
   * PREMIUM goods, so they must not drop the player on the Daily rotation —
   * they pass `"premium"` here. Reset to "daily" on every other Shop entry.
   */
  let shopTab = $state<ShopTab>("daily");

  /** A tutorial step on a village button ends when its screen opens, here,
   *  not on a press the coach saw beside the button (villageTargets.ts). */
  const village = villageTargets();
  onMount(() => () => village.stop());

  /** World button → open THAT feature's own window over the village (loads its data). */
  async function onNav(t: Tab, opts?: { shopTab?: ShopTab; adventureView?: "map" | "arenamodes" }) {
    // The Arena opens when the tutorial is finished (arenaGate.ts) - the
    // server refuses every fight in it before then, and no way in opens it
    // here either: the Event's JOIN PVP EVENT, a dev hook, anything.
    if (opts?.adventureView === "arenamodes" && !isArenaOpen(account)) return;
    arenaBack.forget();
    shopTab = opts?.shopTab ?? "daily";
    adventureView = opts?.adventureView ?? "map";
    error = null;
    // Opening any screen from the village is always about YOU — only
    // openPlayerProfile() sets a viewed player.
    if (t !== "profile") viewingPlayer = null;
    // ADVENTURE again, over its own map: back the way it came.
    if (mapLive && t === "dungeons") { closeScreen(); return; }
    // a window from the side menu beside a region: it closes back to the map, so the camera goes there under it
    if ((regionLive || prepLive) && t !== "dungeons") void get(mapApi)?.flyHome?.();
    mapBehind = mapInVillage($pcLayout) && t !== "dungeons" && (activeScreen === "dungeons" || mapBehind);
    // onto the map, from the village: it draws on until the camera's move has copied its frame
    const flying = mapInVillage($pcLayout) && t === "dungeons" && !mapStage;
    if (flying) { villageHold.set("awake"); mapFlying.set(true); }
    activeScreen = t;
    village.opened(t);
    // The Event's news is seen once its window opens: the alert badge goes now (alerts.ts).
    if (t === "event") {
      const news = eventNews(account, get(eventSeenHere));
      if (news) markEventSeen(news, api.trialSeen);
    }
    // Nothing lands on the main thread under the camera's move (its answers cost whole
    // frames, measured): the map opens at once and its side data follows it.
    if (flying) await new Promise((ok) => setTimeout(ok, MAP_FLY_MS + 80));
    // "Visit" quests. Best-effort and never waited on: a quest must not slow a
    // window down, and a lost visit costs a player one quest tick at most.
    if ((QUEST_VISIT_PLACES as readonly string[]).includes(t)) void api.questVisit(t).catch(() => {});
    await selectTab(t);
  }

  /**
   * The PC Heroes window (equipment/PcHeroes.svelte) stands in for the Heroes
   * and Equipment pair on the PC layout - the tutorial's too, since
   * 2026-10-19: the player is taught on the screen they will keep using. The
   * window registers the tutorial's targets itself, and the one step it has
   * nothing for (Heroes' EQUIPMENT tab) passes on its own there (pcSkip.ts).
   */
  const pcHeroes = $derived($pcLayout);
  /** Adventure on the PC layout: the village HUD is drawn over it (pcHudBeside). */
  const pcAdventure = $derived($pcLayout && activeScreen === "dungeons");
  /** The world map stands in the village's place (world/sharedMap.ts): Adventure is open, or a window opened from it. */
  const mapStage = $derived(mapInVillage($pcLayout) && (activeScreen === "dungeons" || (mapBehind && activeScreen !== null)));
  /** ...and the map itself is the screen: the whole village HUD stays live over it. */
  const mapLive = $derived(mapInVillage($pcLayout) && activeScreen === "dungeons" && advView === "map");
  /** ...or a region's screen stands in the map's rectangle (world/isleFrame.ts): the side menu and the chat stay around it. */
  const regionLive = $derived(mapInVillage($pcLayout) && activeScreen === "dungeons" && advView === "region");
  /** ...and so does the team select, in the same rectangle. */
  const prepLive = $derived(mapInVillage($pcLayout) && activeScreen === "dungeons" && advView === "prep");
  /**
   * The fight stands in the map's cut-out (combat/battlePort.ts): the village, its HUD,
   * the chat and the screen the fight was started from all stay mounted around and
   * under it, so nothing boots again on the way back. From the fight's loading screen
   * (`battleLoad`, never the login's) to its end.
   */
  let battleLoad = $state(false);
  const portPhase = $derived(battleInViewport($pcLayout) && !!account && (phase === "battle" || (phase === "loading" && battleLoad)));
  $effect(() => { if (phase === "home") battleLoad = false; });
  /** The PC village HUD is on screen: in the village, beside a screen that keeps it (pcLayout.ts), or around a fight. */
  // the map's own cover stands in the map's rectangle: the HUD stays around it, as around the map
  const pcHudShown = $derived(portPhase || ($pcLayout && phase === "home" && !!account && !villageWarming
    && pcHudBeside(activeScreen, { heroesWindow: pcHeroes, adventureLoading: contentLoading || (advMapLoading && !mapInVillage($pcLayout)) })));
  /** The Arena's pick or the event's preview stands in the map's rectangle (pcLayout.ts pcPickArea), the screen it came from unseen under it. */
  const pickBox = $derived(mapInVillage($pcLayout) && pcHudShown && !!rankedPick && !portPhase);
  /**
   * What the pick draws: the pick on its way into a fight too, fading as the fight's box comes
   * up (its own fade), so nothing shows between the two. A pick that ends any other way goes at once.
   */
  let pickDrawn = $state<typeof rankedPick>(null);
  /**
   * What the pick's windows are handed: the last pick drawn, never set back to null. Their props are getters onto
   * this, read again as the window goes - handed `pickDrawn.view`, a read that came after `pickDrawn` was null threw
   * "Cannot read properties of null (reading 'view')" in `get pick` (2026-11-10). `pickDrawn` alone says whether
   * the window is there.
   */
  let pickHeld = $state<typeof rankedPick>(null);
  let pickFade = 0;
  $effect(() => {
    clearTimeout(pickFade);
    const now = rankedPick;
    if (now) { pickDrawn = now; pickHeld = now; }
    else if (portPhase && untrack(() => pickDrawn)) pickFade = window.setTimeout(() => (pickDrawn = null), PORT_FADE_MS);
    else pickDrawn = null;
  });
  const pickGoing = $derived(!rankedPick && !!pickDrawn);
  const pickArea = $derived(pcPickArea({ mapInVillage: mapInVillage($pcLayout), hud: pcHudShown, adventure: pcAdventure }));
  /** The screen under a pick comes back as it does after a fight, when a pick ends with no fight. */
  let pickWas = false;
  $effect(() => {
    const on = pickBox;
    if (pickWas && !on && !portPhase) { portBack = true; setTimeout(() => (portBack = false), PORT_FADE_MS + 60); }
    pickWas = on;
  });
  let winSize = $state({ w: window.innerWidth, h: window.innerHeight });
  const portBox = $derived(battlePortBox(winSize.w, winSize.h));
  /** The box is fading out, on its way back to where the fight was started from. */
  let portFading = $state(false);
  /** The screens under the box have just been shown again: they fade in. */
  let portBack = $state(false);
  /** A fight in the box has ended: Adventure's team select has done its work (Adventure.svelte). */
  let battlesLeft = $state(0);
  /** What a press beside the fight asks (BattleLeaveDialog), and where it was going. */
  let leaveAsk = $state<{ kind: "forfeit" | "tutorial"; to: string | null } | null>(null);
  /** A press on the side menu during a fight: nothing leaves without the player's yes. */
  const fightOver = () => battle?.status === "finished" || !!pvpPanel;
  function leaveFor(to: string) {
    const kind = leaveKind({ tutorial: !!account?.tutorial.active, finished: fightOver() });
    if (kind === "leave") leaveTo(to);
    else leaveAsk = { kind, to: kind === "forfeit" ? to : null };
  }
  /** YES: settled by the same forfeit as the fight's own window's. */
  function leaveConfirmed() {
    const to = leaveAsk?.to ?? null;
    leaveAsk = null;
    if (!to) return;
    void confirmLeave({
      finished: fightOver,
      forfeit: () => (pvpMode ? pvpForfeit() : forfeitPve()),
      inFight: () => phase === "battle" && !portFading,
      go: () => leaveTo(to),
    });
  }
  function leaveTo(to: string) {
    pvpTrial = false; // the press decides where this goes, not the Event window
    toLobby(() => { if (to === "village") goVillage(); else void onNav(to as Tab); });
  }
  /**
   * The PC battle HUD (combat/PcBattleHud.svelte) on the PC layout - the
   * tutorial's fight too since 2026-10-19 (the developer: 1-1 in the current
   * battle UI; its steps point at the PC HUD's own SPEED and first skill) -
   * and its PvP strip: both players, and ranked's turn clock. On the PC HUD
   * the clock is in that strip; the phone keeps TurnClock over the fight.
   */
  const pcBattleHud = $derived($pcLayout);
  const pcVersus = $derived(pvpMode && pvpFoe && account ? {
    you: { name: account.name, avatar: account.avatarUrl ?? "/hud/profile.png" },
    foe: { name: pvpFoe.name, avatar: pvpMode === "ranked" ? playerAvatar(pvpFoe) : null, rating: pvpFoe.rating },
    clock: pvpMode === "ranked" && !pvpPanel ? turnClock : null,
  } : null);
  /** Today's quests for the PC village's tracker - the Quests window's own. */
  let pcQuests = $state<QuestView[] | null>(null);
  async function loadPcQuests() {
    try { pcQuests = (await api.quests()).daily; } catch { /* the tracker waits for the next arrival */ }
  }
  // Asked on every arrival in the village, and again when the server's count
  // of quests to collect moves. Through two plain values, not the account:
  // the village's poll hands in a new account object every 4 s, and reading
  // it here asked for the quests again on every beat (2026-11-02, a reload's
  // requests counted by walk.cjs --perf).
  const hasAccount = $derived(!!account);
  const questsToCollect = $derived(account?.badges?.quests);
  $effect(() => {
    if (phase !== "home" || !$pcLayout || !hasAccount) return;
    void questsToCollect;
    untrack(() => void loadPcQuests());
  });
  /**
   * A window that stays open keeps the list it loaded; the poll brings only
   * the server's counts (account.badges). When a count moves and the list in
   * hand disagrees - a quest finished, a friend request or a guild request
   * arrived, one was answered by another officer - that window's list is
   * asked for again, once (alerts.ts listIsStale). Nothing is asked while the
   * counts stand still.
   */
  const friendsWaiting = $derived(account?.badges?.friends);
  const guildWaiting = $derived(account?.badges?.guild);
  let questsWas: number | undefined;
  let friendsWas: number | undefined;
  let guildWas: number | undefined;
  $effect(() => {
    const now = questsToCollect;
    const was = questsWas;
    questsWas = now;
    untrack(() => {
      if (activeScreen !== "quests") return;
      const inHand = [...quests.daily, ...quests.weekly, ...quests.monthly].filter((q) => q.complete && !q.claimed).length;
      if (listIsStale(was, now, inHand)) void api.quests().then((v) => (quests = v), () => {});
    });
  });
  $effect(() => {
    const now = friendsWaiting;
    const was = friendsWas;
    friendsWas = now;
    untrack(() => {
      if (activeScreen !== "friends" || !friendsData) return;
      if (listIsStale(was, now, friendsData.incoming.length)) void api.friends().then((v) => (friendsData = v), () => {});
    });
  });
  $effect(() => {
    const now = guildWaiting;
    const was = guildWas;
    guildWas = now;
    untrack(() => {
      if (activeScreen !== "guild") return;
      if (myGuild) {
        if (listIsStale(was, now, myGuild.joinRequests?.length ?? 0)) void api.myGuild().then((v) => (myGuild = v), () => {});
      } else if (listIsStale(was, now, guildInvites.length)) {
        void api.myGuildInvites().then((v) => (guildInvites = v), () => {});
      }
    });
  });
  /**
   * Starting the last fight again - the victory screen's PLAY AGAIN - without
   * the energy for it is locked with that reason (energyLock.ts) rather than
   * refused by the server into the error toast. The Tower's floors are not in
   * `dungeons`: no lock, the server says.
   */
  const againLock = $derived(account ? energyLock(dungeonEnergyCost(dungeons, battleDungeonId, battleDifficulty), account.energy) : null);
  /** Tab in the village: the chat's next channel, of those the player has. */
  function nextChatChannel() {
    const chans: Array<"village" | "guild" | "dm"> = ["village", ...(account?.guild ? ["guild" as const] : []), ...(dmTab ? ["dm" as const] : [])];
    void selectChatChannel(chans[(chans.indexOf(chatChannel) + 1) % chans.length] ?? "village");
  }

  /**
   * The PC layout's shortcuts (hotkeys.ts decides, this carries out): the
   * same onNav / closeScreen a press on the button calls. Decided after the
   * key's whole dispatch, so a layer that took the key first (ItemInfoHost's
   * Esc) has had its say and marked it.
   */
  function onHotkey(e: KeyboardEvent) {
    if (pcLayoutActive()) heldKey.set(keyName(e.key));
    setTimeout(() => {
      const a = hotkeyAction(e, {
        pc: pcLayoutActive(),
        phase,
        screen: activeScreen,
        tutorial: !!(account?.tutorial.active && account.tutorial.current),
        dialog: !!document.querySelector(".ui-blocker, [data-modal]"),
        chatOpen: chatPanelOpen,
      });
      if (a?.kind === "nav") void onNav(a.tab);
      else if (a?.kind === "close") closeScreen();
      else if (a?.kind === "chat-next") nextChatChannel();
      else if (a?.kind === "chat-focus") document.querySelector<HTMLInputElement>(".chatbox input")?.focus();
    });
  }

  /* The combat HUD's map plate. Deliberately derived from the REAL location
     (`battleOfficial.location` — the region-menu row that was played), not
     from `battleArea`, which is a position in the `dungeons` array and would
     silently start lying the moment that array is reordered. The leading "1"
     is the region, hardcoded exactly as the old DOM label had it — there is
     one region today (`officialRegion` is a name, "nelychbo", not a number).
       Tower  → no location at all, so it names its floor instead of faking a
                dungeon coordinate.
       PvP    → null = the HUD draws no map plate; the clock still shows.
     The `1-${battleArea}` branch is the old label's own wording, kept as a
     fallback for a dungeon started without an official scene — unreachable
     from Adventure today (it always passes region+location), which is why it
     is a fallback rather than the main path. */
  const mapLabel = $derived(
    pvpMode ? null
      : battleDungeonId
        ? (battleOfficial ? `1-${battleOfficial.location}` : `1-${battleArea}`)
        : `FLOOR ${battleArea}`,
  );

  async function startBattle(
    dungeonId: string,
    official: { region: string; location: number } | null = null,
    difficulty: "normal" | "hard" = "normal",
    island: string | null = null,
  ) {
    advResume = null;
    battleResumed = false;
    battleLoad = true;
    phase = "loading";
    loadingMsg = "Entering battle…";
    loadingProgress = 0;
    loadingCeiling = PREFETCH_SHARE;
    error = null;
    autoOn = false; // each battle starts in manual control
    battleArea = Math.max(1, dungeons.findIndex((d) => d.id === dungeonId) + 1);
    // the location's intro plays as the loading screen goes: its lettering is
    // fetched and decoded under that screen, not during the fly-in
    void preloadLettering(locationIntroFor(official)?.lettering);
    // The victory screen names the PLACE that was fought — "Nelychbo —
    // Outskirts" — not the dungeon, whose name is an internal/balance one and
    // does not survive the planned region-id rename. It printed "Whispering Forest I" over a fight the knight had
    // just called Nelychbo. The dungeon name stays as the fallback for a run
    // started without a region+location, which Adventure never does.
    battleName = (official && battleTitle(official.region, official.location))
      ?? dungeons.find((d) => d.id === dungeonId)?.name
      ?? "Victory";
    battleDungeonId = dungeonId;
    battleOfficial = official; // Sprite Lab scene lookup (region + location) for this run
    battleDifficulty = difficulty; // "play again" replays the same row on the same difficulty
    battleIsland = island;
    try {
      // Hold the loading screen briefly so the tip is readable (smoother feel).
      // official?.location lets the server try a published Sprite Lab scene
      // for this dungeon's roster — inert unless the server has scene-aware
      // mode on (see api.ts's startBattle + scene-dungeon.ts).
      // The wave-1 roster is fully known client-side BEFORE the server answers
      // (the dungeon's own enemies + your active team), so the sheet fetch runs
      // in parallel with the start call rather than after it. Later waves are a
      // different mechanism entirely (BattleSpriteScene's warmChars, warmed
      // during the fight) and are deliberately NOT waited on here.
      //
      // A published Sprite Lab scene OVERRIDES the enemy art per slot (see
      // officialScene.ts / Battle.svelte's enemySlots), so the dungeon config's
      // own heroIds are NOT what gets drawn there. Found live: nelychbo-1-1
      // places a zombie where nelychbo-1's config says skeleton — prefetching the
      // config id warmed a sheet the fight never used while the one it did use
      // still loaded live, i.e. the prefetch silently did nothing for the only
      // dungeon that has an authored scene. Wave 1 = part 1 of that key.
      // The published scenes are fetched on the way into Adventure and never
      // awaited there: a fight started before the answer landed was drawn on
      // Sprite Lab's default map (the cathedral) - or on a browser's stale
      // copy of the scene - while the server fought the published roster
      // (2026-10-19). The loading screen is up; wait for them, not forever.
      if (official) await Promise.race([warmOfficialScenes(), delay(SCENES_WAIT_MS)]);
      const scene = official ? readOfficialScene(`${official.region}-${official.location}-1`) : null;
      // A row with a fight of its own (Nelychbo 1-1) fields THAT fight.
      const startD = dungeons.find((d) => d.id === dungeonId);
      const rowFight = official ? startD?.rows?.[official.location] : undefined;
      const enemyIds = scene?.enemies.length
        ? scene.enemies.map((f) => f.id)
        : (rowFight?.enemies ?? startD?.enemies ?? []).map((e) => e.heroId);
      const enemies: PreloadUnit[] = enemyIds.map((char) => ({ char, side: "enemy" as const }));
      // The prefetch is fired but NOT awaited any more. It still buys a real
      // head start (it runs a second before the scene even exists, and on a
      // slow link these are multi-MB sheets), but blocking on it made no sense
      // once the loading screen waits for the scene itself — which needs those
      // same files and more. Measured: of the ~2s from booted-scene to drawn
      // sprites, only ~400ms is network; the rest is PNG decode + GPU upload,
      // which no amount of cache warming touches.
      //   minDelay(650) is gone with it: it existed so a fully-cached entry
      // wouldn't flash a loader for 30ms and read as a glitch, and the warm-up
      // gate below is now a far higher floor than it ever was.
      void prefetchFor([...myTeamUnits(), ...enemies], PREFETCH_TIMEOUT_MS.pve);
      const res = await api.startBattle(dungeonId, undefined, official?.location, difficulty);
      battleId = res.battleId;
      battle = res.state;
      beginWarm("Entering battle…");
      phase = "battle";
      account = await api.account(); // energy was spent at start
    } catch (e) {
      error = playerError(e);
      // set before the phase, so the Adventure that mounts with it opens on the team select
      const back = prepPlaceOf(island, official, difficulty);
      // in the box Adventure never left: its team select is still there
      if (back && !portPhase) advResume = { place: back, done: () => (advResume = null) };
      phase = "home";
    }
  }

  async function climbTower() {
    battleResumed = false;
    battleLoad = true;
    phase = "loading";
    loadingMsg = "Entering the Tower…";
    loadingProgress = 0;
    loadingCeiling = PREFETCH_SHARE;
    error = null;
    autoOn = false;
    try {
      // Unlike a dungeon, a Tower floor's roster is generated server-side, so
      // only your own team can be warmed in parallel; the floor's monsters are
      // resolved from the answer and warmed on whatever is left of the floor.
      const [res] = await Promise.all([
        api.towerBattle(),
        prefetchFor(myTeamUnits(), PREFETCH_TIMEOUT_MS.pve, { quiet: true }),
        minDelay(650),
      ]);
      // Now the floor's roster is known. Your own sheets are already cached by
      // the quiet pass above, so they resolve instantly and this single pass
      // still reports honest progress across the whole fight.
      await prefetchFor(unitsFromState(res.state), PREFETCH_TIMEOUT_MS.pve);
      battleId = res.battleId;
      battle = res.state;
      battleArea = res.floor ?? account?.tower?.next ?? 1; // Tower: label by floor
      battleName = `Tower — Floor ${battleArea}`;
      battleDungeonId = null;
      battleOfficial = null; // Tower has no authored Sprite Lab scene
      beginWarm("Climbing the tower…");
      phase = "battle";
      account = await api.account();
    } catch (e) {
      error = playerError(e);
      phase = "home";
    }
  }

  /**
   * A battle the server no longer has — it restarted while this one was being
   * played. Leaving is the only thing there is to do, so do it rather than
   * printing a message onto a board that can no longer be played, and say what
   * happened on the way out. The energy comes back on the server's next boot.
   */
  /** Every refusal the player is SHOWN, in the one place they all already land. */
  $effect(() => {
    if (error) playAudio("ui.error");
  });

  function handleBattleLost(e: unknown): boolean {
    if (!(e instanceof ApiError) || e.code !== "BATTLE_LOST") return false;
    toLobby();
    error = playerError(e);
    void refreshAccount(); // the refund may already be in
    return true;
  }

  async function submit(skillId: string, targetId: string) {
    if (!battleId || busy) return;
    busy = true;
    error = null;
    const id = battleId;
    try {
      const s = await api.submit(id, skillId, targetId);
      if (forfeitedId === id) return; // given up meanwhile: the forfeit's state stands
      battle = s;
      if (battle.status === "finished") account = await api.account(); // loot granted
    } catch (e) {
      if (forfeitedId === id) return;
      if (!handleBattleLost(e)) error = playerError(e);
    } finally {
      busy = false;
    }
  }

  // --- in-battle autoplay -----------------------------------------------------

  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

  function toggleAuto() {
    autoOn = !autoOn;
    if (autoOn) void runAutoLoop();
  }
  function setSpeed(n: number) {
    const kind = pvpMode ? "pvp" : "pve";
    if (kind === "pvp") speedPvp = n;
    else speedPve = n;
    writeSpeed(kind, n);
  }

  // DEV-ONLY hook - tools/battle_positions starts a chosen dungeon with it and
  // runs the fight on auto, without walking the world map. Not read by any
  // production code path, and not IN the production build at all:
  // `import.meta.env.DEV` is false there, so Vite drops the whole effect
  // (unlike Battle.svelte's window.__battle, gated only at run time). In dev
  // it also needs account.devTools, the gate of the dev buttons.
  if (import.meta.env.DEV) $effect(() => {
    if (!account?.devTools) return;
    (window as unknown as { __app?: unknown }).__app = {
      // casual PvP has no auto - the recorder plays it through pvpSubmit;
      // rankedJoin queues for ranked (the dev bot answers on a DEV_TOOLS server);
      // instakill is the HUD's KILL (DEV_TOOLS): tools/battle_viewport/pve_scenes.cjs plays a dungeon wave by wave with it
      startBattle, casualStart, rankedJoin, toggleAuto, setSpeed, pvpSubmit, forfeitPve, pvpForfeit, instakill,
      phase: () => phase, autoOn: () => autoOn, battleStatus: () => battle?.status ?? null,
      battle: () => battle, busy: () => busy,
      // tools/screen_fit opens every screen with these, as the player's own buttons do (onNav)
      nav: (t: Tab, opts?: Parameters<typeof onNav>[1]) => onNav(t, opts), screen: () => activeScreen, closeScreen,
      // the map the server drew for this PvP match, and a swap to another one - so a check can
      // shoot every Arena map in one live match (the server's draw is random by design)
      arenaScene: () => pvpArenaScene, showArenaScene: (key: string | null) => (pvpArenaScene = key),
      speed: () => speed,
    };
  });

  /** How much of `battleId`'s log the battle screen has played (Battle's onPlayed). */
  let screenPlayed: { id: string | null; events: number } = { id: null, events: 0 };
  function onScreenPlayed(events: number) {
    screenPlayed = { id: battleId, events };
  }

  async function runAutoLoop() {
    if (autoLooping) return;
    autoLooping = true;
    try {
      while (autoOn && battleId && battle?.status === "awaiting") {
        await autoStep();
        if (!autoOn || battle?.status !== "awaiting") break;
        // the next step once the screen has played this one, never sooner
        // than DELAYS[speed] (speed read fresh each turn) - combat/autoPace.ts
        const id = battleId;
        const events = battle.log.length;
        await paceAutoStep({
          floorMs: DELAYS[speed] ?? 900,
          caughtUp: () => screenPlayed.id === id && screenPlayed.events >= events,
          active: () => autoOn && battleId === id && battle?.status === "awaiting",
        });
      }
    } finally {
      autoLooping = false;
    }
  }

  async function autoStep() {
    if (!battleId) return;
    const id = battleId;
    try {
      const s = await api.autoStep(id);
      if (forfeitedId === id) return; // given up meanwhile: the forfeit's state stands
      battle = s;
      if (battle.status === "finished") {
        autoOn = false;
        account = await api.account();
      }
    } catch (e) {
      if (forfeitedId === id) return;
      // A rate limit is transient — the request never reached the engine, so
      // the turn is still there to take. Backing off and letting the loop come
      // round again is right; switching autoplay OFF (which is what every
      // error used to do) would silently strand the player mid-battle.
      if (e instanceof ApiError && e.code === "RATE_LIMITED") {
        await delay(1000);
        return;
      }
      autoOn = false; // a real refusal (e.g. autoplay not unlocked)
      if (handleBattleLost(e)) return; // …or the battle is simply gone
      error = playerError(e);
    }
  }

  // Dev-only (server gated by DEV_TOOLS): one-shot the current enemy wave.
  async function instakill() {
    if (pvpMode) { void pvpDevEnd("win"); return; }
    if (!battleId || busy) return;
    busy = true;
    error = null;
    try {
      battle = await api.instakill(battleId);
      if (battle.status === "finished") account = await api.account(); // loot granted
    } catch (e) {
      error = playerError(e);
    } finally {
      busy = false;
    }
  }

  /**
   * Dev-only (DEV_TOOLS): KILL and LOSE in PvP end the match now as your win
   * or loss, so its end screen can be seen (the developer, 2026-10-12). The
   * server records it like a move; the result arrives as a played one does.
   */
  async function pvpDevEnd(outcome: "win" | "lose") {
    if (!pvpMatchId || busy) return;
    busy = true;
    error = null;
    try {
      if (pvpMode === "casual") {
        applyCasual(await api.casualDevEnd(pvpMatchId, outcome));
      } else {
        applyRanked(await api.rankedDevEnd(pvpMatchId, outcome));
      }
    } catch (e) {
      error = playerError(e);
    } finally {
      busy = false;
    }
  }

  // Dev-only (server gated by DEV_TOOLS): set every living enemy to 1 HP.
  async function setOneHp() {
    if (!battleId || busy) return;
    busy = true;
    error = null;
    try {
      battle = await api.setOneHp(battleId);
      if (battle.status === "finished") account = await api.account(); // loot granted
    } catch (e) {
      error = playerError(e);
    } finally {
      busy = false;
    }
  }

  // Dev-only (server gated by DEV_TOOLS): arm the next attack as a guaranteed crit.
  async function armForceCrit() {
    if (!battleId || busy) return;
    busy = true;
    error = null;
    try {
      battle = await api.armForceCrit(battleId);
      if (battle.status === "finished") account = await api.account(); // loot granted
    } catch (e) {
      error = playerError(e);
    } finally {
      busy = false;
    }
  }

  /**
   * QUIT in a PvE fight (a dungeon, a Tower floor): the SERVER settles it as a
   * loss, and the fight goes to the same defeat screen a lost one does, with
   * what a lost fight pays (the developer, 2026-10-18). A battle the server no
   * longer holds as awaiting - finished meanwhile, or gone - leaves as before.
   * A move or an auto step still in flight is dropped when it lands
   * (`forfeitedId`): its state is older than the forfeit's.
   */
  let forfeitedId: string | null = null;
  async function forfeitPve() {
    const id = battleId;
    if (!id || forfeitedId === id) return;
    forfeitedId = id;
    autoOn = false;
    try {
      const s = await api.forfeit(id);
      if (battleId !== id) return; // left meanwhile
      battle = s;
      account = await api.account(); // the defeat's share granted
    } catch (e) {
      if (battleId === id && !handleBattleLost(e)) toLobby();
    }
  }

  /**
   * Leave a battle → back to the village (the feature windows are overlays on it). A fight
   * in the box goes back to where it was started from - the map, the location, the Arena,
   * the window it stood over - once the box has faded; only the tutorial's goes on in the
   * village, where its next step is. `then` runs when it is gone.
   */
  function toLobby(then?: () => void) {
    if (portPhase) {
      if (portFading) return;
      portFading = true;
      leaveAsk = null;
      setTimeout(() => {
        portFading = false;
        const back = afterFight({ tutorial: !!account?.tutorial.active, trial: pvpTrial });
        lobbyNow(false);
        battlesLeft++;
        portBack = true;
        setTimeout(() => (portBack = false), PORT_FADE_MS + 60);
        if (back === "village") goVillage();
        // what opening Adventure loads; it stays open, so nothing else asks for it
        else if (activeScreen === "dungeons") void api.replays().then((r) => (replayList = r), () => {});
        then?.();
      }, PORT_FADE_MS);
      return;
    }
    lobbyNow(true);
    then?.();
  }
  function lobbyNow(closeScreens: boolean) {
    autoOn = false;
    battle = null;
    battleId = null;
    pvpMode = null;
    pvpArenaScene = null;
    pvpMatchId = null;
    pvpPanel = null;
    rankedPick = null;
    pickResult = null;
    turnClock = null;
    foeAway = null;
    pvpMinigame = null;
    pvpNextMinigame = null;
    battleResumed = false;
    if (closeScreens) activeScreen = null;
    phase = "home";
    // An event match goes back to the Event window it was started from.
    if (pvpTrial) {
      pvpTrial = false;
      void onNav("event");
    }
  }

  // --- PvP arena modes --------------------------------------------------------
  //
  // Both modes drive the SAME <Battle> component. What differs: where a turn is
  // submitted and what the result screen says. A move is a skill and its
  // target; the Arena's minigames (src/game/minigame.ts) are the one place a
  // player's own play counts, and there the server draws, reveals and times.

  /**
   * The Arena's minigame on screen: the server's view of it, when that view
   * arrived, and the mode and match its requests go to. Null outside one.
   */
  let pvpMinigame = $state<{ view: MinigameView; receivedAt: number } | null>(null);
  /** The next minigame the server announced (the turn order marks it). */
  let pvpNextMinigame = $state<{ round: number; reward: "fury" | "bulwark" | "haste" } | null>(null);
  function takeMinigame(m: { minigame?: MinigameView | null; nextMinigame?: { round: number; reward: "fury" | "bulwark" | "haste" } | null }) {
    pvpMinigame = m.minigame ? { view: m.minigame, receivedAt: performance.now() } : null;
    pvpNextMinigame = m.nextMinigame ? { round: m.nextMinigame.round, reward: m.nextMinigame.reward } : null;
  }
  /** What the minigame card asks the server; App owns the requests, the card only plays. */
  const minigameHooks = $derived(pvpMinigame && pvpMatchId && pvpMode ? {
    view: pvpMinigame.view,
    receivedAt: pvpMinigame.receivedAt,
    fetchChallenge: () => {
      const mode = pvpMode!, id = pvpMatchId!, n = pvpMinigame!.view.n;
      return api.minigameChallenge(mode, id, n).then((r) => r.challenge);
    },
    submit: async (answer: MinigameAnswer) => {
      const mode = pvpMode!, id = pvpMatchId!, n = pvpMinigame!.view.n;
      try {
        const v = await api.minigameAnswer(mode, id, n, answer);
        if (mode === "ranked") applyRanked(v as LiveMatchView);
        else applyCasual(v as CasualMatchView);
      } catch (e) {
        error = playerError(e);
      }
    },
  } : null);

  /**
   * Ranked runs on the enemy's side of the engine for player B, so its view is
   * mirrored here — the client always renders "your team at the bottom": the
   * units, and the side of every blessing in the log (pcBattle.ts).
   */
  function mirrorState(state: BattleState, side: "ally" | "enemy"): BattleState {
    if (side === "ally") return state;
    if (state.status === "awaiting" || state.status === "minigame") {
      return {
        ...state,
        allies: state.enemies.map((u) => ({ ...u, side: "ally" as const })),
        enemies: state.allies.map((u) => ({ ...u, side: "enemy" as const })),
        log: mirrorBlessingEvents(state.log),
      };
    }
    return { ...state, result: { ...state.result, log: mirrorBlessingEvents(state.result.log) } };
  }

  async function loadPvpMeta() {
    if (pvpConfig && casualDiffs.length) return;
    try {
      [pvpConfig, casualDiffs] = await Promise.all([api.pvpConfig(), api.casualDifficulties()]);
    } catch { /* the Arena popup still opens; the cards just show defaults */ }
  }

  async function casualStart(difficulty: string) {
    if (!isArenaOpen(account)) { pvpError = playerErrorText(ARENA_LOCKED_MESSAGE); return; }
    pvpError = "";
    busy = true;
    // Casual had NO loading screen at all before this — it jumped straight to
    // phase "battle", so every sheet was fetched with the fight already on
    // screen. It is a mirror match (you fight a scaled copy of your own team),
    // so the whole roster is known up front and both sides resolve to the same
    // characters — just two views of them.
    const wasPhase = phase;
    battleLoad = true;
    phase = "loading";
    loadingMsg = "Finding a sparring partner…";
    loadingProgress = 0;
    loadingCeiling = PREFETCH_SHARE;
    try {
      const mine = myTeamUnits();
      const [m] = await Promise.all([
        api.casualStart(difficulty),
        prefetchFor([...mine, ...mine.map((u) => ({ ...u, side: "enemy" as const }))], PREFETCH_TIMEOUT_MS.casual),
        minDelay(MIN_LOADING_MS.casual),
        warmOfficialScenes(), // the match's map is a published scene
      ]);
      battleResumed = false;
      enterCasual(m, "Entering the arena…");
      account = await api.account(); // energy was spent
    } catch (e) {
      pvpError = playerErrorText(e);
      // Back to wherever the Arena popup was opened from — never strand the
      // player on a loading screen that has nothing left to load.
      phase = wasPhase;
    } finally {
      busy = false;
    }
  }

  /** A casual match onto the screen: one started here, or one come back to (resumeFight). */
  function enterCasual(m: CasualMatchView, warmMsg: string) {
    pvpMode = "casual";
    pvpArenaScene = m.arenaScene ?? null;
    pvpMatchId = m.matchId;
    pvpSide = "ally";
    pvpPanel = null;
    battle = m.state;
    takeMinigame(m);
    battleName = m.opponentName;
    pvpFoe = { id: `casual:${m.matchId}`, name: m.opponentName, rating: null, avatarUrl: null };
    beginWarm(warmMsg);
    phase = "battle";
    // a minigame running: the casual's own poll brings its results (applyCasual)
    if (m.state.status === "minigame" || m.minigame) applyCasual(m);
  }

  // --- back into a running fight ---------------------------------------------

  /**
   * The fight this account is in, which this page does not know about: a
   * reload, a closed and reopened tab, a lost connection, another browser
   * signed in. The SERVER has it (GET /api/resume) - the board, the turn,
   * the cooldowns, the HP, the turn clock, a minigame running - and the page
   * goes straight back into it, nothing to press: a live match's clock is
   * running. Nothing here is made up; it is the server's answer, put on the
   * screen the way a start puts its own. This window plays it from now on;
   * one still open elsewhere is sent back to the menu (fightElsewhere).
   * Until 2026-11-10 nothing asked, and a ranked press said "you're already
   * in a ranked match".
   */
  async function resumeFight(): Promise<void> {
    let r: ResumeView;
    try {
      r = await api.resume();
    } catch {
      return; // the village as before; a press into the Arena still finds the match (the queue answers with it)
    }
    if (!r.kind || phase === "battle" || battleId || pvpMatchId) return; // already somewhere else
    battleResumed = true;
    if (r.kind === "live") {
      rankedQueue = { status: "matched", match: r.match };
      rankedQueueAt = performance.now();
      applyQueue(rankedQueue);
    } else if (r.kind === "casual") {
      battleLoad = true;
      phase = "loading";
      loadingMsg = "Back to the match…";
      loadingProgress = 0;
      loadingCeiling = PREFETCH_SHARE;
      await Promise.all([prefetchFor(unitsFromState(r.match.state), PREFETCH_TIMEOUT_MS.casual), warmOfficialScenes()]);
      enterCasual(r.match, "Back to the match…");
    } else {
      await resumePve(r);
    }
  }

  /** A PvE fight come back to: the dungeon, its row and difficulty (or the Tower floor) from the server's record of its start. */
  async function resumePve(r: Extract<ResumeView, { kind: "pve" }>) {
    const official = r.stage ? { region: sceneRegionOf(r.stage.island), location: r.stage.row } : null;
    battleLoad = true;
    phase = "loading";
    loadingMsg = "Back to the battle…";
    loadingProgress = 0;
    loadingCeiling = PREFETCH_SHARE;
    error = null;
    autoOn = false;
    const tower = r.tower !== null;
    battleArea = tower ? r.tower! : Math.max(1, dungeons.findIndex((d) => d.id === r.dungeonId) + 1);
    battleName = tower
      ? `Tower — Floor ${r.tower}`
      : (official && battleTitle(official.region, official.location)) ?? dungeons.find((d) => d.id === r.dungeonId)?.name ?? "Victory";
    battleDungeonId = tower ? null : r.dungeonId;
    battleOfficial = official;
    battleDifficulty = r.stage?.difficulty ?? "normal";
    battleIsland = r.stage?.island ?? null;
    if (official) await Promise.race([warmOfficialScenes(), delay(SCENES_WAIT_MS)]);
    await prefetchFor(unitsFromState(r.state), PREFETCH_TIMEOUT_MS.pve);
    battleId = r.battleId;
    battle = r.state;
    beginWarm("Back to the battle…");
    phase = "battle";
  }

  /**
   * Another window of this account plays the fight (BATTLE_OTHER_TAB, from
   * any request - a poll that swallows its errors included): this one stops
   * asking, goes back to the menu and says so. The fight goes on there.
   */
  function fightElsewhere(message: string) {
    stopPoll();
    if (casualTimer) clearTimeout(casualTimer);
    casualTimer = null;
    const inFight = phase === "battle" || battleId !== null || pvpMatchId !== null || !!rankedPick;
    if (!inFight) return;
    rankedQueue = null;
    toLobby();
    error = playerError(message);
  }
  onMount(() => {
    onBattleElsewhere(fightElsewhere);
    return () => onBattleElsewhere(null);
  });

  async function pvpSubmit(skillId: string, targetId: string) {
    if (!pvpMatchId || busy) return;
    busy = true;
    error = null;
    try {
      if (pvpMode === "casual") {
        applyCasual(await api.casualAct(pvpMatchId, skillId, targetId));
      } else {
        const m = await api.rankedAct(pvpMatchId, skillId, targetId);
        applyRanked(m);
      }
    } catch (e) {
      error = playerError(e);
    } finally {
      busy = false;
    }
  }

  /**
   * The pause window's FORFEIT -> "Forfeit?" YES: the SERVER settles the
   * match as a loss, with everything a loss means in that mode - casual pays
   * nothing, ranked takes the Elo - and the result
   * panel shows what it settled. Never just leaving the screen: the match
   * would run on without the player until the absence rule ended it.
   */
  let forfeiting = false;
  async function pvpForfeit() {
    if (!pvpMatchId || forfeiting) return;
    forfeiting = true;
    error = null;
    try {
      if (pvpMode === "casual") {
        const s = await api.casualForfeit(pvpMatchId);
        finishCasual(s, s.outcome);
      } else {
        applyRanked(await api.rankedForfeit(pvpMatchId));
      }
    } catch (e) {
      error = playerError(e);
    } finally {
      forfeiting = false;
    }
  }

  /**
   * A casual view: the state, the minigame - and while one runs, a poll of
   * the match's state (casual has no poll of its own: it moves on requests),
   * so the results and the turn after them arrive without a press.
   */
  let casualTimer: ReturnType<typeof setTimeout> | null = null;
  function applyCasual(m: CasualMatchView) {
    if (pvpMode !== "casual" || m.matchId !== pvpMatchId) return;
    battle = m.state;
    takeMinigame(m);
    if (casualTimer) clearTimeout(casualTimer);
    casualTimer = null;
    if (m.state.status === "finished") {
      finishCasual(m.state.rewards ?? null, m.state.result.outcome);
      return;
    }
    if (m.state.status === "minigame" || m.minigame) {
      casualTimer = setTimeout(() => {
        casualTimer = null;
        if (pvpMode === "casual" && pvpMatchId === m.matchId) {
          void api.casualState(m.matchId).then(applyCasual).catch(() => { /* the next answer or press retries */ });
        }
      }, 800);
    }
  }

  function finishCasual(
    rewards: { gold: number; playerXp: number } | null,
    outcome: "win" | "lose" | "draw",
  ) {
    pvpPanel = {
      title: outcome === "win" ? "VICTORY" : outcome === "lose" ? "DEFEAT" : "DRAW",
      outcome,
      // A reward row only when it pays something: no "+0" after a loss.
      rows: [
        ...((rewards?.gold ?? 0) > 0 ? [{ label: "Gold", value: `+${rewards!.gold}`, icon: "gold" }] : []),
        ...((rewards?.playerXp ?? 0) > 0 ? [{ label: "Player XP", value: `+${rewards!.playerXp}` }] : []),
      ],
    };
    void api.account().then((a) => (account = a));
  }

  // --- ranked queue + live match ---------------------------------------------

  async function rankedJoin() {
    if (!isArenaOpen(account)) { pvpError = playerErrorText(ARENA_LOCKED_MESSAGE); return; }
    pvpError = "";
    busy = true;
    try {
      rankedQueue = await api.rankedQueue();
      rankedQueueAt = performance.now();
      applyQueue(rankedQueue);
      schedulePoll();
    } catch (e) {
      pvpError = playerErrorText(e);
    } finally {
      busy = false;
    }
  }

  async function rankedLeave() {
    stopPoll();
    try {
      rankedQueue = await api.rankedLeave();
      rankedQueueAt = performance.now();
    } catch { /* already gone — nothing to undo */ }
  }

  function stopPoll() {
    if (rankedTimer) clearTimeout(rankedTimer);
    rankedTimer = null;
  }

  /**
   * The polling loop. It is deliberately the ONLY clock: every poll also drives
   * the server's own state machine (expired turns, disconnects, settlement), so
   * a match can never stall waiting on a timer nobody set.
   */
  function schedulePoll() {
    stopPoll();
    rankedTimer = setTimeout(async () => {
      try {
        const q = await api.rankedPoll();
        rankedQueue = q;
        rankedQueueAt = performance.now();
        applyQueue(q);
      } catch { /* transient — the next tick retries */ }
      // Keep polling while queued or in an unfinished match.
      if (rankedQueue?.status === "queued" || (pvpMode === "ranked" && !pvpPanel)) schedulePoll();
    }, 800);
  }

  function applyQueue(q: RankedQueueView) {
    if (q.status === "matched" && q.match) applyRanked(q.match);
  }

  /** Guards the ranked entry gate below against the poll (800ms) firing again
   *  while it is still up — without it a second applyRanked would start a
   *  second gate and reset the bar. */
  let rankedEntering = false;

  /**
   * The one moment a ranked match may show a loading screen: the transition
   * INTO the fight, never a later state update (that would flash a screen
   * every turn). Kept deliberately short — a ranked match has a real
   * server-side turn timer already running, so this is spending the player's
   * own clock, not idle time. The state is already assigned by the caller, so
   * a timeout here just opens the fight with the sheets still arriving —
   * exactly the pre-existing behaviour.
   */
  async function enterRankedBattle(state: BattleState) {
    if (rankedEntering) return;
    rankedEntering = true;
    battleLoad = true;
    phase = "loading";
    loadingMsg = "Match found — preparing…";
    loadingProgress = 0;
    loadingCeiling = PREFETCH_SHARE;
    try {
      await Promise.all([
        prefetchFor(unitsFromState(state), PREFETCH_TIMEOUT_MS.ranked),
        minDelay(MIN_LOADING_MS.ranked),
        warmOfficialScenes(), // the match's map is a published scene
      ]);
    } finally {
      rankedEntering = false;
      beginWarm("Entering the arena…");
      phase = "battle";
    }
  }

  function applyRanked(m: import("./lib/api").LiveMatchView) {
    pvpMode = "ranked";
    if (m.kind === "trial") pvpTrial = true;
    // fixed for the match by the server: taken when the match is new, not on every poll
    if (m.matchId !== pvpMatchId) pvpArenaScene = m.arenaScene ?? null;
    pvpMatchId = m.matchId;
    pvpSide = m.youSide;
    // The pick before the fight (RankedPick): no battle exists yet.
    if (m.phase === "picking" && !m.settlement) {
      pickResult = null;
      rankedPick = { view: m, at: performance.now() };
      pvpPanel = null;
      schedulePoll();
      return;
    }
    rankedPick = null;
    if (!m.state) {
      // Settled before it began: someone left the pick.
      stopPoll();
      pvpTrial = false; // nothing to go back from: the window under the pick is still there
      pvpMode = null;
      pvpMatchId = null;
      turnClock = null;
      // The opponent's leave is a WIN: its result, its victory sound - never
      // the red error toast (2026-10-19). The player's own leave shows nothing.
      pickResult = pickLeftPanel(m, pvpConfig);
      if (pickResult) playAudio("battle.victory");
      void api.account().then((a) => (account = a));
      return;
    }
    takeMinigame(m);
    turnClock = m.state.status === "awaiting" && !m.settlement
      ? { yourTurn: m.yourTurn, endsInMs: m.turnEndsInMs, at: performance.now(), opponentAway: m.opponentAway, opponentLoading: m.opponentLoading ?? false }
      : null;
    foeAway = m.opponentAway && !m.settlement && typeof m.opponentForfeitInMs === "number"
      ? { forfeitInMs: m.opponentForfeitInMs, at: performance.now(), missed: m.opponentMissedTurns ?? 0, maxMissed: m.missedTurnsBeforeForfeit ?? 3 }
      : null;
    battle = mirrorState(m.state, m.youSide);
    battleName = `vs ${m.opponentName}`;
    // An event match shows no Elo (it moves none), and the Agent's portrait is a hero's art.
    pvpFoe = {
      id: m.opponentId, name: m.opponentName,
      rating: m.kind === "trial" ? null : m.opponentRating,
      avatarUrl: m.trial?.portrait ? tilePortraitUrl(m.trial.portrait) : m.opponentAvatarUrl,
    };
    // Mirrored, so "ally" here is genuinely YOUR side whichever side of the
    // engine this client is playing — the same view the renderer will pick.
    if (phase !== "battle") void enterRankedBattle(battle);
    if (m.settlement) {
      pvpPanel = liveResultPanel(m, m.settlement, pvpConfig);
      stopPoll();
      void api.account().then((a) => (account = a));
    } else {
      pvpPanel = null;
      schedulePoll();
    }
  }

  // --- the ranked pick -------------------------------------------------------

  /** A tap in the pick goes to the server as it is made; the poll shows the rest. */
  function rankedPickChange(heroIds: string[]) {
    if (!pvpMatchId || !rankedPick) return;
    void api.rankedPick(pvpMatchId, heroIds, false).catch((e) => (pvpError = playerErrorText(e)));
  }
  function rankedPickConfirm(heroIds: string[]) {
    if (!pvpMatchId || !rankedPick) return;
    void api.rankedPick(pvpMatchId, heroIds, true).then(applyRanked, (e) => (pvpError = playerErrorText(e)));
  }
  function rankedPickLeave() {
    if (!pvpMatchId) return;
    void api.rankedForfeit(pvpMatchId).then(applyRanked, (e) => (pvpError = playerErrorText(e)));
  }

  // --- the launch event (trial.ts): the Event window's two ways into a match --

  /** FIND OPPONENT: the event's queue; the same poll loop as ranked drives it. */
  async function trialFind() {
    if (!isArenaOpen(account)) { pvpError = playerErrorText(ARENA_LOCKED_MESSAGE); return; }
    pvpError = "";
    try {
      rankedQueue = await api.trialQueue();
      rankedQueueAt = performance.now();
      applyQueue(rankedQueue);
      schedulePoll();
    } catch (e) {
      pvpError = playerErrorText(e);
    }
  }

  /** A match against the Agent at once, at the level picked. */
  async function trialAgent(difficulty: import("./lib/api").AgentDifficulty) {
    if (!isArenaOpen(account)) { pvpError = playerErrorText(ARENA_LOCKED_MESSAGE); return; }
    pvpError = "";
    try {
      rankedQueue = await api.trialAgent(difficulty);
      rankedQueueAt = performance.now();
      applyQueue(rankedQueue);
      schedulePoll();
    } catch (e) {
      pvpError = playerErrorText(e);
    }
  }

  /** The preview's READY: the fight starts once both are. */
  function trialReady() {
    if (!pvpMatchId || !rankedPick) return;
    void api.trialReady(pvpMatchId).then(applyRanked, (e) => (pvpError = playerErrorText(e)));
  }

  // --- feature windows --------------------------------------------------------

  async function selectTab(t: Tab) {
    tab = t;
    // Adventure pulls arena + replays; the rest as before.
    // Quests ALWAYS refetches on open (like every other tab here) — its whole
    // point is server-side progress that auto-increments off real game
    // actions (a run/summon/equip/hero-level-up), so a stale cached copy from
    // the first-ever visit would silently hide any progress made since.
    // The map in the village opens at once, its side data arrives behind it.
    const needsLoad = TAB_NEEDS_LOAD.has(t) && !(t === "dungeons" && mapInVillage($pcLayout));
    // Adventure alone still gets a loading SCREEN: it pulls the world map and
    // the dungeon list, which is a different weight from a friends list. Every
    // other window opens on one round trip and simply leaves the village up
    // until it lands — the overlay there was a flicker worth nothing.
    const showsLoadingScreen = t === "dungeons";
    if (needsLoad) {
      contentPending = true;
      if (showsLoadingScreen) {
        contentLoadMsg = TAB_LOADING[t] ?? "Loading…";
        contentBusy.start();
      }
    }
    try {
      await tabData(t);
    } catch (e) {
      error = playerError(e);
    } finally {
      contentPending = false;
      contentBusy.stop();
    }
  }

  /**
   * Everything a tab needs from the server, as one awaitable. Split out of
   * selectTab so a HOVER can start it: every one of these is a single round
   * trip (the multi-call tabs already run in parallel), so on a slow link the
   * whole wait is the trip itself, and the only way to shorten it is to begin
   * it sooner.
   */
  async function loadTabData(t: Tab) {
      if (t === "quests") quests = await api.quests();
      // NO fetch for "event": the window loads its own event view, and its
      // redeem row needs nothing from the server to open.
      // The Arena Shop is a tab of the Shop since 2026-10-12.
      if (t === "shop") {
        [catalog, dailyShelf, arenaShop] = await Promise.all([api.catalog(), api.dailyShop(), api.arenaShop()]);
      }
      if (t === "guild") {
        const [mine, list, cfg, pending, invites] = await Promise.all([
          api.myGuild(), api.guilds(), api.guildConfig(), api.myGuildRequests(), api.myGuildInvites(),
        ]);
        myGuild = mine; guildList = list; guildConfig = cfg;
        pendingRequests = pending; guildInvites = invites;
        // On the PC layout a member's GUILD opens their own guild (the developer's
        // pick F, 2026-10-31); its BROWSE tab is the window of all guilds.
        if ($pcLayout && mine && !guildDetail) guildDetail = { guild: mine, isMine: true, from: "guild", tab: "members" };
      }
      if (t === "friends") friendsData = await api.friends();
      if (t === "dungeons") {
        // Adventure hosts Arena + Replays too.
        replayDetail = null;
        replayList = await api.replays();
        // …and the Arena modes popup (casual difficulties + minigame tuning).
        void loadPvpMeta();
        void warmOfficialScenes();
      }
      if (t === "ranking")
        [rankGuilds, rankPlayers] = await Promise.all([
          api.leaderboardGuilds(),
          api.leaderboardPlayers("elo"),
        ]);
  }

  /**
   * A tab's data, started when the pointer reaches its button.
   *
   * NOT a cache of old state: each entry is a real fetch, kept only for a
   * breath, and consumed by the open that follows. A hover that leads nowhere
   * costs one request and is dropped; an open with no hover behind it fetches
   * exactly as before. The window is short on purpose — long enough to cover
   * the reach from hover to click, too short to hand anyone a stale board.
   */
  const PREFETCH_TTL_MS = 3000;
  const prefetched = new Map<Tab, { at: number; ok: Promise<boolean> }>();
  function prefetchTab(t: Tab) {
    if (!TAB_NEEDS_LOAD.has(t)) return;
    const held = prefetched.get(t);
    if (held && Date.now() - held.at < PREFETCH_TTL_MS) return;
    // A failure here is swallowed: nobody asked for this yet, so there is
    // nothing to report to. It resolves FALSE rather than throwing, and the
    // open that follows then fetches again and reports the error properly —
    // reusing a failed prefetch would open a window on no data and no message.
    prefetched.set(t, { at: Date.now(), ok: loadTabData(t).then(() => true, () => false) });
  }

  /** The hovered fetch if it is still fresh AND it worked; otherwise a new one. */
  async function tabData(t: Tab): Promise<void> {
    const held = prefetched.get(t);
    prefetched.delete(t);
    if (held && Date.now() - held.at < PREFETCH_TTL_MS && (await held.ok)) return;
    await loadTabData(t);
  }

  // --- onboarding tutorial ----------------------------------------------------
  //
  // The server holds the step (config.tutorial.steps, Account.tutorialStep);
  // TutorialCoach draws it. The client only ever ASKS to advance: a dialogue
  // or info step on the player's tap, a pointer step whenever the fact it waits
  // for may have become true. The server checks that fact itself and says no
  // until it holds, so asking too often costs a request and nothing else.
  let tutorialAsking = false;
  /** An ask that arrived while one was in flight: run once it lands, never dropped. */
  let tutorialAskAgain: { stepId: string; how: TutorialAsk } | null = null;
  /** The ask in flight, which settles only after any ask queued behind it has. */
  let tutorialAsk: Promise<void> = Promise.resolve();
  /**
   * The Shop's free tutorial scrolls: a claim, so it sounds like one - once
   * the server has moved the tutorial past that step. WATCHED, not awaited:
   * advanceTutorial only queues an ask when another is in flight and returns
   * at once, so its return says nothing about this one (found live: the
   * scrolls arrived and the sound did not). A claim that fails leaves the
   * step where it is, and stays silent.
   */
  let scrollsClaimStep: string | null = null;
  function claimTutorialScrolls() {
    const step = account?.tutorial.current;
    if (!step) return;
    scrollsClaimStep = step.id;
    void advanceTutorial(step.id);
  }
  $effect(() => {
    const current = account?.tutorial.current?.id ?? null;
    if (scrollsClaimStep && account && current !== scrollsClaimStep) {
      scrollsClaimStep = null;
      playAudio("reward.claim");
    }
  });

  /**
   * Settles once the server's answer is in `account` - also for an ask that
   * was queued behind another, so the coach's hold on a finished step
   * (TutorialCoach `finish`) lasts until the next step is really there.
   */
  /**
   * `battle-lost`: the player is in the village on one of the battle's steps,
   * and the server decides where the tutorial goes (TutorialStep.battle).
   * Through the same queue as an advance - both move the same counter.
   */
  type TutorialAsk = "advance" | "battle-lost";
  /** The knight's "cut short" word is due (tutorial/cutShort.ts): a battle-lost answer sent the tutorial back. */
  let battleCutShort = $state(false);
  function advanceTutorial(stepId: string, how: TutorialAsk = "advance"): Promise<void> {
    if (tutorialAsking) { tutorialAskAgain = { stepId, how }; return tutorialAsk; }
    tutorialAsk = askTutorial(stepId, how);
    return tutorialAsk;
  }

  async function askTutorial(stepId: string, how: TutorialAsk) {
    tutorialAsking = true;
    try {
      const stepBefore = account?.tutorial.step;
      const res = how === "battle-lost" ? await api.tutorialBattleLost(stepId) : await api.advanceTutorial(stepId);
      // Sent back to fight it again: the knight says so first (tutorial/cutShort.ts).
      if (how === "battle-lost" && sentBack(stepBefore, res.step)) battleCutShort = true;
      if (res.gear) tutorialGearDrop = { battleId, gear: res.gear };
      account = await api.account();
      if (res.done && res.reward) {
        tutorialReward = res.reward;
        setTimeout(() => { tutorialReward = null; }, 5000);
      }
    } catch {
      /* the tutorial is best-effort — never block the game on it */
    } finally {
      tutorialAsking = false;
    }
    const again = tutorialAskAgain;
    tutorialAskAgain = null;
    // Only if it is still the step on screen: the ask in flight may have been
    // the one that finished it.
    if (again && account?.tutorial.current?.id === again.stepId) await advanceTutorial(again.stepId, again.how);
  }

  // A pointer step completes on something the SERVER sees: heroes owned after
  // the x10, a hero favourited, a run played, a piece equipped. Ask once per
  // change of anything that could have moved one of those facts, rather than
  // hooking every place that causes them.
  //
  // It is a COUNT of each fact's own subject, not just the roster size: with
  // the size alone, favouriting and equipping moved nothing in this key, so
  // the ask never fired and the tutorial sat on its own pointer forever
  // (found live). A press on the pointer asks too (TutorialCoach), but the
  // action behind it is still in flight then — this is what catches it.
  // A skipOnPc step completes on its own in the PC
  // layout's Heroes window (pcSkip.ts). Asked again on every change of `account`
  // while such a step is current: the queue in advanceTutorial coalesces the
  // asks, and the server ignores one for a step that has already moved on.
  const tutorialSkipsHere = $derived(skippedOnPc(account?.tutorial.current, pcHeroes));
  $effect(() => {
    const cur = account?.tutorial.active ? account.tutorial.current : null;
    if (cur && tutorialSkipsHere) void advanceTutorial(cur.id);
  });

  /** The knight's word after the first lost PvE fight, shown this session. */
  let lossTipDismissed = $state(false);
  function dismissLossTip() {
    lossTipDismissed = true;
    void api.lossTipSeen().then(() => api.account()).then((a) => (account = a)).catch(() => {});
  }

  let tutorialNudged = "";
  $effect(() => {
    const t = account?.tutorial;
    const cur = t?.active ? t.current : null;
    if (!cur?.requires) return;
    const heroes = account!.heroes;
    const favourites = heroes.filter((h) => h.favorite).length;
    const worn = heroes.filter((h) => Object.keys(h.equipped ?? {}).length > 0).length;
    const spells = heroes.reduce((n, h) => n + (h.unlockedSpells ?? 1), 0);
    const key = `${cur.id}|${heroes.length}|${favourites}|${worn}|${spells}|${phase}`;
    if (key === tutorialNudged) return;
    tutorialNudged = key;
    void advanceTutorial(cur.id);
  });

  // --- gear / fusion / quickplay / replays ------------------------------------

  /** `onRefused`, when given, takes the failure instead of the error toast. */
  async function gearAction(run: () => Promise<unknown>, onRefused?: (e: Error) => void) {
    if (actionBusy) return null;
    actionBusy = true;
    error = null;
    try {
      await run();
      account = await api.account();
      return account;
    } catch (e) {
      if (onRefused) onRefused(e as Error);
      else error = playerError(e);
      return null;
    } finally {
      actionBusy = false;
    }
  }
  // Once per page, when the village first shows: load the Shop's and the
  // Heroes window's code and images in the background, so their first open
  // does not wait for them (windowPreload.ts; it waits for the village to
  // settle and runs in idle time). Not repeated on a return to the village:
  // everything it fetched stays in the page-wide image map.
  let windowPreloadStarted = false;
  $effect(() => {
    if (phase !== "home" || !account || windowPreloadStarted) return;
    windowPreloadStarted = true;
    scheduleWindowPreload(() => (account?.heroes ?? []).map((h) => h.heroId));
  });

  // --- redeem codes (the Event window's redeem row) ---
  // Deliberately NOT routed through gearAction: an expected failure here
  // ("already redeemed", "not found") is normal user feedback that belongs
  // inline in the Event window, not the page-level error banner.
  // The success line stays in the Event window; a failure goes to ErrorToast
  // (an empty message leaves the window's own line blank). redeemMessages.ts
  // turns the server's error code into the player's text.
  async function redeemCode(code: string): Promise<{ ok: boolean; message: string }> {
    error = null;
    try {
      const res = await api.redeemCode(code);
      playAudio("reward.claim");
      account = await api.account();
      return { ok: true, message: redeemSuccessMessage(res.reward) };
    } catch (e) {
      error = { text: redeemErrorMessage(e) };
      return { ok: false, message: "" };
    }
  }

  /** The equip sound is picked from the piece's slot and the hero's class
   *  (cues.ts equipCue), both read BEFORE the call, and plays on success only.
   *  A refusal goes back to the Equipment screen as the server's code (it shows
   *  its own line under Equip), never as the error toast. */
  const equipGear = async (instanceId: string, gearId: string): Promise<string | null> => {
    const slot = account?.gear.find((g) => g.id === gearId)?.slot;
    const heroClass = account?.heroes.find((h) => h.instanceId === instanceId)?.class;
    let refused: string | null = null;
    await gearAction(async () => {
      const r = await api.equipGear(instanceId, gearId);
      if (slot) playAudio(equipCue(slot, heroClass));
      return r;
    }, (e) => { refused = (e as ApiError).code ?? "EQUIP_FAILED"; });
    return refused;
  };
  const unequipGear = (instanceId: string, slot: GearSlot) => gearAction(() => api.unequipGear(instanceId, slot));
  const sellGear = (gearId: string) =>
    gearAction(async () => {
      const r = await api.sellGear(gearId);
      playAudio("shop.sell");
      return r;
    });
  // Wired into the Heroes screen's own SKILL tab (its
  // onUnlockSpell prop) — same gearAction-wrapped, return-fresh-account
  // shape as equipGear/unequipGear/sellGear above, replacing the old
  // standalone `unlock()` (used its own actionBusy/error state, refetched
  // and discarded the account, had zero callers).
  const unlockSpell = (instanceId: string) => gearAction(() => api.unlockSpell(instanceId));
  // Wired into the Heroes screen's own DEFENSE tab (its
  // onSetDefenseTeam prop) — same gearAction-wrapped, return-fresh-account
  // shape as the calls above. This is the offline Arena's private defense
  // team (api.setDefenseTeam, POST /api/team/defense); the guild war's is
  // setGuildDefenseTeam below. The old async-PvP-ladder
  // arena defense team (api.setArenaDefenseTeam, POST /api/pvp/defense) that
  // used to also exist here has been removed entirely — api.ts's own
  // comment on setDefenseTeam has the full history of the naming collision
  // that removal resolved.
  const setDefenseTeam = (instanceIds: string[]) => gearAction(() => api.setDefenseTeam(instanceIds));
  // My Guild's DEFENSE TEAM tab: the guild war's own team, same shape.
  const setGuildDefenseTeam = (instanceIds: string[]) => gearAction(() => api.setGuildDefenseTeam(instanceIds));
  // The Heroes screen's FAVORITE tab. Same gearAction-wrapped shape as the rest —
  // the fresh account it returns is what re-renders the tab's own label and
  // the roster dot, so there is no optimistic client-side copy of the flag.
  const setHeroFavorite = (instanceId: string, favorite: boolean) =>
    gearAction(() => api.setHeroFavorite(instanceId, favorite));
  const dungeonCleared = (id: string) =>
    (account?.dungeonWins[id] ?? 0) >= (account?.quickPlayUnlockWins ?? 5);

  async function quickPlay(dungeonId: string) {
    if (actionBusy) return;
    actionBusy = true;
    contentLoadMsg = "Quick clearing…";
    contentBusy.start();
    error = null;
    try {
      const [res] = await Promise.all([api.quickPlay(dungeonId), minDelay(450)]);
      const g = res.rewards.gear.length ? ` · ${res.rewards.gear.length} Gear` : "";
      lastQuick = `Quickplay: +${res.rewards.gold} Gold${res.rewards.scrolls ? ` · ${res.rewards.scrolls} Scrolls` : ""}${g}`;
      account = await api.account();
      setTimeout(() => { lastQuick = null; }, 4500);
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
      contentBusy.stop();
    }
  }

  async function openReplay(id: string) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      replayDetail = await api.replay(id);
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }
  const closeReplay = () => { replayDetail = null; };

  async function markNotificationsRead() {
    try {
      await api.readNotifications();
      account = await api.account();
    } catch {
      /* best-effort */
    }
  }

  // ── Sacrifice Hall — the roster's outflow ────────────────────────────────
  // Both actions are fire-and-forget like buy(): the scene is pushed the fresh
  // account reactively (its own $effect), not through a returned value.
  async function sacrificeHeroes(targetId: string, fodderIds: string[]) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      await api.sacrificeHeroes(targetId, fodderIds);
      account = await api.account();
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  async function sellHeroes(heroIds: string[]) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      await api.sellHeroes(heroIds);
      playAudio("shop.sell");
      account = await api.account();
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  // Read-only previews. These return the SERVER's own numbers straight to the
  // scene — the client never computes an XP or gold amount of its own.
  async function quoteSacrifice(ids: string[], targetId: string | null = null) {
    try { return await api.quoteSacrifice(ids, targetId); } catch { return null; }
  }
  async function quoteHeroSale(ids: string[]) {
    try { return await api.quoteHeroSale(ids); } catch { return null; }
  }

  // ── the Upgrade building ────────────────────────────────────────────────
  // A roll returns the SERVER's answer to the window (success, kept or
  // destroyed, and the piece's new numbers); the account is refetched so the
  // gear list, the currencies and every other screen agree with it.
  async function upgradeRoll(kind: "enhance" | "rarity", gearId: string) {
    if (actionBusy) return null;
    actionBusy = true;
    error = null;
    try {
      const r = kind === "enhance" ? await api.upgradeEnhance(gearId) : await api.upgradeRarity(gearId);
      account = await api.account();
      return r;
    } catch (e) {
      error = playerError(e);
      return null;
    } finally {
      actionBusy = false;
    }
  }
  async function quoteUpgrade(gearId: string) {
    try { return await api.upgradeQuote(gearId); } catch { return null; }
  }

  // The PREMIUM tab's goods for Gold (src/game/goodsShop.ts): the energy
  // refill, the premium scroll and the autoplay unlock. One press is one
  // request id: the server charges it once however often it arrives. The
  // catalog comes back too: a buy can flip a card to OWNED or SOLD OUT.
  async function buy(item: string) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      await api.buyItem(item, crypto.randomUUID());
      playAudio("shop.buy");
      const [a, cat] = await Promise.all([api.account(), api.catalog()]);
      account = a;
      catalog = cat;
    } catch (e) {
      playAudio("ui.error");
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  // The Daily Shop's spends, all Gold: a refresh, and BUY on a card
  // (src/game/dailyShop.ts). The shelf that comes back is the server's.
  async function refreshDaily() {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      dailyShelf = await api.refreshDailyShop(crypto.randomUUID());
      account = await api.account();
    } catch (e) {
      playAudio("ui.error");
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }
  async function buyDaily(offerId: string) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      const r = await api.buyDailyOffer(offerId, crypto.randomUUID());
      playAudio("shop.buy");
      dailyShelf = r.shelf;
      account = await api.account();
    } catch (e) {
      playAudio("ui.error");
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  // Dev-only (DEV_TOOLS): grant gold and scrolls to the current account for testing.
  async function devGrant() {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      await api.devGrant();
      account = await api.account();
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  // Dev-only (DEV_TOOLS): grant a batch of real, server-rolled gear (the exact
  // rollGearPiece mechanic real dungeon drops use) so the Equipment screen's
  // equip/sell mechanic is testable without waiting on real drops. Routed
  // through the same gearAction() as equip/sell/etc so it RETURNS the fresh
  // AccountView — EquipmentScene.svelte's handler pushes that straight into
  // the already-booted Phaser scenes (refreshData), instead of only updating
  // App's own `account` state and leaving the open Equipment screen stale
  // until a full close+reopen.
  const devGrantGear = () => gearAction(() => api.devGrantGear());
  // Shop's own dev card: guarantees coverage of every slot (5 helmets, 5
  // armors, 5 boots, 5 weapons, 5 gloves, 5 rings — 30 total), rather than
  // the Equipment screen's broad random batch above.
  const devGrantGearAllTypes = () => gearAction(() => api.devGrantGear({ perSlot: 5 }));

  async function summon(free: boolean, premium: boolean) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      lastPull = await api.summon(free, premium);
      recentPulls = [lastPull, ...recentPulls].slice(0, RECENT_PULLS_KEPT);
      account = await api.account();
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  async function summonX10(premium: boolean) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      lastBatch = await api.summonX10(premium);
      recentPulls = [...lastBatch.pulls].reverse().concat(recentPulls).slice(0, RECENT_PULLS_KEPT);
      account = await api.account();
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  async function toggleTeam(instanceId: string) {
    if (!account || actionBusy) return;
    const inTeam = account.activeTeam.includes(instanceId);
    let next: string[];
    if (inTeam) {
      // team may be emptied fully — Start Battle is the gate (BattlePrep disables
      // it at 0 heroes), not this toggle
      next = account.activeTeam.filter((id) => id !== instanceId);
    } else {
      if (account.activeTeam.length >= 4) return; // max four
      next = [...account.activeTeam, instanceId];
    }
    actionBusy = true;
    error = null;
    try {
      await api.setTeam(next);
      // Placing a hero into a slot, or taking one out - each its own sound.
      playAudio(inTeam ? "team.unslot" : "team.slot");
      account = await api.account();
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  // persist a newly-unlocked world-map region (Start.js's own UNLOCK_RULES
  // decided it qualifies — see Adventure.svelte) through the account save
  // layer; idempotent server-side, so no busy/error gating is needed here.
  async function unlockRegion(regionId: string) {
    try {
      await api.unlockRegion(regionId);
      account = await api.account();
    } catch { /* non-critical — the next map open re-checks and retries */ }
  }

  // dev-only testing aid (DEV_TOOLS-gated route, 404 in prod; the Adventure
  // button that calls this is itself hidden unless account.devTools).
  async function devResetRegions() {
    try {
      await api.resetRegions();
      account = await api.account();
    } catch { /* ignore */ }
  }

  // dev-only testing aid (DEV_TOOLS-gated route, 404 in prod; the Adventure
  // button that calls this is itself hidden unless account.devTools). Puts the
  // account back on step 0 so the whole tutorial can be walked again.
  async function devResetTutorial() {
    try {
      await api.resetTutorial();
      account = await api.account();
    } catch { /* ignore */ }
  }

  async function claim(questId: string) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      await api.claimQuest(questId);
      playAudio("reward.claim");
      const [a, q] = await Promise.all([api.account(), api.quests()]);
      account = a;
      quests = q;
      pcQuests = q.daily;
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  /** The Quests window's own "CLAIM ALL" — works for whichever period's tab is
   *  active (daily/weekly/monthly are all real now; claimQuest resolves the
   *  period from the quest id alone, server-side). Claims each id in
   *  sequence, then refreshes account+quests ONCE at the end (cheaper than
   *  calling claim() per id, which would each do its own 2-call refresh). */
  async function claimAllQuests(questIds: string[]) {
    if (actionBusy || questIds.length === 0) return;
    actionBusy = true;
    error = null;
    try {
      for (const id of questIds) {
        await api.claimQuest(id);
      }
      // Once for the lot, not once a quest.
      playAudio("reward.claim");
      const [a, q] = await Promise.all([api.account(), api.quests()]);
      account = a;
      quests = q;
      pcQuests = q.daily;
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }

  // --- guilds / friends / pvp -------------------------------------------------

  async function refreshGuild() {
    const [mine, list, acct, pending, invites] = await Promise.all([
      api.myGuild(), api.guilds(), api.account(), api.myGuildRequests(), api.myGuildInvites(),
    ]);
    myGuild = mine; guildList = list; account = acct;
    pendingRequests = pending; guildInvites = invites;
  }
  async function guildAction(run: () => Promise<unknown>) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      await run();
      await refreshGuild();
    } catch (e) {
      error = { text: guildErrorText(e) };
    } finally {
      actionBusy = false;
    }
  }
  const createGuild = (name: string, tag: string) => guildAction(() => api.createGuild(name, tag));
  const joinGuild = (id: string) => guildAction(() => api.joinGuild(id));
  const leaveGuild = () => guildAction(() => api.leaveGuild());
  // The leader's or a deputy's, on someone they outrank - the server asks
  // (guildRoles.ts); the roster draws KICK only where it would be accepted.
  const kickGuildMember = (memberId: string) => guildAction(() => api.kickGuildMember(memberId));
  // Ranks, leadership and disbanding: the server asks the caller's own rank
  // every time (src/game/guildRoles.ts); the window only draws what it allows.
  const setGuildRole = (memberId: string, role: GuildRole) => guildAction(() => api.setGuildRole(memberId, role));
  const transferGuildLeadership = (memberId: string) => guildAction(() => api.transferGuildLeadership(memberId));
  async function disbandGuild() {
    await guildAction(() => api.disbandGuild());
    // The guild is gone: its window goes with it, back to the GUILD window.
    if (!myGuild) guildDetail = null;
  }
  // The description answers in the window itself, like INVITE.
  async function setGuildDescription(text: string): Promise<string | null> {
    try {
      await api.setGuildDescription(text);
      await refreshGuild();
      return null;
    } catch (e) {
      return playerErrorText(e);
    }
  }
  // Asking is not joining: the leader of a "request only" guild decides.
  const askToJoinGuild = (guildId: string) => guildAction(() => api.requestGuildJoin(guildId));
  // ...and take it back: three pending requests is the whole allowance, so a
  // player who asked the wrong guild has to be able to free the slot.
  const cancelGuildRequest = (guildId: string) => guildAction(() => api.cancelGuildJoinRequest(guildId));
  // Leader-only; the server re-checks every one of them (guild.ts).
  const setGuildPolicy = (policy: GuildJoinPolicy) => guildAction(() => api.setGuildJoinPolicy(policy));
  const acceptGuildRequest = (memberId: string) => guildAction(() => api.acceptGuildRequest(memberId));
  const declineGuildRequest = (memberId: string) => guildAction(() => api.declineGuildRequest(memberId));
  // Invitations. Sending one answers in the window itself (a name that is not
  // a player is the leader's typo, not a page-level error), so it returns the
  // refusal's text instead of going through guildAction's banner.
  async function inviteToGuild(name: string): Promise<string | null> {
    try {
      await api.inviteToGuild(name);
      await refreshGuild();
      return null;
    } catch (e) {
      return playerErrorText(e);
    }
  }
  const cancelGuildInvite = (memberId: string) => guildAction(() => api.cancelGuildInvite(memberId));
  const acceptGuildInvite = (guildId: string) => guildAction(() => api.acceptGuildInvite(guildId));
  const declineGuildInvite = (guildId: string) => guildAction(() => api.declineGuildInvite(guildId));
  // A read-only lookup (never mutates anything), so it skips guildAction's
  // own refetch-everything-after wrapper — the Guild Detail screen calls this
  // itself (MY GUILD / SHOW GUILD / a search hit) to get a specific guild's
  // full member list, not just the browse-row summary.
  const fetchGuild = (id: string) => api.guild(id);

  /**
   * Guild Detail is a view of the Guild screen, not its own screen: closing it
   * returns to the guild list, never the village.
   *
   * `detailGuild` follows the LIVE myGuild for the player's own guild, so a
   * kick / accept / policy change refreshes it through guildAction's own
   * refetch. A foreign guild has no leader actions at all, so its one fetched
   * copy cannot go stale.
   */
  let guildDetail = $state<{ guild: GuildView; isMine: boolean; from: "guild" | "ranking"; tab: "info" | "members" } | null>(null);
  const detailGuild = $derived(
    guildDetail ? (guildDetail.isMine ? (myGuild ?? guildDetail.guild) : guildDetail.guild) : null,
  );
  async function openGuildDetail(
    summary: { id: string }, isMine: boolean, from: "guild" | "ranking" = "guild", tab: "info" | "members" = "info",
  ) {
    // Measured at 419ms over a 300ms link with nothing at all on screen — the
    // press looked ignored. Same gate, same threshold.
    contentLoadMsg = "Opening guild…";
    contentBusy.start();
    try {
      // SHOW GUILD and a search hit only ever carry a browse-row summary, so
      // the full member list is fetched before opening — Detail never shows a
      // summary pretending to be a roster.
      const full = isMine && (summary as GuildView).members ? (summary as GuildView) : await fetchGuild(summary.id);
      guildDetail = { guild: full, isMine, from, tab };
      // From the Ranking the guild window is not open under it yet.
      if (from === "ranking") activeScreen = "guild";
    } catch {
      // the guild vanished (disbanded) between the press and the fetch
    } finally {
      contentBusy.stop();
    }
  }

  async function guildWar(targetGuildId: string) {
    if (actionBusy) return;
    actionBusy = true;
    contentLoadMsg = "Waging war…";
    contentBusy.start();
    error = null;
    try {
      const [report] = await Promise.all([api.guildWar(targetGuildId), minDelay(800)]);
      lastWar = report;
      await refreshGuild();
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
      contentBusy.stop();
    }
  }

  async function friendAction(run: () => Promise<unknown>) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      await run();
      [friendsData, account] = await Promise.all([api.friends(), api.account()]);
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }
  const addFriend = (name: string) => friendAction(() => api.addFriend(name));
  const acceptFriend = (id: string) => friendAction(() => api.acceptFriend(id));
  const declineFriend = (id: string) => friendAction(() => api.declineFriend(id));
  // Take back your own request; decline every incoming one at once.
  const cancelFriendRequest = (id: string) => friendAction(() => api.cancelFriendRequest(id));
  const clearFriendRequests = () => friendAction(() => api.clearFriendRequests());
  // A removed friend's conversation closes with the friendship (dm.ts).
  const removeFriend = (id: string) => friendAction(() => api.removeFriend(id)).then(() => {
    if (!friendsData?.friends.some((f) => f.id === id)) dropDm(id);
  });

  async function arenaBuy(item: string) {
    if (actionBusy) return;
    actionBusy = true;
    error = null;
    try {
      await api.arenaBuy(item, crypto.randomUUID());
      playAudio("shop.buy");
      account = await api.account();
    } catch (e) {
      error = playerError(e);
    } finally {
      actionBusy = false;
    }
  }
</script>

<!-- The ranked pick (arena/RankedPick.svelte): over whatever screen the queue
     was joined from, until both teams are set. -->
{#if pickDrawn && pickHeld && account}
<div class="pickhost" class:inbox={pickBox || pickGoing} class:going={pickGoing} inert={pickGoing}>
<!-- Every prop from `pickHeld`, which never goes back to null (see its declaration). -->
{#if pickHeld.view.trial}
  <!-- An event match's preview (arena/TrialPreview.svelte): both drawn fours, READY. -->
  <TrialPreview
    view={pickHeld.view}
    receivedAt={pickHeld.at}
    onReady={trialReady}
    onLeave={rankedPickLeave}
    area={pickArea}
  />
{:else if pickHeld.view.pick}
  <RankedPick
    {account}
    pick={pickHeld.view.pick}
    receivedAt={pickHeld.at}
    opponent={{ id: pickHeld.view.opponentId, name: pickHeld.view.opponentName, rating: pickHeld.view.opponentRating, avatarUrl: pickHeld.view.opponentAvatarUrl }}
    onChange={rankedPickChange}
    onConfirm={rankedPickConfirm}
    onLeave={rankedPickLeave}
    area={pickArea}
  />
{/if}
</div>
{/if}
<!-- A match won in the pick (the opponent left it): the match result, over
     the screen the pick stood on. A dialog to the window under it (`modal`),
     and the shield keeps its presses off the village's canvas. -->
{#if pickResult}
  <div class="pick-result" use:shieldCanvas>
    <MatchResult result={pickResult} modal onExit={() => (pickResult = null)} />
  </div>
{/if}

<!-- The one item-detail panel, drawn above every screen (lib/itemInfo.ts). -->
<ItemInfoHost />

{#if error}
  <!-- The one notice, a fight included (the fight's own red line was a second
       look for the same thing until 2026-11-11). Its press - REFILL or SHOP -
       opens the Shop's PREMIUM tab with the cure, never from a fight. -->
  <ErrorToast
    notice={error}
    onDismiss={() => (error = null)}
    onAction={phase === "battle" ? undefined : () => void onNav("shop", { shopTab: "premium" })}
  />
{/if}

{#if pollThrottled}
  <!-- Not an error: nothing is broken and nothing is lost, the updates are
       just waiting their turn. Deliberately without a retry button — it
       retries on its own every 4s, and a button would invite the one action
       that makes it last longer. -->
  <div class="throttled">
    Updates are paused for a moment — too many requests from your connection.
  </div>
{/if}

<!-- Not over a battle's loading cover: a step shown there would talk about a
     fight the player cannot see yet. -->
<svelte:window onkeydown={onHotkey} onkeyup={() => heldKey.set(null)} onblur={() => heldKey.set(null)} onresize={() => (winSize = { w: window.innerWidth, h: window.innerHeight })} />

{#if battleCutShort && account?.tutorial.active && phase === "home" && !advMapLoading && !villageWarming}
  <!-- The tutorial's fight was left before it was won: the knight's word, then the steps that lead back to it. -->
  <Dialogue lines={[...CUT_SHORT_LINES]} onDone={() => (battleCutShort = false)} skippable={false} typeSound />
{:else if account?.tutorial.active && account.tutorial.current && !tutorialSkipsHere && !advMapLoading && !villageWarming && (phase === "home" || (phase === "battle" && !battleWarming && !locIntroHolding))}
  <TutorialCoach
    step={account.tutorial.current}
    inVillage={phase === "home" && !activeScreen}
    inBattle={phase === "battle"}
    playerName={account.name}
    onAdvance={() => (account?.tutorial.current ? advanceTutorial(account.tutorial.current.id) : undefined)}
    onBattleLost={() => (account?.tutorial.current ? advanceTutorial(account.tutorial.current.id, "battle-lost") : undefined)}
  />
{/if}
{#if account && !advMapLoading && !villageWarming && showLossTip({ lossTipDue: account.lossTipDue, tutorialActive: account.tutorial.active, phase, dismissed: lossTipDismissed })}
  <!-- The knight's word after the first lost PvE fight (lib/tutorial/lossTip.ts). -->
  <Dialogue lines={lossTipLines(account.name)} onDone={dismissLossTip} skippable={false} typeSound />
{/if}
{#if tutorialReward}
  <!-- The finish reward, in the game's own colours and icons (the developer,
       2026-10-03): gold for Gold, silver for the Scroll, blue for Energy. -->
  <div class="rewardtoast" role="status" aria-label="Tutorial complete">
    <div class="rt-title">Tutorial complete</div>
    <div class="rt-row">
      <div class="rt-item gold"><img src="/hud/gold.png" alt="" /><b>+{tutorialReward.gold}</b><span>Gold</span></div>
      <div class="rt-item silver"><img src="/summon/scroll-basic.png?v=2" alt="" /><b>+{tutorialReward.scrolls}</b><span>{tutorialReward.scrolls === 1 ? "Scroll" : "Scrolls"}</span></div>
      <div class="rt-item blue"><img src="/hud/energy.png" alt="" /><b>+{tutorialReward.energy}</b><span>Energy</span></div>
    </div>
  </div>
{/if}

{#if DEV_SCENES && fliptest}
  {#await import("./lib/FlipTest.svelte") then { default: FlipTest }}<FlipTest onClose={() => (fliptest = false)} />{/await}
{/if}
{#if DEV_SCENES && animtest}
  {#await import("./lib/SpriteAnim.svelte") then { default: SpriteAnim }}<SpriteAnim onClose={() => (animtest = false)} />{/await}
{/if}
{#if DEV_SCENES && worldmaptest}
  {#await import("./lib/WorldMapTest.svelte") then { default: WorldMapTest }}<WorldMapTest />{/await}
{/if}
{#if DEV_SCENES && spritetest}
  {#await import("./lib/SpriteTestScene.svelte") then { default: SpriteTestScene }}<SpriteTestScene onClose={() => (spritetest = false)} />{/await}
{/if}
{#if DEV_SCENES && spritelabtest}
  {#await import("./lib/SpriteLab.svelte") then { default: SpriteLab }}<SpriteLab onClose={() => (spritelabtest = false)} />{/await}
{/if}

{#if phase === "loading" && !portPhase}
  <Loading message={loadingMsg} progress={loadingProgress} ceiling={loadingCeiling} />
{:else if phase === "landing" || phase === "name"}
  <!-- ONE branch for both, so the page is not remounted under the name window
       (its music would start over) -->
  <Landing {stats} busy={authBusy || phase === "name"} onPlay={guestPlay} onDrawn={() => (landingDrawn = true)} />
  {#if phase === "name"}
    <NameEntry busy={nameBusy} error={nameError} look={$pcLayout ? "kit" : NAME_LOOK} onSubmit={submitName} onClose={closeNameWindow} />
  {/if}
{:else if (phase === "home" || portPhase) && account}
  <World
    {account}
    {onNav}
    onPrefetch={(t) => prefetchTab(t as Tab)}
    onNotifications={markNotificationsRead}
    chat={chatMessages}
    chatBusy={chatBusy}
    chatError={chatError}
    chatChannel={chatChannel}
    onSelectChatChannel={selectChatChannel}
    onSendChat={sendChat}
    dm={dmTab ? { name: dmTab.name, unread: dmBadge(dmTabs, dmActiveId, dmReading), count: dmTabs.length } : null}
    onDmStep={stepDmTab}
    {chatFocus}
    onChatOpenChange={(open) => { chatPanelOpen = open; if (open && chatChannel === "dm") void loadDm(); }}
    activeTab={activeScreen}
    inert={activeScreen !== null || portPhase}
    covered={activeScreen === "dungeons" || (activeScreen === "summon" && !$pcLayout) || mapStage || portPhase}
    fight={portPhase}
    chatOver={portPhase || regionLive || prepLive || pickBox || (advMapLoading && mapInVillage($pcLayout))}
    chatOverPick={pickBox}
    {mapStage}
    {mapLive}
    regionLive={regionLive || prepLive || pickBox}
    adventureOpen={activeScreen === "dungeons"}
    onVillageReady={villageReady}
    onVillageProgress={(p) => {
      if (!villageWarming) return;
      // The first report is the engine arriving; then the village's own files.
      loadingCeiling = BOOT_VILLAGE_END;
      grow(BOOT_ENGINE_END + (BOOT_VILLAGE_END - BOOT_ENGINE_END) * p);
    }}
  />
  {#if pcHudShown}
    <PcHud
      {account}
      activeTab={activeScreen}
      onNav={(t) => (portPhase ? leaveFor(t) : void onNav(t as Tab))}
      onClose={closeScreen}
      onPrefetch={(t) => prefetchTab(t as Tab)}
      quests={pcQuests}
      onClaimQuest={(id) => void claim(id)}
      over={!portPhase && (pcAdventure || (activeScreen === "summon" && $pcLayout))}
      battle={portPhase}
      onVillage={portPhase ? () => leaveFor("village") : goVillage}
      mapView={mapLive}
      regionView={regionLive || prepLive || pickBox}
      mapBehind={mapStage && activeScreen !== "dungeons"}
    />
  {/if}
  <!-- The launch event draws nothing over the village's top centre (the
       developer, 2026-10-29): the Event button's LIVE tag says it runs, and
       the Event window is the way in. -->
  <!-- The same one loading screen, layered over the village until Phaser has
       actually drawn it — the .battleload argument above, for the entrance
       instead of the fight. -->
  {#if villageWarming}
    <div class="battleload">
      <Loading message={loadingMsg} progress={loadingProgress} ceiling={loadingCeiling} done={villageWarmDone} onFinished={villageWarmFinished} />
    </div>
  {/if}
  <!-- Under a fight in the box the screen it was started from stays as it is, unseen and
       out of reach, and shows again when the fight is over. No box of its own: its
       layers keep their places in the page. -->
  <div class="homescreens" class:under={portPhase || pickBox} class:back={portBack} inert={portPhase || pickBox}>
  {#if activeScreen === "character" && pcHeroes && account}
    <PcHeroes
      {account}
      initialIndex={characterIndex}
      onClose={closeScreen}
      onIndexChange={(i) => (characterIndex = i)}
      onUnlockSpell={unlockSpell}
      onSetDefenseTeam={setDefenseTeam}
      onSetHeroFavorite={setHeroFavorite}
      onEquip={(id, gearId) => equipGear(id, gearId)}
      onUnequip={(id, slot) => void unequipGear(id, slot as GearSlot)}
      onSell={(gearId) => void sellGear(gearId)}
    />
  {/if}
  {#if activeScreen === "character" && !pcHeroes && characterView === "heroes" && account}
    <!-- The pair's front door. Both halves are DOM since 2026-09-18, so
         neither is kept mounted any more: that only ever existed to avoid
         re-booting a Phaser.Game, which no longer happens. -->
    <Heroes
      {account}
      initialIndex={characterIndex}
      onNavigate={(t) => { if (t === "village") closeScreen(); }}
      onOpenEquipment={(i) => { characterIndex = i; characterView = "equipment"; }}
      onIndexChange={(i) => (characterIndex = i)}
      onUnlockSpell={unlockSpell}
      onSetDefenseTeam={setDefenseTeam}
      onSetHeroFavorite={setHeroFavorite}
      onDevGrantGear={account.devTools ? devGrantGear : null}
    />
  {/if}
  {#if activeScreen === "character" && !pcHeroes && characterView === "equipment" && account}
    <!-- The DOM paperdoll. Not kept mounted like the Heroes scene beside it:
         there is no Phaser.Game to re-boot, so opening it is already cheap. -->
    <Equipment
      {account}
      initialIndex={characterIndex}
      onNavigate={(t) => { if (t === "heroes") characterView = "heroes"; else closeScreen(); }}
      onIndexChange={(i) => (characterIndex = i)}
      onEquip={(id, gearId) => equipGear(id, gearId)}
      onUnequip={(id, slot) => void unequipGear(id, slot)}
      onSell={(gearId) => void sellGear(gearId)}
    />
  {/if}
  {#if activeScreen === "profile"}
    <!-- the shared DOM modal (ui/Modal.svelte), like Ranking/Guild/Friends.
         Its gear button opens the Settings window. -->
    <Profile
      {account}
      viewing={viewingPlayer}
      onNavigate={(t) => {
        if (t === "settings") onNav("settings");
        else closeScreen(); // the house: always the village
      }}
      onBack={viewingPlayer ? backFromProfile : null}
      onAccountChanged={() => void refreshAccount()}
      onError={(message) => (error = playerError(message))}
    />
  {:else if activeScreen === "settings"}
    <!-- reached via Profile's gear button. The in-battle gear button opens
         CombatHudScene's own separate, internal Pause window instead (phase
         "battle" never renders activeScreen at all) — see that scene's own
         header comment. -->
    <Settings
      {account}
      onSignOut={signOut}
      onDeleteAccount={deleteMyAccount}
      hasPreviousAccount={!!account?.devTools && !!previousSession(localStorage)}
      onDevLogin={devLogin}
      onDevBack={devBack}
      onNavigate={(t) => { if (t === "village") closeScreen(); }}
      onBack={() => void onNav("profile")}
    />
  {:else if activeScreen === "summon"}
    <Summon {account} {lastPull} {lastBatch} busy={actionBusy} onSummon={summon} onSummonX10={summonX10} onClose={closeScreen} pc={$pcLayout} recent={recentPulls} />
  {:else if activeScreen === "dungeons"}
    <!-- fullscreen world map (like Summon/Profile — no Window frame) -->
    {#if contentLoading}
      <div class="fsload"><Loading message={contentLoadMsg} /></div>
    {:else if !contentPending}
      <Adventure
        {account} {dungeons} busy={actionBusy} {lastQuick}
        onStartBattle={startBattle} onQuickPlay={quickPlay} {dungeonCleared} onClimb={climbTower}
        onToggleTeam={toggleTeam}
        casualDifficulties={casualDiffs}
        {rankedQueue}
        casualEnergyCost={pvpConfig?.casualEnergyCost ?? 6}
        {pvpError}
        onCasualStart={casualStart}
        onRankedQueue={rankedJoin}
        onRankedLeave={rankedLeave}
        onArenaShop={() => void fromArena("shop", { shopTab: "arena" })}
        onLeaderboard={() => void fromArena("ranking")}
        onTrial={() => void fromArena("event")}
        loadTrial={() => api.trial()}
        onClose={closeScreen}
        onUnlockRegion={unlockRegion}
        onDevResetRegions={devResetRegions}
        onDevResetTutorial={devResetTutorial}
        quests={pcQuests}
        onClaimQuest={(id) => void claim(id)}
        onOpenQuests={() => void onNav("quests")}
        onMapLoadingChange={(l) => { advMapLoading = l; advMapShown = !l && activeScreen === "dungeons"; }}
        onView={(v) => (advView = v)}
        initialView={adventureView}
        resume={advResume}
        {battlesLeft}
      />
    {/if}
  {:else if activeScreen === "sacrifice"}
    <!-- The DOM Sacrifice Hall (same no-Window treatment as the Shop): left =
         the XP target, right = the roster, mini window = per-hero
         Sacrifice/Sell. Every reward number it shows comes from the server's
         own quote endpoints, never a client-side formula. -->
    <Sacrifice
      {account}
      onNavigate={(t) => { if (t === "village") closeScreen(); }}
      onSacrifice={sacrificeHeroes}
      onSell={sellHeroes}
      onQuoteSacrifice={quoteSacrifice}
      onQuoteSell={quoteHeroSale}
    />
  {:else if activeScreen === "upgrade"}
    <!-- The DOM Upgrade building (the Sacrifice Hall's treatment): ENHANCE
         and RARITY on one piece at a time. Every chance, cost and number it
         shows is the server's quote or the roll's own answer. -->
    {#if $pcLayout}
      <!-- The PC layout's own window, beside the village HUD (PcUpgrade.svelte). -->
      <PcUpgrade
        {account}
        onClose={closeScreen}
        onQuote={quoteUpgrade}
        onEnhance={(id) => upgradeRoll("enhance", id)}
        onRarity={(id) => upgradeRoll("rarity", id)}
      />
    {:else}
      <Upgrade
        {account}
        onNavigate={(t) => { if (t === "village") closeScreen(); }}
        onQuote={quoteUpgrade}
        onEnhance={(id) => upgradeRoll("enhance", id)}
        onRarity={(id) => upgradeRoll("rarity", id)}
      />
    {/if}
  {:else if activeScreen === "shop"}
    <!-- fullscreen Phaser Shop scene (like Adventure/Summon/character — no
         Window frame; the scene draws its own header/back-via-click-outside).
         The old DOM Shop.svelte has since been deleted — its own two dev
         cards (Test currency/Test gear) now live inside ShopScene's own
         PREMIUM tab instead (the developer's own explicit ask), and its real
         catalog buy flow is unchanged (same onBuy prop, same server call). -->
    {#if contentLoading}
      <div class="fsload"><Loading message={contentLoadMsg} /></div>
    {:else if !contentPending}
      <Shop
        {account} {catalog} initialTab={shopTab}
        onNavigate={(t) => { if (t === "village") closeScreen(); }}
        onBuy={buy}
        onDevGrant={devGrant}
        onDevGrantGear={devGrantGearAllTypes}
        tutorialScrolls={account.tutorial.current?.grant?.scrolls ?? null}
        onTutorialClaim={() => void claimTutorialScrolls()}
        daily={dailyShelf}
        onRefreshDaily={() => void refreshDaily()}
        onDailyBuy={(offerId) => void buyDaily(offerId)}
        onDailyDue={() => void api.dailyShop().then((v) => (dailyShelf = v), () => {})}
        onCatalogDue={() => void api.catalog().then((v) => (catalog = v), () => {})}
        {arenaShop}
        onArenaBuy={arenaBuy}
        keys={!(account.tutorial.active && account.tutorial.current)}
      />
    {/if}
  {:else if activeScreen === "quests"}
    <!-- The shared DOM modal, at its own position rather than the centre
         (the developer's own reference render). All THREE tabs
         (DAILY/WEEKLY/MONTHLY) are real, server-backed quests on the same
         claim calls; `quests` is `{daily,weekly,monthly}` (api.quests()). -->
    {#if contentLoading}
      <div class="fsload"><Loading message={contentLoadMsg} /></div>
    {:else if !contentPending}
      <Quests
        {account} {quests} busy={actionBusy}
        onNavigate={(t) => { if (t === "village") closeScreen(); }}
        onClaim={claim}
        onClaimAll={claimAllQuests}
      />
    {/if}
  {:else if activeScreen === "ranking"}
    <!-- the shared DOM modal (ui/Modal.svelte) — no Window frame, it draws its
         own smaller centred window over a dim. Real backend throughout
         (leaderboard.ts), same as the old DOM Leaderboard.svelte. -->
    {#if contentLoading}
      <div class="fsload"><Loading message={contentLoadMsg} /></div>
    {:else if !contentPending}
      <Ranking
        players={rankPlayers} guilds={rankGuilds} selfId={account?.id ?? null}
        onNavigate={(t) => { if (t === "village") closeScreen(); }}
        onOpenPlayer={openPlayerProfile}
        onOpenGuild={(id) => void openGuildDetail({ id }, account?.guild?.id === id, "ranking")}
      />
    {/if}
  {:else if activeScreen === "guild"}
    {#if contentLoading}
      <div class="fsload"><Loading message={contentLoadMsg} /></div>
    {:else if !contentPending}
      <!-- The PC layout draws the guild windows as the Guild Hall (the
           developer, 2026-10-18); the phone keeps its own. Same props. -->
      {@const GuildDetailWindow = $pcLayout ? PcGuildHall : GuildDetail}
      {@const GuildWindow = $pcLayout ? PcGuild : Guild}
      {#if guildDetail && detailGuild}
        <GuildDetailWindow
          guild={detailGuild} isMine={guildDetail.isMine} myAccountId={account?.id ?? null}
          {account}
          onSetGuildDefenseTeam={setGuildDefenseTeam}
          onLeave={() => { guildDetail = null; void leaveGuild(); }}
          onNavigate={() => closeScreen()}
          onBack={() => {
            const from = guildDetail?.from;
            guildDetail = null;
            if (from === "ranking") activeScreen = "ranking";
          }}
          onOpenPlayer={openPlayerProfile}
          initialTab={guildDetail.tab}
          onKick={kickGuildMember}
          onSetRole={setGuildRole}
          onTransfer={transferGuildLeadership}
          onDisband={() => void disbandGuild()}
          onSetDescription={setGuildDescription}
          descriptionMaxLen={guildConfig?.descriptionMaxLen ?? null}
          onSetPolicy={setGuildPolicy}
          onAcceptRequest={acceptGuildRequest}
          onDeclineRequest={declineGuildRequest}
          onInvite={inviteToGuild}
          onCancelInvite={cancelGuildInvite}
        />
      {:else}
        <GuildWindow
          {account} {myGuild} {guildConfig} {pendingRequests} invites={guildInvites} guilds={guildList}
          onNavigate={(t) => { if (t === "village") closeScreen(); }}
          onCreate={createGuild} onJoin={joinGuild} onLeave={leaveGuild}
          onAskToJoin={askToJoinGuild} onCancelJoinRequest={cancelGuildRequest}
          onAcceptInvite={acceptGuildInvite} onDeclineInvite={declineGuildInvite}
          onShowDetail={(g, isMine, tab) => { void openGuildDetail(g, isMine, "guild", tab); }}
        />
      {/if}
    {/if}
  {:else if activeScreen === "friends"}
    {#if contentLoading}
      <div class="fsload"><Loading message={contentLoadMsg} /></div>
    {:else if !contentPending}
      <Friends
        friends={friendsData}
        myName={account.name}
        onNavigate={(t) => { if (t === "village") closeScreen(); }}
        onAdd={addFriend} onAccept={acceptFriend} onDecline={declineFriend} onRemove={removeFriend}
        onMessage={(id, name) => void messageFriend(id, name)}
        onCancel={cancelFriendRequest} onClearRequests={clearFriendRequests}
      />
    {/if}
  {:else if activeScreen === "event"}
    <!-- The launch event, the Champion's Trial (src/game/trial.ts): the
         server's view, its queue and the Agent; the redeem row is real
         (onRedeem -> redeemCode() -> POST /api/redeem). -->
    {#if contentLoading}
      <div class="fsload"><Loading message={contentLoadMsg} /></div>
    {:else if !contentPending}
      <Event
        onNavigate={(t) => { if (t === "village") closeScreen(); }} onRedeem={redeemCode}
        pvpOpen={isArenaOpen(account)}
        loadTrial={() => api.trial()}
        myId={account.id}
        queue={rankedQueue?.status === "queued" ? { ...rankedQueue, at: rankedQueueAt } : null}
        error={pvpError}
        onFindOpponent={() => void trialFind()}
        onCancelSearch={() => void rankedLeave()}
        onChallengeAgent={(d) => void trialAgent(d)}
      />
    {/if}
  {:else if activeScreen && activeScreen !== "character"}
    <!-- "character" is excluded here — it renders through its own two blocks
         above (Heroes and Equipment), never this generic Window fallback. -->
    <Window title={SCREEN_TITLES[activeScreen]} {account} onClose={closeScreen}>
      {#if contentLoading}
        <Loading message={contentLoadMsg} />
      {/if}
    </Window>
  {/if}
  </div>
{/if}
<!-- The one element around the fight in either place: no box of its own on the whole
     screen, the box of combat/battlePort.ts in the map's cut-out. -->
<div class="battlehost" class:battleport={portPhase} class:fading={portFading}
  style:left={portPhase ? `${portBox.left}px` : null} style:top={portPhase ? `${portBox.top}px` : null}
  style:width={portPhase ? `${portBox.width}px` : null} style:height={portPhase ? `${portBox.height}px` : null}>
{#if phase === "loading" && portPhase}
  <Loading message={loadingMsg} progress={loadingProgress} ceiling={loadingCeiling} />
{:else if phase === "battle" && battle}
  <Battle
    {battle}
    pcHud={pcBattleHud}
    versus={pcBattleHud ? pcVersus : null}
    {busy}
    {autoOn}
    {speed}
    autoplayUnlocked={account?.autoplayUnlocked ?? false}
    devTools={account?.devTools ?? false}
    tutorialMark={account?.tutorial.active && !battleWarming && !locIntroHolding ? (account.tutorial.current?.mark ?? null) : null}
    tutorialRequiresChestTap={!!account?.tutorial.active
      && (account.tutorial.current?.targets ?? []).some((t) => t.id === "chest-open")}
    tutorialFight={!!account?.tutorial.active}
    grantedGear={tutorialGearDrop && tutorialGearDrop.battleId === battleId ? tutorialGearDrop.gear : null}
    {battleId}
    resumed={battleResumed}
    fightKey={pvpMode ? `${pvpMode}:${pvpMatchId}` : `pve:${battleId}`}
    {mapLabel}
    {battleName}
    bestKey={battleDungeonId ?? `tower-${battleArea}`}
    officialRegion={battleOfficial?.region ?? "nelychbo"}
    chapterBoss={!pvpMode && isChapterBossDungeon(battleDungeonId)}
    officialLocation={pvpMode ? null : (battleOfficial?.location ?? null)}
    arenaSceneKey={pvpMode ? pvpArenaScene : null}
    minigame={pvpMode ? minigameHooks : null}
    nextMinigame={pvpMode ? pvpNextMinigame : null}
    rankedClock={pvpMode === "ranked" && !!turnClock}
    pvpResult={pvpPanel}
    {futureWaveHeroIds}
    onSubmit={pvpMode ? pvpSubmit : submit}
    onToggleAuto={toggleAuto}
    onPlayed={onScreenPlayed}
    onSpeed={setSpeed}
    onExit={() => toLobby()}
    onForfeit={pvpMode ? () => void pvpForfeit() : null}
    onQuitFight={pvpMode ? null : () => void forfeitPve()}
    onPlayAgain={pvpMode ? null : () => (battleDungeonId ? startBattle(battleDungeonId, battleOfficial, battleDifficulty, battleIsland) : climbTower())}
    playAgainLock={pvpMode ? null : againLock}
    onSpritesReady={endWarm}
    startHeld={battleWarming || locIntroHolding}
    introVeil={!!locIntro && !battleWarming}
    tutorialHold={account?.tutorial.active && !pvpMode && !tutorialSkipsHere ? tutorialBattleHold(account.tutorial.current) : null}
    onPendingUnits={(p) => (warmPending = p)}
    onLoadProgress={(p) => grow(PREFETCH_SHARE + (1 - PREFETCH_SHARE) * p)}
    onInstakill={instakill}
    onInstalose={pvpMode ? () => void pvpDevEnd("lose") : null}
    onSetOneHp={setOneHp}
    onForceCrit={armForceCrit}
  />
  {#if pvpMode === "ranked" && turnClock && !pvpPanel && !battleWarming && !pcBattleHud}
    <TurnClock yourTurn={turnClock.yourTurn} endsInMs={turnClock.endsInMs} receivedAt={turnClock.at} opponentAway={turnClock.opponentAway} opponentLoading={turnClock.opponentLoading ?? false} />
  {/if}
  {#if pvpMode === "ranked" && foeAway && !pvpPanel && !battleWarming}
    <OpponentAway forfeitInMs={foeAway.forfeitInMs} receivedAt={foeAway.at} missed={foeAway.missed} maxMissed={foeAway.maxMissed} />
  {/if}
  <!-- The SAME <Loading> the phase="loading" branch renders, layered over the
       battle rather than replacing it — the player is meant to see one loading
       screen that ends when the scene is drawn, with no visible handover. It
       cannot BE phase="loading": the scene has to exist to report, and it only
       exists once <Battle> is mounted. .battleload therefore just supplies the
       full-bleed backdrop that branch gets for free, at a z-index above
       .battle's own 60 (.fsload, the tab-switch overlay, sits at 30 and would
       render underneath). -->
  {#if locIntro && !battleWarming}
    <LocationIntro
      intro={locIntro}
      short={locIntroShort}
      onShow={() => { playAudio("battle.start"); if (account && locIntro) markIntroSeen(account.id, locIntro.key); }}
      onRelease={() => (locIntroHolding = false)}
      onDone={() => (locIntro = null)}
    />
  {/if}
  {#if battleWarming}
    <div class="battleload">
      <Loading
        message={warmMessage}
        progress={loadingProgress}
        ceiling={loadingCeiling}
        action={warmStuck ? { label: "Continue anyway", onclick: continueAnyway } : null}
        done={warmDone}
        onFinished={warmFinished}
      />
    </div>
  {/if}
{/if}
</div>
{#if leaveAsk}
  <BattleLeaveDialog kind={leaveAsk.kind} pvp={!!pvpMode} onYes={leaveConfirmed} onNo={() => (leaveAsk = null)} />
{/if}

<style>
  .pickhost { display: contents; }
  .pickhost.going :global(:is(.rp-layer, .tp-layer)) { opacity: 0; transition: opacity 0.2s ease-in; pointer-events: none; }
  /* in the map's rectangle: what lies behind it as behind the region's screen, unblurred, under the same shade (Adventure.svelte .isle.over) */
  :global(html.pc) .pickhost.inbox :global(:is(.rp-layer, .tp-layer) > .ui-layer) { backdrop-filter: none; background: rgba(0, 0, 0, 0.18) !important; }
  .battlehost:not(.battleport) { display: contents; }
  .homescreens { display: contents; }
  /* The screen fades as the box comes up, and is gone by then. */
  .homescreens.under { visibility: hidden; transition: visibility 0s linear 0.2s; }
  .homescreens.under > :global(*) { animation: homescreen-out 0.2s ease-out both; }
  .homescreens.back > :global(*) { animation: homescreen-in 0.2s ease-out both; }
  @keyframes homescreen-out { from { opacity: 1; } to { opacity: 0; } }
  @keyframes homescreen-in { from { opacity: 0; } to { opacity: 1; } }
  /* No backdrop of its own: <Loading> paints the whole screen, and its fade at
     the end (`done`) must show what is underneath, not this. */
  .battleload {
    position: fixed; inset: 0; z-index: 70;
    display: grid; place-items: center;
  }
  /* Inline currency icon — the ResourceChips treatment (square box,
     object-fit: contain, sized off the line's own font). */
  .rewardtoast {
    position: fixed; top: 18px; left: 50%; transform: translateX(-50%); z-index: 160;
    display: flex; flex-direction: column; align-items: center; gap: 10px;
    padding: 14px 26px 16px;
    /* The in-game windows' navy (panelBackdrop.ts: BACKDROP_CENTRE/EDGE) and
       the kit's gold line, as ReportDialog draws them in CSS. */
    background: radial-gradient(farthest-corner at 50% 50%, rgb(3, 24, 50), rgb(1, 10, 21));
    border: 1px solid rgba(214, 176, 108, 0.55); border-radius: 12px;
    box-shadow: 0 10px 34px rgba(0, 0, 0, 0.6), inset 0 0 0 1px rgba(0, 0, 0, 0.6);
    animation: rt-in 0.35s ease-out;
  }
  @keyframes rt-in { from { opacity: 0; translate: 0 -12px; } }
  .rt-title {
    font-family: Cinzel, Georgia, serif; font-weight: 700; font-size: 20px; letter-spacing: 2px;
    text-transform: uppercase; color: #ffd982; text-shadow: 0 2px 6px rgba(0, 0, 0, 0.8);
  }
  .rt-row { display: flex; gap: 14px; }
  .rt-item {
    display: grid; grid-template-columns: auto auto; grid-template-rows: auto auto;
    column-gap: 8px; align-items: center;
    min-width: 108px; padding: 8px 12px;
    background: rgba(1, 10, 21, 0.55); border: 1px solid; border-radius: 8px;
  }
  .rt-item img { grid-row: 1 / 3; width: 34px; height: 34px; object-fit: contain; }
  .rt-item b { font-family: Cinzel, Georgia, serif; font-size: 19px; line-height: 1.1; }
  .rt-item span { font-size: 11px; letter-spacing: 1px; text-transform: uppercase; opacity: 0.85; }
  .rt-item.gold { color: #ffd982; border-color: rgba(255, 217, 130, 0.45); }
  .rt-item.silver { color: #dfe5ee; border-color: rgba(223, 229, 238, 0.4); }
  .rt-item.blue { color: #7cc4ff; border-color: rgba(124, 196, 255, 0.45); }
  /* Deliberately not the error colour: this is a wait, not a failure. */
  .throttled {
    background: #2a2415;
    border: 1px solid #7a6a2e;
    color: #f0e2b6;
    padding: 10px 12px;
    border-radius: 8px;
    margin-bottom: 14px;
  }
  :global(html.pc) .throttled { border-radius: 0; background: var(--ob-win); border-color: var(--ob-line2); color: var(--ob-ink); }
  /* fullscreen loading backdrop for the world-map screen */
  .fsload {
    position: fixed; inset: 0; z-index: 30; background: #06090f;
    display: grid; place-items: center;
  }
</style>
