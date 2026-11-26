"""render_character.py - the generalized, JSON-config-driven successor to
render_opcam.py + measure_fit.py, so adding a NEW character never again needs
a hand-edited copy of this whole file (that's what render_opcam.py was -
Memfis-test-specific JOBS/DAMP_BONES hardcoded at module scope). This is
now the PREFERRED entry point for any character with a developer-supplied
camera script (see README section 2a) - render_opcam.py itself is kept,
unmodified, as the original Memfis test reference implementation this
was generalized FROM (same grounding math, verbatim - see its own docstring
for the full history of how that math was derived and validated).

Everything genuinely per-character lives in ONE JSON config, not in this
file:

    {
      "base_blend": "C:/path/to/character.blend",
      "camera_script": "tools/blender/sprite_cam_v6.py",
      "out_dir": "C:/path/to/staging",
      "face_fix": 20.0,
      "frame_fill": null,
      "cam_ref_action": null,
      "jobs": [
        {"src": "mixamo.com", "out": "idle", "freeze_legs": true, "ref_mode": "median"},
        {"src": "mixamo.com.001", "out": "spell1", "freeze_legs": false, "ref_mode": "frame0"},
        {"src": "mixamo.com.001", "out": "spell2", "reuse": "spell1"},
        {"src": "mixamo.com.001", "out": "spell3", "reuse": "spell1"},
        {"src": "mixamo.com.002", "out": "hit", "freeze_legs": false, "ref_mode": "frame0",
         "frame_start": 5, "frame_end": 40},
        {"src": "mixamo.com.003", "out": "dead", "freeze_legs": false, "ref_mode": "frame0"}
      ]
    }

Usage:
    # 1. facing check FIRST, always (never guess FACE_FIX - see README):
    blender -b --python tools/blender/test_yaws.py -- <blend> <camscript> <outdir> [yaws] [ref_action]

    # 2. measure occupancy BEFORE committing to a render (his check_fit() only
    #    validates the reference/idle action - see README gotcha):
    blender -b --python tools/blender/render_character.py -- <config.json> --measure

    # 3. once FRAME_FILL is picked and written into the config, the real render:
    blender -b --python tools/blender/render_character.py -- <config.json>

"x_ref" (optional, top-level, also per-job): which horizontal reference the
grounding pass pins - "bbox" (default, the original), "feet", "p20_trim" or
"auto". Default is "bbox" because the value is a property of the FRAMES on
disk, not of this file: every character already rendered was made with it, and
changing this line re-grounds nothing until the character is re-rendered. See
x_ref.py for the measurements (bbox manufactures idle sway on any character
with a prop; every mass-based alternative is worse for the characters whose
body swings while the feet stay planted; only the foot bones are immune). The value used is stamped into
<out_dir>/_render_meta.json, which repack_sheets.py cross-checks - a config
edited without a re-render is a STOP, not a silent mismatch.

"cam_elev" (optional, top-level): the camera's elevation above the character
in degrees, default 10.0 (see DEFAULT_CAM_ELEV below for why that number and
why it is set here rather than in sprite_cam_v6.py). It decides whether the
character reads as looking at the player or at the floor, and it applies to
every view of every action, so two configs of the same split character must
carry the same value - like "frame_fill" and "face_fix". Stamped into
_render_meta.json.

"cam_scale_factor" (optional, top-level): pin the rig scale cam_setup() ends
up applying, for a split character whose .blend files disagree about how high
the held prop sits at their own reference frame (see CAM_SCALE_FACTOR below -
deathknight's three exports calibrated x0.7360 / x0.7223 / x0.6046 off an
identical body). Every config of such a character carries the same value.
Single-file characters do not need it.

"cam_ref_action" (optional, top-level): the action cam_setup() calibrates the
rig scale and grounding anchor on. Defaults to the first non-reuse job's own
src, which is right for a character that renders from one .blend in one pass.
Set it ONLY for a character the developer split over several .blend files, where
each pass must be pinned to the same action (the idle) or the passes calibrate
differently and the character changes size between animations. Every config for
such a character has to carry the SAME value - and the same "frame_fill", which
is the other half of the camera.

Two per-job knobs a JSON author actually has to think about (everything else
has a sane default):
  - "freeze_legs" (default false): true ONLY for a looping idle/stance -
    freezes the leg/hip bones to their own mean pose across the loop (README
    section 2a) so a "combat ready" idle doesn't read as
    restlessly re-planting its feet forever. Never set for a one-shot combat
    clip - it needs its own real leg motion.
  - "ref_mode" (default "frame0"): "median" for a looping clip (idle - its
    own natural resting spot is the middle of its range), "frame0" for a
    one-shot clip (hold exactly where the clip starts, so switching
    animations in-game never visibly teleports the character).
  - "frame_start"/"frame_end" (optional, absolute action-local frame
    numbers): render only this sub-range of the action's own frames - e.g.
    skip a badly-interpenetrating windup at the very start of a "hit" take.
  - "keep_height" (default false): the grounding pass corrects the HORIZONTAL
    reference only and leaves the take's own height alone. Without it every
    frame is pinned back onto the reference point's screen row, which is right
    for every take that stands, falls or lunges and deletes a JUMP outright:
    bone golem's spell3 leaps ~2.6 m in place, and pinned it came out with his
    feet on the ground line in all 56 packed frames (2026-10-08). For a take
    whose feet are meant to leave the floor; its feet must start and end on
    the ground by themselves (an in-place Mixamo take does). The height grows
    the character's shared frame, and every take with it: the golem's went
    574x511 -> 574x779 and 56 -> 35 frames, and the designer chose instead to
    pin the take and add its height in the scene (spellLooks.ts LEAP_LIFT,
    2026-10-09) - no config uses this today; the render it made is how
    LEAP_LIFT was measured.
  - "reuse" (optional, another job's own "out" name): skip rendering this
    job entirely - after the real render pass, its Back/Front frame folders
    are just FILE-COPIED from the reused job's own output. For a character
    whose spell1/spell2/spell3 are all meant to share one base animation
    (differentiated only by in-game VFX, not by pose - see SPELL_VFX in
    SpriteLab.svelte), this renders the shared source ONCE instead of N
    times.

DAMP_BONES (the leg/hip freeze bone list) is auto-derived from the rig's own
root bone name + prefix (see auto_damp_bones() below) rather than hardcoded -
works for both a plain "Hips" (the Memfis test's Meshy rig) and a prefixed
"mixamorig:Hips" (a Mixamo-retargeted rig) without any per-character edit."""
import bpy, sys, os, math, json, shutil
from mathutils import Vector, Quaternion, Matrix
from bpy_extras.object_utils import world_to_camera_view

