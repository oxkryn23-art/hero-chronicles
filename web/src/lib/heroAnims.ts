// ── HERO ANIMATIONS from pre-rendered Blender spritesheets ──────────────────
// Animations are NOT captured in the browser. They are ready-made 2D
// spritesheets built by `tools/make_spritesheets.py` from Blender frame
// folders: transparent background, frames laid out left-to-right (and wrapped
// into rows when a single row would exceed 4096px).
//
// TWO FILE-NAMING SCHEMES are supported (see `naming`):
//   "variant-anim" (current) → <char>_<view>_<anim>.png   e.g. aqua_back_idle.png
//   "anim-view"    (legacy)  → <char>_<anim>_<view>.png   e.g. mage_hit.png
//
// THE SHARED-CROP CONTRACT (important — do not "fix" by re-cropping):
// every sheet of a character is cut with ONE crop box computed across every
// frame of every animation of BOTH views, so the frame size is identical
// everywhere and the character never jumps when an animation changes. That box
// must also contain the `dead` pose (character lying down), so a STANDING
// character does NOT reach the bottom of the frame. Hence `feet` — where the
// standing ground line actually is, as a fraction of frameHeight. Placing a
// sprite by the frame's bottom edge instead would make it float.
//
// ADD A CHARACTER:
//   1. python tools/make_spritesheets.py <src folder> --name <char>
//   2. copy the reported frameWidth/frameHeight/cols + per-view frame counts
//      into HERO_SHEETS below, plus `feet` (the script prints the crop info;
//      the feet fraction is the standing ground line / frameHeight).

import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";
import packedManifest from "../../public/sprites/packed/manifest.json";
import { packedFile } from "./sheetFormat";

// `spell1_crit`/`spell3_crit` are the developer's own alternate takes for a
// CRITICAL hit of that spell. swingClipFor(char, skillId, crit) plays one
// when the cast crit and its slot has one (2026-10-05); the engine rolls the
// crit once per cast, before the hits, so the take is known up front. They
// were packed before anything played them because the packer computes ONE
// shared crop box across every animation a character has, so adding them
// later would have moved it and forced a full repack.
export type AnimName = "idle" | "attack" | "cast" | "hit" | "dead" | "spell1" | "spell2" | "spell3" | "spell1_crit" | "spell3_crit";
export const ANIM_NAMES: AnimName[] = ["idle", "attack", "cast", "hit", "dead", "spell1", "spell2", "spell3", "spell1_crit", "spell3_crit"];

// "front"/"back" = the original 2-way facing (allies seen from behind, enemies
// head-on). "ne"/"nw"/"se"/"sw" are a NEWER 4-way facing scheme (Flena's
// re-render) — a `directional` character (see HeroSheets.directional) has
// sheets under these 4 keys INSTEAD of front/back, and SpriteLab.svelte picks
// which one to show at runtime from the on-screen angle to whatever it's
// facing (see its dirTo()). Both schemes coexist: nothing about a plain
// front/back character changes.
export type ViewName = "front" | "back" | "ne" | "nw" | "se" | "sw";
/** the 4 views a `directional` character has, in no particular order */
export const DIRECTIONS: ViewName[] = ["ne", "nw", "se", "sw"];

// runtime dir the PNGs are served from (Vite serves web/public/* at /*)
export const SPRITE_DIR = "/sprites";
/** where tools/repack_sheets.py writes — the only dir that gets cache-busted */
export const PACKED_SPRITE_DIR = "/sprites/packed";
/** sha12 of the packed manifest's content, stamped by tools/repack_sheets.py.
 *  Imported as a NAMED export so Vite tree-shakes the rest of the manifest out
 *  of the bundle, and so this value can never drift from the file on disk. */
export const PACKED_VERSION: string = (packedManifest as { _version?: string })._version ?? "";
// default playback fps for every animation (both the Phaser path and the Sprite
// Lab Three.js stepper read this). Bumped 24 → 30: the Blender frames were
// rendered dense, so showing more distinct frames per second removes the visible
// "stepping"/stutter at 24 without dropping any frames. Per-anim `fps` overrides
// still win (e.g. a thinned sheet). Tunable.
export const DEFAULT_FRAME_RATE = 30;

/** SOURCE OF TRUTH for playback speed: how long an animation should take in
 *  REAL SECONDS. `fps` is never authored by hand any more — it is DERIVED,
 *  `fps = frames / targetDuration` (see fpsOf below).
 *
 *  Why: frame count and playback speed are two different things that were
 *  repeatedly conflated. SMOOTHNESS is the frame count (how many distinct
 *  poses exist); SPEED is the duration. Re-packing a sheet to a different
 *  frame count used to silently change how fast it played unless somebody
 *  remembered to rescale fps by hand — which is exactly the class of bug
 *  that produced 10-second animations after an earlier repack. Deriving it
 *  makes a frame-count change speed-neutral BY CONSTRUCTION.
 *
 *  A per-animation override lives on SheetSpec.targetDuration for the rare
 *  take whose natural length genuinely isn't the category default. */
export const TARGET_DURATION: Record<AnimName, number> = {
  idle: 3.0,
  hit: 1.3,
  dead: 2.0,
  attack: 1.3,
  cast: 1.3,
  spell1: 1.3,
  spell2: 1.3,
  spell3: 1.3,
  spell1_crit: 1.3,
  spell3_crit: 1.3,
};

// element → tint colour. Add a line to add an element; the aura reuses it.
// NOTE: this is a separate, dev-tool-only system (Sprite Lab's tint-test
// preview) — it does not read from or feed into the real combat `Element`
// type (src/types/entities.ts) and has never needed to list every combat
// element (earth/ice are absent on purpose). Do not treat this as the
// canonical element list.
export const ELEMENT_COLORS: Record<string, number> = {
  fire: 0xff5a2a,
  water: 0x3da5ff,
  wind: 0x36d6a0,
  lightning: 0xffe14d,
  light: 0xffe9a8,
  dark: 0x9b6bff,
};
export const ELEMENTS = Object.keys(ELEMENT_COLORS);

/** One animation's sheet. `frames` is REQUIRED for grid sheets (the last row
 *  is usually partly empty, so the count can't be derived from the image). */
export type SheetSpec = {
  frameWidth: number;
  frameHeight: number;
  views?: ViewName[];
  /** grid columns per row; omit (or 0) = a single row */
  cols?: number;
  /** exact frame count — a number, or per view when the views differ in length */
  frames?: number | Partial<Record<ViewName, number>>;
  /** OPTIONAL per-animation playback duration in SECONDS, overriding this
   *  animation's category default in TARGET_DURATION. fps is then derived
   *  from it (frames / targetDuration) exactly the same way — this is how
   *  you make one take play faster or slower, NEVER by writing an `fps`.
   *  There is deliberately no `fps` field on this type any more. */
  targetDuration?: number;
  /** PER-ANIMATION ping-pong default (e.g. only `idle` yoyos while the
   *  one-shots play straight through) — see HeroSheets.yoyo for the
   *  per-character variant. Sprite Lab's 🔁 Yoyo button still forces it on
   *  for everything. */
  yoyo?: boolean;
  /** A RANGED attacker's swing rendered at several small yaw OFFSETS from
   *  the view's own base facing (tools/blender/render_character.py's
   *  ATTACK_YAWS/ATTACK_YAW_TAGS — e.g. Flena's spell1/2/3, 5 tags
   *  spanning ±45°: "m45","m22","00","p22","p45"). All variants share this
   *  ONE SheetSpec (frameWidth/frameHeight/cols/frames/fps are identical —
   *  the packer computes ONE shared crop box across every yaw variant, per
   *  the ATTACK_YAWS render pass's own explicit requirement), only the
   *  FILE differs: sheetUrl()/sheetKey() append the tag to the animation
   *  name with NO separator (the packer's own norm_anim() strips the
   *  underscore from a folder like "spell1_m45" → "spell1m45" — the tag
   *  string here must match that exactly, tags are literal filename
   *  suffixes, not a separate path segment). "00" (no offset) is always the
   *  default/fallback tag — see nearestYawTag(). */
  yawVariants?: string[];
};

export type HeroSheets = {
  /** ELEMENTAL VARIANT: this character has no art of its own and plays another
   *  character's sheets. Everything else on this entry is inherited from that
   *  source (naming, spriteDir, feet, charFrac, originX, anims) unless spelled
   *  out here, and `sheetKey()`/`sheetUrl()` resolve to the SOURCE's id — so
   *  the two share one texture and one set of Phaser animations rather than
   *  loading identical bytes twice.
   *
   *  A variant is a real, separately-summonable character with its own
   *  HeroTemplate: its own element, rarity, skills and name. What it does not
   *  have is its own .blend, so nothing about it goes through the render
   *  pipeline — it is deliberately invisible to the packer, the manifest and
   *  `--verify-idle-step`, because there is nothing of its own to verify.
   *
   *  Chains are rejected (see resolveVariants): a variant of a variant would
   *  make "whose geometry is this" a question with two answers. */
  sheetsFrom?: string;
  naming?: "variant-anim" | "anim-view";
  /** override the base sprite directory (default SPRITE_DIR = "/sprites") —
   *  used by the 4 characters repacked by tools/repack_sheets.py, which live
   *  under sprites/packed/ (see that script's own module docstring). Every
   *  OTHER character omits this and is completely unaffected. */
  spriteDir?: string;
  /** standing ground line as a fraction of frameHeight (1 = frame bottom) */
  feet?: number | Partial<Record<ViewName, number>>;
  /** standing character height as a fraction of frameHeight — used to scale
   *  the sprite so different characters/views end up the same size on screen */
  charFrac?: number | Partial<Record<ViewName, number>>;
  /** WHERE THE CHARACTER STANDS across the frame, as a fraction of frameWidth
   *  (0.5 = dead centre). Measured by the packer as the alpha-weighted
   *  centroid of the bottom 40% of the idle's own alpha bbox — the same
   *  band_centroid it anchors every animation with — and emitted as
   *  `_meta_<char>.originX`.
   *
   *  WHY THIS IS NOT JUST 0.5. The packed frame's width comes from the SHARED
   *  CROP BOX, which is the union over every animation and every view. Its
   *  centre is therefore wherever the widest-reaching animation put it, not
   *  where the character stands: measured across the roster, up to 32.8
   *  packed px (witch_front) — a character sitting visibly off-centre in its
   *  own slot in every animation, idle included, because one spell lunges.
   *  Anchoring at 0.5 inherits that; anchoring here does not.
   *
   *  Absent (a legacy, non-repacked character) falls back to 0.5, which is
   *  exactly the old behaviour — see originXOf(). */
  originX?: number | Partial<Record<ViewName, number>>;
  /** PING-PONG playback (Phaser's own `yoyo`): after the last frame the take
   *  plays BACKWARDS to the first instead of cutting straight back to frame 0.
   *  For a loop whose last pose doesn't match its first (most Blender takes)
   *  this removes the visible snap; it also doubles the apparent cycle length.
   *  Per-character default — Sprite Lab can force it on for everyone live. */
  yoyo?: boolean;
  /** 4-directional character — its `anims[*].views` list ne/nw/se/sw instead
   *  of back/front, and SpriteLab.svelte's runtime facing system (dirTo() +
   *  setFigureDirection()) picks which one to show instead of the fixed
   *  per-kind back/front choice every other character uses. */
  directional?: boolean;
  anims: Partial<Record<AnimName, SheetSpec>>;
};

/** An entry is EITHER a character with its own art (a full HeroSheets) OR an
 *  elemental variant, which supplies `sheetsFrom` and inherits the rest — so a
 *  variant is not required to restate `anims`, and a non-variant cannot omit
 *  it. resolveVariants() turns both into a plain HeroSheets. */
type HeroSheetsSource = HeroSheets | ({ sheetsFrom: string } & Partial<HeroSheets>);

