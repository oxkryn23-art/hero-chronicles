// ===========================================================================
//  spellVfx.js — the spell effect layer of the real battle (in every battle
//  since 2026-10-06; until then only an account with devTools saw it).
//
//  A port of the MECHANICS of the developer's own Phaser sandbox scene
//  (Spell.js, never committed here): the sheet table, the per-element "feel",
//  the fixed-duration flight that makes an AoE land in one frame, and the six
//  shapes a cast is built out of. What is NOT ported is its stage — the
//  sandbox drew its own grey placeholder figures on its own floor, and this
//  file draws nothing of its own: every position and every size comes from the
//  fighter that is actually on screen.
//
//  THREE THINGS THE SANDBOX DID THAT THIS FILE DELIBERATELY DOES NOT:
//
//   1. Its own additive blend. `separateAddBlend()` from ../phaserBlend.js is
//      the one this client uses, and phaserRendering.test.ts fails on any
//      other. The sandbox's own copy also used `[ONE, ONE, ONE, ONE]` for
//      alpha, where this repo's uses ONE_MINUS_SRC_ALPHA — see that file.
//   2. Its own depth floor. The sandbox mapped depth to screen y because its
//      figures were drawn by itself; here the fighters are already depth
//      sorted by their feet (`Math.round(u.y)`), so an effect takes its depth
//      from the sprite it belongs to and offsets from there.
//   3. Its own scale. `TUNE.farScale` reproduced the battle's perspective by
//      hand. The real battle already applies it (battleFloor.ts's depth
//      scale, BOSS_SCALE, a published map's own per-slot scale), and all of
//      it is already inside the target's own displayed body height — so the
//      one number this file scales by is that height over the height the
//      sandbox was tuned against.
//
//  COLOUR. Every sheet is white. The element is applied with setTint() and
//  nothing else, which is what lets one shape serve all eight elements.
// ===========================================================================
import { separateAddBlend } from "../phaserBlend";
import { CUT_BAND_WIDTH, CUT_EASE, cutDrawMs } from "./elementFx";
import { halfArcAt } from "./spellLooks";
import { ELEMENT_GLOW } from "../elementGlow";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { variantBaseOf } from "../../../../src/game/variants";

/** Where the sheets live. */
export const FX_DIR = "/vfx/fx/";

/**
 * The frame geometry of each sheet. `n` is the frame count, so a sheet's file
 * must be `w * n` wide and `h` tall — which is exactly what `verifySheets()`
 * below checks against the decoded image, since a wrong frameWidth does not
 * fail to load, it silently slices the strip into the wrong frames.
 *
 * REGENERATED 2026-09-21 (v2). Every frame grew TALLER — no width moved — so
 * that no artwork touches a cell edge: a cut edge shows as a rectangle under
 * an additive blend (vfxFrameEdges.test.ts keeps the margin). The
 * padding is symmetric (measured: top and bottom margins equal on 13 of the
 * 14, 23/22 on slash), which is why every effect drawn at the default centre
 * origin is unaffected. The two drawn at an origin measured off the frame's
 * own height are not — see FLAME_ORIGIN_Y / COLUMN_ORIGIN_Y.
 */
export const SHEETS = {
  flame_burst_a:  { w: 128, h: 342, n: 8  },
  flame_burst_b:  { w: 128, h: 265, n: 8  },
  proj_launch:    { w: 146, h: 243, n: 7  },
  proj_core:      { w: 128, h: 134, n: 8  },
  proj_core_alt:  { w: 128, h: 182, n: 8  },
  impact_burst_a: { w: 102, h: 235, n: 10 },
  impact_burst_b: { w: 102, h: 207, n: 10 },
  ring_a:         { w: 146, h: 175, n: 7  },
  ring_b:         { w: 170, h: 206, n: 6  },
  cast_circle_a:  { w: 170, h: 216, n: 6  },
  cast_circle_b:  { w: 128, h: 172, n: 8  },
  column:         { w: 113, h: 386, n: 9  },
  slash:          { w: 170, h: 266, n: 6  },
  spark:          { w: 170, h: 156, n: 6  },
};

/**
 * LOOPING IS A PROPERTY OF THE ROLE, NOT OF THE SHEET.
 *
 * Every sheet is registered twice — `<key>` playing once and `<key>@loop`
 * repeating — because which of the two a draw wants depends on what it is
 * being used FOR: a projectile's core loops for as long as the shot is in the
 * air, and the same sheet used as an impact burst must play once and stop.
 * Before Sprite Lab could swap the assets those two sets never overlapped, so
 * a set of sheet names was enough; now any sheet can be either.
 */
