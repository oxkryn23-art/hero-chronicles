<script lang="ts">
  import type { ShadowLight } from "./groundShadow";
  // Wrapper for BattleSpriteScene.js — see that file's own header for what
  // Phase 1 does and does not do. Same dynamic-import + WebGL-probe +
  // pre-decode boot pattern as every other Phaser scene in this project
  // (CombatHudScene.svelte / SummonResultScene.svelte / VillageScene.svelte).
  //
  // POSITIONING MATH (the BOX_* constants below): HeroArt.svelte's
  // `<img>` (kind="character") is always rendered at a fixed
  // `width={170} height={size*1.2=204}` box, positioned by `.fighter`'s own
  // CSS transform: `translate(-50%,-50%) scale(var(--sc))
  // translateY(calc(-1 * var(--plate-lift)))` with `--plate-lift: 16.5px`.
  // Empirically verified (live DiagTest01 battle, 2026-08-23, nelychbo-1
  // wave 1, animations frozen to rule out the enemy idle-bob's own
  // oscillation): the box's own bottom edge lands at EXACTLY
  // `top%/100*containerH + 85.5*scale` (85.5 = 204/2 - 16.5), and its
  // horizontal centre at exactly `left%/100*containerW` — both confirmed
  // to the sub-pixel at scale 1.0 (ally) and scale 0.8 (enemy, once the
  // idle-bob CSS animation was paused for the measurement).
  //
  // That's the BOX. The actual VISIBLE character inside it sits inset from
  // that box by a per-character amount (each static PNG's own alpha
  // padding + `object-fit:contain` letterboxing) — see Battle.svelte's own
  // `CONTENT_OFFSET` table for how those per-NAME fractions were measured
  // and why they're keyed by today's PRE-swap static art, not the new
  // sprite. This component turns {leftPct,topPct,scale,bottomPad,
  // xOffsetFrac,heightFrac} into real screen pixels using the constants
  // below, then sizes+positions the Phaser sprite via
  // `setOrigin(0.5, feetOf)` so the sprite's own measured ground line lands
  // exactly on the computed feet point.
  import { onMount } from "svelte";
  import { DEV_SCENES } from "../devScenes";
  import {
    specOf, framesOf, fpsOf, feetOf, charFracOf, originXOf, sheetUrl, sheetKey, defaultViewFor,
    isDirectional, type ViewName, type AnimName,
  } from "../heroAnims";
  // The SAME facing function Battle.svelte's own planAttack() uses to pick
  // swingRequest.view at runtime — called here (never re-derived as a table)
  // so the warm can't silently drift out of sync with what actually plays.
  import { dirTo } from "../approachEngine";
  import { swingClipFor } from "./swingClip";
  import { BATTLE_FPS } from "./battleClock";
  import { destroyGame, keepGame, keptBudgetBytes, takeKeptGame } from "./keptGame";
  import { installBitmapImages, useBitmapImages } from "../phaserBitmaps";

  /** The battle's game is kept in this slot between battles (keptGame.ts). */
  const KEPT_SLOT = "battle";
  /** Over the kept game's budget the largest go first - the figures' sheets; the painted effects and Phaser's own stay. */
  const keptMayDrop = (key: string) => !key.startsWith("painted_") && !key.startsWith("__");
  // dirTo() needs FLOOR-SPACE input (see its own doc comment) — leftPct/
  // topPct here are raw DOM top%, the same convention Battle.svelte's own
  // planAttack() call used to get wrong (2026-09-02 facing fix). One shared
  // conversion so this warm-list can't drift from what the real swing asks.
  import { topPctToFloorY } from "../battleFloor";
  // The box constants and the position/scale formula moved to spriteLayout.ts
  // so they can be tested without mounting Phaser — see that file's header.
  import { BOX_W, BOX_H, BOX_BOTTOM_CONST, positionFor } from "./spriteLayout";
  import { hitSample, keepHitSample, type HitBox } from "./hitShape";

  /**
   * Pure: DungeonView's own `laterWaveHeroIds` (bare monster ids, no level/
   * view info) -> the resolved {key,url,frameWidth,frameHeight} list
   * BattleSpriteScene.js's warmChars() consumes. Always the ENEMY-side view
   * (defaultViewFor's own "front"/"se" branch) — laterWaveHeroIds is built
   * server-side from `stages`, which are exclusively enemy rosters; no
   * playable hero is ever a later-wave "monster". Silently drops any id
   * with no idle spec (2026-08-29 fix — pre-warming a texture that doesn't
   * exist would be a no-op anyway; specOf() returning undefined already
   * tells us that without a separate hasSheet import).
   */
  /**
   * The live scene, for a caller that holds this component with `bind:this`.
   *
   * Sprite Lab's Spells tab is the only such caller: it needs the scene to
   * install its recipe overrides and to slow its own clocks down. Battle.svelte
   * binds nothing and never asks for this — which is the whole point, and what
   * spellVfx.test.ts asserts. Null until the scene has booted.
   */
  export function scene(): any { return sceneRef?.() ?? null; }

  export function buildWarmList(ids: string[]) {
    const out: { key: string; url: string; frameWidth: number; frameHeight: number }[] = [];
    for (const char of ids) {
      const view = defaultViewFor(char, "enemy");
      const spec = specOf(char, "idle");
      if (!spec) continue;
      out.push({ key: sheetKey(char, "idle", view), url: sheetUrl(char, "idle", view), frameWidth: spec.frameWidth, frameHeight: spec.frameHeight });
    }
    return out;
  }

  /**
   * PRE-WARM the SWING sheet each currently-visible unit would actually need
   * on its own first attack (2026-08-30, battle animation rhythm pass — a
   * unit's first attack of a battle was measured live paying a real ~100ms+
   * lazy-load stall before the swing pose even appeared, because idle was
   * already eager but the swing sheet never was; see this file's own onMount
   * for where this is called). Mirrors playSwing()'s (BattleSpriteScene.js)
   * OWN "attack" -> fallback "spell1" resolution EXACTLY, same as Battle.
   * svelte's swingDurationMs() does independently for its own timing math —
   * three small copies of one rule, in three different layers, each already
   * documented as deliberately mirroring the others rather than sharing one
   * export; duplicating this specific 4-line resolution was judged simpler
   * and lower-risk than growing heroAnims.ts's own public surface for it.
   *
   * Runs for BOTH allies and enemies of whatever wave is ON SCREEN right
   * now (buildWarmList() above only ever covers *idle* for *future* waves —
   * a genuinely different, already-solved problem). A unit with neither
   * "attack" nor "spell1" (no swing sheet at all) is silently skipped, same
   * as playSwing()'s own silent no-op for that case. De-duped by key: two
   * units sharing the same (char,view,anim) — e.g. two of the same monster —
   * only need the network fetch once.
   *
   * WHICH VIEW (2026-09-02, coarse ranged facing) — a DIRECTIONAL character
   * doesn't swing in its own default view at all: Battle.svelte overrides
   * swingRequest.view with plan.facingDir, so warming defaultViewFor() would
   * fetch a sheet that then never plays (measured live: flena_ne_spell1,
   * 26.2 MB resident, 0 plays — she only ever resolved `se`/`sw`). So for a
   * directional unit the warm asks the SAME dirTo() the runtime asks, against
   * the real foes on screen, and warms exactly the views those answers name —
   * usually 2 for a 4-enemy formation, fewer if they're all to one side.
   * `leftPct`/`topPct` here are the same Slot.left/top percentages
   * playApproach() feeds planAttack(), so the buckets are identical by
   * construction, not by a duplicated side->views table that could drift.
   *
   * The "she only ever resolved se/sw" observation above was itself the
   * facing bug, not just a warm-list quirk: `dirTo()` needs floor-space
   * input, but this line (and planAttack()'s own facingDir at the time)
   * passed raw DOM top%, whose y-axis runs the opposite way — every ne/nw
   * pick came out se/sw instead, so an ally always "aimed" toward the
   * camera/ally row, away from whatever it was actually shooting at. Fixed
   * 2026-09-02 (same day) by routing both through topPctToFloorY(); ne/nw
   * are now what a 4-enemy formation actually warms in the ordinary case
   * (ally below, enemy above).
   *
   * Scope, unchanged from before: this is the CURRENT wave's formation. A
   * later wave that stands somewhere new can still need a view nobody warmed,
   * and pays playSwing()'s normal lazy load for it — exactly as every
   * later-wave swing already did.
   */
  export function buildSwingWarmList(list: SpriteUnit[]) {
    const out: { key: string; url: string; frameWidth: number; frameHeight: number; anim: AnimName; char: string }[] = [];
    const seen = new Set<string>();
    for (const u of list) {
      // Which ONE clip to pre-load per unit. This is the same resolver the
      // swing itself uses (combat/swingClip.ts) with no skill — i.e. its
      // fallback, the character's first available swing sheet. Identical to
      // the old hardcoded `attack -> spell1` for every character except
      // memfis, which has no spell1 and therefore used to warm NOTHING.
      //
      // Deliberately still ONE clip, not all of a character's spells: eager
      // loading is what produced the ~16GB flena incident (4 directions x
      // 3 spells). The others load
      // lazily on first cast via playSwing(), which was verified live on
      // 2026-09-04 — flena_ne_spell2 and memfis_back_spell2 both
      // arrived and played, with no "never finished loading" warning.
      const anim = swingClipFor(u.char, null);
      const spec = anim ? specOf(u.char, anim) : undefined;
      if (!anim || !spec) continue;
      let views: ViewName[];
      if (isDirectional(u.char)) {
        const foes = list.filter((o) => o.side !== u.side && !o.dead);
        // topPctToFloorY(topPct) — dirTo() takes floor-space, not raw DOM
        // top% (see its own doc comment); u.leftPct is unchanged (x is never
        // inverted, only the y-axis half of the bucket was wrong before).
        views = [...new Set(foes.map((o) =>
          dirTo(u.leftPct, topPctToFloorY(u.topPct), o.leftPct, topPctToFloorY(o.topPct))))];
        // No foes at all (degenerate list — never the boot call, which always
        // carries both sides): nothing to face, so keep the old behaviour
        // rather than warming nothing.
        if (!views.length) views = [defaultViewFor(u.char, u.side)];
      } else {
        views = [defaultViewFor(u.char, u.side)];
      }
      for (const view of views) {
        const key = sheetKey(u.char, anim, view);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, url: sheetUrl(u.char, anim, view), frameWidth: spec.frameWidth, frameHeight: spec.frameHeight, anim, char: u.char });
      }
    }
    return out;
  }

  export type SpriteUnit = {
    id: string;
    char: string;
    side: "ally" | "enemy";
    leftPct: number;
    topPct: number;
    scale: number;
    dead: boolean;
    /** Shown stunned - the stars over its head (spellFx.ts syncStuns). */
    stunned?: boolean;
    /** fraction of the OLD 170x204 box's height: box-bottom minus the
     *  CURRENT static <img>'s own visible-content bottom, at scale 1 */
    bottomPad: number;
    /** fraction of the OLD box's width: content-centre minus box-centre */
    xOffsetFrac: number;
    /** fraction of the OLD box's height that is visible character content */
    heightFrac: number;
    /** true for a unit whose left/top comes from a published Sprite Lab
     *  scene (Battle.svelte's Slot.official) — see positionFor()'s own
     *  comment on BOX_BOTTOM_CONST for why this changes the box-bottom
     *  formula. Defaults to false (every existing non-official caller is
     *  unaffected without passing this at all). */
    official?: boolean;
  };

  /** PHASE 2 — live position/scale for whichever ONE unit approachEngine.ts
   *  is currently driving, in the SAME percent-space `left%/top%` Battle.
   *  svelte's own (unchanged) `mover` uses — see that file's playApproach(),
   *  which now updates both from one closure. Percent-space (not pixels) so
   *  it can be substituted straight into a SpriteUnit before the existing
   *  buildRenderList() box-geometry math runs, with zero new conversion
   *  logic: the override IS just a different leftPct/topPct/scale for that
   *  one unit, for one frame. */
  export type SpriteOverride = { id: string; left: number; top: number; scale: number } | null;
  /** One unit the scene has not finished putting on screen, and why. The
   *  scene's own `_notDrawn()` is what builds these. */
  export type PendingUnit = { id: string; char: string; why: string };
  /** PHASE 2 — "play this unit's swing animation now" (fired once per
   *  attack, on approachEngine's own "arrived" event). `seq` is a plain
   *  incrementing counter so re-firing the SAME anim on the SAME unit twice
   *  in a row (e.g. two different units both attacking "attack") is still
   *  detected as two distinct requests — see the de-dupe in the $effect
   *  below. */
  /** `view` is optional — only set by Battle.svelte for a DIRECTIONAL
   *  character (isDirectional(char), e.g. flena: 4 independently-rendered
   *  atlases, no mirroring). When present it overrides which atlas the SWING
   *  itself plays; playSwing() still chains back to the unit's own stored/
   *  default view regardless (see that method's own doc comment). */
  /** `skillId` is the battle log's own id for the cast (null for a plain
   *  attack). Added 2026-09-21 for the spell VFX layer, which picks an
   *  archetype off it; nothing else reads it, and playSwing() never sees it —
   *  the clip the swing plays is still resolved in Battle.svelte. */
  /** `onStart`: called once, when the take really starts (or there is none to play) - playSwing(). */
  export type SwingRequest = { id: string; anim: string; seq: number; speed?: number; flipX?: boolean; view?: ViewName; skillId?: string | null; hits?: number; auraCue?: boolean; onStart?: () => void } | null;
  /** PHASE 2 — "fly a projectile from `id` to `targetId`" (Battle.svelte's
   *  own projectileRequest, see that file's doc comment on it). `tint` is a
   *  resolved 0xRRGGBB int or null — Battle.svelte resolves the attacker's
   *  element into a color; this scene never needs its own ELEMENT_GLOW
   *  copy. Same `seq`-based de-dupe as SwingRequest, same reason. */
  /** `targetIds` is the WHOLE beat's worth of targets (an AoE cast hits
   *  several at once and `targetId` is only the first of them). Optional so
   *  a caller that has nothing better still works — the scene falls back to
   *  `targetId` alone. */
  /** `onLand`: called once, when the shot has landed on its targets (or there is nothing to fly) - the hit
   *  waits for it (2026-10-12). `critIds`: who the hit crits, so the landing is drawn as a crit. */
  export type ProjectileRequest = { id: string; targetId: string; targetIds?: string[]; critIds?: string[]; kind: "arrow" | "bolt"; tint: number | null; speed: number; seq: number; onLand?: () => void } | null;
  /** Target reaction (2026-08-30) — play `hit` on every id in `ids` at once
   *  (Battle.svelte's own hitRequest, see that file's own doc comment for
   *  why this is a plural array, not one id like SwingRequest). Same
   *  `seq`-based de-dupe; a single seq covers the WHOLE batch — the ids that
   *  make up one beat's worth of survivors always fire together, never
   *  independently re-triggered. */
  export type HitRequest = { ids: string[]; critIds?: string[]; seq: number; speed?: number } | null;
  /** Killing blow (2026-08-30, round 2) — Battle.svelte's own deathRequest
   *  (see that file's doc comment): play `dead` once on every id in `ids`,
   *  holding the last frame (never chained back to idle — see playDeath()'s
   *  own doc comment in BattleSpriteScene.js for why). Same array/seq shape
   *  and de-dupe reasoning as HitRequest — a killing AoE beat can defeat
   *  several units at once. */
  export type DeathRequest = { ids: string[]; critIds?: string[]; seq: number; speed?: number } | null;
  /** Killing-blow hook (2026-08-31, infrastructure only) — Battle.svelte's
   *  own killingBlowRequest, fired ONCE per battle-ending beat (never per
   *  victim, never re-fired for a normal mid-battle kill). `victimIds` is
   *  always an array even for one victim, mirroring DeathRequest's own
   *  ids shape. The scene-side effect is a PLACEHOLDER — see
   *  playKillingBlowPlaceholder() in BattleSpriteScene.js, the one place to
   *  swap it for a real cinematic later. */
  export type KillingBlowRequest = {
    attackerId: string | null;
    skillId: string | null;
    victimIds: string[];
    outcome: "win" | "lose" | "draw";
    seq: number;
  } | null;

  /** THE KILLCAM (2026-10-09, look "B - hit-stop") - Battle.svelte's
   *  killcamRequest, fired once with the hit that carries the last death of a
   *  wave or of the battle (combat/killcam.ts). `live` is Battle.svelte's own
   *  object: the scene writes `live.startedAt` when the blow lands, and both
   *  sides read the same curve from it at `live.pace`, so the clocks cannot part. */
  export type KillcamRequest = {
    victimIds: string[];
    attackerId: string | null;
    seq: number;
    live: { startedAt: number; pace: number };
  } | null;

  /** Spell VFX only — Battle.svelte's own castRequest, for the casts that
   *  never walk and therefore never fire a SwingRequest (a heal, an ally
   *  buff, a self buff). See that file's doc comment on it. */
  export type CastRequest = { id: string; skillId: string | null; seq: number; speed?: number } | null;
  /** What landed ON fighters in one moment (spellLooks.js fxItemsFor). */
  export type EffectRequest = { items: { kind: string; id: string; stat?: string; tick?: string }[]; seq: number; speed?: number } | null;

  let {
    units = [] as SpriteUnit[],
    override = null as SpriteOverride,
    swingRequest = null as SwingRequest,
    hitRequest = null as HitRequest,
    deathRequest = null as DeathRequest,
    projectileRequest = null as ProjectileRequest,
    killingBlowRequest = null as KillingBlowRequest,
    killcamRequest = null as KillcamRequest,
    castRequest = null as CastRequest,
    effectRequest = null as EffectRequest,
    /** The spell effect layer (spellVfx.js). On in every battle since
     *  2026-10-06 - until then it was the account's devTools flag, so no
     *  player ever saw a spell's effects. With it false this scene draws
     *  exactly what it drew before that layer existed. */
    spellVfx = true,
    /** The map's light on this canvas (groundShadow.ts ShadowLight), or null: every shadow straight down. */
    shadowLight = null as ShadowLight | null,
    /** A published scene's own shadow (Sprite Lab's opacity and size), or null: the defaults. */
    shadowStyle = null as { opacity: number; size: number } | null,
    /** Bare monster ids a LATER wave of this same battle will need — see
     *  buildWarmList() above. Read ONCE, right after boot (see onMount) —
     *  this component is destroyed+recreated for every new battle/fight
     *  (App.svelte's phase chain), so there's no later-change case to react
     *  to within one mount's own lifetime. */
    futureWaveHeroIds = [] as string[],
    /** Fires ONCE when wave 1 is genuinely on screen — see the scene's own
     *  notifyWhenDrawn(). Same shape as WorldMapScene's `onReady` and
     *  ChestScene's `onOpened`/`onNoWebgl`: a plain callback prop, and like
     *  those it ALSO fires on every failure path (no WebGL, a boot throw), so
     *  a caller holding a loading screen can never be left waiting forever.
     *  This is the first thing this component has ever sent upwards. */
    onSpritesReady = undefined as (() => void) | undefined,
    /** 0..1 for the first sheet batch only, for that same loading screen. */
    onLoadProgress = undefined as ((p: number) => void) | undefined,
    /** What the scene is still waiting for, while onSpritesReady has not
     *  fired. Pushed on every pass that is not yet ready, so the holder of the
     *  loading screen can say WHICH unit stalled if its ceiling expires. */
    onPendingUnits = undefined as ((pending: PendingUnit[]) => void) | undefined,
    /** A live PvP fight, whose turns run on the server's clock: the cover does not wait for the effect layer. */
    liveClock = false,
    /** Where each fighter can be pressed, by unit id (hitShape.ts) - its idle
     *  silhouette laid over the frame it is drawn in, in this layer's px.
     *  Pushed whenever a box changes; a unit whose sheet is not on the GPU yet
     *  has none. */
    onHitBoxes = undefined as ((boxes: Record<string, HitBox>) => void) | undefined,
  }: {
    units?: SpriteUnit[]; override?: SpriteOverride; swingRequest?: SwingRequest; hitRequest?: HitRequest;
    deathRequest?: DeathRequest; projectileRequest?: ProjectileRequest; killingBlowRequest?: KillingBlowRequest;
    killcamRequest?: KillcamRequest;
    castRequest?: CastRequest;
    effectRequest?: EffectRequest;
    futureWaveHeroIds?: string[];
    spellVfx?: boolean;
    shadowLight?: ShadowLight | null;
    shadowStyle?: { opacity: number; size: number } | null;
    onSpritesReady?: () => void;
    onLoadProgress?: (p: number) => void;
    onPendingUnits?: (pending: PendingUnit[]) => void;
    liveClock?: boolean;
    onHitBoxes?: (boxes: Record<string, HitBox>) => void;
  } = $props();
  // one stable function, so the scene is handed it once and never told to report afresh
  const hitBoxListener = (boxes: Record<string, HitBox>) => onHitBoxes?.(boxes);

  let container = $state<HTMLDivElement | null>(null);
  let noWebgl = $state(false);
  let ready = $state(false);
  let game: any = null;
  // A THUNK, not a cached value — game.scene.getScene() called synchronously
  // right after game.scene.add(key, Class, true) returns null (the scene
  // isn't queryable until Phaser's SceneManager processes its own add queue
  // on a later tick; confirmed live). Same pattern as every other Phaser
  // wrapper in this project that needs a post-boot handle (CombatHudScene.
  // svelte's `sceneRef`): call sceneRef() fresh every time, never snapshot
  // the result once.
  let sceneRef: (() => any) | null = null;

  // FAST-PATH TRACKING (2026-08-25 syncUnits-100x/s bugfix). `lastUnitsRef`/
  // `lastOverrideId` record what the MOST RECENT FULL resync() actually ran
  // against — the $effect below compares against these to decide whether a
  // re-run is a real state TRANSITION (units list changed, or the override
  // TARGET changed — always needs the full path) or just the same unit's
  // position moving frame-to-frame during an approach (the fast path).
  // `lastRenderList` is the full path's own last pixel-space output, reused
  // by the fast path so it never needs to re-do a character's sheet/feet
  // lookups — those are static per (char,view) and don't change with
  // position. ALWAYS overwritten on every full resync() (never just
  // populated once) — a stale cache here would let the fast path move a
  // sprite using another unit's now-outdated geometry.
  let lastUnitsRef: SpriteUnit[] | null = null;
  let lastOverrideId: string | null = null;
  let lastRenderList: any[] = [];

  // the fixed box HeroArt.svelte's <img> is always rendered at (size=170
  // hardcoded in Battle.svelte's fighter snippet, height = size*1.2)


  /** SpriteUnit[] (percent/fraction space) -> the pixel-space list
   *  BattleSpriteScene.syncUnits() consumes. Pure — no Phaser access. */
  export function buildRenderList(list: SpriteUnit[], containerW: number, containerH: number) {
    const out: any[] = [];
    for (const u of list) {
      const view = defaultViewFor(u.char, u.side);
      const spec = specOf(u.char, "idle");
      if (!spec) continue; // no idle sheet at all — shouldn't happen for a hasSheet() unit
      const feet = feetOf(u.char, view);
      // horizontal twin of `feet`: the column the character actually stands
      // on. 0.5 (frame centre) is WRONG for a packed character — the frame's
      // width comes from the shared crop box, whose centre is set by whichever
      // animation reaches furthest, not by the character. See
      // heroAnims.ts's HeroSheets.originX.
      const originX = originXOf(u.char, view);
      const cf = charFracOf(u.char, view) || 1;
      const frames = framesOf(u.char, "idle", view);
      const rate = fpsOf(u.char, "idle", view);
      const url = sheetUrl(u.char, "idle", view);

      const { x, y: feetY, scale: spriteScale } = positionFor(u, spec.frameHeight, cf, containerW, containerH);

      out.push({
        id: u.id, char: u.char, view, x, y: feetY, scale: spriteScale, feetOf: feet,
        originX,
        dead: u.dead, stunned: !!u.stunned, sheetUrl: url, frameWidth: spec.frameWidth, frameHeight: spec.frameHeight,
        frames, frameRate: rate,
        // PHASE 2: heroAnims.ts's OWN key format (not an ad-hoc prefix) — see
        // this file's own header comment + BattleSpriteScene.js's header
        // comment for why: playAnim() computes this same key internally from
        // sprite.getData("char")/.getData("view"), so the two must agree.
        key: sheetKey(u.char, "idle", view),
        side: u.side,
      });
    }
    return out;
  }

  /** FULL PATH — recomputes every unit's texture/animation-state/dead-visual/
   *  bob AND position. This is the ONLY path allowed to touch anything other
   *  than position (see fastPositionUpdate below), so every genuine state
   *  transition (units list changed, override activated/deactivated/
   *  retargeted, container resized) must go through here. */
  function resync() {
    const scene = sceneRef?.();
    if (!scene || !container) return;
    // The spell layer's gate is applied HERE as well as from its own effect.
    // `ready` flips the moment game.scene.add() returns, and Phaser's
    // SceneManager boots asynchronously — this file's own comment above that
    // add() says so — so getScene() can still answer null on the pass the
    // effect runs, and an effect that depends only on `spellVfx` and `ready`
    // never runs again to find out. Measured: the gate ran once with
    // `hasScene: false` and the layer stayed off for the whole battle.
    // setSpellVfx() is idempotent, so calling it on every resync costs a
    // comparison.
    scene.setSpellVfx(spellVfx);
    // the same reason: a scene that booted after its effect ran still gets the map's light
    scene.setShadowLight?.(shadowLight);
    scene.setShadowStyle?.(shadowStyle);
    if (scene._hitBoxListener !== hitBoxListener) scene.setHitBoxListener?.(hitBoxListener);
    // PHASE 2: fold the live approach override (if any) into the ONE unit it
    // targets BEFORE the existing box-geometry math runs — buildRenderList()
    // itself is unchanged; from its own point of view this is just a
    // different leftPct/topPct/scale for that unit, same as any other
    // battle-state-driven position change (e.g. a new wave).
    const effective = override
      ? units.map((u) => (u.id === override.id ? { ...u, leftPct: override.left, topPct: override.top, scale: override.scale } : u))
      : units;
    const rendered = buildRenderList(effective, container.clientWidth, container.clientHeight);
    // ALWAYS overwritten here, on every full resync — see the fields' own
    // doc comment above for why a stale/once-only cache would be wrong.
    lastRenderList = rendered;
    lastUnitsRef = units;
    lastOverrideId = override?.id ?? null;
    scene.syncUnits(rendered, override?.id ?? null);
  }

  /** FAST PATH — repositions ONLY the currently-overridden unit, reusing
   *  `lastRenderList`'s cached sheet/feet data instead of re-deriving it.
   *  Never a silent no-op: if this unit has no cached entry yet (no full
   *  resync has run for it since it appeared), falls back to a full
   *  resync() instead of dropping the position update. */
  function fastPositionUpdate(ov: { id: string; left: number; top: number; scale: number }) {
    const scene = sceneRef?.();
    if (!scene || !container) return;
    const src = units.find((u) => u.id === ov.id);
    const cached = lastRenderList.find((r) => r.id === ov.id);
    if (!src || !cached) { resync(); return; }
    const view = defaultViewFor(src.char, src.side);
    const cf = charFracOf(src.char, view) || 1;
    const { x, y, scale } = positionFor(
      { leftPct: ov.left, topPct: ov.top, scale: ov.scale, bottomPad: src.bottomPad, xOffsetFrac: src.xOffsetFrac, heightFrac: src.heightFrac, official: src.official },
      cached.frameHeight, cf, container.clientWidth, container.clientHeight,
    );
    scene.updateOverridePosition(ov.id, x, y, scale);
  }

  /**
   * Resolves on the next animation frame — OR a short timeout, whichever
   * fires first. A plain `requestAnimationFrame` never fires at all on a
   * backgrounded/hidden tab (measured live: 0 fps while document.hidden —
   * the same fact already documented on Battle.svelte's own playApproach()
   * tick loop), which would otherwise strand the two poll loops below
   * forever and leave the scene permanently empty.
   */
  function nextTick(): Promise<void> {
    return new Promise((r) => {
      let done = false;
      const go = () => { if (!done) { done = true; r(); } };
      requestAnimationFrame(go);
      setTimeout(go, 100);
    });
  }

  onMount(() => {
    /** False once the battle left the page: a boot still loading Phaser then takes no kept game and builds none. */
    let alive = true;
    let ro: ResizeObserver | null = null;
    let offFieldZoom: (() => void) | null = null;
    (async () => {
      const probe = document.createElement("canvas");
      const gl = (probe.getContext("webgl") || probe.getContext("experimental-webgl")) as WebGLRenderingContext | null;
      // No WebGL: nothing will ever be drawn, so release any loading screen
      // immediately rather than making it wait out its own timeout (same as
      // WorldMapScene's own fallback calling onReady?.()).
      if (!gl || !container) { noWebgl = true; onSpritesReady?.(); return; }
      gl.getExtension("WEBGL_lose_context")?.loseContext();

      const Phaser = (await import("phaser")).default;
      (globalThis as any).Phaser = Phaser;
      const { BattleSpriteScene } = await import("./BattleSpriteScene.js");
      // the sheets decoded off the main thread, and let go once on the GPU (phaserBitmaps.ts)
      installBitmapImages(Phaser);
      if (!alive || !container) return;

      // scale config matches WorldMapScene.svelte's own proven Scale.RESIZE
      // setup exactly (width/height:"100%", NO_CENTER) — Phaser's own
      // internal resize handling then tracks the container on its own; a
      // SEPARATE manual game.scale.resize() call from an external
      // ResizeObserver (tried first) produced a renderer hang under live
      // testing (reproduced twice, on two different fresh tabs, right after
      // this scene mounted) — almost certainly the two resize mechanisms
      // fighting each other. The ResizeObserver kept below only re-runs
      // resync() (recomputes sprite pixel positions), it never touches
      // game.scale itself.
      // THE GAME OF THE LAST BATTLE, when there was one (keptGame.ts): its context, shaders and textures
      // are still there, and only the scene below is new
      game = takeKeptGame(KEPT_SLOT, container) ?? new Phaser.Game({
        type: Phaser.AUTO,
        parent: container,
        transparent: true,
        scale: {
          mode: Phaser.Scale.RESIZE,
          parent: container,
          width: "100%",
          height: "100%",
          autoCenter: Phaser.Scale.NO_CENTER,
        },
        banner: false,
        render: { antialias: true, roundPixels: true, mipmapFilter: "LINEAR_MIPMAP_LINEAR" },
        // REAL TIME, NOT SMOOTHED (2026-10-11, battleClock.ts): Battle.svelte times every hit, shot and sound on
        // the real clock, and Phaser's delta smoothing spread a long frame over the next ten - a take that had just
        // started jumped from f1 to f9 in 46 ms of real time on every first cast of a battle
        fps: { ...BATTLE_FPS },
      });
      // this game's image files decoded by createImageBitmap; a figure's sheet (2 Mpx and over) let go once
      // uploaded, its click shape sampled from the decoded pixels first when it is an idle sheet
      const thisGame = game;
      useBitmapImages(game, {
        minPixels: 2_000_000,
        beforeRelease: (key, bitmap, file) => {
          const fw = file.config?.frameWidth, fh = file.config?.frameHeight;
          if (fw && fh && sceneRef?.()?._wantsHitSample?.(key)) keepHitSample(thisGame, key, hitSample(bitmap, fw, fh));
        },
      });
      // Phaser's SceneManager boots ASYNCHRONOUSLY — game.scene.add() right
      // after `new Phaser.Game(...)` silently no-ops until 'ready' fires
      // (same gotcha as every other Phaser wrapper in this project).
      const bootedGame = game;
      await new Promise<void>((resolve) => {
        if (bootedGame.isBooted) { resolve(); return; }
        bootedGame.events.once("ready", () => resolve());
        setTimeout(resolve, 3000);
      });
      if (!game) return; // unmounted while booting

      // The key passed to add() only matters if the Scene's own constructor
      // doesn't already call super(key) — BattleSpriteScene's does
      // (super("BattleSpriteScene")), and Phaser's SceneManager registers it
      // under THAT key regardless of what's passed here.
      const SCENE_KEY = "BattleSpriteScene";
      game.scene.add(SCENE_KEY, BattleSpriteScene, true);
      const bootedGame2 = game;
      sceneRef = () => bootedGame2?.scene.getScene(SCENE_KEY);
      ready = true;
      // Read by Try Spells and the tools (battle_positions, figure_scale),
      // never by the game: not in a release build.
      if (DEV_SCENES) (window as any).__battleSprites = {
        game, scene: sceneRef, buildRenderList, resync, fastPositionUpdate,
        // verification helper for the 2026-08-25 syncUnits-100x/s bugfix —
        // not used by any production code path.
        fastPathStats: () => ({ lastOverrideId, unitsUnchangedSinceLastFullResync: units === lastUnitsRef, cachedUnitCount: lastRenderList.length }),
      };

      // Only re-syncs sprite PIXEL POSITIONS on a container-size change —
      // never touches game.scale itself (Scale.RESIZE already does that on
      // its own; see the config comment above for why a second, competing
      // resize call is what hung the renderer).
      ro = new ResizeObserver(() => {
        if (!game || !container) return;
        resync();
      });
      ro.observe(container);

      // The scene added above isn't queryable via getScene() until Phaser's
      // SceneManager processes its own add-queue on a LATER tick (confirmed
      // live: game.scene.getScene(key) called synchronously right after
      // .add() returns null every time). Poll a few ticks rather than assume
      // one is always enough.
      for (let i = 0; i < 20 && !sceneRef?.(); i++) await nextTick();
      // the painted effects this battle loads before its cover goes (paintedPlan.ts): the later waves' fighters
      // too, so a wave 2 boss's first cast has its files; wave 1's come from syncUnits
      sceneRef?.()?.planPainted?.(futureWaveHeroIds);
      // THE FIELD'S SCALE (combat/fieldZone.ts, 2026-10-13). This layer lives in Battle's field, a
      // 1920x1080 box drawn scaled into the window. Scale.RESIZE sizes the drawing buffer from the
      // DRAWN box (getBoundingClientRect), so the canvas is sharp at any scale; every position the
      // scene is handed is in the field's LAYOUT px (container.clientWidth/Height). The camera's
      // zoom is the one between the two, anchored at the corner: world px = field px, always.
      // 1 wherever the field is not scaled (1920x1080, the phone's stage, Spell Lab's bench).
      const syncFieldZoom = () => {
        const cam = sceneRef?.()?.cameras?.main;
        const layoutW = container?.clientWidth ?? 0;
        if (!cam || !game || !(layoutW > 0) || !(game.scale.width > 0)) return;
        cam.setOrigin(0, 0);
        cam.setZoom(game.scale.width / layoutW);
      };
      syncFieldZoom();
      game.scale.on("resize", syncFieldZoom);
      offFieldZoom = () => bootedGame2?.scale?.off?.("resize", syncFieldZoom);
      // Registered BEFORE the resync loop below: with every sheet already in
      // memory (Play Again) the very first resync() draws everything and
      // flushes this synchronously — registering afterwards would miss it.
      sceneRef?.()?.notifyWhenDrawn(() => onSpritesReady?.(), (p) => onLoadProgress?.(p), (u) => onPendingUnits?.(u), { skipEffects: liveClock });
      // The `units` PROP can also still read empty for a tick or two right
      // here (found live: a resync() called the instant the scene becomes
      // queryable can race Svelte's own prop propagation from Battle.svelte's
      // spriteUnits — a resync() moments later, from a completely separate
      // call, always saw the correct list). Belt-and-suspenders: resync
      // across a few more ticks too, not just once, rather than depend
      // solely on the units-changed $effect below catching a LATER,
      // unrelated change (a battle screen no one has interacted with yet has
      // no other reason for `units` to change again soon).
      for (let i = 0; i < 10; i++) { resync(); await nextTick(); }
      // 2026-08-29 warmUp fix: kick off the LATER-wave pre-warm, deliberately
      // AFTER the resync loop above, not before it.
      //
      // ORDER MATTERS, and getting it wrong is invisible: the first resync()
      // is what queues wave 1's own sheets — the ones the player is looking at
      // an empty arena waiting for. Calling warmChars() ahead of it found
      // `_loaderBusy === false` (nothing had loaded yet), so it opened its own
      // loader batch for wave 2+ FIRST, and wave 1's sheets were then appended
      // behind that prefetch — the critical path queued behind the optimisation
      // it exists to hide. Called here, wave 1's batch is already in flight, so
      // `_loaderBusy` is true and this correctly defers itself into
      // `_warmQueue` until that batch completes (or, if wave 1 was fully
      // cached and never queued anything, it simply starts right away — also
      // correct, there is nothing to compete with).
      //
      // Late is free: this has the whole of wave 1's fight to finish, and it
      // never blocks anything. A no-op call (empty list — PvP, Tower, a
      // single-wave dungeon) costs nothing.
      //
      // 2026-08-30 rhythm fix — the CURRENT wave's own swing sheets are
      // queued FIRST, ahead of this future-wave idle call: `_loaderBusy`
      // means whichever warmChars() call runs first gets the loader, the
      // other defers into `_warmQueue` (FIFO) until it's free. A unit's own
      // first attack can land within seconds; this future-wave idle warm
      // already has the whole of wave 1's fight to finish either way, so it
      // loses nothing by queueing second.
      sceneRef?.()?.warmChars(buildSwingWarmList(units));
      sceneRef?.()?.warmChars(buildWarmList(futureWaveHeroIds));
    })().catch((e) => {
      console.error("[battle-sprites] scene failed", e);
      onSpritesReady?.(); // never strand a caller's loading screen on a boot error
    });

    return () => {
      alive = false;
      ro?.disconnect();
      offFieldZoom?.();
      // parked for the next battle (keptGame.ts) when it can be - its scene goes, its textures stay within the
      // budget, the painted effects and the effect sheets always; anything else is destroyed as before
      const kept = !!game && keepGame(KEPT_SLOT, game, "BattleSpriteScene", keptBudgetBytes(), keptMayDrop);
      if (!kept && game) destroyGame(game);
      game = null;
      sceneRef = null;
      ready = false;
      lastUnitsRef = null;
      lastOverrideId = null;
      lastRenderList = [];
    };
  });

  // 2026-08-25 syncUnits-100x/s bugfix: this used to call the FULL resync()
  // unconditionally on every re-run — and Battle.svelte's own approach
  // engine reassigns `override` (a fresh {id,left,top,scale} object) on
  // EVERY animation frame of an in-flight approach, so this effect (and the
  // full per-unit texture/anim-state/dead-visual/bob work inside resync())
  // was firing up to ~100x/sec, measured live, for the ENTIRE unit list even
  // though only one unit's position had actually changed. That's what was
  // cutting swings short and corrupting idle playback — see syncUnits()'s
  // own doc comment.
  //
  // Now: a genuine state TRANSITION (the `units` list itself changed, or the
  // override TARGET changed — activated, deactivated, or switched to a
  // different unit) still goes through the full resync(). The common case
  // during an approach — same unit, only its left/top/scale moved this
  // frame — takes the fast position-only path instead.
  $effect(() => {
    const currentUnits = units;
    const currentOverrideId = override?.id ?? null;
    if (!ready) return;
    const isTransition = currentUnits !== lastUnitsRef || currentOverrideId !== lastOverrideId;
    if (isTransition) {
      resync();
    } else if (override) {
      fastPositionUpdate(override);
    }
  });

  // SPELL VFX — the layer's gate. Forwarded whenever it or `ready` changes,
  // and AGAIN from resync() (see there), because this effect alone can fire
  // while getScene() is still empty and then never fire again. Idempotent, so
  // whichever of the two lands first does the work and the other is a no-op.
  $effect(() => {
    const on = spellVfx;
    if (!ready) return;
    sceneRef?.()?.setSpellVfx(on);
  });

  $effect(() => {
    const light = shadowLight, style = shadowStyle;
    if (!ready) return;
    sceneRef?.()?.setShadowLight?.(light);
    sceneRef?.()?.setShadowStyle?.(style);
  });

  // PHASE 2 — dedupe by `seq`, not object identity: Battle.svelte constructs
  // a fresh {id,anim,seq} object on every request, so tracking the object
  // itself would refire on any unrelated re-render that happens to touch the
  // same $state variable.
  let lastSwingSeq = -1;
  $effect(() => {
    const req = swingRequest;
    if (!req || req.seq === lastSwingSeq) return;
    lastSwingSeq = req.seq;
    const scene = ready ? sceneRef?.() : null;
    // no scene to play it on (not booted yet, no WebGL): there is no take to wait for. It used to wait for
    // `ready` unhandled and play once the scene came up - a take long after its own beat.
    if (!scene) { req.onStart?.(); return; }
    // The spell's own cast, from the same signal and AFTER the swing, so the
    // animation is never gated on it; at the swing's own speed - and as the take
    // starts, not before, when its sheet is still loading. A no-op with the layer off.
    // `hits`: how many blows the take lands, each drawn where it lands
    // THE TAKE'S START IS REPORTED FIRST (2026-10-11): Battle times the hits, the hold and the cast's sound from
    // the moment it hears it, and a character's first spellCast builds its effects' textures - recorded in Try
    // Spells, ~400 ms of it before the start was reported, so every first cast of a battle landed its hits (and
    // loosed its shot) 200-300 ms after the take's own frame: Hanca's ball at f43 for f29, Longbo's arrow at f57
    // for f48 (main had it too); the same cast again was on time.
    scene.playSwing(req.id, req.anim, req.speed ?? 1, req.flipX ?? false, req.view ?? null, req.auraCue ?? true, () => {
      req.onStart?.();
      scene.spellCast(req.id, req.skillId ?? null, req.speed ?? 1, req.hits ?? 1);
    });
  });

  // Target reaction — same seq-dedupe pattern as swingRequest above, one seq
  // for the WHOLE ids array (a beat's worth of survivors always fires as one
  // batch). playSwing() itself already handles a missing "hit" sheet (silent
  // no-op) and a sprite mid-other-animation (sprite.play() just replaces
  // it) — nothing extra needed here beyond looping the ids.
  let lastHitSeq = -1;
  $effect(() => {
    const req = hitRequest;
    if (!req || !ready || req.seq === lastHitSeq) return;
    lastHitSeq = req.seq;
    const scene = sceneRef?.();
    if (!scene) return;
    for (const id of req.ids) scene.playSwing(id, "hit", req.speed ?? 1, false);
    // Same moment, same ids: where the blow landed on whoever survived it.
    scene.spellStrike(req.ids, req.critIds ?? []);
  });

  // Killing blow — same seq-dedupe pattern as hitRequest above. playDeath()
  // itself handles a missing "dead" sheet (silent no-op, syncUnits()'s own
  // static dead-visual stays the fallback) and a sprite that doesn't exist
  // yet (defensive, shouldn't happen — Battle.svelte's own markDying() keeps
  // the unit in the render list for this exact reason).
  let lastDeathSeq = -1;
  $effect(() => {
    const req = deathRequest;
    if (!req || !ready || req.seq === lastDeathSeq) return;
    lastDeathSeq = req.seq;
    const scene = sceneRef?.();
    if (!scene) return;
    for (const id of req.ids) scene.playDeath(id, req.speed ?? 1);
    // A unit that DIED to this blow is deliberately absent from hitRequest
    // (see Battle.svelte's own doc comment on it), so without this line a
    // killing blow would be the one blow with no effect where it landed. The
    // scene collects both signals for a frame and draws them once.
    scene.spellStrike(req.ids, req.critIds ?? []);
  });

  // Killing-blow hook (2026-08-31) — same seq-dedupe pattern as the requests
  // above. The scene-side effect is a placeholder (see
  // playKillingBlowPlaceholder() in BattleSpriteScene.js) — this $effect's
  // own job is only "forward the request once," never the visual itself.
  let lastKillingBlowSeq = -1;
  $effect(() => {
    const req = killingBlowRequest;
    if (!req || !ready || req.seq === lastKillingBlowSeq) return;
    lastKillingBlowSeq = req.seq;
    sceneRef?.()?.playKillingBlowPlaceholder(req);
  });

  // The killcam - same seq-dedupe as every request above.
  let lastKillcamSeq = -1;
  $effect(() => {
    const req = killcamRequest;
    if (!req || !ready || req.seq === lastKillcamSeq) return;
    lastKillcamSeq = req.seq;
    sceneRef?.()?.killcam(req);
  });

  // PHASE 2 — same de-dupe-by-seq pattern as swingRequest above, kept
  // separate so a projectile can never be confused with (or gated on) the
  // swing-animation request it always fires alongside.
  let lastProjectileSeq = -1;
  $effect(() => {
    const req = projectileRequest;
    if (!req || req.seq === lastProjectileSeq) return;
    lastProjectileSeq = req.seq;
    // no scene to fly it in (not booted yet, no WebGL): nothing is in the air, the hit lands now
    const scene = ready ? sceneRef?.() : null;
    if (!scene) { req.onLand?.(); return; }
    scene.fireProjectile(req.id, req.targetId, req.kind, req.tint, req.speed, req.targetIds ?? null, req.onLand ?? null, req.critIds ?? null);
  });

  // The cast with no swing — same seq-dedupe as every request above. The
  // scene's spellCast() is reached from here and from the swing effect; which
  // one fires depends on whether the cast had an enemy to walk to, and a beat
  // never takes both branches.
  let lastCastSeq = -1;
  $effect(() => {
    const req = castRequest;
    if (!req || !ready || req.seq === lastCastSeq) return;
    lastCastSeq = req.seq;
    sceneRef?.()?.spellCast(req.id, req.skillId, req.speed ?? 1);
  });

  // What landed on fighters - same seq-dedupe as every request above.
  let lastEffectSeq = -1;
  $effect(() => {
    const req = effectRequest;
    if (!req || !ready || req.seq === lastEffectSeq) return;
    lastEffectSeq = req.seq;
    sceneRef?.()?.spellEffects(req.items, req.speed ?? 1);
  });
</script>

<div class="spritelayer" bind:this={container}>
  {#if noWebgl}
    <!-- no fallback UI needed: units without a Phaser sprite already show
         their normal <HeroArt> <img> (HeroArt.svelte's own dispatch never
         hides the <img> unless THIS scene actually drew something over it —
         since nothing renders here, the DOM path is simply what's visible,
         same as before this whole feature existed). -->
  {/if}
</div>

<style>
  .spritelayer {
    position: absolute;
    inset: 0;
    z-index: 2;
    pointer-events: none;
  }
  /* Scale.RESIZE sizes the drawing BUFFER; this forces the canvas element's
     own CSS box to track the wrapper too (same rule WorldMapScene.svelte
     uses for the same reason). */
  .spritelayer :global(canvas) {
    display: block;
    width: 100% !important;
    height: 100% !important;
  }
</style>