const OWN_SHEETS: Record<string, HeroSheetsSource> = {
  // memfis — the developer's own warrirorComplete.blend, run through the
  // generalized render_character.py pipeline (config: tools/blender/configs/
  // memfis.json). Facing determined empirically (never guessed) via
  // test_yaws.py: yaw 0 rendered a clean FRONT (face/sword/shield all toward
  // camera), yaw 180 a clean BACK — the simple case, FACE_FIX=0 needed
  // (unlike Flena's rig, which needed +20). Exactly 5 actions exist in
  // the source file and ALL 5 are used — no "attack"/spell1 exists at all,
  // per the developer's own explicit mapping (mixamo.com->idle, .001->dead,
  // .002->spell2, .003->spell3, .004->hit); rather than invent a spell1 by
  // reusing another take, it's simply omitted — the game already handles a
  // missing anim gracefully (same precedent as the Memfis prototype having no
  // "dead": playReaction() falls back, startAnim() early-returns on a
  // missing sheet, no crash). FRAME_FILL solved via measure (--measure
  // first, always): default 0.88 gave a worst-case 215.6% (spell3) —
  // massively overflowing; 0.35 brings every action under 100% (idle/hit
  // 39.6%, dead 53.6%, spell2 51.8%, spell3 85.8% — spell3's own big lunge
  // is what drove the whole solve). Packed crop box (471x400 native, source
  // 1024x1024) is SMALL ENOUGH that even `--scale 1.0` (i.e. full native
  // resolution, zero LANCZOS resampling) stays comfortably under the 8192
  // ceiling for the worst-case frame count (dead, 234 frames: 14 cols x 17
  // rows -> 6594x6800) — so there was no scale to "solve for" here at all,
  // native is simply the answer; feet/charFrac are BYTE-IDENTICAL between
  // the packed sheet and the raw source frame for exactly this reason (no
  // resample = no rounding drift between the two measurements).
  // NOTE: the in-game id is lowercase "memfis" (matching every other
  // character's id/filename convention exactly — sheetUrl() never
  // lowercases `char`, so a mixed-case id would produce a URL like
  // "/sprites/memfis_..." that only resolves by accident on a case-
  // INsensitive filesystem, e.g. Windows/NTFS — this was caught before
  // shipping, not after). Display name ("Memfis") lives only in
  // SpriteLab.svelte's catalog `label`, never in this key.
  //
  // PHASE-3 REPACK (tools/repack_sheets.py — a from-scratch rebuild off the
  // same raw memfis_render_out frames, NOT a re-render): the diagnostic
  // task found real "sway + hikup" causes across the roster — this character
  // specifically had its crop box UNDER its own real content by ~10px in
  // height (a fresh full scan of all 1426 real frames gave 422x410 native
  // vs the shipped 471x400, confirmed via a per-animation breakdown and an
  // sign-off — the old box was genuinely clipping spell3's
  // raised-weapon pose by a few px at the top). scale STAYS forced to
  // exactly 1.0 (no LANCZOS, unchanged from the original reasoning above —
  // the crop box is still small enough that native resolution alone is
  // under the 4096px sheet ceiling once frame counts are also thinned to
  // 48/24/36/36/36) — the ~4% on-screen size difference from every other
  // repacked character is compensated via DISPLAY_SCALE (0.9598) at render
  // time instead of a resample. Idle sway measured + removed (5.0-5.2px raw
  // -> 1.54/1.72px residual — accepted per the developer's own sign-off,
  // see repack_sheets.py's report; a subtle, not dramatic, residual at this
  // frame size). feetOf shifted more than the 3px target on this character
  // (+6.2 to +6.5px) — the OLD ratio was measured against the old, too-short
  // crop box; the developer confirmed trusting this fresh, full measurement.
  // Frame counts thinned per-animation (idle 152->48, hit 42->24, dead
  // 234->36, spell2/3 146/139->36) with fps rescaled to PRESERVE each
  // animation's real-world duration (newFps = oldFps * newFrames/oldFrames).
  // Sheets live under sprites/packed/ (spriteDir), not sprites/ — the
  // ORIGINAL un-repacked sheets are left on disk, untouched, unreferenced.
  memfis: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { back: 0.9795, front: 0.977 },
    charFrac: { back: 0.8159, front: 0.8133 },
    originX: { back: 0.48993, front: 0.51924 },
    anims: {
      idle: { frameWidth: 426, frameHeight: 391, cols: 8, views: ["back", "front"], frames: 72, yoyo: true },
      hit: { frameWidth: 426, frameHeight: 391, cols: 5, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 426, frameHeight: 391, cols: 6, views: ["back", "front"], frames: 36 },
      spell2: { frameWidth: 426, frameHeight: 391, cols: 8, views: ["back", "front"], frames: 60 },
      spell3: { frameWidth: 426, frameHeight: 391, cols: 8, views: ["back", "front"], frames: 60 },
    },
  },
  // Flena v2 — RE-RENDERED 4-DIRECTIONAL. The developer added a quiver mesh
  // to his own source .blend and asked for it re-rendered,
  // PLUS for Sprite Lab's interactive-attack system to gain a genuine ranged
  // attacker with runtime facing (see SpriteLab.svelte's
  // INTERACTIVE_ATTACKERS/dirTo()/ArrowShot). The prior 2-view (back/front)
  // render is retired — a `directional` character (see `directional: true`
  // below, and DIRECTIONS = ne/nw/se/sw) has NO back/front views at all; its
  // old `flena_{back,front}_*.png` sheets are left on disk, unreferenced
  // (park-don't-delete, per this project's own convention).
  //
  // Facing determined empirically again, from scratch, on this SAME rig
  // (never assume an old FACE_FIX/yaw still applies after a re-render — see
  // tools/blender/README.md, section 2a): the developer's own 4 literal yaw values
  // (ne=160, nw=200, se=340, sw=20) produced 4 clean, visually distinct,
  // correctly-oriented views with NO additional FACE_FIX needed at all
  // (face_fix=0.0) — confirmed by rendering+inspecting test stills, unlike
  // the original 2-view render which needed FACE_FIX=20 on top of its own
  // yaws. Re-rendered at HALF the resolution (512, was 1024) — 4 views
  // instead of 2 roughly doubles render/pack cost per animation, and the
  // shared-crop-box math (below) shrinks a sheet far more from FRAME COUNT
  // than from source resolution, so 512 still reads sharp once packed.
  // FRAME_FILL re-measured fresh too (not reused from the old render) — at
  // the script's own 0.88 default `dead` alone hit 182.1% occupancy across
  // ALL 4 views (measure_job() generalized to check every named view, not
  // just 2 — see render_character.py's own VIEWS-driven loop); re-measured
  // and confirmed frame_fill=0.43 keeps even `dead` (still the worst) at a
  // safe 89.0% before committing to the real render.
  //
  // Same 4 source Mixamo takes/mapping as the original render (unchanged by
  // the quiver addition, which needed no rig/animation work — it was already
  // attached+weighted in the developer's own .blend, baked STATICALLY into
  // every frame, never a separate runtime layer): "mixamo.com" (305f) =
  // idle; "mixamo.com.001" (300f) = ALL THREE spells (one shared take,
  // rendered ONCE via a "reuse" job, file-copied into spell2/spell3 — this
  // bow kit differentiates its 3 skills only by in-game VFX, not pose);
  // "mixamo.com.002" trimmed to 36f = hit; "mixamo.com.003" (207f) = dead.
  //
  // RE-RENDERED AGAIN for the attack-yaw pass (Prompt 1 — fixes "the bow
  // aims weirdly upward"): spell1/2/3 are each now rendered at 5 small yaw
  // OFFSETS from the view's own base facing (tools/blender/
  // render_character.py's ATTACK_YAWS ±45°/±22.5°/0°, added to the
  // character's PIVOT only — camera/lights never move), giving Sprite Lab a
  // small cone of aim poses to pick from at runtime instead of one fixed
  // pose regardless of where the target actually is. Resolution bumped back
  // to 1024 (the developer's own "poor quality" complaint on the prior,
  // resolution-halved 512 render). The shared
  // crop box is computed across EVERY frame of EVERY animation INCLUDING
  // all 5 yaw variants of all 3 spells, together for all 4 views — one box
  // for the whole character, so nothing jumps switching animation OR yaw
  // tag.
  //
  // RE-PACKED AGAIN, resolution only (the developer's "still blurry, mainly
  // when enlarging" report — the SAME class of bug already fixed once for
  // the Memfis prototype): the first pass through
  // this pipeline packed at `--scale 0.28 --cols 11` with the packer's own
  // DEFAULT `--max-width 4096` — idle/spell1-3 (300-305 frames each) came out
  // a tiny 154x141/frame, because `make_spritesheets.py` has NO height cap of
  // its own (only `--max-width` gates COLUMNS; rows/height just grow with
  // frame count) — the low scale was chosen to keep the resulting SHEET under
  // 4096px tall by accident, not because 4096px is a real ceiling on either
  // axis. Re-measured the shared crop box precisely (549x503 native, box
  // (231,275,780,778) — confirms the earlier pack's own crop geometry was
  // already correct, only its OUTPUT scale was too conservative), then solved
  // for the largest `--scale`/`--cols` that keeps BOTH sheet dimensions under
  // 8192px (the same safe desktop/laptop-GPU ceiling the Memfis prototype's
  // fix established — `gl.getParameter(gl.MAX_TEXTURE_SIZE)` reads 16384 on a
  // typical machine, 8192 stays comfortably inside it with margin for older
  // hardware): `--scale 0.85 --cols 17 --max-width 8192` gives idle/spell1-3
  // 467x428/frame (17 cols x 18 rows, 7939x7704 sheet — ~9x more actual
  // pixels than the 154x141 original). hit (36f) and dead (207f) have far
  // more headroom at that base scale (few enough frames that even the packer's
  // own auto column-cap from `--max-width` leaves lots of room) — both pushed
  // to `--anim-scale hit=1.176,dead=1.176` (0.85 x 1.176 = 1.0, i.e. FULL
  // NATIVE crop-box resolution, 549x503/frame; going any higher would just
  // have LANCZOS-upscaled past the real source detail, buying nothing) — hit
  // -> 14x3 grid, 7686x1509 sheet; dead -> 14x15 grid, 7686x7545 sheet — both
  // safely under the 8192 ceiling on both axes. feet/charFrac RE-MEASURED
  // fresh on the new sheets (never assumed carried over — a genuinely
  // different scale/rounding can shift a fraction by a hair) and, this round,
  // CROSS-CHECKED against the raw unscaled Blender source frames directly
  // (crop the same shared box out of `flena_render_out/<view>/idle/
  // f_0000.png`, measure its own alpha bbox) as a second, independent method
  // — the two agreed closely (e.g. ne charFrac 0.7804 packed vs 0.7734 raw,
  // the small gap being ordinary LANCZOS-resize/rounding noise). That
  // cross-check caught that the PRIOR round's own shipped charFrac values
  // (~0.82-0.87) were wrong by a real, non-trivial margin (true value is
  // ~0.75-0.78) — likely a measurement mistake in that earlier pass, not a
  // property of this repack. An over-estimated charFrac makes `planeMetrics()`
  // render the character SMALLER than its intended on-screen height (see the
  // formula in this file's own `planeMetrics` — a bigger charFrac divides the
  // frame down to a smaller world size for the same target height), which
  // plausibly compounded the blur complaint too: a too-small flena invites
  // MORE manual Size+/zoom to compensate, stretching the same texture further.
  // Both feet and charFrac are now DOUBLY-VERIFIED (packed-sheet measurement +
  // raw-source cross-check), superseding the earlier, apparently-mistaken
  // values outright, not just tacked on beside them. `--pad`/`--ref-anim`/
  // `--anchor-frames`/`--target-frames`/`--feet-band` were all left at the
  // packer's own defaults (8/idle/5/1/12), same as the first pass — the ONLY
  // thing that changed this round is the output --scale/--cols/--max-width
  // (and the hit/dead `--anim-scale` multiplier, recomputed for the new base
  // scale) — the crop box, alignment offsets, and frame CONTENT are pixel-
  // identical to the first pass, just rendered at a much less aggressive
  // downscale. See `tools/blender/README.md`, section 3 (Pack),
  // for the general "solve for scale/cols against an 8192 ceiling on BOTH
  // axes, don't just pick a scale that happens to squeak under one" lesson —
  // written there so the next new character gets this right on the FIRST
  // pack, not as a follow-up fix.
  //
  // fps/yoyo carried forward UNCHANGED from the prior "sped up, smoother"
  // pass (idle/hit 36, dead 30, spell1-3 45, idle yoyo:true) — nothing about
  // the attack-yaw pass changes the desired playback speed, so those tuned
  // values were not re-derived.
  //
  // spell1/2/3's own SheetSpec now carries `yawVariants` (see its own doc
  // comment) — all 5 tags share this ONE spec (identical dims, by the
  // shared-crop-box guarantee above), only the FILE differs per tag. The
  // runtime angle->tag mapping (nearestYawTag(), SpriteLab.svelte) is a
  // best-effort first pass verified only by DIRECT VISUAL INSPECTION of the
  // raw rendered frames (m45 rotates the character MORE toward camera/
  // frontal, p45 MORE away/back-facing — confirmed on ne/spell1_{m45,00,
  // p45} frame 0) — NOT verified end-to-end in a live browser (this
  // sandbox's rAF-freeze limitation applies to visually judging bow aim the
  // same way it's applied to every other animated check in this file's
  // history). If the aim direction reads backwards once actually seen in
  // motion, flip the ONE sign noted at nearestYawTag()'s own definition —
  // do not re-derive the whole mapping.
  //
  // v3 — MEMORY REGRESSION found + fixed (the developer reported odd
  // glitching and stutter right after the v2/0.85-scale pack above
  // shipped). Root cause was TWO factors compounding, not one: (1) the
  // 0.85-scale sheets above are individually ~9x more pixels than the
  // original 0.28-scale pack, and (2) SpriteLab.svelte was, independent of
  // this character's own resolution, EAGERLY loading every yaw-tagged
  // texture (5 tags x 3 spells x 4 directions = 60 textures) the instant a
  // figure was added to the roster — a pre-existing pattern that had been
  // cheap at the old low resolution but became catastrophic once combined
  // with the 0.85-scale sheets: back-of-envelope RGBA8 memory
  // (frameW*rows*cols*frameH*4 bytes per sheet, summed across all 60 eagerly
  // -loaded textures) came out to roughly **16GB** for a single figure —
  // almost certainly what read as "glitching/breaking" (a GPU context loss /
  // driver crash under that kind of pressure, not a logic bug).
  //
  // Fixed on TWO fronts, in this order:
  //  1. LAZY yaw-tag loading (SpriteLab.svelte): only the DEFAULT ("00") tag
  //     of a yaw-having anim is now loaded at figure-add time; the other 4
  //     tags are fetched (and cached into AnimState.yawSheets) only the
  //     first time doInteractiveAttack() actually resolves a NON-default tag
  //     for a real attack. The default tag's already-loaded Sheet object is
  //     mirrored (same reference, zero extra memory) into yawSheets so both
  //     the default and any lazily-fetched tag go through ONE uniform
  //     cache-or-fetch code path. This alone cuts the eager-load multiplier
  //     for spells from 60 textures down to 12 (3 spells x 4 dirs x 1 tag).
  //  2. Base resolution rolled back from --scale 0.85 to **--scale 0.4**
  //     (idle/spell1-3 frame 467x428 -> 220x201; hit/dead's own
  //     --anim-scale multiplier is independent of the base --scale and was
  //     left alone, so hit/dead stayed at their full native 549x503 both
  //     before and after this rollback). Even AFTER the lazy-loading fix,
  //     the 0.85-scale sheets alone still worked out to ~4.9GB eager-load —
  //     judged too risky with no direct hardware/symptom confirmation, so
  //     the base scale was pulled back further. At 0.4, eager-load footprint
  //     for one figure is ~1.9GB (idle ~206MB + hit ~177MB + dead ~884MB +
  //     spell1-3 default-tag-only ~619MB, across 4 directions each) — close
  //     to but under the ~2GB baseline the OLD (pre-yaw, 0.28-scale, fully
  //     eager) design already ran at safely for a long time, so this is a
  //     return to a known-safe order of magnitude, not a new guess. Note
  //     `dead` is now the single biggest contributor (884MB of the ~1.9GB
  //     total) precisely because it's the one animation kept at full native
  //     resolution via --anim-scale — if VRAM pressure ever needs trimming
  //     further, that's the first knob to turn down.
  // 220x201/frame is still ~2.6x more pixels than the original 154x141 pack
  // (0.4^2 / 0.28^2), so this IS still a real sharpness improvement over the
  // original blur complaint, just a much more conservative one than 0.85 —
  // this repack's own log (flena_repack2.log) confirms feet/charFrac were
  // RE-MEASURED fresh on the new 0.4-scale sheets (not carried over from the
  // 0.85-scale numbers) and cross-checked against the raw source, same
  // method as the v2 pass. hit/dead/cols/frames/fps/yoyo/yawVariants are
  // otherwise UNCHANGED from v2 (only idle/spell1-3's frameWidth/frameHeight
  // and every view's feet/charFrac moved).
  //
  // Lesson for any FUTURE character: before eagerly loading N texture
  // variants (yaw tags, alternate skins, whatever) x M directions x a given
  // per-sheet resolution, multiply it out and sanity-check the total against
  // a known-safe baseline BEFORE shipping — a resolution fix and a loading-
  // eagerness change can each look reasonable in isolation and still
  // multiply into a crash together. Prefer lazy/on-demand loading for any
  // variant that isn't guaranteed to be used immediately.
  //
  // PHASE-3 REPACK (tools/repack_sheets.py — a from-scratch rebuild off the
  // same raw flena_render_out frames, NOT a re-render): this is the
  // character the whole repack exists to fix — the diagnostic task's own
  // finding was that hit/dead were packed at 549x503 (via the old
  // `--anim-scale hit=1.176,dead=1.176` bolted onto the shared 467x428 the
  // other 4 animations used) while idle/spell1-3 stayed at 467x428 — a real,
  // visible size jump switching to a hit/dead reaction. ALL SIX animations
  // now share ONE frame size (304x358), from ONE shared crop box measured
  // across every frame of every animation AND every yaw tag of all 4 views
  // (20192 frames scanned). That fresh crop box (428x504) came in 22%
  // NARROWER than the old "549x503" estimate — which turned out to just be
  // the old anim-scale-derived hit/dead size, never a real measured box; a
  // per-animation breakdown (widest single anim = 'dead' at 394px) and the
  // developer's sign-off both confirmed the fresh scan.
  // Idle sway measured + removed (13.4-15.0px raw -> 2.4-2.8px residual,
  // an ~80% reduction — above the 1.5px target but accepted per the
  // developer's own sign-off after visually inspecting the sheet; subtle at
  // native resolution). feetOf shift stayed within the 3px target
  // (+1.3 to +1.7px) — no question needed there. Frame counts thinned
  // per-animation (idle 305->48, hit 36->24, dead 207->36, every spell
  // variant 300->36) with fps rescaled to PRESERVE each animation's
  // real-world duration (newFps = oldFps * newFrames/oldFrames). yawVariants
  // (5 tags x 3 spells x 4 views = 60 files) were ALL kept — same coverage
  // as before, just at the corrected uniform frame size. Sheets live under
  // sprites/packed/ (spriteDir); the original, mismatched sheets are left on
  // disk, untouched, unreferenced.
  flena: {
    naming: "variant-anim",
    directional: true,
    spriteDir: "/sprites/packed",
    feet: { ne: 0.9949, nw: 0.9825, se: 0.9721, sw: 0.9701 },
    charFrac: { ne: 0.8062, nw: 0.8062, se: 0.8146, sw: 0.8006 },
    originX: { ne: 0.49931, nw: 0.50028, se: 0.49917, sw: 0.50032 },
    yoyo: false,
    anims: {
      idle: { frameWidth: 315, frameHeight: 356, cols: 9, views: DIRECTIONS, frames: 72, yoyo: true },
      hit: { frameWidth: 315, frameHeight: 356, cols: 5, views: DIRECTIONS, frames: 24 },
      dead: { frameWidth: 315, frameHeight: 356, cols: 7, views: DIRECTIONS, frames: 36 },
      spell1: {
        frameWidth: 315, frameHeight: 356, cols: 8, views: DIRECTIONS, frames: 60,
        // no "00" here: the packer's repack stopped generating a separate
        // spellN_00-suffixed sheet for the centre/no-offset angle and folded
        // it into the plain, untagged file instead — the SAME file the
        // non-yaw-aware code path already reads. Listing "00" as a real tag
        // made animWithTag() compose "spellN00.png", which never existed
        // post-repack (404 for all 4 directions x all 3 spells). See
        // defaultYawTag() below for how the centre angle is represented now.
        yawVariants: ["m45", "m22", "p22", "p45"],
      },
      spell2: {
        frameWidth: 315, frameHeight: 356, cols: 8, views: DIRECTIONS, frames: 60,
        yawVariants: ["m45", "m22", "p22", "p45"], // no "00" — see spell1's comment
        // the Charged Arrow a little slower (2026-10-08, the developer: "slow the whole take slightly, so the
        // charge is felt"): 1.55 s, the category's 1.3 s
        targetDuration: 1.55,
      },
      spell3: {
        frameWidth: 315, frameHeight: 356, cols: 8, views: DIRECTIONS, frames: 60,
        yawVariants: ["m45", "m22", "p22", "p45"], // no "00" — see spell1's comment
      },
    },
  },
  // Zombie — the FIRST character built under the new "addCharacterMonster"
  // convention (the developer's own explicit split: a "hero" still gets the
  // full front+back render, a "monster" only needs FRONT — it's
  // only ever fielded as an enemy, so the back view SpriteLab.svelte reads
  // for a hero-kind figure would never be seen). Only `views: { front: 0 }`
  // in the render config differs from the hero pipeline; everything else
  // (render_character.py, the pack solve, the feet/charFrac measurement
  // method) is identical. Front-only means NO `back` key anywhere below —
  // SpriteLab.svelte's existing view-picking fallback (`vs.includes(want) ?
  // want : vs[0]`, the same code just fixed for Flena's directional bug)
  // already resolves to "front" for either hero- or enemy-kind since it's
  // the only view this character has, with zero special-casing needed.
  //
  // Source: the developer's zombie.blend (4 actions) + a SEPARATE "Zombie
  // Kicking.fbx" export, merged via tools/blender/build_base_zombie.py (the
  // FBX-import counterpart to build_base2.py's own GLTF-import pattern) —
  // his own explicit mapping: mixamo.com->hit, .001->dead, .002->BOTH
  // spell1 and spell2 (one shared take, packed once via a "reuse" job, same
  // as Flena's own spell-sharing precedent), .003->idle. He flagged
  // .004 (a would-be 3rd attack) as possibly missing/buggy and sent the FBX
  // "just in case" — confirmed via direct inspection that mixamo.com.004
  // genuinely does not exist in the blend at all; the FBX's own kick
  // animation (renamed "kick" in the merged base) is the REAL, only source
  // for spell3, not a backup.
  //
  // Facing: yaw=0, FACE_FIX=0.0 — a clean front-on view with no offset
  // needed (confirmed by rendering test stills before committing, per the
  // standing "never guess facing" rule; this character has no back view to
  // determine at all, so only the one yaw needed checking).
  //
  // FRAME_FILL solved via --measure (always run first): the script's own
  // 0.88 default gave a worst-case 102.3% (a leg/kick pose reaching past
  // the frame edge) — solved down to 0.77, bringing the worst case to a
  // safe 89.5%.
  //
  // Packed at --scale 0.49 --cols 20 --max-width 8192 (idle, the worst case
  // at 366 frames, solved to just fit both axes under 8192: 20 cols x 19
  // rows x 402x429/frame = 8040x8151) — no anim-scale bump for the shorter
  // takes (hit/dead/spell1-3 all use the SAME global --cols, so their own
  // sheet width is already capped the same way regardless of their smaller
  // frame count; only their own row count — and therefore height — shrinks
  // for free, well under the ceiling with room to spare. Not squeezed
  // further via anim-scale, unlike memfis/Flena's own hero-tier
  // passes — the "front-only, lighter" monster tier doesn't warrant the
  // same per-animation optimization rigor).
  //
  // feet/charFrac measured on the packed idle sheet's own frame 0 alpha
  // bbox (0.9907/0.7622), cross-checked against the raw unscaled source
  // frame through the packer's own shared crop box, (102,50,923,926) of a
  // 1024x1024 source (0.9863/0.7534) — the two agree closely (ordinary
  // LANCZOS/rounding noise, not a measurement mistake like Flena's own
  // earlier round).
  //
  // PHASE-3 REPACK (tools/repack_sheets.py — a from-scratch rebuild off the
  // same raw zombie_render_out frames, NOT a re-render): crop box (809x870,
  // 1420 frames scanned) matched the earlier documented estimate within
  // ~1.5%, no question needed. Idle sway was already tiny (0.15px raw) and
  // stayed tiny after the fix (0.22px) — no accuracy concern at all here.
  // feetOf shift well within target (+0.9px). Frame counts thinned
  // per-animation (idle 366->48, hit 120->24, dead 178->36, spell1/2
  // 277->36, spell3 202->36) with fps rescaled to PRESERVE each animation's
  // real-world duration (newFps = oldFps * newFrames/oldFrames). Sheets live
  // under sprites/packed/ (spriteDir), not sprites/ — the original,
  // un-repacked sheets are left on disk, untouched, unreferenced.
  zombie: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { front: 0.9946 },
    charFrac: { front: 0.7899 },
    originX: { front: 0.51694 },
    anims: {
      idle: { frameWidth: 368, frameHeight: 395, cols: 9, views: ["front"], frames: 72, yoyo: true },
      hit: { frameWidth: 368, frameHeight: 395, cols: 5, views: ["front"], frames: 24 },
      dead: { frameWidth: 368, frameHeight: 395, cols: 6, views: ["front"], frames: 36 },
      spell1: { frameWidth: 368, frameHeight: 395, cols: 8, views: ["front"], frames: 60 },
      spell2: { frameWidth: 368, frameHeight: 395, cols: 8, views: ["front"], frames: 60 },
      spell3: { frameWidth: 368, frameHeight: 395, cols: 8, views: ["front"], frames: 60 },
    },
  },
  // Second addCharacterMonster (front-only, same convention as zombie above)
  // — the developer's own skeleton.blend, a single Mixamo export with exactly
  // 5 actions (root bone mixamorig:Hips), his own literal mapping:
  // mixamo.com->hit, .001->spell3, .002->idle, .003->BOTH spell1 and spell2
  // (one shared take, packed once via a "reuse" job, the same spell-sharing
  // precedent every character in this roster uses), .004->dead.
  //
  // Facing: yaw=0, FACE_FIX=0.0 — a clean front-on view with no offset
  // needed (confirmed by rendering + VIEWING test stills before committing,
  // per the standing "never guess facing" rule — yaw=180 was independently
  // confirmed to be the clean BACK, ruling out a coincidental match).
  //
  // FRAME_FILL solved via --measure (always run first, across every job —
  // not just the reference action): the script's own 0.88 default gave a
  // worst-case 139.7% (heavily overflowing the frame on several combat
  // clips); solved down to 0.56, bringing the worst case to a safe 88.9%.
  //
  // Packed at --scale 0.95 --cols 16 --max-width 8192 (idle, the worst case
  // at 240 frames, solved to fit both axes exactly under 8192: 16 cols x 15
  // rows x 490x530/frame = 7840x7950 — 240 = 16x15 is a clean divisor grid,
  // no wasted row, which is what made cols=16 the actual optimum among
  // several candidates tried, not just a round number).
  //
  // feet/charFrac measured on the packed idle sheet's own frame 0 alpha
  // bbox (0.9868/0.8566), cross-checked against the raw unscaled source
  // frame through the packer's own shared crop box, (153,252,669,810) of a
  // 1024x1024 source (0.9868 feet exact match / 0.8495 charFrac) — the two
  // agree closely (ordinary LANCZOS/rounding noise).
  //
  // fps: same target-duration method as every other character (idle ~3s,
  // combat one-shots ~1.3s, dead ~2s) — this is a BRAND NEW character with
  // no "old fps" baseline to respect, so each is set directly to
  // round(frames/target) rather than max(old, computed).
  skeleton: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    // IDLE REPLACED — "Zombie Idle (2).fbx" (the file the developer originally
    // sent while complaining about a head-down idle) was actually meant for
    // THIS character, not zombie (his own correction after zombie's own
    // comparison came back showing no real difference). Merged the SAME FBX
    // into a fresh skeleton_base.blend as a new action "idle_v2" (bone-name
    // match re-confirmed: 52/52 fcurve bones matched skeleton's own 65-bone
    // rig, same Mixamo convention) — a real Blender-side comparison PROVED
    // this is the actual fix here: old idle (mixamo.com.002) head-bone
    // rotation +27..+34 deg (chin buried in the ribcage — genuinely the
    // "weirdly down" pose), new idle_v2 -23..-24 deg (level, forward-facing)
    // — confirmed both numerically AND via rendered stills viewed directly.
    //
    // PHASE-3 REPACK (tools/repack_sheets.py — a from-scratch rebuild off
    // the same raw skeleton_render_out frames, NOT a re-render, done on top
    // of the idle_v2 swap above): crop box (504x545, 858 frames scanned)
    // matched the earlier documented estimate within ~2.3%, no question
    // needed. Idle sway was already tiny (0.24px raw) and stayed tiny after
    // the fix (0.17px). feetOf shift EXCEEDED the 3px target (-7.4px) — the
    // old ratio (0.9841, measured against the pre-repack pack's own crop
    // box) differed from a fresh full scan more than any other character's;
    // the developer confirmed trusting the fresh measurement (same reasoning
    // as the crop-box corrections elsewhere in this repack — a fuller/
    // more-thorough scan superseding an earlier, less-thorough one, not a
    // sign of a new defect). Frame counts thinned per-animation (idle
    // 260->48, hit 120->24, dead 200->36, spell1/2 61->36, spell3 156->36)
    // with fps rescaled to PRESERVE each animation's real-world duration
    // (newFps = oldFps * newFrames/oldFrames). Sheets live under
    // sprites/packed/ (spriteDir), not sprites/ — the original, un-repacked
    // sheets are left on disk, untouched, unreferenced.
    feet: { front: 0.9839 },
    charFrac: { front: 0.9631 },
    originX: { front: 0.50983 },
    anims: {
      idle: { frameWidth: 308, frameHeight: 325, cols: 9, views: ["front"], frames: 72, yoyo: true },
      hit: { frameWidth: 308, frameHeight: 325, cols: 5, views: ["front"], frames: 24 },
      dead: { frameWidth: 308, frameHeight: 325, cols: 6, views: ["front"], frames: 36 },
      spell1: { frameWidth: 308, frameHeight: 325, cols: 8, views: ["front"], frames: 60 },
      spell2: { frameWidth: 308, frameHeight: 325, cols: 8, views: ["front"], frames: 60 },
      spell3: { frameWidth: 308, frameHeight: 325, cols: 8, views: ["front"], frames: 60 },
    },
  },
  // Third addCharacterMonster (front-only). Witch.blend — a single Meshy AI
  // export, 5 actions, root bone mixamorig:Hips, developer's own literal
  // mapping: mixamo.com->dead, .001->hit, .002->idle, .003->spell1,
  // .004->BOTH spell2 and spell3 (one shared take — render_character.py
  // rendered spell3 as a plain "reuse" file-copy of spell2's own frames, so
  // both anim folders already existed as real, independent frame sets by
  // the time repack_sheets.py ran — no {"reuse":...} needed at the packer
  // level, unlike zombie/skeleton's spell1/spell2 sharing).
  //
  // Facing: yaw=0, FACE_FIX=0.0 — confirmed via rendered stills (never
  // guessed): yaw=0 shows the corset/staff/hat brim toward camera, yaw=180
  // independently confirmed as the clean back (loose hair from behind, no
  // face, staff on the visually wrong side).
  //
  // FRAME_FILL solved via --measure across every job (idle/hit/dead/spell1/
  // spell2, dead is the worst case — a big lying-down pose): default 0.5
  // gave 94.5% worst-case; solved down to 0.45 for real safety margin
  // (85.1% worst-case) before committing to the real render.
  //
  // Packed via tools/repack_sheets.py (the SAME from-scratch, per-character
  // -scaled pipeline zombie/skeleton went through, not the older
  // make_spritesheets.py) — no prior-phase estimate existed for a first-
  // time character, so EXPECTED_CROP/EXPECTED_IDLE_MAX_H were seeded from a
  // fresh dry-run probe (never checked in) and the real repack matched it at exactly 0.00% deviation.
  // Shared crop box 455x556 (686 frames scanned), scale 310/422=0.7346,
  // target frame 334x408. feetOf[front]=0.9921 (repack script's own printed
  // ratio — the crouched, claw-forward Meshy pose puts the feet very close
  // to the frame's own bottom edge). charFrac = 310/408 = 0.7598 (the
  // repack tool always lands the idle standing height at exactly
  // HERO_TARGET_PX=310 in the post-scale frame, so charFrac is simply
  // 310/frameHeight for every character on this pipeline — the same
  // relationship zombie (310/405=0.7654) and skeleton (310/343=0.9038)
  // already confirm).
  //
  // fps: the same universal target-duration template every repacked
  // character now shares (FRAME_TARGETS are identical across the whole
  // roster post-Phase-3, so the resulting fps values are too) — idle 48f
  // @16fps=3.0s (yoyo), hit 24f@18fps=1.33s, dead 36f@18fps=2.0s, spell1-3
  // 36f@28fps=1.29s each.
  // Aqua (`knight`) is NOT here any more. Her HeroTemplate went in the
  // roster unification (Phase 2, 2026-08-28) and her sheets stayed registered
  // so she could be brought back cheaply; the developer has now decided she is
  // not part of the roster. Sheets, manifest block and this entry moved to
  // web/_legacy_prerepack/sprites/knight/ — nothing was deleted, and putting
  // her back means moving them into place and re-adding a template.
  // gargoyle — the FIFTH addCharacterMonster (front-only). Rendered from the
  // developer's gargoyle.blend via tools/blender/configs/gargoyle.json.
  // FACING, corrected after a wrong first pass: face_fix is 0, NOT 180 — yaw 0
  // is the face (eyes, snout, jaw, horns swept back), yaw 180 is the crest,
  // spine ridge and tail. The first render shipped the BACK view because the
  // crest+spine read as a face+chest at a glance; the tell is the tail, which
  // hangs from the base of the spine and is only prominent from behind.
  // frame_fill 0.5, worst-case occupancy 84.7% on `dead`.
  // Action mapping (developer's own, same as deathknight's):
  //   mixamo.com -> idle, .001 -> dead, .002 -> spell1 AND spell2,
  //   .003 -> spell3, .004 -> hit.
  // spell1/spell2 are the SAME Blender take (a "reuse" job file-copies the
  // frames), so two identical sheets ship — a costed, deliberate duplicate
  // (it costs VRAM; an open item).
  // PACKED AT crop_pad 12, not the global 2: from the front the spread wings
  // make `spell3` as wide as the shared crop box itself, so at pad 2 its +6px
  // anchor correction was clamped to zero and it drifted -5.74px (over the 4px
  // limit). With the wider pad every animation lands within 0.25px.
  // SPEEDS (developer: idle slightly faster than the take, hit noticeably
  // faster — "v Blenderu improvizovane"): expressed as targetDuration, never
  // fps, so a future re-pack that changes frame counts stays speed-neutral.
  //
  // GROUND LINE (feet — 0.9707, NEVER CHANGED): in a real battle Gargoyle
  // floated ~33-58px above the ground. `feetOf` was tried at 0.692743 first
  // (shifting the sprite's own anchor row down to compensate) — it DID
  // ground the feet, but dragged the whole sprite (head included) down with
  // it and blew the bar-to-head gap out to ~40px, because Battle.svelte's
  // barAnchorPctOf() positions the HP bar from a completely separate table
  // (CONTENT_OFFSET), never from this file's feetOf — moving one without
  // the other desyncs them. The float was never a texture-anchor problem at
  // all: 0.9707 is the real, correctly-measured feet row (confirmed via a
  // live alpha-scan). The actual cause was Battle.svelte's own
  // CONTENT_OFFSET.Gargoyle.bottomPad — a stale, DOM-art-era value
  // (0.1928, sized for the old static PNG) that was never re-measured once
  // Gargoyle got sheet coverage. Fixed there instead (0.1928→0.0016,
  // matching Skeleton/Deathknight's own packed-character convention) — see
  // that table's own comment in Battle.svelte for the full derivation,
  // including the proof that CONTENT_OFFSET.bottomPad and heightFrac are
  // the two levers (grounding vs. bar gap respectively), never this feet
  // value. Left at 0.9707 here so this comment doesn't drift from a
  // config value that turned out to need no change.
  //
  // TAIL UP (2026-10-12): re-rendered from gargoyle_tail55.blend, the tail
  // turned up behind him (configs/gargoyle.json `_note_tail`). It used to hang
  // under his feet and was the bottom of his standing silhouette, so charFrac
  // (0.8353 -> 0.8314, the idle's frame-0 alpha box, the method that gives
  // 0.8353 on the sheet before) now ends at his feet and he is drawn ~16%
  // bigger - the developer's choice over pinning the old size. originX
  // 0.55125 -> 0.51972: the tail had pulled his centre off his body.
  gargoyle: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { front: 0.9654 },
    charFrac: { front: 0.8314 },
    originX: { front: 0.51972 },
    anims: {
      idle: { frameWidth: 350, frameHeight: 344, cols: 8, views: ["front"], frames: 72, yoyo: true, targetDuration: 2.8 },
      hit: { frameWidth: 350, frameHeight: 344, cols: 5, views: ["front"], frames: 24, targetDuration: 0.9 },
      dead: { frameWidth: 350, frameHeight: 344, cols: 6, views: ["front"], frames: 36 },
      spell1: { frameWidth: 350, frameHeight: 344, cols: 8, views: ["front"], frames: 60 },
      spell2: { frameWidth: 350, frameHeight: 344, cols: 8, views: ["front"], frames: 60 },
      spell3: { frameWidth: 350, frameHeight: 344, cols: 8, views: ["front"], frames: 60 },
    },
  },
  witch: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { front: 0.9918 },
    charFrac: { front: 0.7614 },
    originX: { front: 0.58998 },
    anims: {
      idle: { frameWidth: 331, frameHeight: 394, cols: 10, views: ["front"], frames: 72, yoyo: true },
      hit: { frameWidth: 331, frameHeight: 394, cols: 5, views: ["front"], frames: 24 },
      dead: { frameWidth: 331, frameHeight: 394, cols: 7, views: ["front"], frames: 36 },
      spell1: { frameWidth: 331, frameHeight: 394, cols: 9, views: ["front"], frames: 60 },
      spell2: { frameWidth: 331, frameHeight: 394, cols: 9, views: ["front"], frames: 60 },
      spell3: { frameWidth: 331, frameHeight: 394, cols: 9, views: ["front"], frames: 60 },
    },
  },
  // Fourth addCharacterMonster (front-only). deathKnight.blend — a single
  // Meshy AI export, 6 actions, root bone mixamorig:Hips, developer's own
  // literal mapping: mixamo.com->dead, .001->spell3, .002->spell1,
  // .003->spell2, .004->idle, .005->hit — all 6 map to 6 DISTINCT outputs,
  // no sharing (unlike witch's shared spell2/spell3). Final-boss content
  // per the developer ("final boss at Nelychbo"), but this entry is otherwise
  // a plain front-only monster like every other one here — no special
  // wiring, no boss-specific fields exist anywhere in this file.
  //
  // Facing: yaw=0, FACE_FIX=0.0 — confirmed via rendered stills: yaw=0
  // shows the glowing blue eyes + sword held vertically in front + both
  // feet toward camera; yaw=180 independently confirmed as the clean back
  // (no face, sword raised straight up overhead instead — a completely
  // different silhouette, not a coincidental symmetric match).
  //
  // FRAME_FILL solved via --measure across every job (spell2, a big lunge,
  // is the worst case): 0.5 gave 81.0% worst-case — already comfortably
  // safe, kept at 0.5 rather than shrinking further.
  //
  // Packed via tools/repack_sheets.py, same as witch above — fresh
  // dry-run-probed EXPECTED_CROP/EXPECTED_IDLE_MAX_H, matched at exactly
  // 0.00% deviation on the real run. Shared crop box 467x592 (587 frames
  // scanned), scale 310/339=0.9145, target frame 427x541. feetOf[front]=
  // 0.9787 (repack script's own printed ratio). charFrac = 310/541 =
  // 0.5729 (a tall, armored, wide-legged stance — the frame carries a lot
  // of headroom above 310px for the raised-sword spell poses, hence the
  // lower fraction than witch/zombie/skeleton).
  //
  // fps: STALE comment removed here — it described a 48-frame idle@16fps
  // that no longer exists (the idle take was swapped later, sword sheathed
  // -> raised; 60 frames now, nobody
  // updated this comment at the time). The idle-specific `targetDuration:
  // 3.45` that replaced it WAS a deliberate, developer-requested choice
  // ("idle slowed by ~15% (3.0 -> 3.45s) on the developer's own live look")
  // — just documented in heroAnims.test.ts's own comment, never here, which
  // is why a plain read of THIS file alone made it look undocumented. Having
  // now seen the roster play side by side, the developer asked to reverse
  // that slowdown and drop this exception too — removed outright (not left
  // as an explicit `targetDuration: 3.0`, since that would just duplicate
  // what TARGET_DURATION.idle already gives every other non-excepted
  // character for free). heroAnims.test.ts's own assertions for this
  // updated to match. Other anims: hit 24f@18fps=1.33s, dead 36f@18fps=2.0s,
  // spell1-3 36f@28fps=1.29s each — all category defaults, untouched.
  // RE-RENDERED 2026-09-08 at cam_elev 10 (was 22), from three .blend files
  // instead of one — his idle and spell3 had been injected into the sheets by
  // hand from files with no config, so nothing here could be re-derived. Every
  // number below moved as a consequence and each was re-measured:
  //   frame 427x541 -> 363x465   scale 0.9145 -> 0.7769   feet .9787 -> .9825
  //   originX .51585 -> .50696   charFrac .5729 -> .6667
  // charFrac is NOT the packed idle's own silhouette (that measures 0.7720 —
  // a two-metre blade held upright, the trap rule 6b is about). It is the
  // knight's BODY: charHeightPx/frameHeight = 310/465, cross-checked against
  // the raw scale-reference render put through the same crop box and scale,
  // which gives 308px at frame 0 — 0.7% under, because frame 0 is not quite
  // the tallest frame of that loop.
  deathknight: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { front: 0.9825 },
    charFrac: { front: 0.6667 },
    originX: { front: 0.50696 },
    anims: {
      // targetDuration override REMOVED (was 3.45 -> 17.39fps, an
      // undocumented outlier) — now the roster-wide idle default 3.0s,
      // giving 60/3.0 = 20fps.
      idle: { frameWidth: 363, frameHeight: 465, cols: 9, views: ["front"], frames: 60, yoyo: true },
      hit: { frameWidth: 363, frameHeight: 465, cols: 6, views: ["front"], frames: 24 },
      dead: { frameWidth: 363, frameHeight: 465, cols: 7, views: ["front"], frames: 36 },
      spell1: { frameWidth: 363, frameHeight: 465, cols: 9, views: ["front"], frames: 60 },
      spell2: { frameWidth: 363, frameHeight: 465, cols: 9, views: ["front"], frames: 60 },
      spell3: { frameWidth: 363, frameHeight: 465, cols: 9, views: ["front"], frames: 60 },
    },
  },
  /**
   * Lena — HERO (back+front), cleric with a bone-parented book in the left
   * hand. The developer's hand-posed -70/-80deg wrist rotation was NOT baked
   * in the takes and was applied as a constant per-keyframe quaternion
   * offset before the render (tools/blender/configs/lena.json). `dead`
   * hides the book from frame 117 — it falls below the body's own ground
   * line there and would have grown the shared crop box downward, shrinking
   * the character in every animation. spell2/spell3 share one Blender take
   * (the render's own "reuse" copy — the costed-duplication decision).
   * Rendered at frame_fill 0.80, NOT the 0.44 a raw measure_fit demanded
   * (measure_fit counts travel the grounding correction cancels).
   * No targetDuration overrides: every animation runs the category defaults
   * (idle 3.0s -> 24fps, hit 1.3s -> 18fps, dead 2.0s -> 18fps,
   * spell1-3 1.3s -> 46fps).
   */
  lena: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { back: 0.9967, front: 0.9742 },
    charFrac: { back: 0.7709, front: 0.7562 },
    originX: { back: 0.4446, front: 0.5566 },
    anims: {
      idle: { frameWidth: 354, frameHeight: 406, cols: 9, views: ["back", "front"], frames: 72, yoyo: true },
      hit: { frameWidth: 354, frameHeight: 406, cols: 5, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 354, frameHeight: 406, cols: 7, views: ["back", "front"], frames: 36 },
      spell1: { frameWidth: 354, frameHeight: 406, cols: 9, views: ["back", "front"], frames: 60 },
      spell2: { frameWidth: 354, frameHeight: 406, cols: 9, views: ["back", "front"], frames: 60 },
      spell3: { frameWidth: 354, frameHeight: 406, cols: 9, views: ["back", "front"], frames: 60 },
    },
  },
  /**
   * Ryass — HERO (back+front), blue-haired caster with glasses. NO prop
   * (the first hero without one since rules 6d/6f) and six SEPARATE takes —
   * one per animation, no reuse pair, so all 12 sheets are unique content.
   * That costs nothing extra: reuse pairs duplicate their content into two
   * files anyway, and Ryass's narrow 278px frame
   * makes him the LIGHTEST hero at 273.7 MB. measure_fit's 130.5% on dead
   * was rule-6e false pessimism a fourth time (1.71 m of travel — the most
   * of any character): the test render clipped 0 of 440 frames.
   * Ground-line spread 0.3%/0.0% (rule 6f scale — second-best after Lena).
   * No targetDuration overrides: category defaults (idle 3.0s -> 24fps,
   * hit 1.3s -> 18fps, dead 2.0s -> 18fps, spell1-3 1.3s -> 46fps).
   */
  ryass: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { back: 0.9942, front: 0.9884 },
    charFrac: { back: 0.8369, front: 0.8262 },
    originX: { back: 0.43492, front: 0.56478 },
    anims: {
      idle: { frameWidth: 280, frameHeight: 374, cols: 10, views: ["back", "front"], frames: 72, yoyo: true },
      hit: { frameWidth: 280, frameHeight: 374, cols: 6, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 280, frameHeight: 374, cols: 7, views: ["back", "front"], frames: 36 },
      spell1: { frameWidth: 280, frameHeight: 374, cols: 9, views: ["back", "front"], frames: 60 },
      spell2: { frameWidth: 280, frameHeight: 374, cols: 9, views: ["back", "front"], frames: 60 },
      spell3: { frameWidth: 280, frameHeight: 374, cols: 9, views: ["back", "front"], frames: 60 },
    },
  },
  /**
   * Grayet — HERO (back+front), ranged mage with a crystal-topped staff
   * bone-parented to mixamorig:LeftHand (from "Archmage Tom.blend"; the
   * staff was already attached, no build_base/place.py step needed).
   * Facing determined empirically via test_yaws.py (yaw=0 clean FRONT —
   * face+crystal toward camera; yaw=180 clean BACK — cape/back-of-head/
   * raised staff), matching lena/ryass's own FACE_FIX=20 convention.
   * spell1/spell2 share ONE Blender take (mixamo.com.002) via the render's
   * own "reuse" copy — same costed-duplication decision as lena/witch/
   * gargoyle.
   * mixamo.com.005 (a byte-for-byte duplicate of mixamo.com.001, confirmed
   * via a Blender pose-hash probe: 285/285 sampled pose components exact,
   * max diff 0.000000) was deliberately NOT rendered, per the developer's
   * own explicit instruction to ignore it. dead's measure_fit 134.9% was
   * rule-6e false pessimism (grounding correction cancels root motion the
   * raw estimate can't see): the real render clipped 0 of 356 frames, and
   * the PACKED dead sheet is clean too (worst occupancy 77.2%, 0 of 72
   * frames touching an edge).
   * idle FRAME_TARGET_OVERRIDES to 60 (not the global 72): at frame
   * 538x377 the best grid under 4096px is 7x10 = 70 slots, one short of
   * 72 — same class of issue as deathknight, same fix (60 stays
   * consistent with the spell targets and lands on a round 60/3.0s =
   * 20fps). Every other animation runs the category defaults (hit
   * 24f/1.3s -> 18fps, dead 36f/2.0s -> 18fps, spell1-3 60f/1.3s -> 46fps).
   * feet/charFrac measured on the packed idle sheet's own frame-0 alpha
   * bbox, cross-checked against the raw unscaled source frame (back
   * charFrac 0.8276 packed vs 0.8163 raw, front 0.7188 vs 0.7085 — both
   * agree within ~1.5%, ordinary LANCZOS/rounding noise, not a mistake).
   */
  grayet: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { back: 0.9744, front: 0.9612 },
    charFrac: { back: 0.9199, front: 0.8635 },
    originX: { back: 0.49072, front: 0.51045 },
    anims: {
      idle: { frameWidth: 544, frameHeight: 337, cols: 6, views: ["back", "front"], frames: 60, yoyo: true },
      hit: { frameWidth: 544, frameHeight: 337, cols: 4, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 544, frameHeight: 337, cols: 5, views: ["back", "front"], frames: 36 },
      spell1: { frameWidth: 544, frameHeight: 337, cols: 6, views: ["back", "front"], frames: 60 },
      spell2: { frameWidth: 544, frameHeight: 337, cols: 6, views: ["back", "front"], frames: 60 },
      spell3: { frameWidth: 544, frameHeight: 337, cols: 6, views: ["back", "front"], frames: 60 },
    },
  },
  /**
   * Dagerna — HERO (back+front), dagger rogue rebuilt from scratch
   * ("dagernaNew.blend") after the previous Dagerna was removed for a
   * from-scratch rebuild. spell1/spell2/spell3's own kit mapping and the
   * hit-animation trim (a wrist-bone rotation drifts the dagger into her own
   * chin/chest past ~frame 80 of the 109-frame source take — visually
   * confirmed clipping at frame 95, still fine at 80) are documented in
   * tools/repack_sheets.py's own CHARACTERS["dagerna"] comment. feet/charFrac
   * measured on the packed idle sheet's own frame-0 alpha bbox, cross-checked
   * against the raw unscaled source frame (back charFrac 0.8216 packed vs
   * 0.8096 raw, front 0.8486 vs 0.8350 — both agree within ~1.5%, ordinary
   * LANCZOS/rounding noise, not a mistake).
   */
  dagerna: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { back: 0.9621, front: 0.9643 },
    charFrac: { back: 0.8271, front: 0.8324 },
    originX: { back: 0.50079, front: 0.51562 },
    anims: {
      idle: { frameWidth: 327, frameHeight: 376, cols: 9, views: ["back", "front"], frames: 72, yoyo: true },
      hit: { frameWidth: 327, frameHeight: 376, cols: 5, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 327, frameHeight: 376, cols: 7, views: ["back", "front"], frames: 36 },
      spell1: { frameWidth: 327, frameHeight: 376, cols: 9, views: ["back", "front"], frames: 60 },
      spell2: { frameWidth: 327, frameHeight: 376, cols: 9, views: ["back", "front"], frames: 60 },
      spell3: { frameWidth: 327, frameHeight: 376, cols: 9, views: ["back", "front"], frames: 60 },
    },
  },
  /**
   * Grave Digger — addCharacterMonster (front-only), an emaciated ghoul with a
   * bone-parented shovel on RightHand. Rendered from the developer's own
   * graveDigger.blend; action mapping is his (addCharacter.txt), with
   * mixamo.com.004 left unassigned and deliberately not rendered.
   *
   * frame_fill is 0.46, much lower than --measure suggests, and that is the
   * point of the number rather than a mistake: this rig's spell1 raises the
   * shovel straight overhead, and the camera's fixed aim leaves ~22% of the
   * frame dead below the feet while that swing runs off the TOP. See the
   * config's own note and tools/blender/README.md (section 2a, Fit) for the model that solved it.
   * It costs nothing here — idle is still 385px in source against a 310px
   * target, so the derived scale (0.8052) is comfortably a downscale.
   *
   * feet/charFrac are the fresh measurement, and charFrac was cross-checked
   * against the RAW source frame through the same crop box (packed 0.6054 vs
   * raw 0.5981) rather than trusted from the packed sheet alone. The shovel
   * sits low through the whole idle take (prop-above-body 2.9%), so this is
   * the body's own height — rule 10c's silhouette trap does not bite.
   */
  gravedigger: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { front: 0.9797 },
    charFrac: { front: 0.6408 },
    originX: { front: 0.53409 },
    anims: {
      idle: { frameWidth: 414, frameHeight: 490, cols: 9, views: ["front"], frames: 60, yoyo: true },
      hit: { frameWidth: 414, frameHeight: 490, cols: 5, views: ["front"], frames: 24 },
      dead: { frameWidth: 414, frameHeight: 490, cols: 7, views: ["front"], frames: 36 },
      spell1: { frameWidth: 414, frameHeight: 490, cols: 9, views: ["front"], frames: 60 },
      spell2: { frameWidth: 414, frameHeight: 490, cols: 9, views: ["front"], frames: 60 },
      spell3: { frameWidth: 414, frameHeight: 490, cols: 9, views: ["front"], frames: 60 },
    },
  },
  /**
   * Banshee — addCharacterMonster (front-only, 2026-10-08), a gaunt undead
   * spirit, no prop. Rendered from the developer's Banshee.blend through
   * tools/blender/straighten_facing.py (her two spell takes turned to face the
   * camera like her idle, on his call) - configs/banshee.json has the mapping,
   * the hit trim (33..210) and how both were measured.
   *
   * feet/charFrac are the fresh measurement, charFrac cross-checked against
   * the RAW source frame through the same crop box (packed 0.9006 vs raw
   * 0.8987). Her crop box carries a crop_pad of 20 (repack_sheets.py) so her
   * death's anchor shift is not clamped at the frame's edge.
   */
  banshee: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { front: 0.9593 },
    charFrac: { front: 0.9006 },
    originX: { front: 0.5247 },
    anims: {
      idle: { frameWidth: 355, frameHeight: 342, cols: 8, views: ["front"], frames: 72, yoyo: true },
      hit: { frameWidth: 355, frameHeight: 342, cols: 5, views: ["front"], frames: 24 },
      dead: { frameWidth: 355, frameHeight: 342, cols: 6, views: ["front"], frames: 36 },
      spell1: { frameWidth: 355, frameHeight: 342, cols: 8, views: ["front"], frames: 60 },
      spell2: { frameWidth: 355, frameHeight: 342, cols: 8, views: ["front"], frames: 60 },
      spell3: { frameWidth: 355, frameHeight: 342, cols: 8, views: ["front"], frames: 60 },
    },
  },
  /**
   * Bone Golem — addCharacterMonster (front-only, 2026-10-08), an earth tank of
   * bone plates bound in chains, no prop. Rendered from the developer's
   * Bone_golem.blend through tools/blender/straighten_facing.py (hit and his
   * three spells turned to face the camera like his idle),
   * tools/blender/root_in_place.py (spell3's leap in place) and
   * tools/blender/bone_offset.py (his head raised 18 degrees in every take but
   * the hit and the death, 2026-10-09), all on his call - configs/bonegolem.json
   * has the mapping, the trims and how they were measured.
   *
   * THE ROSTER'S WIDEST FRAME, 569x506 (spell1's swing): no grid under 4096px
   * holds 60 frames of it, so idle and the spells are 56 (repack_sheets.py
   * FRAME_TARGET_OVERRIDES). charFrac measured on the packed idle and
   * cross-checked on the raw frame: 0.5988 vs 0.5993. His spell3 leap is
   * pinned to the floor in the frames and lifted in the scene (spellLooks.ts
   * LEAP_LIFT, the developer's pick 2026-10-09 over keeping it in the frames,
   * which made them 574x779 at 35). spell2 is his roar alone, 1.8 s of the
   * take, played at its own speed rather than squeezed into 1.3 s (the
   * developer: "so the buff does not slow the battle", ~1.8 s).
   */
  bonegolem: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { front: 0.9888 },
    charFrac: { front: 0.5988 },
    originX: { front: 0.5037 },
    anims: {
      idle: { frameWidth: 569, frameHeight: 506, cols: 7, views: ["front"], frames: 56, yoyo: true },
      hit: { frameWidth: 569, frameHeight: 506, cols: 5, views: ["front"], frames: 24 },
      dead: { frameWidth: 569, frameHeight: 506, cols: 6, views: ["front"], frames: 36 },
      spell1: { frameWidth: 569, frameHeight: 506, cols: 7, views: ["front"], frames: 56 },
      spell2: { frameWidth: 569, frameHeight: 506, cols: 7, views: ["front"], frames: 56, targetDuration: 1.8 },
      spell3: { frameWidth: 569, frameHeight: 506, cols: 7, views: ["front"], frames: 56 },
    },
  },
  /**
   * Lich — addCharacterMonster (front-only, 2026-10-09), the graveyard's boss:
   * a crowned skeleton king with a scythe-staff. Rendered from the developer's
   * SIX .blend files (one per take, the scythe placed per take) in six passes
   * into one tree, all pinned to one camera (cam_scale_factor 0.7227, the idle
   * pass's own) - configs/lich.json has the mapping, the trims, the facing
   * correction of his three spells and the scythe slid up his idle's hand to
   * grayet's height.
   *
   * charFrac measured on the packed idle and cross-checked on the raw frame:
   * 0.9412 vs 0.9315. His raised scythe is in the silhouette on purpose (it
   * sets his scale like grayet's staff sets grayet's).
   */
  lich: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { front: 0.9931 },
    charFrac: { front: 0.9412 },
    originX: { front: 0.4434 },
    anims: {
      idle: { frameWidth: 367, frameHeight: 323, cols: 8, views: ["front"], frames: 72, yoyo: true },
      hit: { frameWidth: 367, frameHeight: 323, cols: 5, views: ["front"], frames: 24 },
      dead: { frameWidth: 367, frameHeight: 323, cols: 6, views: ["front"], frames: 36 },
      spell1: { frameWidth: 367, frameHeight: 323, cols: 7, views: ["front"], frames: 60 },
      spell2: { frameWidth: 367, frameHeight: 323, cols: 7, views: ["front"], frames: 60 },
      spell3: { frameWidth: 367, frameHeight: 323, cols: 7, views: ["front"], frames: 60 },
    },
  },
  /**
   * Hanca — 2-view HERO, red-haired duellist in leather. Rendered in THREE
   * passes, one per .blend the developer's addCharacter.txt names: Hanca1 →
   * spell1 (+spell3 reuse), Hanca2 → idle/hit/dead, Hanca3 → spell2 from
   * frame 76. The passes share one camera because each config pins
   * `cam_ref_action` to the idle — without that, cam_setup() would scale the
   * rig off each pass's own first job and she would change size between
   * animations.
   *
   * IDLE IS mixamo.com.004 — the action the developer's addCharacter.txt
   * assigns to it. A middle round swapped it for mixamo.com.001 on my own
   * reading of the two takes (.004 is much stiller and stands at a different
   * shoulder angle); that swap was a mistake and this is the revert. The note
   * decides which take is the idle, not a measurement of the take.
   *
   * She is ~3.5% SMALLER than the .001 round shipped her, i.e. back to the
   * size of the first batch: scale is derived from the idle's own silhouette
   * height, and .004 stands 408px where .001 stood 394px.
   *
   * KNOWN, MEASURED, NOT FIXED: the ground-line spread across animations is
   * 8.15% of the frame (back view; front 5.90%), over rule 6f's ~5% "can be
   * visible" mark, and the gap runs between spell2 (highest) and hit
   * (lowest) — that is those two takes' own stance-depth geometry, not a bad
   * frame_start. The packer anchors horizontally only, by deliberate design
   * (rule 6f: stance depth is animation content), and ANCHOR_Z is off
   * globally in the developer's own camera script — so this is not something
   * to fix here. If it reads as her floating during spell2 in a real battle,
   * the fix is a different source take. Re-measure with
   * tools/measure_spread.py, which names both ends of the gap.
   */
  hanca: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { back: 0.9791, front: 0.9791 },
    charFrac: { back: 0.9155, front: 0.9009 },
    originX: { back: 0.53291, front: 0.47084 },
    anims: {
      idle: { frameWidth: 339, frameHeight: 343, cols: 9, views: ["back", "front"], frames: 72, yoyo: true },
      hit: { frameWidth: 339, frameHeight: 343, cols: 5, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 339, frameHeight: 343, cols: 6, views: ["back", "front"], frames: 36 },
      spell1: { frameWidth: 339, frameHeight: 343, cols: 8, views: ["back", "front"], frames: 60 },
      spell2: { frameWidth: 339, frameHeight: 343, cols: 8, views: ["back", "front"], frames: 60 },
      spell3: { frameWidth: 339, frameHeight: 343, cols: 8, views: ["back", "front"], frames: 60 },
    },
  },
  /**
   * Longbo — 2-view HERO, an elf archer. The bow and the back quiver are part
   * of the rig's own armature-modified mesh set, not separately bone-parented
   * props (measure_props finds none), so they were inside the fit measurement
   * from the start. Rendered in TWO passes, one per .blend the developer's
   * addCharacter.txt names: Longbo1 → spell1 (+spell3 reuse), spell2, dead,
   * hit; Longbo2 → idle. Both pin `cam_ref_action` to the idle so the two
   * passes share one camera calibration.
   *
   * Taking the idle from the file the note actually names paid off in a way
   * nothing predicted: his cross-view idle centroid spread collapsed from
   * 16.87px to 0.08px. The back and front idles now sit on the same
   * horizontal spot to a tenth of a pixel. Everything else barely moved —
   * idle silhouette height 385→384px, crop box unchanged at 450×556.
   *
   * spell2 is 41 frames and is kept whole: it is already under the 60-frame
   * target, and the packer never pads a short take up to one.
   *
   * Ground-line spread is 5.80% (back view), just over rule 6f's ~5% mark:
   * idle's frame-0 silhouette bottom sits ~26px HIGHER on screen than hit's
   * (418 vs 444 — a smaller y is further up), i.e. hit reaches lower rather
   * than idle standing deeper. Same category as hanca's spell2 and well
   * under memfis's shipped 10.87% front view. Measure it with
   * tools/measure_spread.py, which names both ends of the gap.
   */
  longbo: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { back: 0.9609, front: 0.9628 },
    charFrac: { back: 0.7393, front: 0.7441 },
    originX: { back: 0.50227, front: 0.49604 },
    anims: {
      idle: { frameWidth: 352, frameHeight: 422, cols: 10, views: ["back", "front"], frames: 72, yoyo: true },
      hit: { frameWidth: 352, frameHeight: 422, cols: 5, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 352, frameHeight: 422, cols: 7, views: ["back", "front"], frames: 36 },
      spell1: { frameWidth: 352, frameHeight: 422, cols: 9, views: ["back", "front"], frames: 60 },
      spell2: { frameWidth: 352, frameHeight: 422, cols: 7, views: ["back", "front"], frames: 41 },
      spell3: { frameWidth: 352, frameHeight: 422, cols: 9, views: ["back", "front"], frames: 60 },
    },
  },
  /**
   * Mesna — 2-view HERO, mythical; a bare-chested axeman. The first character
   * carrying CRIT takes: spell1_crit/spell3_crit are the developer's own
   * alternate animations for a critical hit of those spells. Nothing selects
   * them yet (see the AnimName comment at the top of this file); they are
   * packed now because the shared crop box spans every animation a character
   * has, so adding them later would move it and force a full repack.
   *
   * idle is cut to 368 of its 676 source frames. A pose-distance scan says the
   * only genuinely clean loop point is the take's own end (f676, d=0.0011) and
   * f368 is the best inside the requested window (d=0.383) — but idle plays
   * yoyo, so no seam is ever shown and that is not what the cut buys. What it
   * buys is sampling density: the packer thins idle to 72 frames either way,
   * and from 368 that is one kept frame per 5.1 source frames, not per 9.4.
   *
   * Alignment is the best in this batch — every anchor correction came out
   * 0-1px and the ground-line spread is 0.23% (front) / 2.78% (back, all of it
   * `dead`, which the packer skips anchoring on purpose; without it, 0.00%).
   * charFrac carries ~10% of axe above the head (rule 10c), the same order as
   * memfis's shipped 10.8%, so the body renders a touch under target.
   */
  mesna: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { back: 0.978, front: 0.976 },
    charFrac: { back: 0.7262, front: 0.7053 },
    originX: { back: 0.46974, front: 0.55633 },
    anims: {
      idle: { frameWidth: 380, frameHeight: 431, cols: 9, views: ["back", "front"], frames: 72, yoyo: true },
      hit: { frameWidth: 380, frameHeight: 431, cols: 5, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 380, frameHeight: 431, cols: 7, views: ["back", "front"], frames: 36 },
      spell1: { frameWidth: 380, frameHeight: 431, cols: 9, views: ["back", "front"], frames: 60 },
      spell2: { frameWidth: 380, frameHeight: 431, cols: 9, views: ["back", "front"], frames: 60 },
      spell3: { frameWidth: 380, frameHeight: 431, cols: 9, views: ["back", "front"], frames: 60 },
      spell1_crit: { frameWidth: 380, frameHeight: 431, cols: 9, views: ["back", "front"], frames: 60 },
      spell3_crit: { frameWidth: 380, frameHeight: 431, cols: 9, views: ["back", "front"], frames: 60 },
    },
  },
  /**
   * Mohan — 2-view HERO, mythical; a pale duellist in a white coat with a thin
   * blade and enormous sweeping hair. Carries spell1_crit only (his source has
   * one crit take, unlike mesna's two). Of the 15 actions in his file the
   * developer marked 8 unusable and .012 a duplicate of .009, so 7 jobs render;
   * hit is trimmed to 30-190 (a lead-in and a 90-frame motionless tail, which
   * would otherwise eat a third of the 24 frames the packer keeps).
   *
   * The crop box is 942x955 of a 1024 canvas — nearly the whole frame — and
   * that is the HAIR, not the body: it sweeps almost the full width in the
   * spell takes. Hence a charFrac (0.61-0.65) well below the rest of the
   * batch even though he is a normal-sized man; the shared box has to hold
   * the hair, so the body occupies less of it.
   *
   * He was rendered at frame_fill 0.68, and the worst frame ends up 7px from
   * the canvas edge. Nothing clips (check_clipping), so the render stands —
   * but there is no margin left, and a re-render of any take should re-check
   * rather than assume 0.68 still fits.
   *
   * Ground-line spread reads 7.63% (back) but 2.12% without `dead`, which the
   * packer skips anchoring on purpose (falling sideways is the intent) — so
   * this is benign, unlike hanca's, which is a live take.
   */
  mohan: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    // GEOMETRY RE-MEASURED after his idle was trimmed to source frames 16-145
    // (see tools/blender/configs/mohan.json). A shorter take has a different
    // tallest frame — idle max height 627 -> 626 — which moves the solved
    // scale, and every fraction below is a fraction of frameHeight, so all of
    // them move with it. None of these is carried over from the old numbers.
    feet: { back: 0.9489, front: 0.9367 },
    // Measured on idle frame 0 (alpha bbox height / frameHeight) and
    // cross-checked against the raw source frame through the same crop box,
    // as tools/blender/README.md requires: back 0.6448 vs 0.6439 raw, front
    // 0.6047 vs 0.6030 raw. Nothing verifies charFrac against the manifest —
    // the manifest does not carry it — so this is the only measurement there is.
    charFrac: { back: 0.6674, front: 0.6717 },
    originX: { back: 0.49192, front: 0.50851 },
    anims: {
      idle: { frameWidth: 488, frameHeight: 466, cols: 8, views: ["back", "front"], frames: 60, yoyo: true },
      hit: { frameWidth: 488, frameHeight: 466, cols: 5, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 488, frameHeight: 466, cols: 6, views: ["back", "front"], frames: 36 },
      spell1: { frameWidth: 488, frameHeight: 466, cols: 8, views: ["back", "front"], frames: 60 },
      spell2: { frameWidth: 488, frameHeight: 466, cols: 8, views: ["back", "front"], frames: 60 },
      spell3: { frameWidth: 488, frameHeight: 466, cols: 8, views: ["back", "front"], frames: 60 },
      spell1_crit: { frameWidth: 488, frameHeight: 466, cols: 8, views: ["back", "front"], frames: 60 },
    },
  },
  /**
   * Feekin — 2-view HERO, mythical; a bare-fisted brawler in wrapped hands
   * and a fighter's sash. The only character in this batch with NO prop of
   * any kind — one mesh with an armature modifier, nothing bone-parented —
   * so both of the traps that shaped the other five entries (rule 6d,
   * measure_fit cannot see a prop; rule 10c, a silhouette-derived number
   * carries the prop) simply have nothing to bite on here. His 396x489 crop
   * box is the smallest of the six for the same reason.
   *
   * Rendered at frame_fill 0.46 with a solved ceiling of 0.795, so there is
   * real margin left; nothing clips (check_clipping, all 2332 frames).
   *
   * Carries spell1_crit + spell3_crit (both from the developer's own alternate
   * takes). Nothing plays them yet.
   *
   * Ground-line spread reads 9.56% (back) / 3.83% (front), over rule 6f's
   * ~5% soft flag on the back view. It is real and it is stance depth: the
   * gap runs from `spell2` (a power-up where he stands bolt upright) to
   * `spell3_crit` (a deep crouch). That is animation content the packer
   * deliberately does not anchor away, and it is smaller than memfis's
   * own 10.87%, which is what turned that mark into a flag rather than a bar.
   */
  feekin: {
    naming: "variant-anim",
    spriteDir: "/sprites/packed",
    feet: { back: 0.9704, front: 0.9748 },
    charFrac: { back: 0.9179, front: 0.9091 },
    originX: { back: 0.52203, front: 0.48918 },
    anims: {
      idle: { frameWidth: 296, frameHeight: 341, cols: 9, views: ["back", "front"], frames: 72, yoyo: true },
      hit: { frameWidth: 296, frameHeight: 341, cols: 5, views: ["back", "front"], frames: 24 },
      dead: { frameWidth: 296, frameHeight: 341, cols: 7, views: ["back", "front"], frames: 36 },
      spell1: { frameWidth: 296, frameHeight: 341, cols: 9, views: ["back", "front"], frames: 60 },
      spell2: { frameWidth: 296, frameHeight: 341, cols: 9, views: ["back", "front"], frames: 60 },
      spell3: { frameWidth: 296, frameHeight: 341, cols: 9, views: ["back", "front"], frames: 60 },
      spell1_crit: { frameWidth: 296, frameHeight: 341, cols: 9, views: ["back", "front"], frames: 60 },
      spell3_crit: { frameWidth: 296, frameHeight: 341, cols: 9, views: ["back", "front"], frames: 60 },
    },
  },
  // legacy placeholder mage sheets (single row, old naming, character fills
  // the frame so feet sit on the frame's bottom edge)
  /**
   * Thorus. Only `hit` is real art (the developer's own 30-frame render); idle/
   * attack/cast were crude generated placeholders — flat blue triangles — and
   * were moved to web/_legacy_prerepack/placeholders/ so they can never reach
   * a screen. Declaring an animation whose file no longer exists would just be
   * a 404 waiting to happen, so they are gone from here too.
   *
   * This character has NO 3D source of any kind (no GLB, no rigged .blend, no
   * raw frames — assets/Heroes/Thorus/3D holds two flat PNGs), so it cannot be
   * re-rendered or repacked until a model exists. Until then it stays a single
   * orphan animation, and the battle keeps using its 2D art.
   */

};