export const LOOP_SUFFIX = "@loop";
const loopKey = (key) => `${key}${LOOP_SUFFIX}`;

/**
 * Per-element motion, straight from the sandbox. `rise` is the trail's own
 * gravity (negative floats up), `arc` multiplies the flight's bow, `spin`
 * turns the core as it travels, `jitter` shakes it, and `core` picks which of
 * the two projectile sheets it flies as.
 */
export const FEEL = {
  fire:      { rise: -50, jitter: 0,  spin: 0,   arc: 1.0, core: "proj_core" },
  water:     { rise:  30, jitter: 0,  spin: 0,   arc: 1.3, core: "proj_core" },
  wind:      { rise: -15, jitter: 3,  spin: 0.6, arc: 0.7, core: "proj_core_alt" },
  earth:     { rise:  70, jitter: 0,  spin: 0,   arc: 1.7, core: "proj_core_alt" },
  ice:       { rise:  10, jitter: 0,  spin: 0,   arc: 0.9, core: "proj_core_alt" },
  lightning: { rise:   0, jitter: 16, spin: 0,   arc: 0.0, core: "proj_core" },
  light:     { rise: -30, jitter: 0,  spin: 0,   arc: 0.6, core: "proj_core" },
  dark:      { rise: -10, jitter: 6,  spin: 0.3, arc: 1.1, core: "proj_core_alt" },
};
const NEUTRAL_FEEL = FEEL.light;

/**
 * THE HEIGHT THE SANDBOX WAS TUNED AGAINST (its own `FIG_H`). Every size in
 * TUNE below is a multiple of a sheet's own pixels, chosen against a figure
 * this tall — so dividing a real fighter's displayed body height by this
 * carries the effect-to-fighter PROPORTION over unchanged, whatever the row,
 * the boss scale or a published map's own slot scale did to that fighter.
 */
export const FIG_H_REF = 150;

/**
 * THE TWO ORIGINS THAT ARE A FRACTION OF THE FRAME, and so moved when the v2
 * sheets grew taller.
 *
 * Everything else is drawn at Phaser's default centre origin, which symmetric
 * padding leaves alone. These two are not centred: the flame stands up the
 * front of the fighter and the column stands on the ground, so each anchors
 * near its own bottom.
 *
 * Re-derived, not re-guessed. The old anchor sat a fixed number of pixels into
 * the ARTWORK; the new fraction is that same point measured against the new
 * frame:
 *
 *   flame_burst_a  0.82 * 286 = 234.5 px into art that began at row 0;
 *                  in v2 that art begins at row 28 of 342  ->  262.5/342
 *   flame_burst_b  the same sum over 221 -> 265             ->  0.7669
 *   column         0.95 * 322 = 305.9; art begins at row 32 of 386
 *                                                           ->  337.9/386
 *
 * One number serves both flame sheets: they disagree by 0.0007, a quarter of
 * a pixel on the taller of the two. Left at their old values the flame would
 * have lifted about 18 px off the body and the column about 29 px at scale 1
 * — measured against the v1 sheets, not estimated.
 */
export const FLAME_ORIGIN_Y = 0.767;
export const COLUMN_ORIGIN_Y = 0.875;

export const TUNE = {
  /** delay between the cast circle and a bless/column landing */
  castMs: 300,
  /** FIXED flight time. Not distance/speed: with a speed the far target of an
   *  AoE would be hit later than the near one and the single blow would come
   *  apart into a ragged salvo. */
  travelMs: 360,
  fps: 24,
  /** bow height of a flight, as a fraction of its own distance */
  arcPx: 0.18,
  /** the ellipse anything lying ON THE GROUND is squashed to */
  groundSquash: 0.375,
  /** height of the muzzle above the caster's feet, as a fraction of its body */
  muzzleFrac: 0.45,
  projScale: 0.55,
  burstScale: 0.85,
  ringScale: 1.10,
  critScale: 1.35,
  /** how far past the furthest target a shockwave's ring keeps expanding */
  shockwaveReachPad: 140,
  /** ring_a is 146 px wide, and its own ring sits within roughly half of that
   *  — the sandbox's own divisor for turning a reach in pixels into a scale. */
  ringUnitPx: 73,
};

