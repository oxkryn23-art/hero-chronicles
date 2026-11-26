"""Merge a REPLACEMENT idle take into a fresh skeleton_base.blend, built from
the designer's own raw skeleton.blend — same pattern as
build_base_zombie_idle2.py (FBX import, keep only the ONE new action via
use_fake_user, delete the duplicate imported objects, save). The developer's
"head weirdly down" complaint (and the FBX he sent to fix it, "Zombie Idle
(2).fbx") turned out to be about SKELETON, not zombie — confirmed by a
bone-name-match check: the FBX's 52 fcurve bones all matched skeleton's own
65-bone rig 1:1 (mixamorig: prefix, same Mixamo convention), same as it
matched zombie's own rig — Mixamo bone naming is standardized across
characters exported with the same auto-rigger settings, so the SAME idle
take can be merged onto either armature cleanly.

Deliberately writes a NEW skeleton_base.blend rather than mutating the
developer's own raw skeleton.blend in place (skeleton.json's "base_blend" is
repointed at this new file separately) — mirrors zombie_base.blend's own
role as a project-generated intermediate, kept distinct from any raw export
the developer hands over.

The original 5 skeleton actions are left in the file, untouched
(park-don't-delete) — only skeleton.json's own idle job is repointed at the
new action name, done separately after this script.

    blender -b --python tools/blender/build_base_skeleton_idle2.py -- <raw_skeleton.blend> <idle_fbx> <new_action_name> <out_blend>
"""
import bpy, sys, json

argv = sys.argv[sys.argv.index("--") + 1:]
RAW_BLEND, IDLE_FBX, NEW_NAME, OUT_BLEND = argv

bpy.ops.wm.open_mainfile(filepath=RAW_BLEND)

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
print("BASE_SKELETON_IDLE2::" + json.dumps(info))
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