/**
 * Every ELEMENTAL VARIANT's sheet entry, derived from the single declaration
 * in src/game/variants.ts. A variant carries `sheetsFrom` and nothing else.
 *
 * Nothing else on purpose. Every geometry number a variant could hold — feet,
 * charFrac, originX, frame sizes, frame counts — is a measurement OF THE
 * BASE'S sheets, and those are the sheets that render, so a copy here would be
 * a second place to be wrong and no place to be right. Re-render the base and
 * every variant follows for free.
 *
 * NOT TINTED. Sharing art means a variant and its base look identical in
 * battle, told apart by name, element medallion and kit; whether that reads as
 * a variant or as a bug is the developer's call on the live thing, not one to
 * pre-empt with a colour multiply. (Measured: mohan's sprites average 0.540
 * luminance, pale enough that Phaser's multiplicative setTint would register —
 * most of the roster is 0.19-0.39, where it barely shows. The option is open.)
 */
for (const v of ELEMENTAL_VARIANTS) OWN_SHEETS[v.id] = { sheetsFrom: v.base };

/**
 * Resolve `sheetsFrom` once, at load, into a COMPLETE entry.
 *
 * Deliberately not resolved lazily inside each accessor: there are eighteen of
 * them (specOf, feetOf, charFracOf, originXOf, isDirectional, viewsOf, colsOf,
 * framesOf, yoyoOf, yawTagsOf, ...) plus every consumer that reads HERO_SHEETS
 * directly — Sprite Lab, the packer's own test, the completeness test. One
 * missed accessor would give a variant a silently different geometry from the
 * art it is actually drawing, which is exactly the class of bug this file's
 * history is made of. Resolving here means a variant IS a normal entry by the
 * time anything looks at it, and only file/texture naming stays special.
 */
