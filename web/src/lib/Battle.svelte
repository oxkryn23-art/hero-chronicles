<script lang="ts">
  import type { BattleState, BattleEvent, SkillView, UnitView, UnitSnapshot, Element, GearInstance, MinigameView, MinigameChallenge, MinigameAnswer } from "./api";
  import { untrack } from "svelte";
  import { createEventQueue } from "./battleEvents";
  import { DEV_SCENES } from "./devScenes";
  import { shieldCanvas } from "./shieldCanvas";
  import MatchResult from "./arena/MatchResult.svelte";
  import { ELEMENT_GLOW, auraStrengthFor } from "./elementGlow";
  import { ATTACK_KIND_BY_ID, PROJECTILE_KIND_BY_ID } from "./attackKind";
  // RANGED_NO_FLIP moved to ./characterFacing (2026-09-03) — it sits next
  // to the FACT it is a policy over (PROP_ASYMMETRIC_IDS) and next to the
  // named exceptions (DELIBERATELY_FLIPPING).
  import { RANGED_NO_FLIP } from "./characterFacing";
  // Per-character impact-release timing — measured data about characters,
  // kept in its own module so characterCompleteness.test.ts can reach it.
  import { releaseFracFor } from "./combat/releaseFrac";
  import { fxItemsFor, isRainSkill, isBattleCry, landDelayOf, RAIN_TOTAL_MS, RAIN_UP_FRAC } from "./combat/spellLooks";
  import { isSideWide, skillSlotOf, swingClipFor, swingDurationMs, TAKE_WAIT_MS } from "./combat/swingClip";
  import { effectSoundOf, healSoundOf, REVIVE_SOUND, spellSoundOf, TICK_SOUNDS, VOICE_SFX, type SpellSound } from "./audio/spellCues";
  import { DEATH_VOICE, hitVoiceRotation, VOICE_IDS, voiceKindOf, type VoiceSfxId } from "./audio/voiceCues";
  import { addFloater, floaterFor, pruneFloaters, KILL_FLOAT_MS, type Floater } from "./combat/floaters";
  import { hitTimesMs, splitByHit } from "./combat/hitTiming";
  import {
    NO_SCREEN, settledScreen, shownAtb, shownDeadOnScreen, shownRaised, shownEffects, shownHp, shownTurns, withEvents, withTurnPlayed, withTurnStarted,
    type ScreenState,
  } from "./combat/screenState";
  import { play as playAudio, playMusic, stopMusic, fadeOutMusic, CUT_FADE_S, type Playing } from "./audio";
  import { RESULT_MUSIC_FADE_MS } from "./audio/levels";
  import { getSetting, setSetting, subscribeSettings } from "./settingsStore";
  import { killcamFor, killcamPace, lastDeathOf, warpAt, KILLCAM_MS, killcamDebtMs } from "./combat/killcam";
  // Fighter placement now goes through a real floor space (ground line +
  // perspective) instead of hardcoded viewport percentages. The numbers that
  // come out are identical — battleFloor.test.ts pins them against a verbatim
  // copy of the old layout() for every 1-4 x 1-4 x boss combination.
  import { slotGeom, createBattleFloor, BATTLE_GROUND } from "./battleFloor";
  // Movement engine, extracted in phase 2 and already proven in the Sprite Lab:
  // it owns the walk-up / hold / walk-back tween, the floor-space interpolation
  // and the depth-scale falloff. It knows nothing about this component.
  import {
    planAttack, startApproach, stepApproach, APPROACH_MS, RETURN_MS,
    MELEE_ANCHOR_X_PX, arrivalScaleMul,
    type ApproachTarget, type ApproachState,
  } from "./approachEngine";
  import HeroArt from "./HeroArt.svelte";
  import ChestReward from "./ChestReward.svelte";
  import { preloadChestPictures } from "./chestPictures";
  import MinigameCard from "./arena/MinigameCard.svelte";
  import { cardDue, cardDueInMs } from "./arena/minigameCountdown";
  import ArenaBlessings from "./arena/ArenaBlessings.svelte";

  /** What a finished PvP match shows instead of the PvE chest/defeat screens. */
  export type PvpResultPanel = {
    title: string;
    outcome: "win" | "lose" | "draw";
    /** `icon` names a /hud/ currency asset to draw before the value — it is a
     *  separate field rather than a glyph inside `value` precisely so the
     *  value can stay a plain number and the art can be a real <img>. */
    rows: Array<{ label: string; value: string; icon?: "gold" | "energy" }>;
    /** Why the result paid nothing, when it did not — shown under the rows. */
    note?: string | null;
  };
  import { itemIconUrl, materialIconUrl } from "./itemIcons";
  import { describeItem } from "./itemDescriptions";
  import type { GlowKind } from "./rarityGlow";
  // Buff vs debuff for the green/red pills above each HP bar. Imported from the
  // engine (src/types/entities.ts) rather than hand-copied: the copy that used
  // to live here claimed to mirror that set and did not — it was missing
  // dot-bleed, so a bleed rendered as a GREEN buff pill. Found live while
  // wiring the icons in (Dagerna's Crippling Slash applies it). Importing a
  // root module from web/ is precedented — SpriteLab.svelte pulls in the real
  // engine the same way — and entities.ts is types plus two Sets with no
  // imports of its own, so it costs the bundle nothing.
  import { DEBUFFS } from "../../../src/types/entities";
  // The engine's own ATB threshold, not a copy of the number: a unit acts at
  // atb >= this, so the bar's fill is atb/this. Same reason as DEBUFFS above,
  // and SpriteLab.svelte already imports it from the same module.
  import { ATB_THRESHOLD } from "../../../src/engine/state";
  // Shared with BattleSpriteScene.js, which runs the fade this budgets for.
  import { DEATH_FADE_MS } from "./combat/deathTiming";
  import type { HitBox } from "./combat/hitShape";
  // Per-DISPLAY-NAME sprite placement — measured data about characters, kept
  // in its own module so characterCompleteness.test.ts can assert every key
  // still names a live HeroTemplate. Consumers (manifestOffsetFor, offsetFor,
  // barAnchorPctOf) stay here.
  import { offsetOf, idOfDisplayName, sceneBodyFrac } from "./combat/contentOffset";
  import { meleeFront, lungeAt } from "./combat/meleeReach";
  import { BOX_BOTTOM_CONST, BOX_H, BOX_W } from "./combat/spriteLayout";
  import { readOfficialScene, projectFigureFeet, projectMap, arenaFormation, type OfficialScene, type FigureKind, depthScaleAt, sizeOf } from "./officialScene";
  import { backdropFor, lightFor } from "./battleBackdrop";
  import { backdropAspect, backdropFile } from "./backdropFile";
  import { lightOnCanvas, coverBox } from "./combat/groundShadow";
  import { FIELD_ASPECT, stageFracToField } from "./combat/fieldZone";
  import { portBackdrop, scenePictureBox, battleZones, keepInsideBox } from "./combat/battlePort";
  import { enemyFormation } from "./combat/enemyFormation";
  import { hasSheet, framesOf, fpsOf, isDirectional, charFracOf, defaultViewFor, artIdOf, type ViewName } from "./heroAnims";
  import BattleSpriteScene, { type SpriteUnit } from "./combat/BattleSpriteScene.svelte";
  // The Phaser combat HUD: gear/speed/auto/instakill + the skill row + the
  // TIME/MAP plates top-right (showTimeMap was false until 2026-09-02; the
  // running clock and the map coordinate now live there instead of a DOM
  // label — see the invocation below).
  // Mounted only while `battle.status === "awaiting"` — confirmed via
  // BattleState's own discriminated union (api.ts) that `status` has
  // exactly two values and never changes between waves (`wave` is a plain
  // number INSIDE the "awaiting" variant) — so this boots/destroys once per
  // battle, the same granularity as BattleSpriteScene itself, never once
  // per wave. This is the ONLY combat control UI (the old DOM corner
  // controls + skill circles, .corner.left/.skillbar, were retired
  // once the position:fixed rotation
  // bug below was confirmed fixed at every viewport ratio including
  // portrait, so there was no longer a "which UI shows" split to keep).
  import CombatHudScene from "./combat/CombatHudScene.svelte";
  import PcBattleHud from "./combat/PcBattleHud.svelte";
  import {
    timelineIds, logCut, logLines, estimateFor, hitsFor, hpGhost, logRounds, minigameMarkerAt, blessingsAt, blessingLines, blessingName, playedAt,
    type TimelineUnit, type DamageEstimate, type PcVersus, type PcAlly, type PcMinigameMark, type PcFigure, type Box,
  } from "./combat/pcBattle";
  import { skillReach, skillCooldown } from "./skillCard";
  import { skillDescription } from "./skillDescription";
  import { tilePortraitUrl } from "./bakedArt";
  import { avatarOf } from "./heroArt";
  import { typingInto } from "./hotkeys";
  import { tutTarget } from "./tutorial/targets";
  import { UI_ICON } from "./ui/uiIcons";
  import { withHeroXp, withLevelUps } from "./rewardHeroes";

  let {
    battle,
    busy = false,
    autoOn = false,
    speed = 1,
    autoplayUnlocked = false,
    devTools = false,
    /** The active tutorial step's `mark`, when it has one: "enemies" puts a
     *  downward arrow over every targetable enemy, "bars" highlights every
     *  unit's HP/turn bars. Null the rest of the time. */
    tutorialMark = null,
    /** The tutorial is on its "open the chest" step: the chest must wait for
     *  the player's own tap instead of opening itself. */
    tutorialRequiresChestTap = false,
    /** A fight played inside the tutorial: a loss there keeps its plain card,
     *  the tutorial's own way back (the server pays nothing for it). */
    tutorialFight = false,
    /** A piece handed over during THIS fight's victory by something other than
     *  the run itself - the tutorial's scripted ring. The reward panel shows it
     *  with the fight's drops; the run's own rewards never list it. */
    grantedGear = null,
    /** The server's own id for this fight. PRESENTATION ONLY: it picks which
     *  map the fight is drawn on when no scene is published (battleBackdrop.ts)
     *  and is read nowhere else. The battle SEED is deliberately not sent to a
     *  client at all — see that file. */
    battleId = null,
    resumed = false,
    fightKey = null,
    battleName = "",
    bestKey = "",
    officialRegion = "nelychbo",
    chapterBoss = false,
    hudSpeedAuto = true,
    pcHud = false,
    versus = null,
    sceneOverride = undefined,
    onSceneSlots = undefined,
    officialLocation = null,
    arenaSceneKey = null,
    mapLabel = null,
    minigame = null,
    nextMinigame = null,
    rankedClock = false,
    pvpResult = null,
    futureWaveHeroIds = [],
    onSubmit,
    onToggleAuto,
    onSpeed,
    onExit,
    onForfeit = null,
    onQuitFight = null,
    onPlayAgain = null,
    playAgainLock = null,
    onInstakill,
    onSetOneHp,
    onForceCrit,
    onInstalose = null,
    onSpritesReady = undefined,
    onPendingUnits = undefined,
    onLoadProgress = undefined,
    startHeld = false,
    tutorialHold = null,
    introVeil = false,
    onPlayed = undefined,
  }: {
    battle: BattleState;
    busy?: boolean;
    autoOn?: boolean;
    speed?: number;
    autoplayUnlocked?: boolean;
    devTools?: boolean;
    tutorialMark?: "enemies" | "bars" | null;
    tutorialRequiresChestTap?: boolean;
    tutorialFight?: boolean;
    grantedGear?: GearInstance | null;
    battleId?: string | null;
    /**
     * The fight was come back to (App's resumeFight: a reload, another
     * window): its log so far is NOT played again - the screen opens on the
     * server's state as it stands (its wave, HP, effects, whose turn) and only
     * what happens from here on plays.
     */
    resumed?: boolean;
    /**
     * Which fight this is (App: the dungeon's battle id, the Arena's match id). The HUD layer is built
     * again when it changes, so a fight that replaces another on this same screen - a ranked match found
     * while a dungeon's fight or result was up - never inherits the last one's settings or quit window.
     */
    fightKey?: string | null;
    /** Dungeon/floor display name for the victory screen title. */
    battleName?: string;
    /** Stable id for the local best-time record (e.g. the dungeon id). */
    bestKey?: string;
    /** Dungeon key for the Sprite Lab "official scene" lookup (`<region>-<location>-<part>`). */
    officialRegion?: string;
    /** A chapter's boss fight (regionStages' isChapterBossDungeon): its last
     *  wave's boss gets the boss bar. Any other last wave does not. */
    chapterBoss?: boolean;
    /** The HUD's speed row and AUTO (false: Try Spells - its own bar has them). */
    hudSpeedAuto?: boolean;
    /** The PC layout's battle HUD (combat/PcBattleHud.svelte) in place of the
     *  Phaser HUD's skills, speed and AUTO. App sets it on the PC layout,
     *  the tutorial's fight included (its steps point at the PC HUD's own
     *  targets there; its keys are off - `pcKeys`). */
    pcHud?: boolean;
    /** PvP on the PC HUD: who fights whom, and ranked's turn clock (App
     *  draws the phone's clock itself; on the PC HUD it is in this strip). */
    versus?: PcVersus | null;
    /** Which region-menu location (1..8) was played — gates + keys the official scene. */
    /** Try Spells' Layout panel: a draft scene shown in place of the published one (null: none at all). */
    sceneOverride?: OfficialScene | null;
    /** Which fighter stands in which scene slot, ally and enemy, in slot order. */
    onSceneSlots?: (slots: { ally: string[]; enemy: string[] }) => void;
    officialLocation?: number | null;
    /**
     * PvP: the published scene the server drew for the match (arenaMap.ts),
     * laid out as an arena (officialScene.ts arenaFormation) - the opponent's
     * heroes on its enemy spots at the location's hero scale. Null: the
     * default formation, as before.
     */
    arenaSceneKey?: string | null;
    /** The HUD's map coordinate ("1-3"), or null for a fight with no map
     *  (PvP) — then the HUD draws no map plate. Built in App.svelte, which is
     *  the only place that knows whether this is a dungeon, the Tower or PvP. */
    mapLabel?: string | null;
    /**
     * The Arena's minigame running now (src/game/minigame.ts) and what the
     * card asks the server: the challenge at its reveal, the answer. App owns
     * the requests; the card only plays. Null outside one, always in PvE.
     */
    minigame?: {
      view: MinigameView;
      receivedAt: number;
      fetchChallenge: () => Promise<MinigameChallenge | null>;
      submit: (answer: MinigameAnswer) => Promise<void>;
    } | null;
    /** The next minigame the server announced: the round it opens and its reward (the turn order marks it). */
    nextMinigame?: { round: number; reward: "fury" | "bulwark" | "haste" } | null;
    /** Ranked's turn clock is drawn over the fight on the phone: the blessing line goes under it. */
    rankedClock?: boolean;
    /** PvP only: replaces the PvE chest/defeat screens with the match result. */
    pvpResult?: PvpResultPanel | null;
    /** Bare monster ids this dungeon fields on a LATER wave (DungeonView's
     *  own `laterWaveHeroIds`) — a pure pass-through to BattleSpriteScene's
     *  own warmChars() (2026-08-29 warmUp fix), never read by anything in
     *  this file. Empty for PvP / Tower / a single-wave dungeon. */
    futureWaveHeroIds?: string[];
    onSubmit: (skillId: string, targetId: string) => void;
    onToggleAuto?: () => void;
    onSpeed?: (n: number) => void;
    onExit: () => void;
    /** The Arena: the pause window offers FORFEIT ("Forfeit?" YES / NO) in
     *  place of QUIT DUNGEON, and YES calls this - the server settles the
     *  match as a loss. Null (PvE): QUIT DUNGEON calls onQuitFight. */
    onForfeit?: (() => void) | null;
    /** PvE: QUIT DUNGEON gives the fight up - the server settles it as a loss
     *  and the new state shows the defeat screen (App's forfeitPve). Null (Try
     *  Spells, Sprite Lab): QUIT leaves through onExit. */
    onQuitFight?: (() => void) | null;
    onPlayAgain?: (() => void) | null;
    /** Why PLAY AGAIN cannot start now (App's energy lock), or null. */
    playAgainLock?: string | null;
    onInstakill?: () => void;
    onSetOneHp?: () => void;
    onForceCrit?: () => void;
    /** Dev-only LOSE (PvP): end the match now as a loss. Null = no button. */
    onInstalose?: (() => void) | null;
    /** Straight pass-through to BattleSpriteScene — this component does
     *  nothing with either. App.svelte holds the pre-battle loading screen
     *  until the first one fires and drives its bar from the second. */
    onSpritesReady?: () => void;
    /** Forwarded straight through to the sprite scene — see its own prop. */
    onPendingUnits?: (pending: { id: string; char: string; why: string }[]) => void;
    onLoadProgress?: (p: number) => void;
    /** True while the screen over the battle still loads it (App's
     *  `battleWarming`). Nothing plays and the clock does not run until it is
     *  false: the battle is mounted under the loading screen so its scene can
     *  load, and the first response's turns used to play out there unseen -
     *  an enemy's opening blows, the first deaths - before the player saw
     *  anything (the developer, 2026-10-11: "the game may start only once
     *  everything has loaded"). */
    startHeld?: boolean;
    /** The tutorial's bubble is open over this fight (App, `tutorialBattleHold`):
     *  `"all"` - no turn starts while the knight talks; `"enemies"` - the
     *  player's own turn plays (the step waits for their move) but no enemy's
     *  turn starts. Held at a turn's start, so a turn already playing ends
     *  (the developer, 2026-10-13: the enemies attacked while the tutorial's
     *  text was still running). */
    tutorialHold?: "all" | "enemies" | null;
    /** The location's chapter card is over the fight (App, LocationIntro): the
     *  bars over the heads, the turn arrows, the boss bar and the HUD are
     *  hidden under it and come in once it has gone. The map and the figures
     *  stay - the card stands over the real scene (the developer, 2026-11-02;
     *  from 2026-10-19 the figures were hidden too). */
    introVeil?: boolean;
    /** How much of the log the screen has PLAYED, each time it has played all
     *  it has (`screenSettled`): App's auto waits for it before asking the
     *  server for its next step (combat/autoPace.ts). */
    onPlayed?: (events: number) => void;
  } = $props();

  // The tutorial's chest waits for a press, and its ~3.5 MB of pictures arrived
  // too late on a slow connection: fetched while
  // the tutorial's fight is played, so VICTORY finds them in the cache.
  $effect(() => { if (tutorialFight) preloadChestPictures(); });

  // --- battle timer for the victory screen (TIME + local BEST) ---
  // from the moment the battle is shown, not from the moment it began to load,
  // to the moment its last beat has PLAYED (`resultReady`) - never to the
  // moment the server says it is over. On auto the next turn is asked for
  // without waiting for the replay, so the finished state lands seconds
  // before the screen gets there: "This Run" read 0.4-2 s after a whole fight
  // (2026-10-18, live at 1920 and on a phone).
  let startedAt = Date.now();
  // Restarted when the fight is SHOWN - held, then not - and never by an
  // effect that merely re-runs: a parent that hands its props over anew (a
  // test's rerender does) must not move the start to the last turn.
  let wasHeld = true;
  $effect(() => {
    const held = startHeld;
    if (!held && wasHeld) startedAt = Date.now();
    wasHeld = held;
  });
  let elapsed = $state<number | null>(null);
  let best = $state<number | null>(null);
  $effect(() => {
    if (!resultReady || battle.status !== "finished" || elapsed !== null) return;
    const ms = Date.now() - startedAt;
    elapsed = ms;
    if (battle.status === "finished" && battle.result.outcome === "win" && bestKey) {
      try {
        // `hc_best2:`: every `hc_best:` record was timed to the server's
        // finish (the bug above), so a real run could never beat one; they
        // are left where they are and not read (legacyBestTimes.ts still
        // moves them between dungeon ids, harmlessly).
        const k = `hc_best2:${bestKey}`;
        const prev = Number(localStorage.getItem(k) ?? NaN);
        best = Number.isFinite(prev) ? Math.min(prev, ms) : ms;
        localStorage.setItem(k, String(best));
      } catch { best = ms; }
    }
  });

  /* The HUD clock's own running time, in whole seconds (mm:ss — no
     milliseconds; the precise mm:ss.mmm figure and the personal best both
     stay in the victory screen, where a record belongs. In battle the clock
     is orientation, not a score). Same `startedAt` as `elapsed` above, so
     the two can never disagree: it runs until the fight has played on
     screen (`resultReady`), not until the server's state says it is over.
     Gated on a derived boolean rather than on `battle` itself: `battle` is
     replaced on every single turn, and reading it here would tear down and
     rebuild the interval each time. */
  let elapsedSec = $state(0);
  $effect(() => {
    if (resultReady) return;
    if (startHeld) { elapsedSec = 0; return; }
    elapsedSec = Math.floor((Date.now() - startedAt) / 1000);
    const id = setInterval(() => { elapsedSec = Math.floor((Date.now() - startedAt) / 1000); }, 1000);
    return () => clearInterval(id);
  });

  let selectedSkill: SkillView | null = $state(null);
  /** A cast waiting on its skill-check minigame (PvP only). */
  /** The Arena's minigame owns the screen: nothing is pressed or aimed under it. */
  const minigameOn = $derived(!!minigame || battle.status === "minigame");
  let lockMsg = $state(false); // red "autoplay locked" flash on tapping the locked A button
  function tapAuto() {
    if (!autoplayUnlocked) {
      lockMsg = true;
      setTimeout(() => (lockMsg = false), 1600);
      return;
    }
    onToggleAuto?.();
  }

  type RenderUnit = Pick<UnitView, "id" | "name" | "side" | "hp" | "maxHp" | "alive"> & {
    effects?: string[];
    atb?: number;
    // Only present while battle.status === "awaiting" (a live UnitView) — a
    // FINISHED battle's units come from UnitSnapshot (finalState), which has
    // no element field at all. See lastElementById below for what covers
    // that gap for the reward scene / a post-battle fighter render.
    element?: Element | null;
    /** An ally's hero instance (server-set, display-only): which hero it is,
     *  for the reward scene's level-ups. */
    instanceId?: string;
  };
  // floorX/floorY are the slot's position in BATTLE FLOOR SPACE (battleFloor.ts)
  // — nothing renders them yet; they are what a later phase interpolates along
  // when a fighter actually walks somewhere. left/top/scale are unchanged.
  /** `sizeMul`: the figure's own size within `scale` (a boss's BOSS_SCALE, a scene's scaleMult and size) - the rest is its depth */
  type Slot = { u: RenderUnit; left: number; top: number; scale: number; boss: boolean; official?: boolean; floorX?: number; floorY?: number; sizeMul?: number };

  // ELEMENT_GLOW moved to ./elementGlow.ts (2026-08-28, character-onboarding
  // revision, Phase 1) — was hand-duplicated here AND in
  // equipment/shared.js; now imported by both, one source of truth. See that
  // file's own comment for the color-provenance notes (pipetted icons, the
  // light/dark/earth exceptions) — not repeated here to avoid drifting again.
  /** CSS custom-property value for a unit's element aura; a zero-blur
   *  transparent shadow (never `none` — invalid inside drop-shadow()) when
   *  the unit has no element, so the --element-glow var is ALWAYS a valid
   *  drop-shadow() argument and the CSS never needs a null-check of its own. */
  function elementGlowVar(el: Element | null | undefined, char?: string): string {
    if (!el) return "0 0 0 transparent";
    // The blur and the alpha are the character's own (elementGlow.ts's
    // AURA_STRENGTH), defaulting to the 5px/cc every hero has always had.
    const { blurPx, alpha } = auraStrengthFor(char);
    return `0 0 ${blurPx}px ${ELEMENT_GLOW[el]}${alpha}`;
  }

  /**
   * Battle units carry only a display NAME; the art is keyed by heroId. Every
   * live hero/monster's own name lowercases to exactly its id (Dagerna →
   * dagerna, Flena → flena, Deathknight → deathknight, …), so this is
   * the whole mapping.
   *
   * There used to be an ID_BY_NAME override table for Aqua/Zephyr/Cinder/
   * Thorus — the display names of the 4 legacy starter templates removed in
   * Phase 2 — kept on the grounds that `.data/state.json`'s persisted replays
   * still held BattleResults with those names baked in, and a replay never
   * re-resolves against the current config.
   *
   * That is no longer true, checked rather than assumed: all 10 stored
   * replays name only live templates (Flena/Dagerna/Deathknight/Gargoyle/
   * Grayet/Lena/Ryass/Skeleton/Witch/Zombie) and the four legacy names appear
   * nowhere in the file. The store is a capped ring buffer
   * (config.replay.maxPerAccount = 10) and no template can produce those
   * names any more, so the old records were evicted and can never come back.
   * Independently: the replay-VIEWING UI still cannot render one at all —
   * App.svelte sets `replayDetail` but no template ever reads it — so even a
   * surviving record could not reach this component.
   */
  // THE SAME MAPPING contentOffset.ts uses, imported rather than repeated.
  // It was `name.toLowerCase()` in both files, which meant a display name with
  // a space produced an id nothing is registered under — and this one decides
  // whether a unit is drawn at all (spriteUnits drops anything hasSheet() says
  // no to), so Grave Digger was invisible in a fight rather than merely
  // mis-sized. See idOfDisplayName's own comment.
  const idOf = idOfDisplayName;


  // `manifestOffsetFor` / `offsetOf` / HERO_TARGET_PX / BOX_H_REF MOVED to
  // combat/contentOffset.ts (2026-09-21), unchanged — Sprite Lab's Spells tab
  // needs the same answer and a component's instance scope cannot be
  // imported. Imported at the top of this file.


  /**
   * Bars closer to the character: reuses the SAME measured CONTENT_OFFSET table
   * above (no new measurement needed — it already records exactly how much of
   * the 204px .spritewrap box is empty transparent padding, per character) to
   * anchor .barstack to the top of the character's own VISIBLE content
   * instead of the top of the (often much taller) empty box.
   *   topPad = 1 - heightFrac - bottomPad   (empty space above the head, as a
   *            fraction of the 204px box — e.g. Gargoyle 0.1912, ~39px;
   *            Skeleton 0.0017, ~0.3px — this is why a single fixed .barstack
   *            offset could never fit every character)
   * .barstack's own `bottom` is a distance from .fighter's BOTTOM edge, so the
   * anchor is expressed as (1-topPad)*100% — clamped so a future bad
   * measurement (heightFrac+bottomPad > 1) can never push it negative and
   * invert the bar's position. topPad=0 (any unmeasured character, via
   * DEFAULT_OFFSET) yields exactly "100%" — the original box-top anchor,
   * unchanged for every character not in the table above.
   *
   * `side` threaded through the same as offsetOf()'s own new manifest tier
   * needs it (defaultViewFor's ally/enemy split) — this is the main risk
   * the developer flagged for this round: heightFrac feeds BOTH the sprite's
   * own size (positionFor(), via spriteUnits) AND this bar gap, from the
   * exact same offsetOf() call, so the two can never drift apart from each
   * other the way an earlier round's Gargoyle bug once did.
   */
  const barAnchorPctOf = (s: Slot, side: "ally" | "enemy"): string => {
    const { bottomPad, heightFrac } = offsetFor(s, side);
    const topPad = Math.max(0, 1 - heightFrac - bottomPad);
    return `${((1 - topPad) * 100).toFixed(2)}%`;
  };

  /**
   * FALLBACK label per effect, shown only if the real icon fails to load.
   * The art (`/combat/<key>.png`, the developer's own set) is what normally
   * renders — see .pill below. Short text, never emoji (the developer,
   * 2026-10-03: no emoji anywhere in the UI); the fallback is strictly worse
   * than the art and exists only as a net.
   */
  const fxIcon: Record<string, string> = {
    "atk-up": "A+", "def-up": "D+", "spd-up": "S+", // buffs
    "atk-down": "A-", "def-down": "D-", "spd-down": "S-", "dot-poison": "PSN", "dot-burn": "BRN", "stun": "STN",
  };
  /**
   * Effect keys whose `/combat/<key>.png` failed to load, so the pill falls
   * back to its emoji. Mirrors what unitBar.ts's own drawIcon() does in the
   * Phaser bar (`iconImage()` + a text placeholder until the art decodes) —
   * same source path, same "art if it's there, glyph if it isn't" rule, and
   * the buff/debuff class keeps being carried by the frame around the icon
   * (unitBar draws a blue/red ring; here the pill's own green/red IS that
   * ring, so nothing extra is drawn).
   */
  let fxArtFailed = $state<string[]>([]);
  const markFxFail = (k: string) => { if (!fxArtFailed.includes(k)) fxArtFailed = [...fxArtFailed, k]; };
  const isDebuff = (e: string) => DEBUFFS.has(e);
  /**
   * How many .pill spans fit on ONE row of .pills before flex-wrap kicks in.
   * Since 2026-10-05 (the developer's variant A) a pill is as tall as the
   * whole bar, 21px, and the row starts --pills-lead (~7.8px) into .barshape's
   * 122px: 5 fit (113px of the 114px left), 6 wrap. A phone's 14px pill on
   * its 88px bar fits 5 too (78px of 80px), which is why a phone's pill is
   * 14px and not the strictly proportional 15px (4 would fit, and this one
   * constant would be wrong there). battlePills.test.ts recomputes both from
   * the CSS. .turnarrow's own position formula
   * (below, near .barshape) needs this to know how many pill ROWS to clear.
   * The engine's own EffectType union tops out at 10 distinct types per unit
   * (effects.ts: "one instance per type per unit") — Math.ceil(10/7) = 2, so
   * 2 rows is the real ceiling today, though this stays unbounded rather than
   * hardcoding that cap, so a future effect type doesn't silently reintroduce
   * the exact "quietly drifts" problem this was written to avoid.
   * Re-measure this constant live if .pill's size/gap or .barshape's
   * width ever change — battlePills.test.ts fails until it agrees. */
  const PILLS_PER_ROW = 5;
  /**
   * 2026-09-01 — ALWAYS reserves at least 1 row (`Math.max(1, ...)`), even at
   * 0 active effects, so .turnarrow sits at a FIXED height for the entire
   * battle instead of hopping up the instant a unit's first buff/debuff
   * lands. The alternative (reserve exactly the real row count, 0 included)
   * was tried first — it's what made the very first version of this feature
   * bob the arrow up and down every time a unit's effect count crossed a
   * row boundary, which is the actual thing being fixed here.
   * Chose 1 row over 2 after comparing both live: a unit almost never
   * actually reaches 8+ simultaneous effects (the only way to hit a 2nd
   * row), so reserving 2 rows unconditionally would leave a visibly bigger,
   * mostly-empty gap above the arrow for the ENTIRE common case just to
   * avoid a rare one; 1 row reads as a small, deliberate clearance instead
   * (screenshotted at 3x zoom, side by side, before deciding).
   * This does NOT ignore the rare 8+ case — it's a FLOOR, not a cap: a real
   * 2-row .pills block still grows pillsRows() past 1, and the arrow moves
   * up to clear it (confirmed live: 0 and 3 effects give the exact same
   * .turnarrow rect; 8 effects gives a different, higher one) — "the arrow
   * never moves" only holds for the common 0-7-effect range, by design. */
  const pillsRows = (count: number) => Math.max(1, Math.ceil(count / PILLS_PER_ROW));

  /**
   * The ATB bar's fill for one unit.
   *
   * The unit whose turn it is reads FULL for as long as it is acting, not the
   * near-empty leftover its `atb` actually holds. That is not cosmetic
   * rounding: `nextActor()` (src/engine/atb.ts) does `chosen.atb -=
   * ATB_THRESHOLD` at the moment it PICKS the actor, i.e. before the unit has
   * done anything, so by the time the client sees an `awaiting` state naming
   * that unit, its real atb is only the overflow. The bar therefore emptied
   * exactly when the player was watching that unit take its turn.
   *
   * Both sides — this says nothing about side, so an enemy on turn reads full
   * too.
   *
   * Keyed on `displayActorId` (2026-09-02, replayed turn order — see its own
   * comment below), NOT the static server `actorId`: the SAME reasoning that
   * put this fix here in the first place applies to every intermediate enemy
   * turn a single response can carry, not just the final one — `nextActor()`
   * subtracts ATB_THRESHOLD the instant ANY unit is picked, ally or enemy,
   * so an enemy's own bar would empty out early during exactly the beat
   * where it's visibly acting if this stayed on the static id. The two are
   * the SAME value once playback has caught up (see displayActorId's own
   * comment on why that convergence is guaranteed, not coincidental).
   *
   * No separate null guard is needed for "battle over / waiting on the
   * server": `displayActorId` is already null in both cases (see its own
   * $derived below) and no unit id is ever null, so nothing matches and
   * every bar falls back to its real atb — never a screen full of full bars.
   */
  function atbPct(u: RenderUnit): number {
    if (u.id === displayActorId) return 100;
    // the gauge as the replay has reached it (combat/screenState.ts)
    return Math.min(100, (shownAtb(u, screen, battleId, screenSettled) / ATB_THRESHOLD) * 100);
  }

  const log = $derived(battle.status === "finished" ? battle.result.log : battle.log);
  /** The battle is over AND every beat of it has played on screen (see logPlayed). */
  /**
   * A PvP match that ended OFF the board - a forfeit, either side's, or a
   * player gone too long: the server has settled it while the fight's own
   * state still awaits a move, so `battle.status` never leaves "awaiting".
   * Its result shows at once and the HUD goes; waiting for the board would
   * have left the player on a fight nobody can move in any more.
   */
  const endedOffBoard = $derived(!!pvpResult && battle.status !== "finished");
  const resultReady = $derived(endedOffBoard || (battle.status === "finished" && !sequencePlaying && logPlayed >= log.length));

  const nameMap = $derived.by(() => {
    const map = new Map<string, string>();
    // battle-start + every wave-start carry unit {id,name} for the log.
    for (const e of log) {
      if (e.type === "battle-start" || e.type === "wave-start") {
        for (const u of (e as BattleEvent & { units?: Array<{ id: string; name: string }> }).units ?? [])
          map.set(u.id, u.name);
      }
    }
    return map;
  });
  /**
   * KILLING BLOW FIX (2026-08-30, round 2 — visual only, real state is
   * untouched) — a killing blow used to have no animation at all. `battle` (incl. `battle.wave`/`battle.enemies`)
   * is reassigned ATOMICALLY, so without this, a killed enemy's slot
   * — and the whole background/theme, once a wave-start rides in the SAME
   * response — would vanish/advance before its own beat has even started
   * playing (measured: two killing hits in 712ms where a normal melee cycle
   * takes 1.88s).
   *
   * `visibleWave` is a CLIENT-tracked "which wave has the beat queue actually
   * REACHED" counter — deliberately NOT `battle.wave` (server truth, updates
   * the instant `battle` is reassigned, independent of animation progress).
   * Advanced ONLY by playBeat() itself, on the exact beat that carries the
   * wave-start event (see near playApproach() below) — `stage` (just below)
   * now reads THIS instead of `battle.wave` directly, so the background/
   * theme/official-scene lookup (both derived from `stage`) all wait for the
   * transition too, not just the corpse — the alternative (leaving `stage`
   * on `battle.wave`) would show the NEW wave's backdrop for the whole ~2.4s
   * hold while the OLD wave's own enemy is still visibly dying on top of it.
   * Reset to 1 on a battle-start beat (Play Again / a new dungeon run reusing
   * this SAME mounted component — App.svelte never remounts <Battle>, only
   * reassigns its `battle` prop — see playBeat()'s own battle-start branch).
   *
   * `dyingIds` holds ENEMY ids that are dead server-side (alive:false) but
   * still deliberately kept in the render list (enemiesForRender below) so
   * their own attacker's approach has a slot to walk to (playApproach's
   * slotOf) and their own `dead` clip has time to play.
   *
   * REMOVAL (2026-08-31, Bug 1 fix — corpses no longer reflow the formation
   * mid-wave): a corpse's OWN prior removal mechanism was a fixed-duration
   * timer (armed in markDying(), sized off deathClipMs) — the earlier
   * "playBeat()'s own awaited hold completing, or [a timer]... whichever
   * fires first" framing here was stale even before this change: a full-file
   * search found `removeDying()` had exactly ONE real caller (that timer);
   * playBeat()'s own `await sleep(...)` near playApproach() below paces the
   * BEAT QUEUE by the same duration, it never itself called removeDying().
   * That timer is gone now — a corpse's slot is held for the REST OF THE
   * CURRENT WAVE, cleared only by clearAllDying() at the next wave-start/
   * battle-start/component-teardown boundary (near playApproach() below).
   * This is the real parallel to how ally corpses already behave: `allies`
   * below has no alive filter at all and NEVER drops a dead ally from the
   * render list within one battle — enemies now follow the same "cleared
   * only at a natural boundary" rule, just with the next WAVE as that
   * boundary (since, unlike allies, the enemy roster is wave-scoped) instead
   * of "never" (since there's only one ally roster per battle). Trade-off,
   * accepted deliberately: a corpse stays fully visible for the rest of its
   * own wave instead of a few seconds — see reorderBossCenter() above for
   * the one other place this longer window mattered (boss selection must
   * ignore dead units now, not just in theory).
   *
   * NEVER carries an ally id — allies already persist in the render list
   * once dead (see `allies` below, no alive filter at all), so they need
   * none of this.
   */
  let visibleWave = $state(1);
  let dyingIds = $state<Set<string>>(new Set());

  /** Enemy id -> the wave it was introduced on (1 for battle-start's own
   *  initial roster — that wave has no wave-start log entry of its own, see
   *  engine/state.ts's initState — else the wave-start event that spawned
   *  it). Mirrors nameMap's own battle-start/wave-start iteration exactly,
   *  just building a wave number instead of a name. Allies never appear
   *  here (spawnNextWave only ever pushes "enemy"-side units) — irrelevant,
   *  since enemiesForRender's wave gate only ever reads this for enemies. */
  const waveOfUnit = $derived.by(() => {
    const map = new Map<string, number>();
    for (const e of log) {
      if (e.type === "battle-start") {
        for (const u of (e as BattleEvent & { units?: Array<{ id: string }> }).units ?? []) map.set(u.id, 1);
      } else if (e.type === "wave-start") {
        const wave = (e as BattleEvent & { wave?: number }).wave ?? 1;
        for (const u of (e as BattleEvent & { units?: Array<{ id: string }> }).units ?? []) map.set(u.id, wave);
      }
    }
    return map;
  });

  /** Enemy id -> the wave a revive raised it into (the last such, in the log's
   *  order) - read as waveOfUnit is, off the same events. */
  const raisedWaveOf = $derived.by(() => {
    const map = new Map<string, number>();
    let wave = 1;
    for (const e of log) {
      if (e.type === "wave-start") wave = (e as BattleEvent & { wave?: number }).wave ?? wave + 1;
      else if (e.type === "unit-revived") map.set(String((e as BattleEvent & { unitId?: unknown }).unitId), wave);
    }
    return map;
  });

  // The wave ON SCREEN - the beat queue's, never the server's status. It was
  // `visibleWave` only while the battle awaited and 0 once it was finished,
  // and on auto the server finishes long before the queue has played the
  // fight: the client asks for the next turn without waiting for the last
  // one's beats. The finish then landed while wave 1 was still on screen, the
  // scene lookup fell back to the stage remembered from the last awaiting
  // state (1) and waves 2 and 3 were fought on wave 1's map and slots - the
  // lich came on the map of the wave before (the developer, 2026-10-17;
  // recorded with tools/dungeon_walk on every Nelychbo row on auto whose
  // waves have maps of their own), and the travel banner read "Stage 0".
  // After the fight it stays on the last wave played, which is what the
  // victory screen covers.
  const stage = $derived(visibleWave);
  // Boss styling (centre + 👑 + enlarge) applies ONLY on the final stage - the
  // one ON SCREEN (2026-10-04). `battle.lastWave` is the server's, and on auto
  // one response can run on into the last wave while the queue still plays
  // the first: wave 1's formation then took the boss layout, and its tankiest
  // enemy - a corpse already - was enlarged and moved down 25 px
  // (tools/battle_positions, nelychbo-2). The last wave is the server's
  // current one once the queue has reached it; after the fight, the last one
  // the log started.
  const lastWaveStarted = $derived(Math.max(1, ...waveOfUnit.values()));
  const lastWave = $derived(battle.status !== "finished"
    ? battle.lastWave && visibleWave >= battle.wave
    : visibleWave >= lastWaveStarted);
  // "Remember it before battle.status leaves awaiting", for the per-unit
  // combat element: a FINISHED
  // battle's units come from UnitSnapshot (finalState), which carries no
  // element at all (only UnitView, the live/awaiting shape, has it) — so
  // the reward scene (built after the battle ends) and a post-battle fighter
  // render would otherwise silently lose every element the instant the fight
  // is won/lost. A unit's element never changes mid-battle, so snapshotting
  // it once per id while it's still available is exact, not an approximation.
  //
  // Plain (non-$state) object, mutated in place — NOT reactive, on purpose.
  // A $state version, read via {...lastElementById} inside the SAME effect
  // that writes a new value back to it, would self-trigger forever: spreading
  // subscribes the effect to every key already in it, so its own write would
  // re-run it. A plain object sidesteps that entirely, and correctness
  // doesn't need reactivity here anyway — every reader of this memo only ever
  // falls back to it once battle.status has LEFT "awaiting", by which point
  // this effect has already stopped writing and the values are stable.
  const lastElementById: Record<string, Element | null> = {};
  $effect(() => {
    if (battle.status === "finished") return;
    for (const u of [...battle.allies, ...battle.enemies]) lastElementById[u.id] = u.element ?? null;
  });
  // The server's boss mark (UnitView.boss) the same way: a finished battle's UnitSnapshot has none,
  // and the boss must not change at the result (combat/enemyFormation.ts).
  let bossIds = $state.raw<ReadonlySet<string>>(new Set());
  $effect(() => {
    if (battle.status === "finished") return;
    const marked = battle.enemies.filter((u) => u.boss).map((u) => u.id);
    if (marked.some((id) => !bossIds.has(id))) bossIds = new Set([...bossIds, ...marked]);
  });
  // OFFICIAL SCENE (published from Sprite Lab's "Make live", per-browser
  // localStorage, keyed by region+stage). When one exists for the stage the
  // player is on, its authored BACKGROUND replaces the default graveyard art —
  // this is the first "the real location in the dungeon is set from Sprite Lab"
  // slice (positions/figures are a later, careful pass). Absent → the default
  // per-stage backdrop, so combat never depends on a scene being published.
  // scene key = <dungeon>-<location>-<part>: dungeon = officialRegion, location =
  // the region-menu row played (officialLocation), part = the wave (n). Only look
  // up when a location is set (Adventure region battles) — Tower/quickplay pass
  // none, so they always use the default arena.
  // The scene of the wave on screen (`stage`), its background, figure
  // positions and sizes together - through the victory/defeat overlay too,
  // which renders over this same still-visible scene.
  const sceneStage = $derived(stage);
  const officialSceneFor = (n: number): OfficialScene | null => {
    if (arenaSceneKey) {
      const s = readOfficialScene(arenaSceneKey);
      return s ? arenaFormation(s) : null;
    }
    return officialLocation ? readOfficialScene(`${officialRegion}-${officialLocation}-${Math.max(n, 1)}`) : null;
  };
  // Try Spells' Layout panel shows its draft in place of the published scene (`sceneOverride`)
  const officialScene = $derived(sceneOverride !== undefined ? sceneOverride : officialSceneFor(sceneStage));
  // A published scene brings its own background AND its own figure placement
  // (applyOfficial below), and those two only ever travel together. With none
  // — which is every battle today, the scene store being empty — the backdrop
  // comes from the developer's own map pool and the figures stand where
  // slotGeom() puts them, exactly as they did over the three arena JPGs this
  // replaces. See battleBackdrop.ts.
  const stageBgUrl = $derived(officialScene?.bg ?? backdropFor(battleId) ?? "");
  $effect(() => {
    if (!inPort) return;
    portBackdrop.set(stageBgSrc || null);
    return () => portBackdrop.set(null);
  });

  // --- OFFICIAL FIGURE PLACEMENT (the "Sprite Lab → in-game location" wiring):
  // when the published scene for this stage has placed figures, the real
  // combatants stand on those authored spots + sizes, and the background is
  // repositioned to match the SAME flat-ortho camera the Sprite Lab used, so
  // figures sit correctly ON the map. Needs the live viewport aspect + the bg
  // image's aspect; until both are known (or no figures are placed) everything
  // falls back to the default arena, so combat is never blocked. ---
  let stageEl = $state<HTMLDivElement | null>(null);
  /** The field: the 1920x1080 layer the figures stand on (combat/fieldZone.ts). */
  let fieldEl = $state<HTMLDivElement | null>(null);
  let stageW = $state(0);
  let stageH = $state(0);
  let mapAspect = $state(0);
  /** This fight stands in the map's rectangle (combat/battlePort.ts). */
  let inPort = $state(false);
  /** The canvas HUD, whose pause window the cog of PcBattleHud opens in the box. */
  let hudScene = $state<{ pressGear: () => void } | null>(null);
  // measure the viewport via getBoundingClientRect on mount + window resize
  // (NOT bind:clientWidth — that needs ResizeObserver, which jsdom lacks)
  $effect(() => {
    if (!stageEl) return;
    const measure = () => { if (stageEl) { inPort = !!stageEl.closest(".battleport"); stageW = stageEl.clientWidth; stageH = stageEl.clientHeight; } };
    measure();
    window.addEventListener("resize", measure);
    // the box of combat/battlePort.ts takes its new size after the window's event
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(stageEl);
    return () => { window.removeEventListener("resize", measure); ro?.disconnect(); };
  });
  $effect(() => {
    const url = officialScene?.bg;
    if (!url) { mapAspect = 0; return; }
    // a listed map's shape is known without loading it (backdropFile.ts): no second download of the full file
    const known = backdropAspect(url);
    if (known) { mapAspect = known; return; }
    const img = new Image();
    img.onload = () => { if (img.naturalHeight > 0) mapAspect = img.naturalWidth / img.naturalHeight; };
    img.src = url;
  });
  const stageAspect = $derived(stageH > 0 ? stageW / stageH : 0);
  // THE FIELD (combat/fieldZone.ts, 2026-10-13): the figures stand on a 1920x1080 layer drawn
  // scaled into the stage's largest 16:9 zone, so the map they stand on is projected for the
  // FIELD's aspect - the composition Sprite Lab authors - whatever the window's is. In the fight's box
  // figures on a published scene (an Arena map, a dungeon's wave) stand on the whole screen's field
  // scaled by the box's height, so each keeps its spot on the picture; a fight with no scene fills
  // the box (fillZone) - battlePort.ts battleZones, 2026-11-10. `pictureZone` places the picture.
  const viewAspect = $derived(stageAspect > 0 ? FIELD_ASPECT : 0);
  const officialActive = $derived(
    !!officialScene && viewAspect > 0 && mapAspect > 0 &&
    ((officialScene.heroes?.length ?? 0) > 0 || (officialScene.enemies?.length ?? 0) > 0),
  );
  const zones = $derived(battleZones(stageW, stageH, inPort, officialActive));
  const zone = $derived(zones.figures);
  const pictureZone = $derived(zones.picture);
  // bg geometry that replicates the ortho crop, in % of the FIELD (the figures' box)
  const mapGeom = $derived(officialActive ? projectMap(officialScene!.cam, viewAspect, mapAspect) : null);
  // ...and the box the PICTURE is drawn in, in % of the STAGE: mapGeom where the field lies on the
  // stage, grown to cover the stage (no bars, 2026-10-12). The figures stay on mapGeom - see coverMapBox.
  // In the fight's box too, kept to the picture's shape (battlePort.ts pictureBox).
  // (battlePort.ts scenePictureBox: Sprite Lab draws its picture from the same call)
  const bgGeom = $derived(mapGeom ? scenePictureBox(mapGeom, pictureZone, stageW, stageH, inPort) : null);

  // THE MAP'S LIGHT ON THE FIGURES' CANVAS (2026-10-08, shadows round 2). A map painted with a sun
  // or a moon names it in its index entry (battleBackdrop.ts lightFor); the figures' canvas covers
  // the stage, as the backdrop does, so the light's point is found where the picture is drawn -
  // placed by a published scene (bgGeom) or `object-fit: cover` over the stage, for which the
  // picture's own aspect is needed. Null - and every shadow straight down - until all of it is known.
  let bgAspect = $state(0);
  $effect(() => {
    const url = stageBgUrl;
    if (!url || !lightFor(url)) { bgAspect = 0; return; }
    const known = backdropAspect(url);
    if (known) { bgAspect = known; return; }
    const img = new Image();
    img.onload = () => { if (img.naturalHeight > 0) bgAspect = img.naturalWidth / img.naturalHeight; };
    img.src = url;
  });
  const shadowLight = $derived.by(() => {
    const light = lightFor(stageBgUrl);
    if (!light || !(stageAspect > 0)) return null;
    // where the picture is on the STAGE, in its fractions...
    const box = bgGeom
      ? { left: bgGeom.leftPct / 100, top: bgGeom.topPct / 100, width: bgGeom.widthPct / 100, height: bgGeom.heightPct / 100 }
      : bgAspect > 0 ? coverBox(stageAspect, bgAspect) : null;
    // ...and so on the figures' canvas, which is the field's
    return box ? lightOnCanvas(light, stageFracToField(box, zone, stageW, stageH)) : null;
  });
  // THE MAP'S FILE (backdropFile.ts, 2026-11-10): its half-size copy where the picture is drawn no wider in device
  // pixels than the copy - measured on the stage once it has a size, from the window before that - else the full
  // JPEG, kept once fetched.
  let bgFetched: { url: string; src: string } | null = null;
  const stageBgSrc = $derived.by(() => {
    const url = stageBgUrl;
    if (!url) return "";
    const aspect = backdropAspect(url) || FIELD_ASPECT;
    const w = stageW > 0 ? stageW : window.innerWidth, h = stageH > 0 ? stageH : window.innerHeight;
    const cssPx = bgGeom && stageW > 0 ? (stageW * bgGeom.widthPct) / 100 : Math.max(w, h * aspect);
    const prev = bgFetched?.url === url ? bgFetched.src : null;
    const src = backdropFile(url, cssPx * (window.devicePixelRatio || 1), prev);
    return src;
  });
  $effect(() => { bgFetched = stageBgUrl ? { url: stageBgUrl, src: stageBgSrc } : null; });
  // a published scene's own shadow, as Sprite Lab set it for the location (opacity, size)
  const shadowStyle = $derived(officialScene?.shadow ?? null);
  // override a base slot's position/size from a published figure (feet-anchored).
  // NOTE (responsiveness pass, 2026-08-25): the figure is now positioned as a
  // fraction of mapGeom —
  // mathematically identical output to the old viewAspect-only call for any
  // cam value (see officialScene.test.ts). Since 2026-10-12 the picture is
  // drawn in bgGeom, mapGeom grown to cover the stage; on a view the map
  // already covers (16:9) the two are the same box.
  function applyOfficial(base: Slot, fig: OfficialScene["heroes"][number] | undefined, kind: FigureKind): Slot {
    if (!officialActive || !fig || !mapGeom) return base;
    const p = projectFigureFeet(officialScene!, fig, mapAspect, mapGeom, kind);
    // in the box, never with its bar past the box's side (battlePort.ts keepInsideBox)
    const left = inPort ? keepInsideBox(p.leftPct, zone, stageW) : p.leftPct;
    return { ...base, left, top: p.topPct, scale: p.scale, official: true, sizeMul: fig.scaleMult * sizeOf(officialScene!, kind) };
  }
  /**
   * A fighter's offsets and body height - the one place the sprite's size, the
   * HP bar over its head and the melee reach read them. A figure placed by a
   * published scene stands as tall against the map as Sprite Lab draws it
   * (sceneBodyFrac, 2026-10-16: it stood at 0.556 of that); one in a fight
   * with no scene keeps BODY_HEIGHT_FRAC.
   */
  function offsetFor(s: Slot, side: "ally" | "enemy") {
    const o = offsetOf(s.u.name, side);
    return s.official && mapGeom ? { ...o, heightFrac: sceneBodyFrac(mapGeom.heightPct) } : o;
  }

  // Per-stage "map": each stage gets its own backdrop + area name so advancing a
  // stage feels like travelling to a new area (the boss stage gets the red lair).
  type Theme = { skyTop: string; skyBot: string; glow: string; floorA: string; floorB: string };
  // Distinct per-stage colours so the map clearly changes: GREEN → RED → YELLOW.
  const THEMES: Theme[] = [
    { skyTop: "#163d1c", skyBot: "#2c6a33", glow: "#5fd06a", floorA: "#4f9a4f", floorB: "#1c4a1f" },
    { skyTop: "#3d1620", skyBot: "#6a2630", glow: "#e0566a", floorA: "#9a4150", floorB: "#3a141c" },
    { skyTop: "#3d3416", skyBot: "#6a5a23", glow: "#f0cc4a", floorA: "#a89441", floorB: "#3a3014" },
  ];
  const theme = $derived(
    lastWave && stage > 1 ? THEMES[2]! : THEMES[Math.min(Math.max(stage - 1, 0), 1)]!,
  );

  // Stage-change "travel" overlay: fades through a banner on a wave advance.
  // RETIMED (2026-08-30, killing blow fix, round 2) from a reactive $effect
  // watching `stage` — which fired the INSTANT `battle` was reassigned,
  // before the previous wave's own final beat (incl. a killing blow) had
  // even started playing — to an imperative call, triggerTravelVeil() (near
  // playApproach() below, where it's fired from playBeat()'s own wave-start
  // beat detection: the same place visibleWave itself advances now). The
  // old effect's "a fresh battle reset to stage 1" case (`seenWave`, removed
  // — no longer needed) is now handled by playBeat()'s own battle-start
  // branch (visibleWave = 1, no veil) — unchanged behaviour, just triggered
  // from the queue instead of guessed at reactively.
  let transitioning = $state(false);
  let transitioningT: ReturnType<typeof setTimeout> | undefined;

  const units = $derived.by<RenderUnit[]>(() => {
    if (battle.status !== "finished") return [...battle.allies, ...battle.enemies];
    return battle.result.finalState as UnitSnapshot[];
  });
  // `enemies` = the REAL, alive-only list — targeting only (pickSkill's own
  // "all-enemies" case below) and anything else that must never see a
  // corpse. What actually APPEARS on screen is enemiesForRender, just below
  // — it deliberately keeps a just-killed enemy rendering for the REST OF
  // THE CURRENT WAVE (not just its own death animation — see visibleWave/
  // dyingIds's own doc comment above for the full "why", incl. the Bug 1
  // fix that changed this from a fixed few-second hold to "until the next
  // wave boundary"). Dead ALLIES stay lying on the ground forever (no filter
  // here at all — a future revive spell or item can bring them
  // back), unchanged by any of this — and, since this same slice, the real
  // parallel enemiesForRender's own corpse-retention is now modeled on.
  const allies = $derived(units.filter((u) => u.side === "ally"));
  const enemies = $derived(units.filter((u) => u.side === "enemy" && u.alive));
  /** What enemySlots (below) actually renders: EVERY enemy of the wave the
   *  beat queue has REACHED (visibleWave — never a not-yet-visible next-wave
   *  enemy, "a dead unit must not carry over" applies both ways), alive or
   *  dead, from that wave's start to its end. `?? 1` covers a unit with no
   *  waveOfUnit entry (shouldn't happen — every unit is introduced via
   *  battle-start or wave-start — but never crash render on a data gap).
   *
   *  NOT "alive or in dyingIds" (2026-10-04). `units` is the server's state
   *  AFTER every turn of the response, while the beat queue is still playing
   *  those turns: an enemy that dies in a later beat is already `alive:
   *  false`, and it entered dyingIds only when its own death beat began. In
   *  between it was in neither, so it left the formation, every other slot
   *  was laid out again for one figure fewer, and at its death beat it came
   *  back - into whatever slot the new order gave it. Recorded on the
   *  tutorial row (tools/battle_positions): a dead gravedigger crossed the
   *  formation five times, 344 -> 400 -> 560 -> 800 -> 1040 -> 400 px, and a
   *  living witch with it. The wave's roster is fixed, so its slots are. */
  //
  //  AN EARLIER WAVE'S UNIT RAISED INTO THIS ONE BELONGS TO IT (the lich,
  //  2026-10-09): a revive raises the fallen of every wave into the current
  //  one (raisedWaveOf, from the log), and joins the formation once the
  //  screen has played its raising (shownRaised, combat/screenState.ts) - the
  //  server's `u.alive` is true from the moment the response lands, while the
  //  queue may still be playing the turns before it. From then on it is part
  //  of the roster like the wave's own: dead again, it lies where it stood
  //  and no slot moves (recorded on auto, nelychbo-2: until this, each raised
  //  one's second death re-laid the line). The formation is laid out again
  //  once, for the roster the raising made.
  const enemiesForRender = $derived(
    units.filter((u) => {
      if (u.side !== "enemy") return false;
      const wave = waveOfUnit.get(u.id) ?? 1;
      return wave === visibleWave
        || (wave < visibleWave && raisedWaveOf.get(u.id) === visibleWave && shownRaised(u, screen, battleId, screenSettled));
    }),
  );
  /** Dead ON SCREEN, on either side: from the blow that killed it
   *  (combat/screenState.ts - `unit-defeated` rides the killing hit's own
   *  segment), never ahead of it. `u.alive` is the server's state after the
   *  whole response, ahead of the beats still playing - an ally read it until
   *  2026-10-05. An enemy read its death BEAT until 2026-10-09 (markDying, at
   *  the beat's start): its bars, its SPD gauge and its standing pose went as
   *  the killer began to walk or draw, while the arrow was still in the air -
   *  recorded on auto in the official dungeons, every kill 140-960 ms ahead
   *  of its number (tools/battle_positions --trace). markDying still records
   *  each death beat (the dev hook, `__battle.dyingIds`); it no longer
   *  decides what is drawn. */
  function shownDead(u: RenderUnit): boolean {
    return shownDeadOnScreen(u, screen, battleId, screenSettled);
  }
  /** A fighter still standing ON SCREEN - who may walk up and strike. */
  const standing = (id: string): boolean => {
    const s = slotOf(id);
    return !!s && !shownDead(s.u);
  };

  const actorId = $derived(battle.status === "awaiting" ? battle.actorId : null);
  const skills = $derived(battle.status === "awaiting" ? battle.availableSkills : []);
  // Skill circles show ALL the actor's skills (incl. on-cooldown, with turns left);
  // fall back to just the castable ones if the server didn't send actorSkills.
  // Basic attack (lowest base cooldown) sits leftmost.
  const skillCircles = $derived(
    [...(battle.status === "awaiting" ? (battle.actorSkills ?? battle.availableSkills) : [])]
      .sort((a, b) => a.cooldown - b.cooldown),
  );

  // Turn order markers: GREEN arrow over the unit acting now, YELLOW over whoever
  // acts next. The "next" unit comes from the SERVER (`peekNextActor`, the
  // engine's own rule) — it used to be derived here as "the alive unit with the
  // highest atb", which is a genuinely different rule: the engine picks whoever
  // needs the fewest ticks to reach 1000, so a faster unit that is further back
  // beats a slower one that is further along. Measured over 23034 real turns,
  // the two disagreed on 7.5% of them (8.7% in hellvorge-1), i.e. the yellow arrow
  // regularly pointed at a unit that did not then act. The client cannot fix
  // this locally — a UnitView carries `atb` but no `spd`.
  const nextId = $derived.by<string | null>(() => {
    if (battle.status !== "awaiting") return null;
    const id = battle.nextActorId ?? null;
    // Guard the render, not the rule: only draw the arrow if that unit is still
    // on screen and alive (a stale id must never highlight a corpse).
    return id && units.some((u) => u.id === id && u.alive) ? id : null;
  });

  // ── REPLAYED TURN ORDER (2026-09-02, the engine stays untouched) ──────────
  // `actorId`/`nextId` above are the server's single static snapshot — correct
  // for the FINAL decision point, but frozen there: one /actions response can
  // carry several already-resolved enemy turns (resolveManual replays until it
  // needs the next PLAYER decision — manual.ts is untouched, still only ever
  // stops for "ally"), and today those enemy turns just silently happen while
  // actorId/nextId sit still. The fix is entirely down here: every turn-start
  // is ALREADY logged for every actor regardless of side (runTurn, src/engine/
  // turn.ts, unconditionally), and toBeats() ALREADY gives every turn-start its
  // own beat (BEAT_BREAK includes it) — so replaying the turn-order arrows
  // needs no new server data, just watching the SAME beat queue this file
  // already drains.
  //
  // `turnOrder` is a cheap re-derive off `log`, not an incrementally-built
  // array — a brand-new battle (Play Again reusing this mounted component)
  // is then handled for free: the moment `battle` reassigns, `log` (and so
  // `turnOrder`) already reflects the NEW battle's own turn-starts, with no
  // separate "was this a reset?" detection needed here.
  const turnOrder = $derived.by<string[]>(() =>
    log
      .filter((e) => e.type === "turn-start")
      .map((e) => String((e as BattleEvent & { unitId: string }).unitId)),
  );
  /**
   * How many of `turnOrder`'s entries have actually PLAYED — advanced by
   * playBeat() itself (see its own comment) the instant a turn-start beat
   * BEGINS, not when the data arrives, so the markers below move in step
   * with animation, not with the network. Reset on battle-start alongside
   * visibleWave/clearAllDying() — same spot, same "a new battle reusing this
   * component must not carry over the old one's state" reason. A stale value
   * left over for the one render before that reset runs (turnCursor from the
   * OLD battle, turnOrder already the NEW one's) is safe: `turnOrder[i]` is
   * simply `undefined` out of range, and both derived below already treat
   * that as "no arrow" rather than crashing — never worth a synchronous
   * cross-effect reset just to close a one-frame gap nobody can see.
   */
  let turnCursor = $state(0);
  /**
   * GREEN — whichever unit's turn-start beat is CURRENTLY playing. Converges
   * to the real `actorId` on its own once playback catches up to the tail:
   * runTurn() (src/engine/turn.ts) logs a unit's own turn-start BEFORE ever
   * asking decide() for its action, so the LAST turn-start in the log IS the
   * actor the player is now being asked to decide for — turnOrder's own last
   * entry and `battle.actorId` are the same id by construction, not by luck.
   */
  const displayActorId = $derived(
    battle.status !== "finished" && turnCursor > 0 ? (turnOrder[turnCursor - 1] ?? null) : null,
  );
  /**
   * YELLOW — the next QUEUED turn-start after the one currently playing, i.e.
   * a unit whose turn has ALREADY been resolved by the engine (it's sitting
   * in the log, just not animated yet) — never a guess. Only once playback
   * has drained everything currently known (turnCursor caught up to the very
   * end of turnOrder — the tail case above) is there genuinely nothing left
   * to peek at, and THIS is exactly where the server's own `nextId` belongs:
   * a real prediction (peekNextActor) is the correct source for "what comes
   * after the turn nobody has decided yet", never something to derive here
   * (see nextId's own comment on the 7.5% disagreement rate).
   */
  const displayNextId = $derived(
    battle.status === "awaiting"
      ? (turnCursor < turnOrder.length ? (turnOrder[turnCursor] ?? null) : nextId)
      : null,
  );

  // SW-style stage: enemies on the back arc with the BOSS centered (= the tankiest),
  // allies on the front arc. Back row is smaller (depth); the boss is bigger.
  //
  // The boss is picked from the WHOLE wave, dead or alive (2026-10-04), so
  // it is the same unit from the wave's start to its end. It used to be the
  // tankiest LIVING unit (2026-08-31, so a corpse would not keep the crown):
  // the moment the boss died, the title went to another unit, which was
  // moved to the centre and enlarged, and the corpse was moved out to the
  // side - three figures changing place on one death. A dead boss now lies
  // where it stood and keeps its size; only its glow goes (.fighter.boss.dead).
  // `list` is the wave's roster in the server's order, so the first of equal
  // maxHp wins the same way every time.
  //
  // Since 2026-11-11 the boss is the unit the server marks (UnitView.boss) and a wave on a
  // published dungeon scene keeps the scene's slot order - combat/enemyFormation.ts.
  function layout(list: RenderUnit[], isEnemy: boolean, boss: RenderUnit | null): Slot[] {
    const n = list.length;
    return list.map((u, i) => {
      // boss = the marked unit on the final wave (incl. a lone final boss → crown/centre)
      const isBoss = isEnemy && u === boss;
      // Position comes from the floor space now: a slot is a point ON THE GROUND
      // that gets projected to screen %, rather than a screen % written by hand.
      // The row spacing, the enemy arc and the depth-scale all live in
      // battleFloor.ts (reverse-derived from what used to be inline here, so the
      // output is unchanged), and FORMATION_MODE there is what will straighten
      // the enemy arc into a row when we want it.
      const g = slotGeom(i, n, isEnemy, isBoss);
      // a boss's BOSS_SCALE is its own size, not its depth (arrivalScaleMul)
      const sizeMul = isBoss ? g.scale / depthScaleAt(BATTLE_GROUND, g.floorY) : 1;
      return { u, left: g.left, top: g.top, scale: g.scale, boss: isBoss, floorX: g.floorX, floorY: g.floorY, sizeMul };
    });
  }
  const enemySlots = $derived.by<Slot[]>(() => {
    // Boss centring + crown only on the final stage; earlier waves are plain mobs.
    // reads enemiesForRender (not the real-only `enemies`) — see that
    // derived's own doc comment for why a dying corpse briefly stays here.
    // a dungeon's published scene places enemy slot i at the i-th enemy: its order stays (an Arena's map keeps the old one)
    const scenePlaced = officialActive && !arenaSceneKey && (officialScene?.enemies?.length ?? 0) > 0;
    const { ordered, boss } = enemyFormation(enemiesForRender, { lastWave, scenePlaced, isBoss: (u) => bossIds.has(u.id) });
    const base = layout(ordered, true, boss);
    // published scene → the i-th on-screen enemy takes enemy slot i's spot/size,
    // NEVER its art/identity: combat resolves server-side, and a scene's
    // `fig.id` is client-authored metadata, not something the client may use
    // to override what the server says this unit actually is. A slot's art is
    // always derived from the real combat unit (`u.name` → idOf), same as an
    // ally — so a scene/config mismatch is now VISIBLE (the wrong monster
    // fights), not silently hidden behind a foreign sprite.
    // the scene's sizes (round 3): the boss of a chapter's boss fight as the boss, every other enemy as a monster
    // an Arena's enemies are the opponent's heroes, sized as heroes (arenaFormation)
    return base.map((s, i) => applyOfficial(s, officialScene?.enemies.find((f) => f.slot === i), arenaSceneKey ? "hero" : s.boss && chapterBoss ? "boss" : "monster"));
  });
  /**
   * The boss whose bar runs across the top (the bossBar snippet): only on the
   * last wave of a chapter's boss fight (2026-10-06). `s.boss` alone is the
   * enemy with the most HP on ANY last wave - 1-1's only wave had one.
   */
  const bossSlot = $derived(lastWave && chapterBoss ? enemySlots.find((s) => s.boss) ?? null : null);
  const allySlots = $derived.by<Slot[]>(() => {
    const base = layout(allies, false, null);
    // published scene → ally i takes hero slot i's spot/size (character-agnostic)
    return base.map((s, i) => applyOfficial(s, officialScene?.heroes.find((f) => f.slot === i), "hero"));
  });
  // which fighter stands in which slot of the scene, for Try Spells' Layout panel
  $effect(() => { onSceneSlots?.({ ally: allySlots.map((s) => s.u.id), enemy: enemySlots.map((s) => s.u.id) }); });

  /**
   * Phase 1 of the Battle.svelte -> Phaser sprite migration: every unit whose
   * art id has a HERO_SHEETS entry, rendered at its REST slot only (mover /
   * approach movement is explicitly NOT wired this phase — see the
   * CONTENT_OFFSET comment in combat/contentOffset.ts and the developer's
   * own "don't enable movement via Phaser this phase" instruction). A unit
   * currently mid-approach (mover.id === u.id) therefore stands still here while its
   * old DOM <img> would have walked to its target — a known, disclosed
   * Phase-1 limitation; Phase 2 wires the same approachEngine into this
   * scene's own sprites.
   */
  const spriteUnits = $derived.by<SpriteUnit[]>(() => {
    const out: SpriteUnit[] = [];
    const push = (s: Slot, side: "ally" | "enemy") => {
      const char = idOf(s.u.name);
      if (!hasSheet(char)) return;
      out.push({
        id: s.u.id, char, side,
        leftPct: s.left, topPct: s.top, scale: s.scale, dead: shownDead(s.u),
        // the stars over a stunned head follow the stun pill, not the server
        stunned: !shownDead(s.u) && shownEffects(s.u, screen, battleId, screenSettled).includes("stun"),
        official: s.official ?? false,
        ...offsetFor(s, side),
      });
    };
    for (const s of enemySlots) push(s, "enemy");
    for (const s of allySlots) push(s, "ally");
    return out;
  });

  /**
   * The floating damage/heal numbers. They used to be $derived straight off the
   * log, so they appeared the instant a response landed. With sequential playback
   * they are added by the queue AT THE MOMENT OF IMPACT instead — presentation
   * timing only: the values still come from the log the engine already produced,
   * nothing here decides what anyone takes.
   *
   * A LIST, one entry per number (2026-10-05, D2): it used to be one slot, so
   * an AoE beat showed only its last target's number and a second DoT tick
   * replaced the first mid-float. See combat/floaters.ts.
   */
  let floaters = $state<Floater[]>([]);
  let hitKey = 0;
  const floaterPruneTs = new Set<ReturnType<typeof setTimeout>>();
  /*
   * NO STAGE ZOOM ON A CRIT OR A KILL (2026-10-09, the developer: "sometimes all
   * the figures or the whole map shift quickly - a jerk"). Since 2026-08-30
   * (4f99024) a crit pulsed the whole .stage to scale 1.025 over 180 ms and a
   * killing blow to 1.04 over 220 ms - the map, every figure, the bars, the
   * numbers, all pushed out from the middle and back, ~30 px at the edges of a
   * 1600 px stage. A retrigger (the next crit of a multi-hit cast, a crit that
   * also killed) restarted it mid-pulse: recorded on auto, 1.0365 -> 1.0079
   * between two frames (tools/battle_positions --trace, "stage"). A crit has
   * its own bigger number and burst, a kill its death take and its cry; the
   * stage stays put. The end of a wave or a battle is the killcam's question.
   */

  /** Add one log event's floater. Returns false for events with no visual. */
  function applyHitVisual(e: BattleEvent, kill = false): boolean {
    const plain = floaterFor(e, ++hitKey);
    if (!plain) return false;
    // KILLCAM: the number of the blow that ends the wave lands big
    const f = kill && plain.kind === "dmg" ? { ...plain, kill: true, lifeMs: KILL_FLOAT_MS } : plain;
    floaters = addFloater(floaters, f, performance.now());
    // Drop it once its own float is over (pruning also happens on every add).
    const t = setTimeout(() => {
      floaterPruneTs.delete(t);
      floaters = pruneFloaters(floaters, performance.now());
    }, f.lifeMs + 20);
    floaterPruneTs.add(t);
    return true;
  }

  function nameOf(id: string): string {
    return nameMap.get(id) ?? id;
  }

  // ── BATTLE EVENT QUEUE (migration phase 1 — infrastructure only) ──────────
  // The renderer above is declarative: it can see WHAT the units are, never
  // that something HAPPENED. This turns the growing log into a stream of NEW
  // events so a later phase has a real "A attacks B" moment to start a
  // movement/attack animation on. Right now it only logs — nothing about the
  // battle's appearance or behaviour depends on it.
  //
  // It sits strictly BELOW the combat/render boundary (`units`, :249): it reads
  // the log and writes nothing, so it cannot affect targeting, submission or
  // any engine state.
  const eventQueue = createEventQueue<BattleEvent>();

  /** Human-readable one-liner per event — console only, phase 1. */
  function describeEvent(ev: BattleEvent): string | null {
    const n = (id: unknown) => nameOf(String(id));
    switch (ev.type) {
      case "skill-used": {
        const targets = (ev.targetIds as string[] | undefined) ?? [];
        const who = targets.length ? targets.map(n).join(", ") : "(no target)";
        const power = ev.power !== undefined ? ` power:${ev.power}` : "";
        return `skill-used: ${n(ev.sourceId)} -> ${who} (skill: ${ev.skillId})${power}`;
      }
      case "damage":
        return `damage: ${n(ev.targetId)} -${ev.amount}${ev.crit ? " (crit)" : ""}`;
      case "heal":
        return `heal: ${n(ev.targetId)} +${ev.amount}`;
      case "effect-tick":
        return `effect-tick: ${n(ev.targetId)} -${ev.amount} (${ev.effect})`;
      case "effect-applied":
        return `effect-applied: ${n(ev.targetId)} ${ev.effect} for ${ev.duration}`;
      case "effect-resisted":
        return `effect-resisted: ${n(ev.targetId)} ${ev.effect}`;
      case "effect-expired":
        return `effect-expired: ${n(ev.targetId)} ${ev.effect}`;
      case "turn-start":
        return `turn-start: ${n(ev.unitId)}`;
      case "turn-skipped":
        return `turn-skipped: ${n(ev.unitId)} (${ev.reason})`;
      case "unit-defeated":
        return `unit-defeated: ${n(ev.unitId)}`;
      case "unit-revived":
        return `unit-revived: ${n(ev.unitId)} at ${ev.hp}/${ev.maxHp}`;
      case "wave-start":
        return `wave-start: wave ${ev.wave}`;
      case "battle-start":
        return `battle-start`;
      case "battle-end":
        return `battle-end: ${ev.outcome}`;
      default:
        return `${ev.type}`;
    }
  }

  // ── SEQUENTIAL PLAYBACK + MOVEMENT (migration phase 5) ────────────────────
  // One /actions response carries the player's own turn PLUS every AI turn that
  // follows it (resolveManual replays until it needs the next decision), so the
  // fresh events arrive in a BATCH. Playing them all at once would make every
  // unit lunge simultaneously; instead they are grouped into "beats" and played
  // one after another, each beat's damage landing when the attacker arrives.
  //
  // Still strictly BELOW the combat boundary: this reads the finished log and
  // writes only presentation state (position overrides + the hit floater).

  /** A cast and everything it caused, or a single standalone event. */
  type Beat = { cast: BattleEvent | null; rest: BattleEvent[] };
  /** Events that never belong to a preceding cast — they start their own beat. */
  const BEAT_BREAK = new Set(["skill-used", "turn-start", "turn-skipped", "wave-start", "battle-start", "battle-end"]);

  function toBeats(events: BattleEvent[]): Beat[] {
    const out: Beat[] = [];
    for (const ev of events) {
      if (ev.type === "skill-used") { out.push({ cast: ev, rest: [] }); continue; }
      const open = out[out.length - 1];
      // A death belongs to the beat of the event that caused it - a DoT tick
      // too (2026-10-05): on a beat of its own it showed one BEAT_GAP after
      // the tick's number.
      if (ev.type === "unit-defeated" && open) { open.rest.push(ev); continue; }
      if (open?.cast && !BEAT_BREAK.has(ev.type)) { open.rest.push(ev); continue; }
      out.push({ cast: null, rest: [ev] });
    }
    return out;
  }

  const HOLD_MS = 220;  // minimum strike pause once the attacker has arrived
  /**
   * SWING TIMING — the raw 1x duration of whichever clip the attacker will
   * actually play, mirroring playSwing()'s own resolution EXACTLY (prefer
   * "attack", fall back "spell1") so this always describes the clip that
   * really plays. `null` for a unit with neither sheet — there's nothing to
   * hold for, or to release-delay strike() against (see both call sites
   * below). Split out of swingHoldMs() (2026-08-30, battle animation rhythm
   * pass) so the raw duration is available for RELEASE_FRAC without
   * duplicating this resolution logic a third time.
   */
  // `swingDurationMs` MOVED to combat/swingClip.ts (2026-09-21), unchanged —
  // Sprite Lab's Spells tab fires a cast on this same schedule. It now takes
  // the character ID rather than the display name; every call site here passes
  // idOf(name), which is what it did internally.

  /**
   * MELEE TIMING — how long the attacker stays AT the target: long enough for
   * its whole swing clip to play out there, never a fixed number (derived from
   * the animation's length — every character's swing is a different take). A unit
   * with no swing sheet at all keeps the short HOLD_MS — holding 1.3s in a
   * frozen idle pose would read as a stall, not a strike.
   * Returned in 1x milliseconds — the call site paces it, and playSwing()
   * speeds the clip itself up by the same factor (anims.timeScale = speed),
   * so clip and hold stay in lockstep at 1x/2x/3x. UNCHANGED by the
   * RELEASE_FRAC rhythm fix below — this is still the full clip length + a
   * 90ms tail exactly as already tuned; only WHEN inside that window
   * strike() fires moved, never how long the window itself is (the
   * developer's explicit requirement that melee stay untouched).
   */
  function swingHoldMs(unitName: string, side: "ally" | "enemy" | null, skillId?: string | null, crit = false): number {
    const dur = swingDurationMs(idOf(unitName), side, skillId, crit);
    if (dur == null) return HOLD_MS;
    // +90ms tail: the chained idle takes over right at the clip's last frame —
    // the buffer keeps the walk-back from starting on that exact boundary.
    return Math.max(HOLD_MS, dur + 90);
  }
  // `releaseFracFor` MOVED to combat/releaseFrac.ts (2026-09-21); it takes the
  // character id since 2026-10-05, so a variant gets its base's row.
  const BEAT_GAP = 90;  // breather between beats that involve no walking
  /** A hit waits for its shot to land at most this long after the shot leaves, 1x (the longest flight is 420 ms). */
  const SHOT_LAND_WAIT_MS = 1200;
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const paced = (ms: number) => ms / Math.max(1, speed);

  function triggerTravelVeil() {
    transitioning = true;
    clearTimeout(transitioningT);
    transitioningT = setTimeout(() => (transitioning = false), paced(1000));
  }

  /**
   * DEATH CLIP DURATION (2026-08-30, round 2) — how long (1x ms) playBeat()
   * pauses the BEAT QUEUE so a dying enemy's own `dead` clip has time to
   * play before the next turn's events start firing. Frame-count/fps
   * straight off heroAnims.ts — the SAME source swingDurationMs() above
   * already reads — +DEATH_FADE_MS (a fixed fade budget; BattleSpriteScene.
   * js has its OWN copy of this same 400ms constant for the real Phaser
   * alpha tween — not shared across the Svelte/Phaser boundary for one
   * number, see that file's own comment). DEATH_CLIP_CAP_MS clamps the
   * computed clip length so a bad/absent frame-data value can never balloon
   * this into an absurd pause.
   *
   * NOTE this governs only the beat-queue's own pacing (via deathWaitMs()
   * below, awaited in playBeat()) — it has NOTHING to do with how long a
   * corpse's render slot stays in enemiesForRender any more (2026-08-31, Bug
   * 1 fix: that's now clearAllDying()'s job, at the next wave boundary — see
   * dyingIds's own doc comment above). The two used to share one duration
   * (markDying()'s per-id removal timer was sized off this same function,
   * +DEATH_SAFETY_MARGIN_MS); that coupling is gone along with the timer.
   */
  const DEATH_CLIP_CAP_MS = 3000;
  function deathClipMs(unitName: string, fade = true): number {
    const char = idOf(unitName);
    const view = defaultViewFor(char, "enemy"); // dying enemies are always side="enemy" here
    const frames = framesOf(char, "dead", view) ?? framesOf(char, "dead", null);
    if (!frames) return HOLD_MS; // no `dead` sheet — nothing to hold for beyond the usual gap
    const fps = fpsOf(char, "dead", view);
    const raw = fps > 0 ? (frames / fps) * 1000 : DEATH_CLIP_CAP_MS;
    return Math.min(Number.isFinite(raw) ? raw : DEATH_CLIP_CAP_MS, DEATH_CLIP_CAP_MS) + (fade ? DEATH_FADE_MS : 0);
  }
  /** Max hold across a whole beat's worth of simultaneous enemy kills (AoE); `fade`: the corpse's fade too. */
  function deathWaitMs(ids: string[], fade = true): number {
    let max = 0;
    for (const id of ids) {
      const u = units.find((x) => x.id === id);
      if (u) max = Math.max(max, deathClipMs(u.name, fade));
    }
    return max || HOLD_MS;
  }

  /** Debug/manual-test utility only (exposed on window.__battle) — removes
   *  ONE id from dyingIds if present, idempotent. Nothing in production code
   *  calls this automatically any more (2026-08-31, Bug 1 fix): a corpse's
   *  slot is held until the NEXT clearAllDying() call, at a wave/battle
   *  boundary, not by any per-id timer — see dyingIds's own doc comment
   *  above for why. Kept callable so a real "what does it look like if this
   *  ONE corpse's slot goes away mid-wave" case can still be forced by hand. */
  function removeDying(id: string) {
    if (!dyingIds.has(id)) return;
    const next = new Set(dyingIds);
    next.delete(id);
    dyingIds = next;
  }
  /** Adds `ids` to dyingIds — see that field's own doc comment above for the
   *  full "why" and "removed when". No timer armed here any more; a corpse's
   *  slot now persists until clearAllDying() fires at the next wave/battle
   *  boundary, exactly like an ally's already does for the whole battle. */
  function markDying(ids: string[]): void {
    let next: Set<string> | null = null;
    for (const id of ids) {
      if (!next) next = new Set(dyingIds);
      next.add(id);
    }
    if (next) dyingIds = next;
  }
  /** wave-start / battle-start / component teardown — a corpse must never
   *  carry over into a wave or battle it doesn't belong to. The ONLY place
   *  dyingIds is ever cleared now (2026-08-31, Bug 1 fix — see dyingIds's
   *  own doc comment above). */
  function clearAllDying(): void {
    if (dyingIds.size) dyingIds = new Set();
  }

  /**
   * The live position override for the ONE unit currently moving. Kept as a
   * single reassigned object rather than a Map so Svelte's reactivity is
   * trivially correct and the per-frame cost is one assignment.
   */
  let mover = $state<{ id: string; left: number; top: number; scale: number; z: number } | null>(null);
  /**
   * PHASE 2 — the SAME live position, in the SAME percent-space, for
   * whichever unit is moving, but shaped for <BattleSpriteScene>'s own
   * `override` prop (no `z` — that scene derives its own render depth from
   * `y`, same as its rest-slot path already does). Updated from the exact
   * same ApproachTarget closure as `mover` below (see playApproach()) so the
   * two can never drift apart — one is read by DOM units, the other by
   * sprite-covered units, and a battle can have both kinds moving in
   * sequence (never simultaneously — this whole queue is sequential).
   * Unconditionally kept in sync even for a unit with no sprite: harmless,
   * since BattleSpriteScene's own `units` list is already filtered to
   * hasSheet() characters (see spriteUnits above) — an override whose id
   * matches nothing in that list is simply never applied.
   */
  let spriteOverride = $state<{ id: string; left: number; top: number; scale: number } | null>(null);
  /**
   * PHASE 2 — "play this sprite's swing animation now", fired once per
   * approach on the SAME "arrived" edge that already triggers `strike()`/
   * `onImpact()` below. `seq` lets BattleSpriteScene.svelte's own $effect
   * detect the SAME {id,anim} pair fired twice in a row (two different units
   * both attacking, or one unit attacking twice) as two distinct requests —
   * see that file's own de-dupe.
   */
  // `view` is optional and only ever set for a DIRECTIONAL character (real
  // per-angle renders, e.g. flena) — see the assignment site below for
  // why. Every other unit's swingRequest.view stays undefined, and
  // BattleSpriteScene.js's playSwing() falls back to the unit's own stored
  // view unchanged.
  // `skillId` rides along for the SPELL VFX layer only (spellVfx.js) — it
  // picks which archetype a cast draws. It never reaches
  // playSwing(): which clip plays is still decided here, by swingClipFor().
  let swingRequest = $state<{ id: string; anim: string; seq: number; speed: number; flipX: boolean; view?: ViewName; skillId: string | null; hits: number; auraCue: boolean; onStart?: () => void } | null>(null);
  let swingSeq = 0;
  /**
   * Target reaction (2026-08-30) — play `hit` on every target that TAKES this
   * beat's damage/effect-tick AND survives it, fired from playBeat()'s own
   * `apply()` at the exact same moment as strike()/onImpact() below. A plain
   * ARRAY, not a single slot like swingRequest above — an AoE beat's `rest`
   * can carry several `damage` events at once (toBeats() groups a whole cast
   * into one beat), and a single-slot request would repeat the bug the old
   * single damage-number slot had there (each write overwrote the last, so
   * only the final target's own number ever showed — fixed 2026-10-05, see
   * `floaters`). One `hitRequest` covers the
   * whole beat's worth of survivors in one go.
   *
   * Deliberately excludes anyone who ALSO has a `unit-defeated` event in this
   * SAME beat: their reaction is the `dead` clip (deathRequest, below), not a
   * hit. (This used to add that a dying target's slot vanished from
   * enemySlots before its own beat played, so a killing blow had no
   * animation at all. Since 2026-10-04 an enemy keeps its slot
   * for its whole wave - see enemiesForRender.)
   *
   * No timing/duration logic here on purpose — `hit`'s own ~1.3s authored
   * length typically outlives the remaining approach/hold/return window (it
   * was measured), and that's fine: playSwing()'s `chain
   * (idleKey)` returns it to idle on its own schedule, independent of
   * whatever beat the queue has moved on to by then.
   */
  let hitRequest = $state<{ ids: string[]; critIds: string[]; seq: number; speed: number } | null>(null);
  let hitSeq = 0;
  /**
   * Killing blow (2026-08-30, round 2) — play `dead` once on every unit
   * (ally OR enemy) with a `unit-defeated` event THIS beat, fired from
   * playBeat()'s own apply() at the exact same strike moment as hitRequest
   * above. Same array/seq shape and de-dupe reasoning as hitRequest — an AoE
   * beat can kill several units at once. Enemies need markDying() (below)
   * too, or there is no sprite left by the time this fires; allies already
   * persist once dead (see `allies` above), so this is pure bonus polish
   * for them — no dyingIds/visibleWave involvement needed on that side.
   */
  let deathRequest = $state<{ ids: string[]; critIds: string[]; seq: number; speed: number } | null>(null);
  let deathSeq = 0;
  /**
   * KILLING BLOW HOOK (2026-08-31, infrastructure only — real cinematic is a
   * later task). Fires ONCE per beat, on the SAME beat that decides the
   * battle — never per victim, never on a later/separate beat. Determined by
   * a lookahead: `resolveBattle`/`resolveManual` (src/engine) call
   * `checkOutcome()` at the TOP of their loop, strictly BEFORE the next turn
   * can log anything — so whenever a kill decides the battle, the very NEXT
   * beat in `beatQueue` is `battle-end`, with nothing else ever logged in
   * between (verified against src/engine/index.ts's own loop). One server
   * response (`fresh` in the log-consuming $effect below) always carries a
   * battle-ending kill and its battle-end event together — resolveManual
   * keeps auto-playing AI turns in the SAME call until it needs the next
   * player decision OR the battle ends — so the lookahead beat is always
   * already queued by the time this fires, never split across responses.
   *
   * `attackerId`/`skillId` are nullable: a standalone DOT-tick kill (poison
   * finishing someone off on their own turn-start, not a fresh cast) has no
   * `b.cast` this beat. `victimIds` is always an array, even for one victim,
   * so an AoE that ends the battle by killing several units at once reports
   * all of them in ONE call, not one call per victim — see `defeatedIds`
   * above, which already does this same per-beat grouping for `deathRequest`.
   */
  type KillingBlowInfo = {
    attackerId: string | null;
    skillId: string | null;
    victimIds: string[];
    outcome: "win" | "lose" | "draw";
  };
  let killingBlowRequest = $state<(KillingBlowInfo & { seq: number }) | null>(null);
  let killingBlowSeq = 0;
  /**
   * THE KILLCAM (2026-10-09, the developer's pick "B - hit-stop"; combat/killcam.ts
   * has the rule and the curve). Fired from applyEvents with the hit that
   * carries the LAST death of a wave or of the battle - once, never on an
   * ordinary kill, never with the `killcam` setting off.
   *
   * `killcamRequest` goes to the Phaser scene, which stops and eases its own
   * clock and draws the flash and the ring on the victim. `killcamLive` is
   * read by playApproach's tick, so the walk on this side keeps the same
   * clock as the clips on that side. Nothing here moves the stage.
   */
  type KillcamLive = { startedAt: number; pace: number };
  type KillcamRequest = { victimIds: string[]; attackerId: string | null; seq: number; live: KillcamLive };
  // raw, not a deep proxy: the scene writes the start into `live`, the very
  // object killcamLive below is, and both sides read it from there
  let killcamRequest = $state.raw<KillcamRequest | null>(null);
  let killcamSeq = 0;
  let killcamLive: KillcamLive | null = null;
  let killcamT: ReturnType<typeof setTimeout> | undefined;
  /** A look waits for its blow to LAND (a shot still in flight) at most this long, 1x. */
  const KILLCAM_LAND_WAIT_MS = 700;
  /** The scene's clock rate now: 1 outside a killcam, and before its blow has landed. */
  function killcamWarp(now: number): number {
    const k = killcamLive;
    return k ? warpAt((now - k.startedAt) * k.pace) : 1;
  }
  /**
   * Start the killcam on the blow that ended the wave. The look begins when
   * the blow LANDS on the victim, which the scene says (it writes
   * `live.startedAt` from its landing - an arrow or a spell's shot lands after
   * the battle says the blow did); until then `startedAt` is Infinity, which
   * the curve reads as "not yet". If the scene never says (no WebGL, a blow
   * with no landing), the look starts KILLCAM_LAND_WAIT_MS after the blow.
   * Polled on a timer, not on frames: a hidden tab still ends it on time.
   */
  function startKillcam(victimIds: string[], attackerId: string | null): Promise<void> {
    const requestedAt = performance.now();
    const live: KillcamLive = { startedAt: Infinity, pace: killcamPace(speed) };
    killcamLive = live;
    killcamRequest = { victimIds, attackerId, seq: ++killcamSeq, live };
    const waitMs = KILLCAM_LAND_WAIT_MS / Math.max(1, speed);
    return new Promise<void>((resolve) => {
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        if (killcamLive === live) killcamLive = null;
        clearTimeout(killcamT);
        resolve();
      };
      const check = () => {
        if (done) return;
        if (disposed) { end(); return; }
        const now = performance.now();
        if (!Number.isFinite(live.startedAt) && now - requestedAt >= waitMs) live.startedAt = now;
        if (Number.isFinite(live.startedAt) && (now - live.startedAt) * live.pace >= KILLCAM_MS) { end(); return; }
        killcamT = setTimeout(check, 30);
      };
      check();
    });
  }
  /**
   * The Pause window's volume sliders, actually connected to something.
   *
   * They were not. `CombatHudScene.svelte` takes `music`/`sound`/`onSetSetting`
   * as props with defaults of 100/100/no-op, and this mount passed none of the
   * three — so the sliders always opened at 100 whatever the player had chosen,
   * dragging one redrew the knob for the life of that Pause session, and it was
   * discarded on close. Harmless while the sliders controlled nothing; not
   * harmless since there has been an audio engine to control.
   *
   * Held as state rather than read inline, so a change made ANYWHERE — the
   * settings screen, another tab of the same game — reaches an open Pause
   * window. `SpriteLab.svelte` already wired the same scene the inline way; it
   * shows the right value at mount, which is why the gap survived being looked
   * at. The audio engine subscribes to this same store, so writing to it is
   * what makes the volume actually move.
   */
  let musicVol = $state(getSetting("music"));
  let soundVol = $state(getSetting("sound"));
  $effect(() =>
    subscribeSettings(() => {
      musicVol = getSetting("music");
      soundVol = getSetting("sound");
    }),
  );

  // PLACEHOLDER duration — the one number to change later. 900 until 2026-10-12 (the developer: "the victory screen
  // comes with a delay after the last kill; shorten it a little, not to nothing - the death plays out"): now the
  // music's own fade-out (RESULT_MUSIC_FADE_MS), so the outcome sound still starts as the music ends.
  const KILLING_BLOW_HOLD_MS = 600;
  async function playKillingBlow(info: KillingBlowInfo): Promise<void> {
    // Same visibility convention as describeEvent()'s own [battle-events]
    // console logging above — fires exactly once per battle-ending beat,
    // never per victim (see this file's own console for victimIds.length).
    // Dev builds only: a release build logs nothing per battle beat.
    if (import.meta.env.DEV) console.log("[killing-blow]", info);
    killingBlowRequest = { ...info, seq: ++killingBlowSeq };
    // The 900ms hold is an empty pause visually. These two are what it is a
    // pause FOR: the blow lands, and the outcome answers it at the end of it.
    //
    // The combat music fades out over the hold's LAST RESULT_MUSIC_FADE_MS and
    // the outcome sound starts as it ends (the developer, 2026-10-02). At 2x and
    // 3x the hold is shorter than the fade, and the fade wins: the hold is
    // then the fade's own length.
    playAudio("battle.killingblow");
    const hold = paced(KILLING_BLOW_HOLD_MS);
    await sleep(Math.max(0, hold - RESULT_MUSIC_FADE_MS));
    fadeOutMusic(RESULT_MUSIC_FADE_MS);
    await sleep(RESULT_MUSIC_FADE_MS);
    // A PvP match's outcome is the server's settlement for THIS player
    // (pvpResult) whenever it is known: the log's battle-end speaks for the
    // engine's ally side, which ranked's player B is not.
    playOutcome(pvpResult?.outcome ?? info.outcome);
  }

  /**
   * The outcome's sound, once per fight. A PvP match that ended where no
   * killing blow plays - a forfeit, a turn timed out, a match settled off the
   * board, a last beat the poll handed over after the board - still sounds
   * its VICTORY or DEFEAT as the result comes up (the developer, 2026-10-19:
   * "play the defeat sound on the Arena's DEFEAT", the dungeon's own).
   */
  let outcomeSounded = false;
  function playOutcome(outcome: "win" | "lose" | "draw") {
    outcomeSounded = true;
    playAudio(outcome === "win" ? "battle.victory" : "battle.defeat");
  }
  $effect(() => {
    if (resultReady && pvpResult && !outcomeSounded) playOutcome(pvpResult.outcome);
  });
  /**
   * Drives `.animating` (transition off). It deliberately OUTLIVES
   * `mover`: dropping both together re-enables `transition: transform 0.12s`
   * on the same update that snaps the unit back to its slot, so the browser
   * interpolates the last in-flight scale back to rest — 120ms of the feet
   * floating ~10px off the ground line (measured). Held a moment longer, the
   * snap happens with the transition still off and nothing is left to animate.
   */
  let movingId = $state<string | null>(null);

  const sideOf = (id: string) => units.find((u) => u.id === id)?.side ?? null;
  const slotOf = (id: string) => [...allySlots, ...enemySlots].find((s) => s.u.id === id) ?? null;

  /** Battle floor in the renderer's own units: x = left%, y = top%. */
  const floor = createBattleFloor(() => fieldEl?.clientHeight ?? 0); // the field's own box (fieldZone.ts)

  const beatQueue: Beat[] = [];
  let draining = false;
  let disposed = false;
  /**
   * INPUT GATE — true while the beat queue is playing out (approach, swing,
   * return, idle). pickSkill/pickTarget refuse while it's up, so a turn can't
   * be submitted before the previous one finished ON SCREEN. Presentation
   * only: nothing about what those functions DO changes, just whether they
   * fire. Autoplay is untouched — runAutoLoop drives the API directly and
   * never goes through pickSkill/pickTarget.
   */
  let sequencePlaying = $state(false);
  /** The chapter card has just gone (introVeil true -> false): the hidden
   *  figures and HUD fade in, once. */
  let unveiling = $state(false);
  let wasVeiled = false;
  $effect(() => {
    const v = introVeil;
    if (wasVeiled && !v) {
      unveiling = true;
      const t = setTimeout(() => (unveiling = false), 500);
      wasVeiled = v;
      return () => clearTimeout(t);
    }
    wasVeiled = v;
  });
  /**
   * How far into `log` the beat queue has been FED, and how far it has
   * finished PLAYING. The result screen waits for the second to reach the end
   * of the log - not merely for `!sequencePlaying`, which is ALSO true in the
   * moment a finished state arrives and before the effect below has queued
   * its last beats. In that moment the chest used to mount, unmount as the
   * beats started, and mount again: two reward scenes, one invisible, both
   * counting (2026-10-03).
   */
  let logQueued = 0;
  let logPlayed = $state(0);
  /**
   * The HP and ATB bars, the effect pills and an ally's death (2026-10-05,
   * combat/screenState.ts). `battle` is the state after the whole response,
   * so anything read off it changed before the beat that caused it played.
   * They read `screen` instead: applyEvents() lays every event it shows onto
   * it, hit by hit, playBeat() empties a gauge once its unit's turn has
   * played, and once every beat has played (`screenSettled`) they read the
   * server's state again - which drain() then keeps as the screen's own.
   */
  let screen = $state<ScreenState>(NO_SCREEN);
  const screenSettled = $derived(!sequencePlaying && logPlayed >= log.length);
  $effect(() => {
    if (screenSettled) onPlayed?.(log.length);
  });
  /**
   * The minigame card waits for the replay of the turn before it, but only
   * while more than its countdown is left (arena/minigameCountdown.ts): a
   * slow screen (1x, a long replay) gets the card over its last beats rather
   * than a countdown that ran out unseen. `cardTick` wakes the check the
   * moment a held card falls due.
   */
  let cardTick = $state(0);
  const minigameCardUp = $derived.by(() => {
    void cardTick;
    return !!minigame && cardDue(minigame.view, minigame.receivedAt, performance.now(), sequencePlaying);
  });
  $effect(() => {
    if (!minigame || minigameCardUp) return;
    const t = setTimeout(() => cardTick++, cardDueInMs(minigame.view, minigame.receivedAt, performance.now()) + 1);
    return () => clearTimeout(t);
  });
  /**
   * WATCHDOG — mandatory: without it, any animation bug would freeze the
   * whole battle behind the gate forever. Re-armed per BEAT (a healthy queue
   * makes progress; a stuck one doesn't): if a single beat takes longer than
   * paced(SEQ_WATCHDOG_MS), the gate force-opens. It only unlocks INPUT —
   * the queue itself keeps its own per-approach deadlines and is left alone.
   * paced() divides by speed, so 2x/3x shorten the cap proportionally too.
   * Plus TAKE_WAIT_MS, unpaced: a beat may wait that long for its take's sheet
   * (swingClip.ts) whatever the speed - at 3x the cap alone was 3.3 s, and a
   * take loading for longer fired it, the screen settling on the server's end
   * state mid-beat: every enemy of the response shown dead at once, ahead of
   * its blow (recorded with tools/battle_positions --throttle, 2026-10-09).
   */
  const SEQ_WATCHDOG_MS = 10_000;
  let seqWatchdogT: ReturnType<typeof setTimeout> | undefined;
  function armSeqWatchdog() {
    clearTimeout(seqWatchdogT);
    seqWatchdogT = setTimeout(() => {
      console.warn("[battle] sequence watchdog fired — unlocking input");
      sequencePlaying = false;
      logPlayed = logQueued; // the result screen's own way out, too (see logPlayed)
    }, paced(SEQ_WATCHDOG_MS) + TAKE_WAIT_MS);
  }

  // ATTACK_KIND_BY_ID / PROJECTILE_KIND_BY_ID moved to ./attackKind.ts
  // (2026-08-28, character-onboarding revision, Phase 2) — was hand-
  // duplicated here AND in SpriteLab.svelte's own AUTOPLAY_ATTACK_KIND
  // (same id space as idOf()); now imported by both, one source of truth,
  // and importable by characterCompleteness.test.ts (a Svelte component's
  // own instance-scoped const can't be). See that file's own comment for
  // the per-character reasoning (dagerna's dagger, witch/knight's mage
  // class, etc.) — not repeated here to avoid drifting again.
  const attackKindOf = (name: string): "melee" | "ranged" => ATTACK_KIND_BY_ID[idOf(name)] ?? "melee";
  /**
   * A spell's own sounds (audio/spellCues.ts, 2026-10-05): by the caster's art
   * owner - an elemental variant plays its base's takes, so it sounds like its
   * base - and the skill's slot. Undefined for a spell without its own; the
   * old generic cues below play for those.
   */
  function spellSoundFor(casterId: string, skillId: unknown): SpellSound | undefined {
    const char = idOf(nameOf(casterId));
    return spellSoundOf(artIdOf(char), skillSlotOf(char, typeof skillId === "string" ? skillId : null));
  }
  /**
   * A battle sound at the battle's speed (2026-10-05): it starts with its
   * event as before, and at 2x/3x the engine plays it a little faster where
   * it would outlast its event (audio/engine.ts fitToSpeed). `windowMs` is how
   * long the event lasts on screen at 1x - the cast's take, a hit's rest of
   * the take and the walk back; 0 for a moment with no animation of its own.
   * A voice is never sped up. What is still sounding when the next turn
   * starts is faded then (fadeTurnSounds) - except a death cry (`playsOut`),
   * which plays out as the death take does: an ally's death is followed by the
   * next turn 30 ms later at 3x, and the fade took the cry with it.
   */
  function battleSound(cue: Parameters<typeof playAudio>[0], windowMs = 0, playsOut = false): void {
    if (disposed) return; // the fight was left - nothing more starts
    const p = playAudio(cue, { speed, windowMs, fixedPitch: VOICE_SFX.has(cue) || VOICE_IDS.has(cue) });
    if (p) (playsOut ? cries : turnSounds).push(p);
  }
  /** The battle sounds the turn on screen has started (battleSound). */
  let turnSounds: Playing[] = [];
  /** Death cries, which play out across turns - faded only when the fight is left. */
  let cries: Playing[] = [];
  /**
   * A fighter's voice (audio/voiceCues.ts, 2026-10-06): by its art owner, so
   * an elemental variant sounds like its base. The hit voices take turns.
   */
  const voiceOf = (id: string) => voiceKindOf(artIdOf(idOf(nameOf(id))));
  const nextHitVoice = hitVoiceRotation();
  /** Hit voices at one moment, at most - an AoE's grunts would be a crowd. Death cries are not capped. */
  const MAX_GRUNTS = 2;
  /**
   * Who a DoT tick has already shaken this turn (2026-10-06): each DoT ticks
   * on a beat of its own, and burn then poison on one fighter is ONE hit take
   * and ONE grunt - their numbers, effects and tick sounds stay two. Emptied
   * when a turn starts (playBeat).
   */
  let tickShaken = new Set<string>();
  /** A beat that starts with one of these is a new turn (or wave, or battle). */
  const TURN_START = new Set(["turn-start", "wave-start", "battle-start"]);
  /**
   * A beat is starting. If it starts the next turn, a sound of the last turn
   * that is still sounding would ring into it: at 2x/3x it fades out over
   * CUT_FADE_S - never cut off flat, and only a sound that really runs on. A
   * beat inside one turn (a second DoT tick) fades nothing. At 1x the sounds
   * play out as they always have.
   */
  function fadeTurnSounds(b: Beat): void {
    if (!TURN_START.has(b.rest[0]?.type ?? "")) return;
    tickShaken = new Set();
    if (speed > 1) for (const p of turnSounds) p.fadeOut(CUT_FADE_S);
    turnSounds = [];
  }
  /** Swing clip → its cue. Only the three spell slots have one of their own. */
  const SPELL_CUES: Record<string, "battle.spell1" | "battle.spell2" | "battle.spell3"> = {
    spell1: "battle.spell1",
    spell2: "battle.spell2",
    spell3: "battle.spell3",
  };

  /**
   * PHASE 2 — "fly a projectile from `id` to `targetId`", a SEPARATE
   * signal from swingRequest. Since 2026-10-12 the hit WAITS for it: the
   * scene calls `onLand` when the shot has landed, and only then does
   * onImpact() (== `strike()`, see fireHit() in playApproach()) show the
   * hit. `tint` is a resolved 0xRRGGBB int (from the attacker's own
   * element, via ELEMENT_GLOW) or null (no element -> shown at the
   * texture's own neutral color) — resolved HERE so BattleSpriteScene.js
   * never needs its own copy of ELEMENT_GLOW (already duplicated once,
   * into HeroesScene.js; a third copy is one too many).
   *
   * RHYTHM FIX (2026-08-30) — WHEN this fires moved from the swing's own
   * "arrived" edge (frame 0 — the archer hasn't even drawn her bow yet) to
   * the SAME strikeAt/RELEASE_FRAC moment strike() now fires at. Found
   * while verifying RELEASE_FRAC, not asked for directly: firing the
   * projectile at "arrived" made the arrow visually fly across the screen
   * and vanish (120-420ms flight, PROJECTILE_MIN_MS/MAX_MS below) LONG
   * before the swing clip even looks like it released anything — measured
   * on the real packed frames, flena's own spell1 doesn't visually let
   * go of the string until frame ~50/60 (frac~0.83) of a ~1.3s clip. Firing
   * it alongside strike() instead means bow-draws-fully -> arrow-and-damage
   * appear together, which is the visually coherent order; see fireHit()'s
   * own comment for exactly where both fire from.
   */
  // `targetIds` is the whole beat's worth of targets, for the SPELL VFX
  // layer's AoE archetypes (a volley fires one shot per target instead of one
  // at the first of them). Taken from hitRequest rather than recomputed — see
  // fireHit() below.
  // `onLand`: the scene calls it once, when the shot has landed on its targets - the hit waits for it (playApproach).
  // `critIds`: who the hit crits, so the landing is drawn as a crit - the hit's own requests come only after it.
  let projectileRequest = $state<{ id: string; targetId: string; targetIds: string[]; critIds?: string[]; kind: "arrow" | "bolt"; tint: number | null; speed: number; seq: number; onLand?: () => void } | null>(null);
  let projectileSeq = 0;
  /**
   * THE CAST THAT NEVER WALKS — spell VFX only (spellVfx.js).
   *
   * `swingRequest` is fired from inside playApproach(), and playApproach() is
   * only reached when the cast has an ENEMY to walk to (see the `foe` lookup
   * in playBeat below). A heal, an ally buff and a self buff have none, so
   * they take the other branch and produce no swing request at all — and the
   * effect layer, which hangs its cast on that request, drew nothing for any
   * of them. Silently: there is no error in a cast effect that never fires.
   *
   * So this is the same signal for the branch that has no swing. It is NOT a
   * second way to play the swing animation and playSwing() never sees it —
   * that branch has no animation to play, which is exactly why it exists.
   */
  let castRequest = $state<{ id: string; skillId: string | null; seq: number; speed: number } | null>(null);
  let castSeq = 0;
  /**
   * What landed ON fighters in one moment - a heal, a buff, a debuff, a tick (spellLooks.ts
   * fxItemsFor) - published from applyEvents(), the one place those events
   * reach the screen, so each effect appears with its own number and pill.
   */
  let effectRequest = $state<{ items: ReturnType<typeof fxItemsFor>; seq: number; speed: number } | null>(null);
  let effectSeq = 0;

  /**
   * `onImpact(k)` shows the k-th hit; `hits` is how many the cast has (one
   * per segment, combat/hitTiming.ts). `crit` picks the crit take.
   */
  /**
   * WHERE A MELEE ATTACKER STOPS, in px from the target's slot (round 4,
   * combat/meleeReach.ts meleeFront): in front of the target on its own side,
   * facing it, a gap between the torsos - its standing column meleeFront's
   * offset from the target's (each figure's standing column is its slot's
   * centre plus its own xOffsetFrac), its feet meleeFront's depth from the
   * target's, at the size it arrives at (arrivalScaleMul) - and the lunge it
   * takes as each blow lands (`lunge`, px; zero when the blow reaches). Null
   * for a fighter with no measurement: the old anchors stand.
   */
  function meleeStopPxFor(from: Slot, to: Slot, skillId: string | null, crit: boolean, w: number, h: number): { x: number; y: number; lunge: { dx: number; dy: number } } | null {
    const aChar = idOf(from.u.name), tChar = idOf(to.u.name);
    const aSide = sideOf(from.u.id) ?? "ally", tSide = sideOf(to.u.id) ?? "enemy";
    const aOff = offsetFor(from, aSide), tOff = offsetFor(to, tSide);
    const sA = from.scale * arrivalScaleMul(from, to), sT = to.scale;
    const stop = meleeFront(
      { art: artIdOf(aChar), view: defaultViewFor(aChar, aSide), anim: swingClipFor(aChar, skillId, crit), bodyPx: aOff.heightFrac * BOX_H * sA },
      { art: artIdOf(tChar), view: defaultViewFor(tChar, tSide), bodyPx: tOff.heightFrac * BOX_H * sT },
      aSide === "ally",
    );
    if (!stop) return null;
    const dx = stop.dx + tOff.xOffsetFrac * BOX_W * sT - aOff.xOffsetFrac * BOX_W * sA;
    // feet: a published scene's top% IS the feet; the default layout's box has them below its centre
    const feetBelow = (o: { bottomPad: number }, s: number, official?: boolean) => (official ? 0 : (BOX_BOTTOM_CONST - o.bottomPad * BOX_H) * s);
    const dy = feetBelow(tOff, sT, to.official) - feetBelow(aOff, sA, from.official) + stop.dy;
    return { x: dx * (h / w), y: dy, lunge: stop.lunge };
  }

  async function playApproach(
    srcId: string, foeId: string, onImpact: (hit: number) => void, skillId?: string | null,
    crit = false, hits = 1, inPlace = false, struckBy?: (hit: number) => { ids: string[]; critIds: string[] },
  ): Promise<void> {
    const from = slotOf(srcId), to = slotOf(foeId);
    if (!from || !to) { for (let k = 0; k < hits; k++) onImpact(k); await sleep(paced(BEAT_GAP)); return; }

    // pxToWorld divides by viewport HEIGHT (y is top%), so an x offset meant to
    // read as N real pixels has to be pre-scaled by H/W.
    const w = fieldEl?.clientWidth ?? 1, h = fieldEl?.clientHeight ?? 1;
    const kind = attackKindOf(from.u.name); // see ATTACK_KIND_BY_ID above
    // A skill on a whole side is cast where its caster stands (isSideWide):
    // planned as a ranged cast is - no walk out, no walk back.
    const walks = kind !== "ranged" && !inPlace;
    const melee = walks ? meleeStopPxFor(from, to, skillId ?? null, crit, w, h) : null;
    const plan = planAttack({
      from: { x: from.left, y: from.top, z: from.top },
      target: { x: to.left, y: to.top },
      attackKind: walks ? "melee" : "ranged",
      floor,
      meleeAnchorXPx: MELEE_ANCHOR_X_PX * (h / w),
      meleeStopPx: melee ?? undefined,
    });
    // the lunge as each blow lands (meleeFront): its full step in % of the stage, and how far into it the attacker is
    const lungePct = melee && (melee.lunge.dx || melee.lunge.dy) ? { x: (melee.lunge.dx / w) * 100, y: (melee.lunge.dy / h) * 100 } : null;
    let lungeNow = 0;

    const baseScale = from.scale;
    // Only a figure that WALKS to its target stands at the target's scale there (2026-10-08, the
    // developer: "find why the witch grows as she casts"): a ranged or in-place cast never moves, and
    // its "arrival" is instant, so it jumped to its target's depth scale for the whole take - an
    // enemy caster at the back grew to an ally's size in front, an ally archer shrank as she shot.
    const arriveMul = walks ? arrivalScaleMul(from, to) : 1;
    // PHASE 2 — one closure updates BOTH the DOM `mover` (unchanged) and the
    // Phaser `spriteOverride` every tick, so a sprite-covered unit's nameplate
    // (still positioned via `placeStyle()` -> `mover`, a DOM element) can
    // never diverge from where its own sprite actually is.
    const target: ApproachTarget = {
      setPosition: (x, y, z) => {
        if (lungePct && lungeNow) { x += lungePct.x * lungeNow; y += lungePct.y * lungeNow; }
        mover = { id: srcId, left: x, top: y, scale: mover?.scale ?? baseScale, z };
        spriteOverride = { id: srcId, left: x, top: y, scale: spriteOverride?.scale ?? baseScale };
      },
      setScaleMul: (m) => {
        if (mover) mover = { ...mover, scale: baseScale * m };
        if (spriteOverride) spriteOverride = { ...spriteOverride, scale: baseScale * m };
      },
    };

    let holdUntil = 0;
    // RHYTHM FIX (2026-08-30) — ranged never actually walks (planAttack sets
    // to*==from* for it, see that file's own comment), so the "out" phase
    // used to sit static for a full APPROACH_MS with nothing visible
    // happening beyond a faint scale-shrink — measured live and reported as
    // the empty "aiming" pause the developer described (part of the
    // underwhelming feel). Zero here lets the swing's own leading frames
    // (raising the bow, winding a cast) carry that beat instead, and the
    // whole ranged cycle gets ~APPROACH_MS shorter as a side effect — good
    // for a grind game. Melee keeps the real APPROACH_MS unchanged: it's an
    // actual walk-up to the target, not an empty hold.
    const ap: ApproachState<null> = startApproach(plan, walks ? "melee" : "ranged", null, {
      approachMs: paced(walks ? APPROACH_MS : 0), returnMs: paced(RETURN_MS),
    });
    mover = { id: srcId, left: from.left, top: from.top, scale: baseScale, z: from.top };
    spriteOverride = { id: srcId, left: from.left, top: from.top, scale: baseScale };
    movingId = srcId;

    // The tween is driven by WALL-CLOCK time, sub-stepped: a backgrounded tab
    // gets no rAF at all (measured: 0 fps while document.hidden), and a plain
    // clamped dt would strand the unit mid-field forever with the queue stuck
    // behind it. Sub-stepping keeps every "arrived"/"returned" edge intact
    // while never losing elapsed time, a timeout co-drives the loop when rAF is
    // dead, and a hard deadline guarantees this promise always settles.
    // Which hits have landed: each fires once, in order (hitTiming.ts).
    const landed: boolean[] = Array.from({ length: hits }, () => false);
    const strike = (k: number) => { if (!landed[k]) { landed[k] = true; onImpact(k); } };
    // A HIT LANDS WHEN ITS SHOT DOES (2026-10-12, the developer: "the hit take and the hit sound only when the
    // projectile really lands, not at the shot"). A hit is `due` at its moment of the take; a ranged caster's first
    // one LOOSES its shot there, and its events - the number, the bar, the hit take, every sound, a death - wait
    // until the scene says the shot has landed (projectileRequest.onLand). Recorded before (tools/battle_positions
    // --timing, nelychbo-1): every number, hit take and death take 360-430 ms ahead of its arrow. Later hits of a
    // multi-hit cast keep their own moments, never before that landing. If the scene never says (no WebGL, a
    // stalled frame loop), the hit lands SHOT_LAND_WAIT_MS after the shot, never later.
    const due: boolean[] = Array.from({ length: hits }, () => false);
    let loosed = false;
    let shot: { landBy: number } | null = null;
    /** Land every hit that is due, in order, until one still waits for its moment or for the shot. */
    const flush = () => {
      for (let k = 0; k < hits; k++) {
        if (landed[k]) continue;
        if (!due[k] || shot) return;
        strike(k);
      }
    };
    const landShot = () => { if (!shot) return; shot = null; flush(); };
    // RHYTHM FIX — the ONE place both the damage visual AND the ranged
    // projectile fire from. Called either immediately (a unit with no swing
    // sheet — see swingDurMs1x below) or once its strike time is reached (the
    // normal case).
    const fireHit = (k = 0) => {
      due[k] = true;
      // A later hit of a multi-hit cast is only its own visual: the
      // projectile, if any, flew with the first.
      // fireAll() comes through here again once the attacker is back; the
      // first shot has left by then, and a second one flew from the caster as
      // the next turn began (2026-10-06).
      if (k === 0 && !loosed) {
        loosed = true;
        const projKind = PROJECTILE_KIND_BY_ID[idOf(from.u.name)];
        // an arrow rain's shot left the bow RAIN_TOTAL_MS before this hit (launchRain);
        // a cast on the caster's own side shoots nothing (no shot at its own side: Hanca's rally fires no cannonball)
        if (kind === "ranged" && projKind && !rainLaunched && sideOf(foeId) !== sideOf(srcId)) {
          const el = from.u.element;
          battleSound("battle.projectile");
          // Who the hit reaches - read off the hit's own events, as its
          // hit and death requests will be once it lands (playBeat's struckBy).
          const struck = struckBy?.(0) ?? { ids: [foeId], critIds: [] };
          shot = { landBy: simClock + paced(SHOT_LAND_WAIT_MS) };
          projectileRequest = {
            id: srcId, targetId: foeId,
            targetIds: struck.ids.includes(foeId) ? struck.ids : [foeId, ...struck.ids],
            critIds: struck.critIds,
            kind: projKind,
            tint: el ? parseInt(ELEMENT_GLOW[el].slice(1), 16) : null,
            // BattleSpriteScene.js has no access to this component's own
            // paced()/speed closure — passing the raw multiplier through
            // is what lets fireProjectile() apply the exact same
            // "ms / Math.max(1, speed)" scaling every other timing in
            // this file already uses, for 1x/2x/3x.
            speed,
            seq: ++projectileSeq,
            onLand: landShot,
          };
        }
      }
      flush();
    };
    // RHYTHM FIX — the raw 1x swing duration, needed to schedule the hits
    // below. `null` for a unit with no swing sheet at all — fireHit() keeps
    // firing immediately at "arrived" for that case, same as before this fix
    // (there's no clip to time a release against).
    const swingDurMs1x = swingDurationMs(idOf(from.u.name), sideOf(srcId), skillId, crit);
    // The clip the CAST resolves to, not a hardcoded "attack" — see
    // combat/swingClip.ts for why this is derived from the skill's own slot
    // rather than a per-character table. `"attack"` only when the character
    // has no swing sheet at all, in which case playSwing() returns early
    // exactly as it did before. A crit cast plays the slot's crit take.
    const swingAnim = swingClipFor(idOf(from.u.name), skillId, crit) ?? "attack";
    // Sim times (this same tick loop's own `sim` clock, never a separate
    // setTimeout) at which each hit lands — set once "arrived" is known and
    // checked every sub-step, so they survive a backgrounded tab exactly as
    // robustly as "hold"/"back" already do.
    let strikeTimes: number[] | null = null;
    // a cast sound set to a moment of the take (spellCues.ts castAt), played when the clock reaches it
    let castCue: { cue: Parameters<typeof battleSound>[0]; at: number; windowMs: number } | null = null;
    // THE TAKE'S OWN START (2026-10-09): the hits, the hold and the cast's sound are timed from the
    // moment the take really starts (swingRequest.onStart - BattleSpriteScene.playSwing), not from the
    // arrival. A monster's first cast of a spell asked for a sheet still loading and its take started
    // late or never, while the hits landed on the arrival's clock: a blow with no animation, at once
    // (recorded on auto: a skeleton's and a gargoyle's first spell2, 7-26 ms of take before the number).
    // `arrivedAt` is set on arrival; `armed` once the clock runs; past TAKE_WAIT_MS it runs anyway.
    let arrivedAt: number | null = null;
    let takeStartedAt: number | null = null;
    let armed = false;
    /** Every hit due now - a shot still in flight lands when it lands. */
    const releaseAll = () => { for (let k = 0; k < hits; k++) fireHit(k); };
    /** Every hit, now: the attacker is back or the deadline has come - a shot in flight counts as landed. */
    const fireAll = () => { releaseAll(); landShot(); };
    // AN ARROW RAIN (round 4, spellLooks.ts RAIN_TOTAL_MS): the shot leaves the
    // bow at the release, and the hit - its numbers, reaction and sound - comes
    // when the rain lands, RAIN_TOTAL_MS later (paced). Its arrow falls on
    // every living fighter of the other side, as the cast does.
    // A BLOW THAT LANDS LATER THAN ITS SHOT (2026-10-11, spellLooks.ts LAND_DELAY_MS) takes the same road: the
    // lich's bone hands leave at his impact frame, close round every enemy and the hit lands as they hold it.
    const rainMs = kind === "ranged" && isRainSkill(artIdOf(idOf(from.u.name)), skillId) ? paced(RAIN_TOTAL_MS)
      : kind === "ranged" ? paced(landDelayOf(artIdOf(idOf(from.u.name)), skillId)) : 0;
    let rainAt: number | null = null;
    let rainLaunched = false;
    const launchRain = () => {
      rainLaunched = true;
      // the shower's sound as it starts to fall (spellCues.ts rain, 2026-10-11), the hit's with the numbers
      const rainCue = spellSoundFor(srcId, skillId)?.rain;
      if (rainCue) setTimeout(() => battleSound(rainCue, RAIN_TOTAL_MS * (1 - RAIN_UP_FRAC)), paced(RAIN_TOTAL_MS * RAIN_UP_FRAC));
      const projKind = PROJECTILE_KIND_BY_ID[idOf(from.u.name)];
      if (!projKind) return;
      battleSound("battle.projectile");
      const far = units.filter((u) => u.alive && sideOf(u.id) && sideOf(u.id) !== sideOf(srcId)).map((u) => u.id);
      const el = from.u.element;
      projectileRequest = {
        id: srcId, targetId: foeId, targetIds: far.includes(foeId) ? far : [foeId, ...far], kind: projKind,
        tint: el ? parseInt(ELEMENT_GLOW[el].slice(1), 16) : null, speed, seq: ++projectileSeq,
      };
    };
    /** The take's clock, from `at` (its start): the hold, each hit, the cast's sound. */
    const arm = (at: number) => {
      armed = true;
      holdUntil = at + paced(swingHoldMs(from.u.name, sideOf(srcId), skillId, crit));
      // RHYTHM FIX — fireHit() (strike() + the ranged projectile, see
      // its own comment) moves to releaseFracFor()'s own fraction of
      // the swing's own duration instead of firing at frame 0, so
      // the impact visual (and the arrow/bolt launch) land when the
      // swing is actually connecting, not before it's even started —
      // see RELEASE_FRAC_DEFAULT/RELEASE_FRAC_BY_ID's own doc comment
      // for why this is per-character, not one shared fraction. Each hit
      // of a multi-hit cast on its own measured impact frame
      // (combat/hitTiming.ts); a take without one keeps every hit at
      // the release fraction, as before.
      if (swingDurMs1x == null) releaseAll();
      else {
        strikeTimes = hitTimesMs(idOf(from.u.name), swingAnim, hits, swingDurMs1x, releaseFracFor(idOf(from.u.name)), skillId)
          .map((t) => at + paced(t));
        if (rainMs) { rainAt = strikeTimes[0]!; strikeTimes = strikeTimes.map((t) => t + rainMs); }
        // a hit that lands after the take (an arrow rain landing RAIN_TOTAL_MS after its shot) holds the
        // caster until it has: the hold ending first fired it early, with the attacker's return
        holdUntil = Math.max(holdUntil, Math.max(...strikeTimes) + paced(90));
      }
      // the cast's sound as its take starts: the spell's own, else the slot's generic one
      const castSound = spellSoundFor(srcId, skillId);
      // a crit take that is another blow has its own (spellCues.ts critCast: Feekin's kick)
      const critOwn = crit && castSound?.critCast ? { cue: castSound.critCast, at: castSound.critCastAt } : null;
      const spellCue = critOwn ? critOwn.cue : castSound ? castSound.cast : SPELL_CUES[swingAnim];
      // at its own moment of the take when it has one (spellCues.ts castAt, 2026-10-08: a bow drawn
      // as it is drawn); the rest of the take is its window
      const castFrac = critOwn ? critOwn.at : castSound?.castAt;
      const castAt = castFrac ? (swingDurMs1x ?? 0) * castFrac : 0;
      // ON THE BEAT'S OWN CLOCK (2026-10-11), as the hits are: a setTimeout ran on its own and, on a busy page, a
      // wind-up timed 110 ms before a punch came after it (battleSounds.test.ts, Feekin)
      if (spellCue && castAt) castCue = { cue: spellCue, at: at + paced(castAt), windowMs: (swingDurMs1x ?? 0) - castAt };
      else if (spellCue) battleSound(spellCue, swingDurMs1x ?? 0);
    };
    const nominal = paced(APPROACH_MS) + paced(swingHoldMs(from.u.name, sideOf(srcId), skillId, crit)) + paced(RETURN_MS);
    const deadline = performance.now() + nominal * 8 + 2000;

    // the approach's own clock - real time, slowed or stopped while a killcam runs (killcamWarp)
    let simClock = performance.now();
    await new Promise<void>((resolve) => {
      let prev = performance.now();
      let live = true;
      const finish = () => { if (live) { live = false; resolve(); } };

      const tick = (now: number) => {
        if (!live) return;
        if (disposed) { finish(); return; }
        let acc = ((now - prev) / 1000) * killcamWarp(now);
        prev = now;
        // `sim` advances WITH the sub-steps: using the frozen tick timestamp
        // here would make the strike pause unable to elapse inside one tick,
        // so a resumed background tab would need one extra tick per phase.
        // It is its own clock (simClock), not `now`: a killcam slows it.
        let sim = simClock;
        while (acc > 0 && live) {
          const dt = Math.min(0.05, acc);
          acc -= dt;
          sim += dt * 1000;
          simClock = sim; // what a shot loosed in this sub-step counts its landing from
          lungeNow = lungePct && strikeTimes ? lungeAt(sim, strikeTimes, speed) : 0;
          const ev = stepApproach(ap, dt, floor, target, {
            // ...and never before every hit has landed: a shot still flying holds the caster in place
            isSwingDone: () => holdUntil !== 0 && sim >= holdUntil && !shot && landed.every(Boolean),
            // at the target it stands at the target's scale (arrivalScaleMul), growing or shrinking to it on the way
            falloff: (e) => 1 + (arriveMul - 1) * Math.min(1, Math.max(0, e)),
          });
          if (ev?.type === "arrived") {
            arrivedAt = sim;
            // A unit with no swing sheet has nothing to time a release against
            // and no take to wait for — its hits land on arrival, as always.
            if (swingDurMs1x == null) arm(sim);
            // PHASE 2 — "attack" preferred, "spell1" as BattleSpriteScene's
            // own fallback (its playSwing() tries that automatically when a
            // character has no "attack" sheet — e.g. Flena). A no-op for
            // a non-sprite unit (nothing is listening on its id) and for a
            // character with neither sheet (it simply stays idle).
            // RANGED FACING — mirror, not real turning (see attackKind.ts's own
            // doc comment on RANGED_NO_FLIP for the full reasoning). `plan.flip`
            // (approachEngine.ts, never edited here — just read) is
            // "target.x < from.x", i.e. target is left of the attacker on
            // screen; the animation's own NATURAL direction is right for the
            // "back" view (allies) and left for "front" (enemies) — measured
            // on real spell1 frames, not assumed. Mirror only when those
            // disagree. Melee is untouched (it walks up to face the target by
            // moving, never needs this) and a DIRECTIONAL character (real
            // per-angle renders — see the `view` field just below) is
            // excluded unconditionally: mirroring ONE of its own atlases on
            // top would show an anatomically wrong combination (e.g.
            // flena's bow swapping into the wrong hand — confirmed via a
            // pixel-diff comparison of all 4 views).
            const rangedChar = idOf(from.u.name);
            const directionalExcluded = isDirectional(rangedChar);
            const flipX =
              kind === "ranged" && !directionalExcluded && !RANGED_NO_FLIP.has(rangedChar)
                ? (from.u.side === "ally" ? plan.flip : !plan.flip)
                : false;
            // COARSE FACING — the real alternative to mirroring for a
            // directional character. All 4 of its atlases (ne/nw/se/sw) are
            // independently rendered with the weapon in the correct hand (the
            // same pixel-diff investigation above), so instead of flipping
            // one sheet, the swing just plays whichever atlas already faces
            // the target. `plan.facingDir` is the SAME bucket
            // approachEngine.ts already computes for the walk itself —
            // reused here, never re-derived. Undefined for every other
            // character (their `view` field stays unset, and
            // BattleSpriteScene.js's playSwing() falls back to the unit's own
            // stored/default view — unchanged behaviour). Applied to the
            // SWING sheet only; the chain-back idle keeps the unit's own
            // default view (playSwing()'s own doc comment on why).
            const view = isDirectional(rangedChar) ? plan.facingDir : undefined;
            // a battle cry leaves the caster's aura at rest (spellLooks.ts BATTLE_CRIES)
            const auraCue = !isBattleCry(artIdOf(rangedChar), skillId);
            swingRequest = {
              id: srcId, anim: swingAnim, seq: ++swingSeq, speed, flipX, view, skillId: skillId ?? null, hits, auraCue,
              onStart: () => { if (takeStartedAt === null) takeStartedAt = performance.now(); },
            };
          }
          // the take has started (or will not, within TAKE_WAIT_MS): its clock runs from there
          if (!armed && arrivedAt !== null) {
            if (takeStartedAt !== null && sim >= takeStartedAt) arm(Math.max(arrivedAt, takeStartedAt));
            else if (sim >= arrivedAt + TAKE_WAIT_MS) arm(sim);
          }
          // RHYTHM FIX — the delayed hit, checked every sub-step against
          // this SAME `sim` clock (never a separate setTimeout), so it stays
          // exactly as robust under a backgrounded tab as "hold"/"back".
          if (rainAt !== null && !rainLaunched && sim >= rainAt) launchRain();
          if (castCue && sim >= castCue.at) { const c = castCue; castCue = null; battleSound(c.cue, c.windowMs); }
          if (strikeTimes) for (let k = 0; k < hits; k++) if (!due[k] && sim >= strikeTimes[k]!) fireHit(k);
          if (shot && sim >= shot.landBy) landShot();
          // Every hit has landed by now (the last impact frame is inside the
          // clip); fireAll() is the guard that no number is ever dropped.
          if (ev?.type === "returned") { fireAll(); finish(); return; }
        }
        simClock = sim;
        if (now > deadline) { fireAll(); finish(); return; } // never hang the queue
        schedule();
      };

      const schedule = () => {
        let fired = false;
        const go = () => { if (!fired) { fired = true; tick(performance.now()); } };
        requestAnimationFrame(go);
        setTimeout(go, 250);
      };
      schedule();
    });
    mover = null;
    spriteOverride = null;
    setTimeout(() => { if (movingId === srcId) movingId = null; }, 160);
  }

  async function playBeat(b: Beat): Promise<void> {
    // A brand-new battle (Play Again / a new dungeon run reusing this SAME
    // mounted <Battle> — App.svelte never remounts it, only reassigns
    // `battle`) always starts with its own battle-start beat first
    // (eventQueue's own reset-on-shorter-log guarantees this replays from
    // the top) — reset the wave/hold tracking here so nothing from a
    // PREVIOUS battle can ever leak into this one (even when the battle is
    // replaced for some other reason).
    if (b.rest[0]?.type === "battle-start") {
      visibleWave = 1;
      clearAllDying();
      screen = { ...NO_SCREEN, battleId }; // every unit enters full, clean, alive, with an empty gauge
      turnCursor = 0; // a fresh battle's own turn order starts over — see turnCursor's own comment
    }
    // wave-start: advance visibleWave (stage/theme/background all wait for
    // THIS now, not the server's own already-updated battle.wave — see
    // visibleWave's own doc comment) and clear any corpse still held from
    // the wave that just ended — a dead unit must not carry over.
    if (b.rest[0]?.type === "wave-start") {
      const wave = (b.rest[0] as BattleEvent & { wave?: number }).wave;
      clearAllDying();
      triggerTravelVeil();
      visibleWave = typeof wave === "number" ? wave : visibleWave + 1;
    }
    // REPLAYED TURN ORDER — this beat's own turn-start becomes the new GREEN
    // the instant its beat begins (before its own sleep below), so the arrow
    // steps forward in lockstep with the beat queue actually draining, not
    // with the log arriving. See turnOrder/turnCursor/displayActorId's own
    // comments above for the full mechanism.
    if (b.rest[0]?.type === "turn-start") {
      // the unit whose turn just played has spent its gauge (screenState)
      if (displayActorId) screen = withTurnPlayed(screen, battleId, displayActorId);
      // the unit whose turn starts: each of its effects has a turn less (the pills' numbers)
      screen = withTurnStarted(screen, battleId, String((b.rest[0] as BattleEvent & { unitId?: unknown }).unitId));
      turnCursor += 1;
    }

    // KILLING BLOW FIX — hold a just-killed ENEMY in the render list (see
    // enemiesForRender's own doc comment) so playApproach()'s slotOf(foeId)
    // below has something to walk to, BEFORE it's even called. Must happen
    // here, ahead of everything else in this beat.
    const defeatedIds = b.rest.filter((ev) => ev.type === "unit-defeated").map((ev) => String(ev.unitId));
    const killedEnemyIds = defeatedIds.filter((id) => sideOf(id) === "enemy");
    if (killedEnemyIds.length) markDying(killedEnemyIds);

    // KILLING BLOW LOOKAHEAD — see killingBlowRequest's own doc comment above
    // for why the very next queued beat is always battle-end whenever this
    // kill decides it (never a guess, never waiting for that later beat to
    // actually play). `beatQueue[0]` at this point is genuinely the NEXT
    // beat in line: drain()'s own `beatQueue.shift()` already removed THIS
    // beat before calling playBeat() with it.
    const nextEv = beatQueue[0]?.rest[0];
    const killingBlowOutcome = defeatedIds.length && nextEv?.type === "battle-end"
      ? (nextEv as BattleEvent & { outcome: "win" | "lose" | "draw" }).outcome
      : null;
    // THE KILLCAM - the same lookahead, for the end of every wave
    // (combat/killcam.ts killcamFor). It fires with the hit that carries the
    // beat's LAST death, once.
    const kcOn = killcamFor(b.rest, nextEv);
    const kcDeath = kcOn ? lastDeathOf(b.rest) : undefined;
    let kcStarted: number | null = null;
    let kcDone: Promise<void> | null = null;
    // THE NEXT TURN WAITS FOR THE DEATH TAKE, COUNTED FROM THE BLOW (2026-10-12, the developer: "the switch to the
    // next turn after the heroes is sometimes slow, though every animation has finished; the monsters' is fine").
    // The wait for a kill was the whole death take PLUS the corpse's fade, counted from the moment the attacker
    // was back - the walk back and the rest of the take after the blow added on top. Recorded (record.cjs
    // --timing, nelychbo-2@3): after a hero's kill the stage stood still 3.5 s before the next turn; between
    // other turns 1-100 ms. Heroes kill, monsters rarely do. Now: from the blow (`blowAt`), the take alone - the
    // corpse fades while the next turn plays - and its fade only when the kill ends the wave or the fight
    // (`endsWave`), whose next beat clears or covers the field.
    let blowAt: number | null = null;
    const endsWave = nextEv?.type === "wave-start" || nextEv?.type === "battle-end";
    // ...except the fight's end: the victory screen covers the field, so the corpse's fade is nobody's to wait for
    // - the death take itself still plays out whole before the killing blow's hold (2026-10-12)
    const fadeWaits = endsWave && !killingBlowOutcome;
    // After the blow: the usual wait, and with a killcam at least as long
    // from the blow as the death clip needs once the look has slowed it.
    const afterBlow = async (ms: number) => {
      const kc = kcStarted !== null && kcOn;
      const from = kc ? kcStarted! : (blowAt ?? performance.now());
      const until = from + ms + (kc ? killcamDebtMs() / killcamPace(speed) : 0);
      await sleep(Math.max(0, until - performance.now()));
      if (kcDone) await kcDone;
    };

    // One hit's worth of the beat (a multi-hit cast lands hit by hit — see
    // combat/hitTiming.ts), or the whole beat at once where nothing is timed.
    // Everything below reads `evs`, so a death shows with the blow that killed.
    const applyEvents = (evs: BattleEvent[], windowMs = 0, voiced = new Set<string>()) => {
      if (disposed) return; // a hit timed before the fight was left lands nowhere
      const defeatedIds = evs.filter((ev) => ev.type === "unit-defeated").map((ev) => String(ev.unitId));
      if (defeatedIds.length) blowAt = performance.now();
      const kcNow = kcOn && kcStarted === null && !!kcDeath && evs.includes(kcDeath);
      if (kcNow) {
        // the look is on the enemies this blow killed; on a lost fight, the heroes
        const enemiesHit = defeatedIds.filter((id) => sideOf(id) === "enemy");
        kcStarted = performance.now();
        kcDone = startKillcam(enemiesHit.length ? enemiesHit : defeatedIds, b.cast ? String(b.cast.sourceId) : null);
      }
      const deadNow = new Set(defeatedIds);
      for (const ev of evs) applyHitVisual(ev, kcNow && deadNow.has(String(ev.targetId)));
      // The bars, the pills and a death move with what is shown, never ahead of it.
      screen = withEvents(screen, battleId, evs);
      // Target reaction — see hitRequest's own doc comment above for why this
      // is a Set/array, not a single id, and why anyone who ALSO died this
      // beat is excluded. Covers both a normal attack's target(s) AND a
      // standalone DOT tick beat (b.cast === null — this same apply() is
      // the ONLY place either path lands, see the plain apply()+sleep()
      // branch below for the no-attacker case).
      const deadIds = new Set(defeatedIds);
      const hitIds = [...new Set(
        evs
          .filter((ev) => (ev.type === "damage" || ev.type === "effect-tick") && !deadIds.has(String(ev.targetId)))
          .map((ev) => String(ev.targetId)),
      )];
      // who this blow critted - the spell layer draws their landing bigger and
      // brighter; the dead too, so it rides the death request as well
      const critIds = [...new Set(evs.filter((ev) => ev.type === "damage" && ev.crit).map((ev) => String(ev.targetId)))];
      // Whoever this blow reached, the killed too: the blow's own sound plays
      // for a blow that kills as for one that does not (2026-10-06 - it used
      // to ride the survivors' hit reaction, so a killing blow was silent).
      const struck = evs.some((ev) => ev.type === "damage" || ev.type === "effect-tick");
      // A DoT tick shakes its fighter too - the hit take and the grunt, a
      // stunned one as well (its stars stay) - once per turn for all its DoTs.
      const blown = (id: string) => evs.some((ev) => ev.type === "damage" && String(ev.targetId) === id);
      const shaken = hitIds.filter((id) => blown(id) || !tickShaken.has(id));
      for (const id of shaken) if (!blown(id)) tickShaken.add(id);
      if (shaken.length) hitRequest = { ids: shaken, critIds, seq: ++hitSeq, speed };
      if (struck) {
        // Fired from the SAME branch as the visual, on purpose: a sound wired
        // anywhere else eventually drifts a beat away from what is on screen.
        // Melee vs ranged is not in the battle log — it is a property of the
        // attacker, and `attackKindOf` is the same table the projectile
        // decision already uses, so the two can never disagree.
        const attacker = b.cast ? nameOf(String(b.cast.sourceId)) : null;
        const crit = evs.some((ev) => ev.type === "damage" && ev.crit);
        // The spell's own impact, once per call - so once per hit of a
        // multi-hit cast and once for a whole AoE (audio/spellCues.ts). A DoT
        // tick has its own sound per effect, with its number.
        const sound = b.cast ? spellSoundFor(String(b.cast.sourceId), b.cast.skillId) : undefined;
        const ticks = [...new Set(evs.filter((ev) => ev.type === "effect-tick").map((ev) => TICK_SOUNDS[String(ev.effect)]).filter(Boolean))];
        if (sound?.impact && evs.some((ev) => ev.type === "damage")) battleSound(crit && sound.critImpact ? sound.critImpact : sound.impact, windowMs);
        else if (ticks.length) for (const t of ticks) battleSound(t!, windowMs);
        else battleSound(attacker && attackKindOf(attacker) === "ranged" ? "battle.hit.ranged" : "battle.hit.melee", windowMs);
        if (crit) battleSound("battle.crit", windowMs);
        // The hit fighter's voice beside the blow's sound, quieter, at most
        // once per fighter per beat - a multi-hit cast or an AoE is one grunt
        // per fighter, not one per hit - and a DoT's once per turn, with its
        // take. One that died to this blow cries out below instead. At most
        // MAX_GRUNTS at one moment (the developer, 2026-10-06): an AoE on four
        // is two grunts - the others keep their numbers and their takes.
        const grunts = new Set<VoiceSfxId>();
        for (const id of shaken) {
          if (grunts.size >= MAX_GRUNTS) break;
          if (voiced.has(id)) continue;
          const kind = voiceOf(id);
          if (!kind) continue;
          voiced.add(id);
          grunts.add(nextHitVoice(kind));
        }
        // the same file twice at one moment is only louder, not two voices
        for (const cue of grunts) battleSound(cue, windowMs);
      }
      // A heal, a stun, a buff and a debuff as each lands - each sound at most
      // once per moment, so an AoE curse on four is one curse, not twelve.
      const landed = new Set<ReturnType<typeof effectSoundOf>>();
      for (const ev of evs) {
        // the healer's own heal where it has one - the death knight's dark heal (spellCues.ts healSoundOf)
        if (ev.type === "heal") landed.add(healSoundOf(artIdOf(idOf(nameOf(String(ev.sourceId))))));
        else if (ev.type === "unit-revived") landed.add(REVIVE_SOUND);
        // DEBUFFS is the engine's own set (already imported above for the
        // effect chips) — a hand-written list here would be the copy that
        // drifts the day somebody adds an effect.
        else if (ev.type === "effect-applied") landed.add(effectSoundOf(String(ev.effect), DEBUFFS.has(ev.effect)));
      }
      for (const cue of landed) battleSound(cue, windowMs);
      const fxItems = fxItemsFor(evs, new Set(defeatedIds));
      if (fxItems.length) effectRequest = { items: fxItems, seq: ++effectSeq, speed };
      // Killing blow (2026-08-30, round 2) — the target's own `dead`
      // clip, fired at the SAME strike moment as hitRequest above. See
      // deathRequest's own doc comment for why this covers both sides.
      if (defeatedIds.length) {
        deathRequest = { ids: defeatedIds, critIds, seq: ++deathSeq, speed };
        battleSound("battle.death", windowMs);
        // Each one's own death cry, with its death take - a blow's or a DoT's;
        // two witches dying at once cry once (the same file twice is only louder).
        const cries = new Set(defeatedIds.map((id) => voiceOf(id)).filter((k) => k !== undefined).map((k) => DEATH_VOICE[k]));
        for (const cue of cries) battleSound(cue, windowMs, true);
      }
    };
    const apply = () => applyEvents(b.rest);
    /**
     * Who one hit's events reach on the far side of `by` - struck (damage, a tick) or killed - and whom it crits.
     * What a shot flies at, read BEFORE the hit lands: the hit's own requests (hitRequest, deathRequest) are made
     * from the same events once it has (applyEvents).
     */
    const struckIn = (evs: BattleEvent[], by: string) => {
      const far = (id: string) => !!sideOf(id) && sideOf(id) !== sideOf(by);
      const ids = [...new Set(evs.flatMap((ev) =>
        ev.type === "damage" || ev.type === "effect-tick" ? [String(ev.targetId)] : ev.type === "unit-defeated" ? [String(ev.unitId)] : []))].filter(far);
      const critIds = [...new Set(evs.filter((ev) => ev.type === "damage" && ev.crit).map((ev) => String(ev.targetId)))].filter(far);
      return { ids, critIds };
    };
    const src = b.cast ? String(b.cast.sourceId) : null;
    const targets = (b.cast?.targetIds as string[] | undefined) ?? [];
    // Hit by hit: segment k is the k-th hit's events (combat/hitTiming.ts).
    const segments = splitByHit(b.rest);
    // The engine rolls the crit once per SINGLE-TARGET cast, before the hits,
    // and that crit picks the take (swingClipFor). An AoE rolls per target
    // and always plays its normal take.
    const castCrit = targets.length === 1 && b.rest.some((ev) => ev.type === "damage" && ev.crit);
    // A heal/buff on your own side has nobody to walk to — cast in place.
    const foe = src ? targets.find((id) => sideOf(id) && sideOf(id) !== sideOf(src)) : undefined;
    // `standing`, not `u.alive`: a fighter killed LATER in this response is
    // dead in `battle` already, and used to strike in place, at once.
    if (src && foe && standing(src)) {
      // How long each hit's moment lasts on screen at 1x: the rest of the take
      // after its impact frame, and the walk back (battleSound).
      const skillId = b.cast?.skillId as string | undefined;
      const char = idOf(nameOf(src));
      const take = swingDurationMs(char, sideOf(src), skillId, castCrit);
      const takeAnim = swingClipFor(char, skillId, castCrit);
      const hitAt = take !== null && takeAnim ? hitTimesMs(char, takeAnim, segments.length, take, releaseFracFor(char), skillId) : [];
      const hitWindowMs = (k: number) => (take !== null ? take - (hitAt[k] ?? take) : HOLD_MS) + RETURN_MS;
      const voiced = new Set<string>();
      await playApproach(src, foe, (k) => applyEvents(segments[k] ?? [], hitWindowMs(k), voiced), skillId, castCrit, segments.length, isSideWide(char, skillId),
        (k) => struckIn(segments[k] ?? [], src));
      // Extend the gap before the NEXT beat starts so a killed enemy's own
      // `dead` clip has time to actually play — the old flat BEAT_GAP (90ms)
      // is nowhere near a ~2s+ clip. `!disposed` mirrors playApproach()'s own
      // guard (this component may have been unmounted mid-approach).
      if ((killedEnemyIds.length || kcStarted !== null) && !disposed) await afterBlow(killedEnemyIds.length ? paced(deathWaitMs(killedEnemyIds, fadeWaits)) : 0);
    } else if (src && b.cast && standing(src) && swingClipFor(idOf(nameOf(src)), b.cast.skillId as string | undefined, false)) {
      // A CAST ON THE CASTER'S OWN SIDE PLAYS ITS TAKE (round 5, the developer:
      // "the battle cry plays no animation, the fighter stands in idle"). A
      // heal, a blessing, a battle cry has nobody to walk to, so it used to
      // come here without a swing at all - only castRequest, for the effects
      // - and every one of them (Lena 2 and 3, Hanca's, Mesna's and Feekin's
      // cries) stood idle through its own spell. It now plays where the
      // caster stands, through the same playApproach a side-wide cast takes,
      // aimed at the caster itself so it never turns towards an ally: the
      // take, its cast sound, the effect layer (from the swing) and what
      // landed, at the take's own moment.
      const skillId = b.cast.skillId as string | undefined;
      const char = idOf(nameOf(src));
      const take = swingDurationMs(char, sideOf(src), skillId, false);
      const takeAnim = swingClipFor(char, skillId, false);
      const hitAt = take !== null && takeAnim ? hitTimesMs(char, takeAnim, segments.length, take, releaseFracFor(char), skillId) : [];
      const hitWindowMs = (k: number) => (take !== null ? take - (hitAt[k] ?? take) : HOLD_MS) + RETURN_MS;
      const voiced = new Set<string>();
      await playApproach(src, src, (k) => applyEvents(segments[k] ?? [], hitWindowMs(k), voiced), skillId, false, segments.length, true);
      if ((killedEnemyIds.length || kcStarted !== null) && !disposed) await afterBlow(killedEnemyIds.length ? paced(deathWaitMs(killedEnemyIds, fadeWaits)) : 0);
    } else {
      // See castRequest's own doc comment: this branch has no swing, so the
      // effect layer would otherwise never hear that a cast happened. Only
      // for a real cast by a fighter still standing - a standalone effect
      // tick (b.cast === null) is nobody's cast, and a dead caster has no
      // sprite to stand an effect on - whose character has no take to play.
      if (src && b.cast && standing(src)) {
        castRequest = { id: src, skillId: (b.cast.skillId as string | undefined) ?? null, seq: ++castSeq, speed };
        const cast = spellSoundFor(src, b.cast.skillId)?.cast;
        if (cast) battleSound(cast);
      }
      apply();
      await afterBlow(paced(killedEnemyIds.length ? deathWaitMs(killedEnemyIds, fadeWaits) : BEAT_GAP));
    }
    // Fires on THIS beat, right after its own normal kill visuals/hold — the
    // scene sits at the strike that caused it, not deferred to the separate
    // battle-end beat that follows. Shared by both branches above so it
    // never runs twice and never needs its own copy of the outcome lookup.
    if (killingBlowOutcome && !disposed) {
      await playKillingBlow({
        attackerId: src,
        skillId: b.cast ? String(b.cast.skillId) : null,
        victimIds: defeatedIds,
        outcome: killingBlowOutcome,
      });
    }
  }

  /** Whether `tutorialHold` keeps this beat waiting: only a beat that STARTS a
   *  turn, so the battle-start and a wave's arrival still set the field up
   *  under the knight's words, and a turn already playing is never cut. */
  function heldByTutorial(beat: Beat): boolean {
    const ev = beat.rest[0];
    if (!tutorialHold || ev?.type !== "turn-start") return false;
    return tutorialHold === "all" || sideOf(String((ev as BattleEvent & { unitId?: unknown }).unitId)) === "enemy";
  }

  async function drain(): Promise<void> {
    if (draining) return;
    draining = true;
    sequencePlaying = true;
    try {
      // nothing plays under the loading screen (startHeld)
      while (startHeld && !disposed) await sleep(50);
      while (beatQueue.length && !disposed) {
        // nobody's turn starts while the tutorial talks (tutorialHold); the
        // last beat's watchdog must not count the reading as a stall
        if (heldByTutorial(beatQueue[0]!)) {
          clearTimeout(seqWatchdogT);
          while (beatQueue.length && heldByTutorial(beatQueue[0]!) && !disposed) await sleep(50);
          if (disposed || !beatQueue.length) break;
        }
        armSeqWatchdog();
        // never animate under the stage-change march / travel veil
        while (transitioning && !disposed) await sleep(50);
        if (disposed) break;
        const beat = beatQueue.shift()!;
        fadeTurnSounds(beat);
        await playBeat(beat);
      }
    } finally {
      draining = false;
      sequencePlaying = false;
      clearTimeout(seqWatchdogT);
      // Left mid-replay (2026-10-06): `battle` is already null by now - App
      // sets it before its {#if} unmounts this - so `log` and `units` would
      // read null.status. That TypeError was thrown on every such exit.
      if (!disposed) {
        logPlayed = logQueued;
        // Everything queued has played: the screen is the server's state -
        // unless a newer response has landed and is not queued yet.
        if (logQueued >= log.length) screen = settledScreen(battleId, units, screen);
      }
    }
  }

  /** Read once, at mount: a resumed fight skips the log it was handed first. */
  let skipFirstLog = untrack(() => resumed);
  $effect(() => {
    // `log` is the $derived above — touching it here is what subscribes this
    // effect to it. `nameMap` is read inside describeEvent (same source), so
    // names resolve for the very first batch too.
    if (skipFirstLog) {
      // Come back to (`resumed`): everything already fought is the server's
      // state now, not a replay - the wave, the HP, the effects and the turn
      // order stand where they are; the next response plays as usual.
      skipFirstLog = false;
      eventQueue.consume(log);
      logQueued = log.length;
      logPlayed = log.length;
      untrack(() => {
        turnCursor = turnOrder.length;
        visibleWave = battle.status !== "finished" ? battle.wave ?? 1 : visibleWave;
        screen = settledScreen(battleId, units, NO_SCREEN);
      });
      return;
    }
    const fresh = eventQueue.consume(log);
    logQueued = log.length;
    if (!fresh.length) {
      if (!draining) logPlayed = logQueued;
      return;
    }
    // Every event's line, in a dev build only: a release
    // build wrote one console line per hit, heal and turn of every fight.
    if (import.meta.env.DEV) {
      for (const ev of fresh) {
        const line = describeEvent(ev);
        if (line) console.log(`[battle-events] ${line}`);
      }
    }
    beatQueue.push(...toBeats(fresh));
    void drain();
  });

  // Every exit path (QUIT DUNGEON mid-battle, the PvP/victory/defeat "back"
  // buttons) funnels through App.svelte's onExit -> `battle = null` +
  // `phase = "home"`, which drops <Battle> from the {#if} that mounts it —
  // a real unmount, not just a prop change. clearAllDying() here cancels
  // every still-pending per-id safety timer (markDying) so none of them
  // fires a pointless (harmless, but wasteful) write after teardown.
  $effect(() => () => {
    disposed = true;
    clearAllDying();
    for (const t of floaterPruneTs) clearTimeout(t);
    floaterPruneTs.clear();
    // Left mid-replay (2026-10-06): the replay stops at the next await
    // (drain/playBeat/playApproach check `disposed`); nothing queued plays,
    // no timer fires into a battle that is gone, and what is still sounding
    // fades rather than ringing on over the lobby.
    beatQueue.length = 0;
    for (const t of [seqWatchdogT, transitioningT, killcamT]) clearTimeout(t);
    killcamLive = null;
    for (const p of [...turnSounds, ...cries]) p.fadeOut(CUT_FADE_S);
    turnSounds = [];
    cries = [];
  });

  // DEV-ONLY debug hook (devTools prop, same gate as the instakill button) —
  // mirrors this project's own established window.__spriteOfficial /
  // window.__spritelab convention for live verification. Not read by any
  // production code path, and not in a release build (DEV_SCENES).
  if (DEV_SCENES) $effect(() => {
    if (!devTools) return;
    (window as unknown as { __battle?: unknown }).__battle = {
      dyingIds: () => [...dyingIds],
      visibleWave: () => visibleWave,
      sequencePlaying: () => sequencePlaying,
      // how much of the log the screen has played (tools/battle_positions --lead)
      logPlayed: () => logPlayed,
      killingBlowRequest: () => killingBlowRequest,
      killingBlowSeq: () => killingBlowSeq,
      killcamSeq: () => killcamSeq,
      killcamRequest: () => killcamRequest,
      markDying, removeDying, clearAllDying, deathClipMs, deathWaitMs,
      // replayed turn order (2026-09-02) — live verification only
      turnOrder: () => [...turnOrder],
      turnCursor: () => turnCursor,
      displayActorId: () => displayActorId,
      displayNextId: () => displayNextId,
      serverActorId: () => actorId,
      serverNextId: () => nextId,
    };
    return () => { delete (window as unknown as { __battle?: unknown }).__battle; };
  });

  /**
   * Placement for one fighter — its slot, or the live override while it moves.
   * z-index is the floor depth (top%) for EVERYONE, not a fixed ally-20 /
   * enemy-10: on one shared scale a unit walking upfield correctly slides
   * behind the ones standing in front of it. The relative order at rest is
   * unchanged (allies top 85 → 85, enemies top 42-46 → 42-46), and .fighters
   * is its own stacking context so these never compete with the HUD.
   */
  function placeStyle(s: Slot): string {
    const m = mover?.id === s.u.id ? mover : null;
    const left = m ? m.left : s.left;
    const top = m ? m.top : s.top;
    const sc = m ? m.scale : s.scale;
    return `left:${left}%; top:${top}%; --sc:${sc}; z-index:${Math.round(m ? m.z : s.top)}`;
  }
  /** The one place a chosen cast leaves this component: a skill and its target, nothing else. */
  function commit(skillId: string, targetId: string) {
    onSubmit(skillId, targetId);
  }

  function pickSkill(skill: SkillView) {
    if (busy || battle.status !== "awaiting" || minigameOn || sequencePlaying) return;
    if ((skill.remaining ?? 0) > 0) return; // on cooldown — not castable
    // An area spell, a group buff and a self buff go on the press, on both
    // layouts; only a one-target skill waits for its target (the developer,
    // 2026-10-18, for the PC HUD - the phone always did).
    switch (skill.targetType) {
      case "self": commit(skill.id, battle.actorId); return;
      case "all-allies": commit(skill.id, allies.find((u) => u.alive)!.id); return;
      case "all-enemies": commit(skill.id, enemies.find((u) => u.alive)!.id); return;
      default: selectedSkill = skill;
    }
  }
  function targetableSide(): "ally" | "enemy" | null {
    if (!selectedSkill) return null;
    const t = selectedSkill.targetType;
    return t === "ally-single" || t === "all-allies" || t === "self" ? "ally" : "enemy";
  }
  /**
   * Whether the selected skill may be cast on `u`: its side, alive, and a
   * self buff on the caster alone - the server's own rule (`validTargetsFor`,
   * src/engine/manual.ts). An area spell takes any unit of its side; it hits
   * them all wherever it is aimed. Neither layout selects an area spell or a
   * self buff any more (they go on the press) - the rule stays whole for
   * whatever does.
   */
  function pcTargetOk(u: RenderUnit): boolean {
    if (!selectedSkill || !u.alive || u.side !== targetableSide()) return false;
    return selectedSkill.targetType !== "self" || (battle.status === "awaiting" && u.id === battle.actorId);
  }
  // With no spell selected, a press on an enemy fires the BASIC attack at it
  // (the leftmost/gold circle — no need to press it first), on both layouts
  // (the developer, 2026-10-18, for the PC HUD). A selected spell still
  // targets exactly as before.
  const basicSkill = $derived(skillCircles[0] ?? null);
  function canQuickAttack(unit: RenderUnit): boolean {
    return (
      !selectedSkill && !busy && !autoOn && !minigameOn && battle.status === "awaiting" &&
      unit.side === "enemy" && unit.alive &&
      !!basicSkill && (basicSkill.remaining ?? 0) === 0
    );
  }
  /** Whether a press on `u` would act right now - a spell's target, or the quick basic attack. */
  function isTargetable(u: RenderUnit): boolean {
    if (pcFoeTurn) return false; // the opponent's turn: nothing of theirs to aim (PC HUD)
    return !sequencePlaying && (selectedSkill ? pcTargetOk(u) : canQuickAttack(u));
  }
  /**
   * Where each fighter can be pressed: its idle silhouette over the frame it
   * is drawn in (combat/hitShape.ts, reported by the sprite scene). A fighter
   * that has one is pressed ONLY there - its `.fighter` box lets every press
   * through - and a fighter shown dead has no target at all, so a corpse,
   * seen or faded, never stands in front of the living (the developer,
   * 2026-10-11: the death knight could not be clicked behind a dead witch).
   * Raised again, it is not shown dead and its silhouette is back - once its
   * black column has fallen: until then the scene reports its box `hidden`,
   * no target is drawn for it and its own box still lets presses through
   * (2026-10-12, Battle.raisedHidden.test.ts).
   */
  let hitBoxes = $state<Record<string, HitBox>>({});
  function pickTarget(unit: RenderUnit) {
    if (busy || battle.status !== "awaiting" || minigameOn || sequencePlaying || pcFoeTurn) return;
    if (selectedSkill) {
      if (!pcTargetOk(unit) || (pcHud && autoOn)) return;
      commit(selectedSkill.id, unit.id);
      selectedSkill = null;
      return;
    }
    if (canQuickAttack(unit)) commit(basicSkill!.id, unit.id);
  }

  // The combat HUD's own 3 skill slots. Always exactly
  // 3 (skillCircles.length is 1-3 in practice — a hero starts with 1
  // unlockedSpell and buys up to maxSpells via the Gold-sink spellUnlock
  // system, config.ts's tiers.length+1 caps maxSpells at 3 — never more).
  // Any slot beyond skillCircles.length has no data at all (the server never
  // sends a not-yet-purchased spell's name/id — activeSkills() in heroes.ts
  // literally slices the unit's skill array to `unlockedSpells` entries), so
  // "locked" here means exactly what it visually says: not purchased yet.
  const hudActor = $derived(units.find((u) => u.id === actorId) ?? null);
  const hudSkills = $derived(
    Array.from({ length: 3 }, (_, i) => {
      const sk = skillCircles[i];
      if (!sk) return { state: "locked" as const };
      const cd = sk.remaining ?? 0;
      return {
        state: (cd > 0 ? "cooldown" : "ready") as "ready" | "cooldown",
        turns: cd,
        id: sk.id,
        label: sk.name,
        reach: skillReach(sk),
        cooldownText: skillCooldown(sk),
        description: skillDescription(sk.id),
        selected: selectedSkill?.id === sk.id,
        // while the attack sequence plays out, ready slots render dimmed
        // (plain gold frame + light dark wash) so the lock is visible
        busy: sequencePlaying,
      };
    }),
  );
  // Reuses pickSkill()/the exact same selectedSkill=null cancel the standalone
  // ✕ button already does — no new mutation path, just a second way to reach
  // the same one. Tap-to-toggle (tapping the ALREADY-selected slot again
  // cancels) replaces the old DOM's separate cancel button, which the fixed
  // 3-slot HUD has no spare geometry for; switching directly to a DIFFERENT
  // skill still works exactly as before, since pickSkill() itself already
  // overwrites selectedSkill unconditionally for that case.
  // -- the PC layout's battle HUD (combat/PcBattleHud.svelte) --
  const portraitOfUnit = (u: { name: string }) => tilePortraitUrl(idOf(u.name)) ?? avatarOf(idOf(u.name));
  const unitIndex = $derived(new Map(units.map((u) => [u.id, u])));
  /**
   * The acting unit is the OPPONENT's: only a PvP fight awaits on the other
   * side's turn (ranked waits for the other player; App mirrors the state, so
   * "enemy" is theirs). The PC HUD shows their hero as theirs and offers
   * nothing to press or aim - the skills on offer are theirs, and the server
   * refuses every cast then (PVP_NOT_YOUR_TURN).
   */
  const pcFoeTurn = $derived(pcHud && battle.status === "awaiting" && unitIndex.get(battle.actorId)?.side === "enemy");
  /** An Arena fight (the pause window's quit is FORFEIT): no AUTO there. */
  const pcPvp = $derived(!!onForfeit);
  const pcOrder = $derived.by<TimelineUnit[]>(() => {
    if (!pcHud) return [];
    // a finished fight still plays its last turns (the HUD stays until the result):
    // the log's own order, with nothing projected after it
    return timelineIds(turnOrder, turnCursor, battle.status !== "finished" ? battle.turnOrder ?? [] : [])
      .map((id) => unitIndex.get(id))
      .filter((u): u is RenderUnit => !!u)
      .map((u) => ({ id: u.id, name: u.name, side: u.side as "ally" | "enemy", portrait: portraitOfUnit(u) }));
  });
  const pcActor = $derived.by(() => {
    if (!pcHud || battle.status !== "awaiting") return null;
    const u = unitIndex.get(battle.actorId);
    return u ? { name: u.name, portrait: portraitOfUnit(u), element: u.element ?? lastElementById[u.id] ?? null } : null;
  });
  const pcLog = $derived.by(() => {
    if (!pcHud) return [];
    const names = new Map(units.map((u) => [u.id, { name: u.name, side: u.side as "ally" | "enemy" }]));
    // the server names every skill the log has used (enemies' included); the
    // log is cut at the screen's turn, so a name never comes before its cast
    const skillNames = new Map([
      ...Object.entries(battle.status !== "finished" ? battle.skillNames ?? {} : {}),
      ...skillCircles.map((sk) => [sk.id, sk.name] as [string, string]),
    ]);
    return logLines(log.slice(0, screenCut), names, skillNames);
  });
  /** Where the log is cut for what the HUD tells: the turn the screen has reached (pcBattle.ts logCut). */
  const screenCut = $derived(battle.status !== "finished" && turnCursor >= turnOrder.length ? log.length : logCut(log, turnCursor));
  // The Arena's minigames and blessings, read off the log at the screen's place - never off the state, which is
  // the server's after the whole response (pcBattle.ts).
  const arenaShown = $derived(blessingsAt(log, screenCut));
  const arenaLines = $derived(pcPvp ? {
    you: blessingLines(arenaShown, "ally", playedAt(log, screenCut)),
    foe: blessingLines(arenaShown, "enemy", playedAt(log, screenCut)),
  } : null);
  /** The round of each entry of the turn order, aligned with pcOrder (the log's turns, then the projection). */
  const pcRounds = $derived(battle.status === "finished" ? [] : [...logRounds(log).slice(Math.max(0, turnCursor - 1)), ...(battle.turnRounds ?? [])]);
  const pcMinigame = $derived.by<PcMinigameMark | null>(() => {
    if (!nextMinigame || battle.status === "finished") return null;
    const at = minigameMarkerAt(pcRounds.slice(0, pcOrder.length));
    return { at, reward: blessingName(nextMinigame.reward), roundsAway: Math.max(1, nextMinigame.round - (pcRounds[0] ?? 0)) };
  });
  /** The phone's line: how far off the next minigame is - words, as the PC's chip says it (no emoji in the game). */
  const phoneMinigameText = $derived(pcMinigame && !minigameOn
    ? (pcMinigame.roundsAway <= 1 ? "MINIGAME NEXT ROUND" : `MINIGAME IN ${pcMinigame.roundsAway} ROUNDS`)
    : null);
  let pcLogOpen = $state(false);
  /**
   * Where each ally's bars are on the field (.battle px) - the plates under the
   * allies and the skills over the acting one stand by them (the developer's
   * pick E1, 2026-10-17). Read from the fighters' own DOM boxes - but a
   * melee attacker's box walks to its target and back, so they are read only
   * while no beats play (on every turn once the screen has settled, and on a
   * resize), never mid-attack.
   */
  let pcBoxes = $state<Record<string, { left: number; top: number }>>({});
  /** The top centre of a fighter's bars, in .battle's own px. */
  function barBoxOf(id: string): { left: number; top: number } | null {
    const el = document.querySelector(`.fighter[data-unit-id="${id}"] .barstack`);
    const b = el?.closest(".battle")?.getBoundingClientRect();
    const r = el?.getBoundingClientRect();
    return r && b ? { left: r.left + r.width / 2 - b.left, top: r.top - b.top } : null;
  }
  /**
   * Every living figure as the PC HUD's skills must keep clear of it (2026-10-18,
   * combat/pcBattle.ts placeSkills): its click area, its bars and its body (the
   * scene's own height of it, a box 0.6 of that wide over its feet), in .battle px.
   */
  let pcFigures = $state<PcFigure[]>([]);
  let spriteLayer = $state<{ scene(): any } | null>(null);
  function figureBoxesOf(u: RenderUnit, b: DOMRect, field: DOMRect | undefined): Box[] {
    const rel = (r: DOMRect): Box => ({ l: r.left - b.left, t: r.top - b.top, r: r.right - b.left, b: r.bottom - b.top });
    const out: Box[] = [];
    const hit = document.querySelector(`.hit[data-hit-id="${u.id}"]`)?.getBoundingClientRect();
    if (hit && hit.width > 0) out.push(rel(hit));
    for (const el of document.querySelectorAll(`.fighter[data-unit-id="${u.id}"] .barstack, .fighter[data-unit-id="${u.id}"] .barshape`)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0) out.push(rel(r));
    }
    const s = spriteLayer?.scene?.()?._slot?.(u.id);
    if (s && field && field.height > 0) {
      const f = field.height / 1080, cx = field.left + s.x * f, foot = field.top + s.footY * f, h = s.bodyH * f;
      out.push({ l: cx - h * 0.3 - b.left, t: foot - h - b.top, r: cx + h * 0.3 - b.left, b: foot - b.top });
    }
    return out;
  }
  function measurePcBoxes() {
    const out: Record<string, { left: number; top: number }> = {};
    for (const u of units) if (u.side === "ally") { const b = barBoxOf(u.id); if (b) out[u.id] = b; }
    pcBoxes = out;
    const b = document.querySelector(".battle")?.getBoundingClientRect();
    const field = document.querySelector(".battle .field")?.getBoundingClientRect();
    pcFigures = b ? units.filter((u) => !shownDead(u)).map((u) => ({ id: u.id, side: u.side as "ally" | "enemy", boxes: figureBoxesOf(u, b, field) })) : [];
  }
  // a resize moves every figure: read them again
  let pcResized = $state(0);
  $effect(() => {
    if (!pcHud || battle.status !== "awaiting" || sequencePlaying) return;
    void battle.actorId; void units.length; void turnCursor; void hitBoxes; void pcResized;
    const raf = requestAnimationFrame(measurePcBoxes);
    return () => cancelAnimationFrame(raf);
  });
  $effect(() => {
    if (!pcHud) return;
    const on = () => pcResized++;
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  });
  const pcAllies = $derived.by<PcAlly[]>(() => {
    // every status: the plates read the SCREEN's HP, and stay while a finished fight plays out
    if (!pcHud) return [];
    const ids = pcOrder.map((o) => o.id);
    return units.filter((u) => u.side === "ally").map((u) => {
      const at = ids.indexOf(u.id);
      return {
        id: u.id, name: u.name, portrait: portraitOfUnit(u),
        hp: shownHp(u, screen, battleId, screenSettled), maxHp: u.maxHp, alive: !shownDead(u),
        // NOW and IN n read the turn order's own diamonds: the screen's turn, which
        // lags the server's while the last cast's beats still play
        now: at === 0, actsIn: at < 0 ? null : at, x: pcBoxes[u.id]?.left ?? null,
      };
    });
  });
  const pcActorBox = $derived(pcFoeTurn || battle.status !== "awaiting" ? null : (pcBoxes[battle.actorId] ?? null));
  /** The unit the pointer is on, and the one Tab picked; Space casts on the latter, else on the former. */
  let pcHoverId = $state<string | null>(null);
  let pcKeyId = $state<string | null>(null);
  $effect(() => { if (battle.status !== "awaiting" || sequencePlaying) pcKeyId = null; });
  // a skill picked on one turn is not the next turn's (PC: every cast is picked first).
  // Keyed on the turn's VALUE: ranked polls hand a new `battle` object with the
  // same turn every 800 ms, and an effect reading `battle` dropped the pick on each.
  const pcTurnKey = $derived(battle.status === "awaiting" ? `${battle.turn}:${battle.actorId}` : null);
  // a re-run for any other reason (a prop handed again) leaves the pick alone
  let pcLastTurnKey: string | null = null;
  $effect(() => {
    const key = pcTurnKey;
    if (key === pcLastTurnKey) return;
    pcLastTurnKey = key;
    if (pcHud) selectedSkill = null;
  });
  // a target Tab picked for another skill (an enemy, and now a heal) is no target any more
  $effect(() => {
    const id = pcKeyId;
    if (!id) return;
    const u = unitIndex.get(id);
    if (!u || !isTargetable(u)) pcKeyId = null;
  });
  const pcAimId = $derived(pcKeyId ?? pcHoverId);
  /** The skill a target is shown for: the one picked, else the basic attack a press on an enemy fires. */
  const pcSkill = $derived<SkillView | null>(selectedSkill ?? (basicSkill && (basicSkill.remaining ?? 0) === 0 ? basicSkill : null));
  /** The server's estimate for the aimed-at enemy, with that unit - for the shadow on the bars it hits. */
  const pcEstimate = $derived.by(() => {
    if (!pcHud || !pcAimId || battle.status !== "awaiting") return null;
    const u = unitIndex.get(pcAimId);
    if (!u || u.side !== "enemy" || !isTargetable(u) || !pcSkill) return null;
    // no range for a cast the server says has none (a PvP skill check): no shadow
    if ((battle.unrangedSkills ?? []).includes(pcSkill.id)) return null;
    const est = estimateFor(battle.damagePreview, pcSkill.id, u.id, u.id);
    return est ? { u, est } : null;
  });
  /** The pointer on skill i of the PC panel (null: off it) - an area spell shows its shadow from there. */
  let pcSkillHover = $state<number | null>(null);
  /**
   * Every unit the shown cast would hit, with the server's estimate: the aimed
   * cast's whole hit list (an area spell: every enemy, whichever is aimed
   * at), or an area spell's while the pointer is on its button. Whether a cast HAS a range is the server's answer,
   * never this client's: a cast a PvP skill check will scale comes with no
   * `damagePreview` entry and its id in `unrangedSkills` (src/engine/
   * preview.ts) - drawn from neither, whatever PvP settings are loaded here.
   */
  const pcShadowHits = $derived.by<Record<string, DamageEstimate>>(() => {
    if (!pcHud || battle.status !== "awaiting" || sequencePlaying || pcFoeTurn) return {};
    const unranged = new Set(battle.unrangedSkills ?? []);
    const area = pcSkillHover === null ? null : skillCircles[pcSkillHover];
    if (area?.targetType === "all-enemies" && !autoOn) {
      return unranged.has(area.id) ? {} : (Object.values(battle.damagePreview?.[area.id] ?? {})[0] ?? {});
    }
    if (!pcEstimate || !pcSkill) return {};
    return hitsFor(battle.damagePreview, pcSkill.id, pcEstimate.u.id);
  });
  /** The HP the shown cast would take, drawn on each hit unit's own bar (and the boss bar). */
  const pcGhosts = $derived.by(() => {
    const out: Record<string, ReturnType<typeof hpGhost>> = {};
    for (const [id, est] of Object.entries(pcShadowHits)) {
      const u = unitIndex.get(id);
      if (u) out[id] = hpGhost(shownHp(u, screen, battleId, screenSettled), u.maxHp, est);
    }
    return out;
  });
  function pcHoverIn(u: RenderUnit) { if (!pcHud) return; pcHoverId = u.id; pcKeyId = null; }
  function pcHoverOut(u: RenderUnit) { if (pcHoverId === u.id) pcHoverId = null; }
  /**
   * The PC layout's keys in a fight: 1-3 a skill (an area spell, a group or
   * self buff casts at once; a one-target skill waits for its target), Tab a
   * target, Space casts on the target (the one Tab picked, else the one under
   * the pointer; Enter does the same) - the picked skill, or with none picked
   * the basic attack on an enemy, as a press on it does. A AUTO, L the log,
   * Esc the pause window (in the Arena the one offering FORFEIT). On the
   * opponent's turn only L and Esc; in the Arena no A.
   */
  function pcKeys(e: KeyboardEvent) {
    if (!pcHud || e.ctrlKey || e.altKey || e.metaKey || typingInto(e.target)) return;
    const k = e.key;
    // Nothing to press by key right now, but the fight is still on screen: the page's own Tab, Space and
    // Enter must not walk to a button around it and press it (the chat's, the side menu's). The minigame's
    // card keeps its own controls, and its keys are read on the window (MinigameCard's onKey).
    if (minigameOn || battle.status !== "awaiting") {
      const inCard = e.target instanceof Element && !!e.target.closest(".mglay");
      if (!resultReady && (k === "Tab" || ((k === " " || k === "Enter") && !inCard))) e.preventDefault();
      return;
    }
    if (k === "l" || k === "L") { pcLogOpen = !pcLogOpen; return; }
    // The tutorial's fight is played by pointer only: its steps end on a press
    // of the control they point at, and a skill picked or cast by key would
    // leave the step waiting for a press that no longer comes - with the
    // enemies held (tutorialHold) until it does.
    if (tutorialFight) { if (k === "Tab" || k === " ") e.preventDefault(); return; }
    if (k === "Escape") { document.querySelector<HTMLElement>('.hotzone[aria-label="gear"], .pcb .gear')?.click(); return; }
    if (pcFoeTurn) { if (k === "Tab" || k === " ") e.preventDefault(); return; }
    if (k === "1" || k === "2" || k === "3") { if (!autoOn) hudSkillClick(Number(k) - 1); return; }
    if (k === "a" || k === "A") { if (!pcPvp) tapAuto(); return; }
    if (k === "Tab") {
      e.preventDefault();
      const list = units.filter((u) => !shownDead(u) && isTargetable(u));
      if (!list.length) return;
      const i = list.findIndex((u) => u.id === pcKeyId);
      const next = list[(i + (e.shiftKey ? list.length - 1 : 1)) % list.length]!;
      pcKeyId = next.id;
      return;
    }
    if (k === " " || k === "Enter") {
      e.preventDefault();
      const u = pcAimId ? unitIndex.get(pcAimId) : undefined;
      if (u && !autoOn) { pickTarget(u); pcKeyId = null; }
    }
  }

  function hudSkillClick(i: number) {
    const sk = skillCircles[i];
    if (!sk) return; // locked slot — no skill exists here yet
    if (pcHud && autoOn) return; // auto plays the turn: nothing to pick on the PC panel
    if (selectedSkill?.id === sk.id) { selectedSkill = null; return; }
    pickSkill(sk);
  }

  // ── victory reward-scene inputs (built from the settled rewards) ──
  // Run heroes = the ally participants (name → art id + element), capped at 4,
  // each with the hero XP the server's settlement says that instance received
  // and marked if it levelled up (rewardHeroes.ts).
  const rewardHeroes = $derived.by(() => {
    const settled = battle.status === "finished" ? battle.rewards : undefined;
    const heroes = allies.slice(0, 4).map((u) => ({
      id: idOf(u.name), name: u.name, element: u.element ?? lastElementById[u.id] ?? null,
      ...(u.instanceId ? { instanceId: u.instanceId } : {}),
    }));
    return withHeroXp(withLevelUps(heroes, settled?.heroLevelUps), settled?.heroXp);
  });
  // A drop slot's icon: gear shows its own item art, a scroll the scroll art,
  // a material the stand-in every material shares until they have art
  // (itemIcons.ts) - never its glow over nothing.
  const rewardDrops = $derived.by(() => {
    const r = battle.status === "finished" ? battle.rewards?.rewards : undefined;
    if (!r) return [] as { src: string | null; label: string; glow: GlowKind; gear?: GearInstance; item?: string; amount?: number }[];
    // The granted piece leads, so four slots never crowd it out.
    const gear = [...(grantedGear ? [grantedGear] : []), ...(r.gear ?? []).filter((g: GearInstance) => g.id !== grantedGear?.id)];
    return [
      // Gear carries its rarity into the reward panel's slot glow, and the piece
      // itself for the item panel a click on the slot opens; a scroll or
      // a material has no rarity and sits on the neutral glow.
      ...gear.map((g: GearInstance) => ({ src: itemIconUrl(g.itemId), label: `${g.rarity} ${g.slot}`, glow: g.rarity as GlowKind, gear: g })),
      // A scroll or a material names its item id, so its slot opens the same
      // panel with the item's description (itemDescriptions.ts).
      ...(r.scrolls ? [{ src: "/summon/scroll-basic.png?v=2", label: `×${r.scrolls} Scroll`, glow: "neutral" as GlowKind, item: "scrolls", amount: r.scrolls }] : []),
      ...Object.entries(r.items ?? {}).map(([id, qty]) => ({ src: materialIconUrl(id), label: `${describeItem(id)?.name ?? id} ×${qty}`, glow: "neutral" as GlowKind, item: id, amount: qty as number })),
    ].slice(0, 4);
  });