# The horizontal-reference decision lives in its own bpy-free module so it can
# be exercised without Blender (`python tools/blender/x_ref.py --self-test`).
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import x_ref as x_ref_mod
# The mask materials live in their own module so render_avatar.py can put
# the SAME ones on the SAME character - this file is a flat script and
# cannot be imported from. Nothing about them changed in the move.
import mask_mode

argv = sys.argv[sys.argv.index("--") + 1:]
CONFIG_PATH = argv[0]
MEASURE_ONLY = "--measure" in argv[1:]
MASK_ONLY = "--mask" in argv[1:]

with open(CONFIG_PATH, encoding="utf-8") as f:
    cfg_json = json.load(f)

BASE_BLEND = cfg_json["base_blend"]
# MASK_BLEND - the .blend that carries the painted `skin` colour attribute,
# when it is NOT the same file the colour pass renders from.
#
# NORMALLY ABSENT, and it should stay that way: paint the attribute in the
# render .blend and there is one file, one rig, one answer. It exists because
# longbo's mask was painted in a copy, and copying a 200 MB .blend back over
# the original is the designer's call, not this script's.
#
# THE RISK IT CARRIES. Every guarantee that the mask lines up with the colour
# frames comes from the two passes deriving the same camera from the same rig.
# A second file can drift - a moved rig, a re-export, a different action length
# - and nothing about a black-and-white frame LOOKS wrong when it does. So the
# mask pass renders alpha as well (see the mask section below) and the packer
# refuses a mask whose silhouette does not match the colour frame's.
MASK_BLEND = cfg_json.get("mask_blend")
SCRIPT_PY = cfg_json["camera_script"]
OUT_DIR = cfg_json.get("out_dir")
FACE_FIX = cfg_json.get("face_fix", 0.0)
FILL = cfg_json.get("frame_fill")
RES = cfg_json.get("resolution")
JOBS = cfg_json["jobs"]

# CAM_ELEV - how far above the character the camera sits, in degrees. This is
# the single number that decides whether a character reads as looking at the
# player or at the floor: the camera is placed once and never moved, so the
# elevation tilts every view of every action of every character by the same
# amount. sprite_cam_v6.py's own module constant is 22.0, which is what the
# whole roster was rendered at and what made every character stare at the
# ground. 10.0 is the value chosen from a rendered
# 8/10/12/15/22 sweep on longbo, feekin and deathknight.
#
# Set here rather than in sprite_cam_v6.py because that file is the developer's
# own script, checked in verbatim and never hand-edited - the same reason
# FACE_FIX is driven from the config instead (README section 2a). The value is
# stamped into _render_meta.json below, so the frames on disk carry the record
# of what they were made with.
DEFAULT_CAM_ELEV = 10.0
CAM_ELEV = float(cfg_json.get("cam_elev", DEFAULT_CAM_ELEV))

# CAM_SCALE_FACTOR - the uniform scale cam_setup() must end up applying to the
# rig, stated as an invariant instead of left to fall out of the reference
# pose. cam_setup() derives it as HERO_HEIGHT / (bbox height of every mesh
# bound to the rig at the reference action's first frame), and that bbox
# INCLUDES a held prop: a pass whose reference frame happens to hold a sword
# higher measures a taller "character" and therefore renders a SMALLER one.
# Within one .blend that is harmless, because every pass shares the reference;
# across the several .blend files of a split character it is not. deathknight
# is the case that found it - his body mesh is 1.8743 m in all three of his
# exports, but the sword tip sits at 2.30 / 2.35 / 2.81 m, so the three passes
# calibrated x0.7360 / x0.7223 / x0.6046 and his spell3 shipped with a body 18%
# narrower than every other animation of the same character.
#
# When set, the driver measures this file's own raw height and solves
# HERO_HEIGHT = factor * raw_h, so the stated scale survives a re-export that
# moves the prop. Leave it out for a single-file character: there is nothing
# for it to reconcile, and the script's own HERO_HEIGHT is the answer.
CAM_SCALE_FACTOR = cfg_json.get("cam_scale_factor")
CAM_SCALE_FACTOR = float(CAM_SCALE_FACTOR) if CAM_SCALE_FACTOR is not None else None

# X_REF - which horizontal reference the grounding pins. Default "bbox" is the
# behaviour every already-rendered character on disk was made with, so an
# existing config renders byte-identically without touching it; see x_ref.py
# for the measurements behind the other modes and for why
# the default is the wrong metric for a character with a prop. Per-job
# override wins over the top-level one.
X_REF = x_ref_mod.validate_mode(cfg_json.get("x_ref", x_ref_mod.DEFAULT_MODE))
X_REF_THRESHOLD = float(cfg_json.get("x_ref_auto_threshold_px",
                                     x_ref_mod.AUTO_THRESHOLD_PX))

bpy.ops.wm.open_mainfile(filepath=(MASK_BLEND if (MASK_ONLY and MASK_BLEND) else BASE_BLEND))
if MASK_ONLY and MASK_BLEND:
    print(f"MASK::blend::{MASK_BLEND} (base_blend is {BASE_BLEND})")

# NO-SHADOW OBJECTS (2026-10-11, the designer: "the staff's shadow on the lich's head must go"): a prop
# that casts no shadow on the figure. The lich's scythe, raised over him in every idle frame, darkened his
# crown and the left of his skull under the key light. Only the shadow goes - the object still renders and
# its alpha is untouched, so the crop and the anchor stay. A name the file does not have is an error, not
# a silent no-op.
for _name in cfg_json.get("no_shadow_objects", []):
    _obj = bpy.data.objects.get(_name)
    if _obj is None:
        raise SystemExit(f"no_shadow_objects: no object '{_name}' in {BASE_BLEND}")
    _obj.visible_shadow = False
    print(f"NOSHADOW::{_name}")

