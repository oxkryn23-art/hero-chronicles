"""Copy an action with a span of its frames taken out, the rest closed up.

    blender -b --python tools/blender/cut_frames.py -- \
        <source.blend> <out.blend> <action> <first> <last> [<suffix>]

Writes `<action><suffix>` (default ".cut"): every key at frames first..last
(inclusive) removed, every key after `last` moved left by (last - first + 1).
Mixamo takes carry a key on every frame, so the cut is exact - frame first-1
is followed directly by frame last+1, and nothing is interpolated across the
gap that was not already a neighbour of it.

Written for the lich's spell1 (2026-10-09): the designer wanted his cast
"shortened by 10-15 frames so it reads as a quick autoattack"; the take holds
the cast pose almost still for ~25 frames (f85-109, under 1.3 cm a frame), and
twelve of those are what goes. A frame_start/frame_end trim cannot do this: it
only cuts the ends, and the ends are the wind-up and the return.

The source file is never written; the original action stays (park, don't
delete).
"""
import bpy, sys

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, NAME, FIRST, LAST = argv[0], argv[1], argv[2], int(argv[3]), int(argv[4])
SUFFIX = argv[5] if len(argv) > 5 else ".cut"
if LAST < FIRST:
    raise SystemExit("CUT::last < first")

bpy.ops.wm.open_mainfile(filepath=SRC)
if bpy.path.abspath(bpy.data.filepath).lower() == bpy.path.abspath(OUT).lower():
    raise SystemExit("CUT::refusing to overwrite the source file")
src = bpy.data.actions[NAME]
new = src.copy()
new.name = NAME + SUFFIX
new.use_fake_user = True
gap = LAST - FIRST + 1


def fcurves_of(action):
    out = []
    for layer in action.layers:
        for strip in layer.strips:
            for cb in strip.channelbags:
                out.extend(cb.fcurves)
    return out


fcs = fcurves_of(new)
if not fcs:
    raise SystemExit("CUT::no fcurves found")
removed = 0
for fc in fcs:
    keep = [(k.co[0], k.co[1], k.interpolation) for k in fc.keyframe_points
            if not (FIRST - 0.5 <= k.co[0] <= LAST + 0.5)]
    removed += len(fc.keyframe_points) - len(keep)
    fc.keyframe_points.clear()
    fc.keyframe_points.add(len(keep))
    for kp, (x, y, interp) in zip(fc.keyframe_points, keep):
        kp.co = (x - gap if x > LAST else x, y)
        kp.interpolation = interp
        kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
    fc.update()
s, e = src.frame_range
new.frame_range = (s, e - gap)
new.use_frame_range = True
print(f"CUT::{NAME}->{new.name} removed f{FIRST}..f{LAST} ({gap} frames, {removed} keys over "
      f"{len(fcs)} curves); range {s:.0f}..{e:.0f} -> {s:.0f}..{e - gap:.0f}")

for a in bpy.data.actions:
    a.use_fake_user = True
bpy.ops.wm.save_as_mainfile(filepath=OUT, copy=True)
print("CUT::saved", OUT)
