"""Turn bones by a constant angle about their own X axis in EVERY action, on
top of what each action does (additive), and save the result as a copy.

    blender -b --python tools/blender/bone_offset.py -- \
        <source.blend> <out.blend> <bone>:<degrees> [<bone>:<degrees> ...] [--skip <action>,<action>]
        [--ramp <action>:<start>:<frames> ...]

    bone     a pose bone's name without the rig's prefix (Head, Neck, ...)
    degrees  about the bone's own X axis; NEGATIVE lifts the face of a Mixamo
             rig (its Y runs up the bone and Z out of the face, so +X tips Y
             towards Z - forward and down)
    --skip   actions left exactly as they are
    --ramp   that action takes the full offset up to frame <start> and lets it
             go to nothing over the next <frames> frames (smoothstep), so a
             take that should not keep it still begins where the idle left it

Written for bone golem (2026-10-09, the designer: "the head is bowed too
far; turn Head (and maybe Neck) up for good, in every action, the
animation otherwise unchanged"). His idle carries the head bone 22-30
degrees forward of vertical and his face 26 degrees under the horizon,
while the camera looks down at him from 10 degrees above.

The designer chose Head -18 (idle +26 -> +8 degrees) and left the hit and
the death out (2026-10-09): both already throw the head back, and with the
offset his skull disappeared behind his shoulders in the hit.
That left the head jumping as the idle handed over to the DEATH - its first
rendered frame (f26) carries the head at +31 against the idle's new +8 - and
the designer asked for the offset to fade out over its first frames
(2026-10-09): `--ramp` from that frame over 32 source frames, what the packed
sheet shows as its first 7 (f26 +31 -> +13, then the take as it was). The HIT
needs none and takes none: its first rendered frame (f14) already carries
the head at +7.6, the idle's own +8 - its jump was against the OLD idle - and
ramped it would have jumped 18 degrees back (measured, and looked at).

Per action and per frame of its range, the bone's local rotation becomes
`animated @ offset` - the offset applied in the bone's own animated frame, so
whatever the take does to the head still happens, from a raised start - and
is keyed on that frame. Every other channel is untouched. The source file is
never written; the actions keep their names, so a render config pointing at
them renders the turned head. Prints OFFSET:: lines with each action's
frame count and the bone's mean forward tilt before and after - the check.
"""
import bpy, sys, math
from mathutils import Quaternion

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
SPECS, SKIP, RAMP = [], set(), {}
rest = argv[2:]
while rest:
    s = rest.pop(0)
    if s == "--skip":
        SKIP.update(a for a in rest.pop(0).split(",") if a)
        continue
    if s == "--ramp":
        act, start, frames = rest.pop(0).rsplit(":", 2)
        RAMP[act] = (int(start), max(1, int(frames)))
        continue
    name, _, deg = s.partition(":")
    SPECS.append((name, float(deg)))

bpy.ops.wm.open_mainfile(filepath=SRC)
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
pb = rig.pose.bones
root = next(b for b in rig.data.bones if b.parent is None).name
prefix = root[:-len("Hips")] if root.endswith("Hips") else ""
scn = bpy.context.scene
for name, _ in SPECS:
    if prefix + name not in pb:
        raise SystemExit(f"OFFSET::no bone {prefix + name}")


def frames_of(action):
    s, e = action.frame_range
    return list(range(int(s), int(e) + 1))


def tilt(bone):
    """How far the bone leans toward the camera (-Y) from vertical, degrees."""
    y = (rig.matrix_world @ pb[bone].matrix).to_3x3().normalized().col[1]
    return math.degrees(math.atan2(-y.y, y.z))


def mean_tilt(action, bone):
    rig.animation_data.action = action
    if action.slots:
        rig.animation_data.action_slot = action.slots[0]
    vals = []
    for f in frames_of(action):
        scn.frame_set(f)
        vals.append(tilt(bone))
    return sum(vals) / len(vals)


offsets = [(prefix + n, math.radians(d)) for n, d in SPECS]
watch = prefix + SPECS[0][0]
for name in list(SKIP) + list(RAMP):
    if name not in bpy.data.actions:
        raise SystemExit(f"OFFSET::--skip/--ramp names no action {name}")
if SKIP & set(RAMP):
    raise SystemExit("OFFSET::an action cannot be both skipped and ramped")


def share(action, f):
    """How much of the offset frame `f` of `action` takes: all of it, or its --ramp's smoothstep down."""
    if action.name not in RAMP:
        return 1.0
    start, frames = RAMP[action.name]
    t = min(1.0, max(0.0, (f - start) / frames))
    return 1.0 - t * t * (3.0 - 2.0 * t)


def tilt_at(action, bone, f):
    rig.animation_data.action = action
    if action.slots:
        rig.animation_data.action_slot = action.slots[0]
    scn.frame_set(f)
    return tilt(bone)
for action in list(bpy.data.actions):
    if action.name in SKIP:
        print(f"OFFSET::{action.name} skipped, tilt {mean_tilt(action, watch):+.1f}")
        continue
    before = mean_tilt(action, watch)
    ramp_before = [tilt_at(action, watch, f) for f in (RAMP[action.name][0], sum(RAMP[action.name]))] if action.name in RAMP else None
    # read every frame's animated local rotations first, then key the offset ones
    rig.animation_data.action = action
    if action.slots:
        rig.animation_data.action_slot = action.slots[0]
    want = []
    for f in frames_of(action):
        scn.frame_set(f)
        want.append([(n, pb[n].rotation_quaternion.copy()) for n, _ in offsets])
    for f, rots in zip(frames_of(action), want):
        k = share(action, f)
        for (n, q), (_, rad) in zip(rots, offsets):
            if pb[n].rotation_mode != "QUATERNION":
                raise SystemExit(f"OFFSET::{n} is not in quaternion mode")
            pb[n].rotation_quaternion = q @ Quaternion((1.0, 0.0, 0.0), rad * k)
            pb[n].keyframe_insert("rotation_quaternion", frame=f)
    after = mean_tilt(action, watch)
    print(f"OFFSET::{action.name} frames={len(frames_of(action))} {watch} tilt {before:+.1f} -> {after:+.1f}")
    if ramp_before:
        s, fr = RAMP[action.name]
        a0, a1 = tilt_at(action, watch, s), tilt_at(action, watch, s + fr)
        print(f"OFFSET::{action.name} ramp from f{s} over {fr}: tilt at f{s} {ramp_before[0]:+.1f} -> {a0:+.1f}, "
              f"at f{s + fr} {ramp_before[1]:+.1f} -> {a1:+.1f}")

for a in bpy.data.actions:
    a.use_fake_user = True
bpy.ops.wm.save_as_mainfile(filepath=OUT, copy=True)
print("OFFSET::saved", OUT)