ns = {"__name__": "sprite_cam_v6", "__file__": SCRIPT_PY}
with open(SCRIPT_PY, encoding="utf-8") as f:
    exec(compile(f.read(), SCRIPT_PY, "exec"), ns)

ns["FACE_FIX"] = float(FACE_FIX)

# NAMED VIEWS — a dict {label: yaw}, e.g. {"ne": 160, "nw": 200, "se": 340,
# "sw": 20} for a 4-directional character (Flena's re-render). Defaults to
# the original 2-view Back/Front (the script's own YAW_ALLY/YAW_ENEMY
# globals) when the config omits "views" entirely, so every EXISTING
# 2-view config (no "views" key) renders byte-identically to before this was
# generalized. Folder/label names go straight into make_spritesheets.py's
# own VARIANT_ALIASES allowlist — pick names already registered there.
VIEWS = cfg_json.get("views") or {"Back": ns["YAW_ALLY"], "Front": ns["YAW_ENEMY"]}

# ATTACK YAW VARIANTS — a real, structural fix for "the weapon aims at a
# fixed baked direction no matter where the target actually is on screen":
# each VIEW only ever bakes ONE forward-aim pose per attack take, and a real
# target rarely sits exactly along that one baked direction, so the runtime
# had nothing better to show than a mismatched aim (Flena's bow visibly
# pointing the wrong way once the 4-view re-render changed which angles are
# baked at all). Fix: for whichever job "out" names are attack/skill swings
# (ATTACK_ANIMS), render each VIEW's own base yaw ADDITIONALLY at 5 small
# yaw OFFSETS (ATTACK_YAWS) on the character's own PIVOT — never the camera
# or lights, which stay exactly where cam_setup() put them once, for the
# WHOLE render (see the single cam_setup() call below, still outside every
# loop) — giving the runtime 5 aim variants per view to pick from instead of
# one fixed pose. Every knob is config-overridable (a melee character's own
# swing names won't be "spell1" the way Flena's is) with the literal
# defaults the developer specified as the fallback.
ATTACK_YAWS = cfg_json.get("attack_yaws") or [-45.0, -22.5, 0.0, 22.5, 45.0]
ATTACK_YAW_TAGS = cfg_json.get("attack_yaw_tags") or ["m45", "m22", "00", "p22", "p45"]
ATTACK_ANIMS = set(cfg_json.get("attack_anims") or ["attack", "skill1", "skill2"])

rig = ns["_rig"]()
meshes = ns["_meshes"](rig)
scn = bpy.context.scene

real_jobs = [j for j in JOBS if "reuse" not in j]
if not real_jobs:
    raise SystemExit("config has no real (non-reuse) jobs to establish the camera from")

# cam_setup() runs ONCE per render and calibrates two things off whatever action
# is active at that moment: the rig's uniform scale (HERO_HEIGHT / bbox height at
# the action's first frame) and, right after, the grounding anchor. Both are then
# held for every job in the run. That is fine while a character renders from one
# .blend, because the first job is its idle - but a character the developer split
# over several files (hanca: spell1 in Hanca1, idle/hit/dead in Hanca2, spell2 in
# Hanca3) renders in several passes, and each pass would otherwise calibrate on
# its OWN first job. Three passes, three scales, one character that changes size
# when it switches animation. "cam_ref_action" pins every pass to the same action
# (the idle) so they share one calibration. Default is the old behaviour, so a
# single-file config is unaffected.
CAM_REF_ACTION = cfg_json.get("cam_ref_action") or real_jobs[0]["src"]
if CAM_REF_ACTION not in bpy.data.actions:
    raise SystemExit(f'cam_ref_action "{CAM_REF_ACTION}" is not an action in this .blend')
print(f"CAM_REF_ACTION::{CAM_REF_ACTION}")
ns["act"](CAM_REF_ACTION)
# Unconditional now that CAM_ELEV always has a value: cfg() only assigns the
# arguments that are not None, so a config with neither frame_fill nor
# resolution still gets exactly what it got before, plus the elevation.
# apply=False because cam_setup() runs on the next line and re-places the
# camera from CAM_ELEV itself.
ns["cfg"](fill=FILL, res=RES, elev=CAM_ELEV, apply=False)
if CAM_SCALE_FACTOR is not None:
    # Measure what cam_setup() is about to measure, then hand it the
    # HERO_HEIGHT that turns into the scale this character is pinned to.
    rig.scale = (1.0, 1.0, 1.0)
    rig.location = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()
    _mn, _mx = ns["_bbox"](meshes, [bpy.context.scene.frame_start])
    _raw_h = _mx.z - _mn.z
    if _raw_h < 1e-4:
        raise SystemExit("cam_scale_factor: rig measures zero height")
    ns["cfg"](hero=CAM_SCALE_FACTOR * _raw_h, apply=False)
    print(f"CAM_SCALE_FACTOR::{CAM_SCALE_FACTOR} raw_h={_raw_h:.4f} "
          f"-> hero_height={CAM_SCALE_FACTOR * _raw_h:.4f}")
ns["cam_setup"]()
if CAM_SCALE_FACTOR is not None:
    _got = rig.scale.x
    if abs(_got - CAM_SCALE_FACTOR) > 1e-3:
        raise SystemExit(f"cam_scale_factor: asked for x{CAM_SCALE_FACTOR}, "
                         f"cam_setup() applied x{_got:.4f}")
if not MEASURE_ONLY:
    ns["check_fit"]()
    ns["phaser_numbers"]()

root = ns["_root_bone"](rig)


