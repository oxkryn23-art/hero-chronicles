"""How far a character's PROP lifts its body over the floor, per frame of its
death take, measured on the model itself - what measure.py cannot see.

    python tools/dead_drop/blender_lift.py      # writes tools/dead_drop/model_lift.json
    python tools/dead_drop/measure.py           # then folds it into deadDrop.json

WHY (2026-10-12, the designer: "after the kill the lich dies in the air again,
somewhere in the middle, instead of falling to the ground where he stood").
render_character.py's grounding pins every frame's lowest point - of ALL the
meshes - to the ground line. A prop that is its own object (the lich's scythe,
the death knight's sword, the gravedigger's shovel, Longbo's bow) goes through
the floor while its owner still stands, kneels or sits, and its tip is what
gets pinned: the lich's feet 8-33 px over the floor while he staggers, 89 px as
he sits back. measure.py measures only the frames where the figure LIES (its
lying gate), so the table had 0 there. Here the model answers it directly:

  above[i] = lowest point of the body mesh - lowest point of all meshes,
             on frame i, in packed-sheet px

projected the way the render's camera sees it (orthographic, CAM_ELEV over the
floor, the view's yaw + face_fix). The body is the mesh with the most vertices;
every other visible mesh is a prop. px per metre comes from frame 0's height in
the packed sheet; a sheet whose model height does not match its frames within
HEIGHT_TOL px on every frame (a different .blend, a view mapping this does not
know) is left out and printed - never guessed.

The render pins the lowest point of all to the frame's bottom row, so the
body's own bottom is that row less `above`; measure.py puts it on the ground.

Needs Blender 5.2 and the designer's source .blend files (each dead config's
base_blend). Re-run after a death take is re-rendered, with measure.py.
"""
import json, math, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BLENDER = r"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe"
CONFIGS = os.path.join(ROOT, "tools", "blender", "configs")
PACKED = os.path.join(ROOT, "web", "public", "sprites", "packed")
OUT = os.path.join(ROOT, "tools", "dead_drop", "model_lift.json")
CAM_ELEV = 10.0           # render_character.py's DEFAULT_CAM_ELEV; every dead take is rendered with it
YAW_BACK, YAW_FRONT = 160.0, 340.0   # sprite_cam_v6.py YAW_ALLY / YAW_ENEMY, a config without "views"
HEIGHT_TOL = 3.0
# Sheets whose own body (not a prop) is pinned: the gargoyle's tail hangs under the
# floor from frame 15 and held him 64-106 px up. The model's own floor answers it:
# floor[i] = how far the lowest point of all sinks below frame 0's on the model,
# packed px - usable only where the take does not drift through the floor (it
# does for most Mixamo takes: the banshee's sinks 35 px), so only these.
WORLD_FLOOR = {"gargoyle_front_dead"}
# a config file whose name is not its character's sheet name
CHAR_OF = {"deathKnight": "deathknight", "hanca2": "hanca", "lichDead": "lich"}


def worker(action, fstart, n_src, n_dst, yaws, out):
    """Inside Blender: per packed frame and view, the lowest point of all, of the body, and the top."""
    import bpy
    import numpy as np
    e = math.radians(CAM_ELEV)
    rig = max((o for o in bpy.data.objects if o.type == "ARMATURE"), key=lambda o: len(o.data.bones))
    act = bpy.data.actions[action]
    if rig.animation_data is None:
        rig.animation_data_create()
    rig.animation_data.action = act
    if getattr(act, "slots", None):
        rig.animation_data.action_slot = act.slots[0]
    fs = int(fstart) if fstart != "none" else int(act.frame_range[0])
    meshes = [o for o in bpy.data.objects if o.type == "MESH" and not o.hide_render and o.visible_get()]
    body_name = max(meshes, key=lambda o: len(o.data.vertices)).name
    scn = bpy.context.scene
    res = {}
    for k in range(n_dst):
        scn.frame_set(fs + (round(k * n_src / n_dst) % n_src))
        dg = bpy.context.evaluated_depsgraph_get()
        allp, body = [], None
        for o in meshes:
            ev = o.evaluated_get(dg)
            me = ev.to_mesh()
            co = np.empty(len(me.vertices) * 3)
            me.vertices.foreach_get("co", co)
            m = np.array(ev.matrix_world)
            w = co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
            ev.to_mesh_clear()
            allp.append(w)
            if o.name == body_name:
                body = w
        allp = np.concatenate(allp)
        for view, yaw in yaws.items():
            r = math.radians(yaw)
            sv = lambda w: (math.sin(r) * w[:, 0] + math.cos(r) * w[:, 1]) * math.sin(e) + w[:, 2] * math.cos(e)
            va = sv(allp)
            res.setdefault(view, []).append({"low": float(va.min()), "top": float(va.max()), "body": float(sv(body).min())})
    props = [o.name for o in meshes if o.name != body_name]
    json.dump({"body": body_name, "props": props, "res": res}, open(out, "w"))