function resolveVariants(raw: Record<string, HeroSheetsSource>): Record<string, HeroSheets> {
  const out: Record<string, HeroSheets> = {};
  // Pass 1: the characters that own their art. Anything here without `anims`
  // declares no animation at all, which would render nothing and say nothing.
  for (const [id, sheets] of Object.entries(raw)) {
    if (sheets.sheetsFrom) continue;
    if (!sheets.anims) throw new Error(`HERO_SHEETS.${id}: no anims, and no sheetsFrom to inherit them from`);
    out[id] = sheets as HeroSheets;
  }
  // Pass 2: the variants, which can therefore only borrow from a resolved,
  // art-owning entry — a chain fails loudly here instead of half-working.
  for (const [id, sheets] of Object.entries(raw)) {
    const from = sheets.sheetsFrom;
    if (!from) continue;
    if (raw[from]?.sheetsFrom) throw new Error(`HERO_SHEETS.${id}: sheetsFrom "${from}" is itself a variant`);
    const base = out[from];
    if (!base) throw new Error(`HERO_SHEETS.${id}: sheetsFrom "${from}" is not a character`);
    out[id] = { ...base, ...sheets, sheetsFrom: from };
  }
  return out;
}

export const HERO_SHEETS: Record<string, HeroSheets> = resolveVariants(OWN_SHEETS);

