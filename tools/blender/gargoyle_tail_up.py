"""Turn the gargoyle's tail up behind him, on a COPY of his .blend, and check it in every take.

    blender -b <gargoyle.blend> --python tools/blender/gargoyle_tail_up.py -- <out.blend> <degrees> [--report <json>]
    blender -b <gargoyle.blend> --python tools/blender/gargoyle_tail_up.py -- --check-only [--report <json>]

WHY. The tail hangs straight down from his crotch to 0.44 m UNDER the floor, skinned to the left thigh with no
bone of its own. The render's grounding pins the lowest point to the ground line, and the camera 10 degrees above
draws the tail under his feet, where it reads as lying in FRONT of him (the designer, 2026-10-11). The approved
fix (2026-10-12) turns it 55 degrees up behind the body - `preview_gargoyle_tail.png` of the monsters night.

WHAT. The tail is the set of vertices whose strongest group is mixamorig:LeftUpLeg, lying below z 0.5 m (the
crotch) and behind the leg (y > 0.02 m), in the idle's first posed frame. Each is turned about the world X axis
through the tail's root (its highest selected point, in rest space) by up to <degrees>, in REST space, so the
skinning carries the new shape through every take: the angle grows from 0 at the cut to the full turn over
--bend-band, and the thigh weight moves to the Hips over --weight-band (both explained where they are applied).
The source file is never written: the output must be another path.

CHECK. For the original mesh and the edited one alike, over every frame of every action:
  - below_feet: how far the tail's lowest point is under the lowest point of the rest of the body (the feet) -
    anything over zero is the tail through the floor again, which the grounding would pin;
  - stretch: posed edge length / rest edge length over every edge touching the tail - a tear or a membrane
    shows as a large ratio;
  - seam: rest length after / before for the edges crossing the selection's border - the only edges the turn
    changes in rest.
"""
import sys, math, json
import bpy
import numpy as np
from mathutils import Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
report_path = None
if "--report" in argv:
    i = argv.index("--report")
    report_path = argv[i + 1]
    del argv[i:i + 2]
check_only = "--check-only" in argv
# the cut: the tail is everything thigh-dominated under this posed height (the crotch), behind the leg
CUT_Z, CUT_Y = 0.5, 0.02
BEND_BAND = 0.15    # m under the cut over which the turn grows from 0 to full
# m under the cut over which the thigh weight moves to the hips. The narrower the band, the harder the thigh
# and the pelvis pull its edges apart in motion - worst posed edge over every take (the original mesh: 2.66x):
# 0.10 -> 7.98x, 0.25 -> 4.73x, 0.40 -> 3.67x, 0.60 -> 2.95x, 0.80 -> 2.67x, with the tail still 15 cm or more
# over the feet in idle / hit / spell1 / spell3 (measured 2026-10-12). The tail runs ~0.94 m under the cut.
WEIGHT_BAND = 0.80


def opt(name, default):
    if name in argv:
        i = argv.index(name)
        val = float(argv[i + 1])
        del argv[i:i + 2]
        return val
    return default


BEND_BAND = opt("--bend-band", BEND_BAND)
WEIGHT_BAND = opt("--weight-band", WEIGHT_BAND)
if check_only:
    out, deg = None, 0.0
else:
    out, deg = argv[0], float(argv[1])
    if bpy.path.abspath(out).lower().replace("\\", "/") == bpy.data.filepath.lower().replace("\\", "/"):
        raise SystemExit("refusing to overwrite the source .blend - write a copy")

scn = bpy.context.scene
bpy.context.view_layer.update()
rig = [o for o in bpy.data.objects if o.type == "ARMATURE"][0]
if rig.mode == "EDIT":
    raise SystemExit("rig is in EDIT mode - it would render the rest pose")
o = [o for o in bpy.data.objects if o.type == "MESH"][0]
rig.animation_data.action = bpy.data.actions.get("mixamo.com")
scn.frame_set(1)
bpy.context.view_layer.update()


def posed_co(obj):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = obj.evaluated_get(dg)
    me = ev.to_mesh()
    co = np.empty(len(me.vertices) * 3, dtype=np.float64)
    me.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    co = co.reshape(-1, 3)
    mw = np.array(obj.matrix_world)
    return co @ mw[:3, :3].T + mw[:3, 3]


posed = posed_co(o)
gi = o.vertex_groups["mixamorig:LeftUpLeg"].index


def dom(v):
    return max(v.groups, key=lambda g: g.weight).group if v.groups else -1


sel = np.array([v.index for v in o.data.vertices
                if dom(v) == gi and posed[v.index, 2] < CUT_Z and posed[v.index, 1] > CUT_Y])
print("TAIL verts", len(sel))
is_tail = np.zeros(len(o.data.vertices), dtype=bool)
is_tail[sel] = True

ev_ = np.empty(len(o.data.edges) * 2, dtype=np.int64)
o.data.edges.foreach_get("vertices", ev_)
edges = ev_.reshape(-1, 2)
touch = edges[is_tail[edges[:, 0]] | is_tail[edges[:, 1]]]
seam = edges[is_tail[edges[:, 0]] ^ is_tail[edges[:, 1]]]


