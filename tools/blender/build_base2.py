"""Build base2.blend FROM the developer's hand-rigged test .blend.

His file already has the sword + shield BONE-parented to RightHand/LeftHand
with his own hand-tuned local transforms - those objects are kept byte-exact
(never re-attached, never re-normalized). What his file lacks is the full
action set (it only has Combat_Stance + walking_man), so the merged-animations
GLB is imported just to STEAL its actions, and the duplicate character it
brings along is deleted.
"""
import bpy, sys, json

argv = sys.argv[sys.argv.index("--") + 1:]
ZKOUSKA, CHAR_GLB, OUT_BLEND = argv

bpy.ops.wm.open_mainfile(filepath=ZKOUSKA)

before = set(bpy.data.objects)
before_actions = set(bpy.data.actions)

bpy.ops.import_scene.gltf(filepath=CHAR_GLB)

# keep every action alive (deleting the imported objects would orphan them,
# and a save purges user-less actions - the bug already hit once)
for act in bpy.data.actions:
    act.use_fake_user = True

# delete everything the import added EXCEPT the actions
for o in [o for o in bpy.data.objects if o not in before]:
    bpy.data.objects.remove(o, do_unlink=True)

arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")

# drop his NLA track + the designer's own Camera/Light (place.py adds its own
# ortho camera + sun/fill, matching the first batch's lighting)
if arm.animation_data:
    for tr in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(tr)
for name in ("Camera", "Light"):
    ob = bpy.data.objects.get(name)
    if ob:
        bpy.data.objects.remove(ob, do_unlink=True)

new_actions = sorted(a.name for a in bpy.data.actions if a not in before_actions)
info = {
    "armature": arm.name,
    "new_actions": new_actions,
    "all_actions": sorted(a.name for a in bpy.data.actions),
    "objects": [(o.name, o.type, o.parent_type if o.parent else None, o.parent_bone or None) for o in bpy.data.objects],
}
print("BASE2::" + json.dumps(info))
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