/** Whose ART this character draws — itself, or the character it borrows from.
 *  The ONE place a variant differs from a normal entry after resolution. */
export const artIdOf = (char: string): string => HERO_SHEETS[char]?.sheetsFrom ?? char;

/** true if this character has no art of its own (see HeroSheets.sheetsFrom). */
export const isVariant = (char: string): boolean => HERO_SHEETS[char]?.sheetsFrom !== undefined;

// which animations loop forever (Phaser repeat: -1) vs play once (repeat: 0)
export const LOOPING: AnimName[] = ["idle"];

export const heroIds = () => Object.keys(HERO_SHEETS);
/** true if this heroId has a Phaser-renderable spritesheet at all (see
 *  HERO_SHEETS) — the gate Battle.svelte's sprite-vs-static-image dispatch
 *  uses (HeroArt.svelte's `kind="character"` branch). */
export const hasSheet = (char: string): boolean => char in HERO_SHEETS;
/** true for a 4-directional character (Flena) — see HeroSheets.directional */
export const isDirectional = (char: string): boolean => HERO_SHEETS[char]?.directional === true;
export const specOf = (char: string, anim: AnimName): SheetSpec | undefined => HERO_SHEETS[char]?.anims?.[anim];
export const animsOf = (char: string): AnimName[] => ANIM_NAMES.filter((a) => specOf(char, a));

