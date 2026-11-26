"""Turn a take that plays rotated away from the camera back to face it the way
the idle does, by rotating the ROOT bone about the world vertical axis.

    blender -b --python tools/blender/straighten_facing.py -- \
        <source.blend> <out.blend> <ref_action> <action>[:mode[:upper_weight]] ...

    mode          "perframe" (default) or "constant"
    upper_weight  how much the shoulders count against the hips when the
                  body's facing is measured, 0..1 (default 0.6)

Written for banshee (2026-10-08): both her spell takes are played turned
~55 degrees to screen-left, and .001 swings a further ~150 degrees during the
cast, while her idle and hit stand square to the camera. The designer's call
was to straighten them so she casts facing the player for the whole take.

What it does, per action:
  1. measures the body's facing on every frame - the left->right axis of the
     hips (LeftUpLeg -> RightUpLeg) and of the shoulders (LeftArm -> RightArm),
     projected onto the ground and averaged as angles, weighted by
     `upper_weight` - and the SAME measure over the reference action (the
     idle), whose circular mean is the target;
  2. "constant": one rotation, target minus the take's mean facing;
     "perframe": target minus each frame's facing, unwrapped and smoothed
     with a Gaussian (sigma 4 frames) so the correction itself cannot jitter;
  3. writes a COPY of the action named `<action>.front` in which the root
     bone is rotated by that angle about the world Z axis through its own
     head, keyed on every frame. Nothing else is touched: every other bone is
     a child of the root, so the whole figure turns with it.

The source file is never written. Every original action stays in the output
file under its own name (park, don't delete); the render config points its
jobs at the `.front` copies. Prints STRAIGHTEN:: lines with the measured
facing before and after, which are the check.

A per-frame correction turns the WHOLE body, feet included: where a take
twists the torso over planted feet, straightening the torso swings the feet
instead. Look at the rendered frames before choosing the mode.
"""
import bpy, sys, math
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, REF = argv[0], argv[1], argv[2]
SPECS = []
for s in argv[3:]:
    parts = s.split(":")
    SPECS.append((parts[0], parts[1] if len(parts) > 1 else "perframe",
                  float(parts[2]) if len(parts) > 2 else 0.6))

bpy.ops.wm.open_mainfile(filepath=SRC)
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
pb = rig.pose.bones
root = next(b for b in rig.data.bones if b.parent is None).name
prefix = root[:-len("Hips")] if root.endswith("Hips") else ""
scn = bpy.context.scene


def head(n):
    return rig.matrix_world @ pb[prefix + n].head


def axis_angle(a, b):
    d = head(b) - head(a)
    return math.atan2(d.y, d.x)


def circ_mean(angles, weights=None):
    weights = weights or [1.0] * len(angles)
    s = sum(w * math.sin(a) for a, w in zip(angles, weights))
    c = sum(w * math.cos(a) for a, w in zip(angles, weights))
    return math.atan2(s, c)


def wrap(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def facing(upper):
    return circ_mean([axis_angle("LeftUpLeg", "RightUpLeg"),
                      axis_angle("LeftArm", "RightArm")], [1.0 - upper, upper])


def frames_of(action):
    s, e = action.frame_range
    return list(range(int(s), int(e) + 1))


def measure(action, upper):
    rig.animation_data.action = action
    out = []
    for f in frames_of(action):
        scn.frame_set(f)
        out.append(facing(upper))
    return out


def smooth_unwrapped(vals, sigma=4.0):
    un = [vals[0]]
    for v in vals[1:]:
        un.append(un[-1] + wrap(v - un[-1]))
    r = int(3 * sigma)
    k = [math.exp(-(i * i) / (2 * sigma * sigma)) for i in range(-r, r + 1)]
    sm = []
    for i in range(len(un)):
        acc = wsum = 0.0
        for j, w in zip(range(i - r, i + r + 1), k):
            jj = min(max(j, 0), len(un) - 1)
            acc += w * un[jj]
            wsum += w
        sm.append(acc / wsum)
    return sm


ref_action = bpy.data.actions[REF]
for name, mode, upper in SPECS:
    target = circ_mean(measure(ref_action, upper))
    src = bpy.data.actions[name]
    before = measure(src, upper)
    if mode == "constant":
        corr = [wrap(target - circ_mean(before))] * len(before)
    elif mode == "perframe":
        sm = smooth_unwrapped(before)
        corr = [wrap(target - v) for v in sm]
    else:
        raise SystemExit(f"STRAIGHTEN::unknown mode {mode!r}")

    # Pass 1, on the untouched source: the corrected root matrix per frame.
    rig.animation_data.action = src
    mats = []
    for f, th in zip(frames_of(src), corr):
        scn.frame_set(f)
        mw = rig.matrix_world @ pb[root].matrix
        p = mw.translation.copy()
        rot = Matrix.Translation(p) @ Matrix.Rotation(th, 4, "Z") @ Matrix.Translation(-p)
        mats.append(rig.matrix_world.inverted() @ rot @ mw)

    # Pass 2, on the copy: key exactly those matrices on every frame.
    new = src.copy()
    new.name = name + ".front"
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

    after = measure(new, upper)
    dev_b = [math.degrees(wrap(v - target)) for v in before]
    dev_a = [math.degrees(wrap(v - target)) for v in after]
    print(f"STRAIGHTEN::{name}->{new.name} mode={mode} upper={upper} "
          f"target={math.degrees(target):.2f} "
          f"before off-front min/max {min(dev_b):+.1f}/{max(dev_b):+.1f} "
          f"after {min(dev_a):+.1f}/{max(dev_a):+.1f} "
          f"correction {math.degrees(min(corr)):+.1f}..{math.degrees(max(corr)):+.1f}")

for a in bpy.data.actions:
    a.use_fake_user = True
bpy.ops.wm.save_as_mainfile(filepath=OUT, copy=True)
print("STRAIGHTEN::saved", OUT)
