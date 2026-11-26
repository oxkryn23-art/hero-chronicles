"""Diagnostic: replay the SAME cam_setup + per-action anchor correction as
render_opcam.py, but call check_fit() on EVERY action's full frame range
(his own check_fit() was only ever run once, against idle) to find the true
worst-case width/height % before committing to a re-render."""
import bpy, sys, math, json

argv = sys.argv[sys.argv.index("--") + 1:]
BASE_BLEND, SCRIPT_PY = argv[0], argv[1]

bpy.ops.wm.open_mainfile(filepath=BASE_BLEND)
ns = {"__name__": "sprite_cam_v6", "__file__": SCRIPT_PY}
with open(SCRIPT_PY, encoding="utf-8") as f:
    exec(compile(f.read(), SCRIPT_PY, "exec"), ns)

JOBS = [
    ("Combat_Stance", "idle"),
    ("Attack", "attack"),
    ("Hit_Reaction_1", "hit"),
    ("Left_Slash", "spell1"),
    ("Double_Combo_Attack", "spell2"),
    ("Sword_Judgment", "spell3"),
]

FILL = float(argv[2]) if len(argv) > 2 else None

rig = ns["_rig"]()
scn = bpy.context.scene
ns["act"](JOBS[0][0])
if FILL is not None:
    ns["cfg"](fill=FILL, apply=False)
ns["cam_setup"]()

root = ns["_root_bone"](rig)
fac = rig.scale.x
home = rig.location.copy()
scn.frame_set(scn.frame_start)
bpy.context.view_layer.update()
anchor = rig.pose.bones[root].head.copy()

results = []
for src, out_name in JOBS:
    ns["act"](src)
    a = bpy.data.actions[src]
    scn.frame_set(int(math.floor(a.frame_range[0])))
    bpy.context.view_layer.update()
    h = rig.pose.bones[root].head
    dx = (h.x - anchor.x) * fac if ns["ANCHOR_XY"] else 0.0
    dy = (h.y - anchor.y) * fac if ns["ANCHOR_XY"] else 0.0
    dz = (h.z - anchor.z) * fac if ns["ANCHOR_Z"] else 0.0
    rig.location.x = home.x - dx
    rig.location.y = home.y - dy
    rig.location.z = home.z - dz
    ns["act"](src)
    pct = ns["check_fit"](step=2, quiet=True)
    results.append({"out": out_name, "src": src, "max_pct": round(pct, 1)})
    print(f"  {out_name:<10} max(w,h) = {pct:.1f}%")

rig.location = home
bpy.context.view_layer.update()
print("MEASURE::" + json.dumps(results))
