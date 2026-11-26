"""Slide a bone-parented prop along its own long axis - the hand keeps its grip,
the prop moves up or down through it.

    blender -b --python tools/blender/prop_slide.py -- \
        <source.blend> <out.blend> <prop-name-substring> <metres> [<action> <frame>]

Written for the lich (2026-10-09). His scythe sits at a different place in
each of his six .blend files (the designer placed it per take), and in the
idle it rested on the floor with its top at his head: 1.01 of his body height
long, against grayet's staff, whose top stands 0.18-0.20 body heights over his
head. The designer asked for the idle's staff and figure at grayet's height,
the staff a little higher if anything.

The move is `matrix_basis @ Translation((0, 0, metres))` - along the prop
OBJECT's own local Z, which is the shaft of a Meshy staff export. It keeps the
parent bone, the parent inverse and the rotation, so the prop still follows the
hand on every frame of every action; only where along the shaft the hand holds
it changes. Prints the prop's and the body's world Z extent at the given frame
of the given action, before and after - that is the check.

The source file is never written.
"""
import bpy, sys
from mathutils import Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT, SUB, METRES = argv[0], argv[1], argv[2], float(argv[3])
ACT = argv[4] if len(argv) > 4 else None
FRAME = int(argv[5]) if len(argv) > 5 else 1

bpy.ops.wm.open_mainfile(filepath=SRC)
if bpy.path.abspath(bpy.data.filepath).lower() == bpy.path.abspath(OUT).lower():
    raise SystemExit("PROP_SLIDE::refusing to overwrite the source file")
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
props = [o for o in bpy.data.objects if o.type == "MESH" and SUB in o.name]
if len(props) != 1:
    raise SystemExit(f"PROP_SLIDE::{len(props)} meshes match {SUB!r}: {[o.name for o in props]}")
prop = props[0]
body = max((o for o in bpy.data.objects if o.type == "MESH" and o is not prop),
           key=lambda o: len(o.data.vertices))
if ACT:
    rig.animation_data.action = bpy.data.actions[ACT]
scn = bpy.context.scene


def z_extent(o):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    zs = [(o.matrix_world @ v.co).z for v in me.vertices]
    ev.to_mesh_clear()
    return min(zs), max(zs)


scn.frame_set(FRAME)
b0, b1 = z_extent(body)
p0, p1 = z_extent(prop)
H = b1 - b0
print(f"PROP_SLIDE::before body z {b0:.3f}..{b1:.3f} prop z {p0:.3f}..{p1:.3f} "
      f"top over head {(p1 - b1) / H:+.3f} H, bottom {(p0 - b0) / H:+.3f} H")
prop.matrix_basis = prop.matrix_basis @ Matrix.Translation((0.0, 0.0, METRES))
scn.frame_set(FRAME)
p0, p1 = z_extent(prop)
print(f"PROP_SLIDE::after  slide {METRES:+.3f} m prop z {p0:.3f}..{p1:.3f} "
      f"top over head {(p1 - b1) / H:+.3f} H, bottom {(p0 - b0) / H:+.3f} H")

for a in bpy.data.actions:
    a.use_fake_user = True
bpy.ops.wm.save_as_mainfile(filepath=OUT, copy=True)
print("PROP_SLIDE::saved", OUT)
