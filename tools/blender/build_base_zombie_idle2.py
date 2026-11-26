"""Merge a REPLACEMENT idle take into the already-built zombie_base.blend —
same pattern as build_base_zombie.py's own kick-merge (FBX import, keep only
the ONE new action via use_fake_user, delete the duplicate imported objects,
save back). The developer's original idle (mixamo.com.003) had the head
tipped oddly forward/down; this is his own re-export meant to replace it.

The OLD action is left in the file, untouched (park-don't-delete, per this
project's own standing convention) — only the render config's own idle job
is repointed at the new action name (build_base_zombie_idle2's own caller,
i.e. this repo's configs/zombie.json, done separately after this script).

    blender -b --python tools/blender/build_base_zombie_idle2.py -- <zombie_base.blend> <idle_fbx> <new_action_name>
"""
import bpy, sys, json

argv = sys.argv[sys.argv.index("--") + 1:]
BASE_BLEND, IDLE_FBX, NEW_NAME = argv

bpy.ops.wm.open_mainfile(filepath=BASE_BLEND)

before = set(bpy.data.objects)
before_actions = set(bpy.data.actions)

bpy.ops.import_scene.fbx(filepath=IDLE_FBX)

for act in bpy.data.actions:
    act.use_fake_user = True

new_action_objs = [a for a in bpy.data.actions if a not in before_actions]
for a in new_action_objs:
    a.name = NEW_NAME

for o in [o for o in bpy.data.objects if o not in before]:
    bpy.data.objects.remove(o, do_unlink=True)

arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")

info = {
    "armature": arm.name,
    "new_actions": [a.name for a in new_action_objs],
    "all_actions": sorted(a.name for a in bpy.data.actions),
}
print("BASE_ZOMBIE_IDLE2::" + json.dumps(info))
bpy.ops.wm.save_as_mainfile(filepath=BASE_BLEND)
