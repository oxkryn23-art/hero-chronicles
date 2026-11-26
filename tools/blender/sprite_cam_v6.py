"""
===============================================================================
 sprite_cam_v6.py — sprite pipeline for Overlord Rising
===============================================================================

 NEW SINCE v5: animation trims and sub-clips (CLIPS / SUBCLIPS)

 HOW TO RUN
 ----------
   Text Editor -> Open -> this file -> Run Script
   Type only short commands into the CONSOLE.

 FULL RUN
 --------
   go("aqua")

 ANIMATION TRIMS
 ---------------
 1) TRIM A WHOLE ANIMATION — in CLIPS below, or at runtime:
      clip("hit", 0, 40)        # only frames 0-40 of hit are rendered
      clip("hit", None)         # remove the trim

 2) SUB-CLIP AS A SEPARATE ANIMATION — in SUBCLIPS below, or at runtime:
      subclip("cast_impact", "cast_01", 20, 45)
      -> creates a cast_impact/ folder next to cast_01/

 3) FINDING THE RANGE — before you start rendering:
      act("cast_01")
      look(20, 45)              # sets the timeline to the range, play it with Space
      look()                    # back to the whole animation

 4) ONE-OFF RENDER OF A SUB-CLIP (without writing it to the config):
      render_clip("cast_01", 20, 45, "cast_impact")

 Overview of what will be rendered:
      plan()
===============================================================================
"""

import bpy, os, re, math, builtins
from mathutils import Vector, Matrix

# ==============================  CONFIG  ====================================

HERO_HEIGHT = 1.70
REF_HEIGHT  = 2.00
FRAME_FILL  = 0.88

CAM_ELEV    = 22.0
CAM_DIST    = 10.0

YAW_ALLY    = 160.0
YAW_ENEMY   = 340.0
FACE_FIX    = 0.0

RES         = 1024
SAMPLES     = 32
TARGET_PX   = 310

OUT         = os.path.join(os.path.expanduser("~"), "Downloads", "sprites")

MAKE_LIGHTS = True
GROUND      = True
GROUND_SCAN = True
ALLOW_FLOAT = False

TRIM_LAST   = 1
ANCHOR_REF  = "idle"
ANCHOR_XY   = True
ANCHOR_Z    = False

# --- TRIMS ----------------------------------------------------------------
# Trim of a whole animation. None or a missing key = the whole animation.
#   "hit": (0, 40)      -> only frames 0-40 of hit are rendered
#   "dead": (0, None)   -> None means "to the end"
CLIPS = {
    # "hit": (0, 40),
}

# Sub-clip as an EXTRA, separate animation. The original stays.
#   "output_name": ("source_action", start, end)
SUBCLIPS = {
    # "cast_impact": ("cast_01", 20, 45),
}
# ---------------------------------------------------------------------------

ROOT_HINTS  = ["Hips", "mixamorig:Hips", "Root", "root", "Pelvis", "pelvis"]
SKIP_ACTION = ["tpose", "apose", "rest"]

RENAME_MAP = {
    "idle": "idle", "dead": "dead", "death": "dead",
    "slap_reaction": "hit", "hit": "hit", "damage": "hit",
    "soell_cast": "cast_01", "spell_cast": "cast_01", "cast": "cast_01",
    "attack": "attack_01", "walk": "walk", "run": "run", "victory": "victory",
}

PIVOT_NAME  = "SPRITE_PIVOT"
CAM_NAME    = "SPRITE_CAM"

# =============================================================================


def _ortho():
    return REF_HEIGHT / FRAME_FILL


def _aim_z():
    return REF_HEIGHT * 0.5


def _rig():
    sel = [o for o in bpy.context.selected_objects if o.type == 'ARMATURE']
    if sel:
        return sel[0]
    rigs = [o for o in bpy.data.objects if o.type == 'ARMATURE']
    if not rigs:
        raise RuntimeError("No armature in the scene.")
    if len(rigs) > 1:
        raise RuntimeError(f"{len(rigs)} armatures — click to select the right one.")
    return rigs[0]


