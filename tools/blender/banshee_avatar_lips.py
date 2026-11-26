"""Close the banshee's mouth for her HEAD AVATAR only, as a shape key on a COPY
of her render .blend (2026-10-08, the designer: "the mouth fully closed, no
slit, no lip pushed forward").

    blender -b <copy of Banshee_front.blend> -P tools/blender/banshee_avatar_lips.py -- <out.blend>

Her model has no jaw bone and no shape keys - the open mouth is sculpted into
the mesh - so no pose can close it. This adds one shape key, `mouth_closed`,
at value 1: the upper lip down and the lower lip up, meeting on one line with
no move forward (the lower lip, set ~17 mm further back, slips just behind the
upper one), and the cavity behind them collapsed onto that line. Every number
is a WORLD rest-pose coordinate measured on Banshee_front.blend (the mouth's
profile down the centre line: upper lip edge z 0.7525, opening to 0.7445).

What it cannot do: the upper lip's inner rim is PAINTED light in the texture,
so a thin pale crescent stays between the lips. The shipped avatar is this
render finished by tools/blender/banshee_avatar_retouch.py, which paints that
out. The battle sprites keep her mouth open; they never see this file.

Then render the avatar from <out.blend> (configs/banshee.json `_note_avatar`).
"""
import bpy, sys
import numpy as np
from mathutils import Vector

OUT = sys.argv[sys.argv.index("--") + 1]
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
me_ob = next(o for o in bpy.data.objects if o.type == "MESH")
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
mw = me_ob.matrix_world.copy()
inv = mw.to_3x3().inverted()
me = me_ob.data
co = np.array([(mw @ v.co)[:] for v in me.vertices])
x, y, z = co[:, 0], co[:, 1], co[:, 2]


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


ZM = 0.7488                                   # where the lips meet
UPPER_EDGE, LOWER_TOP = 0.7525, 0.7445        # measured
wx = smooth((0.032 - np.abs(x)) / 0.012)      # full across the mouth, gone 32 mm off the centre
face = (y < -0.035) & (y > -0.12)             # the front surface, not the cavity behind it
up = face & (z >= ZM) & (z < 0.776)
lo = face & (z < ZM) & (z > 0.712)
dz = np.zeros(len(co))
w_up = smooth((0.776 - z) / (0.776 - 0.7535)) * wx
w_lo = smooth((z - 0.712) / (0.7455 - 0.712)) * wx
# the upper lip 1.5 mm past the line and the lower 3.5 mm: they overlap, so no slit shows
dz[up] = (ZM - 0.0015 - UPPER_EDGE) * w_up[up]
dz[lo] = (ZM + 0.0035 - LOWER_TOP) * w_lo[lo]
cavity = (y >= -0.035) & (y < 0.03) & (z > 0.739) & (z < 0.758) & (np.abs(x) < 0.03)
dz[cavity] = (ZM - z[cavity]) * wx[cavity]
print("BANSHEE_LIPS::moved", int((np.abs(dz) > 1e-5).sum()), "cavity", int(cavity.sum()))

if me.shape_keys is None:
    me_ob.shape_key_add(name="Basis", from_mix=False)
sk = me_ob.shape_key_add(name="mouth_closed", from_mix=False)
for i in np.where(np.abs(dz) > 1e-6)[0]:
    sk.data[i].co = me.vertices[i].co + inv @ Vector((0.0, 0.0, float(dz[i])))
sk.value = 1.0
rig.data.pose_position = "POSE"
bpy.ops.wm.save_as_mainfile(filepath=OUT, copy=True)
print("BANSHEE_LIPS::saved", OUT)
