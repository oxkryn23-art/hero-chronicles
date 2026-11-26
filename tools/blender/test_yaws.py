"""Render one quick still per candidate yaw, for empirically determining
FACE_FIX on a new rig (see tools/blender/README.md, section 2a, "Facing" -
never guess this, always render test stills and look at them). Reusable for
any character/camera-script pair.

    blender -b --python tools/blender/test_yaws.py -- <base.blend> <camera_script.py> <outdir> [yaw1,yaw2,...] [ref_action]

Defaults to yaws 0,90,160,180,270,340 (the same spread used for
the Memfis test render) and whatever action is currently active in the file if
`ref_action` is omitted."""
import bpy, sys, os

argv = sys.argv[sys.argv.index("--") + 1:]
BASE_BLEND, SCRIPT_PY, OUT_DIR = argv[0], argv[1], argv[2]
YAWS = [float(y) for y in argv[3].split(",")] if len(argv) > 3 else [0, 90, 160, 180, 270, 340]
REF_ACTION = argv[4] if len(argv) > 4 else None

bpy.ops.wm.open_mainfile(filepath=BASE_BLEND)

ns = {"__name__": "sprite_cam_v6", "__file__": SCRIPT_PY}
with open(SCRIPT_PY, encoding="utf-8") as f:
    exec(compile(f.read(), SCRIPT_PY, "exec"), ns)

rig = ns["_rig"]()
if REF_ACTION:
    ns["act"](REF_ACTION)
ns["cam_setup"]()

os.makedirs(OUT_DIR, exist_ok=True)
scn = bpy.context.scene
for y in YAWS:
    ns["set_yaw"](y)
    scn.render.filepath = os.path.join(OUT_DIR, f"yaw_{int(y)}.png")
    bpy.ops.render.render(write_still=True)
    print(f"YAW_TEST::{y}::{scn.render.filepath}")
