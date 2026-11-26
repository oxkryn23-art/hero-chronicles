/**
 * BATTLE SPRITE SCENE — Phase 1 + Phase 2 of the Battle.svelte Phaser
 * migration (PHASE 4 / STEP B, decided 2026-08-23; Phase 2 approved
 * 2026-08-23). Renders the units whose heroId has
 * a `HERO_SHEETS` entry (heroAnims.ts) as real animated Phaser sprites,
 * positioned to match where `<HeroArt kind="character">`'s static `<img>`
 * stood. Which units exist, HP/ATB bars, click targeting, the `march`/travel
 * effect — all stay exactly as they are in Battle.svelte; this scene draws
 * sprites, plays their idle loop, and (Phase 2) plays a swing animation +
 * tracks an in-flight approach's live position when Battle.svelte's own
 * approachEngine.ts is driving one.
 *
 * WHY A SEPARATE, NARROW LOADER INSTEAD OF heroAnims.ts's preloadHero() /
 * createHeroAnims(): those two load EVERY animation (idle+hit+dead+spell1-3)
 * of a character, for every one of its views — exactly the "eager-load
 * everything, multiplied across many textures" pattern that produced the
 * documented ~16GB VRAM crash on Flena's own yaw-tag rollout (see
 * heroAnims.ts's own HERO_SHEETS.flena comment, "v3 — MEMORY REGRESSION").
 * This scene loads idle eagerly (every on-screen unit needs it right away)
 * plus, LAZILY and only for the ONE character actually swinging, whichever
 * single "swing" animation Battle.svelte asks for — never a character's
 * whole animation set.
 *
 * PHASE 2 KEY-NAMING CHANGE (from Phase 1): texture/anim keys are now
 * `heroAnims.ts`'s OWN `sheetKey(char, anim, view)` format (passed in by the
 * .svelte wrapper as `u.key`), not Phase 1's ad-hoc `bsprite_..._idle`
 * prefix — this is what lets `playAnim()` (imported straight from
 * heroAnims.ts, the developer's explicit instruction for the swing/idle
 * transition) operate on these sprites directly: it computes the same key
 * from `sprite.getData("char")`/`.getData("view")`, so the two must agree.
 */
import { sheetKey, sheetUrl, specOf, framesOf, fpsOf, playAnim, LOOPING, yoyoOf } from "../heroAnims";

// ── PROJECTILE (Battle.svelte's own `projectileRequest` prop, see that
// file's doc comment on it) — tuning, screen px / px-per-ms. ───────────────
// Both textures are heavily elongated (arrow 4:1, bolt ~3.4:1) — at 0.22 the
// resulting WIDTH came out equal to or wider than the attacking character's
// own on-screen width (measured live: a 0.22-height bolt rendered
// 146-170px wide against fighters that are themselves only 137-248px wide).
// 0.16 keeps height clearly visible while width stays a fraction of a
// typical fighter's own width instead of matching or exceeding it.
const PROJECTILE_HEIGHT_FRAC = 0.16; // fraction of the ATTACKER's own on-screen sprite height
const PROJECTILE_SPEED_PX_MS = 1.1;  // screen px per ms of flight — duration = distance / this
const PROJECTILE_MIN_MS = 120;
// a revived unit from an earlier wave gets its sprite a few frames after its revive lands (spellEffects)
const REVIVE_WAIT_TRIES = 20;
const REVIVE_WAIT_MS = 50;
const PROJECTILE_MAX_MS = 420;
const PROJECTILE_DEPTH = 100000;     // always drawn above every fighter sprite (those use ~0-1000)

/** How often update() runs the stuck-swing ceiling. A safety net, not a
 *  precision timer — the ceiling it enforces is already 2x an animation's own
 *  authored duration (~2.6s for a typical swing), so checking 4x a second is
 *  far finer than it needs to be while costing one Map walk over the handful
 *  of units currently mid-swing. */
const STUCK_CHECK_INTERVAL_MS = 250;

// ── KILLING BLOW (Battle.svelte's own deathRequest, see that file's doc
// comment) — the fade playDeath() runs once its `dead` clip finishes.
// Battle.svelte needs the SAME number (its deathClipMs/deathWaitMs use it to
// work out how long to keep a corpse in the render list) and used to keep its
// own copy; both now read the one value from deathTiming.ts — see that file
// for why it isn't simply exported from here.

import { DEATH_FADE_MS } from "./deathTiming";
import { deadDropPx } from "./deadDrop";
import { silhouetteOf, hitBoxOf, hitSample, hitSampleOf } from "./hitShape";
import { installRampPipeline, RAMP_PIPELINE } from "./rampPipeline";
import {
  maskTextureKey, maskUrlForSheet, auraShapeForSheet, auraShapeTextureKey,
  auraShapeFit, auraShapeRectDown,
} from "../heroAnims";
import { rampFor, auraFor, RAMP_LEVEL_LAST } from "./elementRamp";
import { charFracOf, bodyAspectOf, artIdOf, isVariant } from "../heroAnims";
import { swingDurationMs, swingClipFor, TAKE_WAIT_MS } from "./swingClip";
import { hitTimesMs } from "./hitTiming";
import { releaseFracFor } from "./releaseFrac";
import { LICH_RISE_MS, MON_TINT } from "./monsterFx";
import { installAuraPipeline, makeAuraQuads, AURA_PIPELINE } from "./auraPipeline";
import { separateAddBlend } from "../phaserBlend";
import { warpAt, KILLCAM_MS } from "./killcam";
import { shadowFootprint, placeShadow, SHADOW_DEPTH, CONTACT_K, castOf, castVector, layDown } from "./groundShadow";
import { inflightFiles } from "../loadingRing";
import { ATTACK_KIND_BY_ID } from "../attackKind";
import { SpellFx, CANNON_BALL, SPLASH_MORE, BUFF_SYMBOLS_N } from "./spellFx";
import { HOLY_HEALERS, FLIGHT_LOOK, ECLIPSE_SKILLS, CELESTIAL_ABOVE, cutStroke, BUFF_SYMBOLS, AFTER_SPLASH, OWN_HITS, RAIN_TOTAL_MS, RAIN_UP_FRAC, RAIN_ARROW_SCALE, RAIN_ARROW_SLANT_DEG, RAIN_FALL_SHARE, RAIN_STUCK_MS, rainField, rainDrops } from "./spellLooks";
import { launchAt } from "./bowDraw";
import { ARROW_WAKE } from "./elementFx";
import { startOwnClock } from "./battleClock";
import { paintedFiles, registerPainted, arrowArt, ARROW_DRAWN_W, paintedArt } from "./paintedVfx";
import { paintedNeedsOf } from "./paintedPlan";

/** Every idle sheet's hit shape this page has read, by `<sheet url>|<frames>` (hitShapeFor). */
const PAGE_HIT_SHAPES = new Map();


/** What each figure's current swing is drawn as - its view and whether mirrored - for an effect placed on it (_bowAt). */
const SWING_DRAWN = new WeakMap();
/** For the tests: what `sprite`'s last swing was drawn as. */
export const swingDrawnAs = (sprite) => SWING_DRAWN.get(sprite) ?? null;
import { BANSHEE_MOUTH, GOLEM_GATHER, LAND_DUST, LAND_DELAY_MS, landingFrac, RAISE_SKILLS, WARD_GIVERS, LEAP_LIFT, leapLift, DRAIN_BACK_MS, DRAIN_HOLD_MS, MONSTER_FX, AIR_SWEEP, BLADE_CUTS, BUFF_SYMBOL_COUNT, CHARGE_FROM, CRY_STAMP, PINCH, STRAIGHT_SHOTS, bladeCut, cutDrawOf, LINES_PER_TARGET, LINE_STAGGER_MS, impactKindOf, projectileLookOf, SPLIT_SKILLS, splitPoint, SPECIAL_LOOK, SLASH_HALF, CHARGE_SKILLS, RAIN_SKILLS, RAIN_PER_TARGET, isBattleCry } from "./spellLooks";
import {
  SpellVfx, SHEETS, FX_DIR, FIG_H_REF, FLYING, STRIKING,
  recipeFor, elementOf, verifySheets, sideTargetsFor, baseSkillId,
} from "./spellVfx";

// module-scope class: `Phaser` must already be `globalThis.Phaser` by the
// time this file is imported (the wrapper .svelte does the dynamic
// `import("phaser")` + probe first — same convention as every other Phaser
// scene in this project, e.g. CombatHudScene.js/SummonResultScene.js).
export class BattleSpriteScene extends Phaser.Scene {
  constructor() {
    super("BattleSpriteScene");
    /** @type {Map<string, any>} unit id -> Phaser.GameObjects.Sprite */
    this.sprites = new Map();
    /** @type {Map<string, any[]>} unit id -> its two aura quads, behind and in
     *  front. Built in the CONSTRUCTOR, not create(), because syncUnits() and
     *  update() both reach for it and the tests drive those two directly on a
     *  scene Phaser never booted. */
    this.auras = new Map();
    /** @type {Map<string, any>} unit id -> its live aura reaction. */
    this.auraFx = new Map();
    /** @type {Map<string, {img: any, w: number}>} unit id -> its shadow on the
     *  ground and its width in idle-sheet pixels (groundShadow.ts). In the
     *  constructor for the same reason as the auras. */
    this.shadows = new Map();
    /** @type {Map<string, {key: string, art: string, anim: string}>} unit id -> its take lifted in the scene (LEAP_LIFT) */
    this._leaps = new Map();
    /** The map's light on this canvas (groundShadow.ts ShadowLight), or null: shadows straight down. */
    this._shadowLight = null;
    /** A published scene's own shadow (Sprite Lab: opacity, size), or null: the defaults. */
    this._shadowStyle = null;
    /** Hit cues waiting for the next frame, so the WHOLE batch's size is known
     *  before any of them is given a strength. See _syncAuras(). */
    this._pendingAuraHits = [];
    /** @type {Set<string>} sheetKey()s whose texture+anim are ready */
    this.ready = new Set();
    /** @type {Set<string>} sheetKey()s currently being loaded (avoid double-load) */
    this.loading = new Set();
    /** @type {Set<string>} sheetKey()s whose load finished WITHOUT a texture —
     *  never asked for again this battle. Phaser fires the batch's COMPLETE for
     *  a failed file too, and for a file that downloads but will not decode (a
     *  missing PNG answered with an HTML page) it emits no error event at all,
     *  so "the load finished and the texture is still not there" is the one
     *  signal. Without this set, COMPLETE -> syncUnits() -> queue it again ->
     *  COMPLETE ran for as long as the battle was on screen: measured 24,667
     *  requests in ~70 s for four missing monster back views. */
    this.failed = new Set();
    /** @type {Set<string>} skin-mask texture keys already queued. Kept apart
     *  from `loading`, which is drained by _finishChar() one SHEET key at a
     *  time: a mask has no animation to build and would sit in there forever,
     *  turning a "is this sheet still loading?" question into a maybe. */
    this._masksQueued = new Set();
    /** Aura shape sidecars already queued, so two sheets sharing one do not
     *  queue it twice. Separate from _masksQueued on purpose: different
     *  files and a different gate, and one set would load a shape for a
     *  variant that only ever wanted a skin mask. */
    this._auraShapesQueued = new Set();
    /** last unit list handed to syncUnits(), so a texture that finishes
     *  loading AFTER a sync call can trigger one more sync once ready */
    this.lastUnits = [];
    /** unit id currently overridden by an in-flight approach (see
     *  syncUnits()'s own doc comment). null when nothing is approaching. */
    this.overrideId = null;
    /** @type {Map<string, {at: number, idleKey: string}>} unit id -> when
     *  syncUnits() FIRST noticed that unit mid-flight in a one-shot swing,
     *  plus the idle key to fall back to (see syncUnits()'s own doc comment
     *  on the "let it finish" guard). Cleared the moment that unit is next
     *  seen back on its idle key (swing finished normally) or forced back to
     *  idle (dead, or the stuck-swing ceiling fired).
     *  `idleKey` is stored (2026-09-03) so _checkStuckSwings() can recover a
     *  stuck unit WITHOUT a unit list — see that method for why the check had
     *  to move out of syncUnits() entirely.
     *  2026-08-25 bugfix: syncUnits() used to force EVERY unit back to its
     *  idle texture on every single call, regardless of what was currently
     *  playing — since it's called repeatedly during an in-flight approach
     *  (several times a second), this cut a swing off after as little as
     *  ~250ms of its ~1300ms authored duration, every single attack. */
    this.swingStartTimes = new Map();
    /** performance.now() of the last _checkStuckSwings() pass — the ceiling
     *  is a safety net, not a precision timer, so it runs on a coarse
     *  interval rather than every frame. */
    this._lastStuckCheck = 0;
    /** callbacks waiting on the one-time bolt.png load + desaturate (see
     *  _ensureBoltTexture) — a plain array, not `this.loading` above (that
     *  Set tracks character SHEET keys in a different key-space; mixing
     *  this file in would only risk confusing that system for no benefit).
     *  null once the texture exists and no load is in flight. */
    this._boltWaiters = null;
    /** True while THIS scene's loader has an active batch in flight
     *  (syncUnits()'s idle batch OR playSwing()'s lazy swing load). See
     *  syncUnits()'s own doc comment on why calling load.start() more than
     *  once concurrently hung the renderer in live testing — warmChars()
     *  (below) must never start a SECOND batch while one is already
     *  running; it defers itself via _warmQueue instead. */
    this._loaderBusy = false;
    /** @type {Array<Array<{key:string,url:string,frameWidth:number,frameHeight:number}>>}
     *  warmChars() calls that arrived while _loaderBusy was true — flushed,
     *  in order, the moment the current batch's own COMPLETE fires. */
    this._warmQueue = [];
    /** One-shot "wave 1 is actually on screen" callback + its progress
     *  reporter, both installed by notifyWhenDrawn(). See that method. */
    this._onDrawn = null;
    this._onDrawnProgress = null;
    /** Reports what is still missing while _onDrawn has not fired. See
     *  _maybeNotifyDrawn(): pushed, not polled. */
    this._onDrawnPending = null;

    // ── SPELL VFX (see setSpellVfx) ──────────────────────────────────────
    /** True once the wrapper has switched the effect layer on - in every
     *  battle since 2026-10-06, only with devTools before. Every spell hook
     *  in this file returns immediately while this is false, so a scene with
     *  the layer off runs exactly the code it ran before the layer existed. */
    this._spellOn = false;
    /** @type {SpellVfx|null} built on the first enable, once the sheets are in. */
    this._spell = null;
    /** True while the 14 effect sheets are being fetched, so a second enable
     *  (or a re-render) never queues the same batch twice. */
    this._spellLoading = false;
    /** @type {Set<string>} the fighters (config ids) whose painted files this battle loads - planPainted(). */
    this._plannedChars = new Set();
    /** @type {Set<string>} painted names an effect asked for outside the plan - _wantPainted(). */
    this._paintedAsked = new Set();
    /** @type {Set<string>} painted texture keys in a batch in flight. */
    this._paintedQueued = new Set();
    /** @type {Set<string>} idle sheet keys this scene queued - the sheets hitShapeFor reads (_wantsHitSample). */
    this._idleKeys = new Set();
    /** THE CAST IN FLIGHT. `{ casterId, skillId, element, arch, usedStrike,
     *  usedFlight, hits, strikeN }` — set when the attacker's swing is requested and read
     *  again when the blow lands, because the landing signals (hitRequest,
     *  deathRequest, the projectile) carry no attacker and no skill. The used
     *  flags are what stop a later beat with no cast of its own — a DOT tick
     *  fires hitRequest on its own — from replaying the previous spell. */
    this._cast = null;
    /** Landing ids collected this frame, flushed in update() — the same
     *  hold-a-frame the aura's own hit cues use (_pendingAuraHits), and for
     *  the same reason: the survivors and the dead of one blow arrive as two
     *  separate signals in the same tick, and the effect wants both. */
    this._pendingSpellHits = new Set();
    /**
     * SPRITE LAB ONLY — per-skill recipe overrides, `{ [skillId]: recipe }`.
     *
     * Reached through setSpellOverrides(), which is an instance method on the
     * component: the lab holds the component with bind:this and calls it.
     * Battle.svelte binds nothing and passes no such prop, so the battle has
     * no expression that could put anything here — see the test.
     */
    this._spellOverrides = null;
  }

  /** Sprite Lab's own hook. See _spellOverrides. */
  setSpellOverrides(map) { this._spellOverrides = map ?? null; }