/**
 * THE ONE TABLE. skill id -> archetype, for every skill a sprite-covered
 * character can cast (49 today). Derived once, by hand, from the rule the
 * developer set out, and written down rather than recomputed at runtime: the
 * inputs live on the server (`targetType`, `damageMultiplier` in
 * src/fixtures/heroes.ts) and in attackKind.ts, and a table that re-derives
 * itself from two moving sources is a table that changes silently.
 *
 *   ranged + single                 -> projectile
 *   ranged + all-enemies + damage   -> projectile_aoe
 *   melee  + single                 -> impact
 *   melee  + all-enemies            -> shockwave
 *   all-enemies + NO damage         -> column   (a pure debuff has nothing to
 *                                                throw; it lands on each of
 *                                                them at once instead)
 *   self                            -> selfcast
 *   all-allies / ally-single        -> bless
 *
 * `archetypeFor()` falls back to the same rule for a skill that is not listed,
 * so a new skill gets a plausible effect rather than none — but it is listed
 * here that the developer actually approved.
 */
export const SPELL_ARCHETYPE = {
  "banshee.death-veil": "projectile",
  "banshee.keening-wave": "projectile_aoe",
  "banshee.soul-shriek": "projectile",
  "bonegolem.bone-maul": "impact",
  "bonegolem.grave-quake": "impact",
  "bonegolem.ossuary-ward": "bless",
  "lich.plague-nova": "projectile_aoe",
  "lich.raise-the-fallen": "selfcast",
  "lich.soul-bolt": "projectile",
  "dagerna.elbow-smash": "impact",
  "dagerna.shadow-rend": "impact",
  "dagerna.twin-fangs": "impact",
  "deathknight.death-strike": "impact",
  "deathknight.doom-blade": "impact",
  "deathknight.soul-harvest": "shockwave",
  "feekin.fist-flurry": "impact",
  "feekin.iron-fist": "impact",
  "feekin.war-cry": "bless",
  "flena.charged-arrow": "projectile",
  "flena.quick-shot": "projectile",
  "flena.split-arrow": "projectile_aoe",
  "gargoyle.stone-fist": "impact",
  "gargoyle.stone-pummel": "impact",
  "gargoyle.twin-slam": "impact",
  "gravedigger.grave-slam": "impact",
  "gravedigger.grave-strike": "impact",
  "gravedigger.shovel-swing": "impact",
  "grayet.arcane-bolt": "projectile",
  "grayet.arcane-wave": "shockwave",
  "grayet.bolt-barrage": "projectile_aoe",
  "hanca.cannon-shot": "projectile",
  "hanca.heavy-blast": "projectile",
  "hanca.rally-cry": "bless",
  "lena.blessing": "bless",
  "lena.healing-light": "bless",
  "lena.smite": "projectile",
  "longbo.arrow-rain": "projectile_aoe",
  "longbo.longshot": "projectile",
  "longbo.piercing-shot": "projectile",
  "memfis.air-slash": "shockwave",
  "memfis.blade-strike": "impact",
  "memfis.crushing-slash": "impact",
  "mesna.axe-swing": "impact",
  "mesna.rending-cleave": "impact",
  "mesna.war-roar": "selfcast",
  "mohan.eclipse": "column",
  "mohan.lunar-strike": "impact",
  "mohan.moon-slash": "impact",
  "ryass.frost-lance": "projectile",
  "ryass.frost-spark": "projectile",
  "ryass.glacial-burst": "projectile_aoe",
  "skeleton.bone-crush": "impact",
  "skeleton.bone-fist": "impact",
  "skeleton.skull-bash": "impact",
  "witch.dark-curse": "column",
  "witch.hex-bolt": "projectile_aoe",
  "witch.plague-wave": "projectile_aoe",
  "zombie.feral-lunge": "impact",
  "zombie.rotten-claw": "impact",
  "zombie.rotting-bite": "impact",
};

/** Which archetypes fly something and therefore land on ARRIVAL, not on the
 *  strike. Exported because the scene has to ask the same question. */
export const FLYING = new Set(["projectile", "projectile_aoe"]);
/** Which archetypes are aimed at the caster's own side. */
export const FRIENDLY = new Set(["bless"]);
/** Which archetypes draw something where the blow LANDED. The rest are cast
 *  in place (a self buff) or land on a whole side at once (a blessing, a mass
 *  debuff) and are drawn from the cast itself — without this, a blessing that
 *  shared its beat with a damage-over-time tick would paint impact bursts on
 *  the enemies that ticked. */
export const STRIKING = new Set(["impact", "shockwave"]);
/** Archetypes whose targets are a WHOLE SIDE, and therefore are not in any of
 *  the battle's own requests. See sideTargetsFor(). */
