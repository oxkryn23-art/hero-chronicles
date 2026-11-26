"""Take the ROOT bone's horizontal travel out of a take, so it plays in place,
keeping its vertical motion (a jump stays a jump).

    blender -b --python tools/blender/root_in_place.py -- \
        <source.blend> <out.blend> <action>[:axes] ...

    axes   which WORLD axes to pin to the take's first frame: "y" (default,
           toward/away from the camera at yaw 0), "x", or "xy". Never z.

Written for bone golem (2026-10-08): his charged slam (mixamo.com.002) leaps
2.6 m toward the camera. A melee attacker is walked up to its target by the
engine like every other melee monster, and the take's own travel would also
slide him ~0.45 m down the frame (the camera's 10 degree elevation) and snap
him back when the idle resumes. The designer's call: the leap in place, its
height kept.

Per action it writes a COPY named `<action>.inplace` in which the root bone's
world position on the pinned axes equals the first frame's, keyed on every
frame. Every other bone is a child of the root, so the whole figure moves
with it; the feet then step on the spot instead of travelling. The source
file is never written and every original action stays in the output under
its own name. Prints INPLACE:: lines with the root's travel before and after,
which are the check.
"""
import bpy, sys

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
SPECS = []
for s in argv[2:]:
    name, _, axes = s.partition(":")
    axes = axes or "y"
    if not axes or any(a not in "xy" for a in axes):
        raise SystemExit(f"INPLACE::axes must be x, y or xy, got {axes!r}")
    SPECS.append((name, axes))

bpy.ops.wm.open_mainfile(filepath=SRC)
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
pb = rig.pose.bones
root = next(b for b in rig.data.bones if b.parent is None).name
scn = bpy.context.scene
IDX = {"x": 0, "y": 1}


def frames_of(action):
    s, e = action.frame_range
    return list(range(int(s), int(e) + 1))


def root_world(action):
    rig.animation_data.action = action
    out = []
    for f in frames_of(action):
        scn.frame_set(f)
        out.append((rig.matrix_world @ pb[root].matrix).copy())
    return out


def span(mats, i):
    v = [m.translation[i] for m in mats]
    return max(v) - min(v)


for name, axes in SPECS:
    src = bpy.data.actions[name]
    before = root_world(src)
    pin = before[0].translation.copy()
    mats = []
    for mw in before:
        m = mw.copy()
        for a in axes:
            m.translation[IDX[a]] = pin[IDX[a]]
        mats.append(rig.matrix_world.inverted() @ m)

    new = src.copy()
    new.name = name + ".inplace"
    new.use_fake_user = True
    rig.animation_data.action = new
    bone = pb[root]
    prev_q = None
    for f, m in zip(frames_of(src), mats):
        scn.frame_set(f)
        bone.matrix = m
        bpy.context.view_layer.update()
        if bone.rotation_mode == "QUATERNION":
            q = bone.rotation_quaternion.copy()
            if prev_q is not None:
                q.make_compatible(prev_q)
            bone.rotation_quaternion = q
            prev_q = q
            bone.keyframe_insert("rotation_quaternion", frame=f)
        else:
            bone.keyframe_insert("rotation_euler", frame=f)
        bone.keyframe_insert("location", frame=f)

    after = root_world(new)
    print(f"INPLACE::{name}->{new.name} axes={axes} "
          f"travel x {span(before, 0):.3f}->{span(after, 0):.3f} "
          f"y {span(before, 1):.3f}->{span(after, 1):.3f} "
          f"z {span(before, 2):.3f}->{span(after, 2):.3f}")

for a in bpy.data.actions:
    a.use_fake_user = True
bpy.ops.wm.save_as_mainfile(filepath=OUT, copy=True)
print("INPLACE::saved", OUT)