/**
 * Which view a unit is drawn from in combat, purely from its side: an ally is
 * seen from BEHIND (the camera stands behind your own team), an enemy from the
 * FRONT. A 4-directional character (flena) has no plain front/back pair at
 * all, so it uses the two diagonals that read closest to those roles.
 *
 * Lives here (not in the renderer) because more than one consumer needs the
 * SAME answer for the SAME unit: BattleSpriteScene.svelte resolves the sheet
 * it actually renders, and spritePreload.ts resolves the sheet it prefetches
 * on the loading screen — a second, drifting copy of this rule would silently
 * prefetch the wrong view and buy nothing.
 *
 * A STAND-IN FOR A MISSING VIEW. When the character's sheets do not have the
 * view its side calls for, it gets the first view it DOES have. Today that is
 * every monster (skeleton, gargoyle, witch, deathknight, zombie, gravedigger —
 * front only) fighting on the player's side: it is drawn facing the player
 * instead of from behind, which is visible — it reads as a monster turned the
 * wrong way. The real fix is rendering their back views.
 * Before this, an ally monster asked for `<monster>_back_idle.png`, which does
 * not exist, and was never drawn at all.
 */
export const defaultViewFor = (char: string, side: "ally" | "enemy"): ViewName => {
  const wanted: ViewName = isDirectional(char) ? (side === "ally" ? "ne" : "se") : side === "ally" ? "back" : "front";
  const has = specOf(char, "idle")?.views;
  if (!has?.length || has.includes(wanted)) return wanted;
  return has[0]!;
};