def rest_co():
    co = np.empty(len(o.data.vertices) * 3, dtype=np.float64)
    o.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def elen(co, e):
    return np.linalg.norm(co[e[:, 0]] - co[e[:, 1]], axis=1)


def sweep(label):
    rest = rest_co()
    rl = np.maximum(elen(rest, touch), 1e-9)
    emax = np.zeros(len(touch))
    res = {}
    for act in sorted(a.name for a in bpy.data.actions if a.name.startswith("mixamo.com")):
        rig.animation_data.action = bpy.data.actions[act]
        f0, f1 = (int(x) for x in bpy.data.actions[act].frame_range)
        worst_below, worst_frame, smax, sp99 = -1e9, None, 0.0, 0.0
        for f in range(f0, f1 + 1):
            scn.frame_set(f)
            p = posed_co(o)
            below = p[~is_tail, 2].min() - p[is_tail, 2].min()
            if below > worst_below:
                worst_below, worst_frame = below, f
            s = elen(p, touch) / rl
            np.maximum(emax, s, out=emax)
            smax = max(smax, float(s.max()))
            sp99 = max(sp99, float(np.percentile(s, 99)))
        res[act] = {"frames": [f0, f1], "below_feet_m": round(float(worst_below), 4), "at": worst_frame,
                    "stretch_max": round(smax, 3), "stretch_p99": round(sp99, 3)}
        print(f"CHECK::{label}::{act}::{json.dumps(res[act])}")
    # where the worst edges sit: their depth under the cut (posed idle frame 1), 0 = on the seam
    d = CUT_Z - (posed[touch[:, 0], 2] + posed[touch[:, 1], 2]) / 2
    for lo, hi in ((-1, 0), (0, 0.05), (0.05, 0.1), (0.1, 0.2), (0.2, 0.4), (0.4, 9)):
        m = (d >= lo) & (d < hi)
        if m.any():
            print(f"DEPTH::{label}::{lo}-{hi} m::edges {int(m.sum())}::over 3x {int((emax[m] > 3).sum())}"
                  f"::max {emax[m].max():.2f}")
    return res


def smoothstep(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


report = {"tail_verts": int(len(sel)), "degrees": deg, "bend_band_m": BEND_BAND, "weight_band_m": WEIGHT_BAND,
          "before": sweep("before")}
if not check_only:
    before_rest = rest_co()
    mw, mwi = o.matrix_world, o.matrix_world.inverted()
    rest = {int(i): mw @ o.data.vertices[int(i)].co for i in sel}
    root = max(rest.values(), key=lambda p: p.z)
    # depth of each tail vertex under the cut, in the posed frame the cut was made in: 0 on the seam
    depth = {int(i): CUT_Z - posed[int(i), 2] for i in sel}
    # THE BEND. A rigid turn about one point tears the seam: the cut is a disc ~0.28 m across and its far
    # edge moved ~10 cm (rest edges up to 31x, measured 2026-10-12). The angle therefore grows from 0 on the
    # seam to the full turn over BEND_BAND below it, so every edge that crosses the seam keeps its length.
    # behind him is +y (his face is at -y): turning about +X by +deg takes a point below the pivot towards +y
    for i, p in rest.items():
        a = math.radians(deg) * float(smoothstep(depth[i] / BEND_BAND))
        R = Matrix.Translation(root) @ Matrix.Rotation(a, 4, "X") @ Matrix.Translation(-root)
        o.data.vertices[i].co = mwi @ (R @ p)
    # THE WEIGHTS. Skinned to the left thigh, the turned tail swings with that leg and still went under the
    # feet in dead / spell1 / spell3. A tail grows from the pelvis: its thigh weight moves to the Hips,
    # blended in over WEIGHT_BAND so the join follows the thigh exactly where the body does. The total weight
    # of every vertex is kept; only the split changes.
    vg_leg = o.vertex_groups["mixamorig:LeftUpLeg"]
    vg_hip = o.vertex_groups["mixamorig:Hips"]
    for i in sel:
        i = int(i)
        v = o.data.vertices[i]
        w_leg = next((g.weight for g in v.groups if g.group == vg_leg.index), 0.0)
        w_hip = next((g.weight for g in v.groups if g.group == vg_hip.index), 0.0)
        move = w_leg * float(smoothstep(depth[i] / WEIGHT_BAND))
        if move <= 0.0:
            continue
        vg_leg.add([i], w_leg - move, "REPLACE")
        vg_hip.add([i], w_hip + move, "REPLACE")
    o.data.update()
    after_rest = rest_co()
    sr = elen(after_rest, seam) / np.maximum(elen(before_rest, seam), 1e-9)
    report["seam_edges"] = int(len(seam))
    report["seam_rest_ratio_max"] = round(float(sr.max()), 3)
    report["seam_rest_ratio_p99"] = round(float(np.percentile(sr, 99)), 3) if len(sr) else None
    print(f"SEAM::{len(seam)} edges, rest ratio max {sr.max() if len(sr) else 0:.3f}")
    report["after"] = sweep("after")
    rig.animation_data.action = bpy.data.actions.get("mixamo.com")
    scn.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=out, copy=True)
    print("SAVED", out)
if report_path:
    with open(report_path, "w") as fh:
        json.dump(report, fh, indent=1)