def _meshes(rig):
    out = []
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        if o.parent == rig:
            out.append(o)
            continue
        for m in o.modifiers:
            if m.type == 'ARMATURE' and m.object == rig:
                out.append(o)
                break
    return out


def _act_fcurves(act):
    """Fcurves from both legacy and layered actions (Blender 4.4+)."""
    fc = getattr(act, "fcurves", None)
    if fc is not None:
        return list(fc)
    out = []
    for layer in getattr(act, "layers", []):
        for strip in getattr(layer, "strips", []):
            cbs = getattr(strip, "channelbags", None)
            if cbs is not None:
                for cb in cbs:
                    out.extend(cb.fcurves)
            else:
                for slot in getattr(act, "slots", []):
                    cb = strip.channelbag(slot)
                    if cb:
                        out.extend(cb.fcurves)
    return out


def _root_bone(rig):
    for c in ROOT_HINTS:
        if c in rig.pose.bones:
            return c
    return min(rig.pose.bones, key=lambda b: len(b.parent_recursive)).name


def _bbox(meshes, frames):
    scn = bpy.context.scene
    mn = Vector((1e9,) * 3)
    mx = Vector((-1e9,) * 3)
    for f in frames:
        scn.frame_set(f)
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        for o in meshes:
            ev = o.evaluated_get(dg)
            me = ev.to_mesh()
            mw = ev.matrix_world
            for v in me.vertices:
                w = mw @ v.co
                for i in range(3):
                    mn[i] = min(mn[i], w[i])
                    mx[i] = max(mx[i], w[i])
            ev.to_mesh_clear()
    return mn, mx


def _frames(step=3):
    scn = bpy.context.scene
    fr = list(range(scn.frame_start, scn.frame_end + 1, max(1, step)))
    return fr or [scn.frame_start]


def _actions():
    return [a for a in sorted(bpy.data.actions, key=lambda x: x.name)
            if not any(k in a.name.lower() for k in SKIP_ACTION)]


def _range_of(action_name):
    """Resulting frame range for an action — taking CLIPS and TRIM_LAST into account."""
    a = bpy.data.actions.get(action_name)
    if a is None:
        return None, None
    s, e = a.frame_range
    fs = int(math.floor(s))
    fe = int(math.ceil(e)) - TRIM_LAST
    c = CLIPS.get(action_name)
    if c:
        cs, ce = c
        if cs is not None:
            fs = max(fs, int(cs))
        if ce is not None:
            fe = min(fe, int(ce))
    return fs, max(fs, fe)


# -----------------------------------------------------------------------------
#  TRIMS
# -----------------------------------------------------------------------------

def clip(action_name, start=0, end=None):
    """Trim a whole animation. clip("hit", 0, 40) / clip("hit", None) = remove."""
    if start is None:
        CLIPS.pop(action_name, None)
        print(f"  trim '{action_name}' removed")
    else:
        CLIPS[action_name] = (start, end)
        fs, fe = _range_of(action_name)
        print(f"  '{action_name}' -> frames {fs}-{fe}  ({fe-fs+1} frames)")
    return CLIPS


def subclip(out_name, source, start, end):
    """Sub-clip as an extra, separate animation. subclip("cast_impact","cast_01",20,45)"""
    if source not in bpy.data.actions:
        print(f"  source action '{source}' does not exist. act() lists them.")
        return
    SUBCLIPS[out_name] = (source, start, end)
    print(f"  '{out_name}'  <-  {source} frames {start}-{end}  ({end-start+1} frames)")
    return SUBCLIPS


