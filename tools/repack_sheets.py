"""Repack hero spritesheets from their raw <char>_render_out per-frame PNGs
into web/public/sprites/packed/ — a from-scratch, per-character-scaled pack
that fixes three real problems found by earlier diagnostic rounds:

  1. flena shipped with a per-animation scale mismatch (idle/spell1-3 at
     467x428, hit/dead at 549x503 via a bolted-on --anim-scale multiplier) —
     the character visibly jumped size switching to a hit/dead reaction.
  2. every character was packed to a FIXED frameWidth (512), which makes
     characters with a wider crop box (zombie 821x876) read SMALLER on
     screen than a narrower one (skeleton 516x558) at the same frame size.
  3. idle animations sway left-right by several px — baked into the raw
     Blender render, not fixable in Blender without a full re-render.

Fix, in order:
  - ONE shared crop box per character, across every animation AND every
    view — a character never jumps switching animations.
  - Scale each character so its STANDING (idle) height lands at
    HERO_TARGET_PX (310) on screen — never a fixed frameWidth. Characters
    end up with DIFFERENT frameWidth/frameHeight from each other; that is
    correct, it is what makes them read as the same real-world size.
  - NEVER upscale (scale > 1.0 is a hard stop). memfis is already at
    native resolution for its own crop box (471x400, scale 1.0) — its own
    scale is pinned to exactly 1.0 with zero LANCZOS resample at all, per
    explicit developer instruction (a 4% height difference isn't worth a
    resample pass; SpriteAnim.svelte compensates visually via setScale
    instead, see heroAnims.ts's per-character DISPLAY_SCALE).
  - Idle-only sway removal: per-frame horizontal shift computed from the
    BOTTOM 40% of that frame's own alpha bbox (feet/hips — arm/cloak motion
    doesn't drag this band around), target = the MEDIAN centroid across
    every selected frame (the "average standing spot", not any one frame's
    own pose), smoothed with a 5-frame CIRCULAR moving average (idle loops —
    edge-padding would leave a jump at the last-frame->first-frame seam),
    clipped to +-10px, applied via np.roll INSIDE the frame (content must
    never spill into a neighbouring frame in the packed sheet).
  - Frame-count thinning (idle/spell/dead/hit/attack targets below) — fewer
    redundant near-duplicate frames, same real playback duration once
    heroAnims.ts's fps is rescaled to match (done in a separate step, not
    this script).
  - CROSS-ANIMATION ANCHOR (added after a diagnostic round found the sway fix
    only ever stabilised idle AGAINST ITSELF — every other animation was left
    wherever its own Blender take happened to place the character, so
    SWITCHING animation made the character jump sideways; measured up to
    -30.8px, and witch spell1 -11.3px was the designer's own reported case).
    Runs AFTER the shared crop box and AFTER the idle sway fix:
      reference = alpha-weighted horizontal centroid of the BOTTOM 40% of the
      alpha BBOX of that animation's FIRST frame (post-sway, post-resize —
      i.e. measured in the same display px the shipped sheet uses, so the
      numbers are directly comparable to the diagnostic that motivated this).
      * DIRECTIONAL characters (>2 views, i.e. flena's ne/nw/se/sw): ONE
        shared reference = the MEDIAN of all four views' idle centroids.
        Per-view would have been wrong here: flena's `nw` idle is itself
        the outlier (centroid 173.3 vs 151.5/151.9/140.1 — its own sway p2p
        is a tight 3.2px, so the take is internally stable, it's just
        rendered ~20px right of every other view), so anchoring nw's spells
        onto nw's own idle would have propagated that error. A shared
        reference ALSO fixes the cross-VIEW jump at setFigureDirection()
        (~22px), which a per-view anchor cannot touch at all — and that one
        fires exactly when a ranged attacker turns to face its target.
      * TWO-VIEW characters (back/front): per-view reference, since a battle
        never switches a 2-view character's view mid-fight. Their idle shift
        is 0 by construction.
    The shift is CONSTANT across every frame of an animation — a per-frame
    shift would flatten the motion the animator put in (a lunge, a sidestep).
    Clipped to +-ANCHOR_CLIP_PX, and additionally clamped so content can
    never be pushed out of the frame (zero-fill shift, never np.roll's wrap).
    `dead` is anchored like every other take (since 2026-10-04): the shift is
    measured on its FIRST frame, still the standing pose, so the whole fall
    moves over and keeps its sideways travel - see "DEAD ANCHOR".

    KNOWN SOURCE DEFECT (do not re-discover): flena's `nw` idle Blender
    render has a systematic ~20px horizontal offset vs its own ne/se/sw
    renders. The anchor above compensates for it at pack time. If flena
    is ever re-rendered, fix it at the source and this compensation shrinks
    to nothing on its own.

Usage:
    python tools/repack_sheets.py                 # process all 4 characters
    python tools/repack_sheets.py --char zombie    # just one, for iterating

Never touches the ORIGINAL packed sheets (web/public/sprites/*.png) — output
goes to web/public/sprites/packed/ only. Characters not listed in CHARACTERS
below are never touched.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import math
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "web" / "public" / "sprites" / "packed"
BAK_DIR = REPO_ROOT / "web" / "public" / "sprites" / "packed" / "_bak_originals"

HERO_TARGET_PX = 310  # standing (idle) character height, on-screen, px
CROP_PAD = 2  # px padding added around the union alpha bbox
MAX_SHEET_PX = 4096  # hard GPU ceiling on either sheet dimension
SWAY_BAND_FRAC = 0.40  # bottom 40% of the frame's own alpha bbox
SWAY_SMOOTH_WINDOW = 5  # circular moving-average window (frames)
SWAY_CLIP_PX = 10  # max per-frame horizontal shift, native crop-box px

# ── cross-animation anchor (see module docstring) ────────────────────────
ANCHOR_BAND_FRAC = 0.40  # bottom 40% of the frame's own alpha BBOX
ANCHOR_CLIP_PX = 35      # max constant shift, DISPLAY px (post-resize)
ANCHOR_SKIP_ANIMS: set[str] = set()  # none since 2026-10-04 - see "DEAD ANCHOR" below

# -- idle sway, alignment-based (see align_shifts_for_idle) --------------
ALIGN_LOWER_FRAC = 0.35  # bottom 35% of the frame's own alpha bbox
ALIGN_MAX_DX = 30        # search range for the per-frame alignment, px
ALIGN_SMOOTH_WINDOW = 5  # circular moving average over the per-frame estimate
# A move of this many px between two frames the player sees is what reads as a
# jump. Used to JUDGE a candidate correction, never as a threshold on its input:
# an earlier attempt gated on how unstable the raw estimate was and it could not
# work - gargoyle's estimate hops 3px and the correction still takes him from 15
# jumpy pairs to 0, while mohan's hops 6px and it takes him from 5 to 19.
IDLE_JUMP_PX = 2
IDLE_JUMP_SEARCH_PX = 8  # how far to look when measuring a pair's own shift
# How far to look when measuring each frame's whole-figure offset from frame 0
# (idle_drift_px). Wider than a pair's: a slow drift adds up over the loop.
IDLE_DRIFT_SEARCH_PX = 14

# -- adjacent-frame step (see measure_idle_step) -------------------------
# Every other idle measurement here is a POSITION over the whole loop, so a
# take that returns to where it started passes however jerkily it got there.
# This one measures the JUMP between two frames the player actually sees.

FRAME_TARGETS = {
    "idle": 72, "spell1": 60, "spell2": 60, "spell3": 60,
    "dead": 36, "hit": 24, "attack": 48,
    # Crit variants of a spell — the designer's own alternate takes for a
    # critical hit. Same kind of clip as the spell they belong to, so the same
    # target. Nothing PLAYS them yet (the runtime that picks a crit clip is
    # still to be built); they are rendered and packed now because the shared
    # crop box is computed across every animation a character has, so adding
    # them later would move it and force a full repack of that character.
    # A missing entry here would not error — targets.get() falls back to
    # "keep every source frame" — it would just silently ship an unthinned
    # 90-frame sheet, which may not even have a grid that fits.
    "spell1_crit": 60, "spell3_crit": 60,
}
# Per-character exceptions to FRAME_TARGETS. deathknight has the tallest
# frame of any character (541px) — at 4096px the best grid is 9x7 = 63 slots,
# so the global idle target of 72 simply has no grid that fits. 60 (not 63)
# keeps it consistent with its own spell targets and lands on a round
# 60/3.0s = 20 fps. Every OTHER character keeps 72; this is not a global
# reduction.
FRAME_TARGET_OVERRIDES = {
    "deathknight": {"idle": 60},
    # grayet: at frame 538x377, max(4096/538, 4096/377)-floored grid is
    # 7x10 = 70 slots — the global idle target of 72 has no grid that fits.
    # 60 (not 70) keeps it consistent with its own spell targets, same
    # precedent as deathknight, and lands on a round 60/3.0s = 20 fps.
    "grayet": {"idle": 60},
    # gravedigger: frame 432x517 -> the best grid under 4096px is 9x7 = 63
    # slots, so the global idle target of 72 has no grid that fits. Same
    # situation and same answer as deathknight/grayet above: 60, which
    # keeps it consistent with its own spell targets and derives a round
    # 60/3.0s = 20 fps.
    "gravedigger": {"idle": 60},
    # mohan: frame 466x472 -> the best grid under 4096px is 8x8 = 64 slots, so
    # 72 has none that fits. Same answer as the three above.
    "mohan": {"idle": 60},
    # bonegolem: frame 574x511, the widest on the roster (spell1's swing). The
    # best grid under 4096px is 7x8 = 56 slots: no grid fits the global 72
    # (idle) or even 60 (spells), so idle and the spells are 56 - idle 56/3.0s
    # = 18.7 fps, spells 56/1.3s = 43 fps. His spell3 leap is pinned to the
    # floor like every take and its height added in the scene (spellLooks.ts
    # LEAP_LIFT, 2026-10-09, the designer's pick); kept in the frames
    # (render_character.py keep_height, 2026-10-08) it made the frame 574x779
    # and every take 35 frames.
    "bonegolem": {"idle": 56, "spell1": 56, "spell2": 56, "spell3": 56},
}

# ── per-character config ─────────────────────────────────────────────────
# `views`: {output_view_name: source_folder_name} — output name is always
# lowercase (matches heroAnims.ts's ViewName), source folder may not be.
# `anims`: {output_anim_name: {"folder": src_subfolder}} for a plain anim,
# or {"tags": {tag: src_subfolder}} for flena's yaw-variant spells.
CHARACTERS = {
    "flena": {
        # NO --fix-idle-sway correction is in the shipped sheets. One was
        # applied once (p2p 2/2/2/4px -> 0, cause never diagnosed) and a later
        # full repack dropped it; on 2026-09-15 all four idle sheets rebuilt
        # from source matched what ships pixel for pixel, and
        # `--verify-idle-sway` passed without it (worst: se, 2px p2p, 0.67
        # px/s). If a repack ever fails that check again,
        # `--char flena --fix-idle-sway` is the fix.
        "root": Path(r"render-sources/flena_render_out"),
        "views": {"ne": "ne", "nw": "nw", "se": "se", "sw": "sw"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"},
            "hit": {"folder": "hit"},
            "dead": {"folder": "dead"},
            "spell1": {"tags": {"m45": "spell1_m45", "m22": "spell1_m22", "00": "spell1_00", "p22": "spell1_p22", "p45": "spell1_p45"}},
            "spell2": {"tags": {"m45": "spell2_m45", "m22": "spell2_m22", "00": "spell2_00", "p22": "spell2_p22", "p45": "spell2_p45"}},
            "spell3": {"tags": {"m45": "spell3_m45", "m22": "spell3_m22", "00": "spell3_00", "p22": "spell3_p22", "p45": "spell3_p45"}},
        },
    },
    "zombie": {
        "root": Path(r"render-sources/zombie_render_out"),
        "views": {"front": "front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "skeleton": {
        "root": Path(r"render-sources/skeleton_render_out"),
        "views": {"front": "front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "memfis": {
        "root": Path(r"render-sources/memfis_render_out"),
        "views": {"back": "Back", "front": "Front"},
        "resize": False,  # NEVER call Image.resize() for this character —
        "forced_scale": 1.0,  # explicit developer override; computed would be
                               # ~0.9598 (310/323) but the 4% diff isn't worth
                               # a resample — compensate via setScale in code.
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
            # no spell1 — this source has none, per heroAnims.ts's own comment
        },
    },
    "witch": {
        # addCharacterMonster (front-only). spell2/spell3 share ONE Blender
        # source take (mixamo.com.004) — render_character.py already rendered
        # spell3 as a plain file-copy of spell2's frames (see witch.json's
        # "reuse" job), so BOTH folders exist on disk as real, independent
        # frame sets here; no {"reuse":...} spec needed at the packer level.
        # CARRIES AN --fix-idle-sway CORRECTION (front, p2p 8px -> 0). A FULL repack
        # rebuilds idle from source and DROPS it. Unlike mesna/mohan the cause
        # here was never diagnosed - only that the packed idle slid and that the
        # correction removed it - so treat the numbers as the record, not as an
        # explanation. After ANY full repack of this character, re-run:
        #     python tools/repack_sheets.py --char witch --fix-idle-sway
        # then `--verify-idle-sway` (an exit code, not a table to read). main()
        # prints a warning when a full repack is about to drop it.
        "root": Path(r"render-sources/witch_render_out"),
        "views": {"front": "front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    # `knight` (Aqua) was here until 2026-09-08. Retired from the roster by the
    # developer; her entry, sheets and manifest block are in
    # web/_legacy_prerepack/sprites/knight/. She could never be repacked from
    # here anyway — her frames are an "aqua 0.4" developer delivery whose tree
    # is anim-first, and the root below pointed at a layout this dict expects
    # the other way round.
    "gargoyle": {
        # addCharacterMonster (front-only). spell1/spell2 share ONE Blender take
        # (mixamo.com.002) — render_character.py's "reuse" job file-copies the
        # frames, so BOTH folders exist on disk as real, independent frame sets
        # here and the packer writes two identical sheets. That duplication is a
        # deliberate, costed decision: an alias in sheetUrl would save disk but NOT VRAM, because
        # THREE.TextureLoader returns a fresh Texture per call even for the same
        # URL. Same shape as witch.
        # CARRIES AN --fix-idle-sway CORRECTION (front, p2p 7px -> 0). A FULL repack
        # rebuilds idle from source and DROPS it. Unlike mesna/mohan the cause
        # here was never diagnosed - only that the packed idle slid and that the
        # correction removed it - so treat the numbers as the record, not as an
        # explanation. After ANY full repack of this character, re-run:
        #     python tools/repack_sheets.py --char gargoyle --fix-idle-sway
        # then `--verify-idle-sway` (an exit code, not a table to read). main()
        # prints a warning when a full repack is about to drop it.
        # TAIL UP (2026-10-12): rendered from gargoyle_tail55.blend
        # (configs/gargoyle.json, `_note_tail`). The tail used to hang under the
        # floor and was the bottom of every standing silhouette, so the idle is
        # shorter now and the scale, the crop box and charFrac moved with it -
        # the designer chose to let him grow on screen rather than pin today's
        # size. The frames the sheets before shipped from stay in
        # gargoyle_render_out.
        "root": Path(r"render-sources/gargoyle_render_out_tail55"),
        # the one idle sheet the shorter source may replace (see the shipped-idle
        # check in process_character); inert once the repack has written anew
        "accept_shorter_idle_over": {"front": "903406b57b3d03ad"},
        "views": {"front": "front"},
        "resize": True,
        # 12, not the global 2 - see compute_shared_crop_box's own docstring.
        # The spread wings make `spell3` as wide as the union box itself, so at
        # pad 2 its anchor correction had nowhere to go and was clamped to 0.
        "crop_pad": 12,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "gravedigger": {
        # addCharacterMonster (front-only) - a monster is only ever fielded as
        # an enemy, so a back view would be a second full set of sheets nobody
        # renders. spell1/spell2 share ONE Blender take (mixamo.com.002);
        # render_character.py's "reuse" job already file-copied the frames, so
        # both folders exist on disk as real, independent frame sets - same
        # shape as witch/gargoyle, and the same deliberate duplication (an
        # alias would save disk but not VRAM).
        # CARRIES AN --fix-idle-sway CORRECTION (front, whole-figure drift 3px
        # -> 1px, 2026-10-03), and so does witch again: a FULL repack drops
        # both. After one, re-run --fix-idle-sway for each;
        # web/src/lib/idleSwayFix.test.ts fails until it is done.
        "root": Path(r"render-sources/render_out/gravedigger"),
        "views": {"front": "front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "banshee": {
        # addCharacterMonster (front-only), 2026-10-08 - same shape as witch /
        # gravedigger: spell1/spell2 share ONE take (mixamo.com.002, straightened
        # to face the camera - tools/blender/straighten_facing.py), and
        # render_character.py's "reuse" job file-copied its frames, so both
        # folders exist on disk and the packer writes two identical sheets.
        "root": Path(r"render-sources/banshee_render_out"),
        "views": {"front": "front"},
        "resize": True,
        # 20, not the global 2 (gargoyle has 12): at pad 2 her death's anchor
        # shift (+8 px, its first frame onto the idle) was clamped to 0 at the
        # frame's edge, so her fall would have started 8 px off where she stood.
        "crop_pad": 20,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "bonegolem": {
        # addCharacterMonster (front-only), 2026-10-08 - same shape as banshee:
        # one render pass of six takes (configs/bonegolem.json), hit and three
        # spells straightened to face the camera (straighten_facing.py) and
        # spell3's leap taken in place (root_in_place.py).
        # NO crop_pad, deliberately: his death's anchor shift (-7 px, its first
        # frame onto the idle) is clamped to 0 at the frame's edge, like
        # feekin's and gravedigger's, because his frame is already the most a
        # 56-frame 7x8 grid holds under 4096px - crop_pad 8 made it 584x521
        # (49 slots), and a full fix would cost every take a quarter of its frames.
        "root": Path(r"render-sources/bonegolem_render_out"),
        "views": {"front": "front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "lich": {
        # addCharacterMonster (front-only), 2026-10-09 - the graveyard's boss.
        # SIX render passes, one per .blend the developer split him over (the
        # scythe sits differently in each), all into one tree and all pinned to
        # one camera (configs/lich*.json: cam_ref_action mixamo.com.009 and
        # cam_scale_factor 0.7227, the idle pass's own calibration).
        "root": Path(r"render-sources/lich_render_out"),
        "views": {"front": "front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "hanca": {
        # 2-view HERO. Rendered in THREE passes, one per .blend the developer's
        # addCharacter.txt names: Hanca1 -> spell1 (+spell3 reuse), Hanca2 ->
        # idle/hit/dead, Hanca3 -> spell2 from frame 76. The three passes share
        # one camera because each config pins "cam_ref_action" to the idle -
        # without that, every pass would scale the rig off its own first job
        # and the character would change size between animations.
        # Idle is mixamo.com.004, the action the designer's note assigns to
        # it (a middle round swapped it for .001; that was wrong, see
        # configs/hanca2.json).
        # spell3 reuses spell1's take, file-copied by render_character.py.
        "root": Path(r"render-sources/render_out/hanca"),
        "views": {"back": "Back", "front": "Front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "longbo": {
        # 2-view HERO - an elf archer with a bow and a back quiver, both part
        # of the rig's own armature-modified mesh set (measure_props finds no
        # separately bone-parented prop). Rendered in TWO passes, one per
        # .blend the developer's addCharacter.txt names: Longbo1 -> spell1
        # (+spell3 reuse), spell2, dead, hit; Longbo2 -> idle. Both pin
        # "cam_ref_action" to the idle so the two passes share one camera
        # calibration. spell3 reuses spell1's take.
        "root": Path(r"render-sources/render_out/longbo"),
        "views": {"back": "Back", "front": "Front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "mesna": {
        # 2-view HERO, mythical. Carries spell1_crit/spell3_crit - the
        # developer's own alternate takes for a critical hit. Nothing plays
        # them yet; they are packed now because the shared crop box spans
        # every animation a character has, so adding them later would move it
        # and force a full repack (see FRAME_TARGETS for the same note).
        # idle is cut to 368 of its 676 source frames - see the config.
        # CARRIES AN --fix-idle-sway CORRECTION. A FULL repack rebuilds idle
        # from source and DROPS it, and the sway comes straight back - it is
        # not in the take (the source feet move <1px across the whole loop),
        # it is manufactured by render_character.py's grounding pass, whose
        # horizontal reference is the world-X BBOX MIDPOINT of every mesh
        # vertex. An extremes-based statistic carries the prop exactly like a
        # centroid does, so her axe and cloak move the reference
        # and the correction slides the whole rig - feet included - to cancel it.
        # After ANY full repack of this character, re-run:
        #     python tools/repack_sheets.py --char mesna --fix-idle-sway
        # and re-measure with --measure-idle-sway. main() prints a warning
        # when a full repack is about to drop it.
        "root": Path(r"render-sources/render_out/mesna"),
        "views": {"back": "Back", "front": "Front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
            "spell1_crit": {"folder": "spell1_crit"}, "spell3_crit": {"folder": "spell3_crit"},
        },
    },
    "feekin": {
        # 2-view HERO, mythical. Bare-fisted brawler - the ONLY character in
        # this batch with no bone-parented prop at all (one mesh, armature-
        # modified), so rule 6d's "measure_fit cannot see a prop" trap does
        # not apply and rule 10c's silhouette traps have nothing to bite on.
        # Carries spell1_crit/spell3_crit, packed now for the same shared-crop
        # -box reason as mesna above.
        "root": Path(r"render-sources/render_out/feekin"),
        "views": {"back": "Back", "front": "Front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
            "spell1_crit": {"folder": "spell1_crit"}, "spell3_crit": {"folder": "spell3_crit"},
        },
    },
    "mohan": {
        # 2-view HERO, mythical. Carries spell1_crit (no spell3_crit - his
        # source has only the one crit take). hit is trimmed to 30-190; of the
        # 15 actions in the file the designer marked 8 as unusable and .012 as
        # a duplicate of .009, so 7 jobs are rendered. See the config.
        # Rendered at frame_fill 0.68 with 7px to spare at the worst frame -
        # nothing clips (check_clipping), so the render stands, but there is
        # no margin left if a take is ever re-rendered.
        # CARRIES AN --fix-idle-sway CORRECTION. A FULL repack rebuilds idle
        # from source and DROPS it, and the sway comes straight back - it is
        # not in the take (the source feet move <1px across the whole loop),
        # it is manufactured by render_character.py's grounding pass, whose
        # horizontal reference is the world-X BBOX MIDPOINT of every mesh
        # vertex. An extremes-based statistic carries the prop exactly like a
        # centroid does, so his straw fringe moves the
        # reference and the correction slides the whole rig - feet included -
        # to cancel it.
        # After ANY full repack of this character, re-run:
        #     python tools/repack_sheets.py --char mohan --fix-idle-sway
        # and re-measure with --measure-idle-sway. main() prints a warning
        # when a full repack is about to drop it.
        # AND CARRIES AN --fix-idle-bob CORRECTION on top of it (back: feet line
        # p2p 1px -> 0, median row 437; front: already 0, written for symmetry).
        # A full repack drops this one too, and it is the easier of the two to
        # forget because 1px reads as nothing - it is here because a feet line
        # that wanders at all drags the HP bar anchor (feetOf) with it. Re-run:
        #     python tools/repack_sheets.py --char mohan --fix-idle-bob
        # then --measure-idle-bob. Either order is fine, and that is worth
        # writing down rather than re-deriving: the two are orthogonal - sway
        # shifts COLUMNS (shift_frames_zerofill), bob shifts ROWS
        # (shift_frames_zerofill_v) - so neither can undo the other's
        # measurement. Both still have to be re-run; one does not imply the other.
        "root": Path(r"render-sources/render_out/mohan"),
        "views": {"back": "Back", "front": "Front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
            "spell1_crit": {"folder": "spell1_crit"},
        },
    },
    "deathknight": {
        # addCharacterMonster (front-only). Final-boss content per the
        # developer, but no special packer wiring — a plain front-only
        # monster like zombie/skeleton/witch. All 3 spells are DISTINCT
        # Blender takes (no sharing), unlike witch.
        #
        # `idle_replaced_by` — the folder holding the idle that actually
        # SHIPS, as opposed to the one the character's scale is measured
        # from. deathknight is the only character that needs the two to be
        # different animations: his real idle holds a two-metre blade
        # upright, so normalising THAT silhouette to HERO_TARGET_PX would
        # shrink the knight himself by a third. `anims.idle` therefore
        # points at the sheathed-sword take from deathKnight.blend, which
        # measures his BODY, and this points at the raised-blade take from
        # deathknightIdle.blend, which is what the packed sheet holds. The
        # What it earns, measured rather than asserted:
        #  - It points the shipped-idle loss guard at the folder that actually
        #    feeds the sheet. Load-bearing: against the 534px sheet the scale
        #    reference measures 399px and the guard REFUSES, the replacement
        #    measures 532px and it passes. Without the field this character
        #    could never be repacked at all.
        #  - It makes main() print the --replace-anim line to run afterwards.
        #  - It adds the replacement folder to the shared crop-box scan. This
        #    one changed NOTHING on 2026-09-08 — box identical either way,
        #    0 of 219 frames would have been cut — so it is a guard against a
        #    case that has not happened, not a fix for one that did. (The
        #    spell3 truncation was a different mechanism: that take had no
        #    config at all, so the scan never saw it. Giving it one is what
        #    fixed it.)
        # NO LONGER CARRIES AN --fix-idle-sway CORRECTION, as of the
        # 2026-09-08 re-render. It used to (front, p2p 10px -> 0), and the
        # cause was never diagnosed - but the reason it was needed is now
        # visible: the sway came in with the hand-injected idle, back when
        # replace_animation did not de-sway what it wrote. It does now, and the
        # swapped-in idle measures p2p 0px straight out of --replace-anim, with
        # --verify-idle-sway and --verify-idle-step both clean. Left as a
        # record rather than deleted: the useful fact is that this character
        # HAD a hand-applied pixel correction until then.
        "root": Path(r"render-sources/deathknight_render_out"),
        "views": {"front": "front"},
        "resize": True,
        "idle_replaced_by": "idle_real",
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "lena": {
        # HERO (back+front), cleric with a bone-parented book on
        # mixamorig:LeftHand. The book is why this render exists at all — see
        # tools/blender/configs/lena.json's _comment for the -70/-80deg wrist
        # fix and the dead-hides-the-book-from-frame-117 decision (the book
        # falls below the body's ground line there, which would have grown
        # THIS shared crop box downward and shrunk the character everywhere).
        # spell2/spell3 share ONE Blender take (mixamo.com.003) via the
        # render's own "reuse" copy — same costed-duplication decision as
        # witch/gargoyle.
        "root": Path(r"render-sources/lena_render_out"),
        "views": {"back": "Back", "front": "Front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "ryass": {
        # HERO (back+front), caster with glasses, NO prop (the first hero
        # without one since the rules 6d/6f era). Six SEPARATE takes — one
        # per animation, no reuse job, unlike lena — so all 12
        # sheets are unique content (VRAM note: no duplicated-spell pair).
        "root": Path(r"render-sources/ryass_render_out"),
        "views": {"back": "Back", "front": "Front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "grayet": {
        # HERO (back+front), ranged mage with a crystal-topped staff bone-
        # parented to mixamorig:LeftHand (from "Archmage Tom.blend", already
        # self-contained — no build_base/place.py step needed). Facing
        # determined empirically via test_yaws.py: yaw=0 clean FRONT
        # (face+staff crystal toward camera), yaw=180 clean BACK
        # (cape/back-of-head/staff raised) -> FACE_FIX=20 (matches lena/ryass's
        # own convention: YAW_ALLY 160+20=180=true back, YAW_ENEMY 340+20=360=
        # 0=true front). spell1/spell2 share ONE Blender take (mixamo.com.002)
        # via the render's own "reuse" copy -- same costed-duplication decision
        # as lena/witch/gargoyle. mixamo.com.005 (a byte-for-byte duplicate of mixamo.com.001,
        # confirmed via a pose-hash probe) was deliberately NOT rendered, per
        # the designer's own explicit instruction.
        "root": Path(r"render-sources/grayet_render_out"),
        "views": {"back": "Back", "front": "Front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
    "dagerna": {
        # HERO (back+front), dagger rogue rebuilt from scratch ("dagernaNew.blend",
        # self-contained — no build_base/place.py step needed) after the previous
        # Dagerna was removed (30c2194) for a from-scratch rebuild. Facing
        # determined empirically via test_yaws.py: yaw=0 clean FRONT (face/dagger
        # toward camera), yaw=180 clean BACK (hair-covered back of head/spine) ->
        # FACE_FIX=20 (matches lena/ryass/grayet's own convention: YAW_ALLY
        # 160+20=180=true back, YAW_ENEMY 340+20=360=0=true front).
        #
        # Developer's own mixamo.com.NNN mapping (dagernaNew.blend has 6 actions):
        #   mixamo.com      (142f) -> idle
        #   mixamo.com.001  (126f) -> IGNORED per the designer's own explicit
        #                             instruction (ignore it, it is nothing) — no
        #                             render_character.py job maps to it at all.
        #   mixamo.com.002  (180f) -> spell2 (own unique take)
        #   mixamo.com.003  (180f) -> spell3 (own unique take) AND spell1 (a
        #                             "reuse" copy of spell3's own rendered
        #                             frames) — one shared source feeding two
        #                             slots, same costed-duplication decision as
        #                             lena/witch/gargoyle/grayet.
        #   mixamo.com.004  (178f) -> dead
        #   mixamo.com.005  (109f) -> hit, TRIMMED to frames 1-80 for the real
        #                             pack — a wrist-bone rotation drifts the
        #                             dagger into her own chin/chest past ~frame
        #                             80 (visually confirmed clipping at frame
        #                             95, still fine at 80); the untrimmed
        #                             1-109 render is kept in dagerna_render_out/
        #                             for reference, but only frames 1-80 were
        #                             ever packed. See dagerna.json/
        #                             dagerna_hit_trim.json for the render config.
        "root": Path(r"render-sources/dagerna_render_out"),
        "views": {"back": "back", "front": "front"},
        "resize": True,
        "anims": {
            "idle": {"folder": "idle"}, "hit": {"folder": "hit"}, "dead": {"folder": "dead"},
            "spell1": {"folder": "spell1"}, "spell2": {"folder": "spell2"}, "spell3": {"folder": "spell3"},
        },
    },
}

# expected crop box from Phase 2's documented/back-derived estimate — used
# only as a >5% sanity check against the freshly, fully-scanned box below.
EXPECTED_CROP = {
    # flena: the Phase-2 doc estimate (549x503) turned out to be the OLD
    # --anim-scale-derived hit/dead frame size, not a real crop-box
    # measurement — that flag is exactly the historic bug this repack exists
    # to fix. A fresh full scan (20192 frames, all 4 views x 21 real anim/tag
    # entries) gives 428x504 (426x498 w/o pad), corroborated per-animation
    # (widest single anim = 'dead' at 394px; height consistent ~498-504px
    # across every source). Developer confirmed trusting
    # this fresh measurement.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 428x504 -> 428x484.
    "flena": (428, 484),
    # re-measured 2026-09-08, cam_elev 22 -> 10: 821x876 -> 809x867.
    "zombie": (809, 867),
    # re-measured 2026-09-08, cam_elev 22 -> 10: 516x558 -> 504x533.
    "skeleton": (504, 533),
    # memfis: the Phase-2 doc estimate (471x400 = the currently-shipped
    # heroAnims.ts frameWidth/frameHeight) was stale — a fresh full scan of
    # all 1426 real frames (5 anims x 2 views) gives 422x410 native (426x414
    # w/ +2px pad); developer confirmed trusting the fresh
    # measurement over the shipped value (which was in fact clipping ~10px
    # off spell3's raised-weapon pose). This is that confirmed value, not a
    # re-guess.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 422x410 -> 426x391.
    "memfis": (426, 391),
    # witch/deathknight: no prior phase exists for a first-time character —
    # these are the FRESH measurement from a dry-run probe (a one-off probe
    # script, not kept), so the deviation check
    # below is a 0% no-op for THIS run and a real trip-wire for any future
    # re-render that accidentally points at stale/wrong render_out data.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 455x556 -> 455x542.
    "witch": (455, 542),
    # deathknight: FRESH full scan of all 806 frames after the 2026-09-08
    # re-render at cam_elev 10 — 467x599 including the global +2 pad, against
    # 467x592 before. Two things changed at once and they nearly cancel: the
    # flatter camera makes every silhouette taller (the standing idle went
    # 339->399px native), while the box now also scans two folders it never
    # had — `idle_real`, the take the packed idle is actually made of, and a
    # spell3 rendered from a config instead of injected. That second half is
    # the important one: the old box was measured from frames the sheet did
    # not contain, and the shipped spell3 was cut off at the bottom on all 60
    # of them.
    "deathknight": (467, 599),
    # gargoyle: FRESH full scan of all 1165 frames (6 anims x 1 view).
    # CORRECTED after a re-render: the first pass shipped face_fix 180 (the
    # BACK view — the crest and spine ridge were misread as a face and chest)
    # and measured 408x468 there. This is the FRONT render (face_fix 0), a
    # genuinely different set of pixels, hence a different silhouette. NOT the
    # deathknight case below — nothing was bumped to dodge a refusal; the
    # render these numbers described no longer exists. 428x507 includes the
    # per-character crop_pad of 12 (was 408x487 at the global pad of 2).
    # re-measured 2026-09-08, cam_elev 22 -> 10: 428x507 -> 429x491.
    # 2026-10-12, TAIL UP (same pinned camera scale): 429x491 -> 428x420. The
    # width is the wings and did not move; the 71px of height were the tail
    # hanging under his feet.
    "gargoyle": (428, 420),
    # lena: FRESH full scan of all 1412 rendered frames (6 anims x Back/Front)
    # at frame_fill 0.80 — 810x947 native, 814x951 with the global +2 pad. The
    # tall box is real: spell2/spell3 raise an arm high (88% of the canvas) and
    # dead travels wide. First-time character, so like witch/deathknight this
    # IS the fresh measurement and the guard is a trip-wire for future re-runs.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 814x951 -> 816x936.
    "lena": (816, 936),
    # ryass: FRESH full scan of all 2036 rendered frames (6 anims x
    # Back/Front) at frame_fill 0.80 — 644x906 native, 648x910 with the
    # global +2 pad. The narrowest hero box so far: no prop, no wide lunges,
    # and the long hair stays inside the body silhouette in back view.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 648x910 -> 648x865.
    "ryass": (648, 865),
    # grayet: FRESH full scan of all 2052 rendered frames (6 anims x
    # Back/Front) at frame_fill 0.6 — 978x686 native, first-time-character
    # measurement (the guard is a trip-wire for any future re-render that
    # accidentally points at stale/wrong render_out data).
    "grayet": (978, 606),
    # dagerna: fresh full scan of all 1880 rendered frames (6 anims x
    # back/front, hit already trimmed to 1-80) — first-time-character
    # measurement, no prop worth a crop_pad override (dagger stays close to
    # the body across every take).
    "dagerna": (770, 887),
    # gravedigger: FRESH full scan of all 903 rendered frames (6 anims x 1
    # view) at frame_fill 0.46 - 536x642 including the global +2 pad. As with
    # every other first-time character, this IS the measurement, so the guard
    # is a trip-wire for a future re-render pointing at stale data, not a
    # check of anything today.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 536x642 -> 536x634.
    "gravedigger": (536, 634),
    # banshee: FRESH full scan of all 1153 rendered frames (6 anims x 1 view) at
    # frame_fill 0.70 - 706x681 including her crop_pad 20 (2026-10-08). The
    # width is her spells' outflung arms and her fall, not the standing idle.
    "banshee": (706, 681),
    # bonegolem: FRESH full scan of all 919 rendered frames (6 anims x 1 view) at
    # frame_fill 0.28 / resolution 1536 - 685x609 with the global +2 pad
    # (2026-10-09, re-scanned after his head was raised and spell3 pinned to the
    # floor; 691x615 the day before). Its width is spell1's swing.
    # lich: FRESH full scan of all 1059 rendered frames (6 anims x 1 view, six
    # passes) at frame_fill 0.40 / resolution 1536 - 614x540 with the global
    # +2 pad (2026-10-09). The width is the scythe's blade swung out in his
    # spells and his fall; the height his idle's raised scythe.
    "lich": (614, 540),
    "bonegolem": (685, 609),
    # hanca: FRESH full scan of all 2240 rendered frames (6 anims x back/front)
    # at frame_fill 0.45 - 446x468 including the global +2 pad. RE-MEASURED
    # after the idle went BACK to mixamo.com.004 per the designer's note. The
    # guard did its job again, stopping on 12.2% width deviation from the
    # .001 round's 508x454. Note it does NOT reproduce the very first batch's
    # 432x486 either, even though that batch also used .004: the box is the
    # union over every frame AFTER each pass's own grounding correction, and
    # that correction is measured against the cam_ref_action anchor in the
    # pass that renders it - the first batch rendered all six animations from
    # Hanca1 in ONE pass, this one renders them from Hanca1/2/3 in three.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 446x468 -> 446x451.
    "hanca": (446, 451),
    # longbo: FRESH full scan of all 2400 rendered frames (6 anims x
    # back/front) at frame_fill 0.45 - 450x556 including the global +2 pad.
    # The width is the drawn bow, which reaches well past the body in his
    # spell takes; that is the shared box doing its job, not a stray pixel.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 450x556 -> 450x539.
    "longbo": (450, 539),
    # mesna: FRESH full scan of all 3398 rendered frames (8 anims x
    # back/front, idle already cut to 368) at frame_fill 0.40 - 450x528
    # including the global +2 pad. The two crit takes are inside this box by
    # construction, which is the whole reason they were rendered now.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 450x528 -> 450x510.
    "mesna": (450, 510),
    # mohan: FRESH full scan of all 2274 rendered frames (7 anims x
    # back/front) at frame_fill 0.68 - 942x955, nearly the whole 1024 canvas.
    # That is real and it is his HAIR: it sweeps almost the full width in the
    # spell takes. The body is a normal size inside it, which is why his
    # charFrac is so much lower than the rest of the batch.
    "mohan": (942, 899),
    # feekin: FRESH full scan of all 2332 rendered frames (8 anims x
    # back/front) at frame_fill 0.46 - 396x489 including the global +2 pad.
    # The smallest box in the batch: he is a bare-fisted brawler, so nothing
    # reaches past the body the way a bow, an axe or Mohan's hair does.
    "feekin": (396, 457),
}

# expected idle-frame max height (native px, across every view) from the
# Phase-1 full scan — HERO_TARGET_PX/this = the scale used below. Re-measured
# fresh every run (measure_idle_max_height); this is only a >2% cross-check,
# never trusted blindly. memfis's own computed value (310/323=0.9598)
# is deliberately NOT what ships — its scale is pinned to 1.0 by explicit
# developer override (see the module docstring).
EXPECTED_IDLE_MAX_H = {
    "flena": 421,   # view "ne"
    "zombie": 681,
    "skeleton": 508,
    # re-measured 2026-09-08, cam_elev 22 -> 10: 323 -> 319.
    "memfis": 319,  # view "Back"
    # re-measured 2026-09-08, cam_elev 22 -> 10: 422 -> 426.
    "witch": 426,        # view "front" — fresh probe measurement, see EXPECTED_CROP
    # deathknight: 399 is the SCALE-REFERENCE idle (`anims.idle`, the
    # sheathed-sword take from deathKnight.blend), freshly measured after the
    # 2026-09-08 re-render at cam_elev 10 — it was 339 at the old elevation,
    # and +17.7% is what flattening the camera from 22° to 10° does to a
    # standing silhouette. It is deliberately NOT the idle the sheet holds:
    # that one (deathknightIdle.blend, 220f) stands with the blade RAISED and
    # measures 528px, and since the scale is HERO_TARGET_PX/idle_max_h,
    # deriving off it would shrink the whole knight by a third to make his
    # SWORD TIP 310px tall. `idle_replaced_by` in CONFIGS is what keeps the
    # two straight; the guard below and the shipped-idle check each look at
    # the one they should. Before that field existed this number was left
    # knowingly wrong (339 against a 497px sheet) so that a full repack would
    # refuse — the swap had nowhere else to be recorded.
    "deathknight": 399,  # view "front" — the scale reference, not the sheet
    # lena: view "Back" (715; Front is 697). Idle holds the book low at the
    # waist, inside the body silhouette, so this is the BODY's own height —
    # the 6b silhouette-vs-character trap does not bite here.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 715 -> 714.
    "lena": 714,
    # ryass: view "Back" (721; Front is 715). No prop exists at all, so the
    # idle silhouette IS the body — the 6b trap cannot bite by construction.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 721 -> 717.
    "ryass": 717,
    # gargoyle: 406, not the first pass's 454 — that was the BACK view (wrong
    # face_fix, re-rendered). From the front the wing/tail silhouette is
    # shorter, so scale went 0.6828 -> 0.7635 (still < 1.0, no upscale).
    # 2026-10-12, TAIL UP: 440 -> 379. The 440 ran from the wing tips to the
    # tail under the floor; with the tail turned up behind him it ends at his
    # feet. Moving the scale was the designer's decision (let him grow, about
    # 16%), not a refreshed estimate: scale 0.7045 -> 0.8179, still < 1.0.
    "gargoyle": 379,     # view "front" — fresh full scan, see EXPECTED_CROP
    # grayet: view "back" (564; front is 501). Idle holds the staff upright
    # at the shoulder, inside the body silhouette — a fresh, first-time-
    # character measurement (see EXPECTED_CROP for the crop box).
    # re-measured 2026-09-08, cam_elev 22 -> 10: 564 -> 557.
    "grayet": 557,
    # dagerna: fresh full scan (view "front", back is 798) — first-time-
    # character measurement, no prop held above the head in idle so this is
    # the body's own height, not a silhouette trap (see EXPECTED_CROP).
    "dagerna": 731,
    # gravedigger: view "front" (its only view). Fresh first-time-character
    # measurement via the intentional STOP loop, so the guard is a trip-wire
    # for a future re-render, not a check of anything today. The shovel is
    # held LOW across the whole idle take, inside the body silhouette, so
    # this is the body's own height - rule 6b's silhouette trap does not
    # bite here (it does on this rig's spell1, which is why frame_fill had
    # to come down to 0.46 - see the config's own note).
    "gravedigger": 401,
    # banshee: view "front" (its only view). Fresh first-time-character
    # measurement via the intentional STOP loop (2026-10-08) at frame_fill 0.70,
    # so a trip-wire for a future re-render. No prop: the idle silhouette is
    # the body (her arms hang inside it), so rule 6b's trap cannot bite.
    "banshee": 617,
    # bonegolem: view "front" (its only view). Fresh first-time-character
    # measurement via the intentional STOP loop (2026-10-08) at frame_fill 0.28
    # and resolution 1536. No prop: the idle silhouette is the body.
    # lich: view "front" (its only view). Fresh first-time-character
    # measurement via the intentional STOP loop (2026-10-09) at frame_fill 0.40
    # and resolution 1536. THE SCYTHE IS IN IT, on purpose: the idle's scythe
    # was slid up its shaft so its top stands 0.19 body heights over his head,
    # as grayet's staff does (prop_slide.py, configs/lich.json), so the scale
    # this sets draws his body at grayet's size - the designer's ask.
    "lich": 518,
    "bonegolem": 373,
    # hanca: view "back" (408; front is 395) - the repack takes the max across
    # views. No prop of any kind on this rig (measure_props reports none), so
    # the idle silhouette IS the body and rule 6b's trap cannot bite.
    # RE-MEASURED after the idle went BACK to mixamo.com.004, the action the
    # developer's note assigns to it (an earlier round had swapped it for
    # mixamo.com.001 on my own reading of the takes - that was wrong). .004
    # stands 14px taller than .001 did (408 vs 394), so the derived scale
    # falls 0.7868 -> 0.7598 and Hanca renders ~3.5% smaller than the .001
    # round shipped her - back to the size of the first batch. Exactly the
    # kind of size change rule 6b's guard exists to make you look at.
    "hanca": 408,
    # longbo: view "front" (384; back is 380). The bow hangs at his side and
    # the quiver sits behind his shoulder, both inside the standing
    # silhouette, so this is the body's own height (prop-above-body 2%) -
    # rule 10c's silhouette trap does not bite. RE-MEASURED after the idle
    # moved to its own .blend (Longbo2, the file the designer's note names):
    # 384 vs the 385 measured off Longbo1, a 0.26% move that did NOT trip the
    # 2% guard. Written down anyway so the next re-render compares against
    # what is actually shipped. The crop box did not move at all (450x556).
    "longbo": 396,
    # mesna: view "back" (379; front is 360). The axe hangs at his side
    # through idle, inside the standing silhouette, so this is the body's
    # own height. Fresh first-time-character measurement.
    "mesna": 367,
    # mohan: view "back" (627; front is 580). Rendered at a much higher fill
    # (0.68) than the rest of this batch, hence the much larger number - it
    # is the same body at a different camera scale, not a bigger character.
    "mohan": 598,
    # feekin: view "back" (414; front is 411). No prop at all, so this is
    # unambiguously the body's own height - rule 10c's silhouette trap has
    # nothing to bite on here. Fresh first-time-character measurement.
    # re-measured 2026-09-08, cam_elev 22 -> 10: 414 -> 415.
    "feekin": 415,
}


def alpha_bbox(arr_a: np.ndarray):
    """(l, t, r, b) inclusive bbox of nonzero alpha, or None if empty."""
    ys, xs = np.where(arr_a > 0)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


def list_anim_folders(cfg: dict):
    """Yield (out_anim_name, out_view_name, src_dir, is_reduced) for every
    real (folder, view) pair this character has — 'tags' spells expand into
    one entry per tag, keyed 'spell1m45' etc. for output filenames."""
    join = lambda view, folder: src_dir_for(cfg, view, folder)
    for out_view, src_view in cfg["views"].items():
        for out_anim, spec in cfg["anims"].items():
            if "tags" in spec:
                for tag, folder in spec["tags"].items():
                    key = out_anim if tag == "00" else f"{out_anim}{tag}"
                    yield key, out_anim, out_view, join(src_view, folder)
            else:
                yield out_anim, out_anim, out_view, join(src_view, spec["folder"])


def compute_shared_crop_box(cfg: dict):
    """FULL scan (every frame, every anim, every view) union alpha bbox, +
    a padding margin on every side, clamped to the source canvas.

    The pad is CROP_PAD (2px) unless the character overrides it with
    `crop_pad`. WHY an override exists: the union box is by construction
    exactly as wide as the widest animation, so THAT animation touches both
    edges, and the cross-animation anchor shift (which runs later) is then
    clamped to zero for it -- shifting would push content out of frame. 2px is
    enough for a character whose widest pose is much wider than its standing
    one; it is NOT enough when several animations sit near the maximum.
    gargoyle (spread wings, seen from the FRONT) is the first such case: at
    pad 2 its `spell3` touched both edges, its needed +6px anchor correction
    was clamped to 0, and it ended -5.74px off the reference -- over the 4px
    limit. More pad is the cheap, targeted lever; the alternatives were a
    global CROP_PAD bump (repacks every character) or a re-render at a lower
    frame_fill (45 minutes for the same result)."""
    l = t = 10**9
    r = b = -1
    canvas_w = canvas_h = None
    n_frames = 0
    # A replacement idle is packed into this character's sheet but is not one
    # of its anims, so list_anim_folders() does not yield it and the box would
    # be measured from frames the sheet does not contain. See the
    # `idle_replaced_by` note in CONFIGS for what that already cost once.
    folders = list(list_anim_folders(cfg))
    if cfg.get("idle_replaced_by"):
        for out_view, src_view in cfg["views"].items():
            folders.append(("idle_replaced_by", "idle", out_view,
                            src_dir_for(cfg, src_view, cfg["idle_replaced_by"])))
    for _key, _anim, _view, src_dir in folders:
        if not src_dir.is_dir():
            print(f"  ! missing source dir: {src_dir}")
            continue
        files = sorted(src_dir.glob("*.png"))
        for f in files:
            im = np.array(Image.open(f).convert("RGBA"))
            if canvas_w is None:
                canvas_h, canvas_w = im.shape[0], im.shape[1]
            box = alpha_bbox(im[:, :, 3])
            n_frames += 1
            if box is None:
                continue
            fl, ft, fr, fb = box
            l, t, r, b = min(l, fl), min(t, ft), max(r, fr), max(b, fb)
    pad = cfg.get("crop_pad", CROP_PAD)
    l = max(0, l - pad)
    t = max(0, t - pad)
    r = min(canvas_w - 1, r + pad)
    b = min(canvas_h - 1, b + pad)
    return (l, t, r + 1, b + 1), n_frames  # r/b as exclusive-crop coords


def src_dir_for(cfg: dict, src_view: str, folder: str):
    """Source folder for one (view, animation) pair — the ONE place any path
    into the raw frame tree is built.

    `layout` picks how that tree nests the two levels. Blender renders written
    by render_character.py are view-first (<view>/<anim>/); a hand-delivered
    frame drop can be anim-first (<anim>/<view>/) — knight's "aqua 0.4" is.
    The switch exists so such a source can be packed IN PLACE: restructuring
    it would mean duplicating hundreds of MB of frames.
    """
    if cfg.get("layout", "view-first") == "anim-first":
        return cfg["root"] / folder / src_view
    return cfg["root"] / src_view / folder


def measure_feet_y(cfg: dict, out_view: str):
    """Y (native canvas px) of the lowest CONTINUOUS alpha row across every
    idle frame of this view — 'continuous' = not an isolated stray pixel,
    matched against a wide x-run so a single floating prop pixel can't be
    mistaken for the feet line. Returns the MEDIAN over all idle frames
    (idle is the pose feetOf() is meant to represent)."""
    src_view = cfg["views"][out_view]
    idle_folder = cfg["anims"]["idle"]["folder"]
    idle_dir = src_dir_for(cfg, src_view, idle_folder)
    ys = []
    for f in sorted(idle_dir.glob("*.png")):
        im = np.array(Image.open(f).convert("RGBA"))
        a = im[:, :, 3] > 0
        # continuous = at least 8 alpha px in that row (skip stray pixels)
        row_counts = a.sum(axis=1)
        rows_with_content = np.where(row_counts >= 8)[0]
        if len(rows_with_content) == 0:
            continue
        ys.append(int(rows_with_content.max()))
    return float(np.median(ys))


def measure_idle_max_height(cfg: dict):
    """Full scan (every idle frame, every view — NEVER dead, a lying-down
    pose would inflate this) — returns {view: max_height_native_px} and the
    overall max across every view (what the character's own scale is
    derived from: HERO_TARGET_PX / this)."""
    per_view = {}
    for out_view, src_view in cfg["views"].items():
        idle_folder = cfg["anims"]["idle"]["folder"] if "folder" in cfg["anims"]["idle"] else None
        idle_dir = src_dir_for(cfg, src_view, idle_folder)
        max_h = 0
        for f in sorted(idle_dir.glob("*.png")):
            im = np.array(Image.open(f).convert("RGBA"))
            box = alpha_bbox(im[:, :, 3])
            if box is None:
                continue
            _, t, _, b = box
            max_h = max(max_h, b - t + 1)
        per_view[out_view] = max_h
    overall = max(per_view.values())
    return per_view, overall


def sway_shift_for_idle(frames_alpha: list[np.ndarray]):
    """frames_alpha: list of (H, W) uint8 alpha arrays, ALREADY cropped to
    the shared box (native resolution, pre-downscale). Returns integer
    per-frame horizontal shifts (list[int], same length)."""
    n = len(frames_alpha)
    h = frames_alpha[0].shape[0]
    band_top = int(round(h * (1 - SWAY_BAND_FRAC)))
    centroids = []
    for a in frames_alpha:
        band = a[band_top:, :]
        ys, xs = np.where(band > 0)
        if len(xs) == 0:
            centroids.append(None)
            continue
        centroids.append(float(xs.mean()))
    valid = [c for c in centroids if c is not None]
    target_cx = float(np.median(valid)) if valid else 0.0
    raw = np.array([(target_cx - c) if c is not None else 0.0 for c in centroids])
    # 5-frame CIRCULAR moving average (idle loops -> no edge padding)
    smoothed = np.zeros(n)
    half = SWAY_SMOOTH_WINDOW // 2
    for i in range(n):
        idxs = [(i + d) % n for d in range(-half, half + 1)]
        smoothed[i] = raw[idxs].mean()
    applied = np.clip(np.round(smoothed), -SWAY_CLIP_PX, SWAY_CLIP_PX).astype(int)
    return raw, smoothed, applied, target_cx, centroids


def lower_body_mask(alpha: np.ndarray):
    """Bottom ALIGN_LOWER_FRAC of THIS frame's own alpha bbox, as a boolean
    mask. Legs and feet: the part of a character that a prop almost never
    reaches, which is what makes the alignment below trustworthy."""
    ys, xs = np.nonzero(alpha > 0)
    if len(xs) == 0:
        return None
    y0, y1 = int(ys.min()), int(ys.max())
    top = int(y1 - (y1 - y0 + 1) * ALIGN_LOWER_FRAC)
    return alpha[top:y1 + 1, :] > 0


def align_raw_shifts(frames_alpha: list[np.ndarray]):
    """The RAW per-frame estimate: integer horizontal shifts that would stop
    the LOWER BODY sliding across an idle loop. Smoothing and the stability
    guard live in align_shifts_for_idle below, which is what callers want.

    Why not the centroid (sway_shift_for_idle)? A centroid measures the whole
    silhouette, so a prop pollutes it: measured on the shipped sheets,
    deathknight's sword sweeps 110px through the head band and gargoyle's
    wings 78px through the legs band. Both make the centroid move when the
    body has not, and — worse — they can CANCEL a real slide, which is
    exactly what hid deathknight's: its bbox midpoint varies by 1.0px across
    the whole loop while its legs genuinely translate 10px, because the cape
    happens to flare the other way.

    Instead: find, per frame, the integer dx that best OVERLAPS that frame's
    lower-body mask onto a reference frame's. A limb changing pose lowers the
    match score but does not move its argmax, so the estimate stays on the
    body. Confirmed by red/green channel overlays of frames 0 vs. mid-loop on
    all three affected characters: legs and feet show a solid green edge on
    one side and red on the other (a uniform translation), while cape, staff
    and wings show unrelated shape change.

    Zeroed at FRAME 0, not at the mean: frame 0 is what the cross-animation
    anchor was measured from (band_centroid of the first frame), so leaving it
    untouched keeps an already-baked anchorShift exactly valid. Zeroing the
    mean instead would move frame 0 by up to half the sway and silently break
    that alignment against every other animation.
    """
    masks = [lower_body_mask(a) for a in frames_alpha]
    present = [m for m in masks if m is not None]
    if not present:
        return np.zeros(len(frames_alpha), dtype=int)
    ref = present[len(present) // 2]

    def best_dx(m):
        h = min(m.shape[0], ref.shape[0])
        a, b = m[-h:, :], ref[-h:, :]
        best, bdx = -1, 0
        for dx in range(-ALIGN_MAX_DX, ALIGN_MAX_DX + 1):
            shifted = np.roll(a, dx, axis=1)
            if dx > 0:
                shifted[:, :dx] = False
            elif dx < 0:
                shifted[:, dx:] = False
            score = int(np.count_nonzero(shifted & b))
            if score > best:
                best, bdx = score, dx
        return bdx

    dx = np.array([best_dx(m) if m is not None else 0 for m in masks], dtype=int)
    return dx - dx[0]


def _shift_rgba(a: np.ndarray, dx: int) -> np.ndarray:
    """Zero-filled horizontal shift of one RGBA array (never a wrap)."""
    if dx == 0:
        return a
    out = np.zeros_like(a)
    if dx > 0:
        out[:, dx:] = a[:, :-dx]
    else:
        out[:, :dx] = a[:, -dx:]
    return out


def idle_jump_report(frames_rgba: list[np.ndarray], shifts=None):
    """(worst, count) — how far the character moves between two frames the
    player sees, after `shifts`, and how many pairs move at least IDLE_JUMP_PX.

    Measured on RGBA, not alpha, and that is load-bearing: mohan's silhouette
    is a straw blob whose OUTLINE barely changes while the texture inside it
    translates, so the alpha-only version of this scores his worst sheet 0
    jumps where the colour version scores 5. A judge that cannot see the
    defect cannot reject the correction that causes it.
    """
    n = len(frames_rgba)
    if n < 2:
        return 0, 0
    if shifts is None:
        shifts = np.zeros(n, dtype=int)
    # rows only — the horizontal search needs full width, but empty rows above
    # and below the character cost time and contribute nothing
    F = _shifted_rows(frames_rgba, shifts)

    dxs = [_pair_dx(F[i], F[(i + 1) % n], IDLE_JUMP_SEARCH_PX) for i in range(n)]
    return max(abs(d) for d in dxs), sum(1 for d in dxs if abs(d) >= IDLE_JUMP_PX)


def _shifted_rows(frames_rgba: list[np.ndarray], shifts) -> list[np.ndarray]:
    """The frames after `shifts`, cropped to the rows any of them uses."""
    F = [_shift_rgba(f, int(d)) for f, d in zip(frames_rgba, shifts)]
    ys = [np.nonzero((f[:, :, 3] > 16).any(axis=1))[0] for f in F]
    ys = [y for y in ys if len(y)]
    if ys:
        top, bot = min(y.min() for y in ys), max(y.max() for y in ys)
        F = [f[top:bot + 1] for f in F]
    return F


def _pair_dx(a: np.ndarray, b: np.ndarray, search: int) -> int:
    """The horizontal shift of `b` that best lands it on `a`, whole figure, RGBA."""
    best, bdx = None, 0
    pa = a[:, :, :3] * (a[:, :, 3:4] / 255.0)
    for dx in range(-search, search + 1):
        c = _shift_rgba(b, dx)
        pc = c[:, :, :3] * (c[:, :, 3:4] / 255.0)
        v = float(np.maximum(np.abs(pa - pc).max(axis=2),
                             np.abs(a[:, :, 3] - c[:, :, 3])).sum())
        if best is None or v < best:
            best, bdx = v, dx
    return bdx


def idle_drift_px(frames_rgba: list[np.ndarray], shifts=None) -> int:
    """How far the WHOLE figure wanders over the loop, after `shifts`: the
    peak-to-peak of each frame's best whole-figure offset from frame 0.

    The counterpart idle_jump_report cannot be: it judges the STEP between two
    neighbouring frames, so a slow drift - the witch's front idle slid 0 -> 8px
    -> 0 over 72 frames, never 2px between two of them - scores exactly what a
    standing figure scores, and a correction for it could never win. Whole
    figure, not the lower body, for the reason the whole-figure gate exists:
    grayet's staff tip swings 9px in his lower band while his body holds 1px.
    """
    n = len(frames_rgba)
    if n < 2:
        return 0
    if shifts is None:
        shifts = np.zeros(n, dtype=int)
    F = _shifted_rows(frames_rgba, shifts)
    offs = [_pair_dx(F[0], F[i], IDLE_DRIFT_SEARCH_PX) for i in range(n)]
    return int(max(offs) - min(offs))


def align_shifts_for_idle(frames_rgba: list[np.ndarray], info: dict | None = None):
    """The shifts `--fix-idle-sway` actually applies — chosen by RESULT.

    This function shipped a defect rather than a correction. Its estimate is a
    per-frame argmax with nothing tying one frame to the next, so on a
    character whose lower body is not a solid shape it hops between integers:
    on mohan's straw fringe it went -1 to -6 between two neighbouring frames,
    and a hop like that MOVES THE WHOLE FRAME against its neighbour. It took
    his front idle from 5 jumpy frame-pairs to 19.

    The fix is not a better estimate and not a threshold on the old one — both
    were tried and neither separates the cases (gargoyle's estimate hops 3px
    and his correction is worth 15 jumpy pairs; mohan's hops 6px and his costs
    14). It is to STOP GUESSING FROM THE INPUT: build all three candidates,
    measure what each one does to the thing being complained about, and keep
    the winner.

      none      leave the sheet alone
      raw       the per-frame estimate, as this function always applied it
      smoothed  the same, through the 5-frame circular moving average that
                sway_shift_for_idle has always had (circular because an idle
                loops — edge padding would leave a last->first seam)

    Ties go to the EARLIER candidate, so a correction has to earn its place: a
    sheet is left alone unless shifting it actually helps, and the smoothed
    pass is only used when smoothing is what made the difference. `none` being
    a candidate is also what makes "never worse than doing nothing" a property
    of the construction rather than a claim.

    Jumps first, then the whole figure's DRIFT over the loop (idle_drift_px).
    Jumps alone could not see a slow slide: the witch's 8px drift, corrected
    on 2026-09-04 and dropped by the full repack of 2026-09-08, scored a tie
    with `none` here and the tie went to `none` - so the tool that had fixed
    her reported her clean and refused to fix her again (found 2026-10-03, the
    developer's "slides left to right and back" in Nelychbo II). A correction
    that adds a jump still loses, before drift is ever compared.

    `info` (optional) receives every candidate's score and which one won, so
    the caller can record WHY — see fix_idle_sway, which writes it to the
    manifest.
    """
    alphas = [f[:, :, 3] for f in frames_rgba]
    raw = align_raw_shifts(alphas)
    n = len(raw)
    half = ALIGN_SMOOTH_WINDOW // 2
    sm = np.array([raw[[(i + d) % n for d in range(-half, half + 1)]].mean()
                   for i in range(n)])
    smoothed = np.round(sm).astype(int)
    candidates = [
        ("none", np.zeros(n, dtype=int)),
        ("raw", raw - raw[0]),
        ("smoothed", smoothed - smoothed[0]),
    ]
    scored = []
    for name, dx in candidates:
        worst, count = idle_jump_report(frames_rgba, dx)
        scored.append((name, dx, count, worst, idle_drift_px(frames_rgba, dx)))
    best = min(range(len(scored)), key=lambda i: (scored[i][2], scored[i][3], scored[i][4], i))
    if info is not None:
        info["candidates"] = {name: {"jumpPairs": c, "worstPx": w, "driftPx": d}
                              for name, _dx, c, w, d in scored}
        info["chosen"] = scored[best][0]
        info["frames"] = n
    return scored[best][1]


def shift_frames_zerofill(frames: list[Image.Image], shifts) -> list[Image.Image]:
    """Horizontal shift with ZERO FILL, never np.roll — a wrap teleports the
    far edge of the character to the other side. Each shift is additionally
    clamped to the loop's own tightest margin so content can never be pushed
    out of the frame."""
    arrays = [np.array(f) for f in frames]
    left = right = None
    for a in arrays:
        xs = np.nonzero(a[:, :, 3] > 0)[1]
        if len(xs) == 0:
            continue
        l, r = int(xs.min()), a.shape[1] - 1 - int(xs.max())
        left = l if left is None else min(left, l)
        right = r if right is None else min(right, r)
    left = 0 if left is None else left
    right = 0 if right is None else right
    out = []
    for a, s in zip(arrays, shifts):
        s = int(np.clip(s, -left, right))
        g = np.zeros_like(a)
        if s == 0:
            g = a.copy()
        elif s > 0:
            g[:, s:] = a[:, :-s]
        else:
            g[:, :s] = a[:, -s:]
        out.append(Image.fromarray(g, "RGBA"))
    return out, left, right


def band_centroid(alpha: np.ndarray):
    """Alpha-WEIGHTED horizontal centroid of the bottom ANCHOR_BAND_FRAC of
    this frame's own alpha BBOX (not of the whole frame — the bbox, so a
    character standing high in a tall frame still measures at its own feet).
    Returns None for an empty frame. This is the anchor's own metric; the
    older sway_shift_for_idle() deliberately keeps its own (unweighted,
    whole-frame-relative band) — they solve different problems and changing
    the sway one would re-open an already-signed-off result."""
    ys, xs = np.nonzero(alpha > 8)
    if len(xs) == 0:
        return None
    y0, y1 = int(ys.min()), int(ys.max())
    band_top = int(y1 - (y1 - y0 + 1) * ANCHOR_BAND_FRAC)
    band = alpha[band_top:y1 + 1, :].astype(np.float64)
    tot = band.sum()
    if tot <= 0:
        return None
    return float((band.sum(axis=0) * np.arange(alpha.shape[1])).sum() / tot)


def content_extent(frames: list[Image.Image]):
    """(leftmost, rightmost) alpha column across EVERY frame, or None."""
    lo, hi = 10**9, -1
    for f in frames:
        a = np.array(f)[:, :, 3]
        xs = np.nonzero(a.any(axis=0))[0]
        if len(xs) == 0:
            continue
        lo, hi = min(lo, int(xs[0])), max(hi, int(xs[-1]))
    return None if hi < 0 else (lo, hi)


def shift_frames_h(frames: list[Image.Image], shift: int):
    """Constant horizontal shift, ZERO-FILL (never np.roll — a wrap would
    teleport the far edge of the character to the opposite side of the
    frame). Caller must have already clamped `shift` so nothing is lost."""
    if shift == 0:
        return frames
    out = []
    for f in frames:
        a = np.array(f)
        b = np.zeros_like(a)
        if shift > 0:
            b[:, shift:] = a[:, :a.shape[1] - shift]
        else:
            b[:, :a.shape[1] + shift] = a[:, -shift:]
        out.append(Image.fromarray(b, "RGBA"))
    return out


def backup_existing(out_path: Path):
    """Preserve the sheet we are about to overwrite. packed/*.png is tracked
    through git-LFS today (.gitattributes), but an UNCOMMITTED overwrite is
    still unrecoverable, so this runs before every single write.
      _bak_originals/  the FIRST version ever seen, written once and never
                       overwritten again (the true pre-repack original).
      _bak_prev/       the immediately-previous version, refreshed each run.
    """
    if not out_path.exists():
        return
    orig = BAK_DIR / out_path.name
    if not orig.exists():
        BAK_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copy2(out_path, orig)
    prev_dir = out_path.parent / "_bak_prev"
    prev_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(out_path, prev_dir / out_path.name)


def grid_for(n: int, frame_w: int, frame_h: int):
    """cols*frame_w<=MAX, rows*frame_h<=MAX, cols*rows>=n, close to square."""
    max_cols = max(1, MAX_SHEET_PX // frame_w)
    max_rows = max(1, MAX_SHEET_PX // frame_h)
    best = None
    for cols in range(1, max_cols + 1):
        rows = math.ceil(n / cols)
        if rows > max_rows:
            continue
        w, h = cols * frame_w, rows * frame_h
        # closeness to square, then smaller total area as tiebreak
        aspect_penalty = abs(w - h)
        score = (aspect_penalty, w * h)
        if best is None or score < best[0]:
            best = (score, cols, rows)
    if best is None:
        return None
    return best[1], best[2]


def _current_manifest() -> dict:
    """The manifest as it is ON DISK right now. Read fresh (not cached) so the
    shipped-vs-source guard always compares against what is actually there."""
    try:
        return json.loads((OUT_DIR / "manifest.json").read_text(encoding="utf-8"))
    except Exception:
        return {}


def measure_shipped_idle_max_height(char: str, manifest: dict):
    """Tallest idle silhouette in the sheets THAT ARE ON DISK, converted back
    to native render px by dividing out the pack scale. Returns None when the
    character has never been packed (nothing to protect yet).

    WHY THIS EXISTS — the guard below used to compare
    measure_idle_max_height(cfg) against EXPECTED_IDLE_MAX_H, i.e. the config's
    own render folder against a constant recorded at the first repack. That
    cannot see a `replace_animation` swap: that tool takes its `--src` on the
    command line and writes straight to the sheet and the manifest, never
    touching the config's folder. So after deathknight's idle was swapped, BOTH
    sides of that comparison still read the OLD idle (339 vs 339, dev 0.0%) and
    the guard passed, while the sheet actually held the raised-sword idle at
    ~497 native px. A full repack would have silently reverted it AND
    re-derived the scale off the shorter take (1.05x -> 0.71x, 29% smaller).

    Measured, not stored: a cached number is one more thing that can go stale,
    and the only place to backfill one from is this same PNG.

    NOTE ON PRECISION. Measuring a DOWNSCALED sheet and dividing the scale back
    out reads systematically HIGH — LANCZOS spreads alpha at the silhouette
    edge, so the bbox gains a pixel or two which the division then amplifies.
    Verified across the roster: the bias tracks 1/scale (dagerna scale 0.377 ->
    +13px, mesna 0.818 -> +5px) and memfis, the one character packed at
    scale 1.0 with no resampling at all, reads +0. Worst case 1.6%, which is
    why the tolerance below sits well above it.
    """
    meta = manifest.get(f"_meta_{char}")
    if not meta or not meta.get("scale"):
        return None
    best = 0
    for view in meta.get("views", []):
        key = f"{char}_{view}_idle"
        entry = manifest.get(key)
        png = OUT_DIR / f"{key}.png"
        if not entry or not png.exists():
            continue
        img = Image.open(png).convert("RGBA")
        fw, fh, cols = entry["frameWidth"], entry["frameHeight"], entry["cols"]
        for i in range(entry["frames"]):
            c, r = i % cols, i // cols
            a = np.array(img.crop((c * fw, r * fh, c * fw + fw, r * fh + fh)))[:, :, 3]
            ys = np.nonzero((a > 0).any(axis=1))[0]
            if len(ys):
                best = max(best, int(ys.max()) - int(ys.min()) + 1)
    return (best / meta["scale"]) if best else None


# How far the source may fall BELOW what shipped before a repack is refused.
# One-sided on purpose, and the direction is the whole point:
#   source SMALLER than shipped -> the repack would replace a taller idle with
#       a shorter one. That is a LOSS: an animation that is in the game would
#       be silently reverted (deathknight, 339 vs 499).
#   source LARGER than shipped  -> a new, taller take is sitting in the render
#       folder waiting to be packed. That is the NORMAL workflow, never blocked.
# 5% leaves ~3x headroom over the 1.6% worst-case measurement bias documented
# in measure_shipped_idle_max_height().
SHIPPED_IDLE_LOSS_TOL = 0.05


def process_character(char: str, cfg: dict, verbose: bool = True,
                      yes_camera_change: bool = False):
    print(f"\n{'=' * 70}\n{char}\n{'=' * 70}")
    resize = cfg["resize"]

    # ---- step 0: scale, freshly measured (never trusted hardcoded) ----
    per_view_h, idle_max_h = measure_idle_max_height(cfg)
    computed_scale = HERO_TARGET_PX / idle_max_h
    expected_h = EXPECTED_IDLE_MAX_H[char]
    dev_h_scale = abs(idle_max_h - expected_h) / expected_h
    print(f"idle max height (native, per view): {per_view_h}")
    print(f"  overall max: {idle_max_h}px  ->  computed scale = "
          f"{HERO_TARGET_PX}/{idle_max_h} = {computed_scale:.4f}")
    print(f"  vs Phase-1 estimate {expected_h}px: dev={dev_h_scale*100:.2f}%")
    if dev_h_scale > 0.02:
        raise SystemExit(f"STOP: {char} idle max height deviates >2% from the "
                          f"Phase-1 estimate ({idle_max_h} vs {expected_h}) — "
                          f"reporting, not proceeding.")

    # ---- step 0b: does the SOURCE still describe what SHIPPED? ----
    # The check above compares the source against a constant, so it only ever
    # sees a change made INSIDE the config's own render folder. This one
    # compares the source against the packed sheets themselves, which is what
    # catches a `replace_animation` swap — see
    # measure_shipped_idle_max_height() for the full account of why the old
    # check passed deathknight at 0.0% while the sheet held a different idle.
    #
    # For a character whose packed idle comes from a REPLACEMENT folder, the
    # comparison has to be against that folder: `idle_max_h` above is measured
    # from the scale reference, which is deliberately a different, shorter take
    # and would fail this check forever. The guard stays armed either way — it
    # still refuses when the folder that feeds the sheet has itself gone short.
    _source_h = idle_max_h
    if cfg.get("idle_replaced_by"):
        for _sv in cfg["views"].values():
            _d = src_dir_for(cfg, _sv, cfg["idle_replaced_by"])
            if not _d.is_dir() or not any(_d.glob("*.png")):
                raise SystemExit(
                    f"STOP: {char} declares idle_replaced_by="
                    f"'{cfg['idle_replaced_by']}' but {_d} has no frames. That "
                    f"folder is what the packed idle is actually made of; "
                    f"repacking without it would ship the scale reference as the "
                    f"idle. Render it first "
                    f"(tools/blender/configs/, the pass whose job 'out' is "
                    f"'{cfg['idle_replaced_by']}').")
        _repl = dict(cfg, anims=dict(cfg["anims"], idle={"folder": cfg["idle_replaced_by"]}))
        _, _source_h = measure_idle_max_height(_repl)
        print(f"  idle is replaced from '{cfg['idle_replaced_by']}' "
              f"({_source_h}px native) — the shipped-idle check uses that, "
              f"not the {idle_max_h}px scale reference")
    _shipped_h = measure_shipped_idle_max_height(char, _current_manifest())
    # Normalise the two sides onto the same frame_fill before comparing, so a
    # deliberate fill change is not read as a lost animation — see
    # rendered_frame_fill() for why they are otherwise incomparable.
    _man = _current_manifest().get(f"_meta_{char}") or {}
    _fill_now, _fill_then = rendered_frame_fill(cfg), _man.get("frameFill")
    if _shipped_h and _fill_now and _fill_then and _fill_now != _fill_then:
        _adj = _shipped_h * (_fill_now / _fill_then)
        print(f"  frame_fill changed {_fill_then} -> {_fill_now}: the shipped "
              f"idle's {_shipped_h:.0f}px is {_adj:.0f}px at the new fill, and "
              f"that is what the {_source_h}px source is checked against")
        _shipped_h = _adj
    if _shipped_h and _source_h < _shipped_h * (1 - SHIPPED_IDLE_LOSS_TOL):
        # The one legitimate way this fires without an animation having been
        # lost: the camera moved. It reprojects every silhouette by an amount
        # that depends on the shape, so there is nothing to divide out (see
        # rendered_cam_elev). The escape hatch is therefore gated on a RECORDED
        # FACT rather than on the caller's word — --yes-camera-change is inert
        # unless the stamp beside the frames really does disagree with what the
        # last pack recorded, so it can never wave through a swap made at an
        # unchanged camera.
        _elev_now, _elev_then = rendered_cam_elev(cfg), _man.get("camElev")
        _moved = _elev_now is not None and _elev_then is not None and _elev_now != _elev_then
        # The other legitimate way: the MODEL was changed on purpose so that the
        # idle is shorter (the gargoyle's tail, 2026-10-12, which hung under the
        # floor and was part of every silhouette). Gated the same way, on a
        # recorded fact: `accept_shorter_idle_over` names the sha of every
        # shipped idle sheet that may be replaced, so it waves through exactly
        # that swap and goes inert the moment the repack writes new sheets.
        _accept = cfg.get("accept_shorter_idle_over") or {}
        _cur = _current_manifest()
        _ship_shas = {v: (_cur.get(f"{char}_{v}_idle") or {}).get("sha") for v in _man.get("views", [])}
        _model = bool(_accept) and bool(_ship_shas) and all(
            s and _accept.get(v) == s for v, s in _ship_shas.items())
        if _model:
            print(f"  accept_shorter_idle_over matches the shipped idle sheet(s) "
                  f"{_ship_shas}: accepting {_source_h}px against the sheet's "
                  f"{_shipped_h:.0f}px ({(1 - _source_h / _shipped_h) * 100:.1f}% "
                  f"shorter) - a deliberate model change, see the config's note")
        elif _moved and yes_camera_change:
            print(f"  cam_elev changed {_elev_then} -> {_elev_now} and "
                  f"--yes-camera-change was given: accepting {_source_h}px against "
                  f"the sheet's {_shipped_h:.0f}px "
                  f"({(1 - _source_h / _shipped_h) * 100:.1f}% shorter). A flatter "
                  f"camera genuinely shortens a wide horizontal silhouette.")
        else:
            raise SystemExit(
                f"STOP: {char}'s packed idle is {_shipped_h:.0f}px (native) but its "
                f"render source only yields {_source_h}px — "
                f"{(1 - _source_h / _shipped_h) * 100:.1f}% SHORTER. A repack would "
                f"replace the shipped idle with the one in "
                f"{cfg.get('root') or cfg.get('src')} and re-derive the scale off it. "
                f"If that swap is intended, point the config at the render the sheet "
                f"was built from; if not, this character must not be repacked."
                + (f"\n  The camera DID move ({_elev_then} -> {_elev_now} degrees), which "
                   f"reprojects the silhouette and can genuinely shorten it. If that is "
                   f"all this is, re-run with --yes-camera-change."
                   if _moved else
                   f"\n  The camera did NOT move, so this is not a reprojection: "
                   f"{_elev_then} -> {_elev_now} degrees."))
    if "forced_scale" in cfg:
        scale = cfg["forced_scale"]
        print(f"  forced_scale override: {scale} (computed {computed_scale:.4f} "
              f"NOT used — explicit developer decision, see module docstring)")
        if resize and scale != 1.0:
            raise SystemExit(f"STOP: {char} has forced_scale={scale} but resize=True "
                              f"— forced-scale characters must have resize=False.")
    else:
        scale = computed_scale
        if scale > 1.0:
            raise SystemExit(f"STOP: {char} computed scale {scale:.4f} > 1.0 — "
                              f"would upscale. Refusing.")

    # ---- step 1: shared crop box ----
    (cl, ct, cr, cb), n_scanned = compute_shared_crop_box(cfg)
    crop_w, crop_h = cr - cl, cb - ct
    exp_w, exp_h = EXPECTED_CROP[char]
    dev_w = abs(crop_w - exp_w) / exp_w
    dev_h = abs(crop_h - exp_h) / exp_h
    print(f"shared crop box: ({cl},{ct},{cr},{cb}) = {crop_w}x{crop_h}  "
          f"[{n_scanned} frames scanned]")
    print(f"  vs Phase-2 estimate {exp_w}x{exp_h}: "
          f"dev_w={dev_w*100:.2f}% dev_h={dev_h*100:.2f}%")
    if dev_w > 0.05 or dev_h > 0.05:
        raise SystemExit(f"STOP: {char} crop box deviates >5% from the Phase-2 "
                          f"estimate ({crop_w}x{crop_h} vs {exp_w}x{exp_h}) — "
                          f"reporting, not proceeding.")

    target_w = crop_w if not resize else int(round(crop_w * scale))
    target_h = crop_h if not resize else int(round(crop_h * scale))
    print(f"target frame (post-scale, pre-grid-repack): {target_w}x{target_h} "
          f"(resize={resize}, scale={scale})")

    # ---- step 2: feetOf, per view, from real idle-pose measurement ----
    feet_report = {}
    feet_ratio = {}
    for out_view in cfg["views"]:
        feet_y_native = measure_feet_y(cfg, out_view)
        feet_y_cropped = (feet_y_native - ct) * (scale if resize else 1.0)
        new_feet_ratio = feet_y_cropped / target_h
        # old feetOf() from heroAnims.ts is read by the caller for comparison;
        # here we just report the newly measured value + native px position.
        feet_report[out_view] = {
            "feetY_native": feet_y_native,
            "feetY_target_px": round(feet_y_cropped, 2),
            "new_feet_ratio": round(new_feet_ratio, 4),
        }
        feet_ratio[out_view] = new_feet_ratio
        print(f"  feetOf[{out_view}]: native Y={feet_y_native:.1f} -> "
              f"target-frame Y={feet_y_cropped:.2f}px -> ratio={new_feet_ratio:.4f}")

    # ---- steps 3-8: per (anim, view) processing ----
    manifest_entries = {}
    sway_reports = {}
    anchor_report = {}
    entries = list(list_anim_folders(cfg))

    targets = dict(FRAME_TARGETS)
    targets.update(FRAME_TARGET_OVERRIDES.get(char, {}))
    if char in FRAME_TARGET_OVERRIDES:
        print(f"frame-target overrides for {char}: {FRAME_TARGET_OVERRIDES[char]}")

    def build_frames(out_key, out_anim, out_view, src_dir):
        """crop -> thin -> (idle) sway fix -> resize. Everything up to, but
        NOT including, the cross-animation anchor — that needs every view's
        idle measured first, so it can't happen inside this per-entry step."""
        files = sorted(src_dir.glob("*.png"))
        n_src = len(files)
        n_dst_target = targets.get(out_anim, n_src)
        if n_src <= n_dst_target:
            n_dst, src_idx, reduced = n_src, list(range(n_src)), False
        else:
            n_dst = n_dst_target
            src_idx = [round(i * n_src / n_dst) % n_src for i in range(n_dst)]
            reduced = True

        cropped = [Image.open(files[i]).convert("RGBA").crop((cl, ct, cr, cb))
                   for i in src_idx]

        # idle-only sway removal, at native crop-box resolution (pre-resize)
        if out_anim == "idle":
            alphas = [np.array(c)[:, :, 3] for c in cropped]
            raw, smoothed, applied, target_cx, centroids = sway_shift_for_idle(alphas)
            cropped = [Image.fromarray(np.roll(np.array(c), int(s), axis=1), "RGBA")
                       for c, s in zip(cropped, applied)]
            sway_reports[(out_view, out_key)] = (raw, smoothed, applied)

        # downscale (or not, for memfis)
        if resize:
            final_frames = [c.resize((target_w, target_h), Image.LANCZOS) for c in cropped]
        else:
            final_frames = cropped
        return {"frames": final_frames, "n_src": n_src, "n_dst": n_dst,
                "n_target": n_dst_target, "reduced": reduced}

    # --- pass 1: idle only — it carries the anchor reference ---
    built = {}
    for out_key, out_anim, out_view, src_dir in entries:
        if out_anim != "idle" or not src_dir.is_dir():
            continue
        built[(out_view, out_key)] = build_frames(out_key, out_anim, out_view, src_dir)

    # --- anchor reference (see module docstring for WHY it's shared on a
    #     directional character and per-view otherwise) ---
    idle_cent = {}
    idle_cent_packed = {}
    for (out_view, out_key), b in built.items():
        c = band_centroid(np.array(b["frames"][0])[:, :, 3])
        if c is not None:
            idle_cent[out_view] = c
    is_directional = len(cfg["views"]) > 2
    if is_directional:
        shared_ref = float(np.median(list(idle_cent.values())))
        anchor_ref = {v: shared_ref for v in cfg["views"]}
        print(f"anchor reference: SHARED (directional, {len(cfg['views'])} views) = "
              f"{shared_ref:.2f}px   [per-view idle centroids: "
              + ", ".join(f"{v} {idle_cent[v]:.2f}" for v in sorted(idle_cent)) + "]")
    else:
        anchor_ref = dict(idle_cent)
        print("anchor reference: PER-VIEW (2-view character) = "
              + ", ".join(f"{v} {idle_cent[v]:.2f}" for v in sorted(idle_cent)))

    # --- pass 2: every entry — anchor, then emit ---
    for out_key, out_anim, out_view, src_dir in entries:
        if not src_dir.is_dir():
            print(f"  ! SKIP {char}_{out_view}_{out_key}: source missing ({src_dir})")
            continue
        b = built.get((out_view, out_key)) or build_frames(out_key, out_anim, out_view, src_dir)
        final_frames = b["frames"]
        fw, fh = final_frames[0].size

        # ---- cross-animation anchor (constant shift, zero-fill) ----
        cent = band_centroid(np.array(final_frames[0])[:, :, 3])
        ref = anchor_ref.get(out_view)
        shift, note = 0, ""
        if out_anim in ANCHOR_SKIP_ANIMS:
            note = "skipped (dead)"
        elif cent is None or ref is None:
            note = "skipped (no measurable content)"
        else:
            want = ref - cent
            shift = int(round(want))
            if abs(shift) > ANCHOR_CLIP_PX:
                shift = ANCHOR_CLIP_PX if shift > 0 else -ANCHOR_CLIP_PX
                note = f"CLIPPED from {want:+.1f}"
            ext = content_extent(final_frames)
            if ext is not None:
                lo, hi = ext
                safe = max(-lo, min((fw - 1) - hi, shift))
                if safe != shift:
                    note = (note + "; " if note else "") + f"clamped {shift:+d}->{safe:+d} (frame edge)"
                    shift = safe
            final_frames = shift_frames_h(final_frames, shift)
        anchor_report[(out_view, out_key)] = {
            "centroid": cent, "ref": ref, "shift": shift, "note": note,
        }
        # Where the character ACTUALLY stands in the frame that ships, measured
        # after the anchor shift rather than before it. originX is derived from
        # this. It used to be taken from the pre-anchor centroid, and the
        # comment beside it already claimed "POST-anchor" - harmless only while
        # the views happened to start out aligned. On the 2026-09-08 re-render
        # flena's four views arrived 37px apart (0.41px before), the anchor
        # pass correctly pulled them onto one spot, and the pre-anchor number
        # would have put his nw originX at 0.564 against a real 0.4997 - about
        # 20px of horizontal misplacement in that view.
        if out_anim == "idle":
            c_final = band_centroid(np.array(final_frames[0])[:, :, 3])
            if c_final is not None:
                idle_cent_packed[out_view] = c_final

        grid = grid_for(len(final_frames), fw, fh)
        if grid is None:
            raise SystemExit(f"STOP: {char}_{out_view}_{out_key} has no grid fitting "
                              f"under {MAX_SHEET_PX}px at frame {fw}x{fh}, n={len(final_frames)}. "
                              f"Multiatlas needed — not implemented, flagging.")
        cols, rows = grid
        sheet_w, sheet_h = cols * fw, rows * fh
        if sheet_w > MAX_SHEET_PX or sheet_h > MAX_SHEET_PX:
            raise SystemExit(f"STOP: {char}_{out_view}_{out_key} sheet {sheet_w}x{sheet_h} "
                              f"exceeds {MAX_SHEET_PX}px.")

        sheet = Image.new("RGBA", (sheet_w, sheet_h), (0, 0, 0, 0))
        for idx, frame in enumerate(final_frames):
            col, row = idx % cols, idx // cols
            sheet.paste(frame, (col * fw, row * fh))

        out_name = f"{char}_{out_view}_{out_key}.png"
        out_path = OUT_DIR / out_name
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        backup_existing(out_path)  # packed/ is untracked — this is the only net
        sheet.save(out_path)

        manifest_entries[f"{char}_{out_view}_{out_key}"] = {
            "frameWidth": fw, "frameHeight": fh, "cols": cols, "rows": rows,
            "frames": len(final_frames), "width": sheet_w, "height": sheet_h,
            "srcFrames": b["n_src"], "scale": scale,
            "feetRatio": round(feet_ratio[out_view], 4),
            "charHeightPx": HERO_TARGET_PX, "cropBox": [cl, ct, cr, cb],
            "resized": resize, "reduced": b["reduced"], "anchorShift": shift,
        }
        reduce_note = (f"reduced {b['n_src']}->{b['n_dst']}" if b["reduced"]
                       else f"kept all {b['n_src']} (<= target {b['n_target']})")
        anchor_note = f"anchor {shift:+d}px" + (f" [{note}]" if note else "")
        print(f"  wrote {out_name}: {sheet_w}x{sheet_h} "
              f"({cols}x{rows} grid, {len(final_frames)} frames, frame {fw}x{fh}) "
              f"[{reduce_note}] [{anchor_note}]")
        built.pop((out_view, out_key), None)  # free idle frames once emitted

    # ---- _meta_<char>: the SOURCE OF TRUTH for a later single-animation
    # swap (replaceAnimation below). Without a STORED crop box / scale /
    # anchor reference, replacing one animation would have to RE-derive them
    # from that one animation alone — a different crop box, a different
    # scale, a different reference — and the new animation would land
    # somewhere else than the rest of the character. Storing them makes a
    # one-animation swap reproducible against the exact same geometry the
    # rest of the character was packed with.
    # What ships: the centroid of the idle frame the sheet actually holds.
    idle_centroids = {v: round(c, 4) for v, c in (idle_cent_packed or idle_cent).items()}
    # What was rendered, before the cross-view anchor pulled the views
    # together. Kept because a large spread here is worth seeing even when
    # the anchor absorbs it: the correction is a real pixel shift that eats
    # crop-box margin and can be clamped at the frame edge.
    idle_centroids_pre = {v: round(c, 4) for v, c in idle_cent.items()}
    # originX: WHERE THE CHARACTER STANDS inside its frame, as a fraction of
    # frameWidth. This is the SAME band_centroid the anchor above already uses
    # (bottom ANCHOR_BAND_FRAC of the frame's own alpha bbox, alpha-weighted),
    # just expressed as a fraction and EMITTED so a consumer can read it.
    #
    # WHY IT HAS TO BE EMITTED. The shared crop box is the union over every
    # animation AND every view, so the frame's own centre is wherever the
    # widest-reaching animation put it — a per-character arbitrary point, not
    # the character. A renderer anchoring at 0.5 therefore inherits the
    # extremes of animations that are not playing (measured across the roster:
    # up to 32.8 packed px / 15.3 screen px off, witch_front). The packer
    # always KNEW the right column; it just never wrote it down.
    #
    # Derived, never separately measured: dividing idle_cent by the idle
    # sheet's own frameWidth cannot disagree with the anchor, which is the
    # point — one metric, one source.
    origin_x = {}
    for v, c in (idle_cent_packed or idle_cent).items():
        ent = manifest_entries.get(f"{char}_{v}_idle")
        if ent:
            origin_x[v] = round(c / ent["frameWidth"], 5)
    meta = {
        "anchorReference": (round(shared_ref, 4) if is_directional
                            else {v: round(c, 4) for v, c in idle_cent.items()}),
        "anchorMode": "median_across_views" if is_directional else "per_view",
        "anchorClipPx": ANCHOR_CLIP_PX,
        "anchorBandFrac": ANCHOR_BAND_FRAC,
        "anchorSkipAnims": sorted(ANCHOR_SKIP_ANIMS),
        # measured idle frame-0 centroid per view, POST-anchor — lets the
        # HERO_SHEETS validation test assert the cross-view spread without
        # having to decode a PNG in a jsdom test.
        "idleCentroids": idle_centroids,
        "idleCentroidsPreAnchor": idle_centroids_pre,
        "idleCentroidSpreadPreAnchor": round(
            max(idle_centroids_pre.values()) - min(idle_centroids_pre.values()), 4)
        if idle_centroids_pre else 0.0,
        "idleCentroidSpread": round(max(idle_centroids.values()) - min(idle_centroids.values()), 4)
        if idle_centroids else 0.0,
        "originX": origin_x,
        "cropBox": [cl, ct, cr, cb],
        "scale": scale,
        "resize": resize,
        "charHeightPx": HERO_TARGET_PX,
        # What the frames behind this pack were rendered with. Recorded so the
        # NEXT repack's shipped-idle guard can tell a fill change from a lost
        # animation; None for a render older than render_character.py's stamp.
        "frameFill": rendered_frame_fill(cfg),
        "camElev": rendered_cam_elev(cfg),
        "feetRatio": ({v: round(r, 4) for v, r in feet_ratio.items()}
                      if len(feet_ratio) > 1 else round(next(iter(feet_ratio.values())), 4)),
        "directional": is_directional,
        "views": list(cfg["views"].keys()),
        "frameTargets": targets,
    }

    return {
        "crop_box": (cl, ct, cr, cb, crop_w, crop_h),
        "feet": feet_report,
        "sway": sway_reports,
        "anchor": anchor_report,
        "manifest": manifest_entries,
        "meta": meta,
    }


def replace_animation(char: str, anim: str, src_dir: Path, view: str | None = None,
                      yes_reanchor: bool = False):
    """Swap ONE animation of an already-packed character without repacking
    the whole character — "this take doesn't work, here's a different one".

    Everything geometric comes from the STORED _meta_<char>: crop box, scale
    and anchor reference are READ, never re-derived. That is the whole point:
    re-deriving a crop box from a single animation would give a different box
    than the rest of the character was packed with, and re-deriving the anchor
    reference would move the new animation relative to everything else — the
    exact drift this pipeline exists to prevent.

    Replacing `idle` on a DIRECTIONAL character is refused unless
    --yes-reanchor: idle IS the anchor reference there, so a new idle
    invalidates every other animation's anchor and the whole character has to
    be repacked. Reported, never done silently.
    """
    man_path = OUT_DIR / "manifest.json"
    if not man_path.exists():
        raise SystemExit(f"STOP: no manifest at {man_path} — pack the character first.")
    manifest = json.loads(man_path.read_text())
    meta = manifest.get(f"_meta_{char}")
    if not meta:
        raise SystemExit(
            f"STOP: no _meta_{char} in the manifest. It carries the stored crop box / "
            f"scale / anchor reference this function must NOT re-derive. Run a full "
            f"repack (python tools/repack_sheets.py --char {char}) once to write it.")
    if not src_dir.is_dir():
        raise SystemExit(f"STOP: source dir does not exist: {src_dir}")

    views = [view] if view else list(meta["views"])
    if anim == "idle" and meta.get("directional") and not yes_reanchor:
        raise SystemExit(
            f"STOP: {char} is DIRECTIONAL and `idle` is its anchor reference "
            f"(anchorMode={meta['anchorMode']}, reference={meta['anchorReference']}).\n"
            f"Replacing it invalidates every other animation's anchor — they would all\n"
            f"need re-anchoring to the NEW reference, which this function deliberately\n"
            f"does not do behind your back.\n"
            f"  -> either run a FULL repack:  python tools/repack_sheets.py --char {char}\n"
            f"  -> or, if you have thought about it, re-run with --yes-reanchor (which\n"
            f"     still only writes THIS animation — the rest stays on the OLD reference\n"
            f"     and WILL be misaligned until you do a full repack).")

    cl, ct, cr, cb = meta["cropBox"]
    scale, resize = meta["scale"], meta["resize"]
    targets = meta.get("frameTargets") or FRAME_TARGETS
    n_target = targets.get(anim, 10**9)

    def ref_for(v):
        r = meta["anchorReference"]
        return r if isinstance(r, (int, float)) else r.get(v)

    print(f"\n{'=' * 70}\nreplaceAnimation: {char}/{anim}\n{'=' * 70}")
    print(f"  STORED cropBox={meta['cropBox']} scale={scale} resize={resize}")
    print(f"  STORED anchorReference={meta['anchorReference']} ({meta['anchorMode']})")
    print(f"  source: {src_dir}")

    written = []
    for v in views:
        vdir = src_dir / v if (src_dir / v).is_dir() else src_dir
        files = sorted(vdir.glob("*.png"))
        if not files:
            raise SystemExit(
                f"STOP: no PNGs for view '{v}' in {vdir}.\n"
                f"  --src must point at the ANIMATION's own frame directory (the one\n"
                f"  containing f_0000.png), e.g. <render_out>/<view>/<anim>, or at a\n"
                f"  directory holding one <view>/ subdir per view.")
        n_src = len(files)
        if n_src <= n_target:
            idx, reduced = list(range(n_src)), False
        else:
            idx = [round(i * n_src / n_target) % n_src for i in range(n_target)]
            reduced = True

        frames = [Image.open(files[i]).convert("RGBA").crop((cl, ct, cr, cb)) for i in idx]
        if resize:
            tw = int(round((cr - cl) * scale))
            th = int(round((cb - ct) * scale))
            frames = [f.resize((tw, th), Image.LANCZOS) for f in frames]
        fw, fh = frames[0].size

        # idle sway removal — the full-build path does this and this one did
        # not, which is how deathknight's replaced idle shipped with a 10px
        # slide nobody had corrected. Alignment-based (see
        # align_shifts_for_idle) rather than the build's centroid: a swapped-in
        # take is exactly the case where the character may be carrying a prop
        # the centroid cannot see past. Runs BEFORE the anchor, so the anchor
        # still reads a frame 0 it will not move again.
        if anim == "idle":
            info = {}
            sway = align_shifts_for_idle([np.array(f) for f in frames], info)
            if int(sway.max() - sway.min()) > 0:
                frames, _l, _r = shift_frames_zerofill(frames, sway)
            print(f"  [{v}] idle sway: picked {info['chosen']} "
                  + "  ".join(f"({k} {d['jumpPairs']} jumpy pairs)"
                              for k, d in info["candidates"].items()))

        # anchor onto the STORED reference (never a freshly computed one)
        shift, note = 0, ""
        if anim in ANCHOR_SKIP_ANIMS:
            note = "skipped (dead)"
        else:
            cent = band_centroid(np.array(frames[0])[:, :, 3])
            ref = ref_for(v)
            if cent is None or ref is None:
                note = "skipped (no reference / no content)"
            else:
                shift = int(round(ref - cent))
                if abs(shift) > ANCHOR_CLIP_PX:
                    shift = ANCHOR_CLIP_PX if shift > 0 else -ANCHOR_CLIP_PX
                    note = "CLIPPED"
                ext = content_extent(frames)
                if ext:
                    lo, hi = ext
                    safe = max(-lo, min((fw - 1) - hi, shift))
                    if safe != shift:
                        note = (note + "; " if note else "") + f"clamped ->{safe:+d}"
                        shift = safe
                frames = shift_frames_h(frames, shift)

        # the acceptance gate the caller actually cares about
        final_cent = band_centroid(np.array(frames[0])[:, :, 3])
        ref = ref_for(v)
        if anim not in ANCHOR_SKIP_ANIMS and final_cent is not None and ref is not None:
            dev = abs(final_cent - ref)
            if dev >= 4.0:
                raise SystemExit(
                    f"STOP: {char}_{v}_{anim} still deviates {dev:.2f}px from the stored "
                    f"anchorReference {ref:.2f} after anchoring (limit 4px). Nothing was "
                    f"written. Most likely the new take is framed very differently from "
                    f"the rest of the character and needs a full repack, not a swap.")
            print(f"  [{v}] centroid {final_cent:.2f} vs ref {ref:.2f} -> dev {dev:.2f}px  OK")

        grid = grid_for(len(frames), fw, fh)
        if grid is None:
            raise SystemExit(f"STOP: no grid under {MAX_SHEET_PX}px for {len(frames)} frames at {fw}x{fh}")
        cols, rows = grid
        sheet = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))
        for i, f in enumerate(frames):
            sheet.paste(f, ((i % cols) * fw, (i // cols) * fh))

        out_path = OUT_DIR / f"{char}_{v}_{anim}.png"
        backup_existing(out_path)
        sheet.save(out_path)
        manifest[f"{char}_{v}_{anim}"] = {
            "frameWidth": fw, "frameHeight": fh, "cols": cols, "rows": rows,
            "frames": len(frames), "width": cols * fw, "height": rows * fh,
            "srcFrames": n_src, "scale": scale,
            "feetRatio": (meta["feetRatio"] if isinstance(meta["feetRatio"], (int, float))
                          else meta["feetRatio"].get(v)),
            "charHeightPx": meta["charHeightPx"], "cropBox": meta["cropBox"],
            "resized": resize, "reduced": reduced, "anchorShift": shift,
            "replacedAnimation": True,
        }
        written.append(out_path.name)
        print(f"  wrote {out_path.name}: {cols*fw}x{rows*fh} ({cols}x{rows}, {len(frames)} frames) "
              f"[anchor {shift:+d}px{(' ' + note) if note else ''}]")

    version = write_manifest(manifest, man_path)
    print(f"\nmanifest updated ({len(written)} sheet(s) replaced; every OTHER animation untouched)")
    print(f"cache-bust _version: {version}  (every /sprites/packed/ URL becomes ?v={version})")
    print(f"NEXT: python tools/character.py emit-config {char} --diff")
    print("      and paste the reported differences into web/src/lib/heroAnims.ts "
          "(frames/cols can have changed for this animation).")
    return written


VERSION_KEY = "_version"


def canonical_json(o) -> str:
    """Deterministic serialisation that Python and JavaScript both produce.

    `json.dumps(sort_keys=True)` is NOT enough: it sorts recursively (fine) but
    writes an integral float as `1.0`, where JSON.stringify writes `1` — so the
    two languages would hash the same data differently and the guard test would
    fail for no real reason. This mirrors JSON.stringify exactly: recursively
    sorted keys, no whitespace, and integral floats collapsed to integers.
    Non-integral floats use repr(), which is shortest-round-trip in Python 3.1+
    and in ES2015+ JS, so both emit the same digits.
    """
    if o is None:
        return "null"
    if isinstance(o, bool):
        return "true" if o else "false"
    if isinstance(o, dict):
        return "{" + ",".join(json.dumps(k) + ":" + canonical_json(o[k]) for k in sorted(o)) + "}"
    if isinstance(o, (list, tuple)):
        return "[" + ",".join(canonical_json(x) for x in o) + "]"
    if isinstance(o, int):
        return str(o)
    if isinstance(o, float):
        return str(int(o)) if o.is_integer() and abs(o) < 1e21 else repr(o)
    return json.dumps(o)


def manifest_version(manifest: dict) -> str:
    """sha12 of the manifest CONTENT, excluding `_version` itself.

    Excluding it is what keeps the hash non-circular: writing the value back
    into the object must not change the value. The same recipe is
    reimplemented in web/src/lib/spritePipeline.test.ts, which fails if the two
    ever disagree.

    Consumed by sheetUrl() in heroAnims.ts as `?v=<version>` on every
    /sprites/packed/ URL. One global value, not one per sheet: a repack that
    touches one character re-versions every packed sheet, which costs a few
    redundant re-downloads and buys exactly one number to keep honest.
    """
    body = {k: v for k, v in manifest.items() if k != VERSION_KEY}
    return hashlib.sha256(canonical_json(body).encode("utf-8")).hexdigest()[:12]


SHA_CHUNK = 128 * 1024  # bytes read from each end of a sheet — see sheet_fingerprint


def sheet_fingerprint(path: Path) -> str:
    """Content fingerprint of one packed sheet: sha256(size + head + tail)[:16].

    WHY NOT THE WHOLE FILE: the packed set is 1.1 GB across 172 PNGs. Hashing
    all of it takes ~5s, which is most of the web test suite's own runtime for
    a guard against a rare incident; reading 128 KiB from each end takes 140ms
    (both measured 2026-09-03). The size is mixed in first, so a file that
    differs ONLY in the middle still has to keep the exact same byte length to
    collide — for two different renders of a character that is not a realistic
    accident.

    WHAT IT CATCHES: a PNG on disk that no longer matches the manifest entry
    describing it — commit 9ef196a's deathknight incident, where two different
    renders shared identical dimensions/frame geometry so every existing check
    passed while the actual frames differed.

    WHAT IT DOES NOT CATCH: a sheet replaced AND re-stamped together (that is a
    legitimate repack), or a middle-only difference at an identical byte size.

    Deliberately implemented in BOTH languages (here and in
    spritePipeline.test.ts) rather than shared: the test recomputing it
    independently is what makes the check meaningful, and a cross-language
    disagreement fails that test immediately — the same arrangement
    canonical_json()/manifest_version() already use.
    """
    size = path.stat().st_size
    n = min(SHA_CHUNK, size)
    h = hashlib.sha256()
    h.update(str(size).encode("utf-8"))
    with path.open("rb") as fh:
        head = fh.read(n)
        fh.seek(size - n)
        tail = fh.read(n)
    h.update(head)
    h.update(tail)
    return h.hexdigest()[:16]


def stamp_sheet_hashes(manifest: dict, out_dir: Path) -> int:
    """Refresh every sheet entry's `sha` from the PNG actually on disk.

    Runs inside write_manifest, so EVERY write path (full repack,
    --replace-anim, --stamp-hashes) gets it with no extra call site and the
    stamp can never be computed from anything but the file that shipped.
    """
    stamped = 0
    for key, entry in manifest.items():
        if key.startswith("_") or not isinstance(entry, dict):
            continue
        png = out_dir / f"{key}.png"
        if not png.exists():
            raise SystemExit(f"STOP: manifest entry {key} has no {png} — refusing to stamp a hash for a missing sheet")
        entry["sha"] = sheet_fingerprint(png)
        stamped += 1
        # A MASK SHEET NEEDS ITS OWN STAMP. Its filename never changes, and the
        # cache-bust `_version` is a hash of this manifest - so without a field
        # that moves when the mask's BYTES move, repacking a mask leaves
        # _version identical and every browser that already fetched the old one
        # keeps drawing it. Found the first time a mask was repacked with two
        # extra meshes protected: same name, same dimensions, different picture,
        # and _version came out byte-identical.
        if entry.get("mask"):
            mask_png = out_dir / entry["mask"]
            if not mask_png.exists():
                raise SystemExit(f"STOP: manifest entry {key} names mask {entry['mask']} which is not on disk")
            entry["maskSha"] = sheet_fingerprint(mask_png)
            stamped += 1
    return stamped


def write_manifest(manifest: dict, path: Path) -> str:
    """Stamp `sha` per sheet + `_version` and write.

    The ONLY place the manifest is written."""
    stamp_sheet_hashes(manifest, path.parent)
    version = manifest_version(manifest)
    manifest[VERSION_KEY] = version
    path.write_text(json.dumps(manifest, indent=2))
    return version


def _split_sheet(png: Path, entry: dict) -> list[Image.Image]:
    im = Image.open(png).convert("RGBA")
    fw, fh, cols = entry["frameWidth"], entry["frameHeight"], entry["cols"]
    return [im.crop((c * fw, r * fh, (c + 1) * fw, (r + 1) * fh))
            for r, c in (divmod(i, cols) for i in range(entry["frames"]))]


def _shift_mask_sheet(png: Path, entry: dict, shifts: list[int]) -> None:
    """Shift each frame of a skin-mask sheet by `shifts`, zero (black) fill,
    keeping the sheet's own mode - a mask is RGB on black, not RGBA."""
    im = Image.open(png)
    mode = im.mode
    fw, fh, cols, rows = entry["frameWidth"], entry["frameHeight"], entry["cols"], entry["rows"]
    if im.size != (cols * fw, rows * fh):
        raise SystemExit(f"STOP: {png.name} is {im.size}, not the colour sheet's grid {(cols * fw, rows * fh)}")
    src = np.asarray(im)
    out = np.zeros_like(src)
    for i, s in enumerate(shifts[: entry["frames"]]):
        r, c = divmod(i, cols)
        cell = src[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw]
        dst = out[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw]
        if s == 0:
            dst[:] = cell
        elif s > 0:
            dst[:, s:] = cell[:, :-s]
        else:
            dst[:, :s] = cell[:, -s:]
    backup_existing(png)
    Image.fromarray(out, mode).save(png)


def _repack_sheet(frames: list[Image.Image], entry: dict, png: Path):
    fw, fh, cols, rows = entry["frameWidth"], entry["frameHeight"], entry["cols"], entry["rows"]
    sheet = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        r, c = divmod(i, cols)
        sheet.paste(f, (c * fw, r * fh))
    backup_existing(png)
    sheet.save(png)


# ---------------------------------------------------------------------------
# x_ref: which horizontal reference a character's FRAMES were grounded against
# ---------------------------------------------------------------------------
# render_character.py can pin the grounding on the mesh bbox midpoint (the
# original, and the wrong metric for anyone with a prop), on
# the foot bones, or on a trimmed percentile. Which one was used is a property
# of the FRAMES on disk, not of the config: editing the config does not move a
# single rendered pixel. So the config's value is checked against the record
# render_character.py stamps next to the frames (_render_meta.json), and the
# result is stored in the manifest - a later repack that finds a different
# value STOPs, instead of quietly packing frames made one way against a config
# that now claims another.
CONFIG_DIR = Path(__file__).resolve().parent / "blender" / "configs"

# Which render config(s) produce each character. A character the developer split
# over several .blend files has one per pass, and they must agree.
CHAR_CONFIGS = {
    "flena": ["flena.json"],
    "dagerna": ["dagerna.json"],
    # deathknight renders from three .blend files, one config each: the main
    # export (hit/dead/spell1/spell2 + the scale-reference idle), the file
    # holding the idle that actually ships, and the one holding spell3.
    "deathknight": ["deathKnight.json", "deathKnightIdle.json", "deathKnight3Spell.json"],
    "feekin": ["feekin.json"],
    "gargoyle": ["gargoyle.json"],
    "gravedigger": ["gravedigger.json"],
    "banshee": ["banshee.json"],
    "bonegolem": ["bonegolem.json"],
    "lich": ["lich.json", "lichHit.json", "lichDead.json", "lichSpell1.json", "lichSpell2.json", "lichSpell3.json"],
    "grayet": ["grayet.json"],
    "hanca": ["hanca1.json", "hanca2.json", "hanca3.json"],
    "lena": ["lena.json"],
    "longbo": ["longbo.json", "longbo2.json"],
    "memfis": ["memfis.json"],
    "mesna": ["mesna.json"],
    "mohan": ["mohan.json"],
    "ryass": ["ryass.json"],
    "skeleton": ["skeleton.json"],
    "witch": ["witch.json"],
    "zombie": ["zombie.json"],
    # all (rule 7: its render_out is what remains). Nothing to cross-check.
}

X_REF_DEFAULT = "bbox"


def config_x_ref(char):
    """The x_ref the character's config(s) ASK for. Several passes of one
    character must agree - two passes grounded differently would put the same
    body in two places."""
    seen = {}
    for name in CHAR_CONFIGS.get(char, []):
        path = CONFIG_DIR / name
        if not path.exists():
            continue
        try:
            seen[name] = json.loads(path.read_text(encoding="utf-8")).get(
                "x_ref", X_REF_DEFAULT)
        except (OSError, ValueError) as e:
            raise SystemExit(f"STOP: cannot read {path}: {e}")
    if not seen:
        return None
    values = set(seen.values())
    if len(values) > 1:
        raise SystemExit(
            f"STOP: {char}'s render configs disagree on x_ref: {seen}. Every pass of "
            f"one character has to ground against the same reference.")
    return next(iter(values))


def rendered_x_ref(cfg):
    """What the FRAMES were actually rendered with, read from the
    _render_meta.json render_character.py writes beside them. None for every
    render made before that stamp existed - which is every character on disk
    today, so this is informative, never a blocker on its own."""
    path = Path(cfg["root"]) / "_render_meta.json"
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8")).get("x_ref")
    except (OSError, ValueError):
        return None


def rendered_frame_fill(cfg):
    """The frame_fill the FRAMES on disk were made with, from the same stamp.

    The shipped-idle loss guard needs it because it compares NATIVE pixel
    heights, and the fill is the one thing that changes those without changing
    the animation at all: the camera's ortho scale is REF_HEIGHT / fill, so
    re-rendering the same take at 0.80 instead of 0.88 makes every silhouette
    0.909x as tall in the 1024 frame. That reads exactly like a shorter take
    being swapped in, and the guard would refuse a legitimate fill change
    forever (dagerna, 2026-09-08: 836px shipped vs 731px source, 12.6%
    "SHORTER", same animation). None for a render made before this stamp
    existed, which is what every character on disk was until this round."""
    path = Path(cfg["root"]) / "_render_meta.json"
    if not path.exists():
        return None
    try:
        v = json.loads(path.read_text(encoding="utf-8")).get("frame_fill")
        return float(v) if v else None
    except (OSError, ValueError, TypeError):
        return None


def rendered_cam_elev(cfg):
    """The camera elevation the FRAMES were made with, from the same stamp.

    Unlike frame_fill this cannot be normalised away, because tilting the
    camera does not scale a silhouette, it reprojects it — and by how much
    depends entirely on the shape. Measured over the 2026-09-08 re-render from
    22 to 10 degrees: deathknight's idle grew 17.7% (a two-metre blade held
    upright stops foreshortening), grayet's crop box lost 11.7% of its height
    and mohan's idle lost 5.7% (a wide staff sweep and a wide hair sweep are
    horizontal, so they project SHORTER as the camera flattens). There is no
    ratio to divide out. All this value can do is tell the loss guard that the
    camera moved, so --yes-camera-change is allowed to mean something."""
    path = Path(cfg["root"]) / "_render_meta.json"
    if not path.exists():
        return None
    try:
        v = json.loads(path.read_text(encoding="utf-8")).get("cam_elev")
        return float(v) if v is not None else None
    except (OSError, ValueError, TypeError):
        return None


def resolve_x_ref(char, cfg, stored, allow_change=False):
    """The value to record for this repack, after three things have to agree:
    what the config asks for, what the frames were made with, and what the last
    repack recorded. Any real disagreement is a STOP, because each one means
    the sheets would misrepresent how they were produced."""
    want = config_x_ref(char)
    made = rendered_x_ref(cfg)
    if want is not None and made is not None and want != made:
        raise SystemExit(
            f"STOP: {char}'s config asks for x_ref={want!r} but the frames in "
            f"{cfg['root']} were rendered with {made!r} (per its _render_meta.json). "
            f"Editing the config does not re-ground anything - "
            f"re-render before repacking, or put the config back.")
    effective = made or want or X_REF_DEFAULT
    if stored is not None and stored != effective and not allow_change:
        raise SystemExit(
            f"STOP: {char} was last packed with x_ref={stored!r}, this repack would record "
            f"{effective!r}. If that is deliberate (a re-render against a new reference), "
            f"re-run with --yes-xref-change; if not, the frames on disk are not the ones "
            f"you think they are.")
    return effective


# ---------------------------------------------------------------------------
# idle bob: the VERTICAL counterpart of the sway pass
# ---------------------------------------------------------------------------
# Every metric this file had measured the HORIZONTAL axis only -
# sway_shift_for_idle, align_shifts_for_idle, band_centroid, the
# cross-animation anchor, --measure-idle-sway. A character can be perfectly
# still sideways and still move up and down, and nothing here would have said
# so. This is that missing axis.
#
# WHAT IT IS ALLOWED TO TOUCH, AND WHY THE THRESHOLD MATTERS
# ----------------------------------------------------------
# Vertical position is NOT cosmetic the way horizontal is. A character stands
# on a ground line, feetOf() in the manifest IS that line, and Battle.svelte
# anchors the HP bar off it. So this pass may only remove JITTER - the ground
# line twitching while the body itself is not going anywhere - and must leave
# every legitimate vertical move alone: a crouch, a jump, a stagger, a lunge
# that lifts the feet.
#
# Told apart by two rules, both deliberately conservative:
#
#   1. A PER-TAKE GATE. If the feet line's own peak-to-peak across the whole
#      loop exceeds BOB_LEGIT_PX, this take genuinely moves vertically and is
#      left completely untouched. A jump is not jitter no matter how it is
#      distributed over the loop. Twelve px is roughly 3% of a packed frame's
#      height on this roster - far above the 0-1px every shipped idle actually
#      measures, and far below any real crouch.
#   2. A PER-FRAME CLIP. What survives the gate is still clipped to
#      BOB_CLIP_PX, so one odd frame can never be dragged a long way.
#
# There is deliberately no attempt to be cleverer than that here. The honest
# discriminator is the SKELETON - a crouch moves the hips down while the feet
# stay, a jump moves both, jitter moves neither - and the packer has no bones,
# only PNGs. The body's own vertical centre is the closest image-side proxy and
# it carries the prop problem of the bbox reference (a swinging fringe moves it while
# the body is still), so it is REPORTED as a cross-check and never gets a vote.
# If a character ever needs finer judgement than the gate above, the place to
# fix it is render_character.py's screen_uv() vertical reference, which is where
# this axis is actually established - and which is still on the extremes-based
# metric rule 10c-b describes.
#
# MEDIAN, NOT FRAME 0. The reference is the loop's own median feet line, for two
# independent reasons: on a take that drifts monotonically frame 0 is an extreme
# rather than the middle, and measure_feet_y() already defines feetOf() as the
# MEDIAN of that same line - so stabilising onto the median leaves feetOf()
# exactly where it was, while stabilising onto frame 0 would move the whole idle
# by (frame0 - median) and silently invalidate the HP bar anchor. fix_idle_bob()
# asserts feetOf is unchanged and refuses to write if it is not.
BOB_LEGIT_PX = 12     # feet-line p2p above this = real vertical motion, hands off
BOB_CLIP_PX = 6       # max per-frame correction
BOB_MIN_ROW_PX = 8    # a row needs this many opaque px to count as the feet


def feet_row(alpha: np.ndarray):
    """Lowest row with at least BOB_MIN_ROW_PX opaque pixels - measure_feet_y's
    own rule, so this pass and feetOf() look at the same line. The minimum is
    what stops a hanging strand or a blade tip passing for a foot."""
    rows = np.nonzero((alpha > 0).sum(axis=1) >= BOB_MIN_ROW_PX)[0]
    return int(rows.max()) if len(rows) else None


def mass_row(alpha: np.ndarray):
    """Alpha-weighted vertical centre. Reported only - see the note above on why
    it does not get a vote."""
    ys = np.nonzero(alpha > 0)[0]
    return float(ys.mean()) if len(ys) else None


def bob_plan(feet, clip_px=BOB_CLIP_PX, legit_px=BOB_LEGIT_PX):
    """Per-frame vertical shifts that hold the feet line on the loop's own
    median. Pure and array-only so it can be exercised on synthetic takes
    (`python tools/repack_sheets.py --self-test`).

    feet: per-frame feet row (None allowed for an empty frame).
    Returns (shifts, reference_median, p2p, skipped_reason|None).
    """
    valid = [f for f in feet if f is not None]
    if not valid:
        return np.zeros(len(feet), dtype=int), None, 0.0, "no content"
    ref = float(np.median(valid))
    p2p = float(max(valid) - min(valid))
    if p2p > legit_px:
        return (np.zeros(len(feet), dtype=int), ref, p2p,
                f"feet line moves {p2p:.0f}px p2p (> {legit_px}px) - real vertical "
                f"motion, not jitter")
    shifts = np.array([0 if f is None else int(round(ref - f)) for f in feet], dtype=int)
    return np.clip(shifts, -clip_px, clip_px), ref, p2p, None


def shift_frames_zerofill_v(frames, shifts):
    """Vertical twin of shift_frames_zerofill - zero fill, never a wrap, and
    clamped to the loop's own tightest top/bottom margin so the correction can
    never push the character out of the frame."""
    arrays = [np.array(f) for f in frames]
    top = bottom = None
    for a in arrays:
        ys = np.nonzero(a[:, :, 3] > 0)[0]
        if len(ys) == 0:
            continue
        t, b = int(ys.min()), a.shape[0] - 1 - int(ys.max())
        top = t if top is None else min(top, t)
        bottom = b if bottom is None else min(bottom, b)
    top = 0 if top is None else top
    bottom = 0 if bottom is None else bottom
    out = []
    for a, s in zip(arrays, shifts):
        s = int(np.clip(s, -top, bottom))
        g = np.zeros_like(a)
        if s == 0:
            g = a.copy()
        elif s > 0:
            g[s:, :] = a[:-s, :]
        else:
            g[:s, :] = a[-s:, :]
        out.append(Image.fromarray(g, "RGBA"))
    return out, top, bottom


def measure_idle_bob(chars=None):
    """Per character/view: how far the feet line wanders across the idle loop,
    and whether the body's own centre moves with it. Reads the shipped sheets,
    so it reports what the game plays."""
    manifest = json.loads((OUT_DIR / "manifest.json").read_text())
    names = chars or sorted(k[len("_meta_"):] for k in manifest if k.startswith("_meta_"))
    rows = []
    for char in names:
        meta = manifest.get(f"_meta_{char}")
        if not meta:
            continue
        for view in meta["views"]:
            key = f"{char}_{view}_idle"
            entry, png = manifest.get(key), OUT_DIR / f"{key}.png"
            if not entry or not png.exists():
                continue
            alphas = [np.array(f)[:, :, 3] for f in _split_sheet(png, entry)]
            feet = [feet_row(a) for a in alphas]
            mass = [mass_row(a) for a in alphas]
            _, _ref, p2p, skip = bob_plan(feet)
            fv = [f for f in feet if f is not None]
            mv = [m for m in mass if m is not None]
            rows.append((char, view, p2p,
                         float(max(mv) - min(mv)) if mv else 0.0,
                         float(fv[-1] - fv[0]) if fv else 0.0, skip))
    rows.sort(key=lambda r: -r[2])
    print(f"{'char':<14}{'view':<6}{'feet p2p':>9}{'body p2p':>10}{'drift':>8}  note")
    for char, view, p2p, m, drift, skip in rows:
        note = skip or ("" if p2p <= 1 else "over 1px")
        print(f"{char:<14}{view:<6}{p2p:9.1f}{m:10.1f}{drift:+8.1f}  {note}")
    return rows


def fix_idle_bob(char: str):
    """Hold a character's idle feet line on its own median, on the ALREADY-PACKED
    sheets (same reasoning as fix_idle_sway: no repack, geometry untouched, so
    nothing in heroAnims.ts moves).

    REFUSES to write if the correction would move feetOf(). It cannot, by
    construction - shifting values onto their own median leaves that median where
    it is - but feetOf anchors the HP bar in Battle.svelte, so it is checked
    rather than argued.

    NOTE: like fix_idle_sway, a later FULL repack rebuilds idle from source and
    drops this. main() warns when that is about to happen."""
    man_path = OUT_DIR / "manifest.json"
    manifest = json.loads(man_path.read_text())
    meta = manifest.get(f"_meta_{char}")
    if not meta:
        raise SystemExit(f"STOP: no _meta_{char} in the manifest.")
    report, pending = {}, []
    for view in meta["views"]:
        key = f"{char}_{view}_idle"
        entry, png = manifest.get(key), OUT_DIR / f"{key}.png"
        if not entry or not png.exists():
            print(f"  {view}: no idle sheet, skipped")
            continue
        frames = _split_sheet(png, entry)
        feet_before = [feet_row(np.array(f)[:, :, 3]) for f in frames]
        shifts, _ref, p2p, skip = bob_plan(feet_before)
        if skip:
            print(f"  {view}: left alone - {skip}")
            report[view] = {"skipped": skip, "feetP2pPx": p2p}
            continue
        shifted, top, bottom = shift_frames_zerofill_v(frames, shifts)
        feet_after = [feet_row(np.array(f)[:, :, 3]) for f in shifted]
        fb = [f for f in feet_before if f is not None]
        fa = [f for f in feet_after if f is not None]
        med_before = float(np.median(fb)) if fb else None
        med_after = float(np.median(fa)) if fa else None
        if med_before is not None and med_after is not None and med_before != med_after:
            raise SystemExit(
                f"STOP: {char} {view} - stabilising moved the median feet line "
                f"{med_before} -> {med_after}. feetOf() is measured from exactly that "
                f"line and anchors the HP bar, so this would shift the character in "
                f"game. Nothing was written.")
        b = float(max(fb) - min(fb)) if fb else 0.0
        a = float(max(fa) - min(fa)) if fa else 0.0
        print(f"  {view}: feet p2p {b:.0f}px -> {a:.0f}px  shifts[{shifts.min():+d},"
              f"{shifts.max():+d}] margins T{top}/B{bottom}")
        report[view] = {"beforeP2pPx": b, "afterP2pPx": a,
                        "shiftRange": [int(shifts.min()), int(shifts.max())],
                        "medianFeetRow": med_before}
        pending.append((shifted, entry, png))
    if not pending:
        print("  nothing to write")
        return report
    for shifted, entry, png in pending:
        _repack_sheet(shifted, entry, png)
    meta["idleBobFix"] = report
    version = write_manifest(manifest, man_path)
    print(f"cache-bust _version: {version}")
    return report


def _self_test_bob():
    """Synthetic takes, no PNGs - the same shape of check as x_ref.py's."""
    checks = []

    def eq(name, got, want):
        checks.append((name, got == want, got, want))

    # pure jitter around a flat ground line: removed
    feet = [100, 101, 99, 100, 102, 98, 100, 101, 100, 99] * 2
    sh, ref, _p2p, skip = bob_plan(feet)
    eq("jitter: not skipped", skip, None)
    eq("jitter: reference is the median", ref, 100.0)
    eq("jitter: flattened", [int(f + s) for f, s in zip(feet, sh)], [100] * 20)
    # a jump - 30px of real vertical motion: left completely alone
    feet = [100] * 8 + [90, 80, 70, 80, 90] + [100] * 7
    sh, _ref, _p2p, skip = bob_plan(feet)
    eq("jump: skipped", skip is not None, True)
    eq("jump: nothing shifted", int(np.abs(sh).max()), 0)
    # a crouch just over the gate: also left alone
    feet = [100] * 10 + [105, 110, 113, 110, 105] + [100] * 5
    _sh, _ref, _p2p, skip = bob_plan(feet)
    eq("crouch 13px: skipped", skip is not None, True)
    # ...and one just under it, treated as jitter but clipped
    feet = [100] * 10 + [104, 108, 110, 108, 104] + [100] * 5
    sh, _ref, _p2p, skip = bob_plan(feet)
    eq("10px: not skipped", skip, None)
    eq("10px: clipped to BOB_CLIP_PX", int(np.abs(sh).max()) <= BOB_CLIP_PX, True)
    # monotonic drift: the median is the middle, frame 0 is an extreme
    feet = list(range(100, 110))
    sh, ref, _p2p, _skip = bob_plan(feet)
    eq("drift: median reference", ref, 104.5)
    eq("drift: frame 0 moves", bool(sh[0] != 0), True)
    # the median must survive, or feetOf() would move
    feet = [100, 101, 99, 100, 102, 98, 100, 101, 100, 99]
    sh, _ref, _p2p, _skip = bob_plan(feet)
    eq("median preserved", float(np.median([f + s for f, s in zip(feet, sh)])), 100.0)
    # an empty take is not a crash
    _sh, _ref, _p2p, skip = bob_plan([None, None])
    eq("empty: skipped", skip, "no content")

    bad = [c for c in checks if not c[1]]
    for name, ok, got, want in checks:
        print(f"  {'ok  ' if ok else 'FAIL'} {name:34s} got={got!r} want={want!r}")
    print()
    print(f"{len(checks) - len(bad)}/{len(checks)} passed")
    return 1 if bad else 0


# The 96th percentile rather than the maximum: the point is the body, and one
# outstretched fingertip in one frame should not widen the aura for the whole
# fight.
BODY_WIDTH_PCT = 96


def measure_body_width(char: str, manifest: dict):
    """This character's WIDTH against its standing height, off the packed idles.

    What is left of a bigger measurement. There used to be an eight-band width
    CURVE beside it, and the aura narrowed its column towards the head and the
    feet with it; the shape comes from each frame's own alpha now
    (--pack-aura-shape) and the curve was deleted. This number was not, because
    it is not the same thing: it sets the streaks' PITCH. A cell is the reach
    column over `count` and the column is bodyH * aspect, so this is what makes
    the lines come out the same size on a figure whatever width it is.

    ONE NUMBER PER CHARACTER, not per sheet and not per frame. Measured: a
    figure's centre of mass travels 0.6% of its own height across a whole idle
    (median of 30 takes, worst 2.6%), and the aura is not sensitive to the
    difference. The per-SHEET pair this used to write alongside is gone with
    the curve - nothing read it once the shape stopped coming from it.

    Every idle VIEW is folded in with a max, because one number has to cover
    whichever way the character is facing.
    """
    widest = 0.0
    for key, entry in manifest.items():
        if not isinstance(entry, dict) or not key.startswith(f"{char}_"):
            continue
        if not key.endswith("_idle"):
            continue
        png = OUT_DIR / f"{key}.png"
        if not png.exists():
            continue
        fw, fh, cols = entry["frameWidth"], entry["frameHeight"], entry["cols"]
        n = entry.get("frames") or entry.get("frameCount") or 0
        if not n:
            continue
        im = np.asarray(Image.open(png).convert("RGBA"), dtype=float)[..., 3] / 255.0
        stack = []
        for i in range(n):
            r, c = divmod(i, cols)
            stack.append(im[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw])
        solid = np.max(np.stack(stack), axis=0) > 0.25
        ys, xs = np.nonzero(solid)
        if not len(xs):
            continue
        height = max(int(ys.max()) - int(ys.min()), 1)
        cx = float(xs.mean())
        half = float(np.percentile(np.abs(xs - cx), BODY_WIDTH_PCT))
        widest = max(widest, half / height)
    if widest <= 0:
        return None
    return {"bodyAspect": round(2 * widest, 4)}


def stamp_body_widths(chars=None) -> int:
    """Store each packed character's own body width in its `_meta_` block.

    A backfill, because the roster was packed before this existed; new packs
    get it from pack_char's own meta. Writes nothing else.
    """
    manifest = _current_manifest()
    names = chars or sorted(k[len("_meta_"):] for k in manifest if k.startswith("_meta_"))
    changed = 0
    print(f"{'character':<14}{'aspect':>8}")
    for char in names:
        meta = manifest.get(f"_meta_{char}")
        if meta is None:
            print(f"{char:<14}   no _meta_ block, skipped")
            continue
        got = measure_body_width(char, manifest)
        if not got:
            print(f"{char:<14}   no packed idle, skipped")
            continue
        meta.update(got)
        changed += 1
        print(f"{char:<14}{got['bodyAspect']:>8.3f}")
    if changed:
        write_manifest(manifest, OUT_DIR / "manifest.json")
    print("")
    print(f"{changed} character(s) stamped")
    return 0


def measure_idle_sway(chars=None):
    """Report each idle's residual lower-body translation, in packed px and in
    px/s over TARGET_DURATION idle = 3.0s. Reads the sheets that shipped, so
    it measures what the game plays, not what a build intended."""
    man_path = OUT_DIR / "manifest.json"
    manifest = json.loads(man_path.read_text())
    names = chars or sorted(k[len("_meta_"):] for k in manifest if k.startswith("_meta_"))
    rows = []
    for char in names:
        meta = manifest.get(f"_meta_{char}")
        if not meta:
            continue
        for view in meta["views"]:
            key = f"{char}_{view}_idle"
            entry = manifest.get(key)
            png = OUT_DIR / f"{key}.png"
            if not entry or not png.exists():
                continue
            rgba = [np.array(f) for f in _split_sheet(png, entry)]
            info = {}
            dx = align_shifts_for_idle(rgba, info)
            p2p = int(dx.max() - dx.min())
            rows.append((char, view, p2p, p2p / 3.0, info.get("chosen", "?")))
    rows.sort(key=lambda r: -r[3])
    print(f"{'char':<16}{'view':<6}{'p2p px':>8}{'px/s':>8}  candidate")
    for char, view, p2p, rate, chosen in rows:
        note = "   <-- over 1 px/s" if rate > 1.0 else ""
        print(f"{char:<16}{view:<6}{p2p:8d}{rate:8.2f}  {chosen}{note}")
    return rows


def measure_idle_step(chars=None):
    """Report the biggest jump between two CONSECUTIVE idle frames, per
    character/view, from the sheets that shipped.

    The gap this closes: measure_idle_sway and measure_idle_bob both report a
    p2p over the whole loop, so a take that ends where it began passes no
    matter how it got there. Mohan shipped at 0px sway and 0px bob while his
    torso moved 5px between neighbouring frames — which is what a player sees.
    """
    man_path = OUT_DIR / "manifest.json"
    manifest = json.loads(man_path.read_text())
    names = chars or sorted(k[len("_meta_"):] for k in manifest if k.startswith("_meta_"))
    rows = []
    for char in names:
        meta = manifest.get(f"_meta_{char}")
        if not meta:
            continue
        for view in meta["views"]:
            key = f"{char}_{view}_idle"
            entry = manifest.get(key)
            png = OUT_DIR / f"{key}.png"
            if not entry or not png.exists():
                continue
            rgba = [np.array(f) for f in _split_sheet(png, entry)]
            worst, over = idle_jump_report(rgba)
            # srcFrames is what the take had before thinning. Reported because it
            # NARROWS the cause for free: a flagged view with a LOW ratio samples
            # fine on its own, so something put the jump there. A high one means
            # the take is undersampled — though a correction can add to that, so
            # a high ratio leaves two suspects rather than naming one.
            n = len(rgba)
            src = entry.get("srcFrames") or n
            rows.append((char, view, worst, over, n, src / n if n else 1.0))
    rows.sort(key=lambda r: (-r[3], -r[2]))
    print(f"{'char':<16}{'view':<6}{'max step':>9}{'jumpy pairs':>13}{'frames':>8}{'thinning':>11}")
    for char, view, worst, over, n, ratio in rows:
        flag = f"   <-- {over} pair(s) at {IDLE_JUMP_PX}px+" if over else ""
        print(f"{char:<16}{view:<6}{worst:9d}{over:13d}{n:8d}{ratio:9.2f}:1{flag}")
    return rows


def fix_idle_sway(char: str):
    """Remove residual idle sway from a character's ALREADY-PACKED sheets.

    Operates on the packed sheets rather than re-running a full repack, for
    two reasons: deathknight's idle source frames are gone (it is maintained
    via --replace-anim, whose 219-frame take is not the 120-frame one left in
    its render_out), and a full repack of that character is deliberately
    designed to REFUSE (see EXPECTED_IDLE_MAX_H). Geometry is untouched — same
    frame size, same grid, same crop box — so nothing in heroAnims.ts moves and
    only the sheet's own pixels change.

    NOTE: a later FULL repack of this character rebuilds idle from source and
    drops this correction. main() warns when that is about to happen.
    """
    man_path = OUT_DIR / "manifest.json"
    manifest = json.loads(man_path.read_text())
    meta = manifest.get(f"_meta_{char}")
    if not meta:
        raise SystemExit(f"STOP: no _meta_{char} in the manifest.")
    report = {}
    for view in meta["views"]:
        key = f"{char}_{view}_idle"
        entry = manifest.get(key)
        png = OUT_DIR / f"{key}.png"
        if not entry or not png.exists():
            print(f"  {view}: no idle sheet, skipped")
            continue
        frames = _split_sheet(png, entry)
        info = {}
        before = align_shifts_for_idle([np.array(f) for f in frames], info)
        cand = info["candidates"]
        chosen = info["chosen"]
        summary = "  ".join(f"{k} {v['jumpPairs']}" for k, v in cand.items())
        if chosen == "none":
            # Not a failure and not a no-op to hide: every candidate was
            # measured and none of them beat leaving the sheet alone.
            print(f"  {view}: jumpy pairs -> {summary}   picked NONE, sheet untouched")
            report[view] = {"chosen": "none", "candidates": cand}
            continue
        shifted, left, right = shift_frames_zerofill(frames, before)
        # The skin MASK is the colour sheet's twin, frame for frame: shifting
        # one without the other puts every recoloured part a few px off its
        # own body. It gets the very shifts the colour frames got - clamped
        # as they were, not re-derived from the mask's own (opaque) pixels.
        # Its grid is checked BEFORE the colour sheet is written: a mask left
        # from before a repack (the gargoyle's eye mask, 2026-10-12) used to
        # stop this after the colour sheet was already shifted on disk and
        # before the manifest was stamped - a half-applied correction that the
        # sway and step gates then read as a clean idle.
        mask_png = OUT_DIR / f"{key}{MASK_SUFFIX}.png"
        if mask_png.exists():
            with Image.open(mask_png) as _m:
                _want = (entry["cols"] * entry["frameWidth"], entry["rows"] * entry["frameHeight"])
                if _m.size != _want:
                    raise SystemExit(f"STOP: {mask_png.name} is {_m.size}, not the colour sheet's grid "
                                     f"{_want} - a mask from before a repack? Nothing was written.")
        _repack_sheet(shifted, entry, png)
        if mask_png.exists():
            applied = [int(np.clip(s, -left, right)) for s in before]
            _shift_mask_sheet(mask_png, entry, applied)
            print(f"  {view}: mask {mask_png.name} shifted to match")
        after_worst, after_count = idle_jump_report([np.array(f) for f in shifted])
        print(f"  {view}: jumpy pairs -> {summary}   picked {chosen.upper()}"
              f"  (now {after_count} at worst {after_worst}px)  margins L{left}/R{right}")
        report[view] = {"chosen": chosen, "candidates": cand,
                        "afterJumpPairs": after_count, "afterWorstPx": after_worst,
                        "shiftRange": [int(before.min()), int(before.max())]}
    meta["idleSwayFix"] = report
    version = write_manifest(manifest, man_path)
    print(f"cache-bust _version: {version}")
    return report


# ---------------------------------------------------------------------------
#  DEAD ANCHOR  (--anchor-dead / --measure-dead-anchor)
# ---------------------------------------------------------------------------
#
# Until 2026-10-04 `dead` was the one take the cross-animation anchor skipped
# ("falling sideways is the intent"). But the anchor is ONE constant shift
# measured on the FIRST frame, and a death's first frame is still the
# standing pose - anchoring it moves the whole fall over, it does not flatten
# it. Skipping it left every death where the raw render put it, i.e. off the
# idle by exactly the offset the anchor took out of every other take: longbo's
# hit was shifted -29 px at pack time and his death's first frame stood
# +28.7 px from his idle, so he stepped sideways the instant he died (measured
# on the shipped sheets with band_centroid; heroes up to ~14 px on screen).
# A full repack now anchors `dead` like the rest (ANCHOR_SKIP_ANIMS is empty);
# this pass does the same to sheets already packed, without a repack - a
# repack rebuilds every take of a character from source and would drop every
# correction applied to the packed sheets since (idle sway, idle bob).
def dead_anchor_plan(char: str, manifest: dict) -> dict:
    """Per view: the constant shift that puts the PACKED `dead` take's first
    frame on the reference the pack anchored every other take to - the idle's
    first frame (band_centroid), shared as the median across views on a
    directional character. Clipped to ANCHOR_CLIP_PX and clamped at the frame
    edge exactly as process_character() does. Reads sheets, writes nothing.
    Run again after --anchor-dead, every shift is 0."""
    meta = manifest.get(f"_meta_{char}")
    if not meta:
        raise SystemExit(f"STOP: no _meta_{char} in the manifest.")
    views = meta["views"]
    idle0 = {}
    for v in views:
        e, png = manifest.get(f"{char}_{v}_idle"), OUT_DIR / f"{char}_{v}_idle.png"
        if e and png.exists():
            c = band_centroid(np.array(_split_sheet(png, e)[0])[:, :, 3])
            if c is not None:
                idle0[v] = c
    if len(views) > 2 and idle0:
        shared = float(np.median(list(idle0.values())))
        ref = {v: shared for v in views}
    else:
        ref = idle0
    plan = {}
    for v in views:
        key = f"{char}_{v}_dead"
        e, png = manifest.get(key), OUT_DIR / f"{key}.png"
        if not e or not png.exists() or v not in ref:
            continue
        frames = _split_sheet(png, e)
        cent = band_centroid(np.array(frames[0])[:, :, 3])
        if cent is None:
            continue
        want = ref[v] - cent
        shift, note = int(round(want)), ""
        if abs(shift) > ANCHOR_CLIP_PX:
            shift = ANCHOR_CLIP_PX if shift > 0 else -ANCHOR_CLIP_PX
            note = f"CLIPPED from {want:+.1f}"
        ext = content_extent(frames)
        if ext is not None:
            lo, hi = ext
            safe = max(-lo, min((e["frameWidth"] - 1) - hi, shift))
            if safe != shift:
                note = (note + "; " if note else "") + f"clamped {shift:+d}->{safe:+d} (frame edge)"
                shift = safe
        plan[v] = {"key": key, "centroid": round(cent, 2), "ref": round(ref[v], 2),
                   "want": round(want, 2), "shift": shift, "note": note}
    return plan


def anchor_dead(char: str, write: bool):
    """--measure-dead-anchor (write=False) reports the plan; --anchor-dead
    applies it: the colour sheet and its skin mask shifted by the same
    constant, `anchorShift` raised by it, and the character's aura shapes
    re-baked from the shifted sheets. Frame size, grid and crop box stay."""
    man_path = OUT_DIR / "manifest.json"
    manifest = json.loads(man_path.read_text())
    plan = dead_anchor_plan(char, manifest)
    moved = 0
    for v, p in plan.items():
        print(f"  {char} {v}: dead frame 0 at {p['centroid']:.1f}, idle reference "
              f"{p['ref']:.1f} -> shift {p['shift']:+d}px {p['note']}")
        if not write or p["shift"] == 0:
            continue
        entry, png = manifest[p["key"]], OUT_DIR / f"{p['key']}.png"
        _repack_sheet(shift_frames_h(_split_sheet(png, entry), p["shift"]), entry, png)
        mask_png = OUT_DIR / f"{p['key']}{MASK_SUFFIX}.png"
        if mask_png.exists():
            # the mask is the colour sheet's twin, frame for frame - the very
            # same shift, never one re-derived from its own pixels
            _shift_mask_sheet(mask_png, entry, [p["shift"]] * entry["frames"])
        entry["anchorShift"] = int(entry.get("anchorShift") or 0) + p["shift"]
        moved += 1
    if not write or not moved:
        return plan
    version = write_manifest(manifest, man_path)
    # the aura's shape is read off the colour sheet's alpha - re-bake it from
    # the shifted sheets, then its box
    added = pack_aura_shapes([char])
    manifest = json.loads(man_path.read_text())
    for key, fields in added.items():
        manifest[key].update(fields)
    write_manifest(manifest, man_path)
    stamp_aura_boxes([char])
    version = json.loads(man_path.read_text()).get(VERSION_KEY, version)
    print(f"  {char}: {moved} dead sheet(s) re-anchored; cache-bust _version: {version}")
    return plan


# ---------------------------------------------------------------------------
#  SKIN MASK SHEETS  (--pack-mask)
# ---------------------------------------------------------------------------
#
# A mask sheet is the black-and-white twin of a packed colour sheet: white
# where the designer painted skin in Blender, black everywhere else, one frame
# per colour frame, at the same size in the same grid. The variant shader
# samples it to leave a face and hands their own colour instead of ramping
# them into the element (web/src/lib/combat/rampPipeline.js).
#
# WHY IT IS A SEPARATE PASS AND NOT PART OF process_character(). A full repack
# re-derives the scale, the crop box and the anchor from source and rewrites
# all twelve colour sheets of a character. Adding a mask must not cost that:
# masks arrive one character at a time, months after the colour pack, and the
# risk of rebuilding a shipped sheet to add a file beside it is all downside.
# This pass writes ONLY <char>_<view>_<anim>_mask.png and touches nothing else.
#
# HOW ALIGNMENT IS GUARANTEED. Not by trusting that the two renders match - by
# reproducing the colour pack's geometry and then CHECKING the reproduction
# against the manifest it produced. The pass:
#
#   1. rebuilds the colour frames through the same crop -> thin -> sway ->
#      resize -> anchor path process_character() uses,
#   2. refuses to continue unless the result matches the shipped entry's
#      frame size, frame count, grid and anchorShift,
#   3. applies the very same operations, with the very same numbers, to the
#      mask frames,
#   4. and refuses a mask frame whose own silhouette does not sit on top of
#      the colour frame's.
#
# Step 4 is what makes a mask painted in a COPY of the .blend safe to use
# (a config may set "mask_blend"; see render_character.py). A copy that has
# drifted - a moved rig, a re-export, a different action - produces a
# silhouette that no longer matches, and this stops instead of shipping a mask
# that is quietly a few pixels off the character it is supposed to protect.
#
# The mask renders at half resolution (render_character.py sets
# resolution_percentage=50) and is upscaled back to the colour pass's own pixel
# pitch BEFORE the crop box is applied, rather than halving the crop box.
# Halving would round, and one mask pixel is two colour pixels.
MASK_SUFFIX = "_mask"
# How far the mask's silhouette may sit from the colour frame's, per edge, in
# native render px, before this refuses to pack it. Not zero: the mask pass
# renders at half resolution, so an edge lands within a pixel of where the
# full-resolution pass put it, and an upscale cannot invent the difference
# back. Anything beyond this is not resolution, it is a different rig.
MASK_BBOX_TOL_PX = 4


def _mask_root(cfg: dict) -> Path:
    """Where render_character.py --mask writes: a `_mask` tree beside the
    colour views, with the same <view>/<anim>/ shape under it."""
    return cfg["root"] / "_mask"


def _load_mask_frame(path: Path, size) -> Image.Image:
    """One rendered mask frame, brought back to the colour pass's own pixel
    pitch as RGBA (grey in RGB, silhouette in A).

    NEAREST, not a smooth filter: this runs BEFORE the crop and the LANCZOS
    downscale that follow, and interpolating twice would blur the mask's edge
    twice. The real softening happens once, in the downscale, exactly where
    the colour frames get theirs.
    """
    im = Image.open(path).convert("RGBA")
    return im if im.size == size else im.resize(size, Image.NEAREST)


def _alpha_bbox_or_none(a: np.ndarray):
    ys, xs = np.nonzero(a > 8)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


# How the elemental ramp's WINDOW is measured (see web/src/lib/combat/
# elementRamp.ts). A ramp can only spread a figure along its own lightness
# axis, and a character who stands on a quarter of it comes out one flat tone.
# The slice they actually occupy is a fact about the packed pixels, so it is
# measured here rather than guessed - but it is REPORTED, never written into
# anything the game reads. That is deliberate and the reason is in the variant
# row's own comment: an automatic auto-level would restyle a character the day
# their sheets are re-rendered a shade darker. The number is handed over; a
# person decides whether it becomes a `window`.
#
# Below this much of the axis, a window is worth suggesting. Mesna measured
# 0.03..0.45 - 42% of it - and reads as one flat tone without one; a character
# who covers three quarters of the axis has nothing to gain.
WINDOW_SUGGEST_SPAN = 0.75


def _lstar(rgb: np.ndarray) -> np.ndarray:
    """Perceptual lightness 0..1, the same axis RAMP_GLSL indexes the ramp by."""
    c = rgb.astype(np.float64) / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    Y = lin[..., 0] * 0.2126 + lin[..., 1] * 0.7152 + lin[..., 2] * 0.0722
    f = np.where(Y > 0.008856, np.cbrt(np.maximum(Y, 0.0)), 7.787 * Y + 16.0 / 116.0)
    return np.clip((116.0 * f - 16.0) / 100.0, 0.0, 1.0)


def _window_samples(colour: Image.Image, mask: Image.Image) -> np.ndarray:
    """The L* of every pixel this character's variants may actually recolour:
    drawn, and not skin. Skin is excluded because it is never ramped, so
    including it would measure a range the ramp never sees."""
    c = np.asarray(colour.convert("RGBA"))
    m = np.asarray(mask.convert("RGBA"))
    keep = (c[..., 3] > 8) & (m[..., 0] < 128)
    if not keep.any():
        return np.empty(0)
    return _lstar(c[..., :3][keep])


# The full step-5 byte, which a snapped pixel is rounded up to. 0x80 is what
# tools/blender/README.md tells the developer to paint for "trims", and what
# elementRamp.ts's RAMP_LEVEL_PAINT[5] holds.
SNAP_TO_BYTE = 0x80
# More than half the pixel has to be the prop before it may be snapped. At the
# prop's own silhouette blue comes out as COVERAGE, so a pixel that is half
# prop and half body sits at ~127 and is left alone - snapping it would push
# the recolour onto the body, which is the one thing this must not do.
SNAP_BLUE_MIN = 127
#: How far blue has to stand ABOVE red before it is the marker rather than
#: a resampling artefact. See snap_marked for the measurement behind it.
SNAP_GAP_MIN = 128


def _char_configs(root) -> list:
    """Every Blender config that renders INTO this tree, as (path, json).

    BY `out_dir`, NOT BY NAME. A character is not one config: hanca is
    Hanca1/2/3 and longbo is Longbo1/2, and a name rule would also have to
    cope with `dagerna_hit_trim.json` and with one character's name being
    another's prefix. `out_dir` is the fact that already exists - it is the
    same directory this packer knows as CHARACTERS[char]["root"], because that
    is where the render pass writes and where the packer reads. A config that
    writes into a character's tree IS a config for that character, by
    construction rather than by convention.
    """
    d = REPO_ROOT / "tools" / "blender" / "configs"
    want = Path(root).resolve()
    out = []
    for p in sorted(d.glob("*.json")):
        try:
            j = json.loads(p.read_text(encoding="utf-8"))
        except Exception:                                # not a render config
            continue
        if j.get("superseded"):
            # A dead config still names the tree it used to write into.
            # dagerna_hit_trim.json says "SUPERSEDED - DO NOT RUN" in its
            # comment, which is prose nothing can read; `superseded: true` is
            # the same fact as data, and without it that file makes dagerna
            # look like a character whose configs disagree about mask_snap.
            continue
        od = j.get("out_dir")
        if od and Path(od).resolve() == want:
            out.append((p, j))
    return out


def _snap_threshold(char: str, root=None) -> int:
    """`mask_snap_threshold` out of the character's BLENDER config(s).

    Read from those files rather than from CHARACTERS here, because the render
    pass reads it from there too (render_character.py's MASK_SNAP_THRESHOLD)
    and the two must not be able to disagree: the render decides which pixels
    are marked, this decides which of them are faint enough to round up, and a
    second copy of the number is a second thing to keep in step.

    A CHARACTER SPLIT ACROSS SEVERAL CONFIGS MUST AGREE WITH ITSELF. The
    threshold is a property of the prop's mesh density and how many pixels it
    occupies, which is the same across every animation of one character - so
    two different numbers do not mean two settings, they mean somebody edited
    one file and forgot the others, and the animations would be packed into one
    character's sheets with different rules. That is a STOP, not a choice.
    """
    if root is None:
        root = CHARACTERS.get(char, {}).get("root")
    if root is None:
        return 0
    cfgs = _char_configs(root)
    with_snap = [(p, j) for p, j in cfgs if j.get("mask_snap")]
    if not with_snap:
        return 0
    if len(with_snap) != len(cfgs):
        without = sorted(p.name for p, j in cfgs if not j.get("mask_snap"))
        raise SystemExit(
            f"STOP: {char}'s configs disagree about mask_snap. "
            + ", ".join(sorted(p.name for p, _ in with_snap)) + " declare it; "
            + ", ".join(without) + " do not. Those animations would be packed "
            f"into one character's sheets under different rules. Put mask_snap "
            f"in all of them or none - or mark a dead one `\"superseded\": true`.")
    values = {p.name: int(j.get("mask_snap_threshold") or 0) for p, j in with_snap}
    if len(set(values.values())) > 1:
        raise SystemExit(
            f"STOP: {char}'s configs give different mask_snap_threshold values: "
            + ", ".join(f"{k} -> {v}" for k, v in sorted(values.items()))
            + ". The threshold is the noise floor of ONE prop on ONE character, so "
              "these cannot all be right.")
    return next(iter(values.values()))


#: An island of a plateau step has to reach this share of that step's LARGEST
#: island on the frame to be kept. The gap it sits in is not close: on longbo's
#: front idle frame the hair is 496 pixels and the four strays are 14, 8, 5 and
#: 5, so anything from 3% to 40% picks the same six; 5% is the middle of that
#: and is stated once rather than typed into the caller.
PLATEAU_ISLAND_MIN = 0.05

#: Blue at or above this is the prop covering the pixel WHOLE. Below it the
#: pixel is part prop and part whatever lies behind it, which is the only case
#: `mask_snap_partial` acts on. 250 rather than 255 because a rendered edge is
#: never exactly full: measured on memfis's front idle frame, the shield's own
#: stone sits at 254-255 and the pixels showing his trim through a gap in the
#: filigree at 211-249.
SNAP_BLUE_FULL = 250


def _plateau_steps(char: str, root=None) -> set:
    """`mask_step_plateau` out of the character's BLENDER config(s).

    THE PROBLEM IT SOLVES. A step reaches the packed sheet through an
    antialiased edge, and `rampStepOf` rounds that edge to whichever step it
    passes closest to - so the fade from a step-5 trim down to unpainted is
    read as a thread of step 4, then 3, then 2, then 1. At level 5 nobody sees
    it, because every one of those is open anyway. At LEVEL 1 it is a hairline
    of hair colour tracing every trim on the costume, and no amount of painting
    fixes it: the rings are not paint, they are the resampler.

    WHAT IT DOES, for the steps a config names and no others: a pixel keeps the
    step only where the step is a PLATEAU - it survives one 4-neighbour erosion,
    or a single dilation of what did - and then only if its island reaches
    PLATEAU_ISLAND_MIN of the largest island of that step on the frame. A solid
    region loses its rim to the erosion and gets it back from the dilation; a
    one- or two-pixel ring erodes to nothing; a stray blob of a dozen pixels
    fails the island test. Everything else about the pixel is untouched.

    DEFAULT IS OFF AND THE DEFAULT IS THE POINT. A character whose config does
    not name this key packs byte for byte as it did, which is what lets one
    character opt in without a roster-wide re-pack.

    Declared per character, in every config that character has, for the same
    reason `mask_snap` is: the animations go into one character's sheets and
    two different answers would pack them under two different rules.
    """
    if root is None:
        root = CHARACTERS.get(char, {}).get("root")
    if root is None:
        return set()
    cfgs = _char_configs(root)
    named = [(p, j) for p, j in cfgs if j.get("mask_step_plateau")]
    if not named:
        return set()
    if len(named) != len(cfgs):
        without = sorted(p.name for p, j in cfgs if not j.get("mask_step_plateau"))
        raise SystemExit(
            f"STOP: {char}'s configs disagree about mask_step_plateau. "
            + ", ".join(sorted(p.name for p, _ in named)) + " declare it; "
            + ", ".join(without) + " do not. Those animations would be packed "
            f"into one character's sheets under different rules.")
    values = {p.name: tuple(sorted(int(s) for s in j["mask_step_plateau"])) for p, j in named}
    if len(set(values.values())) > 1:
        raise SystemExit(
            f"STOP: {char}'s configs name different mask_step_plateau steps: "
            + ", ".join(f"{k} -> {list(v)}" for k, v in sorted(values.items())) + ".")
    steps = set(next(iter(values.values())))
    bad = sorted(s for s in steps if s not in (1, 2, 3, 4, 5))
    if bad:
        raise SystemExit(
            f"STOP: {char}'s mask_step_plateau names step(s) {bad}. Only 1-5 are "
            f"ever painted; 6 is what an unpainted pixel already is.")
    return steps


def _snap_partial(char: str, root=None) -> str:
    """`mask_snap_partial` out of the character's BLENDER config(s).

    THE GAP IT IS ABOUT. `mask_snap` marks a prop in blue and the packer
    promotes the pixels whose green is ABOVE the character's measured noise
    floor. Nothing looks at the ones BELOW it, and they are not all noise: a
    pixel that is part prop and part something else carries a fraction of
    whatever is behind it, and a fraction of a high step is a low one -
    `rampStepOf` reads 25% of step 5 as step 1. Measured on memfis: a 4x4 dot of
    hair colour on the face of his shield, which is his own step-5 trim seen
    through a gap in the shield's filigree. Three renders with one paint layer
    blanked each settled which: not the shield's paint, not the weapon's, and
    gone the moment the BODY's step 5 was blanked.

    ONLY WHERE THE PROP'S COVERAGE IS PARTIAL. On a pixel the prop covers
    whole, a low step is the prop's OWN paint - memfis's shield stone is byte 26
    against a threshold of 115 - and dropping that erases the thing the paint is
    for. Dropping the whole band was measured and takes the stone with it.

    IT IS NOT FREE, and the cost is on thin props: a sword blade is narrow
    enough to be almost all partial coverage, so memfis's loses the element
    along its edge. 7921 pixels move across his sixteen renders, 0.25-0.35% of
    the figure each. The designer looked at it and chose it over the dot.

    Absent is off, which is what every character packs as today.
    """
    if root is None:
        root = CHARACTERS.get(char, {}).get("root")
    if root is None:
        return ""
    named = [(p, j) for p, j in _char_configs(root) if j.get("mask_snap_partial")]
    if not named:
        return ""
    values = {p.name: j["mask_snap_partial"] for p, j in named}
    if len(set(values.values())) > 1:
        raise SystemExit(f"STOP: {char}'s configs give different mask_snap_partial values: "
                         + ", ".join(f"{k} -> {v}" for k, v in sorted(values.items()))
                         + ". The animations would be packed under different rules.")
    v = next(iter(values.values()))
    if v != "drop":
        raise SystemExit(f"STOP: {char}'s mask_snap_partial is {v!r}. The only value is "
                         f'"drop". Promoting instead was measured and is worse: it turns the '
                         f"stray pixels into a WHOLE step rather than none, and takes the "
                         f"prop's own low-step paint up with them.")
    return v


def _shift(a: np.ndarray, dy: int, dx: int) -> np.ndarray:
    """`a` moved by one pixel, with the edge falling off rather than wrapping."""
    o = np.zeros_like(a)
    o[max(0, dy):a.shape[0] + min(0, dy), max(0, dx):a.shape[1] + min(0, dx)] = \
        a[max(0, -dy):a.shape[0] - max(0, dy), max(0, -dx):a.shape[1] - max(0, dx)]
    return o


def _keep_plateau(step: np.ndarray, want: set) -> tuple:
    """Erase the named steps where they are a ring or a stray, not a part.

    Returns the new step channel and how many pixels it dropped. See
    `_plateau_steps` for what "plateau" means here and why.
    """
    if not want:
        return step, 0
    out, dropped = step.copy(), 0
    for s in sorted(want):
        # THE SAME BYTES THE SHADER CALLS THIS STEP, not a band around its own
        # value. rampStepOf is `floor(g * 10 + 0.5)` above `g > 0.05`, so step 1
        # is bytes 13..38 - and 13, the very first one, is exactly where the
        # antialiased tail of a fade lands. A band of +-12 around 26 starts at
        # 14 and leaves that tail behind: measured on longbo, it left 25 and 46
        # single-pixel islands on his two idle frames, which is the artefact
        # this exists to remove.
        lo = max(13, -(-255 * (2 * s - 1) // 20))
        hi = 255 * (2 * s + 1) // 20
        sel = (step >= lo) & (step <= hi)
        if not sel.any():
            continue
        core = sel.copy()
        for d in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            core &= _shift(sel, *d)
        grown = core.copy()
        for d in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            grown |= _shift(core, *d)
        keep = sel & grown
        if keep.any():
            lab, n = _label(keep)
            if n:
                sizes = np.bincount(lab.ravel())[1:]
                big = sizes.max()
                small = {i + 1 for i, v in enumerate(sizes) if v < big * PLATEAU_ISLAND_MIN}
                if small:
                    keep &= ~np.isin(lab, list(small))
        drop = sel & ~keep
        dropped += int(drop.sum())
        out = np.where(drop, 0, out).astype(np.uint8)
    return out, dropped


def _label(mask: np.ndarray) -> tuple:
    """8-connected labelling, so a diagonal thread counts as one island."""
    lab = np.zeros(mask.shape, dtype=np.int32)
    cur = 0
    from collections import deque
    for y, x in zip(*np.nonzero(mask)):
        if lab[y, x]:
            continue
        cur += 1
        q = deque([(y, x)])
        lab[y, x] = cur
        while q:
            cy, cx = q.popleft()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < mask.shape[0] and 0 <= nx < mask.shape[1] \
                            and mask[ny, nx] and not lab[ny, nx]:
                        lab[ny, nx] = cur
                        q.append((ny, nx))
    return lab, cur


def snap_marked(a: np.ndarray) -> np.ndarray:
    """Which pixels of a mask FRAME carry the mask_snap marker.

    Three different things put blue into a mask frame and only one of them is
    this one, so "is there blue?" is not the question:

      - the OLD mask material emitted `skin` alone, so blue is a copy of red -
        lena, grayet and memfis still have trees like that
      - a mesh in `mask_protect` renders flat white, so blue is 255 AND red is
        255
      - `mask_snap` marks a prop in blue while its skin stays 0

    So the marker is "blue says prop AND red says not skin", which is the same
    pair the promotion two functions down is built on. Measured over 12 idle
    frames each: lena 0 px, grayet 0 px, memfis 0 px, hanca-with-mask_protect
    0 px, dagerna-with-mask_snap 473 px. The naive `blue > 127` reports 8852 px
    on lena and would be useless.

    AND THE TWO SIDES OF 127 ARE NOT ENOUGH ON THEIR OWN. A frame is LANCZOS
    resized before this sees it, and Pillow resamples R, G, B and A
    independently on an unassociated-alpha image - so the RGB of a fully
    transparent pixel leaks into its neighbours, and a white `mask_protect`
    prop's edge lands on pixels that straddle the boundary by a couple of
    units. Mohan, whose config has no `mask_snap` at all, produced exactly ONE
    such pixel on each of 27 frames and the check stopped the pack outright.
    The discriminator is the SEPARATION, which is what the marker physically
    is: the snap material writes blue 1.0 while skin stays 0, so a real marked
    pixel is blue 255 against red 0. Measured over 12 idle frames: longbo 393
    px per frame at a mean blue-red gap of 240.9, hanca 137 px at 247.3,
    mohan's leak 0-1 px at 3.0. SNAP_GAP_MIN sits at 128 - eight times the
    artefact and half the real signal, with two orders of magnitude of pixel
    count between them as well.
    """
    return ((a[:, :, 2] > SNAP_BLUE_MIN) & (a[:, :, 0] < SNAP_BLUE_MIN)
            & (a[:, :, 2].astype(int) - a[:, :, 0].astype(int) > SNAP_GAP_MIN)
            & (a[:, :, 3] > 0))


def pack_masks(char: str, cfg: dict):
    """Write the mask sheets for every animation of `char` that has rendered
    mask frames. Returns {sheet key: mask filename} for the manifest."""
    print("\n" + "=" * 70 + f"\n{char} - skin mask sheets\n" + "=" * 70)
    manifest = _current_manifest()
    meta = manifest.get(f"_meta_{char}")
    if not meta:
        raise SystemExit(
            f"STOP: {char} has no _meta_{char} in the manifest. The mask pass "
            f"reproduces the COLOUR pack's geometry; there is nothing to "
            f"reproduce until the character has been packed.")

    mroot = _mask_root(cfg)
    if not mroot.is_dir():
        raise SystemExit(
            f"STOP: no mask frames at {mroot}. Render them first:\n"
            f"    blender -b -P tools/blender/render_character.py -- "
            f"tools/blender/configs/{char}.json --mask")

    cl, ct, cr, cb = meta["cropBox"]
    scale, resize = meta["scale"], meta["resize"]
    target_w = (cr - cl) if not resize else int(round((cr - cl) * scale))
    target_h = (cb - ct) if not resize else int(round((cb - ct) * scale))
    anchor_ref = meta["anchorReference"]
    targets = dict(FRAME_TARGETS)
    targets.update(FRAME_TARGET_OVERRIDES.get(char, {}))

    # Resolved ONCE, above the loop, so a character whose configs disagree
    # stops before the first sheet is written rather than half way through.
    snap_at = _snap_threshold(char, cfg.get("root"))
    plateau = _plateau_steps(char, cfg.get("root"))
    snap_partial = _snap_partial(char, cfg.get("root"))

    added, skipped = {}, []
    win_samples: list[np.ndarray] = []
    for out_key, out_anim, out_view, colour_dir in list_anim_folders(cfg):
        mask_dir = mroot / colour_dir.relative_to(cfg["root"])
        if not mask_dir.is_dir() or not any(mask_dir.glob("*.png")):
            skipped.append(f"{out_view}/{out_key}")
            continue
        entry = manifest.get(f"{char}_{out_view}_{out_key}")
        if entry is None:
            raise SystemExit(
                f"STOP: mask frames exist for {char}_{out_view}_{out_key} but the "
                f"colour sheet does not. Pack the colour first.")

        colour_files = sorted(colour_dir.glob("*.png"))
        mask_files = sorted(mask_dir.glob("*.png"))
        if len(colour_files) != len(mask_files):
            raise SystemExit(
                f"STOP: {char}_{out_view}_{out_key} has {len(colour_files)} colour "
                f"frames but {len(mask_files)} mask frames. The two passes ran the "
                f"same job loop, so a different count means they rendered different "
                f"takes - the mask cannot be trusted to line up.")

        # --- the same frame selection the colour pack made ---
        n_src = len(colour_files)
        n_target = targets.get(out_anim, n_src)
        if n_src <= n_target:
            src_idx = list(range(n_src))
        else:
            src_idx = [round(i * n_src / n_target) % n_src for i in range(n_target)]

        native = Image.open(colour_files[0]).size
        colour = [Image.open(colour_files[i]).convert("RGBA").crop((cl, ct, cr, cb))
                  for i in src_idx]
        mask = [_load_mask_frame(mask_files[i], native).crop((cl, ct, cr, cb))
                for i in src_idx]

        # --- silhouette check, at native crop-box resolution ---
        # Done here rather than on the packed frame: this is the last point at
        # which the two are raw renders of the same pose, before a resize or a
        # shift could hide a difference.
        worst, worst_i = 0, -1
        for i, (c, m) in enumerate(zip(colour, mask)):
            cbx = _alpha_bbox_or_none(np.array(c)[:, :, 3])
            mbx = _alpha_bbox_or_none(np.array(m)[:, :, 3])
            if cbx is None or mbx is None:
                continue
            d = max(abs(x - y) for x, y in zip(cbx, mbx))
            if d > worst:
                worst, worst_i = d, i
        if worst > MASK_BBOX_TOL_PX:
            raise SystemExit(
                f"STOP: {char}_{out_view}_{out_key} mask silhouette is up to {worst}px "
                f"off the colour frame's (frame {worst_i}, tolerance "
                f"{MASK_BBOX_TOL_PX}px). The two renders are not of the same rig at "
                f"the same camera - check `mask_blend` in the character's config.")

        # --- the same idle sway roll ---
        if out_anim == "idle":
            alphas = [np.array(c)[:, :, 3] for c in colour]
            _, _, applied, _, _ = sway_shift_for_idle(alphas)
            def roll(ims):
                return [Image.fromarray(np.roll(np.array(im), int(s), axis=1), "RGBA")
                        for im, s in zip(ims, applied)]
            colour, mask = roll(colour), roll(mask)

        # THE RENDER'S OWN PIXELS, kept for the marker check below. The roll
        # above is a translation and changes no value; the downscale after it
        # is a resampling, and a resampling neither preserves a marker nor
        # refuses to invent one. The check is about what the RENDER wrote.
        mask_rendered = mask

        # --- the same downscale ---
        if resize:
            colour = [c.resize((target_w, target_h), Image.LANCZOS) for c in colour]
            mask = [m.resize((target_w, target_h), Image.LANCZOS) for m in mask]

        # One sample per animation is enough for a percentile over ~17k pixels,
        # and taking every frame would hold the whole character in memory.
        win_samples.append(_window_samples(colour[0], mask[0]))

        # --- the same anchor shift ---
        ref = anchor_ref.get(out_view) if isinstance(anchor_ref, dict) else anchor_ref
        cent = band_centroid(np.array(colour[0])[:, :, 3])
        shift = 0
        if out_anim not in ANCHOR_SKIP_ANIMS and cent is not None and ref is not None:
            shift = int(round(ref - cent))
            shift = max(-ANCHOR_CLIP_PX, min(ANCHOR_CLIP_PX, shift))
            ext = content_extent(colour)
            if ext is not None:
                lo, hi = ext
                shift = max(-lo, min((target_w - 1) - hi, shift))
            colour, mask = shift_frames_h(colour, shift), shift_frames_h(mask, shift)

        # --- does the reproduction match what shipped? ---
        # The whole pass rests on this. If any of these disagree, the mask would
        # be laid out against a sheet that was built differently, and no amount
        # of care further down would put it back on the character.
        got = {"frameWidth": colour[0].size[0], "frameHeight": colour[0].size[1],
               "frames": len(colour), "anchorShift": shift}
        bad = {k: (v, entry.get(k)) for k, v in got.items() if entry.get(k) != v}
        if bad:
            raise SystemExit(
                f"STOP: {char}_{out_view}_{out_key} - reproducing the colour pack's "
                f"geometry did not reproduce the shipped sheet: "
                + ", ".join(f"{k} {a} vs manifest {b}" for k, (a, b) in bad.items())
                + ". The mask would not line up. Repack the colour sheet, or find "
                  "what changed under it.")

        cols, rows = entry["cols"], entry["rows"]
        fw, fh = got["frameWidth"], got["frameHeight"]
        # RGB, not "L". The mask pass renders TWO painted attributes now, one
        # per channel (render_character.py's _mask_material): RED is `skin`,
        # "do not recolour", and GREEN is `elem_step`, WHICH STEP of the
        # elemental recolour a part belongs to. A greyscale sheet keeps only
        # the first, so a painted step never reached the shader - it read green
        # off a single-channel PNG, where green IS red, and every skin pixel
        # looked like step 10 while every other pixel looked like step 6.
        #
        # RED IS BYTE-FOR-BYTE WHAT IT WAS: same channel, same silhouette
        # multiply, same rounding. A character with no step paint renders green
        # 0 everywhere, which the shader already reads as the LAST step - so
        # every existing character comes out of this exactly as before.
        # THE RENDER MARKED A PROP AND NOTHING HERE WOULD USE IT.
        # `mask_snap` in the render config paints a prop into blue; without a
        # threshold the promotion below never runs, blue is dropped with the
        # rest of the channel, and the sheet ships with the prop's ornament
        # arriving as an interpolation nobody's step gate opens for. That is
        # exactly what would have happened to hanca and longbo, whose configs
        # are Hanca1/2/3 and Longbo1/2 and so were never found by a lookup for
        # `<char>.json`. It is checked BEFORE the sheet is assembled, so the
        # run stops with nothing written.
        # ON THE RENDERED FRAMES, NOT THE RESIZED ONES, and it fails BOTH ways
        # round otherwise.
        #
        # INVENTED. Mohan's config has no `mask_snap` at all and this stopped
        # his pack anyway: his mask frames hold no pixel with blue above red
        # ANYWHERE, at any alpha, and the LANCZOS pass produced exactly one per
        # frame on 27 of 1734 - red at 117-126 against blue at 128-132 where
        # the two straddle the boundary, and (0, 255, 255) on a single alpha-1
        # pixel at the silhouette's edge. It does not reduce: cropping the
        # frame around that pixel and resizing the crop produces nothing, so
        # the artefact belongs to the resize's phase across the whole image.
        #
        # AND LOST. A marker one pixel wide is a quarter of a pixel at half the
        # size and lands under SNAP_BLUE_MIN, so the same resize can take a
        # real one away - which is the direction that matters, because it is
        # the silence this check was built to end. That one IS reproducible,
        # and `--marker diluted` in tools/pack_masks_selftest.py is it.
        if not snap_at:
            marked = [i for i, m in enumerate(mask_rendered) if snap_marked(np.array(m)).any()]
            if marked:
                raise SystemExit(
                    f"STOP: {mask_dir} carries the mask_snap marker on {len(marked)} of "
                    f"{len(mask)} frames, and no threshold was resolved for '{char}'. "
                    f"The render pass was told to mark a prop (mask_snap) but the "
                    f"packer has nothing to snap it with, so the ornament would be packed "
                    f"as a gradient and the marker thrown away. "
                    f"Either no config writing into {cfg.get('root')} declares "
                    f"`mask_snap`, or the one that does has `mask_snap_threshold` missing "
                    f"or 0. Measure it (tools/blender/README.md 2c) and put the same value "
                    f"in every config for this character.")

        sheet = Image.new("RGB", (cols * fw, rows * fh), (0, 0, 0))
        snapped = 0
        plateaued = 0
        partialled = 0
        for idx, m in enumerate(mask):
            # Both channels are multiplied by the silhouette: a rendered edge
            # pixel can be half-covered, and a mask that leaked past the
            # character would protect background that is about to be blended
            # into it.
            a = np.array(m)
            alpha = a[:, :, 3].astype(np.uint16)
            skin = (a[:, :, 0].astype(np.uint16) * alpha // 255).astype(np.uint8)
            step = (a[:, :, 1].astype(np.uint16) * alpha // 255).astype(np.uint8)
            # SNAP. Blue marks a prop the render pass was told to mark
            # (mask_snap); a painted line on it can be too fine to survive the
            # downscale, arriving as a faint green nobody's step gate will ever
            # open for. Where the pixel is mostly prop AND carries a trace of
            # paint above the character's measured noise, it is rounded up to a
            # whole step and un-skinned so the recolour can reach it.
            #
            # Blue never leaves this loop: the packed sheet keeps the
            # two-channel contract, and packMasks' "blue stays empty" goes on
            # holding without being touched.
            # PLATEAU, before the snap and for a reason: the snap PROMOTES a
            # prop's faint paint to a whole step, and a promoted pixel is a
            # part by decision rather than by shape. Running this after it
            # would erase what the snap just decided to keep.
            if plateau:
                step, _dropped = _keep_plateau(step, plateau)
                plateaued += _dropped
            if snap_at:
                blue = (a[:, :, 2].astype(np.uint16) * alpha // 255).astype(np.uint8)
                # BELOW the threshold and only where the prop does not cover the
                # pixel whole: a fraction of something behind it, not noise and
                # not the prop's own paint. See `_snap_partial`.
                if snap_partial:
                    part = ((blue > SNAP_BLUE_MIN) & (blue < SNAP_BLUE_FULL)
                            & (step >= 13) & (step <= snap_at))
                    step = np.where(part, 0, step).astype(np.uint8)
                    partialled += int(part.sum())
                promote = (blue > SNAP_BLUE_MIN) & (step > snap_at)
                step = np.where(promote, SNAP_TO_BYTE, step).astype(np.uint8)
                skin = np.where(promote, 0, skin).astype(np.uint8)
                snapped += int(promote.sum())
            rgb = np.dstack([skin, step, np.zeros_like(skin)])
            sheet.paste(Image.fromarray(rgb, "RGB"), ((idx % cols) * fw, (idx // cols) * fh))

        name = f"{char}_{out_view}_{out_key}{MASK_SUFFIX}.png"
        out_path = OUT_DIR / name
        backup_existing(out_path)
        sheet.save(out_path, optimize=True)
        # "painted" has always meant the SKIN coverage, so it stays on red.
        painted = float(np.count_nonzero(np.array(sheet)[:, :, 0] > 127)) / (cols * fw * rows * fh)
        added[f"{char}_{out_view}_{out_key}"] = name
        print(f"  wrote {name}: {cols * fw}x{rows * fh} "
              f"({len(mask)} frames, frame {fw}x{fh}, "
              f"{out_path.stat().st_size / 1024:.0f} KB, "
              f"{painted * 100:.1f}% of the sheet painted, "
              f"silhouette max {worst}px off) [anchor {shift:+d}px]"
              + (f" [snapped {snapped} px at green>{snap_at}]" if snap_at else "")
              + (f" [plateau {sorted(plateau)}: {plateaued} px dropped]" if plateau else "")
              + (f" [snap partial: {partialled} px dropped]" if snap_partial else ""))

    if skipped:
        print(f"  no mask frames, left alone: {', '.join(skipped)}")
    if not added:
        raise SystemExit(f"STOP: {char} has a _mask tree but no animation in it "
                         f"produced a sheet - nothing was written.")

    samples = [w for w in win_samples if w.size]
    if samples:
        allL = np.concatenate(samples)
        lo, hi = float(np.percentile(allL, 2)), float(np.percentile(allL, 98))
        print()
        print(f"  MEASURED ramp window: L* p2 {lo:.2f}  p50 "
              f"{float(np.median(allL)):.2f}  p98 {hi:.2f}  "
              f"over {allL.size} recolourable pixels")
        if hi - lo < WINDOW_SUGGEST_SPAN:
            print(f"  -> suggested `window: [{lo:.2f}, {hi:.2f}]` on {char}'s variant "
                  f"rows: they stand on {100 * (hi - lo):.0f}% of the lightness axis, "
                  f"so the default (0, 1) spends most of the ramp on tones they never "
                  f"reach. Paste it in - nothing here applies it, on purpose.")
        else:
            print("  -> no `window` needed; they already travel the axis.")

    return added


# ---------------------------------------------------------------------------
#  AURA SHAPE SHEETS  (--pack-aura-shape)
# ---------------------------------------------------------------------------
#
# NOT THE SKIN MASK, and never called one. In this repo "mask" on its own
# always means the painted skin mask above (MASK_SUFFIX) - white where a face
# or a hand must keep its own colour through the element recolour. This is a
# different thing with a different job: the SHAPE OF THE AURA, one soft field
# per frame, telling the aura shader how far past the silhouette its streaks
# may reach. Both are sampled by the same fragment shader, so they do not get
# to share a word: this one is the "aura shape" everywhere, file to uniform.
#
# WHERE THE SHAPE COMES FROM. The packed colour sheet's own alpha, and nothing
# else:
#
#     alpha -> dilate AURA_SHAPE_DILATE px -> gaussian blur AURA_SHAPE_BLUR px
#
# That is why this pass has no geometry to reproduce and no alignment to check,
# where --pack-mask has both. A skin mask arrives from a SECOND Blender render
# and can have drifted from the character; this cannot, because it is that
# character's own alpha. It also means the pass needs nothing but the shipped
# sheet - no source frames, no .blend, no config.
#
# The dilation is the union of sixteen copies stamped around a circle, plus the
# centre, which is what the prototype the designer approved did. A true disc
# dilation would differ by 0.13 px of scallop at this radius and vanish under
# the blur, but reproducing the approved recipe beats being 0.13 px more
# correct than it.
#
# WHY IT NEEDS PADDING, AND WHY 40. The aura reaches PAST the silhouette, so a
# field that stopped at the colour frame's edge would be cut off exactly where
# it does its work. Measured on nine characters and ten sheets (grayet, hanca,
# longbo, memfis, mesna, mohan, zombie, gargoyle, skeleton; idle, spell1 and
# dead) the field still carries alpha >= 2/255 at 37.0-38.0 px from the
# silhouette and never further. The reach is a property of the dilate+blur
# kernel, not of the character - a heavier silhouette did not push it out - so
# one number covers the roster. Every sheet is still checked against its own
# padding after the blur, and the pass refuses rather than ship a clipped one.
#
# WHY QUARTER RESOLUTION. The field is a sigma=11 px blur; a quarter of it is
# still sigma=2.75 px, which resolves fine. The aura's STREAKS are 1.5 px wide
# and would not survive the same treatment - which is the whole reason they
# stay in the shader and only their envelope is baked here. Measured in a
# Phaser probe, sampling the quarter-resolution field costs the same per
# fragment as sampling a full-resolution one, and both sit inside the noise of
# not sampling at all (1.005 / 0.978 / 1.017 ms for eight fighters). The
# quarter is chosen for disk and VRAM, not for speed: 3.7 KB a frame against
# 28.7 KB at full resolution.
#
# GREYSCALE, like the skin mask, because the shader reads a single channel.
AURA_SHAPE_SUFFIX = "_aurashape"
AURA_SHAPE_PAD = 40      # sheet px added on every side before the field is built
AURA_SHAPE_DILATE = 7    # px, the prototype's tuned value
AURA_SHAPE_BLUR = 11     # px of gaussian sigma, the prototype's tuned value
AURA_SHAPE_DIV = 4       # stored at 1/DIV of the colour sheet's pixel pitch
AURA_SHAPE_STAMPS = 16   # copies in the dilation ring
# How much alpha the padded frame's outermost ring may still carry before this
# calls the field clipped. Not zero: a blur leaves a tail that never quite
# reaches zero, and one count out of 255 is below what the 8-bit sheet stores
# anyway.
AURA_SHAPE_EDGE_TOL = 2


def _shift2d(a: np.ndarray, dx: int, dy: int) -> np.ndarray:
    """`a` moved by (dx, dy), zero-filled. Never np.roll, which would wrap a
    silhouette round to the opposite edge of the frame."""
    out = np.zeros_like(a)
    h, w = a.shape
    ys, ye = max(0, dy), min(h, h + dy)
    xs, xe = max(0, dx), min(w, w + dx)
    if ys >= ye or xs >= xe:
        return out
    out[ys:ye, xs:xe] = a[ys - dy:ye - dy, xs - dx:xe - dx]
    return out


def _aura_shape_field(alpha: np.ndarray):
    """One frame's aura shape, padded, at full resolution.

    Takes the frame's alpha as it is rather than a binary silhouette - a
    rendered edge pixel is genuinely half-covered, and thresholding it first
    would harden the very edge this exists to keep soft.

    Returns (field uint8, bbox growth px, border max).

    The two numbers answer different questions and only the second one is a
    check. `border max` is the most alpha left on the padded frame's outermost
    ring, so it says exactly whether the padding was enough - nothing else can.
    `bbox growth` is how far the field's bounding box sits outside the
    silhouette's, which is cheap to compute and useful to look at, but it
    UNDERSTATES the true radial reach twice over: it is taken at alpha > 8
    rather than the 2 the padding was sized against, and the field travels
    furthest where a bulky stretch of silhouette piles blur up, which is rarely
    the frame's extreme point. On grayet it reports 26 px where a distance
    transform on the same field finds 37. Do not size the padding from it.
    """
    p = AURA_SHAPE_PAD
    padded = np.zeros((alpha.shape[0] + 2 * p, alpha.shape[1] + 2 * p), dtype=np.uint8)
    padded[p:p + alpha.shape[0], p:p + alpha.shape[1]] = alpha

    dilated = padded.copy()
    for k in range(AURA_SHAPE_STAMPS):
        th = (k / AURA_SHAPE_STAMPS) * 2 * math.pi
        dilated = np.maximum(dilated, _shift2d(
            padded,
            int(round(math.cos(th) * AURA_SHAPE_DILATE)),
            int(round(math.sin(th) * AURA_SHAPE_DILATE))))

    field = np.asarray(
        Image.fromarray(dilated, "L").filter(ImageFilter.GaussianBlur(AURA_SHAPE_BLUR)),
        dtype=np.uint8)

    reach = 0
    # Both bounding boxes at _alpha_bbox_or_none's own >8, so the two are
    # measured the same way and their difference means something.
    sil = _alpha_bbox_or_none(padded)
    got = _alpha_bbox_or_none(field)
    if sil and got:
        sl, st, sr, sb = sil
        gl, gt, gr, gb = got
        reach = max(sl - gl, st - gt, gr - sr, gb - sb)

    border = int(max(field[0, :].max(), field[-1, :].max(),
                     field[:, 0].max(), field[:, -1].max()))
    return field, int(reach), border


def _aura_shape_sheet(entry: dict, png: Path):
    """The whole aura shape sheet for one packed colour sheet.

    Returns (image, cell w, cell h, worst bbox growth, worst border) - see
    _aura_shape_field on which of those two is the check and which is only
    worth looking at."""
    fw, fh = entry["frameWidth"], entry["frameHeight"]
    cols, rows, n = entry["cols"], entry["rows"], entry["frames"]
    src = np.asarray(Image.open(png).convert("RGBA"))[..., 3]
    pw, ph = fw + 2 * AURA_SHAPE_PAD, fh + 2 * AURA_SHAPE_PAD
    # The cell is the padded frame at 1/DIV, rounded - so on an odd frame width
    # the stored pixel pitch differs from a clean quarter by up to half a texel.
    # Deliberately not corrected by trimming the padding: the client maps the
    # whole cell across the whole quad, so the rounding only changes how many
    # texels describe it, never where its edges land.
    cw, ch = max(1, round(pw / AURA_SHAPE_DIV)), max(1, round(ph / AURA_SHAPE_DIV))
    sheet = Image.new("L", (cols * cw, rows * ch), 0)
    worst_reach, worst_border = 0, 0
    for i in range(n):
        r, c = divmod(i, cols)
        field, reach, border = _aura_shape_field(
            src[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw])
        worst_reach = max(worst_reach, reach)
        worst_border = max(worst_border, border)
        # BOX, an area average, not LANCZOS: a 4x reduction of a smooth field
        # wants the mean of what it replaces, and a windowed-sinc would ring on
        # the one edge this has.
        sheet.paste(Image.fromarray(field, "L").resize((cw, ch), Image.BOX),
                    (c * cw, r * ch))
    return sheet, cw, ch, worst_reach, worst_border


def _aura_box_of_sheet(entry: dict, png: Path):
    """The union of every frame's alpha in one sheet, as [x, y, w, h].

    THE UNION OVER THE WHOLE SHEET, never per frame, and that is the whole
    design of it. The aura's quad is sized from this, and the streaks inside a
    quad are positioned in ITS coordinates - so a box that changed from frame
    to frame would move every line sideways on every frame, which reads as the
    aura twitching rather than as the quad resizing. One box per sheet holds
    the lines still while the shape inside them moves.

    Why it is worth having at all: a frame is the crop box shared by every
    animation a character has, sized for the widest pose any of them reaches.
    For any ONE sheet most of that is empty - measured across the roster the
    silhouette uses 46% of it - and the aura was paying to shade all of it.
    """
    fw, fh = entry["frameWidth"], entry["frameHeight"]
    cols, n = entry["cols"], entry["frames"]
    a = np.asarray(Image.open(png).convert("RGBA"))[..., 3]
    used = np.zeros((fh, fw), dtype=bool)
    for i in range(n):
        r, c = divmod(i, cols)
        used |= a[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw] > 8
    ys, xs = np.nonzero(used)
    if len(xs) == 0:
        return None
    return [int(xs.min()), int(ys.min()),
            int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)]


def stamp_aura_boxes(chars=None) -> int:
    """Record every packed sheet's own bounding box in the manifest.

    A backfill that writes NOTHING but the manifest - the shape sheets on disk
    are untouched, because the box does not change them. The cell still covers
    the padded frame; the client simply samples the part of it the box needs
    and sizes its quad to match. A pass that had to re-bake 236 sheets to save
    fragments would not be worth running.
    """
    manifest = _current_manifest()
    names = chars or sorted(k[len("_meta_"):] for k in manifest if k.startswith("_meta_"))
    changed, saved, total = 0, 0.0, 0
    print(f"{'sheet':<34}{'frame':>12}{'box':>12}{'quad/frame':>12}")
    for char in names:
        for key in sorted(k for k in manifest
                          if not k.startswith("_") and k.startswith(f"{char}_")):
            entry = manifest[key]
            png = OUT_DIR / f"{key}.png"
            if not png.exists() or "auraShape" not in entry:
                continue
            box = _aura_box_of_sheet(entry, png)
            if box is None:
                print(f"{key:<34}   no alpha anywhere, skipped")
                continue
            entry["auraShapeBox"] = box
            changed += 1
            pad = entry["auraShapePad"]
            fw, fh = entry["frameWidth"], entry["frameHeight"]
            ratio = ((box[2] + 2 * pad) * (box[3] + 2 * pad)) / ((fw + 2 * pad) * (fh + 2 * pad))
            saved += ratio
            total += 1
            print(f"{key:<34}{f'{fw}x{fh}':>12}{f'{box[2]}x{box[3]}':>12}{ratio:>11.2f}")
    if changed:
        write_manifest(manifest, OUT_DIR / "manifest.json")
    print()
    print(f"{changed} sheet(s) stamped, mean quad/frame {saved / max(1, total):.2f}")
    return 0


def pack_aura_shapes(chars=None):
    """Write an aura shape sheet beside every packed colour sheet.

    Returns {sheet key: manifest fields} for the caller to record.
    """
    manifest = _current_manifest()
    names = chars or sorted(k[len("_meta_"):] for k in manifest if k.startswith("_meta_"))
    added, clipped = {}, []
    total_frames, total_bytes = 0, 0
    for char in names:
        keys = sorted(k for k in manifest
                      if not k.startswith("_") and k.startswith(f"{char}_"))
        if not keys:
            print(f"{char:<14}   nothing packed, skipped")
            continue
        print("\n" + "=" * 70 + f"\n{char} - aura shape sheets\n" + "=" * 70)
        for key in keys:
            entry = manifest[key]
            png = OUT_DIR / f"{key}.png"
            if not png.exists():
                print(f"  {key}: no colour sheet on disk, skipped")
                continue
            sheet, cw, ch, reach, border = _aura_shape_sheet(entry, png)
            if border > AURA_SHAPE_EDGE_TOL:
                clipped.append(f"{key} (border {border}/255, reach {reach}px)")
                continue
            name = f"{key}{AURA_SHAPE_SUFFIX}.png"
            out_path = OUT_DIR / name
            backup_existing(out_path)
            sheet.save(out_path, optimize=True)
            size = out_path.stat().st_size
            total_frames += entry["frames"]
            total_bytes += size
            added[key] = {
                "auraShape": name,
                "auraShapePad": AURA_SHAPE_PAD,
                "auraShapeFrame": [cw, ch],
            }
            # Recorded with the sheet rather than left to the backfill, so a
            # character packed tomorrow needs one pass and not two.
            box = _aura_box_of_sheet(entry, png)
            if box:
                added[key]["auraShapeBox"] = box
            print(f"  {name}: {sheet.width}x{sheet.height} "
                  f"({entry['frames']} frames, cell {cw}x{ch} of "
                  f"{entry['frameWidth'] + 2 * AURA_SHAPE_PAD}x"
                  f"{entry['frameHeight'] + 2 * AURA_SHAPE_PAD}, "
                  f"{size / 1024:.0f} KB, bbox +{reach}px, edge {border}/255)")
    if clipped:
        raise SystemExit(
            "STOP: the aura field runs off the padded frame on "
            f"{len(clipped)} sheet(s), so it would ship cut off:\n    "
            + "\n    ".join(clipped)
            + f"\nRaise AURA_SHAPE_PAD above {AURA_SHAPE_PAD} and run again, or "
              "put AURA_SHAPE_DILATE/AURA_SHAPE_BLUR back to what was measured.")
    if not added:
        raise SystemExit("STOP: no aura shape sheet was written - nothing to record.")
    print()
    print(f"{len(added)} aura shape sheet(s), {total_frames} frames, "
          f"{total_bytes / 1048576:.1f} MB "
          f"({total_bytes / 1024 / max(1, total_frames):.1f} KB a frame)")
    return added


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--char", choices=list(CHARACTERS.keys()), default=None)
    ap.add_argument("--replace-anim", metavar="ANIM", default=None,
                    help="replace ONE animation of --char from --src (needs _meta_<char>)")
    ap.add_argument("--src", metavar="DIR", default=None,
                    help="source frame dir for --replace-anim (or a dir containing <view>/ subdirs)")
    ap.add_argument("--view", default=None, help="restrict --replace-anim to one view")
    ap.add_argument("--yes-reanchor", action="store_true",
                    help="allow replacing idle on a directional character (see the refusal message)")
    ap.add_argument("--anchor-dead", action="store_true",
                    help="anchor every packed `dead` take's first frame onto the idle, "
                         "as the pack anchors every other take (no repack); with --char, "
                         "one character, without, all")
    ap.add_argument("--measure-dead-anchor", action="store_true",
                    help="report the shift --anchor-dead would apply, write nothing")
    ap.add_argument("--fix-idle-sway", action="store_true",
                    help="remove residual idle sway from --char's packed sheets (no repack)")
    ap.add_argument("--measure-idle-sway", action="store_true",
                    help="report residual idle sway per character/view, write nothing")
    ap.add_argument("--stamp-body-width", action="store_true",
                    help="measure each character's width against its standing height off "
                         "its packed idle and store it in _meta_<char> as `bodyAspect` "
                         "(the aura's line pitch reads it)")
    ap.add_argument("--fix-idle-bob", action="store_true",
                    help="remove residual VERTICAL idle jitter from --char's packed sheets "
                         "(no repack; leaves a take with real vertical motion alone)")
    ap.add_argument("--measure-idle-bob", action="store_true",
                    help="report how far each idle's feet line wanders, write nothing")
    ap.add_argument("--self-test", action="store_true",
                    help="exercise bob_plan() on synthetic takes, touch no files")
    ap.add_argument("--verify-idle-sway", action="store_true",
                    help="same measurement, but exit non-zero if anyone is over the limit")
    ap.add_argument("--sway-limit", type=float, default=1.0,
                    help="px/s the verify gate allows (default 1.0)")
    ap.add_argument("--measure-idle-step", action="store_true",
                    help="report the biggest jump between two consecutive idle "
                         "frames, per character/view; writes nothing")
    ap.add_argument("--verify-idle-step", action="store_true",
                    help="same measurement, but exit non-zero if anyone is over "
                         "--step-limit")
    ap.add_argument("--step-limit", type=float, default=IDLE_JUMP_PX,
                    help=f"how far two adjacent frames have to move to count as a "
                         f"jump, in packed px (default {IDLE_JUMP_PX}); the gate "
                         f"fails on the first pair that reaches it")
    ap.add_argument("--stamp-xref", action="store_true",
                    help="record every character's x_ref in the manifest without repacking "
                         "(one-off, so the guard is live for characters packed before it existed)")
    ap.add_argument("--yes-camera-change", action="store_true",
                    help="accept a shipped-idle height drop that the RECORDED cam_elev "
                         "change explains. Inert unless _render_meta.json and the "
                         "manifest really disagree about the elevation, so it cannot "
                         "wave through an animation swap made at the same camera.")
    ap.add_argument("--yes-xref-change", action="store_true",
                    help="allow recording a different x_ref than the last repack did "
                         "(only after a real re-render against the new reference)")
    ap.add_argument("--pack-mask", action="store_true",
                    help="pack --char's rendered skin-mask frames into <char>_<view>_"
                         "<anim>_mask.png, reproducing the colour pack's own geometry "
                         "and refusing if the reproduction does not match the shipped "
                         "sheet. Writes no colour sheet.")
    ap.add_argument("--pack-aura-shape", action="store_true",
                    help="bake the AURA SHAPE (not the skin mask) from every packed "
                         "colour sheet's own alpha into <char>_<view>_<anim>_aurashape"
                         ".png - padded, quarter resolution, greyscale. With --char, "
                         "one character; without, the whole packed roster. Reads the "
                         "shipped sheets and writes no colour sheet.")
    ap.add_argument("--stamp-aura-box", action="store_true",
                    help="record each packed sheet's own union alpha bounding box as "
                         "`auraShapeBox`, so the aura's quad can be that instead of the "
                         "whole frame. Manifest only - no sheet is re-baked. With --char, "
                         "one character; without, everything that has an aura shape.")
    ap.add_argument("--stamp-hashes", action="store_true",
                    help="re-read every packed PNG and refresh its `sha` in the manifest, nothing else")
    args = ap.parse_args()

    if args.self_test:
        raise SystemExit(_self_test_bob())

    if args.measure_idle_bob:
        measure_idle_bob([args.char] if args.char else None)
        return {}

    if args.fix_idle_bob:
        if not args.char:
            raise SystemExit("STOP: --fix-idle-bob needs --char")
        fix_idle_bob(args.char)
        return {}

    if args.stamp_body_width:
        raise SystemExit(stamp_body_widths([args.char] if args.char else None))
    if args.measure_idle_sway:
        measure_idle_sway([args.char] if args.char else None)
        return {}

    if args.measure_idle_step:
        measure_idle_step([args.char] if args.char else None)
        return {}

    if args.verify_idle_step:
        # A gate, not a table: the sheets have to pass this without anyone
        # remembering to read a report. Same shape as --verify-idle-sway.
        rows = measure_idle_step([args.char] if args.char else None)
        # ONE criterion: did any two frames a player sees move that far. The max
        # px and the pair count are the same event described twice, so only the
        # count decides; the px figure says how bad, not whether.
        over = [r for r in rows if r[3] > 0]
        print()
        if over:
            for char, view, worst, cnt, n, ratio in over:
                print(f"OVER LIMIT: {char} {view} idle moves up to {worst}px between "
                      f"two frames ({cnt} of {n} pairs at {args.step_limit:.0f}px+), "
                      f"thinned {ratio:.2f}:1")
            print()
            print(f"{len(over)} over the limit. A high thinning ratio means the take is "
                  f"undersampled (trim its source range); a low one means something put "
                  f"the jump in.")
            raise SystemExit(1)
        print(f"OK: no idle moves {args.step_limit:.0f}px or more between two frames.")
        return {}

    if args.verify_idle_sway:
        # Same measurement, but as a gate: anyone
        # can ask "is anyone sliding?" and get an answer from the exit code
        # instead of having to read a table and remember what the limit was.
        rows = measure_idle_sway([args.char] if args.char else None)
        over = [r for r in rows if r[3] > args.sway_limit]
        print()
        if over:
            for char, view, p2p, rate in over:
                print(f"OVER LIMIT: {char} {view} {p2p}px = {rate:.2f} px/s "
                      f"(limit {args.sway_limit:.2f})")
            print()
            print(f"{len(over)} over the limit. Fix with "
                  f"`--char <name> --fix-idle-sway`, then re-run this.")
            raise SystemExit(1)
        print(f"OK: every idle is at or under {args.sway_limit:.2f} px/s.")
        return {}

    if args.anchor_dead or args.measure_dead_anchor:
        manifest = json.loads((OUT_DIR / "manifest.json").read_text())
        chars = [args.char] if args.char else sorted(k[len("_meta_"):] for k in manifest if k.startswith("_meta_"))
        for c in chars:
            anchor_dead(c, write=args.anchor_dead)
        return {}

    if args.fix_idle_sway:
        if not args.char:
            raise SystemExit("STOP: --fix-idle-sway needs --char")
        fix_idle_sway(args.char)
        return {}

    if args.stamp_xref:
        # The guard can only compare against a value that is there. Every
        # character packed before this existed has none, which would leave it
        # silently inert on exactly the sheets that are already on disk.
        man_path = OUT_DIR / "manifest.json"
        manifest = json.loads(man_path.read_text())
        for char, cfg in CHARACTERS.items():
            meta = manifest.get(f"_meta_{char}")
            if not meta:
                continue
            value = resolve_x_ref(char, cfg, stored=meta.get("xRef"),
                                  allow_change=args.yes_xref_change)
            print(f"  {char:14s} x_ref={value}"
                  f"{'  (unchanged)' if meta.get('xRef') == value else ''}")
            meta["xRef"] = value
        version = write_manifest(manifest, man_path)
        print(f"cache-bust _version: {version}")
        return {}

    if args.stamp_hashes:
        man_path = OUT_DIR / "manifest.json"
        manifest = json.loads(man_path.read_text())
        version = write_manifest(manifest, man_path)
        print(f"stamped {sum(1 for k in manifest if not k.startswith('_'))} sheet hashes")
        print(f"cache-bust _version: {version}")
        return {}

    if args.pack_mask:
        if not args.char:
            raise SystemExit("STOP: --pack-mask needs --char")
        added = pack_masks(args.char, CHARACTERS[args.char])
        man_path = OUT_DIR / "manifest.json"
        manifest = json.loads(man_path.read_text())
        # The mask is recorded ON the colour entry it belongs to, not as an
        # entry of its own. A mask sheet has no frame geometry that is not
        # already written down here - that is the whole point of the pass - and
        # a separate entry would be a second copy of the same numbers, free to
        # drift. `mask` is a filename the client can load beside the sheet.
        for key, name in added.items():
            manifest[key]["mask"] = name
        version = write_manifest(manifest, man_path)
        print()
        print(f"{len(added)} mask sheet(s) recorded in the manifest")
        print(f"cache-bust _version: {version}")
        return {}

    if args.stamp_aura_box:
        stamp_aura_boxes([args.char] if args.char else None)
        return {}

    if args.pack_aura_shape:
        added = pack_aura_shapes([args.char] if args.char else None)
        man_path = OUT_DIR / "manifest.json"
        manifest = json.loads(man_path.read_text())
        # Recorded ON the colour entry, for the same reason `mask` is: the
        # sheet it belongs to already carries the grid, and a second entry
        # would be a second copy of numbers free to drift apart. What does NOT
        # already exist there is the padding and the cell size, because an aura
        # shape sheet is deliberately not in the colour grid - it is bigger by
        # `auraShapePad` on every side and stored at a quarter of the pitch -
        # so those two travel with the filename.
        for key, fields in added.items():
            manifest[key].update(fields)
        version = write_manifest(manifest, man_path)
        print()
        print(f"{len(added)} aura shape sheet(s) recorded in the manifest")
        print(f"cache-bust _version: {version}")
        return {}

    if args.replace_anim:
        if not args.char or not args.src:
            raise SystemExit("STOP: --replace-anim needs both --char and --src")
        replace_animation(args.char, args.replace_anim, Path(args.src),
                          view=args.view, yes_reanchor=args.yes_reanchor)
        return {}

    chars = [args.char] if args.char else list(CHARACTERS.keys())
    full_manifest = {}
    if (OUT_DIR / "manifest.json").exists():
        try:
            full_manifest = json.loads((OUT_DIR / "manifest.json").read_text())
        except Exception:
            full_manifest = {}

    for char in chars:
        for flag, opt in (("idleSwayFix", "--fix-idle-sway"), ("idleBobFix", "--fix-idle-bob")):
            if full_manifest.get(f"_meta_{char}", {}).get(flag):
                print(f"WARNING: {char} carries an {opt} correction, which a full "
                      f"repack rebuilds from source and DROPS. Re-run "
                      f"`--char {char} {opt}` afterwards (and re-measure).")
        repl = CHARACTERS[char].get("idle_replaced_by")
        if repl:
            src = CHARACTERS[char]["root"] / next(iter(CHARACTERS[char]["views"].values())) / repl
            print(f"WARNING: {char}'s packed idle is not the one this repack "
                  f"builds — the sheet holds '{repl}', the repack fills it from "
                  f"the scale reference. Re-run afterwards:\n"
                  f"    python tools/repack_sheets.py --char {char} "
                  f"--replace-anim idle --src {src}")

    # x_ref is checked BEFORE any frame is read: config vs. what the frames
    # were rendered with vs. what the last repack recorded. Up front, so a
    # disagreement costs a message instead of a full repack against the wrong
    # premise.
    x_refs = {}
    for char in chars:
        x_refs[char] = resolve_x_ref(
            char, CHARACTERS[char],
            stored=full_manifest.get(f"_meta_{char}", {}).get("xRef"),
            allow_change=args.yes_xref_change)

    all_results = {}
    for char in chars:
        result = process_character(char, CHARACTERS[char],
                                   yes_camera_change=args.yes_camera_change)
        all_results[char] = result
        result["meta"]["xRef"] = x_refs[char]
        full_manifest.update(result["manifest"])
        full_manifest[f"_meta_{char}"] = result["meta"]

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # THE BODY PROFILE, measured off the sheets this run just wrote.
    #
    # Here and not inside process_character() because the measurement reads the
    # packed PNGs, which only exist once that has finished writing them - the
    # same reason warn_idle_step() runs where it does.
    #
    # At pack time, not left to `--stamp-body-width`, because a missing width
    # is a SILENT failure: the character's aura falls back to the shared 0.36
    # and draws its streaks at the wrong pitch, which looks like a choice
    # rather than like an error. A step you have to remember, whose omission
    # looks fine, is a step that gets forgotten.
    for char in chars:
        got = measure_body_width(char, full_manifest)
        if got:
            full_manifest[f"_meta_{char}"].update(got)
        else:
            print(f"  ! {char}: no packed idle to measure a body width from")

    version = write_manifest(full_manifest, OUT_DIR / "manifest.json")
    print(f"\nmanifest written: {OUT_DIR / 'manifest.json'} ({len(full_manifest)} entries)")
    print(f"cache-bust _version: {version}  (every /sprites/packed/ URL becomes ?v={version})")

    verify_cross_view(chars, full_manifest)
    warn_idle_step(chars, full_manifest)
    return all_results


def warn_idle_step(chars, manifest):
    """Say, at the end of a repack, when an idle steps far enough between two
    frames to read as jitter. IDLE ONLY - every other animation is supposed to
    move, so the same number there would mean nothing.

    A WARNING and not a STOP, deliberately, for two reasons:

      - it cannot prevent anything. The measurement needs the packed sheets, so
        it can only run once they are on disk; failing here would produce an
        angry exit code, not an unwritten file.
      - the false-positive rate is zero out of ZERO. No character has ever
        crossed this line legitimately, which is not the same as knowing none
        ever will. The other guards here (crop box, idle max height, x_ref) are
        invariants, where any deviation is wrong by definition; this is a
        judgement about how a take samples, and stopping a repack over one that
        turns out to be fine is worse than not watching at all.

    `--verify-idle-step` is where the hard failure lives: that one is run
    deliberately, before a release, where an exit code blocks the right thing.
    """
    hits = []
    for char in chars:
        meta = manifest.get(f"_meta_{char}")
        if not meta:
            continue
        for view in meta["views"]:
            key = f"{char}_{view}_idle"
            entry = manifest.get(key)
            png = OUT_DIR / f"{key}.png"
            if not entry or not png.exists():
                continue
            rgba = [np.array(f) for f in _split_sheet(png, entry)]
            worst, pairs = idle_jump_report(rgba)
            if pairs:
                n = len(rgba)
                hits.append((char, view, worst, pairs, n,
                             (entry.get("srcFrames") or n) / n))
    print(f"\n{'=' * 70}")
    print("idle adjacent-frame step (warning only - gate is --verify-idle-step)")
    print("=" * 70)
    if not hits:
        print(f"  OK: no idle moves {IDLE_JUMP_PX}px or more between two frames.")
        return hits
    for char, view, worst, pairs, n, ratio in hits:
        print(f"  WARNING: {char} {view} idle moves up to {worst}px between two frames "
              f"({pairs} of {n} pairs at {IDLE_JUMP_PX}px+), thinned {ratio:.2f}:1")
        if ratio >= 4.0:
            # Deliberately not stated as the cause. Mohan measured 5 jumpy pairs
            # from thinning alone and 19 with a bad correction on top, at the
            # SAME 6.67:1 ratio — so a high ratio narrows this to two suspects,
            # it does not pick between them.
            print("           thinned this hard, the take is undersampled on its own; a "
                  "correction can add to that. Check both: trim the source range, and "
                  "what --fix-idle-sway chose")
        else:
            print("           thinned this little, the take samples fine on its own - so "
                  "something put this in; check the idle corrections")
    return hits


def verify_cross_view(chars, manifest, tol_px: float = 3.0):
    """Directional characters must end up with every view's idle standing in
    the SAME place — that's the whole point of the shared anchor reference,
    and it's what makes setFigureDirection() not jump mid-attack. Measured
    on the sheets that were actually written, not on in-memory state."""
    print(f"\n{'=' * 70}\ncross-view idle check (directional characters, tol {tol_px}px)\n{'=' * 70}")
    failed = []
    for char in chars:
        views = list(CHARACTERS[char]["views"])
        if len(views) <= 2:
            continue
        cents = {}
        for v in views:
            key = f"{char}_{v}_idle"
            m = manifest.get(key)
            if not m:
                continue
            a = np.array(Image.open(OUT_DIR / f"{key}.png").convert("RGBA"))
            cents[v] = band_centroid(a[:m["frameHeight"], :m["frameWidth"], 3])
        vals = [c for c in cents.values() if c is not None]
        if not vals:
            continue
        spread = max(vals) - min(vals)
        print(f"  {char}: " + ", ".join(f"{v} {cents[v]:.2f}" for v in views)
              + f"   spread {spread:.2f}px  -> {'OK' if spread <= tol_px else '*** FAIL ***'}")
        if spread > tol_px:
            failed.append((char, spread))
    if failed:
        raise SystemExit("STOP: cross-view idle spread exceeds tolerance: "
                         + ", ".join(f"{c} {s:.2f}px" for c, s in failed))
    if not any(len(CHARACTERS[c]["views"]) > 2 for c in chars):
        print("  (no directional character in this run)")


if __name__ == "__main__":
    main()