export const SIDE_WIDE = new Set(["bless", "column", "selfcast"]);

/**
 * A VARIANT's skill id, rewritten to its base's.
 *
 * An elemental variant is a full character with its own skill ids —
 * `mohan.moon-slash` becomes `nightveil.moon-slash` (variants.ts, which splits on the
 * FIRST dot; this does the same so a base id carrying dots keeps its suffix).
 * SPELL_ARCHETYPE lists base ids only, and listing all 16 variants' 48 ids
 * beside them would be a second copy of a relationship variants.ts already
 * states — one that silently goes stale the day a variant is added.
 *
 * Returns the id unchanged for a base character, so it is safe to call on any
 * skill id.
 */
export function baseSkillId(skillId) {
  if (!skillId) return null;
  const dot = skillId.indexOf(".");
  if (dot < 0) return skillId;
  const base = variantBaseOf(skillId.slice(0, dot));
  return base ? `${base}${skillId.slice(dot)}` : skillId;
}

/**
 * Who a side-wide cast lands on, or null when the archetype's targets come
 * from the battle's own requests instead (a single blow, an area attack).
 *
 * This exists because those requests do NOT carry these casts: `hitRequest`
 * is built from `damage` and `effect-tick` events only (Battle.svelte), so a
 * heal, a buff and a pure debuff produce no ids at all. The fighters standing
 * on each side is what "every ally" and "every enemy" mean on screen, and the
 * render list is where that is known.
 *
 * `units` is the scene's own render list: `{ id, side, dead }` per fighter.
 */
export function sideTargetsFor(arch, casterId, units) {
  if (!SIDE_WIDE.has(arch)) return null;
  if (arch === "selfcast") return [casterId];
  const list = Array.isArray(units) ? units : [];
  const own = list.find((u) => u.id === casterId)?.side ?? "ally";
  const side = FRIENDLY.has(arch) ? own : (own === "ally" ? "enemy" : "ally");
  return list.filter((u) => u.side === side && !u.dead).map((u) => u.id);
}

/**
 * WHICH SHEET PLAYS WHICH PART, as data.
 *
 * `null` means "the element decides", which is what the code did before this
 * table existed and is why those two rows are not plain keys: the core is
 * FEEL[element].core, and the flame is picked by the sign of that element's
 * own `rise`. Writing a concrete key into either default would change what
 * some elements draw, and the default recipe has to be today's behaviour to
 * the pixel.
 *
 * `trail` and `sparks` are the same sheet at different FRAMES — that is the
 * only thing telling them apart — so they carry {key, frame} rather than a
 * bare key.
 */
export const DEFAULT_ASSETS = {
  cast: "cast_circle_b",
  core: null,
  trail: { key: "spark", frame: 0 },
  impact: "impact_burst_b",
  flame: null,
  ring: "ring_b",
  sparks: { key: "spark", frame: 2 },
  slash: "slash",
  column: "column",
  wave: "ring_a",
};

/** The roles, in the order a panel should list them. */
export const ROLES = Object.keys(DEFAULT_ASSETS);
/** The one role that plays for as long as something is in flight. */
export const LOOPING_ROLES = new Set(["core"]);

/**
 * A cast's whole recipe: what it is, what colour, what it is drawn with and
 * with which numbers.
 *
 * `overrides` is Sprite Lab's, and ONLY Sprite Lab's — the battle calls this
 * with two arguments and has no way to reach a third (see
 * BattleSpriteScene.svelte's own note on setSpellOverrides). A recipe with no
 * overrides is byte-for-byte what this layer drew before recipes existed.
 */
export function recipeFor(skillId, kind, overrides) {
  const o = overrides ?? null;
  return {
    archetype: o?.archetype ?? archetypeFor(skillId, kind),
    // null = the caster's own element, resolved at draw time.
    element: o?.element ?? null,
    assets: { ...DEFAULT_ASSETS, ...(o?.assets ?? {}) },
    tune: { ...TUNE, ...(o?.tune ?? {}) },
  };
}

/**
 * The sheet a role draws with, for one element: the recipe's own entry, or
 * the element's choice where the recipe left it null.
 */
export function assetFor(recipe, role, element) {
  const a = (recipe?.assets ?? DEFAULT_ASSETS)[role];
  if (a) return typeof a === "string" ? { key: a, frame: 0 } : { frame: 0, ...a };
  const feel = FEEL[element] ?? NEUTRAL_FEEL;
  if (role === "core") return { key: feel.core, frame: 0 };
  if (role === "flame") return { key: feel.rise < 0 ? "flame_burst_a" : "flame_burst_b", frame: 0 };
  return null;
}