def look(start=None, end=None):
    """Set the timeline to a range for a visual check. look() = the whole animation."""
    rig = _rig()
    a = rig.animation_data.action if rig.animation_data else None
    if a is None:
        print("  no active action")
        return
    scn = bpy.context.scene
    if start is None:
        s, e = a.frame_range
        scn.frame_start = int(math.floor(s))
        scn.frame_end = int(math.ceil(e))
    else:
        scn.frame_start = int(start)
        scn.frame_end = int(end if end is not None else scn.frame_end)
    scn.frame_set(scn.frame_start)
    bpy.context.view_layer.update()
    print(f"  {a.name}: timeline {scn.frame_start}-{scn.frame_end}"
          f"  ({scn.frame_end-scn.frame_start+1} frames) — play it with Space")


def plan():
    """Overview of what will be rendered."""
    print("\n  RENDER PLAN")
    print("  " + "-" * 56)
    total = 0
    for a in _actions():
        fs, fe = _range_of(a.name)
        n = fe - fs + 1
        s, e = a.frame_range
        full = int(math.ceil(e)) - int(math.floor(s)) + 1
        mark = f"  (trimmed from {full})" if a.name in CLIPS else ""
        print(f"   {a.name:<20} {fs:>4}-{fe:<4} = {n:>4} frames{mark}")
        total += n
    for name, (src, s, e) in SUBCLIPS.items():
        n = e - s + 1
        print(f"   {name:<20} {s:>4}-{e:<4} = {n:>4} frames  (sub-clip of {src})")
        total += n
    print("  " + "-" * 56)
    print(f"   total {total} frames x 2 angles = {total*2} PNG")
    print(f"   atlas at {RES}px: {math.ceil(total*2/(4096//RES)**2)} pages of 4096x4096")
    print()


# -----------------------------------------------------------------------------
#  ACTIONS
# -----------------------------------------------------------------------------

def clean_names():
    print("\n  RENAMING")
    n = 0
    for a in bpy.data.actions:
        core = a.name.split("|")[1] if "|" in a.name else a.name
        low = core.lower()
        new = next((v for k, v in RENAME_MAP.items() if k in low), None)
        if new is None:
            new = re.sub(r'[^a-z0-9_]+', '_', low).strip('_')
        if new and new != a.name:
            print(f"   {a.name[:44]:<46} ->  {new}")
            a.name = new
            n += 1
    if n == 0:
        print("   (nothing to rename)")
    print()
    return n


def act(name=None, start=None, end=None):
    """Switch the action and set the frame range (including the CLIPS trim)."""
    rig = _rig()
    acts = sorted(bpy.data.actions, key=lambda x: x.name)

    if name is None:
        cur = rig.animation_data.action if rig.animation_data else None
        print("\n  ACTIONS")
        for i, a in enumerate(acts):
            s, e = a.frame_range
            mark = "  <-" if a is cur else ""
            cl = f"  [trim {CLIPS[a.name]}]" if a.name in CLIPS else ""
            skip = " [skip]" if any(k in a.name.lower() for k in SKIP_ACTION) else ""
            print(f"   {i}: {a.name:<24} {int(s):>4}-{int(e):<4}{cl}{skip}{mark}")
        print()
        return

    if isinstance(name, int):
        name = acts[name].name
    a = bpy.data.actions.get(name)
    if a is None:
        print(f"  '{name}' does not exist. act() lists them.")
        return

    if rig.animation_data is None:
        rig.animation_data_create()
    rig.animation_data.action = a

    scn = bpy.context.scene
    if start is not None:
        fs, fe = int(start), int(end if end is not None else a.frame_range[1])
    else:
        fs, fe = _range_of(name)
    scn.frame_start = fs
    scn.frame_end = fe
    scn.frame_set(fs)
    bpy.context.view_layer.update()
    print(f"  {a.name}  frames {fs}-{fe}")
    return a


