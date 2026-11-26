"""Attach the sword + shield to the biped's hand bones and (optionally) render.

Placement params come in as a JSON blob so iteration never edits this file:
  {
    "sword":  {"bone": "RightHand", "scale": 0.6, "rot": [deg,deg,deg], "off": [x,y,z]},
    "shield": {"bone": "LeftForeArm", "scale": 0.3, "rot": [...], "off": [...]},
    "tests":  [{"name": "front", "az": 0, "frame": 10, "action": "Combat_Stance",
                "ortho": 3.4, "res": [560, 760], "focus": [0, 0.75]}]
  }

Attachment model: a Child Of constraint with an IDENTITY inverse, so the
object's own matrix_basis IS its offset in the bone's pose space:
  world = bone_pose_world @ matrix_basis
which makes the CLI params directly meaningful (rot/off in bone space).
"""
import bpy, sys, json, math
from mathutils import Vector, Euler, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
BLEND, PARAMS_JSON, OUTDIR = argv[0], argv[1], argv[2]
P = json.loads(PARAMS_JSON)

bpy.ops.wm.open_mainfile(filepath=BLEND)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")

# The glTF importer leaves the armature OBJECT at 0.01 scale (rig authored x100).
# CHILD_OF composes world = arm_world @ bone_pose @ basis, so basis inherits that
# 0.01 - divide it back out so CLI scale/off params are in world meters.
ARM_SCALE = arm.matrix_world.to_scale()[0]

def attach(obj_name, spec):
    ob = bpy.data.objects[obj_name]
    for c in list(ob.constraints):
        ob.constraints.remove(c)
    con = ob.constraints.new("CHILD_OF")
    con.target = arm
    con.subtarget = spec["bone"]
    con.inverse_matrix = Matrix.Identity(4)
    rot = Euler([math.radians(a) for a in spec["rot"]], "XYZ").to_matrix().to_4x4()
    off = Vector(spec["off"]) / ARM_SCALE
    ob.matrix_basis = Matrix.Translation(off) @ rot @ Matrix.Scale(spec["scale"] / ARM_SCALE, 4)
    return ob

# Attachment is OPTIONAL: a base built from the designer's own test .blend
# already carries his bone-parented props with his hand-tuned transforms -
# in that case no sword/shield params are passed and NOTHING is re-attached.
if "sword" in P:
    attach("SwordProp", P["sword"])
if "shield" in P:
    attach("ShieldProp", P["shield"])

# --- render setup ------------------------------------------------------------
s = bpy.context.scene
s.render.engine = "BLENDER_EEVEE"
s.render.film_transparent = True
s.render.image_settings.file_format = "PNG"
s.render.image_settings.color_mode = "RGBA"
if hasattr(s, "eevee"):
    s.eevee.taa_render_samples = 16

sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
bpy.context.scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(55), 0, math.radians(25))
sun.data.energy = 3.0
fill = bpy.data.objects.new("fill", bpy.data.lights.new("fill", "SUN"))
bpy.context.scene.collection.objects.link(fill)
fill.rotation_euler = (math.radians(60), 0, math.radians(205))
fill.data.energy = 1.2

cam_data = bpy.data.cameras.new("cam"); cam_data.type = "ORTHO"
cam = bpy.data.objects.new("cam", cam_data)
bpy.context.scene.collection.objects.link(cam)
s.camera = cam

def set_action(name):
    act = bpy.data.actions[name]
    if not arm.animation_data:
        arm.animation_data_create()
    arm.animation_data.action = act
    s.frame_start = 0
    s.frame_end = int(math.ceil(act.frame_range[1]))

def place_cam(az_deg, ortho, focus_xz):
    # camera orbits the vertical axis at `az` degrees, looking horizontally at
    # (focus_x, height focus_z); az 0 = from +Y side, 180 = from -Y side
    a = math.radians(az_deg)
    r = 6.0
    cam.location = Vector((math.sin(a) * r + focus_xz[0], math.cos(a) * r, focus_xz[1]))
    d = Vector((focus_xz[0], 0, focus_xz[1])) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    cam_data.ortho_scale = ortho

for t in P.get("tests", []):
    set_action(t["action"])
    s.frame_set(t["frame"])
    s.render.resolution_x, s.render.resolution_y = t["res"]
    place_cam(t["az"], t["ortho"], t.get("focus", [0, 0.75]))
    s.render.filepath = f"{OUTDIR}/test_{t['name']}.png"
    bpy.ops.render.render(write_still=True)
    print(f"TESTDONE::{t['name']}")

# --- full batch --------------------------------------------------------------
for batch in P.get("batch", []):
    set_action(batch["action"])
    s.render.resolution_x, s.render.resolution_y = batch["res"]
    place_cam(batch["az"], batch["ortho"], batch.get("focus", [0, 0.75]))
    n = s.frame_end + 1
    for f in range(0, n):
        s.frame_set(f)
        s.render.filepath = f"{batch['dir']}/{f + 1:04d}.png"
        bpy.ops.render.render(write_still=True)
    print(f"BATCHDONE::{batch['dir']}::{n}")