def auto_damp_bones(root_bone_name):
    """Derive the leg/hip freeze bone list from the root bone's own name +
    prefix - generalizes the Memfis test's hardcoded plain-"Hips" list to
    any rig (e.g. a Mixamo-retargeted "mixamorig:Hips") without a per-
    character edit. Falls back to the bare suffixes (no prefix) if the root
    bone doesn't end in "Hips" at all (an unusual rig - a config can still
    override via "damp_bones" if this guess is wrong)."""
    suffixes = ["Hips", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot"]
    if root_bone_name.endswith("Hips"):
        prefix = root_bone_name[: -len("Hips")]
        return [prefix + s for s in suffixes]
    return suffixes


DAMP_BONES = cfg_json.get("damp_bones") or auto_damp_bones(root)
print(f"DAMP_BONES::{DAMP_BONES}")

fac = rig.scale.x
home = rig.location.copy()
scn.frame_set(scn.frame_start)
bpy.context.view_layer.update()
anchor = rig.pose.bones[root].head.copy()


def foot_bones():
    """The two foot bones, by the same name-prefix derivation auto_damp_bones()
    uses (plain "LeftFoot" on a Meshy rig, "mixamorig:LeftFoot" on a retargeted
    one). Empty when a rig has neither those nor toe bones - callers must fall
    back rather than assume."""
    prefix = root[:-len("Hips")] if root.endswith("Hips") else ""

    def b(nm):
        return rig.pose.bones.get(prefix + nm) or rig.pose.bones.get(nm)

    for a, c in (("LeftFoot", "RightFoot"), ("LeftToeBase", "RightToeBase")):
        pair = [x for x in (b(a), b(c)) if x is not None]
        if pair:
            return pair
    return []


def feet_world_x():
    """World X of the foot bones' midpoint. Bones, never geometry - which is
    the entire point: a prop or a swinging fringe cannot move a bone."""
    fb = foot_bones()
    if not fb:
        return None
    return sum((rig.matrix_world @ b.head).x for b in fb) / len(fb)


def feet_travel_px(cam, dg, frames, res):
    """Peak-to-peak screen travel of the foot-bone midpoint across a take, in
    native render px, measured with NO correction applied. This is what "auto"
    branches on: small means the feet are planted (an idle) and pinning them is
    safe; large means the take genuinely walks/lunges/falls and pinning them
    would delete that motion. Bones only, so it costs no mesh evaluation."""
    if feet_world_x() is None:
        return None
    xs = []
    for f in frames:
        scn.frame_set(f)
        bpy.context.view_layer.update()
        xs.append(world_to_camera_view(
            scn, cam, Vector((feet_world_x(), 0.0, 0.0))).x * res)
    return max(xs) - min(xs) if xs else None


def screen_uv(cam, dg=None, feet_stride=10, x_mode="bbox"):
    """Ported from render_opcam.py - see that file's own docstring for the
    full derivation/validation history of the GROUNDING math (this is ROUND 3
    of a real multi-attempt fix, since the camera behaviour it corrects for -
    X-only rotation, elevation mixing world-Y/Z into screen-v - is a property
    of sprite_cam_v6.py's camera, not of any one character).

    The v half is unchanged from that port. The u half is now selectable:

      "bbox"     the original - world-X midpoint of the mesh vertex extremes.
                 Correct only for a character whose silhouette extremes ARE
                 its body; a prop or a swinging fringe moves it and the
                 correction then slides the whole rig, feet included. That is
                 not a hypothetical: it is what manufactured Mohan's and
                 Mesna's idle sway, whose source takes move their feet by
                 under 1px across the entire loop.
      "feet"     the foot bones' midpoint. Immune by construction, and the
                 only candidate measured that makes no character worse.
      "p20_trim" midpoint of the 20th/80th percentile of vertex X - extremes
                 with the outliers trimmed. Better than bbox where the fault
                 is genuinely in the extremes, WORSE than bbox on the six
                 characters whose body mass swings while the feet stay put
                 (see the table in x_ref.py).

    v is deliberately left on the mesh minimum: it is what stands the
    character on the ground line, and it carries the same class of fault
    (a cape hem below the feet) - one thing at a time.
    """
    dg = dg or bpy.context.evaluated_depsgraph_get()
    mnx, mxx = 1e9, -1e9
    min_v = 1e9
    xs = [] if x_mode == "p20_trim" else None
    for o in meshes:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        mw = ev.matrix_world
        for i, v in enumerate(me.vertices):
            w = mw @ v.co
            mnx = min(mnx, w.x)
            mxx = max(mxx, w.x)
            if xs is not None and i % 7 == 0:
                xs.append(w.x)
            if i % feet_stride == 0:
                uv = world_to_camera_view(scn, cam, w)
                min_v = min(min_v, uv.y)
        ev.to_mesh_clear()

    x_center = None
    if x_mode == "feet":
        x_center = feet_world_x()
    elif x_mode == "p20_trim" and xs:
        xs.sort()
        def q(f):
            return xs[min(len(xs) - 1, max(0, int(round(f * (len(xs) - 1)))))]
        x_center = (q(0.20) + q(0.80)) / 2.0
    if x_center is None:                      # "bbox", or a rig with no feet
        x_center = (mnx + mxx) / 2.0
    u = world_to_camera_view(scn, cam, Vector((x_center, 0.0, 0.0))).x
    return (u, min_v)


def calibrate_jacobian(cam, dg, eps=0.05, x_mode="bbox"):
    """Ported from render_opcam.py; x_mode threads through because the
    Jacobian has to be measured against the SAME reference the correction
    will then be solved for - calibrating on the bbox and correcting the feet
    would mix two different quantities."""
    home_loc = rig.location.copy()
    base_u, base_v = screen_uv(cam, dg, x_mode=x_mode)
    cols = []
    for axis in ("x", "y", "z"):
        rig.location = home_loc.copy()
        setattr(rig.location, axis, getattr(home_loc, axis) + eps)
        bpy.context.view_layer.update()
        u, v = screen_uv(cam, dg, x_mode=x_mode)
        cols.append(((u - base_u) / eps, (v - base_v) / eps))
    rig.location = home_loc.copy()
    bpy.context.view_layer.update()
    return Matrix(((cols[0][0], cols[1][0], cols[2][0]),
                   (cols[0][1], cols[1][1], cols[2][1])))


def solve_min_norm_correction(J, du, dv):
    """Verbatim from render_opcam.py."""
    r0, r1 = J[0], J[1]
    m00 = r0[0] * r0[0] + r0[1] * r0[1] + r0[2] * r0[2]
    m01 = r0[0] * r1[0] + r0[1] * r1[1] + r0[2] * r1[2]
    m11 = r1[0] * r1[0] + r1[1] * r1[1] + r1[2] * r1[2]
    det = m00 * m11 - m01 * m01
    if abs(det) < 1e-9:
        return Vector((0.0, 0.0, 0.0))
    w0 = (m11 * du - m01 * dv) / det
    w1 = (-m01 * du + m00 * dv) / det
    return Vector((r0[0] * w0 + r1[0] * w1,
                   r0[1] * w0 + r1[1] * w1,
                   r0[2] * w0 + r1[2] * w1))


def render_both_grounded(out_name, base, action_name, base_rig_loc, freeze_legs, ref_mode,
                          frame_start=None, frame_end=None, hide_from=None,
                          x_ref=x_ref_mod.DEFAULT_MODE, keep_height=False):
    """Same as render_opcam.py's function of the same name, generalized with
    an optional per-job `hide_from` ({object name: first frame to hide}) and
    an optional [frame_start, frame_end] sub-range (absolute action-local
    frame numbers) - e.g. to skip a bad windup at the start of a clip. When
    given, scn.frame_start/frame_end are overridden to that range BEFORE the
    grounding pass runs, so "frame0" ref_mode correctly means "the first
    frame of the TRIMMED range", not the action's own untrimmed frame 1.

    ALSO now yaw-variant-aware: when `out_name` is in ATTACK_ANIMS, each
    VIEW is rendered 5x (once per ATTACK_YAWS offset, added to that view's
    own base yaw) into `{out_name}_{tag}` subfolders instead of a single
    `{out_name}` folder - see the ATTACK_YAWS comment above. Every other
    animation renders exactly once per view, byte-identical to before this
    was added. Returns the TOTAL frame count actually written (all views x
    all variants), for the end-of-run report."""
    orig_action = bpy.data.actions[action_name]
    ns["act"](action_name)
    if frame_start is not None:
        scn.frame_start = max(int(orig_action.frame_range[0]), int(frame_start))
    if frame_end is not None:
        scn.frame_end = min(int(orig_action.frame_range[1]), int(frame_end))
    fs, fe = scn.frame_start, scn.frame_end
    dg = bpy.context.evaluated_depsgraph_get()

    if freeze_legs:
        action = orig_action.copy()
        action.name = action_name + "_grounded"
        rig.animation_data.action = action
    else:
        action = orig_action
        rig.animation_data.action = orig_action
    # Blender 5.x "layered actions": assigning .action alone is not enough -
    # the object also needs an explicit .action_slot bound, or the pose never
    # updates at all (every frame renders identically, silently). Blender
    # auto-binds a slot only when it finds one whose identifier matches this
    # rig object (e.g. "OBArmature") - true for every action that has always
    # lived in this rig's own .blend, but NOT for an action merged in from a
    # separately-exported FBX (its slot keeps the identifier of whatever temp
    # object the importer created, e.g. "OBSlot" for zombie's "kick" take),
    # which silently leaves action_slot=None and produces a static "sprite".
    # Bug found + root-caused live via a Blender console probe: with only the
    # plain assignment above, a bone's own position was byte-identical at
    # frame 1 vs frame 100; explicitly binding slots[0] made it vary exactly
    # as the action's own keyframes say it should. Safe for every other
    # action too - each of them has exactly one slot, so this is a no-op.
    if action.slots:
        rig.animation_data.action_slot = action.slots[0]

    mean_quats = None
    if freeze_legs:
        rig.location = base_rig_loc.copy()
        bpy.context.view_layer.update()
        quat_sums = {name: [0.0, 0.0, 0.0, 0.0] for name in DAMP_BONES}
        for f in range(fs, fe + 1):
            scn.frame_set(f)
            bpy.context.view_layer.update()
            for name in DAMP_BONES:
                b = rig.pose.bones[name]
                q = b.rotation_quaternion if b.rotation_mode == 'QUATERNION' else b.rotation_euler.to_quaternion()
                s = quat_sums[name]
                s[0] += q.w; s[1] += q.x; s[2] += q.y; s[3] += q.z
        n = fe - fs + 1
        mean_quats = {}
        for name in DAMP_BONES:
            s = quat_sums[name]
            q = Quaternion((s[0] / n, s[1] / n, s[2] / n, s[3] / n))
            q.normalize()
            mean_quats[name] = q
        print(f"LEG_FREEZE::{out_name}::bones={list(mean_quats.keys())}")

    is_attack = out_name in ATTACK_ANIMS

    def render_one(label, yaw, folder_name):
        """Render exactly one (view, yaw) combo into base/label/folder_name -
        the original per-view body, unchanged, just parameterized so it can
        be called once per view (non-attack) or 5x per view (attack, one per
        ATTACK_YAWS offset). Returns the frame count written."""
        ns["set_yaw"](yaw)
        cam = scn.camera

        rig.location = base_rig_loc.copy()
        bpy.context.view_layer.update()

        # Resolve the horizontal reference for THIS take. "auto" measures the
        # take's own foot travel first (bones only - no mesh evaluation, so a
        # few dozen cheap frames) and refuses to pin the feet of a take that
        # genuinely walks, lunges or falls; see x_ref.py.
        probe = list(range(fs, fe + 1, max(1, (fe - fs) // 15 or 1)))
        travel = (feet_travel_px(cam, dg, probe, ns["RES"])
                  if x_ref == "auto" else None)
        x_mode = x_ref_mod.resolve_mode(x_ref, travel, X_REF_THRESHOLD)
        print(f"X_REF::{folder_name}::{label}::{x_mode}"
              f"::requested={x_ref}"
              f"::feet_travel_px={'-' if travel is None else format(travel, '.2f')}")

        rig.location = base_rig_loc.copy()
        bpy.context.view_layer.update()
        uvs = []
        for f in range(fs, fe + 1):
            scn.frame_set(f)
            bpy.context.view_layer.update()
            uvs.append(screen_uv(cam, dg, x_mode=x_mode))

        if ref_mode == "median":
            us = sorted(uv[0] for uv in uvs)
            vs = sorted(uv[1] for uv in uvs)
            ref_uv = (us[len(us) // 2], vs[len(vs) // 2])
        else:
            ref_uv = uvs[0]

        us_raw = [uv[0] for uv in uvs]
        vs_raw = [uv[1] for uv in uvs]
        print(f"GROUND::{folder_name}::{label}::ref_uv=({ref_uv[0]:.4f},{ref_uv[1]:.4f})"
              f"::u_spread={max(us_raw)-min(us_raw):.4f}::v_spread={max(vs_raw)-min(vs_raw):.4f}")

        J = calibrate_jacobian(cam, dg, x_mode=x_mode)
        outdir = os.path.join(base, label, folder_name)
        os.makedirs(outdir, exist_ok=True)
        for i, f in enumerate(range(fs, fe + 1)):
            scn.frame_set(f)
            # Per-job visibility. A prop parented to a BONE follows that bone
            # wherever the take puts it — in a death animation that can be
            # below the ground line, which would grow the character's SHARED
            # crop box downward and shrink every other animation with it.
            # Keyframing hide_render in the .blend cannot be used for that:
            # object visibility is keyed on the SCENE frame, so it would hide
            # the prop in every other action that reaches the same frame
            # number. Doing it here keeps it scoped to the one job.
            # Only hide_render is set: screen_uv()/check_fit() read `meshes`,
            # which is armature-modifier meshes only, so a bone-parented prop
            # was never part of the grounding or fit measurement anyway.
            for _obj_name, _from in (hide_from or {}).items():
                _o = bpy.data.objects.get(_obj_name)
                if _o is not None:
                    _o.hide_render = (f >= _from)
            bpy.context.view_layer.update()

            if freeze_legs:
                for name in DAMP_BONES:
                    b = rig.pose.bones[name]
                    frozen = mean_quats[name]
                    if b.rotation_mode == 'QUATERNION':
                        b.rotation_quaternion = frozen
                        b.keyframe_insert(data_path="rotation_quaternion", frame=f)
                    else:
                        b.rotation_euler = frozen.to_euler(b.rotation_euler.order)
                        b.keyframe_insert(data_path="rotation_euler", frame=f)
                bpy.context.view_layer.update()

            cur_u, cur_v = screen_uv(cam, dg, x_mode=x_mode)
            du = ref_uv[0] - cur_u
            # a jump keeps its height ("keep_height"): only the horizontal is pinned
            dv = 0.0 if keep_height else ref_uv[1] - cur_v
            d = solve_min_norm_correction(J, du, dv)
            rig.location.x = base_rig_loc.x + d.x
            rig.location.y = base_rig_loc.y + d.y
            rig.location.z = base_rig_loc.z + d.z
            bpy.context.view_layer.update()

            scn.render.filepath = os.path.join(outdir, f"f_{i:04d}")
            bpy.ops.render.render(write_still=True)
            rig.location = base_rig_loc.copy()
        return fe - fs + 1

    total_frames = 0
    for label, base_yaw in VIEWS.items():
        if is_attack:
            for delta, tag in zip(ATTACK_YAWS, ATTACK_YAW_TAGS):
                total_frames += render_one(label, base_yaw + delta, f"{out_name}_{tag}")
        else:
            total_frames += render_one(label, base_yaw, out_name)

    rig.location = base_rig_loc.copy()
    rig.animation_data.action = orig_action
    if orig_action.slots:
        rig.animation_data.action_slot = orig_action.slots[0]
    bpy.context.view_layer.update()
    return total_frames


def measure_job(job):
    src = job["src"]
    ns["act"](src)
    a = bpy.data.actions[src]
    fs = int(job.get("frame_start", math.floor(a.frame_range[0])))
    fe = int(job.get("frame_end", math.floor(a.frame_range[1])))
    scn.frame_set(fs)
    bpy.context.view_layer.update()
    h = rig.pose.bones[root].head
    dx = (h.x - anchor.x) * fac if ns["ANCHOR_XY"] else 0.0
    dy = (h.y - anchor.y) * fac if ns["ANCHOR_XY"] else 0.0
    rig.location.x = home.x - dx
    rig.location.y = home.y - dy
    ns["act"](src)
    scn.frame_start, scn.frame_end = fs, fe
    # check_fit() itself only ever iterates its own hardcoded (YAW_ALLY,
    # YAW_ENEMY) pair (see sprite_cam_v6.py — never hand-edited). To measure
    # every one of N named VIEWS (not just 2), call it once per view with
    # BOTH globals pinned to that view's own yaw — a harmless 2x-redundant
    # scan of one angle, not a wrong one — and take the max across all calls.
    pct = 0.0
    for yaw in VIEWS.values():
        ns["YAW_ALLY"] = ns["YAW_ENEMY"] = yaw
        pct = max(pct, ns["check_fit"](step=2, quiet=True))
    print(f"  {job['out']:<10} src={src:<16} frames={fe-fs+1:<4} max(w,h) = {pct:.1f}%")
    return pct


if MEASURE_ONLY:
    print("\n=== measure_fit (every job, own frame range) ===")
    worst = 0.0
    for job in JOBS:
        if "reuse" in job:
            continue
        pct = measure_job(job)
        worst = max(worst, pct)
    rig.location = home
    bpy.context.view_layer.update()
    print(f"\nWorst case: {worst:.1f}% - pick FRAME_FILL so this stays comfortably under 100%.")
    raise SystemExit(0)

# --- SKIN MASK PASS (--mask) -------------------------------------------------
#
# A second render of the SAME frames where skin is white and everything else is
# black, so the elemental-variant shader (web/src/lib/combat/rampPipeline.js)
# can leave a character's face and hands their own colour.
#
# WHY A RENDER AND NOT A COLOUR TEST. Finding skin by pixel colour was measured
# on four characters and does not work - every axis reverses direction between
# them, and dagerna's skin is the most saturated thing on her while her armour
# is brighter than her face. It does not work on the FLAT source texture either,
# which has no lighting to blame: mesna's six largest colour clusters all sit at
# hue 25-31 degrees and differ only in brightness.
# The model is the only place the answer exists.
#
# WHY VERTEX COLOURS AND NOT A MATERIAL. A first version keyed on a material
# named SKIN_*, which is dead on arrival for this roster: every character is a
# Meshy export with ONE material over the whole body (mesna: 310146 faces, all
# on one slot) and ONE connected shell, so clothing is sculpted into the same
# surface as skin. There is no material to rename and no geometric boundary to
# select along. A painted attribute needs neither.
#
# WHAT THE DEVELOPER DOES, ONCE PER CHARACTER: paint the skin white in Vertex
# Paint, on a colour attribute named "skin" (tools/blender/README.md, 2b).
# Roughly five minutes with a large brush - no image to create, no UVs to fight
# (a Meshy atlas is thousands of disconnected islands), and it follows the
# animation for free because it lives on the geometry. Resolution is not a
# concern: mesna has 155115 vertices over 1.9 m, about 0.57 cm apart, while one
# render pixel covers about 0.4 cm.
#
# A character with no "skin" attribute is SKIPPED with a message, never a crash,
# because most of the roster is clothed and needs no mask.
#
# EVERY GUARANTEE OF ALIGNMENT COMES FROM REUSING THE SAME CODE PATH. The mask
# runs the same job loop, the same grounding, the same camera and the same frame
# ranges as the colour pass; only the materials, the output directory and the
# resolution percentage differ. Nothing about the framing is re-derived here, so
# nothing can drift out of step with it.
# The attribute is called "skin" and it means "DO NOT RECOLOUR". Those are not
# the same thing: longbo's bow and quiver are protected by it and neither is
# skin. The name is kept rather than corrected because it is written into the
# developer's own painted .blend files - renaming it means renaming an attribute
# by hand in every file that already carries one, and getting that wrong is a
# silently unmasked character. So: the name is history, the meaning is here.
MASK_ATTR = mask_mode.MASK_ATTR

# The SECOND painted attribute, in the mask's green channel: which step of the
# elemental recolour a part belongs to (0.1 hair ... 0.5 trims; unpainted is
# the last step, the costume proper). Optional per character and absent on
# every character painted before it existed - a mesh without it reads 0, which
# is exactly "this part is at the last step". See web/src/lib/combat/
# elementRamp.ts for the numbering and tools/blender/README.md (2c) for what
# the designer paints.
STEP_ATTR = mask_mode.STEP_ATTR

# Whole meshes rendered fully white in the mask pass, by object name, without
# any painting at all.
#
# For a PROP this beats painting every time. longbo's bow and quiver are
# separate objects with their own meshes and their own materials, bone-parented
# to LeftHandRing4 and Spine2 - so "protect this object" is a fact the file
# already knows, and naming it cannot leave a strip unpainted the way a brush
# can. Painting stays the answer for anything that is part of the body mesh,
# which is where a boundary has to be drawn by hand because none exists.
MASK_PROTECT = set(cfg_json.get("mask_protect") or [])

# SNAP, the opposite of protect: a prop whose ornament is painted but too fine
# for the pack to carry. A painted region survives the render and the downscale
# only if its INTERIOR is wide enough to keep its own value somewhere; dagerna's
# dagger ornaments are a line on a mesh whose blade carries 5527 vertices, and
# the whole of one version arrived in the packed sheet as ZERO pixels of step 5.
#
# Naming the mesh here marks it in the mask's BLUE channel, which nothing
# downstream reads (rampPipeline.js takes m.r and m.g; threeRamp.ts the same),
# so the packer can tell the prop's pixels from the body's and round the faint
# ones up to a full step. It then clears blue again, and the packed sheet keeps
# the two-channel contract it has always had.
#
# PROTECT AND SNAP CONTRADICT EACH OTHER - one says "never recolour this", the
# other "recolour it more precisely" - so naming a mesh in both is a STOP.
MASK_SNAP = set(cfg_json.get("mask_snap") or [])
# How faint a trace still counts as paint, as an 8-bit green value. PER
# CHARACTER, not a constant: the noise is the step channel's own interpolation
# over the prop's triangles and its downscale into the sheet, so it scales with
# the prop's vertex density and how many pixels it occupies. Measured on an
# unpainted-but-unprotected prop - tools/blender/README.md 2c has the recipe.
MASK_SNAP_THRESHOLD = int(cfg_json.get("mask_snap_threshold") or 0)
MASK_DIR = os.path.join(OUT_DIR, "_mask") if OUT_DIR else None


if MASK_ONLY:
    if not OUT_DIR:
        raise SystemExit("--mask needs an out_dir in the config")
    if mask_mode.enter_mask_mode(MASK_PROTECT, MASK_SNAP, MASK_SNAP_THRESHOLD) == 0:
        # Not an error. Most characters are clothed and never need a mask; the
        # ones that do are the ones with visible LIT skin. The attribute names
        # that DO exist are printed above, so the developer can see what is there
        # instead of guessing why nothing rendered.
        print(f"MASK::SKIPPED::no mesh has a '{MASK_ATTR}' colour attribute - nothing to render")
        raise SystemExit(0)

    # Half resolution, as a PERCENTAGE rather than by editing resolution_x/y:
    # the camera framing is then bit-identical to the colour pass and the mask
    # lines up under the same crop box, just at half the pixel pitch. A mask is
    # a large soft region sampled with a threshold, so half is plenty.
    scn.render.resolution_percentage = 50

    # Standard view transform, or the emission white comes back through
    # Filmic/AgX as mid-grey and the mask stops being a mask.
    scn.view_settings.view_transform = "Standard"
    scn.view_settings.look = "None"
    scn.view_settings.exposure = 0.0
    scn.view_settings.gamma = 1.0

    # RGBA, 8 bits. The mask itself is one channel - every RGB channel holds
    # the same painted value - and the packer writes the shipped sheet as 8-bit
    # grey. The reason not to ask Blender for "BW" here is the ALPHA: Blender
    # has no greyscale-plus-alpha mode, and without alpha a mask frame carries
    # no silhouette, which is the only thing that can prove it was rendered
    # from the same rig at the same camera as the colour frame beside it. Four
    # channels at half resolution, thrown away at pack time, buys that check.
    scn.render.image_settings.file_format = "PNG"
    scn.render.image_settings.color_mode = "RGBA"
    scn.render.image_settings.color_depth = "8"

    # Nothing may add light to a pure-emission scene.
    if scn.world and scn.world.use_nodes:
        for node in scn.world.node_tree.nodes:
            if "Strength" in getattr(node, "inputs", {}):
                node.inputs["Strength"].default_value = 0.0
    for obj in bpy.data.objects:
        if obj.type == "LIGHT":
            obj.hide_render = True

    os.makedirs(MASK_DIR, exist_ok=True)
    OUT_DIR = MASK_DIR
    print(f"MASK::out_dir::{MASK_DIR}")

report = []
for job in JOBS:
    src, out_name = job["src"], job["out"]
    if "reuse" in job:
        report.append({"out": out_name, "reuse_of": job["reuse"]})
        continue

    ns["act"](src)
    a = bpy.data.actions[src]
    scn.frame_set(int(math.floor(a.frame_range[0])))
    bpy.context.view_layer.update()
    h = rig.pose.bones[root].head
    dx = (h.x - anchor.x) * fac if ns["ANCHOR_XY"] else 0.0
    dy = (h.y - anchor.y) * fac if ns["ANCHOR_XY"] else 0.0
    dz = (h.z - anchor.z) * fac if ns["ANCHOR_Z"] else 0.0
    base_loc = Vector((home.x - dx, home.y - dy, home.z - dz))
    rig.location = base_loc.copy()
    ns["act"](src)

    fs_ov = job.get("frame_start")
    fe_ov = job.get("frame_end")
    # Mirror render_both_grounded's OWN clamp rather than re-deriving it. The
    # old version only used the override when BOTH ends were given, so a job
    # with just a frame_start (hanca's spell2) reported the action's untrimmed
    # length while the render wrote the trimmed one - a report that disagreed
    # with the files on disk.
    _ar = bpy.data.actions[src].frame_range
    _fs = max(int(_ar[0]), int(fs_ov)) if fs_ov is not None else int(math.floor(_ar[0]))
    _fe = min(int(_ar[1]), int(fe_ov)) if fe_ov is not None else int(math.floor(_ar[1]))
    n = _fe - _fs + 1
    is_attack_job = out_name in ATTACK_ANIMS
    report.append({
        "out": out_name, "src": src, "frames_per_view_variant": n,
        "attack_yaw_variants": len(ATTACK_YAWS) if is_attack_job else 1,
        "views": len(VIEWS),
        "corr_cm": [round(-dx * 100, 1), round(-dy * 100, 1)],
    })

    total = render_both_grounded(
        out_name, OUT_DIR, src, base_loc,
        freeze_legs=job.get("freeze_legs", False),
        ref_mode=job.get("ref_mode", "frame0"),
        frame_start=fs_ov, frame_end=fe_ov,
        hide_from=job.get("hide_from"),
        x_ref=x_ref_mod.validate_mode(job.get("x_ref", X_REF)),
        keep_height=bool(job.get("keep_height", False)),
    )
    report[-1]["total_frames_written"] = total
    report[-1]["x_ref"] = x_ref_mod.validate_mode(job.get("x_ref", X_REF))
    if job.get("keep_height"):
        report[-1]["keep_height"] = True

# reuse pass: file-copy the reused job's frame folders for every view — and,
# when the SOURCE job was an attack job (ATTACK_ANIMS), all 5 of its own
# ATTACK_YAWS-tagged subfolders too, not just a single plain one (e.g.
# Flena's spell2/spell3 reuse spell1's real multi-yaw render — this is
# what makes them inherit the SAME 5 aim variants for free, with no separate
# render pass).
for job in JOBS:
    if "reuse" not in job:
        continue
    out_name, src_out = job["out"], job["reuse"]
    src_is_attack = src_out in ATTACK_ANIMS
    variant_tags = ATTACK_YAW_TAGS if src_is_attack else [None]
    reuse_frames = 0
    for label in VIEWS.keys():
        for tag in variant_tags:
            suffix = f"_{tag}" if tag else ""
            src_dir = os.path.join(OUT_DIR, label, f"{src_out}{suffix}")
            dst_dir = os.path.join(OUT_DIR, label, f"{out_name}{suffix}")
            if os.path.isdir(dst_dir):
                shutil.rmtree(dst_dir)
            shutil.copytree(src_dir, dst_dir)
            n_copied = len(os.listdir(dst_dir))
            reuse_frames += n_copied
            print(f"REUSE::{out_name}{suffix}::{label}::copied from {src_out}{suffix} ({n_copied} frames)")
    for r in report:
        if r.get("out") == out_name:
            r["total_frames_written"] = reuse_frames
            r["attack_yaw_variants"] = len(ATTACK_YAW_TAGS) if src_is_attack else 1

rig.location = home
bpy.context.view_layer.update()
print("RENDER_CHARACTER_REPORT::" + json.dumps(report))

if MASK_ONLY:
    # A mask pass writes no _render_meta.json: the colour frames are the record
    # of how this character was rendered, and a mask written beside them would
    # only give repack_sheets.py a second, half-resolution answer to the same
    # question. The mask inherits the colour pass's meta by construction.
    print("MASK::DONE::" + MASK_DIR)
    raise SystemExit(0)

# Stamp what these FRAMES were actually rendered with, next to the frames
# themselves. A config is a wish; this file is the record. repack_sheets.py
# reads it back and STOPs when the config has since been edited but the frames
# on disk were made with something else - the pairing a comment in the config
# could only ask for. Merged rather than overwritten, because a character
# rendered in several passes (hanca's three .blend files) writes this file
# once per pass into the same out_dir and each pass only knows its own jobs.
meta_path = os.path.join(OUT_DIR, "_render_meta.json")
meta = {}
if os.path.exists(meta_path):
    try:
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
    except (OSError, ValueError):
        meta = {}
meta.setdefault("jobs", {})
for r in report:
    if "x_ref" in r:
        meta["jobs"][r["out"]] = {"x_ref": r["x_ref"], "src": r.get("src")}
        if r.get("keep_height"):
            meta["jobs"][r["out"]]["keep_height"] = True
for job in JOBS:                       # a reuse job inherits its source's mode
    if "reuse" in job and job["reuse"] in meta["jobs"]:
        meta["jobs"][job["out"]] = dict(meta["jobs"][job["reuse"]],
                                        reuse_of=job["reuse"])
meta["x_ref"] = X_REF
meta["x_ref_auto_threshold_px"] = X_REF_THRESHOLD
meta["face_fix"] = float(FACE_FIX)
meta["frame_fill"] = FILL
meta["cam_elev"] = CAM_ELEV
meta["cam_scale_factor"] = CAM_SCALE_FACTOR
with open(meta_path, "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2, sort_keys=True)
print(f"RENDER_META::{meta_path}::x_ref={X_REF}")