</script>

<!-- A unit's buff/debuff pills: the fighters' and the boss bar's one markup. -->
{#snippet pills(u: RenderUnit)}
  {#if shownEffects(u, screen, battleId, screenSettled).length}
    <div class="pills">
      {#each shownEffects(u, screen, battleId, screenSettled) as f (f)}
        <span class="pill" class:deb={isDebuff(f)} title={f}>
          {#if fxArtFailed.includes(f)}{fxIcon[f] ?? "•"}{:else}
            <img class="pillicon" src="/combat/{f}.png" alt="" onerror={() => markFxFail(f)} />
          {/if}
          {#if shownTurns(u, f, screen, battleId) !== null}<span class="pillturns">{shownTurns(u, f, screen, battleId)}</span>{/if}
        </span>
      {/each}
    </div>
  {/if}
{/snippet}

<!--
  THE BOSS BAR (2026-10-06): on a boss wave the boss's HP and SPD (ATB) are a
  wide bar across the top of the stage, its pills above it on the left - the
  same shown values the fighters' small bars read (shownHp, atbPct,
  shownEffects), so it moves with the hit numbers and the replay as they do.
  No name: the developer's call. The boss's own small bar is hidden.
-->
{#snippet bossBar(s: Slot)}
  {@const u = s.u}
  <div class="bossbar" data-boss-id={u.id}>
    {@render pills(u)}
    <div class="bossframe">
      <div class="bossbars">
        <div class="bosshp"><span style="width:{Math.max(0, (100 * shownHp(u, screen, battleId, screenSettled)) / u.maxHp)}%"></span>{@render hpShadow(u)}</div>
        <div class="bossspd"><span style="width:{atbPct(u)}%"></span></div>
      </div>
    </div>
  </div>
{/snippet}

<!-- A fighter's click target: its silhouette (hitBoxes above). None for the dead. -->
<!-- The PC layout's shadow of the HP a cast would take: its average, the
     middle of the server's range (combat/pcBattle.ts hpGhost). -->
{#snippet hpShadow(u: RenderUnit)}
  {@const g = pcGhosts[u.id]}
  {#if g}
    <i class="hpshade" style="left:{g.left}%; width:{g.width}%"></i>
  {/if}
{/snippet}

{#snippet hitArea(s: Slot)}
  {@const u = s.u}
  {@const h = hitBoxes[u.id]}
  {#if h && !h.hidden && !shownDead(u)}
    <div
      class="hit"
      data-hit-id={u.id}
      class:targetable={isTargetable(u)}
      style="left:{h.left}px; top:{h.top}px; width:{h.width}px; height:{h.height}px; clip-path:{h.clip}; z-index:{100 + Math.round(h.feet)}"
      use:tutTarget={{ id: u.side === "enemy" ? "battle-enemy" : "battle-ally", ready: isTargetable(u) }}
      onclick={() => pickTarget(u)}
      onpointerenter={() => pcHoverIn(u)}
      onpointerleave={() => pcHoverOut(u)}
      onkeydown={(e) => !pcHud && (e.key === "Enter" || e.key === " ") && pickTarget(u)}
      role="button"
      tabindex="-1"
      aria-label={u.name}
    ></div>
  {/if}
{/snippet}

{#snippet fighter(s: Slot)}
  {@const u = s.u}
  {@const el = u.element ?? lastElementById[u.id] ?? null}
  <div
    class="fighter {u.side}"
    data-unit-id={u.id}
    class:dead={shownDead(u)}
    class:actor={u.id === actorId}
    class:boss={s.boss}
    class:bossbarred={bossSlot?.u.id === u.id}
    class:official={s.official}
    class:animating={movingId === u.id}
    class:targetable={isTargetable(u)}
    class:pressthrough={shownDead(u) || !!hitBoxes[u.id]}
    style="{placeStyle(s)}; --bar-anchor:{barAnchorPctOf(s, u.side)}; --pills-rows:{pillsRows(shownEffects(u, screen, battleId, screenSettled).length)}"
    use:tutTarget={shownDead(u) || hitBoxes[u.id] ? null : { id: u.side === "enemy" ? "battle-enemy" : "battle-ally", ready: isTargetable(u) }}
    onclick={() => pickTarget(u)}
    onpointerenter={() => { if (!hitBoxes[u.id]) pcHoverIn(u); }}
    onpointerleave={() => pcHoverOut(u)}
    onkeydown={(e) => !pcHud && (e.key === "Enter" || e.key === " ") && pickTarget(u)}
    role="button"
    tabindex="0"
  >
    {#if u.id === displayActorId}
      <div class="turnarrow cur" title="Acting now"><img src={UI_ICON.downPointer} alt="" /></div>
    {:else if u.id === displayNextId}
      <div class="turnarrow nxt" title="Next turn"><img src={UI_ICON.downPointer} alt="" /></div>
    {/if}
    <!-- Tutorial "pick a target": every targetable enemy gets its own arrow,
         so the player chooses which one. It sits above the bars rather than
         the sprite, because a sprite's height and crop differ per character
         while .barstack is where the bars already are. -->
    {#if tutorialMark === "enemies" && u.side === "enemy" && u.alive && !sequencePlaying}
      <div class="tutarrow" aria-hidden="true"><img src={UI_ICON.downPointer} alt="" /></div>
    {/if}
    <!-- pills + HP/ATB live ABOVE the sprite (Sprite Lab's own unitBar.ts
         layout: buff/debuff icons + HP + ATB are ONE visual unit floating
         over the head — splitting pills from the bars would be worse than
         leaving it, per the developer's own call). position:absolute, so it
         doesn't join .fighter's flex layout — box height (and the ground
         line) stays driven solely by .spritewrap, unaffected by pills
         appearing/disappearing. -->
    <div class="barstack">
      {@render pills(u)}
      <!-- One trapezoid: .barshape is the ONE bordered+sheared
           element now (see its own CSS comment) — .hpbar/.atbbar inside it
           are plain borderless fill tracks, so the seam between them is a
           single internal divider line, never two overlapping borders. -->
      <div class="barshape" class:tutlit={tutorialMark === "bars"}>
        <div class="hpbar {u.side}"><span style="width:{Math.max(0, (100 * shownHp(u, screen, battleId, screenSettled)) / u.maxHp)}%"></span>{@render hpShadow(u)}</div>
        <!-- yellow ATB / turn bar — shows whose turn is coming -->
        <div class="atbbar"><span style="width:{atbPct(u)}%"></span></div>
      </div>
    </div>
    <div class="spritewrap" style="--element-glow: {elementGlowVar(el, idOf(u.name))}">
      <div class="lift">
        <HeroArt heroId={idOf(u.name)} name={u.name} element={el} kind="character" dead={shownDead(u)} acting={u.id === actorId} size={170} />
      </div>
    </div>
    {#each floaters.filter((f) => f.id === u.id) as f (f.key)}
      <span class="floater {f.kind}" class:crit={f.crit} class:kill={f.kill} style="--lane:{f.lane}">{f.text}</span>
    {/each}
    <!-- .nameplate/.ribbon (the unit name) removed entirely — the developer
         decided against showing it, and once SHOW_UNIT_NAME went false the
         div was structurally always empty (its only child was the name
         span). No name element left anywhere below the sprite; .barstack
         above it is unaffected. -->
  </div>
{/snippet}

<svelte:window onresize={() => { if (pcHud && !sequencePlaying) measurePcBoxes(); }} onkeydown={pcKeys} />

<div class="battle" class:seqlock={sequencePlaying} class:veiled={introVeil} class:unveil={unveiling} style:--bossbar-offset={pcHud ? "86px" : undefined} style:--field-k={inPort ? zone.scale : undefined} style:--rx={inPort ? stageW / window.innerWidth : undefined} style:--ry={inPort ? stageH / window.innerHeight : undefined}>
  <div
    class="stage"
    style="--sky-top:{theme.skyTop}; --sky-bot:{theme.skyBot}; --b-glow:{theme.glow}; --floor-a:{theme.floorA}; --floor-b:{theme.floorB};"
    bind:this={stageEl}
  >
    <!-- clean dungeon backdrop per stage (no baked-in UI); soft vignette for depth.
         With a published official scene, the bg is positioned to replicate the
         Sprite Lab's flat-ortho camera so figures land on the right spots. -->
    <img
      class="dungeonbg ortho-map"
      class:positioned={!!bgGeom}
      src={stageBgSrc}
      style={bgGeom ? `left:${bgGeom.leftPct}%; top:${bgGeom.topPct}%; width:${bgGeom.widthPct}%; height:${bgGeom.heightPct}%;` : ""}
      alt=""
      aria-hidden="true"
    />
    <div class="vignette"></div>

    <!-- "travelling to the next area" overlay on a stage change -->
    {#if transitioning}
      <div class="travel" style="animation-duration:{1000 / Math.max(1, speed)}ms">
        <div class="travelbanner">Stage {stage}</div>
      </div>
    {/if}

    <!-- THE FIELD (combat/fieldZone.ts): a 1920x1080 layer, drawn scaled into the stage's largest
         16:9 zone. Everything that stands on the field is inside it and laid out as at 1920x1080;
         the backdrop above and the HUD below stay the stage's. -->
    <div
      class="field"
      bind:this={fieldEl}
      style="left:{zone.left}px; top:{zone.top}px; transform:scale({zone.scale}); --screen-px:{1 / zone.scale}px;{zone.width ? ` width:${zone.width}px;` : ''}"
    >
    <div class="fighters" class:moving={transitioning}>
      <!-- PHASE 4/STEP B, Phase 1: sprite-covered units render here (idle
           only, positioned to match where their old <img> stood — see the
           CONTENT_OFFSET table, combat/contentOffset.ts). MUST be a CHILD of .fighters (not a
           sibling, as an earlier version had it): .fighters.moving's own
           `march` keyframe applies a CSS transform to .fighters as a whole
           for the wave-transition slide — a sibling canvas wouldn't inherit
           that transform, so sprites would sit frozen while the nameplates/
           HP bars marched past them (found live during Phase 1
           verification). z:2, individual .fighter elements are z:42-85+
           (their own inline style, from placeStyle()) so they still stack
           above this within the SAME .fighters stacking context. -->
      <BattleSpriteScene units={spriteUnits} override={spriteOverride} {shadowLight} {shadowStyle} {swingRequest} {hitRequest} {deathRequest} {projectileRequest} {futureWaveHeroIds} {killingBlowRequest} {killcamRequest} {castRequest} {effectRequest} {onSpritesReady} {onPendingUnits} {onLoadProgress} liveClock={rankedClock} onHitBoxes={(b) => (hitBoxes = b)} bind:this={spriteLayer} />
      {#each enemySlots as s (s.u.id)}{@render fighter(s)}{/each}
      {#each allySlots as s (s.u.id)}{@render fighter(s)}{/each}
      {#each enemySlots as s (s.u.id)}{@render hitArea(s)}{/each}
      {#each allySlots as s (s.u.id)}{@render hitArea(s)}{/each}
    </div>
    </div>
    {#if bossSlot && !resultReady}{@render bossBar(bossSlot)}{/if}

    <!-- tapAuto()'s "locked" feedback is drawn by CombatHudScene (`rowTip`), just above the speed row
         and AUTO it is about: from here, under the HUD's layer, its own buttons covered it (2026-10-10). -->


    <!-- The Arena's minigame: both players at once, over the fight. It waits
         for the screen to finish the turn before it, but never past the start
         of its countdown (minigameCardUp). -->
    {#if minigame && minigameCardUp}
      {#key minigame.view.n}
        <MinigameCard view={minigame.view} receivedAt={minigame.receivedAt} rewardText={blessingName(minigame.view.reward)}
          fetchChallenge={minigame.fetchChallenge} submit={minigame.submit} />
      {/key}
    {/if}

    <!-- A lost Arena match is the chest's scene as DEFEAT too (the developer, 2026-10-31): what
         it paid in the clock's place. A win or a draw stays MatchResult, below. -->
    {#if resultReady && pvpResult?.outcome === "lose"}
      <ChestReward
        defeat
        title={pvpResult.title}
        heroes={rewardHeroes}
        matchRows={pvpResult.rows}
        matchNote={pvpResult.note ?? null}
        locationName={battleName}
        onContinue={onExit}
      />
    {/if}
    <!-- result overlay: PvE's chest/defeat pair (PvP's match result is the
         village-kit window below, outside .stage).
         !sequencePlaying (2026-08-30, killing blow fix round 2) — the battle-
         ending beat's own kill/dead-clip hold still has to finish PLAYING
         before this shows; without the gate it used to render the instant
         `battle.status` left "awaiting", well before the beat queue had
         drained. SEQ_WATCHDOG_MS (armSeqWatchdog, ~10s paced) is the existing
         safety net if a beat somehow never finishes — comfortably above the
         ≤3.4s (1x) a death hold can ever reach (DEATH_CLIP_CAP_MS+
         DEATH_FADE_MS), so this can never hang the results screen forever. -->
    {#if resultReady && !pvpResult}
      {#if battle.status === "finished" && (battle.result.outcome === "win" || !tutorialFight)}
        <!-- Victory → Chest → reward scene (splash VICTORY + chest that opens
             on tap/5s, then the ornate reward panel with hero XP bars, gold,
             item slots, best-time/highscore clock). Highscore is a LOCAL
             placeholder — the real global record is a deferred server slice.
             A loss outside the tutorial is the same scene as DEFEAT: a dark chest,
             no loot, the share of gold and XP the server paid for it. -->
        <ChestReward
          defeat={battle.result.outcome !== "win"}
          title={battle.result.outcome === "win" ? "VICTORY" : battle.result.outcome === "draw" ? "DRAW" : "DEFEAT"}
          heroes={rewardHeroes}
          gold={battle.rewards?.rewards.gold ?? 0}
          xp={battle.rewards?.rewards.xp ?? 0}
          drops={rewardDrops}
          playerLevelUps={battle.rewards?.playerLevelUps ?? []}
          timeMs={elapsed}
          bestMs={best}
          locationName={battleName}
          onContinue={onExit}
          onPlayAgain={onPlayAgain}
          {playAgainLock}
          requireTap={tutorialRequiresChestTap}
        />
      {:else}
        <!-- A loss inside the tutorial: its plain card, unchanged. -->
        <div class="resultlay lose">
          <div class="resultcard lose">
            <h2>{battle.status === "finished" ? battle.result.outcome.toUpperCase() : "…"}</h2>
            <div class="muted">in {battle.status === "finished" ? battle.result.turns : "?"} turns · <span class="ic"><img src="/hud/energy.png" alt="energy" />−{battle.rewards?.energySpent ?? 0}</span></div>
            <button class="exit" onclick={onExit}>← back to lobby</button>
          </div>
        </div>
      {/if}
    {/if}
  </div>

  <!-- The PvP match result (arena/MatchResult.svelte): the village window kit,
       like every Arena window. A sibling of .stage for the same reason as the
       HUD below - .stage rotates in portrait, and the kit's Stage fits itself
       to the true viewport. Same gate as the PvE screens: the last beat has
       played. The shield keeps a press on the window off the canvas beneath. -->
  {#if resultReady && pvpResult && pvpResult.outcome !== "lose"}
    <div class="pvpresultlayer" use:shieldCanvas>
      <MatchResult result={pvpResult} {onExit} />
    </div>
  {/if}

  <!-- The Phaser combat HUD — a SIBLING of .stage, deliberately OUTSIDE it
       (not nested inside like every other overlay above). .combathudlayer is
       `position: fixed`, and CSS gives `position: fixed` a special rule:
       its containing block is normally the real viewport, UNLESS some
       ancestor has a `transform` — then it silently becomes relative to
       THAT ancestor instead, exactly like `position: absolute` would.
       .stage carries `rotate(90deg)` below aspect ratio 1.0 (portrait —
       see its own comment; the real CSS `orientation: portrait` boundary,
       confirmed by direct measurement, not 1.25), so a `.combathudlayer`
       nested inside .stage would have its hotzone math (built from
       `canvasEl.getBoundingClientRect()`, which is already final
       SCREEN-space) rotated a SECOND time by inheriting .stage's own
       transform — every hotzone would land off-screen by a swapped-width/
       height, mirrored offset (measured: x -335 at 375x750, not a rounding
       error, an exact 90 degree rotation of an already-correct box).
       .battle never carries a transform at any ratio, so a direct child of
       .battle keeps `position: fixed` resolving against the true viewport
       everywhere — which is what CombatHudScene's own math already
       assumes. Its own z-index:500 (see its <style>) keeps it stacked
       above every .stage sibling regardless of DOM order, since .stage
       itself has no z-index of its own (z-index:auto stacks below any
       sibling with an explicit value) — moving it out doesn't change what
       renders on top of what.
       This is verified correct at every tested ratio (0.5, 1.0, 1.25, 1.3,
       16:9, 21:9, and a live resize crossing the boundary both ways),
       including portrait — it's the ONLY combat control UI in every
       orientation (see the import comment above for the retirement of the
       old DOM corner controls + skill circles this replaced everywhere).
       Mounted until the result shows (`resultReady`, the result's own gate),
       so it disappears - cleanly, once, no per-wave churn - exactly when the
       result appears. NOT on `battle.status`: auto takes its steps on the
       server's clock, not the screen's, so a long fight's state is
       "finished" while the screen still plays its last waves - gated on the
       status, the HUD went for all of them (the boss wave, 2026-10-23).
       showSkills={!autoOn} (live/reactive — see CombatHudScene.svelte's
       own comment on why this one prop, unlike showTimeMap, needed to
       become reactive) hides just the skill row during autoplay.
       No onGearClick here (an earlier step wired gear straight to
       onSettings — reverted): gear now opens the scene's OWN internal
       Pause window (Music/Sound sliders + RESUME/QUIT DUNGEON), matching
       Sprite Lab's own default. In the Arena (onForfeit) the button is
       FORFEIT and its compact "Forfeit?" YES calls onForfeit instead - the
       server settles the match as a loss. QUIT DUNGEON's confirm calls onQuit,
       wired to onQuitFight: the server settles the fight as a loss and the
       state it returns shows the defeat screen, with what a lost fight pays
       (the developer, 2026-10-18) - the confirm window's "You will lose all
       progress." still holds. Without onQuitFight (Try Spells, Sprite Lab)
       it leaves through onExit. -->
  {#if !resultReady}
    {#if !pcHud && pcPvp && arenaLines}
      <ArenaBlessings you={arenaLines.you} foe={arenaLines.foe} minigame={phoneMinigameText} underClock={rankedClock} />
    {/if}
    {#if pcHud}
      <PcBattleHud
        order={pcOrder}
        actor={pcActor}
        skills={hudSkills}
        targetName={pcKeyId ? (unitIndex.get(pcKeyId)?.name ?? null) : null}
        autoUnlocked={autoplayUnlocked}
        autoActive={autoOn}
        {speed}
        log={pcLog}
        bind:logOpen={pcLogOpen}
        onSkill={hudSkillClick}
        onSkillHover={(i) => (pcSkillHover = i)}
        onAuto={tapAuto}
        onSpeed={(n) => onSpeed?.(n)}
        lift={devTools}
        pvp={pcPvp}
        {versus}
        foeTurn={pcFoeTurn}
        checking={minigameOn}
        allies={pcAllies}
        actorBox={pcActorBox}
        actorId={battle.status === "awaiting" ? battle.actorId : null}
        figures={pcFigures}
        field={inPort && zone !== pictureZone ? zone : null}
        minigame={pcMinigame}
        blessings={arenaLines}
        keys={!tutorialFight}
        {elapsedSec}
        {mapLabel}
        onGear={() => hudScene?.pressGear()}
        lockTip={lockMsg ? "Autoplay not unlocked" : null}
      />
    {/if}
    {#key fightKey}
    <CombatHudScene
      bind:this={hudScene}
      {speed}
      autoUnlocked={autoplayUnlocked}
      autoActive={autoOn}
      {devTools}
      showTimeMap={!(pcHud && inPort)}
      showGear={!(pcHud && inPort)}
      kitWindows={pcHud && inPort}
      showSpeedAuto={hudSpeedAuto && !pcHud}
      {elapsedSec}
      {mapLabel}
      showSkills={!autoOn && !pcHud}
      skills={hudSkills}
      onSpeed={(n) => onSpeed?.(n)}
      onToggleAuto={tapAuto}
      rowTip={lockMsg && !(pcHud && inPort) ? "Autoplay not unlocked" : null}
      onQuit={onForfeit ?? onQuitFight ?? onExit}
      quitKind={onForfeit ? "forfeit" : "dungeon"}
      onInstakill={() => onInstakill?.()}
      onSetOneHp={() => onSetOneHp?.()}
      onForceCrit={() => onForceCrit?.()}
      onInstalose={onInstalose ? () => onInstalose?.() : undefined}
      onSkillClick={hudSkillClick}
      music={musicVol}
      sound={soundVol}
      onSetSetting={(key, value) => setSetting(key, value)}
    />
    {/key}
  {/if}
</div>

<style>
  /* fullscreen, immersive combat (breaks out of the padded #app container) */
  .battle { position: fixed; inset: 0; z-index: 60; background: #07060c; }
  /* under the chapter card (introVeil): the scene - the map, the monsters and the heroes
     (2026-11-02; until then the map alone) - without its HUD: the bars over the heads, the
     turn arrows (their pictures: the arrows keep bobbing), the boss bar and both HUDs,
     which fade in once the card has gone */
  .battle.veiled .barstack, .battle.veiled .turnarrow img, .battle.veiled .tutarrow img, .battle.veiled .bossbar, .battle.veiled :global(.combathudlayer), .battle.veiled :global(.pcb) { opacity: 0; }
  .battle.unveil .barstack, .battle.unveil .turnarrow img, .battle.unveil .tutarrow img, .battle.unveil .bossbar, .battle.unveil :global(.combathudlayer), .battle.unveil :global(.pcb) { animation: unveilIn 450ms ease-out both; }
  @keyframes unveilIn { from { opacity: 0; } to { opacity: 1; } }
  .stage {
    position: absolute; inset: 0; overflow: hidden;
  }
  /* The box and the crop are `.ortho-map` in app.css now — shared with Sprite
     Lab's Spells bench, which draws the same authored scene and has to land on
     the same pixels. All that is left here is this screen's own stacking.
     #07060c (the .battle background) shows through any letterbox margin. */
  .dungeonbg { z-index: 0; }
  /* soft darkening at the edges so the action reads against any backdrop */
  .vignette {
    position: absolute; inset: 0; z-index: 1; pointer-events: none;
    background:
      radial-gradient(ellipse at 50% 42%, transparent 40%, rgba(6,5,12,0.55) 100%),
      linear-gradient(180deg, rgba(6,5,12,0.35), transparent 22% 70%, rgba(6,5,12,0.55));
  }
  /* subtle top-centre map label, e.g. "1-2" */
  /* The field (combat/fieldZone.ts): 1920x1080 of layout, placed and scaled by its inline style. It is
     where .fighters' z-index 3 used to sit in the stage's stacking; a transformed box is its own. */
  .field { position: absolute; width: 1920px; height: 1080px; transform-origin: 0 0; z-index: 3; }
  .fighters { position: absolute; inset: 0; z-index: 3; }
  /* during a stage change the party "marches" off toward the new area */
  .fighters.moving { animation: march 0.6s ease; }
  @keyframes march { 0% { transform: translateX(0); } 50% { transform: translateX(-7%); opacity: 0.85; } 100% { transform: translateX(0); } }
  /* travel veil + banner shown while advancing a stage */
  .travel {
    position: absolute; inset: 0; z-index: 6; display: flex; align-items: center; justify-content: center;
    background: radial-gradient(ellipse at center, rgba(8,6,14,0.2), rgba(8,6,14,0.92));
    animation-name: travelveil; animation-timing-function: ease; pointer-events: none;
  }
  .travelbanner {
    background: #221733; border: 1px solid var(--accent); color: #f0e7ff;
    font-weight: 800; font-size: 15px; padding: 8px 18px; border-radius: 999px;
    box-shadow: 0 6px 24px #0008; animation: travelpop 0.5s ease;
  }
  @keyframes travelveil { 0% { opacity: 0; } 30% { opacity: 1; } 80% { opacity: 1; } 100% { opacity: 0; } }
  @keyframes travelpop { 0% { transform: translateY(8px) scale(0.9); opacity: 0; } 100% { transform: none; opacity: 1; } }
  /* GROUND LINE: only the sprite (.spritewrap) is in flow here — .barstack
     (pills/HP/ATB, above the sprite) is position:absolute, and .nameplate
     (the unit name) is gone entirely now (removed once the developer decided
     against showing it) — so the box height is driven solely by .spritewrap
     and the feet can never drift when a status pill appears/disappears.
     --plate-lift is a fixed historical constant (half of the OLD .nameplate's
     own height, back when it held ribbon+HP+ATB+gaps = 33px, before any of
     that moved out or was removed) — it reproduces exactly where that
     original, taller flex column put the feet, and sits INSIDE scale() so it
     tracks --sc. Net result: feetPx = top%·stageH + 85.5·sc, whatever the
     unit carries — unaffected by .nameplate no longer existing at all. */
  .fighter {
    position: absolute; width: 96px; --plate-lift: 16.5px;
    transform: translate(-50%, -50%) scale(var(--sc)) translateY(calc(-1 * var(--plate-lift)));
    display: flex; flex-direction: column; align-items: center; outline: none;
    /* left/top transition (2026-08-31, Bug 1 fix) — a formation reflow (a
       dead enemy's slot finally leaving enemiesForRender at a wave boundary,
       see markDying()/clearAllDying() below) changes slotGeom()'s left/top%
       for every remaining unit on that side with no other visual cue — this
       eases the slide instead of an instant snap. Same duration ballpark as
       the existing transform transition, not identical: left/top cover more
       screen distance than the transform's own scale/translate wobble. */
    transition: transform 0.12s, left 0.25s ease, top 0.25s ease; cursor: var(--cursor);
  }
  /* While the movement engine drives a unit it owns its position outright:
     the 0.12s transform transition would interpolate ON TOP of the engine's own
     interpolation (visible lag + a wrong resting spot). Off for the duration — now
     also covers the new left/top transition above, for the same reason: a
     unit mid-approach already has playApproach()'s own per-frame position
     updates driving it, and letting THOSE fight a CSS transition would
     produce the identical lag/wrong-resting-spot class of bug this rule was
     originally written to prevent for transform. */
  .fighter.animating { transition: none; }
  .fighter.targetable { cursor: var(--cursor-pointer); }
  /* pressed through its silhouette (.hit), or not at all once dead */
  .fighter.pressthrough { pointer-events: none; }
  /* a fighter's click target - invisible, cut to the figure by its clip-path */
  .hit { position: absolute; }
  .hit.targetable { cursor: var(--cursor-pointer); }
  /* Hover must not move the bar: this used to also set a :hover transform
     (translate(-50%,-56%), vs the base -50%) that lifted the WHOLE .fighter
     box 6% on mouseenter/mouseleave — since .barstack is absolutely
     positioned off that same box, the bar rode up and back down with it on
     every hover. Removed outright (no replacement transform) rather than
     just softened, so .fighter's transform is now byte-identical whether
     hovered or not — nothing left to make the bar drift. See the
     drop-shadow boost below (added at the same time) for the replacement
     hover signal. */
  /* official placement: left/top is the figure's FEET → bottom-anchor the box so
     the sprite plants on that spot (matches the Sprite Lab's feet-anchored render).
     No --plate-lift here: with nothing but the sprite in flow, the box bottom IS
     the sprite's bottom, so the feet land on top% exactly — which is what this
     path always meant to do (before, the box bottom was the ATB bar, ~33px too
     low, back when .nameplate still held it). */
  .fighter.official { transform: translate(-50%, -100%) scale(var(--sc)); transform-origin: bottom center; }
  /* same fix as .fighter.targetable:hover above, for the officially-
     published-scene layout: no more -104% hover bump (base is -100%) — the
     shared .fighter.targetable:hover .spritewrap glow below covers this
     path too, since the selector doesn't care about .official either way. */
  /* pills + HP + ATB, ABOVE the sprite — absolute/centred/flex-column,
     anchored to the TOP of the fighter box via `bottom` instead of `top`
     (the .nameplate this used to mirror, below the sprite, is gone — see
     the GROUND LINE comment above). Child order (pills, hpbar, atbbar) puts
     pills furthest from the sprite and the ATB bar closest to it, exactly
     unitBar.ts's own vertical order (icon row above the bars, ATB nearest
     the head).
     Bars closer to the character: `bottom` used to be a flat `100% + 2px` (the
     top of the whole 204px .spritewrap box) — but most characters don't fill
     that box (room is reserved for a `dead` pose), so the bar floated well
     above the actual head. `--bar-anchor` (set per-.fighter in the template,
     from barAnchorPctOf()) reuses the SAME measured CONTENT_OFFSET table
     HeroArt/BattleSpriteScene already use to land the sprite correctly, so
     the bar now sits close to the same real content this same data already
     places — never a separate/second measurement that could drift from it.
     Falls back to the original "100%" (box top) for any unmeasured
     character, via --bar-anchor's own default. gap:0 — see the SHEARED BARS
     comment below for why HP+ATB now touch directly. */
  .barstack {
    position: absolute; bottom: calc(var(--bar-anchor, 100%) + 5px); left: 50%; transform: translateX(-50%);
    display: flex; flex-direction: column; align-items: center; gap: 0;
  }
  /* 2026-09-01 — a dead unit's HP/ATB/pills stop meaning anything the moment
     it dies, but Bug 1's fix (see markDying()/clearAllDying() above) now
     keeps its .fighter slot rendered for the REST OF THE WAVE — so without
     this, a frozen empty HP bar + stale buff/debuff pills would hang over a
     corpse for that whole window. Hidden entirely via .fighter.dead, tied
     to shownDead(u) (class:dead on .fighter, template above; an enemy from
     its own death beat on, 2026-10-04) — the SAME flag the death sequence
     itself flips, so this disappears the
     INSTANT the unit dies rather than waiting for the dead clip to finish
     playing (BattleSpriteScene.js's own deathPlaying/deathOutcome state is
     Phaser-internal and isn't surfaced here — syncing to it would need new
     plumbing for no visible gain, see below). Chosen deliberately, not by
     default: an empty/frozen bar sitting through a multi-second death
     animation reads as leftover noise ("is this still relevant?"), while
     removing it at the same moment the unit is marked dead reads as a clean,
     decisive "this unit is out" — confirmed live, killing a buffed unit: the
     bar+pills vanish right as the dead clip begins, not before any death cue
     at all, so it doesn't read as a random disappearance. */
  .fighter.dead .barstack { display: none; }
  /* Element aura — a soft drop-shadow tint per unit's element, set via the
     --element-glow custom property bound inline per-fighter (elementGlowVar()
     above). ALWAYS present as the first drop-shadow() in every rule below
     that touches .spritewrap's filter, so it never depends on which of the
     three targetable/hover states wins — one property, one source of truth,
     no duplicated color logic to drift. A null-element unit gets a zero-blur
     transparent shadow (elementGlowVar's own fallback), which paints nothing. */
  .spritewrap { position: relative; transform-origin: bottom center; filter: drop-shadow(var(--element-glow)); }
  /* everyone stands planted on the terrain. Enemies bobbed 4 px here and on
     the sprite until 2026-10-09: over a shadow that stays on the ground
     (groundShadow.ts) that reads as levitating - BattleSpriteScene.js update() */
  .lift { position: relative; }
  /* Ring removed: the glowing ellipse that used to sit under the
     acting unit's feet (.fighter.actor .spritewrap::after — a warm
     --accent radial-gradient, 64x14px) is removed. It was pure CSS in THIS
     file, never Phaser/BattleSpriteScene — confirmed via grep, that file
     has no "acting" reference at all; it only ever receives sprite art.
     HeroArt's own `acting` prop is unrelated too — it just triggers a
     one-shot .art.acting lunge animation on the sprite image, not a
     persistent glow. (.fighter.boss's own red glow, a separate ::before
     rule, outlived it until 2026-10-08 - see below.) */
  /* The boss's red glow under its feet (.fighter.boss .spritewrap::before) is gone too (2026-10-08,
     the developer: "no coloured circles under the figures, only a black shadow" - groundShadow.ts).
     The boss is told by its size and its bar across the top. */

  /* THE BOSS BAR (2026-10-06) - the boss's bar across the top of the stage,
     on the stage so it turns with it on a phone. Grey frame (metal and
     stone, never gold), no name, the pills above it on the left by the
     fighters' own rules and size. Colours in variables: the HP and SPD
     pair the developer picks from. */
  .fighter.bossbarred .barstack { visibility: hidden; }
  .bossbar {
    /* the pills' own measures, as .fighter sets them */
    --hp-bar-h: 11px; --atb-bar-h: 6px; --barshape-border-w: 2px;
    --barshape-h: calc(var(--hp-bar-h) + var(--atb-bar-h) + 2 * var(--barshape-border-w));
    --pill-h: var(--barshape-h); --pill-row-gap: 2px; --pills-margin-b: 3px; --pills-lead: 26px;
    /* pairing 1: dark crimson HP, cold steel SPD */
    --boss-hp: #8a2430; --boss-hp-deep: #4e1018; --boss-spd: #7d93a3;
    /* top is the FRAME's: the pills grow up from it, as they grow up from a
       fighter's bars, so a buff landing never moves the bar */
    /* --bossbar-offset: room a page puts above the battle (Try Spells' toolbar) */
    position: absolute; z-index: 8; top: calc(38px + var(--bossbar-offset, 0px)); left: 50%; transform: translateX(-50%);
    width: min(760px, 52%); pointer-events: none;
  }
  .bossbar .pills { position: absolute; left: 0; right: 0; bottom: 100%; }
  .bossframe {
    position: relative; padding: 9px 30px;
    background: linear-gradient(180deg, rgba(56, 58, 63, 0.95), rgba(20, 21, 24, 0.95));
    border: 1px solid #5f646b; border-top: 2px solid #9aa0a8; border-bottom-color: #2c2e33;
    box-shadow: 0 6px 22px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.08);
    clip-path: polygon(16px 0, calc(100% - 16px) 0, 100% 50%, calc(100% - 16px) 100%, 16px 100%, 0 50%);
  }
  /* a rivet at each end, cut into the stone */
  .bossframe::before, .bossframe::after {
    content: ""; position: absolute; top: 50%; width: 8px; height: 8px; margin-top: -4px; border-radius: 50%;
    background: radial-gradient(circle at 35% 35%, #c3c8ce, #5b6067 70%); box-shadow: 0 0 0 1px #24262a;
  }
  .bossframe::before { left: 14px; }
  .bossframe::after { right: 14px; }
  .bossbars {
    display: flex; flex-direction: column; border: 2px solid #8d939b; background: #131417;
    transform: matrix(1, 0, -0.4118, 1, 0, 0);
  }
  .bosshp { height: 18px; position: relative; }
  /* the PC layout's damage shadow over a bar (hpShadow above) */
  .hpshade {
    position: absolute; top: 0; bottom: 0; pointer-events: none; z-index: 2;
    background: rgba(255, 240, 230, 0.78); animation: hpshade-blink 0.9s ease-in-out infinite;
  }
  @keyframes hpshade-blink { 50% { opacity: 0.45; } }
  .bosshp span {
    display: block; height: 100%; transition: width 0.25s; background-color: var(--boss-hp);
    background-image: linear-gradient(to bottom,
      rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.14) 40%,
      transparent 40%, transparent 72%, var(--boss-hp-deep) 72%, var(--boss-hp-deep) 100%);
  }
  .bossspd { height: 7px; position: relative; box-shadow: inset 0 1px 0 rgba(141, 147, 155, 0.5); }
  .bossspd span {
    display: block; height: 100%; transition: width 0.2s; background: var(--boss-spd);
    background-image: linear-gradient(to bottom, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.22) 45%, transparent 45%);
  }
  /* a phone held sideways: the HUD's gear and wave label take the top
     corners - the bar fits narrower, centred on the gap between them */
  @media (max-height: 500px) {
    .bossbar { top: calc(24px + var(--bossbar-offset, 0px)); left: 36%; width: 46%; }
    .bossframe { padding: 6px 22px; }
    .bosshp { height: 12px; }
    .bossspd { height: 5px; }
  }
  /* Both rules below chain the SAME --element-glow drop-shadow() FIRST,
     ahead of the gold one(s) — filter doesn't merge across separate rules
     (the winning rule fully replaces the property), so combining the two
     glows means writing them into one filter value together, every time
     .spritewrap's filter is redefined. This is why the element aura is
     visible on a targetable/hovered unit too, not overridden by gold. */
  .fighter.targetable .spritewrap { filter: drop-shadow(var(--element-glow)) drop-shadow(0 0 4px var(--gold)); }
  /* Hover signal — replaces the removed :hover transform above. Every
     targetable unit already carries the constant 4px gold glow on the line
     just above, all the time — on its own it doesn't distinguish which ONE
     the mouse is currently over when several units are targetable at once.
     Boosting the glow's strength only on :hover (filter only — no
     transform, no layout/position impact, so .barstack can't move with it)
     restores "which one am I about to click" without touching position. */
  .fighter.targetable:hover .spritewrap { filter: drop-shadow(var(--element-glow)) drop-shadow(0 0 4px var(--gold)) drop-shadow(0 0 11px var(--gold)) brightness(1.18); }
  /* SHEARED BARS — matches unitBar.ts's canvas shape (Sprite Lab) via a shared
     diagonal, done as a pure CSS transform (no clip-path): off(y) =
     slant*(totalH-y)/totalH - slant/2, computed over the WHOLE stack.
     HP and ATB joined: totalH = 11+0+6 = 17px now — gap is 0 (.barstack's
     own flex `gap` and .atbbar's `margin-top` were BOTH the source of the old
     3px combined gap and are both removed below, per the developer's explicit
     ask that they sit directly on each other). slant = totalH*(7/17) = 7 exactly at this size —
     same ANGLE as unitBar.ts's own slant=7/totalH=17 (~22.4 deg): the ratio
     (hence `slope`) is resolution-independent, so it stays -0.4118 verbatim.
     One trapezoid (Problem 3): the border+transform
     used to live on EACH of .hpbar/.atbbar separately — two independently-
     sheared parallelograms that only LOOKED continuous because their two
     intercepts were hand-tuned to meet at the seam, but each one drew its
     OWN full 2px border there too, so the seam showed as a visible double
     line (the developer's own reported defect). Fixed by moving the border
     AND the transform up one level, onto a new .barshape wrapper that holds
     both bars (see the markup above) — now there is exactly ONE border and
     ONE sheared element for the whole HP+ATB shape, so the seam is an
     internal edge with nothing drawing over it twice, and the two bars'
     left/right edges are physically the SAME line (one parallelogram, not
     two aligned ones) rather than a coincidence of matching intercepts.
     matrix(1,0,slope,1,intercept,0) instead of skewX()+translateX() to avoid
     transform-order ambiguity; intercept is HP's OLD own off(y) at its own
     y=0 (+3.5) — .barshape's local y=0 IS the stack's y=0 (HP's own top),
     so this is still the correct single intercept for the whole 17px shape.
     transform applies to the whole element (border/background) and
     everything painted inside it (both bars, their fill spans, ::after/
     ::before) renders through that same sheared space automatically — no
     extra transform needed anywhere inside .barshape. overflow:hidden clips
     to the (now-one-parallelogram) padding box, so nothing bleeds past the
     shape's own outline.
     Backing glow removed: the box-shadow soft backing glow (unitBar.ts's own
     +4px/rgba(0,0,0,0.42) look) is removed entirely per the developer's
     explicit "remove it, don't shrink it" — the shared #171a1e track(s) + one 2px
     #dfe4ea border are what's left to read against the background; verified
     live this still reads clearly against the actual dungeon backdrops this
     screen uses (see the report for the one case flagged: a very bright/busy
     patch behind an unfilled dark-track bar can read as slightly softer than
     with the glow, disclosed rather than silently re-added). */
  /* Shared box-model constants .turnarrow's own position formula (far below)
     depends on — declared at .fighter's own scope (a SECOND .fighter rule,
     not merged with its main one above — kept textually next to .barshape
     for readability, since that's what it describes) so both .barshape's
     descendants (.hpbar/.atbbar, right below) AND .turnarrow (a SIBLING of
     .barstack, not a descendant of .barshape, so it can't see custom
     properties declared on .barshape itself) can read them. Every one of
     these is the REAL value the matching rule below actually uses — never a
     duplicated/estimated copy — so resizing a bar here moves both the bar
     and where .turnarrow sits, together, always.
     2026-09-01 — extracted at the developer's own request: the previous round
     had .turnarrow's formula reference bare 21px/15px, which would have
     silently gone stale (and the arrow started overlapping the barstack)
     the next time anyone touched a bar/pill's own size. */
  .fighter {
    --hp-bar-h: 11px; --atb-bar-h: 6px; --barshape-border-w: 2px;
    /* .barshape's own real local height: 2 bars + top/bottom border, 21px today */
    --barshape-h: calc(var(--hp-bar-h) + var(--atb-bar-h) + 2 * var(--barshape-border-w));
    /* a pill is as tall as the whole bar (2026-10-05, the developer's variant A; it was 14px) */
    --pill-h: var(--barshape-h); --pill-row-gap: 2px; --pills-margin-b: 1px;
    /* where the bar's TOP edge starts: .barshape (below) is sheared, so its
       top-left corner sits half its height times the shear, plus its shift,
       right of its box - the two numbers of its matrix(). The pills start
       there (2026-10-05). */
    --pills-lead: calc(var(--barshape-h) / 2 * 0.4118 + 3.5px);
  }
  .barshape {
    width: 122px; border: var(--barshape-border-w) solid #dfe4ea; overflow: hidden;
    display: flex; flex-direction: column;
    transform: matrix(1, 0, -0.4118, 1, 3.5, 0);
  }
  .hpbar {
    width: 100%; height: var(--hp-bar-h); background: #171a1e; border: none; position: relative;
    /* BOD 6.5 — the investigation's own decisive finding: Sprite Lab's bar is
       ~0.67x its character's height (108px bar / ~161px character, measured
       live via a Three.js visibility-diff pixel bbox), Battle's was only
       ~0.35x (72px / 204px .spritewrap) — roughly HALF as prominent. Widened
       to 122px (~0.60x of .spritewrap's 204px reference height at --sc:1,
       inside the requested 0.55-0.60 range) rather than chasing 0.671
       exactly, since that number is itself viewport-dependent in Sprite Lab
       (a fixed-px DOM bar over a 3D-projected character whose screen size
       grows/shrinks with browser width — no single "true" ratio to copy).
       Lives inside .fighter's own scale(var(--sc)) transform chain, same as
       before, so it scales correctly for enemies (--sc 0.8) and a boss
       (--sc 1.2) with no separate per-unit math needed.
       hpH/atbH/border below are each derived from unitBar.ts's OWN ratio to
       barW (10/108, 5/108, 1.5/108) applied to the new 122px, then rounded
       to a clean px value — NOT scaled from Battle's old 72px numbers, so
       they inherit Sprite Lab's actual proportions rather than Battle's
       previous (already-close-but-not-identical) ones. (A 4th ratio, 4/108,
       once derived the box-shadow backing glow's own spread — removed
       entirely per the backing-glow removal below, see the SHEARED BARS
       comment.) Border: the investigation found CSS 1.5px silently rounds to
       an effective 1px at DPR=1 (unlike Canvas 2D's anti-aliased stroke) —
       the ratio-consistent value here is ~1.69px, still sub-2px and still at
       risk of the same snapping; used a flat 2px instead (an integer at
       DPR=1 can't get rounded down further) so the border is guaranteed
       crisp rather than hoping a fractional value survives rounding. Now
       lives on .barshape (see its own comment above) instead of here. */
  }
  .hpbar span {
    display: block; height: 100%; transition: width 0.25s;
    /* the fill's OWN rendered px width already IS hp% of 122px — a size
       container query on it is a zero-markup, zero-JS way to read that
       percentage back out in CSS (see the two @container rules below). */
    container-type: inline-size; container-name: hpfill; position: relative;
  }
  /* HP colour by CURRENT PERCENTAGE, not by side — mirrors unitBar.ts's
     hpColor() thresholds exactly (>28% green / 12-28% orange / <=12% red).
     12% of 122px = 14.64px, 28% of 122px = 34.16px (recomputed for the new
     122px width — was 8.64/20.16 against the old 72px); @container's range
     matching is inclusive at the boundary, matching hpColor()'s own `<=`.
     This is what replaces .hpbar.ally's side-based override — side is
     already legible from position (allies bottom row / enemies top row)
     and the unit's own name. */
  .hpbar span::after {
    content: ""; position: absolute; inset: 0; background-color: #2f8a3f;
    background-image: linear-gradient(to bottom,
      rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.16) 40%,
      transparent 40%, transparent 72%,
      rgba(0, 0, 0, 0.16) 72%, rgba(0, 0, 0, 0.16) 100%);
  }
  /* wrapped in a min-width media query so these never ALSO apply below 560px:
     a non-matching mobile-threshold rule can't undo an earlier-matching
     desktop-threshold one (same selector/specificity, source order wins) —
     the two breakpoint sets have to be mutually exclusive, not just additive.
     BOD 6.5 — a real calibration bug caught live while testing every HP%:
     @container measures the FILL SPAN's own width, which is a percentage of
     .hpbar's CONTENT box — a percentage child always resolves against its
     parent's content box regardless of the parent's box-sizing.
     One trapezoid (Problem 3): .hpbar's own border
     moved up to .barshape (see its comment above) — but this app's global
     reset is `box-sizing: border-box` (verified live on both .barshape and
     .hpbar), so a declared 122px width ALREADY means "122px including any
     border," regardless of which of the two elements the border sits on.
     Moving the border from .hpbar to .barshape therefore changes NOTHING
     about the effective content-box math: .barshape's own content box is
     122-2*2=118px either way, .hpbar's width:100% resolves to that same
     118px, and .hpbar (now borderless itself) has no further border to
     subtract from ITS OWN content box — so these thresholds are the exact
     same 118px-based ones as before this round: 12% of 118 = 14.16px, 28%
     of 118 = 33.04px. (A first pass at this comment assumed content-box
     sizing and recomputed against a bare 122 — 14.64/34.16 — which a live
     `getComputedStyle().boxSizing`/`.clientWidth` check caught and corrected
     before shipping; kept here as the reason this looks unchanged from the
     pre-Problem-3 version rather than silently reverting with no trace.)
     Re-verified live at every WHOLE-number HP% (29→green, 28→orange, 13→
     orange, 12→red — every boundary lands exactly where hpColor()'s own
     <=28/<=12 intends). */
  @media (min-width: 561px) {
    @container hpfill (max-width: 33.04px) { .hpbar span::after { background-color: #d98a2e; } }
    @container hpfill (max-width: 14.16px) { .hpbar span::after { background-color: #c93636; } }
  }
  /* yellow ATB / turn bar under the HP bar — same shared diagonal (see
     .barshape's own comment above); its own border+transform moved up to
     .barshape too, per the same Problem-3 fix.
     BOD 6.5: gained the gloss unitBar.ts's own ATB always had and Battle's
     never did — a top highlight (::before, 28% white over the top 45% of
     the bar, matching fillQ("rgba(255,255,255,0.28)",...,AH*0.45,...)
     exactly) and a bright leading-edge line at the fill's own right edge
     (::after, matching the canvas's separate 2.5px stroke in
     rgba(255,246,204,0.95) — scaled by the SAME 122/108 ratio unitBar.ts's
     own edge-to-barW ratio implies, 2.5*(122/108)=2.82, rounded to 3px).
     Both pseudo-elements live on the FILL span (which is already sized to
     hp%/atb% via its own inline width), so `right:0`/`inset:0` on them is
     always relative to the fill's own current width — no separate JS/CSS
     needed to track the percentage.
     Divider line (Problem 3): the HP/ATB seam needs to read as ONE
     shape with a divider, not two stacked bars — an `inset` box-shadow
     (rather than a real border-top) draws the line INSIDE .atbbar's own
     padding box, so it adds ZERO extra layout height (still exactly 6px,
     .barshape's own totalH=17 math is untouched) and, being part of
     .atbbar's own rendered output, it's swept along with everything else
     when .barshape's shared transform shears the whole shape — no separate
     transform/intercept needed for the line itself. Tried both the
     requested half-opacity (rgba(223,228,234,0.5)) and a full-opacity
     (#dfe4ea, same colour as the outer border) variant live: full opacity
     reads as a harder second "floor", closer to two separate bars glued
     together; half opacity reads as a soft seam INSIDE one continuous
     shape, closer to what a single sheared trapezoid with a subtle internal
     line should look like — kept the half-opacity version. */
  .atbbar {
    width: 100%; height: var(--atb-bar-h); background: #171a1e; position: relative;
    box-shadow: inset 0 1px 0 rgba(223, 228, 234, 0.5);
  }
  .atbbar span { display: block; height: 100%; background: #ffce33; transition: width 0.2s; position: relative; }
  .atbbar span::before {
    content: ""; position: absolute; inset: 0;
    background-image: linear-gradient(to bottom,
      rgba(255, 255, 255, 0.28) 0%, rgba(255, 255, 255, 0.28) 45%,
      transparent 45%, transparent 100%);
  }
  .atbbar span::after {
    content: ""; position: absolute; right: 0; top: 0; bottom: 0; width: 3px;
    background: rgba(255, 246, 204, 0.95);
  }
  /* buff (green) / debuff (red) pills above the HP bar. gap/margin-bottom and
     line-height/height reuse the SAME --pill-h/--pill-row-gap/--pills-margin-b
     .turnarrow's own formula is built from (declared next to .barshape,
     above) — and since 2026-10-05 so does .pill's min-width: a pill is a
     --pill-h square, and its width is what PILLS_PER_ROW (the JS
     wrap-breakpoint constant, near fxIcon above) counts. */
  /* LEFT-aligned (2026-10-05): the developer's rule for the icon row (097e587 -
     "from the LEFT edge to the right, and the next row from
     the left edge too"), written for Sprite Lab's unitBar.ts; the battle's
     row had stayed centred since the first commit. It spans the bar's width
     and starts at the bar's top-left corner (--pills-lead), on both sides. */
  .pills {
    display: flex; gap: var(--pill-row-gap); flex-wrap: wrap; justify-content: flex-start;
    align-self: stretch; padding-left: var(--pills-lead); margin-bottom: var(--pills-margin-b);
  }
  .pill {
    font-size: 9px; line-height: var(--pill-h); min-width: var(--pill-h); height: var(--pill-h); text-align: center;
    border-radius: 4px; background: #1f7a3f; border: 1px solid #2fae5e; color: #eaffea;
  }
  .pill.deb { background: #7a2030; border-color: #c0394f; color: #ffe9ec; }
  /* The icon fills the pill's CONTENT box and nothing more: the pill keeps its
     own min-width/height, so the box stays exactly --pill-h square (21px,
     14px on a phone) and PILLS_PER_ROW still holds. */
  .pillicon { display: block; width: 100%; height: 100%; object-fit: contain; }
  /* the turns an effect has left (2026-10-07): a small number in the pill's
     bottom-right corner, sized off the pill itself so it reads on a phone's
     14 px pill as on a desktop's 21 px one; a dark outline keeps it legible
     over any icon */
  .pill { position: relative; }
  .pillturns {
    position: absolute; right: -2px; bottom: -3px; min-width: calc(var(--pill-h) * 0.5); padding: 0 1px;
    font: 800 max(9px, calc(var(--pill-h) * 0.52)) / 1 Manrope, system-ui, sans-serif; color: #fff; text-align: center;
    background: rgba(8, 8, 10, 0.85); border-radius: 3px; pointer-events: none;
    text-shadow: 0 0 2px #000, 0 0 2px #000;
  }
  /* turn-order arrows: green = acting now, yellow = next up.
     2026-09-01 — back ABOVE the barstack (HP+ATB+pills), where the very
     first version of this lived, superseding the immediately-prior
     "semi-transparent overlay ON the sprite" round (top:30%, opacity:0.55) —
     that placement is retired outright, not just retuned. This time the
     above-barstack offset is DERIVED from the barstack's own real, variable
     height instead of the old fixed `top: -70px`, which had no way to know
     the barstack had grown a pill row and so silently started overlapping
     it — the actual reason the on-sprite round existed at all.
     Reuses --bar-anchor, the EXACT SAME coordinate .barstack itself anchors
     to (`bottom: calc(var(--bar-anchor, 100%) + 5px)`, see .barstack's own
     rule above) — this rule's own `bottom` is that same expression plus the
     barstack's own real local height (--barshape-h, defined next to
     .barshape above) plus however many pill ROWS are RESERVED (--pills-rows,
     an inline per-fighter integer set in the template via pillsRows(), NOT a
     boolean — a unit with enough simultaneous effects to wrap .pills onto a
     2nd row needs twice the clearance a 1-row unit does, and a plain "has
     pills at all" flag would have quietly undershot that exact case) plus a
     fixed 10px gap.
     2026-09-01 — pillsRows() ALWAYS reserves at least 1 row now (its own
     comment above has the full reasoning), even at 0 active effects, so this
     position is FIXED for the whole 0-7-effect range instead of hopping up
     the instant a unit's first buff/debuff lands — that hop (not the
     overlap the barstack-height math itself already fixed) is what the
     developer flagged as the actual problem with the first version of this.
     `var(--pills-rows, 1)`'s own fallback matches that floor (never
     literally reached in play — the template always sets it — but kept
     consistent with the real minimum rather than the old 0 in case a
     synthetic/edge-case element ever lacks it).
     Because every term here is a LOCAL (pre-scale) length living inside the
     exact same `.fighter.official { transform: scale(var(--sc)) }` chain as
     .barstack itself, the whole stack (bars, pills, arrow) scales together
     for free — no --sc term needed in this formula at all, same as
     .barshape's own 122px width never mentions --sc either; confirmed live
     this also holds for a boss whose --sc comes from a published
     officialScene's own authored per-slot value (0.686 today, not the
     generic BOSS_SCALE 1.2 — see the TODO note near officialScene.ts for why
     that's worth a look on its own), not just the generic formation formula.
     Font-size stays a flat local 40px (2.5x the original 16px, per the
     developer's own ask) for the identical reason: the ancestor's own
     scale() already applies it per-character, same as .pill's 9px font.
     10px gap, not a tighter one: the shipped `bobarrow` animation below
     still dips the arrow by up to 4 LOCAL px at its lowest point (kept — the
     developer never asked to remove it, only to reposition the arrow), so a
     6px gap would occasionally touch the barstack mid-bob; 10px keeps the
     ON-SCREEN gap positive even then (worst case = (10-4)*sc).
     Chose 1 reserved row over 2 after comparing both live (3x zoom
     screenshots, side by side, same fighter) — reserving 2 unconditionally
     left a visibly bigger, mostly-empty gap above the arrow for the entire
     common case (a unit almost never actually reaches the 8+ simultaneous
     effects a 2nd row needs), where 1 row reads as a small, deliberate
     clearance instead. 1 is a FLOOR, not a cap: pillsRows() still grows past
     it for a genuine 2-row .pills block, so the arrow still moves up to
     clear it in that rare case — "the arrow never moves" only holds for the
     common 0-7-effect range, by design.
     Verified live, this round specifically: the SAME fighter's .turnarrow
     rect at 0 active effects vs. at 3 (still 1 reserved row either way) is
     BYTE-IDENTICAL — top/bottom/left all equal, confirmed both with .pills
     entirely absent from the DOM (0 effects) and with a real 3-pill block
     inserted (still 1 row), on two different fighters, at both 812x375 and
     1440x900 — proving the position genuinely doesn't move when a buff
     lands, not just usually landing close. The same fighter forced to 8
     effects (a real 2nd row) measured a DIFFERENTLY-positioned, higher
     .turnarrow — confirming the reservation is a floor that still grows,
     not a hard clamp. Every case's gap stayed positive, including the bob
     animation's worst dip (5.52px on the tested unit, --sc 0.92).
     Also re-checked (not asked again this round, but this position sits
     measurably closer to it than the retired top:30% one did): a damage
     floater starts at .fighter's own top:0 and animates UPWARD, peaking at
     translate(-50%,-30px) normal / -34px crit. Forced a synthetic crit
     floater to that exact peak on an arrow-bearing fighter, both sides —
     zero rect overlap either way (10.1px clear on the tested ally, 5.0px on
     the tested boss), so this move didn't reopen that concern. */
  .turnarrow {
    position: absolute; left: 50%; transform: translateX(-50%); z-index: 6;
    bottom: calc(
      var(--bar-anchor, 100%) + 5px + var(--barshape-h)
      + max(0px, calc(var(--pills-rows, 1) * (var(--pill-h) + var(--pill-row-gap)) - var(--pill-row-gap) + var(--pills-margin-b)))
      + 10px
    );
    font-size: 40px; line-height: 1;
    text-shadow: 0 0 3px #000, 0 0 3px #000, 0 0 6px #000, 0 2px 3px #000;
    animation: bobarrow 0.9s ease-in-out infinite;
  }
  /* The arrows are the painted gold pointer (ui/icons/down-pointer.png, the
     icon pack of 2026-10-28; a ▼ character until then, coloured green and
     yellow). The two still differ by colour: a green glow on "acting now", a
     yellow one on "next turn". The pointer is narrow (50 % of its picture's
     width, 65 % of its height): a 62 px picture makes it 31 x 40, near the
     40 px ▼'s footprint (36 x 30) - at 46 it read half the ▼'s width. */
  .turnarrow img, .tutarrow img { display: block; width: 62px; height: 62px; }
  .turnarrow.cur { color: #57e06a; filter: drop-shadow(0 0 3px #57e06a) drop-shadow(0 0 6px #57e06a); }
  .turnarrow.nxt { color: #ffd34d; filter: drop-shadow(0 0 3px #ffd34d) drop-shadow(0 0 6px #ffd34d); }
  @keyframes bobarrow { 0%, 100% { transform: translate(-50%, 0); } 50% { transform: translate(-50%, 4px); } }
  /* Tutorial "pick a target". Rides .turnarrow's own bottom formula so it
     clears the bars and the pills exactly as the turn arrows do, and sits one
     line higher so it never lands on top of one. Gold, because that is the
     tutorial's colour everywhere else (the coach's ring, its caption bar). */
  .tutarrow {
    position: absolute; left: 50%; transform: translateX(-50%); z-index: 7;
    bottom: calc(
      var(--bar-anchor, 100%) + 5px + var(--barshape-h)
      + max(0px, calc(var(--pills-rows, 1) * (var(--pill-h) + var(--pill-row-gap)) - var(--pill-row-gap) + var(--pills-margin-b)))
      + 10px
    );
    font-size: 40px; line-height: 1; color: var(--gold, #f2c14e);
    text-shadow: 0 0 3px #000, 0 0 3px #000, 0 0 6px #000, 0 2px 3px #000;
    filter: drop-shadow(0 0 6px rgba(242,193,78,0.9));
    animation: bobarrow 0.9s ease-in-out infinite;
    pointer-events: none;
  }
  /* A unit already acting or acting next carries a turn arrow in that spot, so
     the tutorial's own arrow steps up above it rather than overlapping. */
  .fighter.actor .tutarrow { bottom: calc(
      var(--bar-anchor, 100%) + 5px + var(--barshape-h)
      + max(0px, calc(var(--pills-rows, 1) * (var(--pill-h) + var(--pill-row-gap)) - var(--pill-row-gap) + var(--pills-margin-b)))
      + 52px
    ); }
  /* The step that explains the bars lights the bars themselves — one recoloured
     line on the shape that already has a border, never a second outline. */
  .barshape.tutlit {
    border-color: var(--gold, #f2c14e);
    box-shadow: 0 0 0 1px rgba(242,193,78,0.55), 0 0 10px rgba(242,193,78,0.75);
    animation: tutbars 1.1s ease-in-out infinite;
  }
  @keyframes tutbars { 0%, 100% { filter: brightness(1); } 50% { filter: brightness(1.35); } }
  /* victory now lives in the standalone ChestReward component (splash chest →
     reward panel), and so does a defeat outside the tutorial; only the
     tutorial's simple defeat card remains below. */
  /* result overlay */
  .resultlay {
    position: absolute; inset: 0; z-index: 7; display: grid; place-items: center;
    background: radial-gradient(ellipse at center, rgba(8,6,14,0.5), rgba(8,6,14,0.85));
  }
  /* Defeat. Same structure as the victory overlay —
     a full-stage layer with a centred content box inside it — so it gets the
     same treatment: the layer is fully transparent (the finished scene shows
     through around the card, exactly as .chestreward does around its panel)
     and the card itself is solid black (see .resultcard.lose). d117f0e made
     both translucent; the developer corrected that — the scene shows around
     the result panel, never through it. */
  .resultlay.lose { background: none; }
  .resultcard {
    text-align: center; display: flex; flex-direction: column; gap: 8px; align-items: center;
    background: rgba(20,16,30,0.95); border: 1px solid var(--border); border-radius: 16px;
    padding: 22px 30px; box-shadow: 0 12px 40px #000a; min-width: 240px;
  }
  .resultcard.lose { background: #030304; }
  /* --lane: several numbers on one unit at once each take their own step up,
     so none is drawn over another (combat/floaters.ts). */
  .floater {
    position: absolute; left: 50%; top: calc(var(--lane, 0) * -26px); transform: translateX(-50%);
    font-weight: 800; font-size: 17px; pointer-events: none; z-index: 5;
    text-shadow: 0 1px 2px #000; animation: float 0.85s ease-out forwards;
  }
  .floater.dmg, .floater.dot { color: #ff6b5e; }
  .floater.heal { color: #6ee7a8; }
  /* CRIT — the design ask: bigger RED number that visibly pops. Its own
     keyframe (not `float`): a fast overshoot-scale pop, then the same drift
     up, held ~40% longer than a normal hit so it registers. Color is the
     mythical/danger red already used elsewhere (#ff5c5c), stroked darker so
     it reads over any backdrop. */
  .floater.crit {
    font-size: 30px; color: #ff5c5c;
    text-shadow: 0 0 2px #300, 0 2px 4px #000;
    animation: critfloat 1.2s ease-out forwards;
  }
  /* KILLCAM: the number of the blow that ends the wave - bigger than a
     crit, white-hot, and it hangs through the hit-stop before it drifts. */
  .floater.kill {
    font-size: 46px; color: #fff1d6;
    text-shadow: 0 0 6px #ff4a2a, 0 0 2px #300, 0 3px 6px #000;
    animation: killfloat 1.3s ease-out forwards;
  }
  @keyframes killfloat {
    0%   { opacity: 0; transform: translate(-50%, 6px) scale(1.9); }
    10%  { opacity: 1; transform: translate(-50%, 0) scale(1.0); }
    45%  { transform: translate(-50%, -4px) scale(1.0); }
    100% { opacity: 0; transform: translate(-50%, -40px) scale(0.95); }
  }
  @keyframes float { 0% { opacity: 0; transform: translate(-50%, 6px); } 25% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -30px); } }
  @keyframes critfloat {
    0%   { opacity: 0; transform: translate(-50%, 8px) scale(0.5); }
    18%  { opacity: 1; transform: translate(-50%, 0) scale(1.35); }
    32%  { transform: translate(-50%, -2px) scale(1.0); }
    100% { opacity: 0; transform: translate(-50%, -34px) scale(1.0); }
  }
  .resultcard h2 { margin: 0; font-size: 30px; color: var(--muted); }
  .resultcard.lose h2 { color: var(--enemy); }
  .resultcard .exit { margin-top: 6px; }
  /* The PvP match result window, over everything in .battle but the HUD
     (which is gone by then). */
  .pvpresultlayer { position: absolute; inset: 0; z-index: 10; }
  /* Inline currency icon — the ResourceChips treatment (square, contain,
     sized off the line's own font) so it reads the same everywhere. */
  .ic { display: inline-flex; align-items: center; gap: 4px; }
  .ic img { width: 1.15em; height: 1.15em; object-fit: contain; }
  .rewards { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; }
  .tag.gold { color: var(--gold); }
  .levelup { font-size: 13px; color: var(--accent); }
  /* Phones: shrink the arena so 4 allies + a boss row fit a ~360px screen. */
  /* Force LANDSCAPE: on a portrait screen rotate the whole battle 90° so the combat
     UI is always the same wide layout (SW-style), regardless of how the phone is held. */
  @media (orientation: portrait) {
    .stage {
      inset: auto; top: 50%; left: 50%;
      width: 100dvh; height: 100dvw;
      transform: translate(-50%, -50%) rotate(90deg); transform-origin: center center;
    }
  }
  @media (max-width: 560px) {
    /* BOD 6.5: mobile keeps the SAME "mobile is ~72% of desktop" relationship
       the old 52px (of 72px desktop) already had — 122*(52/72)=88.1, rounded
       to 88px — rather than a fresh, unrelated mobile-specific ratio. Height/
       border are NOT re-scaled for mobile here, matching the existing
       pattern above (only bar WIDTH shrinks at this breakpoint).
       One trapezoid (Problem 3): width now lives on .barshape (the
       wrapper carrying the border+shear, see its own comment) — .hpbar/
       .atbbar are width:100% of it, so overriding .barshape here is enough
       to resize both bars together, same as before. */
    .barshape { width: 88px; }
    /* same border-box correction as the desktop block above: this app's
       global reset is box-sizing:border-box, so .barshape's declared 88px
       ALREADY includes its own 2px border on each side regardless of the
       border having moved there from .hpbar — content box stays 88-2*2=84px
       either way, unchanged from before Problem 3. 12% of 84 = 10.08px, 28%
       of 84 = 23.52px — mutually exclusive with the desktop block, so only
       one set is ever active per viewport. */
    @container hpfill (max-width: 23.52px) { .hpbar span::after { background-color: #d98a2e; } }
    @container hpfill (max-width: 10.08px) { .hpbar span::after { background-color: #c93636; } }
    /* a phone's pill: 14px on its 88px bar - 5 to a row, as on a desktop
       (PILLS_PER_ROW). Set as --pill-h so .turnarrow's formula reads it too;
       it was a bare 12px the formula never saw. */
    .fighter, .bossbar { --pill-h: 14px; }
    .pill { font-size: 8px; }
  }
</style>