def frame_heights(key, e):
    import numpy as np
    from PIL import Image
    a = np.array(Image.open(os.path.join(PACKED, key + ".png")).getchannel("A"))
    fw, fh, cols = e["frameWidth"], e["frameHeight"], e["cols"]
    hs = []
    for i in range(e["frames"]):
        ys = np.where((a[(i // cols) * fh:(i // cols + 1) * fh, (i % cols) * fw:(i % cols + 1) * fw] > 128).any(1))[0]
        hs.append(int(ys.max() - ys.min()))
    return hs


def main():
    import tempfile
    manifest = json.load(open(os.path.join(PACKED, "manifest.json")))
    out = {"above": {}, "floor": {}}
    tmp = tempfile.mkdtemp(prefix="dead_lift_")
    for name in sorted(os.listdir(CONFIGS)):
        if not name.endswith(".json"):
            continue
        c = json.load(open(os.path.join(CONFIGS, name), encoding="utf-8"))
        jobs = [j for j in c.get("jobs", []) if j.get("out") == "dead" and not j.get("reuse")]
        if not jobs:
            continue
        stem = name[:-5]
        char = CHAR_OF.get(stem, stem.lower())
        ff = c.get("face_fix", 0.0)
        views = c.get("views") or {"back": YAW_BACK, "front": YAW_FRONT}
        yaws = {v.lower(): y + ff for v, y in views.items() if f"{char}_{v.lower()}_dead" in manifest}
        if not yaws:
            print(f"{stem}: no packed dead sheet, skipped")
            continue
        e0 = manifest[f"{char}_{next(iter(yaws))}_dead"]
        res_file = os.path.join(tmp, char + ".json")
        subprocess.run([BLENDER, "-b", c["base_blend"], "--python", os.path.abspath(__file__), "--", "worker",
                        jobs[0]["src"], str(jobs[0].get("frame_start", "none")), str(e0["srcFrames"]),
                        str(e0["frames"]), json.dumps(yaws), res_file], capture_output=True, text=True, errors="replace")
        if not os.path.exists(res_file):
            print(f"{char}: Blender gave no result, skipped")
            continue
        d = json.load(open(res_file))
        for view, rows in d["res"].items():
            key = f"{char}_{view}_dead"
            hs = frame_heights(key, manifest[key])
            s = hs[0] / (rows[0]["top"] - rows[0]["low"])
            err = max(abs(h - (r["top"] - r["low"]) * s) for h, r in zip(hs, rows))
            if err > HEIGHT_TOL:
                print(f"{key:24s} model does not match the sheet (height off by {err:.0f} px) - left out")
                continue
            above = [int(round((r["body"] - r["low"]) * s)) for r in rows]
            print(f"{key:24s} props {d['props']}  body over its prop, max {max(above)}")
            if max(above) > 0:
                out["above"][key] = above
            if key in WORLD_FLOOR:
                out["floor"][key] = [int(round((rows[0]["low"] - r["low"]) * s)) for r in rows]
    with open(OUT, "w", newline="\n") as fh:
        parts = []
        for part in ("above", "floor"):
            rows = ",\n".join(f'    "{k}": {json.dumps(v, separators=(",", ":"))}' for k, v in sorted(out[part].items()))
            parts.append(f'  "{part}": {{\n{rows}\n  }}')
        fh.write("{\n" + ",\n".join(parts) + "\n}\n")
    print("wrote", OUT)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if argv and argv[0] == "worker":
        a = argv[1:]
        worker(a[0], a[1], int(a[2]), int(a[3]), json.loads(a[4]), a[5])
    else:
        main()