/** the view angles a char's animation has (["front","back"], or [null] = single sheet) */
export const viewsOf = (char: string, anim: AnimName): (ViewName | null)[] => {
  const v = specOf(char, anim)?.views;
  return v && v.length ? v : [null];
};

const perView = <T>(val: T | Partial<Record<ViewName, T>> | undefined, view: ViewName | null, fallback: T): T => {
  if (val === undefined) return fallback;
  if (typeof val === "object") return (view ? (val as Partial<Record<ViewName, T>>)[view] : undefined) ?? fallback;
  return val;
};

/** grid columns (1 = a single row) */
export const colsOf = (char: string, anim: AnimName): number => Math.max(1, specOf(char, anim)?.cols ?? 1);
/** exact frame count, or null when it must be derived from the image width */
export const framesOf = (char: string, anim: AnimName, view: ViewName | null = null): number | null => {
  const f = specOf(char, anim)?.frames;
  if (f === undefined) return null;
  return perView<number | null>(f as never, view, null);
};
/** playback fps for one animation+view (falls back to the scene's own rate) */
/** the real-seconds duration this animation should take at 1x speed —
 *  per-animation override if present, else the category default. */
export const targetDurationOf = (char: string, anim: AnimName): number =>
  specOf(char, anim)?.targetDuration ?? TARGET_DURATION[anim] ?? 1.3;

/** DERIVED playback fps — `frames / targetDuration`, never a hand-authored
 *  number (see TARGET_DURATION's own comment for why). A sheet with no
 *  declared frame count has nothing to derive from and falls back. */
export const fpsOf = (char: string, anim: AnimName, view: ViewName | null = null, fallback = DEFAULT_FRAME_RATE): number => {
  const frames = framesOf(char, anim, view);
  const dur = targetDurationOf(char, anim);
  if (!frames || !dur) return fallback;
  return Math.max(1, Math.round(frames / dur));
};
/** standing ground line as a fraction of frameHeight (1 = frame bottom) */
export const feetOf = (char: string, view: ViewName | null = null): number => perView(HERO_SHEETS[char]?.feet, view, 1);
/** standing character height as a fraction of frameHeight (1 = fills the frame) */
export const charFracOf = (char: string, view: ViewName | null = null): number => perView(HERO_SHEETS[char]?.charFrac, view, 1);

/** Horizontal anchor for this character/view — see HeroSheets.originX. 0.5
 *  (frame centre, the pre-2026-09-06 behaviour) for anything unmeasured. */
export const originXOf = (char: string, view: ViewName | null = null): number =>
  perView(HERO_SHEETS[char]?.originX, view, 0.5);
/** ping-pong default — per character (HeroSheets.yoyo), or per animation
 *  (SheetSpec.yoyo) when `anim` is given; either being true wins */
export const yoyoOf = (char: string, anim?: AnimName): boolean =>
  HERO_SHEETS[char]?.yoyo === true || (anim !== undefined && specOf(char, anim)?.yoyo === true);

/** the yaw-offset tags an animation has (Flena's ranged spell1/2/3 — see
 *  SheetSpec.yawVariants), or null for a plain (non-yaw) animation. */
export const yawTagsOf = (char: string, anim: AnimName): string[] | null =>
  specOf(char, anim)?.yawVariants ?? null;
/** the default/fallback yaw tag for a yaw-variant animation — always `null`.
 *  There is no "centre" TAG anymore: the packer's repack stopped shipping a
 *  separate spellN_00-suffixed sheet for the no-offset angle, so the centre
 *  case is the plain, UNTAGGED file — exactly what animWithTag() already
 *  produces when `yawTag` is falsy. Returning `null` here (fed through
 *  `?? undefined` at every call site) routes the centre case through that
 *  same untagged path instead of composing a "00"-suffixed filename that
 *  doesn't exist. nearestYawTag() below still legitimately RETURNS the
 *  string "00" as its own angle-bucket label (an unrelated concept — camera
 *  geometry, not a file-naming tag) and that's fine: animWithTag() silently
 *  falls back to the untagged file for any tag not in yawVariants, which
 *  "00" no longer is. */
export const defaultYawTag = (char: string, anim: AnimName): string | null => null;

// the 5 yaw tags, in ANGLE order — the array's own INDEX order doubles as
// the -45..+45 sweep.
const YAW_TAG_ANGLES: [tag: string, deg: number][] = [
  ["m45", -45], ["m22", -22.5], ["00", 0], ["p22", 22.5], ["p45", 45],
];
// dirTo()'s own 4 direction buckets (SpriteLab.svelte) are each exactly 90°
// wide in its (FIXED — see dirTo()'s own comment) atan2(dy,dx) convention:
// ne=[0,90) centred on 45, nw=[90,180] centred on 135, sw=[-90,0) centred on
// -45, se=(-180,-90) centred on -135. These centres are VERIFIED, not
// assumed — rendered test stills of the character's own facing vector at
// each of the 4 real yaws (ne=160/nw=200/se=340/sw=20), projected through
// the exact camera sprite_cam_v6.py uses (bpy_extras.world_to_camera_view),
// gave on-screen facing angles of 45.9°/134.1°/-134.1°/-45.9° in standard
// atan2(dy,dx) terms — matching this table almost exactly. ATTACK_YAWS spans
// the same 90° width (-45..+45 from a quadrant's own centre), which is why
// this table exists — the SAME quadrant split dirTo() makes, carrying the
// centre angle each bucket needs for the offset below.
const DIR_CENTRE_DEG: Record<string, number> = { ne: 45, nw: 135, se: -135, sw: -45 };

/** Picks the yaw tag (see SheetSpec.yawVariants) whose render angle is
 *  closest to the attacker→target angle, within the SAME 90°-wide bucket
 *  dirTo() (SpriteLab.svelte) already uses to pick ne/nw/se/sw — pass the
 *  SAME `dir` dirTo() returned and the SAME raw `angleDeg` it computed (both
 *  now use the corrected, non-negated atan2(dy,dx) — see dirTo()'s comment).
 *
 *  `SIGN_FLIP = 1`: VERIFIED, not assumed — rendered the ne view (base yaw
 *  160) at all 5 ATTACK_YAWS offsets (-45..+45) and projected each one's own
 *  facing vector the same way as DIR_CENTRE_DEG's own derivation. The
 *  resulting on-screen facing angle increased monotonically with the render
 *  offset (m45 -> 00 -> p45 gave 9.9° -> 45.8° -> 141.2°, i.e. always moving
 *  the SAME direction as the offset itself, though not 1:1 linearly — an
 *  expected nonlinearity from projecting a 3D self-rotation through a tilted
 *  camera, not a bug) — confirming a MORE POSITIVE render-yaw offset really
 *  does produce a MORE POSITIVE on-screen angle relative to the bucket's own
 *  centre, exactly what SIGN_FLIP=1 assumes. */
const SIGN_FLIP = 1;

export function nearestYawTag(dir: string, angleDeg: number): string {
  const centre = DIR_CENTRE_DEG[dir] ?? 0;
  // shortest signed angular difference, wraparound-safe (result in (-180,180])
  let offset = ((angleDeg - centre + 540) % 360) - 180;
  offset = Math.max(-45, Math.min(45, offset * SIGN_FLIP));
  let best = YAW_TAG_ANGLES[0]!;
  let bestDist = Infinity;
  for (const entry of YAW_TAG_ANGLES) {
    const d = Math.abs(entry[1] - offset);
    if (d < bestDist) { bestDist = d; best = entry; }
  }
  return best[0];
}

// yawTag is appended to the anim name with NO separator — matches the
// packer's own norm_anim() folder→filename rule (see SheetSpec.yawVariants).
// Only takes effect when the SheetSpec actually declares that tag under
// yawVariants; an unrecognized/omitted tag is silently ignored so every
// existing (non-yaw) call site is completely unaffected.
const animWithTag = (char: string, anim: AnimName, yawTag?: string): string =>
  yawTag && yawTagsOf(char, anim)?.includes(yawTag) ? `${anim}${yawTag}` : anim;

/**
 * The Phaser texture/animation key. Resolved through `artIdOf`, so an
 * elemental variant lands on the SAME key as the character whose sheets it
 * plays — one texture and one set of registered animations for both, instead
 * of two copies of identical bytes. Correct because the two entries are
 * identical after resolveVariants(): same files, same grid, same frame counts.
 */
export const sheetKey = (char: string, anim: AnimName, view: ViewName | null = null, yawTag?: string) => {
  const a = animWithTag(char, anim, yawTag);
  const art = artIdOf(char);
  return view ? `${art}_${view}_${a}` : `${art}_${a}`;
};

export const sheetUrl = (char: string, anim: AnimName, view: ViewName | null = null, yawTag?: string) => {
  const a = animWithTag(char, anim, yawTag);
  // An elemental variant has no files of its own — it loads the source
  // character's (HeroSheets.sheetsFrom). Everything else below is unchanged.
  const art = artIdOf(char);
  const dir = HERO_SHEETS[char]?.spriteDir ?? SPRITE_DIR;
  // Cache-bust ONLY the repacked sheets. A repack ships them at the exact same
  // filenames (make_spritesheets.py's naming is deterministic), so a browser
  // that already fetched the old bytes keeps serving them — on 21.8 that is
  // what produced cut-off characters and a sliding UV window. `_version` is a
  // sha12 of the manifest content, stamped by tools/repack_sheets.py, so it
  // changes on every repack and only on a repack. Read straight off the
  // manifest (never copied into this file) — it cannot go stale.
  // Non-repacked characters keep their bare URLs: their sheets do not change.
  const suffix = dir === PACKED_SPRITE_DIR && PACKED_VERSION ? `?v=${PACKED_VERSION}` : "";
  const file = !view ? `${art}_${a}.png`
    : HERO_SHEETS[char]?.naming === "anim-view" ? `${art}_${a}_${view}.png` : `${art}_${view}_${a}.png`;
  // a packed sheet as its lossless WebP where the browser decodes one and it is of this very PNG (sheetFormat.ts)
  if (dir !== PACKED_SPRITE_DIR) return `${dir}/${file}${suffix}`;
  const sha = (packedManifest as Record<string, { sha?: string }>)[file.slice(0, -4)]?.sha;
  return `${dir}/${packedFile(file, sha)}${suffix}`;
};

/**
 * The SKIN MASK that goes with a packed sheet, or null when the character has
 * none.
 *
 * Keyed off the sheet's own texture key rather than (char, anim, view) so a
 * caller that already holds a loaded texture — the ramp shader, which sees
 * only the game object it is about to draw — can ask the question without
 * re-deriving what it is looking at. A sprite that switched animation is
 * therefore never left holding the previous animation's mask.
 *
 * The answer comes from the manifest's own `mask` field, written by
 * tools/repack_sheets.py --pack-mask, so a character HAS a mask exactly when a
 * mask sheet was packed for it. Most of the roster is clothed and never needs
 * one; those simply return null and are recoloured whole, as before.
 */
export const maskTextureKey = (key: string): string => `${key}${MASK_KEY_SUFFIX}`;
const MASK_KEY_SUFFIX = "_mask";

export const maskUrlForSheet = (key: string): string | null => {
  const entry = (packedManifest as Record<string, { mask?: string; maskSha?: string }>)[key];
  const name = entry?.mask;
  if (!name) return null;
  // Same cache-bust as sheetUrl's: a repacked mask ships at the same filename. Its WebP as the sheet's.
  return `${PACKED_SPRITE_DIR}/${packedFile(name, entry.maskSha)}${PACKED_VERSION ? `?v=${PACKED_VERSION}` : ""}`;
};

/**
 * This sheet's AURA SHAPE — a different sheet doing a different job from the
 * skin mask above, and named apart from it everywhere on purpose.
 *
 * The mask protects a face from the element recolour. This one is how far past
 * the silhouette the aura's streaks may reach, baked from the colour sheet's
 * own alpha by tools/repack_sheets.py --pack-aura-shape: dilated, blurred, and
 * stored at a quarter of the sheet's pixel pitch with `pad` px of room around
 * every frame, because the aura reaches PAST the character and a field that
 * stopped at the frame's edge would be cut off where it does its work.
 *
 * `frame` is one cell of that sheet in its own pixels; the grid is the colour
 * sheet's, so `gridOf` answers for both. A caller maps the whole cell across
 * the whole quad, which is why the quarter-pitch rounding never matters.
 */
export interface AuraShapeSheet {
  url: string;
  /** Packed-sheet px of padding around every frame, per side. */
  pad: number;
  /** One cell of the shape sheet, in the shape sheet's own px. */
  frame: readonly [number, number];
}

const AURA_SHAPE_KEY_SUFFIX = "_aurashape";
export const auraShapeTextureKey = (key: string): string =>
  `${key}${AURA_SHAPE_KEY_SUFFIX}`;