def check_start():
    rig = _rig()
    keep = rig.animation_data.action if rig.animation_data else None
    scn = bpy.context.scene
    root = _root_bone(rig)
    print(f"\n  START POSITION OF '{root}' ON THE FIRST FRAME")
    print("  " + "-" * 54)
    rows = []
    for a in _actions():
        if rig.animation_data is None:
            rig.animation_data_create()
        rig.animation_data.action = a
        scn.frame_set(int(a.frame_range[0]))
        bpy.context.view_layer.update()
        w = rig.matrix_world @ rig.pose.bones[root].head
        rows.append((a.name, w))
        print(f"   {a.name:<24} x={w.x:+.3f}  y={w.y:+.3f}  z={w.z:+.3f}")
    if rows:
        dx = max(r[1].x for r in rows) - min(r[1].x for r in rows)
        dy = max(r[1].y for r in rows) - min(r[1].y for r in rows)
        print("  " + "-" * 54)
        print(f"   spread: x {dx*100:.1f} cm,  y {dy*100:.1f} cm")
        if max(dx, dy) > 0.05:
            print("   -> render_hero() aligns this automatically")
        else:
            print("   OK")
    print()
    if keep:
        rig.animation_data.action = keep
        scn.frame_set(scn.frame_start)
        bpy.context.view_layer.update()


# -----------------------------------------------------------------------------
#  CAMERA
# -----------------------------------------------------------------------------

def cfg(hero=None, ref=None, fill=None, elev=None, res=None, target=None,
        out=None, trim=None, float_ok=None, anchor=None, apply=True):
    global HERO_HEIGHT, REF_HEIGHT, FRAME_FILL, CAM_ELEV, RES
    global TARGET_PX, OUT, TRIM_LAST, ALLOW_FLOAT, ANCHOR_REF
    ch = False
    if hero     is not None: HERO_HEIGHT = float(hero); ch = True
    if ref      is not None: REF_HEIGHT  = float(ref);  ch = True
    if fill     is not None: FRAME_FILL  = float(fill); ch = True
    if elev     is not None: CAM_ELEV    = float(elev); ch = True
    if res      is not None: RES         = int(res);    ch = True
    if target   is not None: TARGET_PX   = int(target)
    if out      is not None: OUT         = str(out)
    if trim     is not None: TRIM_LAST   = int(trim)
    if anchor   is not None: ANCHOR_REF  = str(anchor)
    if float_ok is not None: ALLOW_FLOAT = bool(float_ok); ch = True

    print(f"\n  HERO {HERO_HEIGHT:.2f} m   REF {REF_HEIGHT:.2f} m"
          f"   FILL {FRAME_FILL:.2f}   ELEV {CAM_ELEV:.1f}deg")
    print(f"  RES {RES}   TARGET_PX {TARGET_PX}   TRIM {TRIM_LAST}"
          f"   ANCHOR '{ANCHOR_REF}'")
    print(f"  OUT  {OUT}")
    print(f"  ->   ortho {_ortho():.4f}\n")

    if ch and apply and bpy.data.objects.get(PIVOT_NAME):
        cam_setup()