/**
 * The archetype for a cast. `skillId` is the battle log's own id; `kind` is
 * "melee"/"ranged" from attackKind.ts. The fallback exists so an unlisted
 * skill still gets something — a basic attack arrives with no skillId at all.
 */
export function archetypeFor(skillId, kind) {
  const listed = skillId ? (SPELL_ARCHETYPE[skillId] ?? SPELL_ARCHETYPE[baseSkillId(skillId)]) : null;
  if (listed) return listed;
  return kind === "ranged" ? "projectile" : "impact";
}

/** The caster's combat element — the same field auraFor() reads, so a
 *  fighter's spell and their aura can never disagree about what they are. */
export function elementOf(char) {
  return DEFAULT_CONFIG.heroes[char]?.element ?? null;
}

const tintOf = (element) => {
  const hex = element ? ELEMENT_GLOW[element] : null;
  return hex ? parseInt(hex.slice(1), 16) : 0xffffff;
};

/**
 * Check a loaded sheet's real pixels against what SHEETS claims.
 *
 * Worth its own pass because the failure is silent in both directions: Vite's
 * dev server answers a missing file with 200 and the page's own HTML, which
 * Phaser accepts and turns into a 2x2 placeholder, and a frameWidth that is
 * merely WRONG slices a real strip into frames that are all offset. Returns a
 * list of complaints; an empty list means every sheet agrees.
 */
export function verifySheets(textures) {
  const problems = [];
  for (const [key, s] of Object.entries(SHEETS)) {
    if (!textures.exists(key)) { problems.push(`${key}: not loaded`); continue; }
    const img = textures.get(key).getSourceImage();
    const w = img?.width ?? 0, h = img?.height ?? 0;
    if (w <= 2 && h <= 2) { problems.push(`${key}: ${w}x${h} — the file is missing (a dev server answers one with HTML)`); continue; }
    if (w !== s.w * s.n || h !== s.h) {
      problems.push(`${key}: file is ${w}x${h}, SHEETS says ${s.w}x${s.h} over ${s.n} frames = ${s.w * s.n}x${s.h}`);
    }
  }
  return problems;
}

/**
 * The effect layer for ONE battle scene.
 *
 * Holds no state about the fight — the scene hands it a `Slot` per unit
 * ({x, y, bodyH, depth}) at the moment an effect is wanted, which is what
 * keeps this file out of the combat path entirely: nothing here can decide
 * when a blow lands, only what it looks like once it already has.
 */
export class SpellVfx {
  constructor(scene) {
    this.scene = scene;
    /** The one additive blend, taken once — see this file's own header. */
    this.blend = separateAddBlend(scene);
    this.animsReady = false;
    /** The recipe and element of the cast being drawn. Set once per cast by
     *  beginCast(), rather than threaded through six draw signatures. */
    this.recipe = recipeFor(null, "melee");
    this.element = null;
    /** The battle's speed (1x/2x/3x) for the cast being drawn - see beginCast(). */
    this.pace = 1;
  }

  /**
   * Start a cast: which recipe, which element resolves its null roles, and
   * the battle's speed.
   *
   * EVERY TIME THIS LAYER OWNS RUNS AT THE BATTLE'S SPEED (2026-10-06). At 2x
   * and 3x the battle's own animations and pauses are that much shorter, and
   * an effect at 1x pace outlived its blow: at 3x a landing's sparks and
   * burst were still on screen up to 0.6 s into the next turn. So the sheets
   * play `pace` times faster, and the cast delay, the spark and trail
   * lifetimes and the shockwave's spread are all divided by it - sparks fly
   * `pace` times faster for a `pace`-times shorter life, so they spread just
   * as far. At 1x nothing changes.
   */
  beginCast(recipe, element, speed = 1) {
    this.recipe = recipe ?? recipeFor(null, "melee");
    this.element = element;
    this.pace = Math.max(1, speed || 1);
  }

  /** The sheet + frame for a role, and whether that role loops. */
  _role(role) {
    const a = assetFor(this.recipe, role, this.element);
    if (!a) return null;
    return { ...a, anim: LOOPING_ROLES.has(role) ? loopKey(a.key) : a.key };
  }

  /** This cast's numbers — the recipe's, which default to TUNE's. */
  get t() { return this.recipe.tune; }

