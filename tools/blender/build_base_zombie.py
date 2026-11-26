"""Build zombie_base.blend FROM the developer's zombie.blend, merging in the
kick animation from his separately-exported "Zombie Kicking.fbx" (the main
file only has 4 actions - mixamo.com through .003 - no dedicated 3rd-attack
take, which is why he sent the kick separately in case the main file was buggy;
the FBX is the REAL source for spell3/3rd attack, not a backup).

Same pattern as build_base2.py (the Memfis test render's own GLB-merge base) but
importing an FBX instead of a GLTF - the imported duplicate armature+mesh are
deleted, only the ONE new action is kept (via use_fake_user, so saving the
.blend doesn't purge it as unused). zombie.blend's own Camera/Light are left
completely alone - render_character.py's camera script (sprite_cam_v6.py)
already manages its own camera/lighting fresh regardless (confirmed via the
memfis pass, which fed its raw source .blend - Camera/Light and all -
straight into render_character.py with zero stripping step and no issue)."""
import bpy, sys, json

argv = sys.argv[sys.argv.index("--") + 1:]
ZOMBIE_BLEND, KICK_FBX, OUT_BLEND = argv

bpy.ops.wm.open_mainfile(filepath=ZOMBIE_BLEND)

before = set(bpy.data.objects)
before_actions = set(bpy.data.actions)

bpy.ops.import_scene.fbx(filepath=KICK_FBX)

# keep every action alive (deleting the imported objects would orphan them,
# and a save purges user-less actions - the bug already hit once, per
# build_base2.py's own comment)
for act in bpy.data.actions:
    act.use_fake_user = True

# rename the newly-imported action to something readable before the
# duplicate-object cleanup (Blender's FBX importer names it
# "Armature|mixamo.com|Layer0" - collides in spirit with the main file's own
# "mixamo.com" naming, so give it an unambiguous name up front)
new_action_objs = [a for a in bpy.data.actions if a not in before_actions]
for a in new_action_objs:
    a.name = "kick"

# delete everything the import added EXCEPT the action
for o in [o for o in bpy.data.objects if o not in before]:
    bpy.data.objects.remove(o, do_unlink=True)

arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")

info = {
    "armature": arm.name,
    "new_actions": [a.name for a in new_action_objs],
    "all_actions": sorted(a.name for a in bpy.data.actions),
}
print("BASE_ZOMBIE::" + json.dumps(info))
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
