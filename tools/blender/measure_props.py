"""Occupancy of the BONE-PARENTED PROPS, in the same units `check_fit` reports.

Why this exists: `check_fit()` and
`screen_uv()` in sprite_cam_v6.py only look at meshes carrying an ARMATURE
MODIFIER. A prop parented to a BONE -- a sword, a shovel, a quiver, a hair
mass -- has no such modifier, so neither can see it, and
`render_character.py --measure` inherits that blind spot. The result is a
`frame_fill` that reads comfortable while the prop renders off the canvas,
with nothing reporting it.

So this measures the props, and you take the max against `--measure`'s own
body number. It is deliberately not a widened check_fit: that iterates every
vertex of every mesh at every sampled frame, which on a 300k-vertex body is
minutes per job. A bone-parented prop is RIGID -- it only ever gets
transformed, never deformed -- so its 8 bounding-box corners are not an
approximation of its extent, they are exactly it.

WHAT THIS DOES NOT CHANGE: the camera is still calibrated on the BODY.
`cam_setup()` runs against the unmodified mesh list, so the character's scale
still comes from the character (rule 6b -- a prop above the head would
otherwise shrink the body to make room for it). Only the fit CHECK is widened.

Usage:
  blender -b --python tools/blender/measure_props.py -- <config.json> [step]
"""
import bpy, sys, json, math
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
CONFIG_PATH = argv[0]
STEP = int(argv[1]) if len(argv) > 1 else 3

with open(CONFIG_PATH, encoding="utf-8") as f:
    cfg = json.load(f)

bpy.ops.wm.open_mainfile(filepath=cfg["base_blend"])

ns = {"__name__": "sprite_cam_v6", "__file__": cfg["camera_script"]}
with open(cfg["camera_script"], encoding="utf-8") as f:
    exec(compile(f.read(), cfg["camera_script"], "exec"), ns)

ns["FACE_FIX"] = float(cfg.get("face_fix", 0.0))
VIEWS = cfg.get("views") or {"Back": ns["YAW_ALLY"], "Front": ns["YAW_ENEMY"]}
JOBS = [j for j in cfg["jobs"] if "reuse" not in j]
if not JOBS:
    raise SystemExit("config has no real (non-reuse) jobs")

rig = ns["_rig"]()
scn = bpy.context.scene
body = ns["_meshes"](rig)

# Calibrate on the BODY, exactly as the real render does.
ns["act"](JOBS[0]["src"])
if cfg.get("frame_fill") is not None or cfg.get("resolution") is not None:
    ns["cfg"](fill=cfg.get("frame_fill"), res=cfg.get("resolution"), apply=False)
ns["cam_setup"]()

props = [o for o in bpy.data.objects if o.type == "MESH" and o not in body]
for p in props:
    print(f"PROPFIT::PROP::{p.name}::bone={p.parent_bone or '-'}")
if not props:
    print("PROPFIT::NOTE::no bone-parented prop -- nothing for this pass to add")
    print("PROPFIT::END")
    raise SystemExit(0)

cam = bpy.data.objects[ns["CAM_NAME"]]
piv = bpy.data.objects[ns["PIVOT_NAME"]]
ortho = ns["_ortho"]()


def prop_pct(job):
    a = bpy.data.actions[job["src"]]
    fs = int(job.get("frame_start", math.floor(a.frame_range[0])))
    fe = int(job.get("frame_end", math.floor(a.frame_range[1])))
    ns["act"](job["src"])
    scn.frame_start, scn.frame_end = fs, fe
    keep = piv.rotation_euler.z
    mxx = mxy = 0.0
    worst = None
    for yaw in VIEWS.values():
        piv.rotation_euler.z = math.radians(yaw + ns["FACE_FIX"])
        for f in range(fs, fe + 1, STEP):
            scn.frame_set(f)
            bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get()
            inv = cam.matrix_world.inverted()
            for o in props:
                ev = o.evaluated_get(dg)
                mw = ev.matrix_world
                for c in ev.bound_box:
                    p = inv @ (mw @ Vector(c))
                    if abs(p.x) > mxx or abs(p.y) > mxy:
                        cand = max(100.0 * 2 * abs(p.x) / ortho, 100.0 * 2 * abs(p.y) / ortho)
                        if worst is None or cand > worst[0]:
                            worst = (cand, o.name, f, yaw)
                    mxx = max(mxx, abs(p.x))
                    mxy = max(mxy, abs(p.y))
    piv.rotation_euler.z = keep
    w = 100.0 * (2.0 * mxx) / ortho
    h = 100.0 * (2.0 * mxy) / ortho
    return max(w, h), w, h, worst


print("\n=== prop occupancy (same units as check_fit) ===")
overall = 0.0
for job in JOBS:
    pct, w, h, worst = prop_pct(job)
    who = f"{worst[1]} @f{worst[2]} yaw{worst[3]:.0f}" if worst else "-"
    flag = "  <-- OVER FRAME" if pct > 100.0 else ""
    print(f"  {job['out']:<12} props w={w:6.1f}% h={h:6.1f}%   worst: {who}{flag}")
    overall = max(overall, pct)

fill = cfg.get("frame_fill") or ns["FRAME_FILL"]
print(f"\nWorst prop occupancy: {overall:.1f}%  (at frame_fill {fill})")
if overall > 0:
    print(f"frame_fill that puts the PROPS at 95%: {fill * 95.0 / overall:.3f}")
print("PROPFIT::END")