/**
 * The quad one sheet's aura is drawn into, and which part of its shape cell
 * that quad covers.
 *
 * WHY THE QUAD IS NOT THE FRAME. A frame is the crop box shared by every
 * animation a character has, sized for the widest pose any of them reaches, so
 * for any ONE sheet most of it is empty — measured over the roster the
 * silhouette uses 59% of it. The aura was shading all of it, and shading empty
 * space is the whole of what this saves.
 *
 * The box is the union over the WHOLE SHEET, never per frame: the streaks are
 * positioned in the quad's own coordinates, so a quad that resized between
 * frames would slide every line sideways on every frame. One box per sheet
 * holds the lines still while the shape inside them moves.
 *
 * Everything is in PACKED-SHEET PIXELS, which is what makes this one function
 * for both renderers: each scales it by its own factor — the battle by the
 * sprite's scale, a Three scene by `planeH / frameHeight`. `cx` is measured
 * from the figure's standing column and `cy` UP from its feet, because that is
 * where the aura's maths is measured from and it is not the frame's centre.
 *
 * Falls back to the whole frame for a sheet whose box has not been stamped,
 * which is exactly what it drew before the box existed.
 */
export interface AuraShapeFit {
  w: number; h: number; cx: number; cy: number;
  /** The part of one shape cell this quad covers, from the cell's TOP-LEFT
   *  with v running DOWN — the sheet's own layout. Each renderer turns it the
   *  way its own textures run; see auraShapeRectUp/Down. */
  crop: { u: number; v: number; du: number; dv: number };
}

export function auraShapeFit(key: string, char: string, view: ViewName | null): AuraShapeFit | null {
  const e = (packedManifest as Record<string, {
    auraShape?: string; auraShapePad?: number;
    auraShapeBox?: number[]; frameWidth?: number; frameHeight?: number;
  }>)[key];
  if (!e?.auraShape || e.auraShapePad == null || !e.frameWidth || !e.frameHeight) return null;
  const pad = e.auraShapePad, fw = e.frameWidth, fh = e.frameHeight;
  const b = e.auraShapeBox?.length === 4 ? e.auraShapeBox : [0, 0, fw, fh];
  const [bx, by, bw, bh] = b as [number, number, number, number];
  const pw = fw + 2 * pad, ph = fh + 2 * pad;
  return {
    w: bw + 2 * pad,
    h: bh + 2 * pad,
    cx: bx + bw / 2 - originXOf(char, view) * fw,
    cy: feetOf(char, view) * fh - (by + bh / 2),
    crop: { u: bx / pw, v: by / ph, du: (bw + 2 * pad) / pw, dv: (bh + 2 * pad) / ph },
  };
}

/**
 * This frame's shape cell, cropped to the fit, for a renderer whose texture v
 * runs UP from the image's bottom — Three, which flips on upload.
 */
export function auraShapeRectUp(fit: AuraShapeFit, i: number, cols: number, rows: number):
  [number, number, number, number] {
  const o = frameOffset(i, cols, rows);
  const c = fit.crop;
  return [o.x + c.u / cols, o.y + (1 - c.v - c.dv) / rows, c.du / cols, c.dv / rows];
}

/**
 * The same for a renderer whose v runs DOWN the image — Phaser, which does not
 * flip. The HEIGHT COMES BACK NEGATIVE, and that is the point: `auraPixel`
 * works in "0 is the feet" and its v runs up whichever renderer it is in, so
 * the cell has to be described from its bottom edge. Get this the right way up
 * and the aura is cut by the wrong end of the wrong frame, which on screen
 * reads as the shape simply being wrong rather than as being upside down.
 */
export function auraShapeRectDown(fit: AuraShapeFit, i: number, cols: number, rows: number):
  [number, number, number, number] {
  const c = fit.crop;
  return [
    (i % cols) / cols + c.u / cols,
    (Math.floor(i / cols)) / rows + (c.v + c.dv) / rows,
    c.du / cols,
    -c.dv / rows,
  ];
}

export const auraShapeForSheet = (key: string): AuraShapeSheet | null => {
  const e = (packedManifest as Record<string, {
    auraShape?: string; auraShapePad?: number; auraShapeFrame?: number[];
  }>)[key];
  if (!e?.auraShape || e.auraShapePad == null || e.auraShapeFrame?.length !== 2) return null;
  return {
    url: `${PACKED_SPRITE_DIR}/${e.auraShape}${PACKED_VERSION ? `?v=${PACKED_VERSION}` : ""}`,
    pad: e.auraShapePad,
    frame: [e.auraShapeFrame[0]!, e.auraShapeFrame[1]!],
  };
};

/**
 * How wide this character is against its own standing height, or null for one
 * the packer has not measured.
 *
 * What is left of the aura's old measured body shape, and it is NOT vestigial:
 * it sets the streaks' PITCH. A cell is the reach column over `count` and the
 * column is `bodyH * aspect`, so this is what makes the lines the same size on
 * a figure whatever width it is. The eight-band width CURVE that used to sit
 * beside it is gone — the shape comes from the frame's own alpha now — but
 * replacing this with one shared number would visibly change the line density
 * on every character whose aspect is not 0.36.
 */
export const bodyAspectOf = (char: string): number | null => {
  const meta = (packedManifest as Record<string, { bodyAspect?: number }>)[`_meta_${char}`];
  const a = meta?.bodyAspect;
  return typeof a === "number" && a > 0 ? a : null;
};

/** Per-character on-screen display-scale compensation (Phaser path only —
 *  the Three.js Sprite Lab renderers already normalize height via charFrac/
 *  planeMetrics, independent of pixel resolution, so they need no such
 *  compensation). Every repacked character except memfis was resized
 *  so its OWN idle standing height already lands at exactly HERO_TARGET_PX
 *  on screen at scale 1 — memfis was deliberately left at native
 *  resolution (no LANCZOS resample, see tools/repack_sheets.py's module
 *  docstring) and is ~4% too tall as a result; this compensates it back
 *  down (310/323 = 0.9598) so all 4 read the same on-screen height. Default
 *  1 for every character not listed. */
export const DISPLAY_SCALE: Record<string, number> = {
  memfis: 0.9598,
};

/** Cross-fade length when switching animation, in seconds. Sprite animations
 *  cut hard between takes (the last pose of one and the first pose of the next
 *  rarely match), so dissolving over a few frames reads far more naturally.
 *  Tunable — 0 disables it. */
export const CROSSFADE_S = 0.14;

// ── pure geometry helpers (no Phaser/Three dependency) ─────────────────────
// Used by the Three.js sprite renderers (Sprite Lab viewer + Test Official) so
// the grid + feet maths lives in exactly one place.

/** Grid geometry for a sheet. `imageWidth` is only consulted when the config
 *  carries no explicit frame count (legacy single-row sheets). */
export function gridOf(char: string, anim: AnimName, view: ViewName | null, imageWidth: number) {
  const spec = specOf(char, anim)!;
  const cols = colsOf(char, anim);
  const explicit = framesOf(char, anim, view);
  const frameCount = explicit ?? Math.max(1, Math.round(imageWidth / spec.frameWidth));
  const rows = Math.max(1, Math.ceil(frameCount / cols));
  return { cols, rows, frameCount };
}

/** UV offset of frame `i` in a cols×rows grid. NOTE: Three.js UV origin is the
 *  BOTTOM-left, while frame 0 is the TOP-left of the image — hence the flip. */
export function frameOffset(i: number, cols: number, rows: number) {
  return { x: (i % cols) / cols, y: 1 - (Math.floor(i / cols) + 1) / rows };
}

/**
 * Advance ONE frame, with optional ping-pong (yoyo).
 *
 * The Three.js sprite steppers drive frames by hand (they set a texture's UV
 * offset), so Phaser's own `yoyo` flag can't do it for them — this is the one
 * shared implementation both of them (and any future stepper) call, so the
 * playback rule can never drift between the two.
 *
 * `dir` is +1 forward / −1 backward. `done` is true only for a NON-looping
 * animation that has genuinely finished — with yoyo on that means AFTER the
 * backward leg, so a one-shot take plays out and then rewinds to its start
 * pose instead of snapping.
 */
export function stepFrame(
  frame: number, dir: number, frameCount: number, yoyo: boolean, looping: boolean,
): { frame: number; dir: number; done: boolean } {
  if (frameCount <= 1) return { frame: 0, dir: 1, done: !looping };
  const next = frame + dir;

  if (!yoyo) {
    if (next >= frameCount) return looping
      ? { frame: 0, dir: 1, done: false }
      : { frame: frameCount - 1, dir: 1, done: true };
    return { frame: next, dir: 1, done: false };
  }

  // turn around at the end instead of cutting back to frame 0
  if (dir > 0 && next >= frameCount) return { frame: frameCount - 2, dir: -1, done: false };
  // back at the start: loop → forward again; one-shot → finished
  if (dir < 0 && next < 0) return looping
    ? { frame: 1, dir: 1, done: false }
    : { frame: 0, dir: 1, done: true };
  return { frame: next, dir, done: false };
}

/** Plane size + mesh Y offset so the STANDING character is `targetH` world
 *  units tall AND its feet land exactly on the pivot origin (y = 0). */
export function planeMetrics(char: string, view: ViewName | null, spec: SheetSpec, targetH = 1.8) {
  const cf = charFracOf(char, view) || 1;
  const planeH = targetH / cf;
  const planeW = planeH * (spec.frameWidth / spec.frameHeight);
  return {
    planeW,
    planeH,
    meshY: planeH * (feetOf(char, view) - 0.5),
    // horizontal twin of meshY: shift the plane so the pivot lands on the
    // column the character actually stands on, not the frame's own centre.
    meshX: -planeW * (originXOf(char, view) - 0.5),
  };
}

// ── Phaser helpers (call these inside a Phaser.Scene) ───────────────────────
// NOTE: `scene`/`sprite` are Phaser types kept as `any` here so this module has
// no hard dependency on the phaser package (it's dynamically imported).

/** Queue every animation sheet (× every view) this character has. Call in preload(). */
export function preloadHero(scene: any, char: string): void {
  for (const anim of animsOf(char)) {
    const spec = specOf(char, anim)!;
    for (const view of viewsOf(char, anim)) {
      scene.load.spritesheet(sheetKey(char, anim, view), sheetUrl(char, anim, view), {
        frameWidth: spec.frameWidth,
        frameHeight: spec.frameHeight,
      });
    }
  }
}

/** Build Phaser anims (per view): idle = repeat -1 (loops), the rest play once. */
export function createHeroAnims(scene: any, char: string, frameRate: number = DEFAULT_FRAME_RATE): void {
  for (const anim of animsOf(char)) {
    for (const view of viewsOf(char, anim)) {
      const key = sheetKey(char, anim, view);
      // NOTE: no exists()/remove() guard here — dead code, confirmed via the
      // diagnostic task: the only caller (SpriteAnim.svelte) always destroys
      // and rebuilds the whole Phaser.Game (a fresh AnimationManager) on any
      // change relevant to this call, so `key` can never already exist.
      const n = framesOf(char, anim, view);
      // a grid sheet's last row is partly empty → cap at the real frame count
      const frames = n
        ? scene.anims.generateFrameNumbers(key, { start: 0, end: n - 1 })
        : scene.anims.generateFrameNumbers(key);
      scene.anims.create({
        key, frames,
        // DERIVED from targetDuration (frames / seconds) — never hand-authored.
        frameRate: fpsOf(char, anim, view, frameRate),
        repeat: LOOPING.includes(anim) ? -1 : 0,
        yoyo: yoyoOf(char, anim), // ping-pong instead of snapping back to frame 0
      });
    }
  }
}

/** Live playback-speed multiplier for a Phaser sprite. 1.0 = exactly the
 *  authored targetDuration; 0.5 = half speed; 2.0 = double.
 *
 *  Deliberately a MULTIPLIER on top of the derived frameRate, applied via
 *  Phaser's own `anims.timeScale`, rather than a replacement frameRate:
 *  several independent speed knobs exist (this tuning slider, the battle
 *  1x/2x/3x) and they must COMPOSE. Pass their product here — whoever owns
 *  those knobs multiplies them; this function never guesses. */
export function applySpeed(sprite: any, multiplier = 1): void {
  if (!sprite?.anims) return;
  sprite.anims.timeScale = Math.max(0.05, multiplier);
}

/**
 * Make a hero sprite standing on the ground. The origin is put on the STANDING
 * FEET LINE (not the frame's bottom edge) — with a shared crop box the frame
 * also has to fit the `dead` pose, so the bottom edge is below the feet.
 */
export function makeHero(scene: any, char: string, x: number, y: number, view: ViewName | null = null): any {
  const first = animsOf(char)[0] ?? "idle";
  const v = view ?? viewsOf(char, first)[0] ?? null;
  const sprite = scene.add.sprite(x, y, sheetKey(char, first, v)).setOrigin(originXOf(char, v), feetOf(char, v));
  sprite.setData("char", char);
  sprite.setData("view", v);
  // baseline per-character display-scale compensation (see DISPLAY_SCALE) —
  // a caller doing its own additional fit/zoom scaling should MULTIPLY this
  // in (e.g. `sprite.scaleX * fit`), never overwrite it with a bare setScale.
  const ds = DISPLAY_SCALE[char] ?? 1;
  if (ds !== 1) sprite.setScale(ds);
  return sprite;
}

/** Play an animation on a hero sprite (using its own view). idle loops, rest
 *  once. Guarded: re-calling with the SAME already-playing animation is a
 *  no-op (avoids restarting a clip from frame 0 on every redundant call —
 *  a real, confirmed source of visible stutter, see the diagnostic task). */
export function playAnim(sprite: any, anim: AnimName): void {
  const char = sprite.getData("char");
  if (!char) return;
  const view = (sprite.getData("view") as ViewName | null) ?? null;
  const key = sheetKey(char, anim, view);
  if (sprite.anims?.currentAnim?.key === key && sprite.anims?.isPlaying) return;
  sprite.play(key, anim === "idle");
}

/**
 * NO applyElement()/attachAura() HERE ANY MORE (removed 2026-09-09).
 *
 * They were a flat `sprite.setTint(elementColour)` over the whole sheet plus a
 * matching particle aura, and only the Anim Preview dev tool ever called them.
 * A flat tint is not how an elemental variant is drawn and never was: a variant
 * is recoloured per pixel by a luminance ramp, weighted by the pixel's own
 * saturation, with a painted skin mask exempting the face and hands
 * (elementRamp.ts + rampPipeline.js for the battle, threeRamp.ts for Sprite
 * Lab). The tint reddened a face unconditionally, which made it a second,
 * meaningless source of exactly the symptom the mask exists to remove.
 *
 * ELEMENT_COLORS and ELEMENTS above stay: they are the project's element
 * palette, and Sprite.svelte points at them as the canonical list.
 */