def cam_setup():
    """Pivot, camera, lights, scale, grounding. RUN ONLY ONCE (on idle)."""
    rig = _rig()
    meshes = _meshes(rig)
    if not meshes:
        raise RuntimeError("No mesh bound to the rig.")

    piv = bpy.data.objects.get(PIVOT_NAME)
    if piv is None:
        piv = bpy.data.objects.new(PIVOT_NAME, None)
        piv.empty_display_type = 'PLAIN_AXES'
        piv.empty_display_size = 0.5
        bpy.context.scene.collection.objects.link(piv)
    piv.location = (0, 0, 0)
    piv.rotation_euler = (0, 0, 0)
    piv.scale = (1, 1, 1)

    for t in [rig] + [m for m in meshes if m.parent is None]:
        if t.parent != piv:
            mw = t.matrix_world.copy()
            t.parent = piv
            t.matrix_parent_inverse = Matrix.Identity(4)
            t.matrix_world = mw
    bpy.context.view_layer.update()

    rig.scale = (1.0, 1.0, 1.0)
    rig.location = (0.0, 0.0, 0.0)
    bpy.context.view_layer.update()

    mn, mx = _bbox(meshes, [bpy.context.scene.frame_start])
    raw_h = mx.z - mn.z
    if raw_h < 1e-4:
        raise RuntimeError("Model height is zero.")
    factor = (HERO_HEIGHT / raw_h) if HERO_HEIGHT else 1.0
    rig.scale = (factor, factor, factor)
    bpy.context.view_layer.update()

    frames = _frames() if GROUND_SCAN else [bpy.context.scene.frame_start]
    mn, mx = _bbox(meshes, frames)
    height = mx.z - mn.z

    if GROUND and not ALLOW_FLOAT:
        rig.location.x -= (mn.x + mx.x) * 0.5
        rig.location.y -= (mn.y + mx.y) * 0.5
        rig.location.z -= mn.z
        bpy.context.view_layer.update()

    cam = bpy.data.objects.get(CAM_NAME)
    if cam is None:
        cd = bpy.data.cameras.new(CAM_NAME)
        cam = bpy.data.objects.new(CAM_NAME, cd)
        bpy.context.scene.collection.objects.link(cam)
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = _ortho()
    cam.data.shift_x = 0.0
    cam.data.shift_y = 0.0
    cam.data.clip_start = 0.01
    cam.data.clip_end = CAM_DIST * 4.0

    e = math.radians(CAM_ELEV)
    cam.location = (0.0, -CAM_DIST * math.cos(e), _aim_z() + CAM_DIST * math.sin(e))
    cam.rotation_euler = (math.radians(90.0) - e, 0.0, 0.0)
    bpy.context.scene.camera = cam
    bpy.context.view_layer.update()

    if MAKE_LIGHTS:
        _lights()
    _render_settings()

    print("\n  " + "-" * 58)
    print(f"  Meshy export   : {raw_h:.3f} m   (raw height, means nothing)")
    print(f"  scaled         : x{factor:.4f}  ->  {HERO_HEIGHT:.2f} m")
    print(f"  ortho scale    : {_ortho():.4f}   (reference {REF_HEIGHT:.2f} m)")
    print(f"  occupies       : {100.0 * height / _ortho():.1f} % of the frame height")
    print("  " + "-" * 58)
    set_yaw(YAW_ALLY)
    return rig, piv, cam


def set_yaw(y):
    piv = bpy.data.objects.get(PIVOT_NAME)
    if piv is None:
        raise RuntimeError("Pivot missing — run cam_setup().")
    piv.rotation_euler.z = math.radians(y + FACE_FIX)
    bpy.context.view_layer.update()
    print(f"  yaw = {y}")


def check_fit(step=3, quiet=False):
    rig = _rig()
    meshes = _meshes(rig)
    cam = bpy.data.objects.get(CAM_NAME)
    piv = bpy.data.objects.get(PIVOT_NAME)
    if not cam or not piv:
        raise RuntimeError("Run cam_setup() first.")

    scn = bpy.context.scene
    keep = piv.rotation_euler.z
    mxx = mxy = 0.0
    lowest = 1e9

    for y in (YAW_ALLY, YAW_ENEMY):
        piv.rotation_euler.z = math.radians(y + FACE_FIX)
        for f in _frames(step):
            scn.frame_set(f)
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            inv = cam.matrix_world.inverted()
            for o in meshes:
                ev = o.evaluated_get(dg)
                me = ev.to_mesh()
                mw = ev.matrix_world
                for v in me.vertices:
                    w = mw @ v.co
                    lowest = min(lowest, w.z)
                    p = inv @ w
                    mxx = max(mxx, abs(p.x))
                    mxy = max(mxy, abs(p.y))
                ev.to_mesh_clear()

    piv.rotation_euler.z = keep
    scn.frame_set(scn.frame_start)
    bpy.context.view_layer.update()

    o = _ortho()
    w = 100.0 * (2.0 * mxx) / o
    h = 100.0 * (2.0 * mxy) / o

    if not quiet:
        print("\n  " + "-" * 52)
        print(f"  frame width    : {w:5.1f} %")
        print(f"  frame height   : {h:5.1f} %")
        print(f"  floor          : z = {lowest:+.4f} m")
        if abs(lowest) > 0.01 and not ALLOW_FLOAT:
            print("  !! floating / sinking")
        if max(w, h) > 100.0:
            print(f"  !! OVERFLOWS — cfg(hero={HERO_HEIGHT*0.9:.2f})")
        else:
            print("  OK")
        print("  " + "-" * 52)
    return max(w, h)


