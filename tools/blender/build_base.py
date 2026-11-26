"""Build the reusable base .blend for the original Memfis test render pipeline.

Imports the Meshy biped (character + merged animations), deletes the stray
Icosphere, imports the sword + shield props and NORMALIZES their local spaces
so later placement is trivial:

  sword : grip point at origin, blade axis = +Y (tip toward +Y)
  shield: face centre at origin, face normal = +Y, height along +Z

Saves everything into base.blend - placement/parenting happens in a later,
fast-loading step so the 35MB glTF import cost is paid exactly once.
"""
import bpy, sys, json, math
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
CHAR_GLB, SWORD_GLB, SHIELD_GLB, OUT_BLEND = argv

bpy.ops.wm.read_factory_settings(use_empty=True)

# --- character + animations --------------------------------------------------
bpy.ops.import_scene.gltf(filepath=CHAR_GLB)
for o in list(bpy.data.objects):
    if o.name.startswith("Icosphere"):
        bpy.data.objects.remove(o, do_unlink=True)

arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
# actions must be assignable directly - drop any NLA tracks the importer made,
# and give every action a fake user or the save purges the now-unlinked ones
if arm.animation_data:
    for tr in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(tr)
for act in bpy.data.actions:
    act.use_fake_user = True

char_objs = set(bpy.data.objects)

def import_prop(path, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before and o.type == "MESH"]
    ob = new[0]
    ob.name = name
    return ob

def farthest_pair(ob):
    """(a, b) world-space endpoints of the mesh's longest axis - two passes."""
    vs = [ob.matrix_world @ v.co for v in ob.data.vertices]
    c = sum(vs, Vector()) / len(vs)
    a = max(vs, key=lambda v: (v - c).length_squared)
    b = max(vs, key=lambda v: (v - a).length_squared)
    return a, b

def rot_between(src: Vector, dst: Vector) -> Matrix:
    return src.rotation_difference(dst).to_matrix().to_4x4()

# --- sword: blade axis -> +Y, grip at origin ---------------------------------
sword = import_prop(SWORD_GLB, "SwordProp")
a, b = farthest_pair(sword)
# the tip is the low-Z end (verified on this asset: grip renders at high Z)
tip, pommel = (a, b) if a.z < b.z else (b, a)
blade_axis = (tip - pommel).normalized()
length = (tip - pommel).length
# grip = a bit above the pommel, where a fist would close under the crossguard
grip = pommel + blade_axis * (length * 0.14)
R = rot_between(blade_axis, Vector((0, 1, 0)))
sword.matrix_world = R @ Matrix.Translation(-grip) @ sword.matrix_world
bpy.context.view_layer.objects.active = sword
sword.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
sword.select_set(False)

# --- shield: face normal -> +Y (already true for this asset), centre at origin
shield = import_prop(SHIELD_GLB, "ShieldProp")
vs = [shield.matrix_world @ v.co for v in shield.data.vertices]
centre = sum(vs, Vector()) / len(vs)
shield.matrix_world = Matrix.Translation(-centre) @ shield.matrix_world
bpy.context.view_layer.objects.active = shield
shield.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
shield.select_set(False)

# --- report ------------------------------------------------------------------
info = {
    "bones": [b.name for b in arm.data.bones],
    "actions": {a.name: [round(a.frame_range[0]), round(a.frame_range[1])] for a in bpy.data.actions},
    "sword_len": round(length, 3),
    "sword_dims_after": [round(d, 3) for d in sword.dimensions],
    "shield_dims_after": [round(d, 3) for d in shield.dimensions],
}
for bn in ("RightHand", "LeftHand", "LeftForeArm", "RightForeArm"):
    bone = arm.data.bones.get(bn)
    if bone:
        head = arm.matrix_world @ bone.head_local
        tail = arm.matrix_world @ bone.tail_local
        info[bn] = {"head": [round(v, 3) for v in head], "tail": [round(v, 3) for v in tail]}

print("BASEINFO::" + json.dumps(info))
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