  create() {
    // nothing to build eagerly — every texture/anim is registered lazily,
    // the first time a unit using it is actually synced/requested.
    //
    // The one exception: a loader-progress relay for the pre-battle loading
    // screen. Gated on `_onDrawnProgress` being set, so it only ever reports
    // during the FIRST batch — the later-wave/swing warms (warmChars) run for
    // the whole fight and would otherwise keep driving a bar nobody is looking
    // at any more.
    //
    // It counts per FIGHTER, not per finished file (_warmFraction): Phaser's
    // own PROGRESS says 0, 33, 67 for three big sheets and sits on each for as
    // long as a multi-megabyte file takes, and says nothing at all about the
    // decode, upload and first idle frame after the last file lands - which
    // is most of the wait. The loading ring stood at a third for that long.
    this.load.on(Phaser.Loader.Events.PROGRESS, () => this._reportWarm());
    this.load.on(Phaser.Loader.Events.FILE_PROGRESS, () => this._reportWarm());

    /**
     * The elemental-variant recolour shader (rampPipeline.js). Registered here
     * rather than lazily because a pipeline must exist before the first sprite
     * that wants it is created, and sprites appear the moment a texture lands.
     *
     * Failure is not fatal on purpose: on the Canvas renderer there are no
     * custom pipelines, and a throw here is a blank battle. It is an ERROR
     * all the same (2026-10-02): every variant in the fight is then drawn in
     * its base's colours, which syncUnits reports per character.
     */
    this._rampReady = installRampPipeline(this);
    this._noRampReported = new Set();
    // A variant's mask that does not arrive is its base's colours on screen:
    // say so, never quietly.
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file) => {
      if (String(file?.key ?? "").endsWith("_mask")) console.error(`[BattleSpriteScene] recolour mask "${file.key}" did not load - that variant draws in its base's colours`);
    });

    /**
     * The elemental AURA (auraPipeline.js), registered for the same reason and
     * failing the same way: no custom pipelines on Canvas, and a fighter
     * without their glow is a missing effect while a throw is a blank battle.
     *
     * The blend is the separated-alpha ADD, not Phaser's own. This canvas is
     * `transparent: true`, and ordinary ADD would have drawn a dim rectangle
     * the size of every aura quad — the summon ritual's bug, in a new place.
     * See separateAddBlend().
     */
    this._auraReady = installAuraPipeline(this);

    /**
     * THE additive blend for this scene, taken once here and shared by
     * everything that draws additively — the aura's quads and every spell
     * effect. separateAddBlend() itself caches per
     * GAME, so this is not what stops the blend table growing (see that
     * function); one call in create() is simply where a scene-wide constant
     * belongs.
     */
    this._addBlend = separateAddBlend(this);
    this._auraBlend = this._auraReady ? this._addBlend : null;
  }

  /**
   * Give a unit its aura, if its row asked for one. Idempotent.
   *
   * Sized off the character's STANDING height rather than the sprite's frame,
   * which is mostly transparent padding — charFracOf is the same fraction the
   * lab's planeMetrics uses, so an aura is the same size against the same body
   * in both renderers.
   */
  _ensureAura(id, sprite, char, view) {
    if (!this._auraReady || this.auras.has(id)) return;
    const a = auraFor(char);
    if (!a) return;
    const bodyH = sprite.displayHeight * (charFracOf(char, view) || 1);
    // A seed the figure keeps across resyncs: the unit id, not its position —
    // position moves, and a pattern that reshuffled when a fighter stepped
    // forward would read as a glitch.
    let n = 2166136261;
    for (let i = 0; i < id.length; i++) n = Math.imul(n ^ id.charCodeAt(i), 16777619);
    const seed = [((n >>> 8) % 977) / 31.7, ((n >>> 19) % 853) / 27.3];
    this.auraFx.set(id, this._newAuraFx());
    // Nothing about the BODY here any more: the quad is the sheet's own box
    // and the sheet changes with the clip, so _syncAuras works both out every
    // frame off the sprite rather than freezing them at creation.
    this.auras.set(id, makeAuraQuads(this, a.element, seed, this._auraBlend));
  }

  /**
   * THE REACTION. One object per figure, driven by _syncAuras() and read by
   * the pipeline through pipelineData.
   *
   *   t     — this figure's OWN clock. Advances at `rate`, so a spell can run
   *           the streaks faster without every line jumping the moment it
   *           does; a shared clock multiplied by a rate is discontinuous.
   *   pulse — brightness, 1 at rest.
   *   flash — 0 at rest, 1 at the element's hot stop.
   */
  _newAuraFx() {
    return { t: Math.random() * 20, rate: 1, pulse: 1, flash: 0, cue: null, dying: 0 };
  }

  /**
   * Start one of the three reactions on a figure.
   *
   *   "cast" — a breath: up to 2.2 over 120 ms, back over 400 ms, streaks at
   *            2.5x for the length of it. Fires on the attacker's own swing.
   *   "hit"  — an 80 ms flash, pushed towards the hot stop rather than merely
   *            brighter, so it reads as an impact and not as a bigger buff.
   *   "die"  — fades out over DEATH_FADE_MS, the same budget the sprite's own
   *            fade uses, with the streaks slowing to a stop. Replaces the
   *            frame-one disappearance.
   *
   * `scale` dims a hit when several land together — see _syncAuras().
   */
  _auraCue(id, kind, scale = 1) {
    const fx = this.auraFx.get(id);
    if (!fx) return;
    if (kind === "die") { fx.dying = 1; fx.cue = null; return; }
    if (fx.dying) return;
    fx.cue = kind === "hit"
      ? { kind, t: 0, rise: 0.02, fall: 0.06, peak: 1 + 0.8 * scale, flash: scale, rate: 1 }
      : { kind, t: 0, rise: 0.12, fall: 0.40, peak: 2.2, flash: 0, rate: 2.5 };
  }

  /**
   * The aura HUSHED through a take (2026-10-08, Feekin's battle cry: its streaks are the "cutting lines" -
   * spellLooks.ts CRY_STAMP): down to a quarter of its light at once, and back to rest over the take.
   */
  _auraHush(id, speed = 1) {
    const fx = this.auraFx.get(id);
    if (!fx || fx.dying) return;
    const sp = Math.max(1, speed || 1);
    fx.cue = { kind: "hush", t: 0, rise: 0.15 / sp, fall: 1.2 / sp, peak: 0.25, flash: 0, rate: 0.6 };
  }

  /** A figure off the scene: its sprite, its swing record and its aura. */
  _dropSprite(id) {
    this.swingStartTimes.delete(id);
    this._dropAura(id);
    this._dropShadow(id);
    this.sprites.get(id)?.destroy();
    this.sprites.delete(id);
  }

  /**
   * Give a unit its shadow on the ground (2026-10-08). Idempotent. Its width
   * is its IDLE sheet's, whatever clip it plays later - see groundShadow.ts.
   */
  _ensureShadow(id, idleKey) {
    if (this.shadows.has(id) || !this.add?.image || !this._shadowTexture()) return;
    const w = shadowFootprint(idleKey);
    if (w == null) return;
    // the contact shadow over the silhouette (SHADOW_DEPTH): darker where they meet, at the feet
    const img = this.add.image(0, 0, "ground_shadow").setDepth(SHADOW_DEPTH + 1).setVisible(false);
    this.shadows.set(id, { img, w, box: null, sil: null });
  }

  _dropShadow(id) {
    const sh = this.shadows.get(id);
    if (!sh) return;
    sh.img?.destroy();
    sh.sil?.destroy();
    sh.box?.destroy();
    this.shadows.delete(id);
  }

  /**
   * The map's light (2026-10-08, round 2), as Battle.svelte reads it off the backdrop: its point in this
   * canvas's fractions, its elevation and length (groundShadow.ts lightOnCanvas) - or null for a map
   * without one. With a light every figure casts its own silhouette; without, the ellipse alone.
   */
  setShadowLight(light) {
    this._shadowLight = light && Number.isFinite(light.fx) && Number.isFinite(light.fy) ? light : null;
  }

  /** A published scene's shadow (Sprite Lab's per-location opacity and size), or null. */
  setShadowStyle(style) {
    this._shadowStyle = style && style.opacity >= 0 && style.size > 0 ? style : null;
  }

  /**
   * The figure's silhouette on the ground: a sprite drawing the figure's own frame filled black, in a
   * container - the two transforms layDown() splits the shear into. Made the first time a light needs it.
   */
  _ensureSilhouette(sh, sprite) {
    if (sh.sil || !this.add?.sprite || !this.add?.container) return !!sh.sil;
    const sil = this.add.sprite(0, 0, sprite.texture.key, sprite.frame?.name);
    sil.setTintFill?.(0x000000);
    // soft at its edges like a real shadow, which also closes the gaps the figure's own see-through strands leave
    sil.preFX?.addBlur?.(0, 0.5, 0.5, 1, 0x000000, 2);
    sh.box = this.add.container(0, 0, [sil]).setDepth(SHADOW_DEPTH);
    sh.sil = sil;
    return true;
  }

  /**
   * The shadow's picture, made once: a black disc fading out from its middle,
   * transparent at its rim and in its corners (no square around it), squashed
   * into an ellipse per figure by its display size.
   */
  _shadowTexture() {
    if (this.textures.exists("ground_shadow")) return true;
    const tex = this.textures.createCanvas?.("ground_shadow", 128, 128);
    const ctx = tex?.getContext?.();
    if (!ctx?.createRadialGradient) return false;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 63);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(0.55, "rgba(0,0,0,0.9)");
    g.addColorStop(0.85, "rgba(0,0,0,0.4)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    tex.refresh();
    return true;
  }

  /**
   * Every shadow under its figure, every frame - whatever moved the figure (a resync, a leap, an
   * approach, a death's fade). Under a light the ellipse shrinks to the contact shadow and the
   * silhouette takes the figure's CURRENT frame (idle, a swing, a death - it moves with the clip),
   * laid on the ground away from the light.
   */
  _syncShadows() {
    const light = this._shadowLight, style = this._shadowStyle;
    // Sprite Lab's opacity is relative to its own default (0.35), its size a factor
    const darkK = style ? style.opacity / 0.35 : 1, sizeK = style ? style.size : 1;
    const W = this.scale?.width ?? 0, H = this.scale?.height ?? 0;
    // `_castTune`: a preview's override of groundShadow.ts CAST_TUNE (never set by the game)
    const cast = light ? castOf(light.elev, light.length, this._castTune ?? undefined) : null;
    for (const [id, sh] of this.shadows) {
      const sprite = this.sprites.get(id);
      if (!sprite) continue;
      const p = placeShadow(sprite, sh.w * sizeK * (light ? CONTACT_K : 1));
      sh.img.setPosition(p.x, p.y).setDisplaySize(p.w, p.h).setAlpha(Math.min(1, p.alpha * darkK)).setVisible(p.visible);
      if (!light || !this._ensureSilhouette(sh, sprite)) {
        sh.box?.setVisible(false);
        continue;
      }
      const sil = sh.sil;
      const key = sprite.texture?.key, frame = sprite.frame?.name;
      if (sil.texture?.key !== key || sil.frame?.name !== frame) sil.setTexture(key, frame);
      // A corpse is drawn below its rest line (_syncCorpses, deadDrop.ts) so its body lies on the ground;
      // its silhouette is moved down in its own frame by the same drop, so the shadow starts where the
      // body touches the ground, not where the frame's weapon tip was pinned (2026-10-12, "the lich on
      // f28/f35 is still above his shadow"). A leap is not a corpse: it leaves its shadow on purpose.
      const corpse = sprite.getData?.("dead") && sprite.getData("deathOutcome") === "animated";
      const drop = corpse ? sprite.y - (sprite.restY ?? sprite.y) : 0;
      const fh = sprite.frame?.realHeight ?? sprite.frame?.height ?? 0;
      const lift = drop && fh ? drop / (Math.abs(sprite.scaleY ?? 1) * fh) : 0;
      sil.setOrigin(sprite.originX, sprite.originY - lift).setFlipX(!!sprite.flipX);
      const laid = layDown(castVector({ x: p.x, y: p.y }, { x: light.fx * W, y: light.fy * H }, cast.reach * sizeK), sprite.rotation || 0);
      sil.setRotation(laid.inner).setScale(Math.abs(sprite.scaleX), Math.abs(sprite.scaleY ?? sprite.scaleX));
      sh.box.setPosition(p.x, p.y).setRotation(laid.outer).setScale(laid.sx, laid.sy)
        .setAlpha(Math.min(1, cast.alpha * darkK * (sprite.alpha ?? 1)))
        .setVisible(p.visible);
    }
  }

  /**
   * A take's height added back (spellLooks.ts LEAP_LIFT): while it plays, the sprite stands that many of
   * its body heights over its rest line, and back on it when the take ends.
   */
  _syncLeaps() {
    for (const id of [...this._leaps.keys()]) this._leapAt(id);
  }

  /**
   * One sprite's leap, over its rest line (or back on it once the take is over). Called per frame AND from
   * updateOverridePosition: the walk-up writes the sprite's position from Battle.svelte every frame AFTER the
   * scene's update, and wrote the height straight back off - recorded on auto (tools/battle_positions,
   * verdanthia-1, 2026-10-11): the bone golem's y never left his rest line through his whole slam.
   */
  _leapAt(id) {
    const leap = this._leaps.get(id);
    if (!leap) return;
    const sprite = this.sprites.get(id);
    const playing = sprite?.anims?.isPlaying && sprite.anims.currentAnim?.key === leap.key;
    const base = sprite ? (sprite.restY ?? sprite.y) : 0;
    if (!playing) {
      if (sprite) sprite.y = base;
      this._leaps.delete(id);
      return;
    }
    const bodyH = sprite.displayHeight * (charFracOf(sprite.getData("char"), sprite.getData("view")) || 1);
    sprite.y = base - leapLift(leap.art, leap.anim, sprite.anims.getProgress()) * bodyH;
  }

  /**
   * A corpse lies ON the ground (combat/deadDrop.ts): while a death take plays, and on its last
   * frame after it, the sprite stands as far below its rest line as the table says for the frame
   * it shows. The rest line itself never moves, so the shadow and the formation stay where they
   * were; and a unit that is raised again is drawn back on it by syncUnits.
   */
  _syncCorpses() {
    for (const sprite of this.sprites.values()) {
      if (!sprite.getData("dead") || sprite.getData("deathOutcome") !== "animated") continue;
      const drop = deadDropPx(sprite.texture?.key ?? "", Number(sprite.frame?.name));
      sprite.y = (sprite.restY ?? sprite.y) + drop * Math.abs(sprite.scaleY ?? 1);
    }
  }

  _dropAura(id) {
    const quads = this.auras.get(id);
    if (!quads) return;
    for (const q of quads) q.destroy();
    this.auras.delete(id);
    this.auraFx.delete(id);
  }

  /**
   * Fire `fn` ONCE, the moment every unit currently being rendered actually
   * has its texture on screen — not when Phaser booted.
   *
   * Those are ~1s apart and it is the second one that matters: a sprite is
   * only ever created here once `this.ready.has(key)` (see syncUnits, which
   * `continue`s past a unit whose sheet is still loading), so between boot and
   * the first loader batch completing the arena is genuinely empty.
   *
   * Both exits are real and both must work:
   *  - sheets queued -> the batch's own COMPLETE handler re-runs syncUnits,
   *    which flushes this from _maybeNotifyDrawn().
   *  - NOTHING queued (every sheet already in memory — Play Again on the same
   *    dungeon) -> no batch starts, `load.once(COMPLETE)` never fires, so the
   *    flush has to happen synchronously on that same syncUnits pass. This is
   *    the case that silently hangs if it's missed.
   */
  notifyWhenDrawn(fn, onProgress = null, onPending = null, opts = {}) {
    this._onDrawn = fn;
    this._onDrawnProgress = onProgress;
    this._onDrawnPending = onPending;
    // A fight under a server clock (live PvP): the cover waits for the
    // fighters only. The effect layer loads right after wave 1 (_loadNext); a
    // cast before it lands is drawn without its effect - better than a lost
    // match (3.1 MB more under the cover at 200 KB/s).
    this._coverSkipsEffects = !!opts.skipEffects;
    // Whatever already happened before the holder asked counts at once: this
    // is installed after a few polls for the scene, and the loader's events
    // from before then are gone.
    this._reportWarm();
    if (this.lastUnits?.length) this._maybeNotifyDrawn(this.lastUnits);
  }

  /**
   * How far the fighters in `list` are from being on screen, 0..1. Each one is
   * worth an equal share: its sheet's bytes as they arrive (0.8 of it, read
   * from the loader's file in flight), then 0.1 when the sheet is a texture
   * and the last 0.1 when its sprite plays its idle - the same three stages
   * _notDrawn waits on. A failed sheet or a dead unit is settled, as there.
   */
  _warmFraction(list) {
    if (!list?.length) return 0;
    const inflight = new Map();
    for (const f of inflightFiles(this.load?.inflight)) inflight.set(f.key, Math.min(1, Math.max(0, f.percentComplete ?? 0)));
    let sum = 0;
    for (const u of list) {
      if (this.failed.has(u.key) || u.dead) { sum += 1; continue; }
      if (!this.ready.has(u.key)) { sum += 0.8 * (inflight.get(u.key) ?? (this.textures?.exists?.(u.key) ? 1 : 0)); continue; }
      const sprite = this.sprites.get(u.id);
      sum += sprite?.anims?.currentAnim ? 1 : 0.9;
    }
    // the effect layer is waited for as well (_notDrawn): one fighter's share, by its files as they arrive
    if (this._spellOn && !this._coverSkipsEffects) {
      if (this._spell && !this._spellLoading) return (sum + 1) / (list.length + 1);
      const mine = [...inflight].filter(([k]) => this._paintedQueued.has(k) || k in SHEETS);
      const part = this._spellLoading && mine.length ? mine.reduce((a, [, v]) => a + v, 0) / Math.max(mine.length, this._paintedQueued.size) : 0;
      return (sum + 0.9 * part) / (list.length + 1);
    }
    return sum / list.length;
  }

  _reportWarm() {
    this._onDrawnProgress?.(this._warmFraction(this.lastUnits));
  }

  /**
   * Which units in `list` are NOT yet on screen, and why.
   *
   * "Drawn" used to mean only that the SHEET had arrived, which is a weaker
   * claim than the loading screen makes: a unit whose texture is in
   * `this.ready` still has no sprite until the syncUnits pass that creates it,
   * and no idle running until that same pass plays it. Both happen before this
   * is consulted (it is the last thing in the pass), so asking for all three
   * costs nothing and makes "ready" mean what the player sees.
   *
   * Two things deliberately count as SETTLED rather than pending, because
   * waiting on either is waiting forever:
   *   - a sheet that FAILED — it is never going to arrive;
   *   - a unit marked dead — it has no idle to play.
   * An EMPTY list is pending, not ready: the `units` prop reads empty for a
   * tick or two right after boot (see BattleSpriteScene.svelte's resync loop)
   * and reporting ready there would reveal an empty arena, which is the bug
   * this whole mechanism exists to remove.
   */
  _notDrawn(list) {
    if (!list?.length) return [{ id: "(scene)", char: "", why: "no units handed to the scene yet" }];
    const out = [];
    for (const u of list) {
      if (this.failed.has(u.key) || u.dead) continue;
      if (!this.ready.has(u.key)) { out.push({ id: u.id, char: u.char, why: "sheet still loading" }); continue; }
      const sprite = this.sprites.get(u.id);
      if (!sprite) { out.push({ id: u.id, char: u.char, why: "no sprite created yet" }); continue; }
      if (!sprite.anims?.currentAnim) { out.push({ id: u.id, char: u.char, why: "not playing its idle yet" }); continue; }
    }
    // the effect layer (2026-11-02): it loads after wave 1 now, and a cast before it is built has no effect
    if (this._spellOn && !this._coverSkipsEffects && (!this._spell || this._spellLoading)) out.push({ id: "(effects)", char: "", why: "spell effects still loading" });
    return out;
  }

  /** What the loading screen is still waiting for, for a caller that has one. */
  pendingUnits() {
    return this._notDrawn(this.lastUnits);
  }

  /** Flush the notifyWhenDrawn callback iff every unit in `list` is drawable. */
  _maybeNotifyDrawn(list) {
    if (!this._onDrawn) return;
    const pending = this._notDrawn(list);
    if (pending.length > 0) {
      // Pushed rather than polled: the holder of the loading screen needs this
      // list only if its own ceiling expires, and by then the scene may be in
      // no state to answer a question. So it always has the latest one.
      this._onDrawnPending?.(pending);
      this._reportWarm();
      return;
    }
    this._onDrawnProgress?.(1);
    const fn = this._onDrawn;
    this._onDrawn = null;
    this._onDrawnProgress = null;
    this._onDrawnPending = null;
    fn();
  }

  /**
   * Queue (if needed) + track ONE {key,url,frameWidth,frameHeight} for
   * loading. Returns true if this call newly queued a load (the caller is
   * responsible for calling `this.load.start()` itself, ONCE, after queueing
   * everything it needs this pass — see syncUnits()'s own doc comment on why
   * that must never happen per-item in a loop).
   * `anim`/`char` are passed straight through to `_finishChar` (this is
   * ONLY ever called for `anim==="idle"` today — see this file's own header
   * comment — but they're real params, not a hardcoded "idle" here, so this
   * stays correct if that ever changes).
   */
  _queueIfNeeded(key, url, frameWidth, frameHeight, pending, frames, frameRate, anim, char) {
    if (this.failed.has(key)) return false;
    if (this.ready.has(key) || this.loading.has(key) || this.textures.exists(key)) {
      if (this.textures.exists(key) && !this.ready.has(key)) this._finishChar(key, anim, char, frames, frameRate);
      return false;
    }
    this.loading.add(key);
    pending.set(key, { frames, frameRate, anim, char });
    if (anim === "idle") this._idleKeys.add(key);
    this._queueSheetWithSidecars(key, url, frameWidth, frameHeight, char);
    return true;
  }

  /**
   * Queue the skin mask that goes with a sheet, when there is one and anything
   * on screen would use it.
   *
   * ONLY FOR AN ELEMENTAL VARIANT. The mask exists to stop the ramp shader
   * repainting a face, and a base character never runs that shader — loading
   * its mask would be a download nothing reads. `rampFor` is the same question
   * the sprite itself is about to be asked (see syncUnits), so the two cannot
   * disagree about who needs one.
   *
   * Queued into the CALLER'S batch, never started here: syncUnits() calls
   * load.start() exactly once, and a second start() in the same tick is what
   * hung the renderer once already.
   *
   * As a plain image, not a spritesheet. The shader samples it with the
   * sprite's own texture coordinate — the mask sheet is laid out in the same
   * grid — so it needs no frame data of its own, and giving it any would be a
   * second copy of the sheet's, free to disagree.
   */
  /**
   * QUEUE A SHEET AND EVERYTHING THE SHADER DERIVES FROM IT — in one call,
   * because three callers doing it by hand is how this went wrong.
   *
   * A sheet is never just a sheet. The ramp shader reads its SKIN/STEP MASK
   * out of whatever texture the sprite currently holds (rampPipeline.js, the
   * `maskTextureKey(gameObject.texture.key)` line), and the aura reads its
   * SHAPE the same way. So the moment a sprite changes texture, both sidecars
   * have to exist for the NEW one or the shader silently falls back.
   *
   * WHAT WENT WRONG, 2026-09-21. `_queueMask` had exactly one caller — the
   * idle path below — while playSwing() and playDeath() loaded their sheet and
   * queued only the aura shape. So every animation except idle rendered with
   * uHasMask = 0, which means skin = 0 and step_ = RAMP_LEVEL_LAST. Measured
   * live: a variant's mean chroma over its own sprite went 66.7 -> 22.0 across
   * the hit animation at level 5 (the step gate closes: step(6,5) = 0, so the
   * recolour vanishes outright and the figure is its base again) and 117.4 ->
   * 133.2 at level 6 (the gate passes, but skin is no longer protected, so the
   * face takes the element too). Both wrong, the same missing line, and
   * invisible for six days because only the first variant with a `level` makes
   * it obvious.
   *
   * So the three loads live together and there is ONE place to add a fourth.
   * Every caller goes through here; none loads a sheet on its own.
   */
  _queueSheetWithSidecars(key, url, frameWidth, frameHeight, char) {
    this.load.spritesheet(key, url, { frameWidth, frameHeight });
    this._queueMask(key, char);
    this._queueAuraShape(key, char);
  }

  _queueMask(key, char) {
    if (!this._rampReady || !rampFor(char)) return;
    if (!maskUrlForSheet(key)) {
      // Without a mask every part is at the last step. A row that stops short
      // of it (a variant's `level`) then draws nothing at all: its base's
      // colours. A row that recolours everything - the monsters BASE_RAMPS
      // lists - is drawn as intended and has no mask to miss.
      if (rampFor(char).level < RAMP_LEVEL_LAST) {
        console.error(`[BattleSpriteScene] ${char} is recoloured but sheet "${key}" ships no mask - it draws in its base's colours`);
      }
      return;
    }
    const url = maskUrlForSheet(key);
    if (!url) return;
    const maskKey = maskTextureKey(key);
    if (this.textures.exists(maskKey) || this._masksQueued.has(maskKey)) return;
    this._masksQueued.add(maskKey);
    this.load.image(maskKey, url);
  }

  /**
   * THE MASK A VARIANT'S SHEET NEEDS, WHOEVER LOADED THE SHEET (2026-10-02).
   *
   * A variant draws its BASE's sheet, under the base's key. When the base -
   * on either team, in an earlier wave, or a warm with no character attached
   * - loaded that key first, `_queueMask` was asked about the base, which runs
   * no recolour, and skipped it; the variant then found the key ready, never
   * queued its mask, and drew without one: uHasMask 0, every part at the last
   * step, the gate closed, the base's own colours. So it is asked again for
   * every recoloured unit the moment its sheet is in use, and loaded behind
   * the same `_loaderBusy` gate the spell sheets wait on.
   */
  _ensureMask(key, char) {
    if (!this._rampReady || !rampFor(char)) return;
    const maskKey = maskTextureKey(key);
    if (this.textures.exists(maskKey) || this._masksQueued.has(maskKey)) return;
    if (this._loaderBusy) { this.time.delayedCall(150, () => this._ensureMask(key, char)); return; }
    this._queueMask(key, char);
    if (!this._masksQueued.has(maskKey)) return; // no mask to load: _queueMask said so
    this._loaderBusy = true;
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      this._loaderBusy = false;
      this._loadNext();
    });
    this.load.start();
  }

  /**
   * Queue the AURA SHAPE that goes with a sheet — a different sidecar from the
   * skin mask above, doing a different job, and gated on a different question.
   *
   * The mask protects a face from the recolour, so only a variant needs one.
   * This is how far past the silhouette the aura may reach, so everyone with
   * an aura needs one — which, since the default flipped, is most of the
   * roster. A quarter-pitch greyscale sheet is 1.7 KB a frame, so the download
   * this adds is small; leaving it out is a fighter whose glow falls back to a
   * shape nothing else on screen is using.
   *
   * As a plain image, like the mask, but for the opposite reason: the mask
   * shares the sheet's own grid and can be sampled with the sprite's texture
   * coordinate, while this one deliberately does NOT — it is padded and at a
   * quarter of the pitch — so the frame it wants is worked out per draw and
   * handed to the shader as a rectangle. Phaser frame data would be a second
   * copy of a grid that is already in the manifest.
   */
  _queueAuraShape(key, char) {
    if (!this._auraReady || !auraFor(char)) return;
    const baked = auraShapeForSheet(key);
    if (!baked) return;
    const shapeKey = auraShapeTextureKey(key);
    if (this.textures.exists(shapeKey) || this._auraShapesQueued.has(shapeKey)) return;
    this._auraShapesQueued.add(shapeKey);
    this.load.image(shapeKey, baked.url);
  }

  /**
   * The quad one figure's aura is drawn into, and where the figure sits in it.
   *
   * The frame's own box plus the padding the shape was baked with, which is
   * what makes the shape sheet's cell map across the quad one to one. Returns
   * null when this sheet has no baked shape or it has not arrived yet — the
   * caller then draws the figure-sized quad it always drew.
   */
  _auraBox(sprite, fit) {
    const sx = Math.abs(sprite.scaleX), sy = Math.abs(sprite.scaleY);
    // `fit` is in packed-sheet pixels and already measured from the figure's
    // own column and feet (heroAnims' auraShapeFit), so this is one scale and
    // nothing else. It used to work the frame out from the origin here, which
    // was the same arithmetic the two Three scenes were each doing separately.
    return { w: fit.w * sx, h: fit.h * sy, cx: fit.cx * sx, cy: fit.cy * sy };
  }

  /**
   * This sprite's current frame, as a rectangle in its shape sheet.
   *
   * The HEIGHT IS NEGATIVE on purpose. `auraPixel` works in "0 is the feet",
   * so the quad's v runs up; Phaser's textures are not flipped, so the sheet's
   * v runs down. Describing the cell from its bottom edge with a negative
   * height is the whole of the difference between the two renderers — the
   * shader itself needs to know nothing about which one it is in.
   */
  _auraShapeRect(sprite, baked, shapeKey, fit) {
    const src = this.textures.get(shapeKey).source[0];
    const cols = Math.max(1, Math.round(src.width / baked.frame[0]));
    const rows = Math.max(1, Math.round(src.height / baked.frame[1]));
    const i = Number.parseInt(sprite.frame?.name, 10) || 0;
    return auraShapeRectDown(fit, i, cols, rows);
  }

  /**
   * Build the Phaser animation for an already-loaded texture and mark its
   * key ready. Split out so it can be called once per key after a BATCH of
   * files finishes (see syncUnits()/playSwing()'s own load.start()).
   *
   * `loop`/`yoyo` are DERIVED HERE from `anim`+`char` — never passed in by
   * a caller. Same source of truth heroAnims.ts's own createHeroAnims()
   * (Sprite Lab's preview path) already uses: `LOOPING` (only "idle" loops
   * — every swing animation plays once, `playSwing()`'s own
   * `anims.chain(idle)` handles the return) and `yoyoOf()` (ping-pong
   * instead of a hard snap back to frame 0 — most characters' idle takes
   * are authored as a raw non-looping take meant to play forward-then-
   * backward, not a seamless wraparound; see heroAnims.ts's own per-
   * character `yoyo: true`).
   *
   * 2026-08-25 bugfix: this used to take `loop` as a caller-supplied
   * boolean (default `false`). Two of this method's four call sites agreed
   * (correctly passed `true` for idle / correctly left it `false` for a
   * swing), but a THIRD — the `_queueIfNeeded()` shortcut, taken whenever a
   * texture is already in Phaser's cache but this scene instance hasn't
   * marked it ready yet — always used the default, i.e. `false`, even for
   * an idle key. Whichever call reached the guard below FIRST for a given
   * key won that key's `repeat` value for the rest of the battle (see the
   * guard's own comment) — a real, observed, non-deterministic race:
   * idle would sometimes lock in as a one-shot, run to its last frame, and
   * freeze (`isPlaying: false`) instead of looping. Deriving `loop`/`yoyo`
   * as a pure function of `(anim, char)` here, in the one place every
   * caller funnels through, makes it impossible for two callers to ever
   * disagree again — see the guard's own comment for why that's what
   * actually closes the race, not just relocates it.
   */
  _finishChar(key, anim, char, frames, frameRate) {
    this.loading.delete(key);
    // FIX (2026-08-29 warmUp diagnosis): the ONLY GPU-upload-forcing
    // mechanism in this project (SpriteAnim.svelte's dev-tool warmUp())
    // never touched this, the real combat scene — a texture only ever hit
    // the GPU the first time a real, displayed sprite using it was
    // rendered. For wave 1 that first render is masked by
    // BattleSpriteScene.svelte's own loading gate (as long as that gate
    // gives this at least one real render tick before dropping); for a
    // texture warmed AHEAD of need by warmChars() (below) — the actual fix
    // for "wave 2+ pushes to GPU live, mid-fight" — the throwaway sprite's
    // own render, some seconds before the real unit ever appears, is what
    // moves the upload cost off the wave-transition frame entirely. Doing
    // this UNCONDITIONALLY here (not just from warmChars()) also covers the
    // ordinary syncUnits() path for free: if this fires on the exact same
    // tick a real sprite for this key is about to be created, the throwaway
    // sprite and the real one simply share one upload on the same frame —
    // no double cost, no downside, and it's what already happens today
    // without this change.
    this._forceGpuUpload([key]);
    // GUARD: Phaser's AnimationManager is keyed globally by `key`, and
    // re-`create()`-ing an existing key is a no-op in Phaser itself — this
    // guard exists only so THIS method doesn't waste work recomputing
    // frames/repeat/yoyo for a key it already built. It does NOT protect
    // against two different (loop, yoyo) configs for the same key ever
    // coexisting — there's only ever one, whichever call reaches this line
    // first. That's fine ONLY because `loop`/`yoyo` are now always the
    // identical pure function of (anim, char) — every caller would build
    // the same config, so it genuinely doesn't matter who wins. If you add
    // a 5th call site, it MUST go through this same derivation (never pass
    // loop/yoyo by hand, never skip anim/char) or this guard's safety
    // argument breaks again exactly like it did before this fix.
    if (this.textures.exists(key) && !this.anims.exists(key)) {
      const end = Math.max(0, (frames ?? 1) - 1);
      this.anims.create({
        key,
        frames: this.anims.generateFrameNumbers(key, { start: 0, end }),
        frameRate: frameRate ?? 24,
        repeat: LOOPING.includes(anim) ? -1 : 0,
        yoyo: yoyoOf(char, anim),
      });
    }
    if (this.textures.exists(key)) this.ready.add(key);
    else this._markFailed(key);
  }

  /** A load finished and `key` has no texture: remember it, say so once. */
  _markFailed(key) {
    if (this.failed.has(key)) return;
    this.failed.add(key);
    console.warn(`[BattleSpriteScene] sheet "${key}" did not load; not asking for it again this battle.`);
  }

  /**
   * Force each already-loaded (fetched+decoded) texture in `keys` onto the
   * GPU RIGHT NOW, via a throwaway near-invisible sprite — the same
   * technique already proven in SpriteAnim.svelte's dev-tool warmUp(),
   * ported here since the real combat scene never had an equivalent. A
   * Phaser texture that's merely LOADED (in `this.textures`) has not
   * necessarily been uploaded to the GPU yet — Phaser defers that until an
   * object using it is actually part of a rendered frame. Calling this
   * BEFORE the real sprite is ever created is what turns "upload happens
   * live, on the frame the unit needs to appear" into "upload already
   * happened, earlier, off-screen" — see _finishChar()'s own call site and
   * warmChars() below for the two cases that matter.
   * No-ops on the Canvas renderer (nothing to force there) and silently
   * skips any key not actually in `this.textures` yet (called defensively
   * from more than one place; a key that isn't loaded yet has nothing to
   * warm).
   */
  _forceGpuUpload(keys) {
    if (this.renderer?.type !== Phaser.WEBGL) return;
    const cam = this.cameras.main;
    const real = keys.filter((k) => this.textures.exists(k));
    if (real.length === 0) return;
    const junk = real.map((k) =>
      this.add.image(cam.centerX, cam.centerY, k, 0).setScale(0.001).setAlpha(0.004).setDepth(-9999));
    this.time.delayedCall(64, () => junk.forEach((o) => o.destroy()));
  }

  /**
   * Pre-fetch + pre-warm (see _forceGpuUpload) the idle sheets a LATER wave
   * of the SAME battle will need, ahead of that wave actually starting —
   * the fix for "second/third wave pushes new textures to the GPU live,
   * mid-fight" (2026-08-29 diagnosis: every multi-stage dungeon in
   * config.ts introduces at least one monster type on wave 2+ that isn't in
   * wave 1 — nelychbo-1's own gargoyle is the very first thing a brand-new
   * player ever fights into). `list` is already fully resolved by the
   * caller (BattleSpriteScene.svelte's buildWarmList()) — this method does
   * no char/view lookups of its own, on purpose: that logic already lives
   * in exactly one place (buildRenderList's sibling), and duplicating it
   * here would risk the two drifting apart.
   *
   * Deliberately does NOT call this.load.start() while syncUnits()'s own
   * batch (or a swing's own lazy load) might still be in flight —
   * concurrent load.start() calls hung the renderer in live testing (see
   * syncUnits()'s own doc comment) — it defers itself via `_warmQueue`
   * instead, flushed the instant the current batch's own COMPLETE fires
   * (see the two `_loaderBusy` sites below). Safe to call as soon as the
   * scene exists — before the caller even knows whether wave 1 has
   * finished loading yet.
   */
  warmChars(list) {
    if (!Array.isArray(list) || list.length === 0) return;
    if (this._loaderBusy) { this._warmQueue.push(list); return; }
    // Skip anything already ready/loading/textured — deliberately BEFORE
    // calling _queueIfNeeded at all (not relying on its own early-return),
    // so this call can never hit its "cached but not marked ready yet"
    // branch, which would call _finishChar() with no real char/frames/
    // frameRate (this method doesn't have that data — see this method's own
    // doc comment on why it doesn't need it). syncUnits() itself always
    // supplies the real values when it later needs this same key for real.
    const fresh = list.filter(({ key }) => !this.ready.has(key) && !this.loading.has(key) && !this.failed.has(key) && !this.textures.exists(key));
    if (fresh.length === 0) return;
    const pending = new Map();
    let queuedAny = false;
    // 2026-08-30 rhythm fix: `anim`/`char` are now REAL per-item fields (not
    // a hardcoded "idle") — this method warms swing sheets too now
    // (BattleSpriteScene.svelte's buildSwingWarmList), and `anim`/`char` only
    // ever matter if _queueIfNeeded's own early-return branch fires (the key
    // is already in `this.textures` from an earlier warm call but not yet
    // `ready` — it then calls _finishChar(key, anim, ...) to build the real
    // Phaser animation config, e.g. loop=false for a one-shot swing vs.
    // loop=true for idle). Hardcoding "idle" there would have silently built
    // a LOOPING animation for what is actually a one-shot swing sheet.
    // `?? "idle"`/`char` keep buildWarmList()'s own idle-only callers (which
    // never pass these two fields) working exactly as before.
    for (const { key, url, frameWidth, frameHeight, anim, char } of fresh) {
      if (this._queueIfNeeded(key, url, frameWidth, frameHeight, pending, undefined, undefined, anim ?? "idle", char)) {
        queuedAny = true;
      }
    }
    if (!queuedAny) return;
    this._loaderBusy = true;
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      this._loaderBusy = false;
      for (const [key] of pending) {
        this.loading.delete(key);
        if (this.textures.exists(key)) this._forceGpuUpload([key]); // anim/frames aren't needed — this warms the TEXTURE only, never plays it
        else this._markFailed(key);
      }
      this._loadNext();
    });
    this.load.start();
  }

  /**
   * `list`: [{ id, char, view, key, sheetUrl, frameWidth, frameHeight,
   *   frames, frameRate, feetOf, x, y, scale, dead }] — x/y/scale already
   *   fully resolved to real screen pixels / a Phaser scale factor by the
   *   caller (BattleSpriteScene.svelte, folding in any active `override`
   *   BEFORE calling this — see that file's own resync()); this method
   *   never does unit conversion.
   * `overrideId`: the unit id (if any) currently mid-approach.
   * Creates/updates/destroys sprites to match; never blocks — a unit whose
   * texture isn't ready yet is skipped THIS call and drawn once its load
   * finishes (this method re-runs itself once the whole batch completes).
   *
   * Loading uses Phaser's OWN runtime loader (this.load.spritesheet +
   * load.start() — the same mechanism heroAnims.ts's own preloadHero() uses
   * for every other Phaser scene in this project that shows these
   * spritesheets, e.g. SpriteLab/SpriteAnim) rather than a custom
   * new Image()+addSpriteSheet() path (tried first, hung the renderer).
   * ALL newly-needed files for one syncUnits() call are queued together and
   * load.start() is called EXACTLY ONCE per call — calling it once per
   * character in a loop (an earlier version of this method) queued 5 files
   * then called start() 5 times in the same tick, and none of the loads
   * ever reached their own COMPLETE event; that was the actual cause of a
   * full-renderer hang under live testing (confirmed: `loading` stayed
   * populated forever with no error and no completion, compounding badly
   * once BattleSpriteScene.svelte's own retry-resync loop kept restarting an
   * already-stuck loader). Deliberately narrower than preloadHero() too:
   * this only ever eager-loads `idle` — a swing animation is loaded
   * separately and lazily, only for whichever ONE character is actually
   * attacking (see playSwing()) — never a character's whole set.
   */
  syncUnits(list, overrideId = null) {
    this.lastUnits = list;
    this.planPainted(list.map((u) => u.char));
    this.overrideId = overrideId;
    const seen = new Set();
    const pending = new Map(); // key -> {frames, frameRate, anim, char}, queued THIS call only
    let queuedAny = false;
    for (const u of list) {
      const key = u.key;
      // A unit id that comes back as ANOTHER character (2026-10-07): Try
      // Spells' Reset fields a new team on the same scene, ally-0 to ally-3
      // again. The sprite was made for the old character - its recolour and
      // its aura are set once, at creation - so a variant dropped into a
      // base's slot drew in its base's colours under the old hero's aura.
      // It goes, and the new character gets a sprite of its own.
      const was = this.sprites.get(u.id)?.getData("char");
      if (was !== undefined && was !== u.char) this._dropSprite(u.id);
      if (!this.ready.has(key)) {
        if (this._queueIfNeeded(key, u.sheetUrl, u.frameWidth, u.frameHeight, pending, u.frames, u.frameRate, "idle", u.char)) queuedAny = true;
        continue; // not drawable yet this call
      }
      seen.add(u.id);
      let sprite = this.sprites.get(u.id);
      if (!sprite) {
        sprite = this.add.sprite(u.x, u.y, key).setOrigin(u.originX ?? 0.5, u.feetOf);
        // An ELEMENTAL VARIANT draws its base's texture (HeroSheets.sheetsFrom)
        // and is told apart only by colour, applied per-fragment here. Attached
        // once at creation: the ramp is a property of the CHARACTER, and
        // `char` is a per-unit constant (see the note below), so it can never
        // need updating mid-fight. Everyone else keeps the default pipeline.
        const ramp = this._rampReady ? rampFor(u.char) : null;
        if (ramp) { sprite.setPipeline(RAMP_PIPELINE, ramp, true); this._ensureMask(key, u.char); }
        else if (!this._rampReady && rampFor(u.char) && !this._noRampReported.has(u.char)) {
          this._noRampReported.add(u.char);
          console.error(`[BattleSpriteScene] no recolour on this renderer - ${u.char} draws in its base's colours`);
        }
        this.sprites.set(u.id, sprite);
        // one the lich raised from an earlier wave, its column still to stand (_reviveAt): born hidden
        if (this._raising?.has(u.id)) sprite.setVisible(false);
        this._ensureAura(u.id, sprite, u.char, u.view);
        this._ensureShadow(u.id, key);
      }
      // playAnim() (heroAnims.ts, used for the swing/idle transition — see
      // playSwing()) computes ITS OWN key from this stored data, so it
      // must always match what this sprite is actually textured with.
      //
      // "view" here is always defaultViewFor(u.char, u.side) — a per-unit
      // CONSTANT (buildRenderList() in BattleSpriteScene.svelte never varies
      // it with target/facing), so re-writing it on every call is idempotent
      // and needs no guard: there is only ever one value it can hold. It's
      // read at exactly 3 places (playSwing()'s own storedView -> idleKey,
      // playDeath()'s own view resolution, and heroAnims.ts's playAnim() —
      // itself only ever called from playDeath()), and all three snapshot it
      // ONCE at their own call time into a closure variable — none of them
      // re-read it later mid-animation, so a mid-swing write here can never
      // retroactively change an already-in-flight swing's own chain-to-idle
      // target. `char` is the same story (also a per-unit constant).
      // Checked 2026-09-02 while fixing the setTexture ordering bug below,
      // per the developer's instruction to decide by what storedView uses
      // elsewhere — this is that decision, not an assumption.
      sprite.setData("char", u.char);
      sprite.setData("view", u.view);

      // spriteAnim/playKey/deathPlaying/oneShotInFlight are computed BEFORE
      // the texture is ever touched (2026-09-02 bugfix, round 2 — moved up
      // from after the old unconditional setTexture() that used to sit right
      // here). oneShotInFlight exists specifically to protect a mid-swing
      // sprite from being reset to idle (see its own "Fix:" comment a few
      // lines down) — but until this fix, that protection was computed
      // AFTER setTexture() had already run unconditionally, so the damage
      // was already done by the time oneShotInFlight would have said "leave
      // this alone". A swing whose viewOverride differs from the unit's own
      // stored default (e.g. Flena shooting a target to its own left —
      // override "nw" vs. its fixed ally default "ne") visibly snapped to
      // the wrong direction mid-animation the instant ANY resync() fired for
      // ANY reason — spriteUnits is a $derived.by in Battle.svelte that gets
      // a fresh array reference on essentially any battle-wide state change
      // (an unrelated unit's hp/death/reposition), so this routinely landed
      // squarely inside a ~1.3s swing window in a busy battle. For a right/
      // center/slightly-left target the override usually resolves to the
      // SAME view as the stored default, so the identical corruption fired
      // just as often but was invisible — snapping back to a view identical
      // to what was already showing. Diagnosed live via the real
      // slotGeom()+planAttack()/dirTo() pipeline (tsx, no browser needed —
      // see this fix's own commit message) before touching any code.
      const spriteAnim = sprite.anims;
      const playKey = spriteAnim?.currentAnim?.key;
      // `key` here is always this unit's IDLE key (this method only ever
      // eager-loads idle — see its own doc comment above) — but the sprite
      // may currently be mid-swing (playSwing() switched it to a one-shot
      // attack/spell key that ISN'T `key`, on its way to its own
      // `anims.chain(idleKey)` once it finishes). The obvious
      // `playKey !== key -> sprite.play(key)` forces it back to idle on the
      // very next call, no matter how far into the swing it is — and this
      // method is called repeatedly during an in-flight approach (several
      // times a second), so a swing routinely got cut after as little as
      // ~250ms of its own ~1300ms authored duration, every single attack
      // (2026-08-25 bugfix — this was the actual, dominant reason attack
      // animations never visibly played out, independent of the separate
      // idle loop/yoyo race fixed the same day).
      //
      // Fix: recognize "this sprite is mid one-shot" by `repeat === 0` (NOT
      // by animation NAME — a name-based check would need updating for
      // every future spell/attack sheet; `repeat` is the one property that
      // actually distinguishes a one-shot swing from a looping idle) and
      // simply don't touch it — playSwing()'s own `chain(idleKey)` already
      // handles the return once it's actually done.
      //
      // Two things override "let it finish":
      // 1. DEAD ALWAYS WINS. A dead unit must never keep visibly swinging —
      //    `u.dead`'s own tint/rotate (below) is layered on top of whatever
      //    texture/frame is currently showing, so a lingering swing under a
      //    gray, rotated dead unit would look broken. Checked FIRST, before
      //    the one-shot guard even runs.
      // 2. STUCK-SWING CEILING. If the swing sheet's load hangs (see
      //    playSwing()'s own silent-fail log) or anything else stops it from
      //    ever reaching its own animationcomplete/chain, "let it finish"
      //    would otherwise leave this unit stuck in a non-idle pose forever.
      //    `swingStartTimes` marks the first moment THIS method noticed the
      //    swing in flight (not the same instant playSwing() started it, but
      //    close enough for a safety net, not a precision timer); once real
      //    elapsed time exceeds 2x the animation's own authored `duration`,
      //    treat it as stuck and force idle anyway, logging why so a real
      //    future occurrence isn't diagnosed blind.
      // Killing blow (2026-08-30, round 2) — true only while playDeath()'s
      // own one-shot `dead` clip is actually in flight for THIS sprite (set/
      // cleared by that method itself, see BattleSpriteScene.svelte's own
      // deathRequest effect). Checked BEFORE oneShotInFlight below (a dying
      // unit's texture/animation belongs to playDeath() alone, never the
      // swing-stuck-ceiling logic, which has different — wrong — recovery
      // semantics for this case: forcing `sprite.play(key)`/idle would
      // literally "revive" the corpse mid-collapse).
      const deathPlaying = u.dead && sprite.getData("deathPlaying") === true;
      // "playDeath() owns this sprite's texture" (2026-09-02, round 4) — the
      // same protection as `deathPlaying`, but held for the WHOLE remaining
      // life of the corpse rather than only while the clip's frames are
      // advancing. `deathPlaying` is dropped by ANIMATION_COMPLETE at the
      // instant the DEATH_FADE_MS fade tween STARTS (see playDeath()), so a
      // resync landing in that ~400ms tail could still swap the final
      // collapsed frame for the unit's idle sheet mid-fade — the same bug as
      // the mid-clip case, just one level down. `deathOutcome === "animated"`
      // is set once, by playDeath()'s own go(), and never reset, so it covers
      // clip + fade + the frozen final frame after it.
      //
      // `u.dead &&` is load-bearing, not decoration: it is what makes this
      // release automatically if a unit is ever REVIVED (no such path today —
      // syncUnits()'s own dead branch calls that out as hygiene — but a
      // resurrect skill is a plausible future addition, and a permanent
      // sprite-scoped flag would otherwise freeze a revived unit on its
      // corpse texture forever). SAFE TO RELY ON: a unit id is never reused
      // for a different entity while its sprite lives — spawnNextWave() mints
      // `enemy-${enemiesSpawned + i}` off a monotonic counter (verified by
      // running all four real multi-wave dungeons: wave 2 continues at
      // enemy-2, it never restarts at enemy-0), and a sprite whose id leaves
      // the render list is destroy()ed and dropped from `this.sprites` below,
      // so a returning id always gets a brand-new sprite with no data at all
      // - as does an id that comes back as another character (Try Spells'
      // Reset, see the top of this loop).
      // Across battles the whole Phaser game is torn down: every entry point
      // (startBattle/climbTower/casualStart/enterRankedBattle) sets
      // phase = "loading" before "battle", unmounting <Battle> and with it
      // this scene.
      const deathOwnsTexture = u.dead && sprite.getData("deathOutcome") === "animated";
      const oneShotInFlight = !u.dead && playKey && playKey !== key && spriteAnim?.currentAnim?.repeat === 0 && spriteAnim?.isPlaying;

      // GATE (2026-09-02) — the texture must never change while a one-shot
      // clip this method doesn't own is in flight; that is the whole reason
      // the computation above now runs BEFORE this, not after (see the
      // comment on that block for the bug this closes).
      //
      // TWO flags, because a swing and a death are protected by completely
      // different ones and neither implies the other:
      //   - oneShotInFlight — a still-ALIVE unit mid-swing. Requires
      //     `!u.dead` by its own definition.
      //   - deathOwnsTexture (round 3 as `deathPlaying`, widened round 4) —
      //     a DEAD unit whose own `dead` clip playDeath() actually started.
      //     Because oneShotInFlight is always false once `u.dead` is true,
      //     the original gate reduced to a no-op for exactly this case and
      //     playDeath()'s texture could still be yanked back to the unit's
      //     default-view IDLE sheet by any concurrent resync() — a corpse
      //     mid-collapse suddenly standing in an idle pose. Round 4 widened
      //     the flag from `deathPlaying` (frames advancing) to
      //     `deathOutcome === "animated"` (playDeath() owns this texture,
      //     full stop), because the former is dropped the instant the fade
      //     tween starts and left the ~400ms DEATH_FADE_MS tail exposed to
      //     the identical bug. See that constant's own comment above.
      //
      // "DEAD ALWAYS WINS" is therefore now qualified, deliberately: a dead
      // unit's texture is still forced whenever playDeath() did NOT resolve
      // to a real clip (no `dead` sheet for this character, a shared load
      // already in flight, the sheet never loaded — all three resolve
      // `deathOutcome: "none"`) or hasn't run yet, which is every case where
      // leaving the live texture up would be the wrong outcome. The single
      // case it yields on is the one where something else — playDeath()
      // itself — is driving that same texture.
      if (!oneShotInFlight && !deathOwnsTexture && sprite.texture.key !== key) {
        sprite.setTexture(key).setOrigin(u.originX ?? 0.5, u.feetOf);
      }
      if (u.dead) {
        // A dead unit's texture/animation is owned by playDeath() alone (or,
        // for a character with no "dead" sheet / before playDeath() has run
        // at all, simply left on whatever frame it was already showing) —
        // this method NEVER plays/switches anything here, in either
        // direction: not idle (the "else" branch below would), and not a
        // fresh call to playDeath() (Battle.svelte's own deathRequest
        // already owns that timing, once, per beat). Just clear the swing-
        // stuck tracking so a corpse can never later be flagged "stuck
        // mid-swing" if it's somehow revived (there's no such path today,
        // this is just hygiene).
        this.swingStartTimes.delete(u.id);
      } else if (oneShotInFlight) {
        // RECORD ONLY. The ceiling itself moved to _checkStuckSwings(),
        // driven by update() — see that method for why this loop is the
        // wrong place to enforce it. The idle key travels with the record so
        // the recovery never needs a unit list.
        if (!this.swingStartTimes.has(u.id)) {
          this.swingStartTimes.set(u.id, { at: performance.now(), idleKey: key });
        }
      } else {
        this.swingStartTimes.delete(u.id);
        if (playKey !== key || !spriteAnim?.isPlaying) sprite.play(key);
      }

      sprite.setPosition(u.x, u.y);
      sprite.setScale(u.scale);
      sprite.setDepth(Math.round(u.y));
      // the rest line: a take that leaves the floor (_syncLeaps) and the shadow
      // (placeShadow) measure from it
      sprite.restX = u.x;
      sprite.restY = u.y;

      // Dead-state visual — approximates HeroArt.svelte's own CSS
      // (`.art.dead { opacity:.5; filter:grayscale(.85);
      // transform:rotate(82deg) translateY(6px); }`). NOT pixel-identical:
      // the CSS rotates around 50%/70% of the OLD img's own box, this
      // rotates around the sprite's feet-anchored origin instead (a second,
      // temporary origin swap to reproduce that exact pivot was judged not
      // worth the added complexity — flagged in the Phase 1 report).
      //
      // Killing blow (2026-08-31, round 3 — race fix) — this used to fire
      // on any `!deathPlaying`, which is ALSO true (1) in the short window
      // right after `u.dead` flips true but BEFORE deathRequest's own,
      // separate $effect has had a chance to call playDeath() at all (the
      // race a corpse "half-vanishing" was actually caused by — measured
      // live, ~25-50ms), and (2) for the ~400ms fade-out tail right after a
      // REAL clip finishes (go()'s own ANIMATION_COMPLETE handler drops
      // deathPlaying back to false the instant the fade tween starts, well
      // before alpha actually reaches 0) — a resync() landing in either
      // window would have slapped this static tint/rotate on top of a
      // sprite playDeath() already owns, undoing its own reset or fighting
      // its fade.
      //
      // Fixed by flipping who's allowed to decide "no animation is coming":
      // this fallback now applies ONLY once playDeath() itself has
      // EXPLICITLY resolved that outcome (`deathOutcome === "none"`, set at
      // every one of its own no-animation exits — see that method). Until
      // playDeath() has said so, this block does nothing and leaves the
      // sprite exactly as it is — covering both windows above, since
      // `deathOutcome` starts undefined (not "none") and only playDeath()'s
      // real animation path (which sets "animated", never back to "none")
      // or its own give-up paths can ever change that.
      // update() reads this rather than the unit list: an aura has to follow
      // its sprite every frame (a leap moves it, and so does an
      // override's own approach), and that loop has no unit to ask.
      sprite.setData("dead", !!u.dead);
      if (u.dead) {
        if (!deathPlaying && sprite.getData("deathOutcome") === "none") {
          sprite.setAlpha(0.5);
          sprite.setTint(0xa0a0a0);
          sprite.setRotation((82 * Math.PI) / 180);
        }
      } else {
        sprite.setAlpha(1);
        sprite.clearTint();
        sprite.setRotation(0);
      }
    }
    if (queuedAny) {
      // ONE completion listener for the whole batch, ONE start() call — see
      // this method's own doc comment above for why that must never be
      // per-character. `_loaderBusy` (2026-08-29) marks this batch so
      // warmChars() can never start a second, concurrent one — see that
      // method's own doc comment for why — and is cleared + its own queued
      // warm request (if any) flushed the instant this batch actually
      // finishes, same as playSwing()'s own load below.
      this._loaderBusy = true;
      this.load.once(Phaser.Loader.Events.COMPLETE, () => {
        this._loaderBusy = false;
        for (const [key, meta] of pending) this._finishChar(key, meta.anim, meta.char, meta.frames, meta.frameRate);
        this.syncUnits(this.lastUnits, this.overrideId); // draw whatever just became ready
        this._loadNext();
      });
      this.load.start();
      // the effect layer's files download beside wave 1's sheets, behind them (_prefetchEffects) -
      // not in a live fight, whose cover does not wait for them: there they would only slow the fighters
      if (!this._coverSkipsEffects) this._prefetchEffects();
    }
    // remove sprites for any unit no longer in the
    // list (died-and-cleared, wave ended, or its heroId lost sheet coverage)
    for (const id of [...this.sprites.keys()]) {
      if (!seen.has(id) && !list.some((u) => u.id === id)) this._dropSprite(id);
    }
    // Last thing in the pass, so it sees the final state of `this.ready`.
    // Covers BOTH exits described on notifyWhenDrawn(): the synchronous
    // everything-was-cached case (this call), and the queued case (the
    // COMPLETE handler above re-enters syncUnits, which lands here again).
    this._maybeNotifyDrawn(list);
    this._reportHitBoxes(list);
  }

  /**
   * Where each fighter in `list` can be pressed (combat/hitShape.ts), handed to whoever set
   * `setHitBoxListener` - Battle.svelte lays its click targets from it. Every unit whose idle sheet
   * is on the GPU gets one, the dead included: whether a corpse may be pressed is the battle's call
   * (none may), and a unit raised again needs its box back without waiting for a load. Reported
   * only when something changed, so a resync that moved nothing costs a string compare.
   */
  setHitBoxListener(fn) {
    this._hitBoxListener = fn;
    this._hitBoxSig = null;
    if (this.lastUnits) this._reportHitBoxes(this.lastUnits);
  }

  _reportHitBoxes(list) {
    if (!this._hitBoxListener) return;
    const out = {};
    for (const u of list) {
      if (!this.ready.has(u.key)) continue;
      const shape = this.hitShapeFor(u.key, u.frames, u.sheetUrl);
      if (!shape) continue;
      // a raised one still hidden under its column (_showRaised) is reported, but not to be pressed
      out[u.id] = this.sprites.get(u.id)?.visible === false ? { ...hitBoxOf(u, shape), hidden: true } : hitBoxOf(u, shape);
    }
    const sig = JSON.stringify(out);
    if (sig === this._hitBoxSig) return;
    this._hitBoxSig = sig;
    this._hitBoxListener(out);
  }

  /**
   * The union of an idle sheet's silhouettes (hitShape.ts silhouetteOf), read ONCE per sheet from
   * its source image drawn down to a small grid. Null while the texture is not there, or where the
   * browser will not read pixels back - the fighter then keeps its old box rather than none.
   *
   * Once per sheet for the PAGE, not per battle (`url`, the sheet's versioned URL: the bytes it
   * names never change): every battle is a new scene, and drawing a 3400 px sheet down on the CPU
   * cost every battle's start ~160 ms on a PC and ~1.5 s on a phone profile (2026-11-02).
   */
  hitShapeFor(key, frames, url) {
    if (!this._hitShapes) this._hitShapes = new Map();
    if (this._hitShapes.has(key)) return this._hitShapes.get(key);
    const pageKey = url ? `${url}|${frames}` : null;
    if (pageKey && PAGE_HIT_SHAPES.has(pageKey)) {
      const known = PAGE_HIT_SHAPES.get(pageKey);
      this._hitShapes.set(key, known);
      return known;
    }
    if (!this.textures?.exists(key)) return null;
    let shape = null;
    try {
      const tex = this.textures.get(key);
      const src = tex.source?.[0];
      const f0 = tex.get(0);
      const fw = f0.cutWidth || f0.width, fh = f0.cutHeight || f0.height;
      // taken from the decoded sheet as it loaded (phaserBitmaps.ts), else drawn from the texture's picture now
      const kept = hitSampleOf(this.game, key);
      let sample = kept && kept.frameW === fw && kept.frameH === fh ? kept : null;
      if (!sample) {
        const img = tex.getSourceImage();
        // a let-go sheet's <img> still on its way: no shape yet, and none remembered - asked again next pass
        if (typeof HTMLImageElement !== "undefined" && img instanceof HTMLImageElement && !img.complete) return null;
        sample = hitSample(img, fw, fh, src?.width ?? img.width, src?.height ?? img.height);
      }
      const { canvas, cols, rows } = sample;
      const n = Math.min(frames || cols * rows, cols * rows);
      const data = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height).data;
      shape = silhouetteOf(data, canvas.width, cols, n);
    } catch (err) {
      console.warn(`[BattleSpriteScene] no silhouette for "${key}" - its fighter keeps its box`, err);
      shape = null;
    }
    this._hitShapes.set(key, shape);
    if (pageKey && shape) PAGE_HIT_SHAPES.set(pageKey, shape);
    return shape;
  }

  /**
   * FAST PATH (2026-08-25 syncUnits-100x/s bugfix): reposition ONLY unit
   * `id`'s sprite — position/scale/depth ONLY, no texture swap, no
   * anim-state guard, no dead-visual. This is what
   * BattleSpriteScene.svelte's own resync() calls on every in-flight
   * approach-movement tick (up to ~100/s, measured live) INSTEAD of the
   * full syncUnits() over all units — see syncUnits()'s own doc comment on
   * the oneShotInFlight guard for why running that logic at that frequency
   * was the actual cause of both the "resets" (frame regressing with
   * `forward:true`) and false "swing stuck" warnings this fixes: a moving-
   * but-not-attacking unit's position changing has ZERO relationship to
   * what texture/animation ANY unit (including itself) should be showing,
   * and this method now genuinely cannot touch any of that.
   *
   * Deliberately a plain no-op (never a fallback into syncUnits()) if the
   * sprite doesn't exist yet — BattleSpriteScene.svelte's own caller
   * (fastPositionUpdate) already checks its own render-list cache first and
   * falls back to a full resync() itself whenever it has nothing cached for
   * this id, so by the time this method is ever reached the sprite is
   * expected to already exist. Silently creating one here with no real
   * texture/frame data would be the wrong failure mode.
   */
  updateOverridePosition(id, x, y, scale) {
    const sprite = this.sprites.get(id);
    if (!sprite) return;
    sprite.setPosition(x, y);
    sprite.setScale(scale);
    sprite.setDepth(Math.round(y));
    // see syncUnits()'s own comment on restX/restY
    sprite.restX = x;
    sprite.restY = y;
    // a take that leaves the floor keeps its height over the walk-up's position (_leapAt)
    this._leapAt(id);
  }

  /**
   * Per-frame. NO IDLE BOB (2026-10-09, the developer: "the monsters levitate
   * on the spot, rising off the ground and sinking again - they stand on the
   * ground, a gentle idle movement only within the animation"): an enemy's
   * sprite used to ride a 4 px sine over its rest line (2.4 s, since
   * fc7f275), a copy of the DOM's old CSS bob. Harmless while nothing marked
   * the ground; from b70c813 every figure casts a shadow that stays ON the
   * ground (groundShadow.ts placeShadow), and the gap opening and closing
   * between the feet and the shadow read as levitation - recorded on auto in
   * every official dungeon: every enemy 0..-4 px off its rest line while idle
   * (tools/battle_positions). A figure now stands on its rest line; only its
   * own idle take moves it, and a take that leaves the floor (_syncLeaps).
   */
  update() {
    this._syncKillcam();
    this._syncLeaps();
    this._syncCorpses();
    this._syncAuras();
    this._syncShadows();
    this._flushSpellHits();
    // the stars over every fighter shown stunned (spellFx.ts syncStuns)
    if (this._fx) this._fx.syncStuns(this._spellOn ? this.lastUnits : [], (id) => this._slot(id), performance.now());
    const now = performance.now();
    if (now - this._lastStuckCheck >= STUCK_CHECK_INTERVAL_MS) {
      this._lastStuckCheck = now;
      this._checkStuckSwings(now);
    }
  }

  /**
   * Put every aura where its fighter is, and advance the one clock they share.
   *
   * Done here, over the auras, rather than at each place a sprite is moved —
   * and there are three of those, plus a leap. A quad that is re-placed
   * from the sprite it belongs to, every frame, cannot drift out of step with
   * it whatever moved it; one updated at the move sites would need a fourth
   * edit the next time somebody adds a way to move a fighter.
   *
   * DEPTH. Sprites are depth-sorted by their feet (`Math.round(u.y)`), so the
   * two passes sit a tenth either side of their own fighter. Fractional on
   * purpose: +/-1 would collide with a fighter standing one pixel further up
   * the field and let their aura swap sides with them.
   */
  _syncAuras() {
    if (!this.auras.size) return;
    const pipe = this.renderer?.pipelines?.get(AURA_PIPELINE);
    if (pipe) pipe.auraTime = this.time.now / 1000;

    const dt = Math.min(0.1, (this.game?.loop?.delta ?? 16) / 1000);

    // HIT CUES ARE HELD A FRAME so the size of the batch is known before any
    // of them is given a strength. A beat's worth of survivors arrives as one
    // synchronous loop from BattleSpriteScene.svelte, one playSwing(id,"hit")
    // per target, and the first of them cannot see how many follow. Deferring
    // to here costs a frame nobody can see and makes the damping exact.
    //
    // 1/sqrt(n): four auras flashing at once now ADD (the separated blend, see
    // auraPipeline) instead of cancelling, so an AoE beat would otherwise be
    // four times the light of a single hit. The square root leaves one hit at
    // full strength and takes a four-target beat to half each, which is about
    // where the total stops climbing.
    if (this._pendingAuraHits.length) {
      const scale = 1 / Math.sqrt(this._pendingAuraHits.length);
      for (const id of this._pendingAuraHits) this._auraCue(id, "hit", scale);
      this._pendingAuraHits.length = 0;
    }
    for (const [id, quads] of this.auras) {
      const sprite = this.sprites.get(id);
      if (!sprite) continue;
      // The quad is centred on the figure's middle; the sprite's own origin is
      // its FEET, so half a body height up the screen from there.
      const bodyH = sprite.displayHeight * (charFracOf(sprite.getData("char"), sprite.getData("view")) || 1);
      const dead = sprite.getData("dead");

      // ---- the reaction, one figure's worth ------------------------------
      const fx = this.auraFx.get(id);
      if (fx) {
        if (fx.dying > 0) {
          // Fades with the BODY, on the same budget the sprite's own fade
          // tween uses, instead of vanishing on the frame the unit died.
          fx.dying = Math.max(0, fx.dying - dt / (DEATH_FADE_MS / 1000));
          fx.pulse = fx.dying;
          fx.flash = 0;
          fx.rate = fx.dying;        // the streaks slow to a stop with it
        } else if (fx.cue) {
          const c = fx.cue;
          c.t += dt;
          // rise to the peak, then fall back to rest
          const up = c.t < c.rise ? c.t / c.rise : 1;
          const down = c.t <= c.rise ? 1 : Math.max(0, 1 - (c.t - c.rise) / c.fall);
          const k = up * down;
          fx.pulse = 1 + (c.peak - 1) * k;
          fx.flash = c.flash * k;
          fx.rate = 1 + (c.rate - 1) * k;
          if (c.t >= c.rise + c.fall) { fx.cue = null; fx.pulse = 1; fx.flash = 0; fx.rate = 1; }
        }
        // its own clock, advanced at its own rate — see _newAuraFx()
        fx.t += dt * fx.rate;
      }
      // THE SHAPE FOLLOWS THE CLIP. A corpse and a stance are different
      // silhouettes, and the sheet the sprite is textured with right now is
      // the one that knows its own. Null until the sidecar has arrived, and
      // then this figure draws NO aura — there is no second shape to fall back
      // to, which is what let the measured width curve be deleted.
      const aspect = bodyAspectOf(artIdOf(sprite.getData("char"))) ?? undefined;
      const texKey = sprite.texture?.key ?? "";
      const baked = auraShapeForSheet(texKey);
      const shapeKey = baked ? auraShapeTextureKey(texKey) : null;
      const field = shapeKey && this.textures.exists(shapeKey) ? shapeKey : null;
      const fit = field ? auraShapeFit(texKey, sprite.getData("char"), sprite.getData("view")) : null;
      const box = fit ? this._auraBox(sprite, fit) : null;
      const rect = fit ? this._auraShapeRect(sprite, baked, field, fit) : null;
      // Re-sized every frame, not only at creation: `u.scale` is per unit and
      // the override moves a fighter forward at a different one.
      for (const q of quads) {
        // No box means no shape sheet, and the shader multiplies the streaks
        // away without one — so the quad simply stays the 1x1 it was built as
        // and draws nothing. Not hidden: `visible` belongs to the death fade
        // below, and overloading it with "has a shape yet" made a figure's
        // aura vanish for reasons that had nothing to do with dying.
        if (box) { q.setPosition(sprite.x + box.cx, sprite.y - box.cy); q.setDisplaySize(box.w, box.h); }
        q.setVisible(sprite.visible && (!dead || (fx ? fx.dying > 0 : false)));
        q.setDepth(sprite.depth + (q.auraFront ? 0.1 : -0.1));
        // A corpse is not buffed — but it stops being buffed by FADING, which
        // is what fx.dying does. Hidden only once that has finished, or a unit
        // that was already dead when it appeared (a resync) would flash on.
        q.setAlpha(sprite.alpha);
        // Written EVERY frame, not handed over once: setPipeline copies the
        // data it is given, so an object passed at creation is a dead copy and
        // the reaction never reaches the shader. See makeAuraQuads. The shape
        // has to be written every frame anyway — its rectangle is the frame
        // the sprite is showing, which changes thirty times a second.
        if (fx) q.pipelineData.fx = fx;
        q.pipelineData.box = box;
        q.pipelineData.bodyH = bodyH;
        q.pipelineData.aspect = aspect ?? undefined;
        q.pipelineData.field = field;
        q.pipelineData.rect = rect;
      }
    }
  }

  /**
   * STUCK-SWING CEILING. If a swing sheet's load hangs (see playSwing()'s own
   * silent-fail log) or anything else stops the clip reaching its
   * animationcomplete/chain, "let it finish" (syncUnits()'s own guard) would
   * leave that unit frozen in a non-idle pose. Past 2x the animation's own
   * authored duration, force idle and log why.
   *
   * WHY IT LIVES HERE AND NOT IN syncUnits(). It used to be inline in that
   * method's own `oneShotInFlight` branch, which made it reachable only when
   * syncUnits() runs — and syncUnits() runs on battle-state change, not on a
   * clock. Two windows where that is exactly wrong:
   *   - during an in-flight approach the client calls fastPositionUpdate()
   *     (~100/s, measured) INSTEAD of syncUnits(), and that method
   *     deliberately touches no animation state at all;
   *   - once a battle goes quiet, nothing changes, so syncUnits() may simply
   *     never run again — the "stuck forever" case the ceiling exists for is
   *     precisely the one where the check itself never fires.
   * update() is Phaser's own per-frame hook: it runs regardless of which sync
   * path is active and regardless of whether the battle is doing anything.
   *
   * Everything here is derived from the SPRITE, never from a unit list — a
   * cached list could be stale by the time this runs, and the ceiling must
   * not depend on the same state changes it exists to survive the absence of.
   */
  _checkStuckSwings(now) {
    for (const [id, rec] of this.swingStartTimes) {
      const sprite = this.sprites.get(id);
      // sprite gone (unit left the render list and was destroyed) — nothing
      // to recover, just drop the record
      if (!sprite) { this.swingStartTimes.delete(id); continue; }
      // playDeath() owns this texture — forcing idle would literally revive
      // a corpse mid-collapse. Same flag syncUnits()'s own gate checks; see
      // `deathOwnsTexture` there for the full reasoning.
      if (sprite.getData("deathOutcome") === "animated") { this.swingStartTimes.delete(id); continue; }
      const anims = sprite.anims;
      const cur = anims?.currentAnim;
      const stillSwinging = !!cur && cur.repeat === 0 && !!anims.isPlaying && cur.key !== rec.idleKey;
      // finished (or chained back to idle) on its own — the normal path
      if (!stillSwinging) { this.swingStartTimes.delete(id); continue; }
      const ceilingMs = (cur.duration || 3000) * 2;
      if (now - rec.at > ceilingMs) {
        console.warn(
          `[BattleSpriteScene] swing animation stuck — "${cur.key}" on unit ${id} ran past ` +
          `2x its own duration (${Math.round(ceilingMs)}ms) with no animationcomplete; forcing idle.`,
        );
        this.swingStartTimes.delete(id);
        sprite.play(rec.idleKey);
      }
      // else: still within the generous ceiling — leave it alone, let
      // playSwing()'s own chain(idleKey) return it to idle normally.
    }
  }

  /**
   * Play a one-shot swing animation on unit `id`, then chain back to idle —
   * the developer's explicit spec (sprite.play(swingAnim) on arrival,
   * anims.chain(idle) once it completes, via playAnim() from heroAnims.ts).
   * Lazily loads the swing animation the FIRST time any unit actually needs
   * it (never eager — see this file's own header comment).
   *
   * `anim` is a PREFERRED name — if this character has no such sheet (e.g.
   * Flena has no "attack", only "spell1/2/3"), this falls back to
   * "spell1" once before giving up; a character with neither (specOf()
   * undefined for both) silently no-ops and stays idle, rather than
   * inventing an animation this project's own character pipeline never
   * built. Battle.svelte's own call site always requests "attack" and
   * relies on this fallback, so it doesn't need to know per-character which
   * sheets exist.
   *
   * COARSE FACING — `viewOverride` (Battle.svelte's own swingRequest.view,
   * set only for a DIRECTIONAL character) picks which of that character's
   * independently-rendered atlases the SWING plays, so a ranged attacker can
   * genuinely face its target instead of being mirrored. It deliberately does
   * NOT touch `idleKey`: the chain-back has to stay on the unit's own STORED
   * view, because that's the only idle sheet guaranteed to be loaded (every
   * on-screen unit's idle is eager, but only for its default view) — chaining
   * into a never-loaded sheet would leave the unit frozen on its last swing
   * frame instead of returning to idle.
   *
   * `onStart` (2026-10-09) is called ONCE, when the take really starts - at
   * once when its sheet is ready, after the load when it is not - or at once
   * when there is no take to play (no sprite, no sheet, a sheet that failed).
   * Battle.svelte times the cast's hits from it: a monster's first cast of a
   * spell asked for a sheet still loading, the take started late (or never,
   * when another load already had the sheet in flight) and the hits landed on
   * the beat's own clock - a blow with no animation. A take that has not
   * started within TAKE_WAIT_MS is given up: `onStart` then, and it never
   * plays after its hits.
   */
  playSwing(id, anim, speed = 1, flipX = false, viewOverride = null, auraCue = true, onStart = null) {
    let started = false, gaveUp = false;
    const start = () => { if (!started) { started = true; onStart?.(); } };
    const sprite = this.sprites.get(id);
    if (!sprite) { start(); return; }
    // a raised one still hidden under its black column (_reviveAt) shows the moment it acts or is struck
    if (sprite.visible === false) this._showRaised(sprite, true);
    // The aura reacts from HERE rather than from the request effects, so it
    // covers every caller — Battle.svelte's swingRequest and hitRequest both
    // arrive through this one method, and so does anything added later.
    // "hit" is the target's reaction; anything else is the attacker's own
    // swing. Hits are queued rather than cued, so a whole AoE beat can be
    // damped together (see _syncAuras).
    // `auraCue` false: a battle cry's take, which leaves the aura at rest (spellLooks.ts BATTLE_CRIES)
    if (anim === "hit") this._pendingAuraHits.push(id);
    else if (auraCue) this._auraCue(id, "cast");
    const char = sprite.getData("char");
    const storedView = sprite.getData("view") ?? null;
    const view = viewOverride ?? storedView; // swing sheet only — see above
    // what this swing is drawn as, for an effect placed on it (_bowAt)
    SWING_DRAWN.set(sprite, { view, flip: !!flipX, anim });
    if (!char) { start(); return; }
    let resolvedAnim = anim;
    let spec = specOf(char, resolvedAnim);
    if (!spec && resolvedAnim !== "spell1") { resolvedAnim = "spell1"; spec = specOf(char, resolvedAnim); }
    anim = resolvedAnim;
    if (!spec) { start(); return; } // no swing animation available for this character — stay idle
    const key = sheetKey(char, anim, view);
    const idleKey = sheetKey(char, "idle", storedView);
    const go = () => {
      if (gaveUp) return; // its hits have landed without it - a take after them is worse than none
      // Direct sprite.play() rather than heroAnims' playAnim(): that helper
      // always re-derives the key from sprite.getData("view"), which is the
      // STORED view — it can't see `viewOverride`. `key` above already
      // resolves the right atlas for both cases (with no override it is
      // byte-identical to what playAnim would have computed).
      sprite.play(key, false);
      // THE TAKE COUNTS FROM ITS OWN START (2026-10-11): the animation's first update takes the whole frame's delta,
      // and a take whose sheet just came off the loader starts in the middle of a long frame - the time before
      // play() was counted into it too. Recorded in Try Spells on every first cast of a battle: the sheet ready
      // 263 ms into the frame, Hanca's take at f41 when the beat's clock (started at play()) said f29 - her ball
      // left 12 frames past her barrel's thrust. The part of the frame before play() is taken off its clock.
      startOwnClock(sprite.anims, this.game?.loop?.now, performance.now(), speed);
      // a take whose height is added in the scene (spellLooks.ts LEAP_LIFT): update() lifts it over its rest line
      if (LEAP_LIFT[`${artIdOf(char)}:${anim}`]) this._leaps.set(id, { key, art: artIdOf(char), anim });
      // RANGED FACING — mirror only for the swing itself (Battle.svelte's
      // own comment on characterFacing.ts's RANGED_NO_FLIP has the full "why";
      // this scene just applies whatever boolean it's handed). Set BEFORE
      // the swing plays, cleared back to `false` at the exact same edge the
      // timeScale reset already uses (the swing's own ANIMATION_COMPLETE —
      // i.e. right as it hands off to the chained idle), so a unit is never
      // left mirrored once it's back to idle, per the developer's own "flipX
      // = false na chain do idle" instruction.
      sprite.setFlipX(flipX);
      // Battle speed 1x/2x/3x speeds the CLIP itself up (rule 5c: speed
      // knobs multiply — anims.timeScale, never an absolute fps override),
      // matching Battle.svelte's own paced() hold so the walk-back always
      // starts right as the sped-up swing finishes. Reset to 1 when the
      // swing completes so the chained idle loops at its own natural rate.
      if (sprite.anims) {
        sprite.anims.timeScale = Math.max(1, speed);
        sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
          if (sprite.anims) sprite.anims.timeScale = 1;
          sprite.setFlipX(false);
        });
      } else {
        sprite.setFlipX(false); // no anims controller — nothing will fire ANIMATION_COMPLETE, so this can't get stuck mirrored
      }
      // Phaser's own "play this once current finishes" queue — the
      // developer's literal instruction. idleKey is already loaded (every
      // on-screen unit's idle is eager) so this never needs its own wait.
      sprite.anims?.chain(idleKey);
      start();
    };
    if (this.ready.has(key)) { this._ensureMask(key, char); go(); return; }
    if (this.textures.exists(key)) { this._finishChar(key, anim, char, framesOf(char, anim, view), fpsOf(char, anim, view)); this._ensureMask(key, char); go(); return; }
    if (this.failed.has(key)) { start(); return; } // never arrived earlier this battle — the unit stays in idle
    setTimeout(() => { if (!started) { gaveUp = true; start(); } }, TAKE_WAIT_MS);
    if (this.loading.has(key)) {
      // Already on its way - a warm-up (warmChars) or another unit's swing. Its
      // COMPLETE plays only ITS caller's take, so this one used to be dropped,
      // the unit standing idle through its own blow; it waits for the sheet now.
      const wait = () => {
        if (started) return;
        if (this.ready.has(key)) { this._ensureMask(key, char); go(); return; }
        if (this.textures.exists(key)) { this._finishChar(key, anim, char, framesOf(char, anim, view), fpsOf(char, anim, view)); this._ensureMask(key, char); go(); return; }
        if (this.failed.has(key)) { start(); return; }
        setTimeout(wait, 50);
      };
      setTimeout(wait, 50);
      return;
    }
    this.loading.add(key);
    const url = sheetUrl(char, anim, view);
    let settled = false;
    this._queueSheetWithSidecars(key, url, spec.frameWidth, spec.frameHeight, char);
    this._loaderBusy = true; // see syncUnits()'s own comment on this flag
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      this._loaderBusy = false;
      settled = true;
      this._finishChar(key, anim, char, framesOf(char, anim, view), fpsOf(char, anim, view));
      if (this.ready.has(key)) go();
      else start();
      this._loadNext();
    });
    this.load.start();
    // Silent-fail guard: `load.once(COMPLETE)` only fires once the loader's
    // WHOLE current batch finishes — if this specific file's request hangs
    // or errors in a way that never reaches that event, this callback
    // simply never runs, and the unit is silently left standing in idle
    // forever with no visible sign an attack was ever requested. Log it so
    // that failure mode isn't diagnosed blind next time.
    setTimeout(() => {
      if (!settled) {
        console.warn(
          `[BattleSpriteScene] swing animation never finished loading — "${anim}" for "${char}" ` +
          `(unit=${id}, key=${key}, url=${url}) did not fire load COMPLETE within 5s; staying in idle.`,
        );
      }
    }, 5000);
  }

  /**
   * Killing blow (2026-08-30, round 2) — play the `dead` clip ONCE on unit
   * `id`, then fade its alpha out over DEATH_FADE_MS — NEVER chained back to
   * idle (playSwing()'s own `anims.chain(idleKey)` would visibly "revive" a
   * corpse; this is the one place that's deliberately different). Battle.
   * svelte fires this from the SAME strike moment as playSwing("hit",...)
   * (via hitRequest) for a SURVIVING target — this is the parallel path for
   * one that doesn't survive.
   *
   * `sprite.setData("deathPlaying", true)` (cleared once the clip's own
   * ANIMATION_COMPLETE fires) is what tells syncUnits() (above) to skip its
   * own static dead-tint/rotate treatment for as long as the animated clip
   * is in flight, so the two never fight over the same sprite frame to
   * frame — see that method's own killing-blow comments. The explicit
   * alpha/tint/rotation reset right here (not left to "whatever the next
   * syncUnits() call happens to do") makes this correct regardless of
   * effect-flush ordering between Battle.svelte's own spriteUnits-driven
   * resync() and this deathRequest-driven call within the same tick.
   *
   * "deathOutcome" (2026-08-31, round 3 — race fix) — THIS method is now the
   * only thing allowed to unlock syncUnits()'s static fallback, by setting
   * `sprite.setData("deathOutcome", "none")`. Until one of the branches
   * below explicitly does that, syncUnits() leaves the sprite exactly as it
   * is (see that method's own comment) — which is what closes the race: the
   * fallback used to apply the instant `u.dead` went true, even in the brief
   * window before this method had even been CALLED yet (deathRequest fires
   * from a separate, slightly-later Svelte effect). Every exit that does NOT
   * lead to a real animation must resolve to "none" — miss one and a corpse
   * is left in its last live pose forever instead of looking dead:
   *   - no "dead" sheet at all → resolved immediately, below.
   *   - a load already in flight from ANOTHER unit's identical (char,view)
   *     call this tick → this call's own `go()` never gets scheduled (the
   *     shared load's COMPLETE only re-invokes the FIRST caller's closure),
   *     so THIS unit falls back to the static pose too — same outcome it
   *     would've gotten pre-fix, just now explicit instead of accidental.
   *   - the sheet never finishes loading within 5s → resolved in the
   *     existing silent-fail timeout below, which used to only console.warn.
   * The real-animation path (`go()`) sets "animated" and never sets "none"
   * again for this sprite — deathPlaying (already true while it plays) and
   * then the fade-out tween own the visual from there.
   */
  playDeath(id, speed = 1) {
    const sprite = this.sprites.get(id);
    if (!sprite) return;
    this._auraCue(id, "die");
    const char = sprite.getData("char");
    const view = sprite.getData("view") ?? null;
    if (!char) return;
    const spec = specOf(char, "dead");
    if (!spec) {
      sprite.setData("deathOutcome", "none"); // no dead sheet — syncUnits()'s static dead-visual is the (only) fallback
      return;
    }
    const key = sheetKey(char, "dead", view);
    const go = () => {
      sprite.setData("deathPlaying", true);
      sprite.setData("deathOutcome", "animated");
      sprite.setAlpha(1);
      sprite.clearTint();
      sprite.setRotation(0);
      playAnim(sprite, "dead");
      if (sprite.anims) {
        sprite.anims.timeScale = Math.max(1, speed);
        sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
          sprite.setData("deathPlaying", false);
          if (sprite.anims) sprite.anims.timeScale = 1;
          // Phaser already holds a completed, non-looping (repeat:0) clip's
          // final frame on its own — nothing else to do to "freeze" it.
          // Fade out over the SAME budget Battle.svelte's own deathClipMs()
          // already reserved for this (DEATH_FADE_MS) — paced by `speed`,
          // same "duration / Math.max(1, speed)" formula fireProjectile()
          // already uses. If the sprite is destroyed (corpse finally
          // removed from the render list) while this is still running,
          // Phaser's own tween manager cleans it up on its own — same as
          // every other tween in this file, none of which guard against
          // their target being destroyed mid-flight either.
          this.tweens.add({ targets: sprite, alpha: 0, duration: DEATH_FADE_MS / Math.max(1, speed) });
        });
      } else {
        sprite.setData("deathPlaying", false);
      }
      // NEVER anims.chain(idleKey) here — see this method's own header.
    };
    if (this.ready.has(key)) { this._ensureMask(key, char); go(); return; }
    if (this.textures.exists(key)) { this._finishChar(key, "dead", char, framesOf(char, "dead", view), fpsOf(char, "dead", view)); this._ensureMask(key, char); go(); return; }
    if (this.failed.has(key)) {
      sprite.setData("deathOutcome", "none"); // the clip never arrived earlier this battle — static dead-visual
      return;
    }
    if (this.loading.has(key)) {
      // Already on its way from an earlier call this same tick (another unit
      // of the identical char/view) — its COMPLETE handler only calls THAT
      // caller's own go(), never this one's, so this sprite would otherwise
      // sit with deathOutcome unresolved forever. Same degraded outcome this
      // case already had before this fix (static pose, no clip) — just an
      // explicit resolution instead of an implicit one.
      sprite.setData("deathOutcome", "none");
      return;
    }
    this.loading.add(key);
    const url = sheetUrl(char, "dead", view);
    let settled = false;
    this._queueSheetWithSidecars(key, url, spec.frameWidth, spec.frameHeight, char);
    this._loaderBusy = true; // see syncUnits()'s own comment on this flag
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      this._loaderBusy = false;
      settled = true;
      this._finishChar(key, "dead", char, framesOf(char, "dead", view), fpsOf(char, "dead", view));
      if (this.ready.has(key)) go();
      else sprite.setData("deathOutcome", "none");
      this._loadNext();
    });
    this.load.start();
    // Silent-fail guard — same reasoning as playSwing()'s own, but now with a
    // real corrective action (previously just the console.warn): give up
    // cleanly and unlock syncUnits()'s static dead-visual (the correct
    // degraded state if this file genuinely never loads) instead of leaving
    // deathOutcome unresolved — the fallback would otherwise never apply and
    // the corpse would stay in its last live pose forever.
    setTimeout(() => {
      if (!settled) {
        console.warn(
          `[BattleSpriteScene] dead animation never finished loading — "dead" for "${char}" ` +
          `(unit=${id}, key=${key}, url=${url}) did not fire load COMPLETE within 5s; using the static dead-visual instead.`,
        );
        sprite.setData("deathOutcome", "none");
      }
    }, 5000);
  }

  /**
   * KILLING BLOW HOOK (2026-08-31, infrastructure only) — Battle.svelte's
   * killingBlowRequest, fired once per battle-ending beat via
   * BattleSpriteScene.svelte's own $effect. `req` is
   * `{attackerId, skillId, victimIds, outcome, seq}` — see that file's own
   * KillingBlowRequest doc comment for the full shape.
   *
   * EMPTY on purpose — this is the ONE function to fill with a real
   * cinematic later; nothing else in this file (or the request/$effect
   * plumbing that calls it) needs to change for that. It held a 300 ms black
   * camera flash, a stand-in nobody had asked for, removed 2026-10-03 with the
   * other purely decorative stand-ins. The
   * hold before the killing blow (KILLING_BLOW_HOLD_MS) is unaffected.
   */
  playKillingBlowPlaceholder(_req) {}

  // ── THE KILLCAM (2026-10-09, look "B - hit-stop") ─────────────────────
  //
  // Battle.svelte decides WHEN (combat/killcam.ts killcamFor: the last kill
  // of a wave or of the battle, once). This draws it: the scene's clock
  // stopped and eased back (warpAt, read every frame from the same
  // `startedAt` the Svelte side reads it from, so the clips and tweens here
  // and the walk there stay on one clock), the victim flashing white and a
  // ring going out from it. Nothing moves the camera or the stage.

  /**
   * Start a killcam: `{victimIds, attackerId, seq, live}`. `live` is
   * Battle.svelte's own object: `live.startedAt` is the moment the look
   * begins, on both sides, and `live.pace` its speed. It begins when the blow
   * LANDS on a victim (_landAt - a melee blow lands the frame it strikes, an
   * arrow or a spell's shot when it arrives): this scene writes that moment.
   * Until then it is Infinity, and if nothing lands Battle.svelte starts it.
   */
  killcam(req) {
    if (!req?.live) return;
    this._killcam = { req, begun: false };
    // the blow has landed already: since 2026-10-12 Battle.svelte asks for the killcam with the hit, and a shot's
    // hit waits for the shot to land (fireProjectile's onLand) - waiting here for a landing still to come stalled
    // a ranged kill's look until Battle's own fallback, KILLCAM_LAND_WAIT_MS later
    this._killcamLanded();
  }

  /** The blow is on the victim: the look starts now (once). */
  _killcamLanded() {
    const live = this._killcam?.req.live;
    if (live && !Number.isFinite(live.startedAt)) live.startedAt = performance.now();
  }

  /** Per frame: the scene's clock follows the killcam's curve, and goes back to 1 after it. */
  _syncKillcam() {
    const k = this._killcam;
    if (!k) return;
    const live = k.req.live;
    if (!k.begun && Number.isFinite(live.startedAt)) {
      k.begun = true;
      for (const id of k.req.victimIds ?? []) {
        const sprite = this.sprites.get(id);
        if (sprite) this._killFlash(sprite, live.pace);
      }
    }
    const t = (performance.now() - live.startedAt) * live.pace;
    const done = t >= KILLCAM_MS;
    const w = done ? 1 : warpAt(t);
    if (this.anims) this.anims.globalTimeScale = w;
    if (this.tweens) this.tweens.timeScale = w;
    if (this.time) this.time.timeScale = w;
    for (const f of this._kcFlashes ?? []) {
      // the flash is a silhouette of its sprite: it keeps its frame and place
      const sp = f.of;
      if (!sp.active || !f.img.active) continue;
      f.img.setTexture(sp.texture.key, sp.frame.name).setPosition(sp.x, sp.y)
        .setScale(sp.scaleX, sp.scaleY).setFlipX(sp.flipX).setOrigin(sp.originX, sp.originY).setRotation(sp.rotation);
    }
    if (this._kcFlashes) this._kcFlashes = this._kcFlashes.filter((f) => f.img.active);
    if (done) this._killcam = null;
  }

  /** A soft ring, drawn once. */
  _killcamRing() {
    if (this.textures.exists("kc_ring")) return;
    const g = this.make.graphics({ x: 0, y: 0, add: false });
    for (let i = 0; i < 10; i++) { g.lineStyle(14 - i, 0xffffff, 0.05 + i * 0.07); g.strokeCircle(128, 128, 104); }
    g.generateTexture("kc_ring", 256, 256);
    g.destroy();
  }

  /** The victim flashes white through the hit-stop, and a ring goes out from it. */
  _killFlash(sprite, sp) {
    this._killcamRing();
    const img = this.add.sprite(sprite.x, sprite.y, sprite.texture.key, sprite.frame.name)
      .setOrigin(sprite.originX, sprite.originY).setScale(sprite.scaleX, sprite.scaleY).setFlipX(sprite.flipX)
      .setDepth(sprite.depth + 0.5).setTintFill(0xffffff).setAlpha(0.95);
    (this._kcFlashes ??= []).push({ img, of: sprite });
    // held through the hit-stop (the tween clock is stopped), gone as time thaws
    this.tweens.add({ targets: img, alpha: 0, delay: 40 / sp, duration: 260 / sp, ease: "Quad.Out", onComplete: () => img.destroy() });
    const h = sprite.displayHeight * (charFracOf(sprite.getData("char"), sprite.getData("view")) || 1);
    const ring = this.add.image(sprite.x, sprite.y - h * 0.45, "kc_ring").setDepth(sprite.depth + 0.6)
      .setBlendMode(this._addBlend).setTint(0xffe0b0).setScale((h * 0.25) / 256).setAlpha(1);
    this.tweens.add({ targets: ring, scale: (h * 1.9) / 256, alpha: 0, duration: 520 / sp, ease: "Cubic.Out", onComplete: () => ring.destroy() });
  }

  // ── SPELL VFX ─────────────────────────────────────────────────────────
  //
  // Everything below is inert until setSpellVfx(true). That is not a feature
  // flag wrapped around a rewrite: the existing swing/hit/death/projectile
  // paths are untouched, and these are additional draws hung off the moments
  // they already fire at. With the layer off, `_spellOn` is false and every
  // one of these returns on its first line.
  //
  // WHAT THIS LAYER IS NEVER ALLOWED TO DO: decide when damage lands. The
  // battle has already resolved by the time any of this runs (Battle.svelte's
  // own strike()/onImpact fires before the requests that reach here), and
  // nothing here is awaited by anything.

  /**
   * Turn the effect layer on or off. Called from the wrapper's own `spellVfx`
   * prop (on unless a caller says otherwise), so it may arrive before or after the first units are synced, and
   * may be called repeatedly with the same value.
   */
  setSpellVfx(on) {
    const want = !!on;
    if (want === this._spellOn) return;
    this._spellOn = want;
    if (!want) { this._cast = null; this._pendingSpellHits.clear(); return; }
    this._ensureSpellSheets();
  }

  /**
   * Fetch the 14 effect sheets and the painted files this battle's fighters
   * can draw (paintedPlan.ts), once.
   *
   * Through the scene's OWN loader, like everything else here, and behind the
   * same `_loaderBusy` gate warmChars() uses — see syncUnits()'s own doc
   * comment for what calling load.start() while a batch is in flight did to
   * this renderer.
   *
   * AFTER WAVE 1'S OWN SHEETS (2026-11-02). It used to start the moment the
   * wrapper switched the layer on, which is before the first syncUnits(): wave
   * 1's idle sheets then joined this batch and waited for its COMPLETE - all
   * 129 painted files, 25 MB, behind the fighters the player is looking at an
   * empty arena for. Now it waits for those sheets, and goes AHEAD of the
   * swing and later-wave warms (_loadNext): the battle's cover waits for it
   * (_notDrawn), because a cast drawn before the layer is built is drawn
   * without its effect.
   */
  _ensureSpellSheets() {
    if (this._spell || this._spellLoading || !this._spellOn) return;
    if (this._loaderBusy || this._wave1Loading()) { this.time.delayedCall(150, () => this._ensureSpellSheets()); return; }
    const missing = Object.keys(SHEETS).filter((k) => !this.textures.exists(k));
    const painted = this._paintedToLoad();
    if (missing.length === 0 && painted.length === 0) { this._buildSpell(); this._maybeNotifyDrawn(this.lastUnits); return; }
    this._spellLoading = true;
    this._loaderBusy = true;
    for (const key of missing) {
      const s = SHEETS[key];
      this.load.spritesheet(key, `${FX_DIR}${key}.png`, { frameWidth: s.w, frameHeight: s.h });
    }
    for (const p of painted) { this._paintedQueued.add(p.key); this.load.image(p.key, p.url); }
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      this._loaderBusy = false;
      this._spellLoading = false;
      for (const p of painted) this._paintedQueued.delete(p.key);
      this._buildSpell();
      this._maybeNotifyDrawn(this.lastUnits);
      this._loadNext();
    });
    this.load.start();
  }

  /** Is `key` a sheet whose click shape this scene will want (an idle sheet it queued)? phaserBitmaps.ts beforeRelease. */
  _wantsHitSample(key) {
    return this._idleKeys.has(key);
  }

  /**
   * THE EFFECT LAYER'S FILES FETCHED BESIDE WAVE 1's SHEETS (2026-11-02), into the HTTP cache: its own
   * batch waits for wave 1's to be done (one batch at a time - syncUnits' doc comment), and the files it
   * then asks for are already here. At low priority, so the fighters' sheets keep the bandwidth; both
   * kinds of file are cached by the server (the effect sheets for ten minutes, the painted files for
   * good: their URLs carry their hash). Once per scene; nothing here waits on it.
   */
  _prefetchEffects() {
    if (this._prefetched || !this._spellOn || typeof fetch !== "function") return;
    this._prefetched = true;
    const urls = Object.keys(SHEETS).filter((k) => !this.textures.exists(k)).map((k) => `${FX_DIR}${k}.png`);
    for (const p of this._paintedToLoad()) urls.push(p.url);
    for (const url of urls) fetch(url, { priority: "low", credentials: "same-origin" }).catch(() => {});
  }

  /** Wave 1 is on its way: a fighter on the field whose idle sheet is still to come. */
  _wave1Loading() {
    const list = this.lastUnits ?? [];
    if (!list.length) return true;
    return list.some((u) => !u.dead && !this.ready.has(u.key) && !this.failed.has(u.key));
  }

  /**
   * THE FIGHTERS WHOSE EFFECTS THIS BATTLE LOADS (paintedPlan.ts), by config
   * id: the wrapper's later waves (and anyone they raise - they are in a wave
   * too), and every fighter syncUnits() has been handed. A fighter added after
   * the layer is built has its files loaded at once.
   */
  planPainted(chars) {
    let added = false;
    for (const c of chars ?? []) if (c && !this._plannedChars.has(c)) { this._plannedChars.add(c); added = true; }
    if (added && this._spell) this._loadNext();
  }

  /** The painted files the plan holds that are neither loaded nor on their way. */
  _paintedToLoad() {
    const need = paintedNeedsOf(this._plannedChars);
    for (const n of this._paintedAsked) need.add(n);
    return paintedFiles().filter((p) => need.has(p.name) && !this.textures.exists(p.key) && !this._paintedQueued.has(p.key));
  }

  /**
   * An effect asked for a painted file that is not loaded (paintedVfx.ts
   * paintedArt): it is drawn as before this once, and the file is fetched.
   * The plan holds every file a fighter's skills can draw (paintedPlan.test.ts),
   * so in a battle this is the exception; Spell Lab and Try Spells field
   * anyone, and lean on it.
   */
  _wantPainted(name) {
    if (this._paintedAsked.has(name)) return;
    this._paintedAsked.add(name);
    if (this._spell) this._loadNext();
  }

  /**
   * THE LOADER'S NEXT BATCH, once one has finished - in this order: the
   * effect layer (the cover waits for it), painted files the plan gained since,
   * then the queued warms (swing sheets, later waves). One place, so no
   * COMPLETE handler can pick a different order.
   */
  _loadNext() {
    if (this._loaderBusy) return;
    if (this._spellOn && !this._spell) {
      if (!this._spellLoading && !this._wave1Loading()) this._ensureSpellSheets();
      if (this._loaderBusy) return;
    }
    if (this._spell) {
      const painted = this._paintedToLoad();
      if (painted.length) {
        this._loaderBusy = true;
        for (const p of painted) { this._paintedQueued.add(p.key); this.load.image(p.key, p.url); }
        this.load.once(Phaser.Loader.Events.COMPLETE, () => {
          this._loaderBusy = false;
          for (const p of painted) this._paintedQueued.delete(p.key);
          registerPainted(this, painted);
          this._loadNext();
        });
        this.load.start();
        return;
      }
    }
    const next = this._warmQueue.shift();
    if (next) this.warmChars(next);
  }

  /** Build the effect layer and say so if any sheet is not what it claims. */
  _buildSpell() {
    // REPORTED, NEVER BLOCKING. A dev server answers a missing file with 200
    // and the page's own HTML, which Phaser turns into a 2x2 placeholder with
    // no error anywhere — this client has already shipped a character rendered
    // as that chequer while the tooling reported success. Effects drawn from a
    // wrong sheet are a cosmetic problem; a battle that refuses to start is
    // not, so this says what is wrong and carries on.
    const problems = verifySheets(this.textures);
    if (problems.length) console.warn("[spellVfx] sheets disagree with SHEETS:\n  " + problems.join("\n  "));
    registerPainted(this);
    this._spell = new SpellVfx(this);
    this._spell.buildAnims();
    /** The effects a spell leaves ON a fighter (spellFx.js), drawn with the
     *  same additive blend. */
    this._fx = new SpellFx(this, this._spell.blend);
  }

  /**
   * Everything an effect needs to know about one fighter, in screen pixels.
   *
   * Two anchors, deliberately: `gx`/`footY` is the REST position, which is
   * where anything lying on the ground belongs — a ring that rose with a
   * leaping enemy would look like the floor was moving — while `x`/`bodyY` follow the
   * sprite, so a burst stays on the body that is actually there. `k` is the
   * one scale factor: this fighter's displayed body height over the height
   * the sandbox was tuned against, which already contains the row's depth
   * scale, BOSS_SCALE and a published map's own slot scale.
   */
  _slot(id) {
    const sprite = this.sprites.get(id);
    if (!sprite) return null;
    const bodyH = sprite.displayHeight * (charFracOf(sprite.getData("char"), sprite.getData("view")) || 1);
    return {
      id,
      x: sprite.x,
      gx: sprite.restX ?? sprite.x,
      footY: sprite.restY ?? sprite.y,
      bodyY: sprite.y - bodyH * 0.5,
      bodyH,
      k: bodyH / FIG_H_REF,
      depth: sprite.depth,
    };
  }

  /** The live render entry for a unit — `side` and `dead` live there, not on
   *  the sprite. */
  _unitOf(id) { return (this.lastUnits ?? []).find((u) => u.id === id) ?? null; }

  /**
   * A cast has started — fired from the attacker's own swing request, which
   * is the moment the animation begins, not the moment it lands.
   *
   * Draws the circle at the caster's feet, and for the archetypes that never
   * fly or strike anything (a self buff, a blessing, a mass debuff) the whole
   * effect, since those have no landing signal of their own to hang on.
   */
  spellCast(id, skillId, speed = 1, hits = 1) {
    if (!this._spellOn || !this._spell) return;
    const slot = this._slot(id);
    if (!slot) return;
    const char = this.sprites.get(id)?.getData("char");
    const element = elementOf(char);
    const recipe = recipeFor(skillId, ATTACK_KIND_BY_ID[char] ?? "melee",
      this._spellOverrides ? this._spellOverrides[skillId] : null);
    const arch = recipe.archetype;
    // A recipe may name its own element; without one the caster's stands.
    const el = recipe.element ?? element;
    const tintEl = this._spell.tintFor(el);
    this._spell.beginCast(recipe, el, speed);
    this._cast = {
      casterId: id, char, skillId, element: el, tint: tintEl, arch, recipe, speed, usedStrike: false, usedFlight: false,
      hits: Math.max(1, hits || 1), strikeN: 0,
    };
    this._pendingSpellHits.clear();

    // a battle cry is its symbols and its arrows only - no cast circle (spellLooks.ts BATTLE_CRIES);
    // a raising is its own sigil (RAISE_SKILLS), drawn for his whole take
    const raising = RAISE_SKILLS.has(baseSkillId(skillId));
    if (!isBattleCry(artIdOf(char), skillId) && !raising) this._spell.castAt(slot, tintEl);
    if (raising && this._fx?.mon) {
      const sp = Math.max(1, speed || 1);
      const take = swingDurationMs(char, this._unitOf(id)?.side ?? "enemy", skillId, false) ?? 1304;
      this._fx.pace = sp;
      this._fx.mon.raiseSigil(slot, take / sp);
    }

    // a charged shot gathers at the bow until it flies (fireProjectile releases it)
    this._charge?.release();
    this._charge = null;
    if (this._fx && CHARGE_SKILLS.has(baseSkillId(skillId))) {
      // once the bow is drawn and aimed (spellLooks.ts CHARGE_FROM, 2026-10-08), not as the take starts
      const sp = Math.max(1, speed || 1);
      const from = CHARGE_FROM[baseSkillId(skillId)] ?? 0;
      const take = swingDurationMs(char, this._unitOf(id)?.side ?? "ally", skillId, false) ?? 1304;
      const start = () => {
        if (!this._fx || this._cast?.casterId !== id || this._cast?.usedFlight) return;
        this._fx.pace = sp;
        const s = this._slot(id);
        if (s) this._charge = this._fx.charge(this._bowAt(id, s), tintEl, undefined, el);
      };
      if (from > 0) this.time.delayedCall((take * from) / sp, start); else start();
    }
    // a battle cry that stamps (spellLooks.ts CRY_STAMP): Feekin's - blunt, at his feet
    if (this._fx && isBattleCry(artIdOf(char), skillId) && CRY_STAMP.has(artIdOf(char))) {
      this._fx.pace = Math.max(1, speed || 1);
      this._fx.stamp(slot);
      this._auraHush?.(id, speed);
    }
    // the bone golem's slam (spellLooks.ts GOLEM_GATHER): the earth gathers round him until he leaps
    const gatherTo = GOLEM_GATHER[baseSkillId(skillId)];
    if (this._fx?.mon && gatherTo) {
      const sp = Math.max(1, speed || 1);
      const take = swingDurationMs(char, this._unitOf(id)?.side ?? "enemy", skillId, false) ?? 1304;
      this._fx.pace = sp;
      this._fx.mon.gather(slot, (take * gatherTo) / sp);
    }
    // ...and as he comes down from his leap, the dust bursts from under him (2026-10-11, spellLooks.ts LAND_DUST)
    const landKey = LAND_DUST[baseSkillId(skillId)];
    const landAt = landKey ? landingFrac(landKey) : null;
    if (this._fx?.mon && landAt !== null) {
      const sp = Math.max(1, speed || 1);
      const take = swingDurationMs(char, this._unitOf(id)?.side ?? "enemy", skillId, false) ?? 1304;
      this.time.delayedCall((take * landAt) / sp, () => {
        const s = this._slot(id);
        if (!this._fx?.mon || !s) return;
        this._fx.pace = sp;
        this._fx.mon.landDust(s);
      });
    }
    // Ryass 3 (spellLooks.ts PINCH): the two waves by his hands, from his cast
    if (this._fx && FLIGHT_LOOK[baseSkillId(skillId)] === "pinch") {
      const sp = Math.max(1, speed || 1);
      const take = swingDurationMs(char, this._unitOf(id)?.side ?? "ally", skillId, false) ?? 1304;
      const at = (f) => (take * f) / sp;
      this._fx.pace = sp;
      this._fx.pinch(this._farSlots(id), el, tintEl, [at(PINCH.inFrom), at(PINCH.inTo)], [at(PINCH.outFrom), at(PINCH.outTo)]);
    }

    if (arch === "shockwave") {
      // Launched with the cast, not with the blow: the ring is the thing
      // TRAVELLING to the targets, and the bursts land on it when the battle
      // says the blow did (spellStrike below). Its own expansion is the one
      // duration this layer owns, and it is not gated on anything.
      const special = SPECIAL_LOOK[baseSkillId(skillId)];
      const dur = (recipe.tune.castMs + recipe.tune.travelMs) / Math.max(1, speed);
      if (this._fx) this._fx.pace = Math.max(1, speed || 1);
      // Memfis 2 throws air across the line, Grayet 3 draws a wavy line of
      // his element across it (spellLooks.ts SPECIAL_LOOK); every other wave is the ring
      // (Memfis 2, 2026-10-08: one sweep of air from the swing out to the left, AIR_SWEEP)
      if (special === "airwave" && this._fx) {
        const sp = Math.max(1, speed || 1);
        const take = swingDurationMs(char, this._unitOf(id)?.side ?? "ally", skillId, false) ?? 1304;
        const t0 = (take * AIR_SWEEP.from) / sp, t1 = (take * AIR_SWEEP.to) / sp;
        // (2026-10-11: out of the point his blade cuts the air at mid-slash, straight at the enemies - spellFx.ts airWave)
        this.time.delayedCall(t0, () => { if (!this._fx) return; this._fx.pace = sp; this._fx.airSweep(this._farSlots(id), t1 - t0, this._bowAt(id, this._slot(id) ?? slot)); });
        return;
      }
      if (special === "elementwave" && this._fx) { this._fx.elementWave(slot, this._farSlots(id), tintEl, dur, el); return; }
      // the death knight's drain (2026-10-08): violet lines out reaching every enemy at his hit, spirals
      // round each, lines home - and he is healed (monsterFx.ts drain); no ring
      if (special === "drain" && this._fx?.mon) {
        const sp = Math.max(1, speed || 1);
        const take = swingDurationMs(char, this._unitOf(id)?.side ?? "enemy", skillId, false) ?? 1304;
        // his hit's moment, as Battle.svelte lands it (hitTiming.ts: f30 of his drain)
        const clip = swingClipFor(char, skillId, false) ?? "spell3";
        const hitAt = hitTimesMs(char, clip, 1, take, releaseFracFor(artIdOf(char)), skillId)[0];
        this._fx.pace = sp;
        this._fx.mon.drain(slot, this._farSlots(id), hitAt / sp, DRAIN_HOLD_MS / sp, DRAIN_BACK_MS / sp);
        return;
      }
      const reach = this._spell.reachOver(slot, this._farSlots(id));
      this._spell.shockwaveFrom(slot, reach, tintEl, speed);
      return;
    }

    // A SIDE-WIDE cast draws itself here and nowhere else — see
    // sideTargetsFor() for why its targets cannot come from the battle's own
    // requests. Only the mass debuff's column, now (2026-10-06): a heal and a
    // buff - a blessing, a battle cry - are drawn on each fighter as its heal
    // or its buff lands (spellEffects), so a heal and a buff no longer look
    // the same and nobody the cast missed gets a column.
    if (arch !== "column") return;
    const onto = sideTargetsFor(arch, id, this.lastUnits);
    if (!onto) return;
    // witch 3 (2026-10-08): skulls round every enemy on three tiers, no column. 2026-10-11 (the developer: "they
    // spin as she casts, then explode darkly - only then the damage"): they spin from her cast until her hit's
    // own moment - as Battle.svelte lands it (hitTiming.ts, f32 of her spell3) - and burst there, the blast being
    // the blow's landing (it drew a separate hit at the recipe's castMs, apart from the damage, until then)
    if (SPECIAL_LOOK[baseSkillId(skillId)] === "skullrings" && this._fx?.mon) {
      const sp = Math.max(1, speed || 1);
      const take = swingDurationMs(char, this._unitOf(id)?.side ?? "enemy", skillId, false) ?? 1304;
      const clip = swingClipFor(char, skillId, false) ?? "spell3";
      const hitAt = hitTimesMs(char, clip, 1, take, releaseFracFor(artIdOf(char)), skillId)[0];
      this._fx.pace = sp;
      const far = onto.map((tid) => this._slot(tid)).filter(Boolean);
      this._fx.mon.skullRings(far, hitAt / sp);
      return;
    }
    const dark = SPECIAL_LOOK[baseSkillId(skillId)] === "darkcolumn" && this._fx;
    // Mohan 3: a celestial body of his element opens in the middle of the
    // map, between the two sides, as the cast starts; its rays reach the
    // enemies as their columns fall, and it is gone as the dark pools fade
    // (darkPool's own 560 ms)
    if (this._fx && ECLIPSE_SKILLS.has(baseSkillId(skillId))) {
      const sp = Math.max(1, speed || 1);
      this._fx.pace = sp;
      const far = onto.map((tid) => this._slot(tid)).filter(Boolean);
      this._fx.celestial(this._above(this._ownSlots(id), far), far, el, tintEl, recipe.tune.castMs / sp, (recipe.tune.castMs + 560) / sp);
    }
    const draw = () => {
      for (const tid of onto) {
        const s = this._slot(tid);
        if (!s) continue;
        this._spell.columnAt(s, tintEl);
        if (dark) this._fx.darkPool(s, tintEl); // Mohan 3 (witch 3's skullrings has no column since 2026-10-08)
      }
    };
    this.time.delayedCall(recipe.tune.castMs / Math.max(1, speed), draw);
  }

  /**
   * What landed ON fighters in one moment of the battle - a heal, a buff, a debuff,
   * a damage-over-time tick -
   * as Battle.svelte's applyEvents() shows it (spellLooks.js fxItemsFor), at
   * the battle's speed. A fighter with no sprite is skipped.
   */
  spellEffects(items, speed = 1) {
    if (!this._spellOn || !this._fx || !Array.isArray(items)) return;
    this._fx.pace = Math.max(1, speed || 1);
    for (const it of items) {
      const slot = this._slot(it.id);
      if (!slot) continue;
      // the stats raised on this same fighter at once, so their arrows stand apart
      const same = items.filter((o) => o.kind === it.kind && o.id === it.id);
      // Lena's heal is the holy one (spellLooks.ts HOLY_HEALERS, round 5): bold rings, no pillar
      if (it.kind === "heal") { if (this._healsHoly(it.from)) this._fx.holyHeal(slot); else this._fx.heal(slot, this._healerArt(it.from) === "deathknight"); }
      // a buff carries its giver's symbols - by the giver's art, a variant as its base
      else if (it.kind === "buff") {
        this._fx.buff(slot, it.stat, same.indexOf(it), same.length, this._symbolsFrom(it.from), this._symbolCountFrom(it.from));
        // the bone golem's ward closes a shell of bone round the fighter (spellLooks.ts WARD_GIVERS) - once
        if (same.indexOf(it) === 0 && this._fx.mon && this._wardFrom(it.from)) this._fx.mon.ward(slot);
      }
      else if (it.kind === "debuff") this._fx.debuff(slot, it.stat, same.indexOf(it), same.length);
      else if (it.kind === "tick") this._fx.tick(slot, it.tick);
    }
    // a revive (the lich's raising): the raised one rises in a column of souls. One raised from an
    // EARLIER wave has no sprite yet when its event lands - it joins the formation as the screen shows it
    // standing (Battle.svelte enemiesForRender) - so its column waits a few frames for the sprite
    for (const it of items) if (it.kind === "revive") this._reviveAt(it.id, speed, REVIVE_WAIT_TRIES);
  }

  /** The column of souls on `id`, once it has a slot - tried `tries` more times, a frame apart. */
  _reviveAt(id, speed, tries) {
    if (!this._fx?.mon) return;
    const slot = this._slot(id);
    if (!slot) {
      // its sprite is still to come: syncUnits makes it hidden (`_raising`), so it never shows - or takes a
      // press - for the frames before its column stands on it
      if (tries > 0) {
        (this._raising ??= new Set()).add(id);
        this.time.delayedCall(REVIVE_WAIT_MS, () => this._reviveAt(id, speed, tries - 1));
      } else this._raising?.delete(id);
      return;
    }
    this._raising?.delete(id);
    this._fx.pace = Math.max(1, speed || 1);
    this._fx.mon.revive(slot);
    // 2026-10-11, the developer: "...and only then the ally appears": hidden until the black column has fallen
    // (monsterFx.ts LICH_RISE_MS) - the per-frame sync writes its alpha, never its visibility; a swing of its own
    // shows it at once (playSwing)
    const sprite = this.sprites.get(id);
    if (sprite) {
      this._showRaised(sprite, false);
      this.time.delayedCall(LICH_RISE_MS / Math.max(1, speed || 1), () => sprite.active && this._showRaised(sprite, true));
    }
  }

  /**
   * Show or hide a raised one - and its click target with it: hidden under its black column it is not
   * there to be pressed (`_reportHitBoxes` marks it `hidden`, Battle.svelte draws no target for it). Found
   * by the audit of 2026-10-12: the target stood over the empty column the whole time the figure was hidden.
   */
  _showRaised(sprite, shown) {
    sprite.setVisible(shown);
    if (this.lastUnits) this._reportHitBoxes(this.lastUnits);
  }

  /**
   * Where `id`'s shot leaves it in the swing it is playing - the arrow on a
   * drawn bow, a barrel's mouth, a staff's tip, a thrust-out hand (bowDraw.ts
   * launchAt, measured on the frames) - mirrored with the swing; the muzzle
   * for anyone unmeasured.
   */
  _bowAt(id, slot) {
    const sprite = this.sprites.get(id);
    const drawn = sprite ? SWING_DRAWN.get(sprite) : null;
    const at = sprite ? launchAt(artIdOf(sprite.getData("char") ?? ""), drawn?.view ?? sprite.getData("view"), drawn?.anim ?? null) : null;
    if (!at) return this._spell.muzzleOf(slot);
    const dir = drawn?.flip ? -1 : 1;
    return { x: slot.x + dir * at.dx * slot.bodyH, y: slot.footY - at.up * slot.bodyH, k: slot.k, depth: slot.depth };
  }

  /** Does a heal from `id` heal holy (spellLooks.ts HOLY_HEALERS) - by its art, a variant as its base. */
  /** The art of who healed (a variant as its base), or null. Round 9: the death knight's heal is his own. */
  _healerArt(id) {
    const char = id ? this.sprites.get(id)?.getData?.("char") : null;
    return char ? artIdOf(char) : null;
  }

  _healsHoly(id) {
    const char = id ? this.sprites.get(id)?.getData?.("char") : null;
    return !!char && HOLY_HEALERS.has(artIdOf(char));
  }

  /** How many symbols a buff from `id` sends round each fighter (spellLooks.ts BUFF_SYMBOL_COUNT). */
  _symbolCountFrom(id) {
    const char = id ? this.sprites.get(id)?.getData?.("char") : null;
    return (char && BUFF_SYMBOL_COUNT[artIdOf(char)]) || BUFF_SYMBOLS_N;
  }

  /** Does a buff from `id` close the bone golem's shell (spellLooks.ts WARD_GIVERS) - by its art. */
  _wardFrom(id) {
    const char = id ? this.sprites.get(id)?.getData?.("char") : null;
    return !!char && WARD_GIVERS.has(artIdOf(char));
  }

  /** The symbols a buff from `id` sends round the fighter (spellLooks.ts BUFF_SYMBOLS), or null. */
  _symbolsFrom(id) {
    const char = id ? this.sprites.get(id)?.getData?.("char") : null;
    return (char && BUFF_SYMBOLS[artIdOf(char)]) || null;
  }

  /** Every living fighter on `id`'s own side, as slots. */
  _ownSlots(id) {
    const own = this._unitOf(id)?.side ?? "ally";
    return (this.lastUnits ?? [])
      .filter((u) => u.side === own && !u.dead)
      .map((u) => this._slot(u.id))
      .filter(Boolean);
  }

  /** The middle of the map between two rows of fighters: halfway between their middles, a little up off the floor. */
  _above(mine, far) {
    // Mohan 3's body (spellLooks.ts CELESTIAL_ABOVE): halfway between the sides across, and above the higher
    // row's heads - the screen's y grows down, so the higher heads are the smaller y
    if (!far.length) return { x: 0, y: 0 };
    const both = [...mine, ...far];
    const meanX = (ss) => ss.reduce((a, s) => a + s.x, 0) / ss.length;
    const x = mine.length ? (meanX(mine) + meanX(far)) / 2 : meanX(far);
    const heads = Math.min(...both.map((s) => s.footY - s.bodyH));
    const h = Math.max(...both.map((s) => s.bodyH));
    return { x, y: heads - h * CELESTIAL_ABOVE };
  }

  /** Every living fighter on the far side of `id`, as slots — how far a
   *  shockwave has to reach. */
  _farSlots(id) {
    const own = this._unitOf(id)?.side ?? "ally";
    const far = own === "ally" ? "enemy" : "ally";
    return (this.lastUnits ?? [])
      .filter((u) => u.side === far && !u.dead)
      .map((u) => this._slot(u.id))
      .filter(Boolean);
  }

  /**
   * A blow landed on these units. Collected, not drawn: the survivors and the
   * dead of one blow arrive as two separate requests in the same tick, and an
   * effect that fired on the first would miss whoever the blow killed.
   */
  spellStrike(ids, critIds = []) {
    if (!this._spellOn || !this._spell || !this._cast) return;
    // Who this cast critted, kept on the cast itself: a shot's landing is
    // drawn when it ARRIVES, after this request, and asks then.
    for (const id of critIds) (this._cast.critIds ??= new Set()).add(id);
    // A flying archetype lands when its shot arrives, not when the battle
    // says the blow did; everything else that is not a STRIKE was already
    // drawn from the cast. Without this, a blessing whose beat also carried a
    // damage-over-time tick would paint impact bursts on the enemies it
    // ticked on.
    // Ryass 3 lands hit by hit too (2026-10-08, round 5: the wave in, then the wave out - two hits): its
    // waves are drawn from the cast, nothing flies, and each hit lands as the battle says it did
    const byStrike = STRIKING.has(this._cast.arch) || FLIGHT_LOOK[baseSkillId(this._cast.skillId)] === "pinch";
    if (this._cast.usedStrike || !byStrike) return;
    for (const id of ids) this._pendingSpellHits.add(id);
  }

  /** Draw the collected landings. Called once a frame from update(). */
  _flushSpellHits() {
    if (!this._pendingSpellHits.size) return;
    const ids = [...this._pendingSpellHits];
    this._pendingSpellHits.clear();
    const cast = this._cast;
    if (!this._spell || !cast || cast.usedStrike) return;
    // A take of several hits (Dagerna's two cuts, 2026-10-07) lands each of
    // them: the cast counts its strikes, and only the last one uses it up.
    const nth = cast.strikeN ?? 0;
    cast.strikeN = nth + 1;
    if (cast.strikeN >= (cast.hits ?? 1)) cast.usedStrike = true;
    // The blow may land a frame after a newer cast began; draw it with ITS
    // OWN recipe, never with whatever is currently armed.
    this._spell.beginCast(cast.recipe, cast.element, cast.speed);
    const from = this._slot(cast.casterId);
    const foeSide = this._unitOf(cast.casterId)?.side === "ally" ? "enemy" : "ally";
    const landedOn = [];
    for (const id of ids) {
      const u = this._unitOf(id);
      if (u && u.side !== foeSide) continue; // a blow's own side is never its target
      const slot = this._slot(id);
      if (!slot) continue;
      this._landAt(slot, cast, from, !!cast.critIds?.has(id), nth);
      landedOn.push(slot);
    }
    // the death knight's drain draws itself from his cast now (spellCast, monsterFx.ts drain)
  }

  /**
   * Draw one blow landing, the way what struck it lands (spellLooks.ts
   * IMPACT_KIND, by the cast's BASE skill): a cut, a thump, a puncture or the
   * element's burst. Every landing - a melee blow, an arrow, a spell's shot -
   * comes through here, so a skill lands the same however it got there.
   */
  _landAt(slot, cast, from, crit = false, nth = 0) {
    // a spell's flight has landed: Battle.svelte's hit, held for it, lands now (fireProjectile's onLand)
    if (cast.onLand) { const f = cast.onLand; cast.onLand = null; f(); }
    // KILLCAM: the look waits for its blow to land on a victim
    if (this._killcam && !this._killcam.begun && slot.id && this._killcam.req.victimIds?.includes(slot.id)) this._killcamLanded();
    const kind = impactKindOf(baseSkillId(cast.skillId), ATTACK_KIND_BY_ID[cast.char] ?? "melee");
    // A MONSTER'S BLOW (spellLooks.ts MONSTER_FX, 2026-10-08): its own dark set, never a hero's element
    // splash - the death knight's greatsword cutting in violet first
    const mfx = this._fx?.mon ? MONSTER_FX[baseSkillId(cast.skillId)] : null;
    if (mfx) {
      this._spell.beginCast(cast.recipe, cast.element, cast.speed);
      this._fx.pace = Math.max(1, cast.speed || 1);
      const left = from ? from.gx < slot.gx : true;
      const mc = bladeCut(baseSkillId(cast.skillId), nth, crit);
      if (mc && this._fx.el) {
        const d = cutDrawOf(mc.way);
        // drawn as it is cut, his element along it (round 5, elementFx.ts cut)
        this._fx.el.cut(slot, d.shape, MON_TINT.violet, { mirror: d.mirror, angle: d.angle, size: mc.size, crit, over: from?.depth, element: cast.element ?? "dark" });
      }
      this._fx.mon.hit(slot, mfx.kit, mfx.size, left, from?.depth ?? 0, crit);
      return;
    }
    // A BLADE'S OWN CUTS (spellLooks.ts BLADE_CUTS, 2026-10-08): Memfis, Mesna and Dagerna draw their
    // cut for this hit - which way it runs on screen, its size - in their element. Round 5 (the developer:
    // "the element's effect along the wound on both sides of the line, not the whole picture of the effect -
    // today at Mesna earth a whole rock jumps out"): the cut is drawn as it is cut with its element laid
    // along it (elementFx.ts cut), as strong as its splash was - no painted burst over the body any more
    const bc = this._fx?.el ? bladeCut(baseSkillId(cast.skillId), nth, crit) : null;
    if (bc) {
      const d = cutDrawOf(bc.way);
      this._spell.beginCast(cast.recipe, cast.element, cast.speed);
      this._fx.pace = Math.max(1, cast.speed || 1);
      const own = BLADE_CUTS[baseSkillId(cast.skillId)]?.splash;
      this._fx.el.cut(slot, d.shape, cast.tint, {
        mirror: d.mirror, angle: d.angle, size: bc.size, crit, over: from?.depth,
        element: cast.element ?? null, power: (own ?? AFTER_SPLASH[kind]) * (crit ? 1.3 : 1),
      });
      if (crit) this._fx.critFlash(slot, cast.tint);
      return;
    }
    // a slash that always cuts one half of the circle (SLASH_HALF): the cut cut
    // down the middle, mirrored for the right - whichever way the blow came
    const half = SLASH_HALF[baseSkillId(cast.skillId)];
    const fromLeft = half ? half === "left" : (from ? from.gx < slot.gx : true);
    this._spell.beginCast(cast.recipe, cast.element, cast.speed);
    if (this._fx) this._fx.pace = Math.max(1, cast.speed || 1);
    // Ryass 3's two hits (2026-10-08, round 5): the wave in lands lighter - its element's splash alone, a
    // middle one - the wave out as the big burst it was
    const waveIn = FLIGHT_LOOK[baseSkillId(cast.skillId)] === "pinch" && nth === 0 && (cast.hits ?? 1) > 1;
    if (waveIn && this._fx?.el?.hit(slot, cast.element, "m", fromLeft, crit ? 1.2 : 0.9)) return;
    if (kind === "magic" || !this._fx) {
      this._spell.impactAt(slot, cast.element, cast.tint, crit);
      // and its element's painted after-splash when the file is there (elementFx.ts, 2026-10-08)
      this._fx?.el?.hit(slot, cast.element, crit ? "l" : "m", fromLeft, crit ? 1.3 : 1);
    }
    // a half (Mohan, round 5): drawn down its arc with his element along it - in place of the painted burst after it
    else if (kind === "slash") { this._spell.slashAt(slot, fromLeft, cast.tint, crit, !!half, half ? this._fx.el ?? null : null, cast.element ?? null); }
    // a knife or axe cut with no BLADE_CUTS row of its own (none today - round 9 retired the old drawn cut, not_used/):
    // the element's cut, a slant
    else if (kind === "cut") this._fx.el?.cut(slot, "diag", cast.tint, { crit, element: cast.element ?? null, over: from?.depth });
    else if (kind === "blunt") this._fx.blunt(slot, cast.tint, crit);
    else this._fx.pierce(slot, fromLeft, cast.tint, crit, cast.element ?? elementOf(cast.char ?? "") ?? null);
    // and then a splash of the attacker's element, as strong as what struck it allows (AFTER_SPLASH)
    // - Hanca's her own painted impact, smaller (round 8, spellLooks.ts OWN_HITS), her base's in her own element
    const own = OWN_HITS[artIdOf(cast.char ?? "")] ?? null;
    if (this._fx && AFTER_SPLASH[kind] && !(kind === "slash" && half && this._fx.el)) this._fx.afterSplash(slot, cast.element ?? (own ? elementOf(cast.char ?? "") : null) ?? null, cast.tint, AFTER_SPLASH[kind] * (crit ? 1.3 : 1) * (SPLASH_MORE[baseSkillId(cast.skillId)] ?? 1), fromLeft, own);
    // A CRIT lands bigger (each draw above scales by its `crit`) and brighter:
    // a white flash over the blow. No camera shake - the screen stays put.
    if (crit && this._fx) this._fx.critFlash(slot, cast.tint);
  }

  /**
   * The spell version of a flight: one core per target, all started in this
   * frame and all taking the same fixed time, so however far apart the
   * targets stand every impact lands together.
   */
  _spellFlight(casterId, targetIds, speed) {
    const cast = this._cast;
    const from = this._slot(casterId);
    // its landing is told from _landAt (cast.onLand); a flight that never starts lands at once
    const landNow = () => { const f = cast?.onLand; if (cast) cast.onLand = null; f?.(); };
    if (!cast || !from) { landNow(); return; }
    this._spell.beginCast(cast.recipe, cast.element, cast.speed); // see _flushSpellHits
    // from where the shot leaves the take (2026-10-11: Hanca's barrel, Grayet's staff tip, Ryass's hand)
    const muzzle = this._bowAt(casterId, from);
    const slots = targetIds.map((id) => this._slot(id)).filter(Boolean);
    if (!slots.length) { landNow(); return; }
    let landed = 0;
    const ids = targetIds.filter((id) => this._slot(id));
    const arrive = () => {
      if (++landed === slots.length) {
        slots.forEach((s, i) => this._landAt(s, cast, from, !!cast.critIds?.has(ids[i])));
      }
    };
    // what flies: a cannonball from Hanca's hand cannon, the element's bolt
    // from everyone who casts (spellLooks.ts PROJECTILE_LOOK) - and Ryass's
    // three, each a flight of its own (FLIGHT_LOOK)
    const cannon = this._fx && projectileLookOf(artIdOf(cast.char)) === "cannon";
    const look = this._fx ? FLIGHT_LOOK[baseSkillId(cast.skillId)] : undefined;
    const travel = cast.recipe.tune.travelMs / Math.max(1, speed);
    if (look) this._fx.pace = Math.max(1, speed || 1);
    if ((look === "skull" || look === "plague") && this._fx.mon) {
      // the witch (2026-10-08): a violet skull to each target; the plague's skulls and sigil
      const landAll = () => slots.forEach((s, i) => this._landAt(s, cast, from, !!cast.critIds?.has(ids[i])));
      if (look === "plague") { this._fx.mon.plague(muzzle, slots, travel, landAll); return; }
      for (const slot of slots) this._fx.mon.skullShot(muzzle, this._spell.aimAt(slot), travel, arrive);
      return;
    }
    if ((look === "shriek" || look === "keen" || look === "veil") && this._fx.mon) {
      // the banshee (2026-10-08): her scream's waves and her keening leave her MOUTH (BANSHEE_MOUTH), not
      // her chest; her death veil falls on its victim from above - each lands when it arrives
      const mouth = { ...muzzle, y: from.footY - from.bodyH * BANSHEE_MOUTH };
      const landAll = () => slots.forEach((s, i) => this._landAt(s, cast, from, !!cast.critIds?.has(ids[i])));
      if (look === "keen") this._fx.mon.keen(mouth, slots, travel, landAll);
      else if (look === "veil") slots.forEach((s) => this._fx.mon.deathVeil(s, travel, arrive));
      else for (const slot of slots) this._fx.mon.shriek(mouth, this._spell.aimAt(slot), travel, arrive);
      return;
    }
    // the lich's bone hands (2026-10-11): they grow and close round every target for the blow's own delay
    // (spellLooks.ts LAND_DELAY_MS - Battle.svelte holds the damage as long), and it lands as they hold it
    if (look === "hands" && this._fx.mon) {
      const landAll = () => slots.forEach((s, i) => this._landAt(s, cast, from, !!cast.critIds?.has(ids[i])));
      this._fx.mon.boneHands(slots, LAND_DELAY_MS[baseSkillId(cast.skillId)] / Math.max(1, speed), landAll);
      return;
    }
    if (look === "soulbolt" && this._fx.mon) {
      // the lich (2026-10-09): a soul bolt to his one target (his nova's wave gave way to the bone hands, 2026-10-11)
      for (const slot of slots) this._fx.mon.soulBolt(muzzle, this._spell.aimAt(slot), travel, arrive);
      return;
    }
    if (look === "pinch") {
      // Ryass 3: the waves were drawn from his cast (spellCast, PINCH) and nothing flies - each of his two
      // hits lands as the battle lands it (spellStrike: the wave in, then the wave out)
      landNow();
      return;
    }
    if ((look === "line" || look === "lines") && this._fx.el) {
      // Grayet 1 and 2 (spellLooks.ts FLIGHT_LOOK): beams of his element, one or LINES_PER_TARGET to each
      // target, a little apart and one after another, every one reaching its target as the shot would
      const n = look === "lines" ? LINES_PER_TARGET : 1;
      const travel1x = cast.recipe.tune.travelMs;
      slots.forEach((slot) => {
        const aim = this._spell.aimAt(slot);
        for (let j = 0; j < n; j++) {
          const lead = j * LINE_STAGGER_MS, off = (j - (n - 1) / 2) * slot.bodyH * 0.14;
          this._fx.el.beam({ x: muzzle.x, y: muzzle.y + off * 0.3 }, { x: aim.x, y: aim.y + off }, cast.element, {
            k: from.k, depth: Math.max(from.depth, slot.depth) + 5, delay: lead, growMs: travel1x - lead, holdMs: 70, fadeMs: 200, thick: n > 1 ? 0.7 : 0.9,
          });
        }
      });
      this.time.delayedCall(travel, () => slots.forEach((s, i) => this._landAt(s, cast, from, !!cast.critIds?.has(ids[i]))));
      return;
    }
    for (const slot of slots) {
      if (look === "orb") this._fx.orb(muzzle, this._spell.aimAt(slot), cast.tint, travel, arrive, cast.element ?? null);
      else if (look === "stream") this._fx.stream(muzzle, this._spell.aimAt(slot), cast.tint, travel, arrive, cast.element ?? null);
      else if (cannon) {
        this._fx.pace = Math.max(1, speed || 1);
        // an elemental variant's shot drags a trail of its element; Hanca's own stays smoke
        this._fx.cannonball(muzzle, this._spell.aimAt(slot), cast.recipe.tune.travelMs / Math.max(1, speed), arrive,
          isVariant(cast.char ?? "") ? cast.tint : null, cast.element ?? null, CANNON_BALL[baseSkillId(cast.skillId)] ?? 0.85);
      } else {
        this._spell.launch(muzzle, this._spell.aimAt(slot), slot.k, cast.element, cast.tint, speed, arrive, this._fx?.el ?? null,
          STRAIGHT_SHOTS.has(baseSkillId(cast.skillId)));
      }
    }
  }

  /**
   * A REAL ARROW (2026-10-07, the developer: "a classic wooden one"), drawn
   * ONCE with Phaser's own Graphics - no image file: a wooden shaft with a
   * lighter grain line, a steel head with a bright edge and a dark socket,
   * and three feathers at the tail - in its own colours, pointing +x. It is
   * never tinted (a tint MULTIPLIES, and would muddy the wood and the steel):
   * an elemental variant's arrow wears its element as a glow behind it
   * instead (fireProjectile).
   */
  _ensureArrowTexture() {
    if (this.textures.exists("vfx_arrow_wood")) return;
    const g = this.add.graphics();
    // feathers: two vanes and a cock feather, cream and red
    g.fillStyle(0xe9e1cc, 1);
    g.fillTriangle(4, 6, 30, 14, 12, 14);
    g.fillTriangle(4, 26, 30, 18, 12, 18);
    g.fillStyle(0xb8322a, 1);
    g.fillTriangle(8, 10, 28, 15, 14, 15);
    g.fillTriangle(8, 22, 28, 17, 14, 17);
    // the shaft: wood, a lighter grain along its top
    g.fillStyle(0x7a4a22, 1);
    g.fillRect(6, 13, 84, 6);
    g.fillStyle(0xb07a45, 1);
    g.fillRect(6, 13, 84, 2);
    // the nock and a binding below the head
    g.fillStyle(0x3a2412, 1);
    g.fillRect(4, 12, 4, 8);
    g.fillRect(86, 12, 5, 8);
    // the head: steel, a bright upper edge
    g.fillStyle(0x8f979f, 1);
    g.fillTriangle(90, 5, 90, 27, 124, 16);
    g.fillStyle(0xdfe5ea, 1);
    g.fillTriangle(92, 8, 92, 15, 118, 15);
    g.generateTexture("vfx_arrow_wood", 128, 32);
    g.destroy();
  }

  /**
   * One arrow in flight, as a list of the images that fly together: the
   * arrow itself, in its own colours, and - for an elemental variant's shot
   * (`glowTint`) - its element's glow behind it, a little larger, additive.
   * The painted arrow when its file is there (paintedVfx.ts; `rain`: the
   * rain's own first), as long as the drawn one.
   */
  _arrowImages(x, y, scale, rotation, glowTint, rain = false) {
    const art = arrowArt(this, rain);
    const key = art ? art.key : "vfx_arrow_wood";
    if (art) scale *= ARROW_DRAWN_W / art.frameW;
    const imgs = [];
    if (glowTint != null && this._spell) {
      const glow = this.add.image(x, y, key);
      glow.setScale(scale * 1.25);
      glow.setRotation(rotation);
      glow.setDepth(PROJECTILE_DEPTH - 1);
      glow.setTint(glowTint);
      glow.setBlendMode(this._spell.blend);
      glow.setAlpha(0.85);
      imgs.push(glow);
    }
    const img = this.add.image(x, y, key);
    img.setScale(scale);
    img.setRotation(rotation);
    img.setDepth(PROJECTILE_DEPTH);
    imgs.push(img);
    return imgs;
  }

  /**
   * (A shot's tweens move x and y, and Phaser calls onUpdate once per PROPERTY: a wake told of the new x before
   * the new y draws a step sideways, then up - after a long frame, a visible corner. Every wake moves on the y
   * update only: `key !== "x"`.)
   *
   * A shot's wake of its element (elementFx.ts wake, 2026-10-11, the developer:
   * "behind the arrows a formless, irregular trail of the element - smoke, a
   * line"): its puffs and wisps left on the air along the way, ARROW_WAKE.width
   * of an arrow's length across, its wisps in the element's own colour
   * (2026-10-12: a third of an arrow, added on - a pale thread of one colour) -
   * it was a streak, one picture stretched out behind it (round 5). With
   * ARROW_WAKE.motes, `follow` (the arrow) sheds the element's painted motes
   * too. Null without the spell layer.
   */
  _shotStreak(x, y, element, arrowLen, follow = null) {
    if (!this._fx?.el || !this._spellOn) return null;
    const wake = this._fx.el.wake(x, y, element, { k: arrowLen / 90, depth: PROJECTILE_DEPTH - 2, width: arrowLen * ARROW_WAKE.width, wispsAdd: ARROW_WAKE.wispsAdd });
    const motes = ARROW_WAKE.motes && follow ? this._fx.el.trail(follow, element, arrowLen / 90, PROJECTILE_DEPTH - 1, "s") : null;
    if (!motes) return wake;
    return { ...wake, end: () => { wake.end(); this._fx?.el?.trailEnd(motes); } };
  }

  /**
   * `bolt.png` (web/public/vfx/bolt.png) is a saturated cyan "water lance" —
   * Phaser's setTint() MULTIPLIES texture color by the tint, so tinting this
   * asset directly mixes its own blue into every requested element color
   * instead of replacing it (checked: a fire tint 0xC05922 on this asset's
   * own bright core computes to roughly (45,63,34) — a dark muddy olive,
   * not orange). Desaturated ONCE into a neutral luminance-only copy (alpha
   * kept, hue dropped) so setTint() produces the actual requested color.
   * 1058x309px — a one-time ~325k-pixel loop, well under a frame's budget.
   *
   * `onReady` fires once "vfx_bolt_neutral" exists — immediately if it
   * already does, otherwise queued alongside any other in-flight caller so
   * a second ranged caster attacking before the first load finishes doesn't
   * queue a second network request for the same file.
   */
  _ensureBoltTexture(onReady) {
    if (this.textures.exists("vfx_bolt_neutral")) { onReady(); return; }
    if (this._boltWaiters) { this._boltWaiters.push(onReady); return; }
    this._boltWaiters = [onReady];
    const build = () => {
      const src = this.textures.get("vfx_bolt").getSourceImage();
      const canvas = document.createElement("canvas");
      canvas.width = src.width;
      canvas.height = src.height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(src, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        d[i] = l; d[i + 1] = l; d[i + 2] = l; // alpha (d[i+3]) untouched
      }
      ctx.putImageData(imgData, 0, 0);
      this.textures.addCanvas("vfx_bolt_neutral", canvas);
      const waiters = this._boltWaiters;
      this._boltWaiters = null;
      waiters.forEach((fn) => fn());
    };
    if (this.textures.exists("vfx_bolt")) { build(); return; }
    this.load.image("vfx_bolt", "/vfx/bolt.png");
    this.load.once(Phaser.Loader.Events.COMPLETE, build);
    this.load.start();
  }

  /**
   * Fly a projectile from unit `id` to unit `targetId`'s CURRENT position —
   * captured ONCE, right here, never re-read afterward: this method never
   * holds a live reference to the target's own sprite, so nothing here can
   * break if that sprite is later grayed out, rotated into its death pose,
   * or even destroyed while this is still flying.
   *
   * The hit WAITS for it (2026-10-12): Battle.svelte holds the hit's number,
   * bar, hit take, sounds and any death until `onLand`, which this calls
   * exactly once - when the shot reaches its targets, or at once when there
   * is nothing to fly. It decides nothing about the hit, only WHEN it shows;
   * Battle.svelte lands it anyway SHOT_LAND_WAIT_MS after the shot.
   *
   * `kind` picks the shared texture ("arrow" or "bolt" — Battle.svelte's
   * own PROJECTILE_KIND_BY_ID); `tint` is a resolved 0xRRGGBB int, or null
   * (no element on the attacker -> shown at the texture's own neutral
   * color, never re-derived here — see this scene's header comment on why
   * ELEMENT_GLOW itself is never duplicated a third time into this file).
   * `speed` is Battle.svelte's own battle-speed multiplier (1/2/3) — this
   * scene has no access to that component's paced()/speed closure, so the
   * raw number is passed through and divided in here, the identical
   * "ms / Math.max(1, speed)" formula paced() itself uses.
   */
  fireProjectile(id, targetId, kind, tint, speed = 1, targetIds = null, onLand = null, critIds = null) {
    // THE SHOT'S LANDING, REPORTED (2026-10-12): Battle.svelte holds the hit - its number, hit take, sounds and
    // a death - until `onLand`, called once, on every way out of here: the moment the shot reaches its targets,
    // or at once when nothing flies.
    let told = false;
    const land = () => { if (told) return; told = true; onLand?.(); };
    const from = this.sprites.get(id);
    const to = this.sprites.get(targetId);
    // the shot leaves the bow: a charge gathered there is released with it
    if (this._charge) { this._charge.release(); this._charge = null; }
    if (!from || !to) { land(); return; } // a DOM-only unit on either side — nothing to fly between
    // who the hit crits: its landing is drawn as a crit (the hit's own requests come only after it has landed)
    if (this._cast?.casterId === id && Array.isArray(critIds)) for (const c of critIds) (this._cast.critIds ??= new Set()).add(c);

    // SPELL VFX. A flying archetype is this layer's to draw:
    //  - a BOLT caster's bolt is replaced outright — that asset is a stand-in
    //    for a spell nobody drew, and this is the spell;
    //  - an ARROW stays an arrow. Flena and Longbo hold real bows, and the
    //    developer's line is that arrows stay arrows; all that changes for a
    //    single shot is that it now leaves an impact where it lands. Longbo's
    //    volley fires one arrow PER TARGET instead of one at the first of
    //    them, all on the same fixed clock so they land together.
    // A SPELL THAT THROWS NOTHING throws nothing (2026-10-08, the developer: "the
    // old mini projectiles flying late, after the spell is over - Grayet 3,
    // witch 3"). Battle.svelte fires a ranged caster's shot with its first hit
    // whatever the skill, and a wave or a column - drawn whole by spellCast -
    // fell through to the plain bolt below, flying from the caster as the
    // spell ended.
    if (this._spellOn && this._spell && this._cast?.casterId === id && !FLYING.has(this._cast.arch)) { land(); return; }
    const spell = this._spellOn && this._spell && this._cast
      && !this._cast.usedFlight && FLYING.has(this._cast.arch) ? this._cast : null;
    const ids = Array.isArray(targetIds) && targetIds.length ? targetIds : [targetId];
    if (spell) {
      spell.usedFlight = true;
      if (kind !== "arrow") { spell.onLand = land; this._spellFlight(id, ids, speed); return; }
    }
    const arrowTargets = spell && kind === "arrow" ? ids : [targetId];
    const volley = spell && kind === "arrow" && arrowTargets.length > 1;

    // A SHOT FLIES STRAIGHT, from where it leaves to the middle of its target
    // (2026-10-08, the developer: "arrows fly straight and level, never in an
    // arc"): an arrow from the bow as the take draws it (_bowAt), every shot to
    // the target's body (_slot's bodyY). It flew from the archer's feet to the
    // target's, low over the floor, and struck the ground under the body its
    // impact was drawn on.
    const src = this._spell ? this._slot(id) : null;
    // every shot from where it leaves its take (2026-10-11), an arrow from the bow
    const leave = src ? this._bowAt(id, src) : null;
    const fromX = leave ? leave.x : from.x, fromY = leave ? leave.y : from.y;
    const aimOf = (tid, t) => { const s = this._slot(tid); return s ? { x: s.x, y: s.bodyY } : { x: t.x, y: t.y }; };
    // An arrow: a base archer's in its own colours; an elemental variant's
    // with its element's glow (_arrowImages) - never a tint over the wood.
    const arrowGlow = kind === "arrow" && isVariant(from.getData?.("char") ?? "") ? tint : null;
    // Relative to the ATTACKER's own current on-screen height, so an
    // enemy's (smaller-scaled) shot reads proportionally the same as an
    // ally's, with no separate ally/enemy size constant to keep in sync.
    const targetHeight = from.displayHeight * PROJECTILE_HEIGHT_FRAC;

    // the shot's element - the spell's, else the shooter's own - for its streak (round 5)
    const shotElement = spell?.element ?? elementOf(from.getData?.("char") ?? "") ?? null;
    const spawn = () => {
      const texKey = kind === "arrow" ? "vfx_arrow_wood" : "vfx_bolt_neutral";
      if (!this.textures.exists(texKey)) { land(); return; } // texture failed to build — stay silent, no floating garbage sprite
      const srcH = this.textures.get(texKey).getSourceImage().height;
      const slots = [];
      const slotIds = [];
      let landed = 0;
      // AN ARROW RAIN (Longbo 2, spellLooks.ts RAIN_SKILLS): one arrow up and
      // out of the picture for RAIN_UP_FRAC of RAIN_TOTAL_MS, then
      // RAIN_PER_TARGET falling onto each target from above, slanting, one
      // after another - and with the last, every landing at once, as the
      // battle shows the hit (Battle.svelte, the same RAIN_TOTAL_MS).
      // (a rain on one enemy left is still a rain over it - 2026-10-11, it was a plain arrow then)
      if (spell && kind === "arrow" && RAIN_SKILLS.has(baseSkillId(spell.skillId))) {
        const total = RAIN_TOTAL_MS / Math.max(1, speed);
        const scale = targetHeight / srcH;
        const targets = arrowTargets.map((tid) => [tid, this.sprites.get(tid)]).filter(([, t]) => t);
        // round 8, the developer: "he looses ONE arrow upward, roughly over the middle of the enemies, then arrows fall
        // fast on the enemies from above": the arrow flies at a point high over the middle of the line, out of the picture
        const sky = -targetHeight * 2;
        const midX = targets.length ? targets.reduce((a, [, t]) => a + t.x, 0) / targets.length : fromX;
        const upAng = Phaser.Math.Angle.Between(fromX, fromY, midX, sky);
        const up = this._arrowImages(fromX, fromY, scale, upAng, arrowGlow);
        const upMs = total * RAIN_UP_FRAC;
        this.tweens.add({ targets: up, x: midX, y: sky, duration: upMs, ease: "Quad.In", onComplete: () => up.forEach((u) => u.destroy()) });
        for (const [tid] of targets) { const s = this._slot(tid); if (s) { slots.push(s); slotIds.push(tid); } }
        const fall = total - upMs;
        const rainScale = scale * RAIN_ARROW_SCALE;
        const slant = (RAIN_ARROW_SLANT_DEG * Math.PI) / 180;
        // OVER THE WHOLE LINE, NOT ON EACH ONE (2026-10-11, the developer: "arrows falling irregularly all over a
        // rectangle above every enemy"): the shower covers one rectangle from the leftmost enemy to the rightmost
        // and a little past them, over the floor they stand on (spellLooks.ts rainField) -
        // the gaps between them too - every arrow landing at its own spot of it, at its own moment, at its own
        // slant and size. Its streak is the shot's wake (elementFx.ts wake); an arrow that lands on the floor
        // stands in it a moment before it fades.
        if (!slots.length) { land(); return; }
        const field = rainField(slots.map((s) => ({ x: s.x, footY: s.footY, bodyH: s.bodyH })));
        const drops = rainDrops(field, targets.length * RAIN_PER_TARGET, Math.random);
        let falling = drops.length;
        const hBody = Math.max(...slots.map((s) => s.bodyH));
        for (const d of drops) {
          const drop = d.y - Math.min(sky, d.y - hBody * 4);
          const ang = slant + d.tilt;
          const startX = d.x - drop / Math.tan(ang), startY = d.y - drop;
          const rot = Phaser.Math.Angle.Between(startX, startY, d.x, d.y);
          const rain = this._arrowImages(startX, startY, rainScale * d.size, rot, arrowGlow, true);
          const wake = shotElement ? this._fx?.el?.wake(startX, startY, shotElement, { k: hBody / 150, depth: PROJECTILE_DEPTH - 2, width: hBody * 0.1, life: 320, dense: 0.8 }) : null;
          rain.forEach((r) => r.setAlpha?.(0));
          this.tweens.add({
            targets: rain, x: d.x, y: d.y, delay: upMs + fall * (1 - RAIN_FALL_SHARE) * d.at, duration: fall * RAIN_FALL_SHARE, ease: "Quad.In",
            onStart: () => rain.forEach((r) => r.setAlpha?.(1)),
            onUpdate: (_tw, key) => key !== "x" && wake?.move(rain[rain.length - 1].x, rain[rain.length - 1].y, rot),
            onComplete: () => {
              wake?.end();
              // stuck in the floor a moment, then gone
              this.tweens.add({ targets: rain, alpha: 0, delay: RAIN_STUCK_MS / Math.max(1, speed), duration: 140 / Math.max(1, speed), onComplete: () => rain.forEach((r) => r.destroy()) });
              if (--falling) return;
              land();
              this._spell.beginCast(spell.recipe, spell.element, spell.speed); // see _flushSpellHits
              slots.forEach((s, j) => this._landAt(s, spell, this._slot(id), !!spell.critIds?.has(slotIds[j])));
            },
          });
        }
        return;
      }
      // A SPLITTING shot (Flena 3, spellLooks.ts SPLIT_SKILLS): one arrow to
      // halfway, where it breaks into one per target - the two legs take the
      // volley's whole fixed time between them, so every target is still hit
      // in the same frame.
      const split = volley && SPLIT_SKILLS.has(baseSkillId(spell.skillId));
      if (split) {
        const targets = arrowTargets.map((tid) => [tid, this.sprites.get(tid)]).filter(([, t]) => t);
        const mid = splitPoint({ x: fromX, y: fromY }, targets.map(([tid, t]) => aimOf(tid, t)));
        const leg = spell.recipe.tune.travelMs / Math.max(1, speed) / 2;
        const lead = this._arrowImages(fromX, fromY, targetHeight / srcH, Phaser.Math.Angle.Between(fromX, fromY, mid.x, mid.y), arrowGlow);
        const leadTrail = this._shotStreak?.(fromX, fromY, shotElement, targetHeight);
        const leadAng = Phaser.Math.Angle.Between(fromX, fromY, mid.x, mid.y);
        this.tweens.add({
          targets: lead, x: mid.x, y: mid.y, duration: leg,
          onUpdate: (_tw, key) => key !== "x" && leadTrail?.move(lead[lead.length - 1].x, lead[lead.length - 1].y, leadAng),
          onComplete: () => {
            leadTrail?.end();
            lead.forEach((l) => l.destroy());
            for (const [tid, target] of targets) {
              const aim = aimOf(tid, target);
              const imgs = this._arrowImages(mid.x, mid.y, targetHeight / srcH, Phaser.Math.Angle.Between(mid.x, mid.y, aim.x, aim.y), arrowGlow);
              const slot = this._slot(tid);
              if (slot) { slots.push(slot); slotIds.push(tid); }
              const legTrail = this._shotStreak?.(mid.x, mid.y, shotElement, targetHeight);
              const legAng = Phaser.Math.Angle.Between(mid.x, mid.y, aim.x, aim.y);
              this.tweens.add({
                targets: imgs, x: aim.x, y: aim.y, duration: leg,
                onUpdate: (_tw, key) => key !== "x" && legTrail?.move(imgs[imgs.length - 1].x, imgs[imgs.length - 1].y, legAng),
                onComplete: () => {
                  legTrail?.end();
                  imgs.forEach((i) => i.destroy());
                  if (++landed !== targets.length) return;
                  land();
                  slots.forEach((s, i) => this._landAt(s, spell, this._slot(id), !!spell.critIds?.has(slotIds[i])));
                },
              });
            }
          },
        });
        return;
      }
      let flying = 0, arrived = 0;
      for (const tid of arrowTargets) {
        const target = this.sprites.get(tid);
        if (!target) continue;
        flying++;
        const { x: toX, y: toY } = aimOf(tid, target);
        let imgs;
        if (kind === "arrow") {
          imgs = this._arrowImages(fromX, fromY, targetHeight / srcH, Phaser.Math.Angle.Between(fromX, fromY, toX, toY), arrowGlow);
        } else {
          const img = this.add.image(fromX, fromY, texKey);
          img.setScale(targetHeight / srcH);
          img.setRotation(Phaser.Math.Angle.Between(fromX, fromY, toX, toY));
          img.setDepth(PROJECTILE_DEPTH);
          if (tint != null) img.setTint(tint);
          imgs = [img];
        }
        // its element's streak behind it (round 5, elementFx.ts streak): an arrow's, a bolt's
        const trail = this._shotStreak?.(fromX, fromY, shotElement, targetHeight, imgs[imgs.length - 1]);
        const dist = Phaser.Math.Distance.Between(fromX, fromY, toX, toY);
        const baseDuration = Phaser.Math.Clamp(dist / PROJECTILE_SPEED_PX_MS, PROJECTILE_MIN_MS, PROJECTILE_MAX_MS);
        // A volley is the one case where distance must NOT set the pace: the
        // near target would be hit first and one blow would read as several.
        const duration = (volley ? spell.recipe.tune.travelMs : baseDuration) / Math.max(1, speed);
        const slot = spell ? this._slot(tid) : null;
        if (slot) { slots.push(slot); slotIds.push(tid); }
        const ang = Phaser.Math.Angle.Between(fromX, fromY, toX, toY);
        this.tweens.add({
          targets: imgs, x: toX, y: toY, duration,
          onUpdate: (_tw, key) => key !== "x" && trail?.move(imgs[imgs.length - 1].x, imgs[imgs.length - 1].y, ang),
          onComplete: () => {
            trail?.end();
            imgs.forEach((i) => i.destroy());
            // the shot has landed once its last arrow has (a volley's arrows land together)
            if (++arrived === flying) land();
            if (!spell || ++landed !== slots.length) return;
            this._spell.beginCast(spell.recipe, spell.element, spell.speed); // see _flushSpellHits
            slots.forEach((s, i) => this._landAt(s, spell, this._slot(id), !!spell.critIds?.has(slotIds[i])));
          },
        });
      }
      if (!flying) land();
    };

    if (kind === "arrow") { this._ensureArrowTexture(); spawn(); return; }
    this._ensureBoltTexture(spawn);
  }
}