def phaser_numbers(target=None):
    t = target or TARGET_PX
    o = _ortho()
    e = math.radians(CAM_ELEV)
    ratio = HERO_HEIGHT * math.cos(e) / o
    ground = (1.0 + (_aim_z() * math.cos(e)) / (o * 0.5)) / 2.0
    scale = t / (RES * ratio)

    print("\n  " + "=" * 52)
    print("   FOR PHASER")
    print("  " + "=" * 52)
    print(f"   const FRAME_PX       = {RES};")
    print(f"   const CHAR_RATIO     = {ratio:.3f};")
    print(f"   const HERO_TARGET_PX = {t};")
    print(f"   const GROUND_RATIO   = {ground:.3f};")
    print(f"   // sprite.setScale({scale:.4f});")
    print(f"   // sprite.setOrigin(0.5, {ground:.3f});")
    print("  " + "-" * 52)
    print(f"   character in frame: {RES*ratio:.0f} px of {RES} px")
    if scale > 1.0:
        print(f"   !! scale > 1 — raise the resolution:  cfg(res={RES*2})")
    print("  " + "=" * 52 + "\n")
    return scale


# -----------------------------------------------------------------------------
#  RENDER
# -----------------------------------------------------------------------------

def render_both(name="anim", out=None):
    scn = bpy.context.scene
    base = out or OUT
    for label, yaw in (("back", YAW_ALLY), ("front", YAW_ENEMY)):
        set_yaw(yaw)
        scn.render.filepath = os.path.join(base, name, label, "f_")
        print(f"    {label}  ({scn.frame_start}-{scn.frame_end})")
        bpy.ops.render.render(animation=True, write_still=False)


def render_clip(source, start, end, out_name=None, char=None, out=None):
    """One-off render of a sub-clip, without writing it to the config."""
    name = out_name or f"{source}_{start}_{end}"
    base = os.path.join(out or OUT, char) if char else (out or OUT)
    act(source, start, end)
    print(f"  sub-clip '{name}'  <-  {source} {start}-{end}")
    render_both(name, base)