  /** Register one Phaser animation per sheet. Idempotent: animations live on
   *  the game's anim manager, which outlives a scene restart. */
  buildAnims() {
    if (this.animsReady) return;
    for (const [key, s] of Object.entries(SHEETS)) {
      if (!this.scene.textures.exists(key)) continue;
      const frames = () => this.scene.anims.generateFrameNumbers(key, { start: 0, end: s.n - 1 });
      if (!this.scene.anims.exists(key)) {
        this.scene.anims.create({ key, frames: frames(), frameRate: TUNE.fps, repeat: 0 });
      }
      if (!this.scene.anims.exists(loopKey(key))) {
        this.scene.anims.create({ key: loopKey(key), frames: frames(), frameRate: TUNE.fps, repeat: -1 });
      }
    }
    this.animsReady = true;
  }

  // --- building blocks ----------------------------------------------------

  /** A tinted, additive sprite at a depth relative to whatever it belongs to,
   *  playing its sheet at the battle's speed (beginCast). */
  _sprite(key, x, y, depth, tint) {
    const s = this.scene.add.sprite(x, y, key);
    s.setTint(tint);
    s.setBlendMode(this.blend);
    s.setDepth(depth);
    s.anims.timeScale = this.pace;
    return s;
  }

  /** Play a role's sheet once and destroy it on the last frame. */
  _once(r, x, y, scale, depth, tint, tweak) {
    if (!r || !this.scene.textures.exists(r.key)) return null;
    const s = this._sprite(r.key, x, y, depth, tint);
    s.setScale(scale);
    if (tweak) tweak(s);
    s.play(r.anim);
    s.once("animationcomplete", () => s.destroy());
    return s;
  }

  /** The circle at the caster's feet. Lies on the ground, so it is an ellipse. */
  castAt(slot, tint) {
    const k = slot.k;
    const r = this._role("cast");
    if (!r) return;
    this._once(r, slot.gx, slot.footY, k, slot.depth - 2, tint, (s) => {
      s.setScale(0.95 * k, 0.95 * k * this.t.groundSquash);
      s.setAlpha(0.95);
    });
  }

  /**
   * Fly a core from `from` to `to` over a FIXED time (see TUNE.travelMs) and
   * call `onArrive` when it gets there. `speed` is the battle's own 1x/2x/3x
   * multiplier, divided in the same way every other timing in the battle is.
   */
  launch(from, to, endK, element, tint, speed, onArrive, elementFx = null, straight = false) {
    const feel = FEEL[element] ?? NEUTRAL_FEEL;
    const core_ = this._role("core");
    const duration = this.t.travelMs / Math.max(1, speed);
    const done = () => { if (onArrive) onArrive(); };
    if (!core_ || !this.scene.textures.exists(core_.key)) {
      // No core sheet — still call back on the same schedule, so an AoE whose
      // art failed to load lands its impacts rather than never landing at all.
      this.scene.time.delayedCall(duration, done);
      return;
    }
    const core = this._sprite(core_.key, from.x, from.y, from.depth + 4, tint);
    core.play(core_.anim);

    // the element's painted motes for a trail when the file is there (elementFx.ts, 2026-10-08), else the sparks
    const painted = elementFx ? elementFx.trail(core, element, from.k, from.depth + 3, "s") : null;
    // and its element's streak behind it (round 5: Lena's light shot a line of light and glitter behind it)
    const streak = elementFx ? elementFx.streak(from.x, from.y, element, { k: from.k, depth: from.depth + 3, len: 150 * from.k, width: 34 * from.k }) : null;
    const trail = painted ? null : this._trail(from, feel, tint);
    // it follows the shot (2026-10-08): made at (0, 0) and never told to follow, the sparks were shed in
    // the canvas's top left corner, under the toolbar, for as long as a shot flew
    trail?.startFollow(core);

    const dx = to.x - from.x, dy = to.y - from.y;
    // a straight shot (spellLooks.ts STRAIGHT_SHOTS, Lena 1): no bow, no shake - direct to the target
    const arc = straight ? 0 : Math.hypot(dx, dy) * this.t.arcPx * feel.arc;
    const s0 = this.t.projScale * from.k;
    const s1 = this.t.projScale * endK;
    let px = from.x, py = from.y;

    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Sine.InOut",
      onUpdate: (tw) => {
        const t = tw.getValue();
        let nx = from.x + dx * t;
        let ny = from.y + dy * t - Math.sin(t * Math.PI) * arc;
        if (feel.jitter && !straight) {
          nx += (Math.random() - 0.5) * feel.jitter;
          ny += (Math.random() - 0.5) * feel.jitter;
        }
        core.setRotation(Math.atan2(ny - py, nx - px) + t * feel.spin);
        core.setPosition(nx, ny);
        if (nx !== px || ny !== py) streak?.move(nx, ny, Math.atan2(ny - py, nx - px));
        core.setScale(s0 + (s1 - s0) * t); // a shot shrinks as it goes away
        core.setDepth(to.depth + 4);
        px = nx; py = ny;
      },
      onComplete: () => {
        if (trail) {
          trail.stop();
          this.scene.time.delayedCall(300 / this.pace, () => trail.destroy());
        }
        if (painted) elementFx.trailEnd(painted);
        streak?.end();
        core.destroy();
        done();
      },
    });
  }

  /** The particle tail a projectile drags. Null when the spark sheet is
   *  missing — a flight without a tail still reads, a throw does not. */
  _trail(from, feel, tint) {
    const r = this._role("trail");
    if (!r || !this.scene.textures.exists(r.key)) return null;
    const p = this.pace;
    const trail = this.scene.add.particles(0, 0, r.key, {
      frame: r.frame,
      lifespan: 260 / p,
      frequency: 22 / p,
      scale: { start: 0.30 * from.k, end: 0 },
      alpha: { start: 0.7, end: 0 },
      speed: { min: 6 * p, max: 30 * p },
      gravityY: feel.rise * p * p,
      tint,
      blendMode: this.blend,
    }).setDepth(from.depth + 3);
    return trail;
  }

  /** What a blow looks like where it lands: a burst on the body, a flame up
   *  the front of it, a ring on the ground and a shower of sparks. */
  impactAt(slot, element, tint, crit) {
    const feel = FEEL[element] ?? NEUTRAL_FEEL;
    const k = slot.k * (crit ? this.t.critScale : 1);
    const x = slot.x, y = slot.bodyY;

    this._once(this._role("impact"), x, y, this.t.burstScale * k, slot.depth + 6, tint);
    this._once(this._role("flame"),
      x, slot.footY - slot.bodyH * 0.15, 0.55 * k, slot.depth + 5, tint,
      (s) => s.setOrigin(0.5, FLAME_ORIGIN_Y));
    this._once(this._role("ring"), slot.gx, slot.footY, this.t.ringScale * k, slot.depth - 1, tint, (s) => {
      s.setScale(this.t.ringScale * k, this.t.ringScale * k * this.t.groundSquash);
    });

    const sr = this._role("sparks");
    if (!sr || !this.scene.textures.exists(sr.key)) return;
    const p = this.pace;
    const sp = this.scene.add.particles(x, y, sr.key, {
      frame: sr.frame,
      lifespan: { min: 200 / p, max: 460 / p },
      speed: { min: 120 * k * p, max: 320 * k * p },
      scale: { start: 0.42 * k, end: 0 },
      alpha: { start: 1, end: 0 },
      rotate: { onEmit: (pt) => Phaser.Math.RadToDeg(Math.atan2(pt.velocityY, pt.velocityX)) },
      gravityY: (feel.rise + 200) * p * p,
      tint,
      blendMode: this.blend,
      emitting: false,
    }).setDepth(slot.depth + 7);
    sp.explode(crit ? 24 : 14);
    this.scene.time.delayedCall(700 / p, () => sp.destroy());
  }

  /**
   * The cut a melee blow leaves, mirrored to the side it came from.
   *
   * A HALF (Mohan, round 5, the developer: "the wound is drawn gradually in the
   * direction of the cut, not the whole line at once; the element along the
   * wound on both sides"): it opens from its top down its arc over
   * CUT_DRAW_MS (elementFx.ts), and `elementFx` - with the striker's
   * `element` - runs its tip, band and bits along the same arc (trace).
   */
  slashAt(slot, fromLeft, tint, crit, halfOnly = false, elementFx = null, element = null) {
    const k = slot.k * (crit ? this.t.critScale : 1);
    // Mohan's half circles bolder (2026-10-08, the developer: "more pronounced"): a half is drawn twice over, the
    // second copy white over the element, so its edge burns - and (round 6) sized by the struck body and laid
    // through it (spellLooks.ts halfArcAt), no longer at a fixed scale of the fighter, centred on it
    const arc = halfOnly ? halfArcAt(slot, fromLeft, crit) : null;
    const scale = arc ? arc.scale : 0.75 * k;
    const ax = arc ? arc.x : slot.x, ay = arc ? arc.y : slot.bodyY;
    // `halfOnly` (spellLooks.ts SLASH_HALF): the cut drawn whole and centred on
    // the target, as always, then cut down the middle: only the half on the
    // side its arc bulges - the right for ")", the left for "(" - so the
    // straight side runs through the target. Always the sheet's LEFT half (the
    // bulge of its "("), mirrored for the right by a negative x scale, never by
    // flipX: Phaser places a crop of a flipX sprite on the wrong side and takes
    // the other half of the frame (measured in a real Phaser render, round 4).
    const half = (s, sc) => {
      s.setFlipX(false);
      s.setCrop(0, 0, SHEETS.slash.w / 2, SHEETS.slash.h);
      s.setScale(fromLeft ? sc : -sc, sc);
    };
    const whole = this._once(this._role("slash"), ax, ay, scale, slot.depth + 5, tint, (s) => {
      if (!halfOnly) { s.setFlipX(!fromLeft); return; }
      half(s, scale);
    });
    if (!halfOnly) return;
    const edge = this._once(this._role("slash"), ax, ay, scale * 0.92, slot.depth + 6, 0xffffff, (s) => { half(s, scale * 0.92); s.setAlpha(0.8); });
    // drawn down its arc: both copies' crops open from the top (the arc's start) to the bottom
    const drawnHalves = [whole, edge].filter(Boolean);
    const H = SHEETS.slash.h, W = SHEETS.slash.w / 2;
    for (const o of drawnHalves) o.setCrop(0, 0, W, 1);
    if (drawnHalves.length) this.scene.tweens.addCounter({
      from: 0, to: 1, duration: cutDrawMs(this.pace), ease: CUT_EASE,
      onUpdate: (tw) => { for (const o of drawnHalves) if (o.active) o.setCrop(0, 0, W, Math.max(1, H * tw.getValue())); },
      onComplete: () => { for (const o of drawnHalves) if (o.active) o.setCrop(0, 0, W, H); },
    });
    // the arc on screen, top to bottom, bulging the half's way: "(" for the left half, ")" for the right
    if (elementFx) {
      // the sheet's own arc: from its top on the chord, out to its bulge, back to its bottom (halfArcAt)
      elementFx.trace((v) => ({ x: arc.chordX + (arc.apexX - arc.chordX) * Math.sin(Math.PI * v), y: slot.bodyY - arc.ry * Math.cos(Math.PI * v) }), element,
        { k, depth: slot.depth + 4, width: slot.bodyH * CUT_BAND_WIDTH.l, tip: slot.bodyH * 0.22, delay: 0 });
    }
  }

  /** A pillar standing on a unit — what a self-buff, a blessing and a mass
   *  debuff all look like, only aimed at different people. */
  columnAt(slot, tint) {
    this._once(this._role("column"), slot.gx, slot.footY, 0.85 * slot.k, slot.depth + 3, tint,
      (s) => s.setOrigin(0.5, COLUMN_ORIGIN_Y));
  }

  /** A ring expanding across the floor from the caster's feet. */
  shockwaveFrom(slot, reach, tint, speed) {
    const r = this._role("wave");
    if (!r || !this.scene.textures.exists(r.key)) return;
    const s = this._sprite(r.key, slot.gx, slot.footY, slot.depth - 1, tint);
    const to = reach / this.t.ringUnitPx;
    s.setScale(0.15, 0.15 * this.t.groundSquash);
    s.play(r.anim);
    this.scene.tweens.add({
      targets: s,
      scaleX: { from: 0.15, to },
      scaleY: { from: 0.15 * this.t.groundSquash, to: to * this.t.groundSquash },
      alpha: { from: 1, to: 0.2 },
      duration: (this.t.castMs + this.t.travelMs) / Math.max(1, speed),
      ease: "Quad.Out",
      onComplete: () => s.destroy(),
    });
  }

  /** The point a shot leaves a caster from. */
  muzzleOf(slot) {
    return {
      x: slot.x,
      y: slot.footY - slot.bodyH * this.t.muzzleFrac,
      k: slot.k,
      depth: slot.depth,
    };
  }

  /** Where a shot is aimed: the middle of the target's body. */
  aimAt(slot) {
    return { x: slot.x, y: slot.bodyY, k: slot.k, depth: slot.depth };
  }

  /** How far a shockwave has to reach to cover every target. */
  reachOver(from, slots) {
    let reach = 0;
    for (const t of slots) reach = Math.max(reach, Math.abs(t.gx - from.gx) + this.t.shockwaveReachPad);
    return reach;
  }

  tintFor(element) { return tintOf(element); }
}