def render_hero(char, out=None):
    """Render every animation, trims and sub-clips included, aligned to the reference."""
    rig = _rig()
    base = os.path.join(out or OUT, char)
    scn = bpy.context.scene

    names = [a.name for a in _actions()]
    if not names:
        raise RuntimeError("No actions to render.")
    names.sort(key=lambda n: (0 if ANCHOR_REF in n.lower() else 1, n))

    jobs = [(n, n, None, None) for n in names]
    for out_name, (src, s, e) in SUBCLIPS.items():
        if src in bpy.data.actions:
            jobs.append((out_name, src, s, e))
        else:
            print(f"  !! subclip '{out_name}': source '{src}' does not exist")

    print(f"\n{'=' * 60}")
    print(f"  {char} — {len(jobs)} outputs")
    print(f"{'=' * 60}")

    act(names[0])
    cam_setup()
    check_fit()
    phaser_numbers()

    root = _root_bone(rig)
    fac = rig.scale.x
    home = rig.location.copy()
    scn.frame_set(scn.frame_start)
    bpy.context.view_layer.update()
    anchor = rig.pose.bones[root].head.copy()
    print(f"  anchor '{root}' from animation '{names[0]}'\n")

    for i, (out_name, src, s, e) in enumerate(jobs, 1):
        act(src, s, e)
        # anchor on the FIRST frame of the source action, not of the sub-clip
        a = bpy.data.actions[src]
        scn.frame_set(int(math.floor(a.frame_range[0])))
        bpy.context.view_layer.update()
        h = rig.pose.bones[root].head
        dx = (h.x - anchor.x) * fac if ANCHOR_XY else 0.0
        dy = (h.y - anchor.y) * fac if ANCHOR_XY else 0.0
        dz = (h.z - anchor.z) * fac if ANCHOR_Z else 0.0
        rig.location.x = home.x - dx
        rig.location.y = home.y - dy
        rig.location.z = home.z - dz
        act(src, s, e)
        tag = f"  (sub-clip of {src})" if out_name != src else ""
        print(f"  [{i}/{len(jobs)}] {out_name}   correction "
              f"({-dx*100:+.1f}, {-dy*100:+.1f}) cm{tag}")
        render_both(out_name, base)

    rig.location = home
    bpy.context.view_layer.update()
    print(f"\n{'=' * 60}")
    print(f"  DONE -> {base}")
    print(f"{'=' * 60}\n")


def go(char="hero", out=None):
    clean_names()
    check_start()
    plan()
    render_hero(char, out)


# -----------------------------------------------------------------------------

def _lights():
    specs = [
        ("SPR_KEY",  4.0, (58,  0, -38), (1.00, 0.97, 0.92)),
        ("SPR_FILL", 1.6, (72,  0,  55), (0.80, 0.86, 1.00)),
        ("SPR_RIM",  3.0, (105, 0, 175), (0.85, 0.90, 1.00)),
    ]
    for name, energy, rot, col in specs:
        ob = bpy.data.objects.get(name)
        if ob is None:
            ld = bpy.data.lights.new(name, type='SUN')
            ob = bpy.data.objects.new(name, ld)
            bpy.context.scene.collection.objects.link(ob)
        ob.data.type = 'SUN'
        ob.data.energy = energy
        ob.data.color = col
        ob.data.angle = math.radians(8)
        ob.location = (0, 0, 3)
        ob.rotation_euler = tuple(math.radians(a) for a in rot)


def _render_settings():
    scn = bpy.context.scene
    try:
        scn.render.engine = 'BLENDER_EEVEE_NEXT'
    except TypeError:
        scn.render.engine = 'BLENDER_EEVEE'
    try:
        scn.eevee.taa_render_samples = SAMPLES
    except Exception:
        pass
    scn.render.resolution_x = RES
    scn.render.resolution_y = RES
    scn.render.resolution_percentage = 100
    scn.render.film_transparent = True
    scn.render.image_settings.file_format = 'PNG'
    scn.render.image_settings.color_mode = 'RGBA'
    try:
        scn.view_settings.view_transform = 'Standard'
    except Exception:
        pass


# -----------------------------------------------------------------------------

for _n in ("go", "plan", "clip", "subclip", "look", "clean_names", "act",
           "check_start", "cfg", "cam_setup", "set_yaw", "check_fit",
           "phaser_numbers", "render_both", "render_clip", "render_hero",
           "_rig", "_act_fcurves", "_root_bone"):
    setattr(builtins, _n, globals()[_n])

print("\n" + "=" * 62)
print("  sprite_cam_v6.py LOADED")
print("=" * 62)
print(f"  OUT = {OUT}")
print("-" * 62)
print("  go(\"aqua\")                 everything at once")
print("  plan()                     what will be rendered")
print("  look(20, 45)               preview a range on the timeline")
print("  clip(\"hit\", 0, 40)         trim a whole animation")
print("  subclip(\"cast_impact\", \"cast_01\", 20, 45)")
print("=" * 62 + "\n")
