"""render_opcam v2: fixes the two real bugs found from live gameplay feedback.

(1) CAMERA FACING: empirically confirmed via test renders that his script's own
    default YAW_ALLY=160/YAW_ENEMY=340 show 3/4-back views for BOTH labels on
    this rig (neither is a clean front) - the true clean back is at yaw=90,
    clean front at yaw=270. Fixed via FACE_FIX=-70 (a namespace-level var his
    own script exposes for exactly this per-rig correction - set from THIS
    driver, sprite_cam_v6.py itself is never touched): 160-70=90 (back),
    340-70=270 (front).

(2) IDLE "SLIDING": measured the RENDERED frames' own silhouette bbox center,
    not just the root bone (which barely moves) - Combat_Stance's own pose
    genuinely sways the WHOLE silhouette ~13px (of 1024) side to side across
    the loop (weight-shift/sway baked into the animation, not root motion).
    With an ortho camera whose only rotation is around its own X axis, the
    camera's local X axis stays exactly aligned with world X - so canceling
    on-screen left-right drift is exactly canceling world-X drift of the mesh
    bbox center. Since the character sits under a Z-rotating pivot, a target
    world-X shift back-solves to a local (pivot-space) rig.location shift via
    delta_lx = target*cos(yaw), delta_ly = -target*sin(yaw) (derived from the
    2x2 rotation-composition system, constrained to zero world-Y shift, which
    doesn't matter for framing under ortho anyway).
    Applied ONLY to idle (Combat_Stance) - the other 5 actions keep their
    existing per-action-start-only anchor correction, since their own
    forward/backward motion (a lunge, a step) is real gameplay content, not a
    bug; idle is the one action that's supposed to hold in place.

(3) IDLE "MOVES TOO ACTIVELY IN THE LEGS/BODY" (developer feedback, round 2):
    per-bone motion analysis of Combat_Stance (measuring each pose bone's own
    max angular deviation across the loop) showed real, non-trivial rotation
    on the LEG bones (LeftLeg 6.6deg, RightLeg 6.0deg, LeftUpLeg 5.2deg,
    RightUpLeg 4.1deg, feet ~3deg) and the Hips/pelvis (3.2deg) - a genuine
    weight-shift animation baked into "Combat_Stance", comparable in
    magnitude to the arm/head motion (RightArm 7.2deg, Head 7.9deg). Looped
    forever as an idle, this reads as the character restlessly re-planting
    its feet rather than standing ready - not what a Summoners-War-style
    idle should look like (feet planted, upper body/weapon breathes).
    FIRST ATTEMPT (a partial damp toward frame-0's own pose, keep_fraction
    0.15) was tried and rejected: frame 0 of a "combat stance" is itself a
    dynamic lunge, not a neutral rest pose, so damping toward it just
    interpolates between two dynamic poses - the character still visibly
    shifts its stance, just by a smaller amount.
    REAL FIX: fully FREEZE the 7 leg/hip bones (Hips, Left/RightUpLeg,
    Left/RightLeg, Left/RightFoot) to their own MEAN rotation across the
    whole loop (component-wise quaternion average + renormalize - a good
    approximation when samples are closely clustered, true here since these
    are a few degrees of sway), while leaving every other bone (spine, arms,
    head) fully animated. This is applied on a DUPLICATED copy of the action
    (never the original Combat_Stance, so nothing else in the same session
    is affected) via keyframe_insert at each rendered frame - see gotcha (4).
    Verified: leg-region silhouette bbox center now varies only ~2-7px
    across the loop's sample frames (was a full ~13-30px pose swing before),
    while the sword/shield/arm position visibly keeps varying frame to frame
    (upper body still animates) - confirmed both visually (a before/after
    comparison render) and via bbox-center measurement.

(4) GOTCHA - a manual pose-bone ROTATION override does NOT survive
    render.render(): bpy.ops.render.render() internally re-evaluates the
    scene's animation (F-curves) for the current frame before rendering,
    which silently overwrites any bone.rotation_quaternion assignment made
    after the last frame_set() call - proven by rendering "before"/"after" a
    manual override and finding the two PNGs pixel-BYTE-IDENTICAL (only
    Blender's own embedded render-timestamp EXIF differed). This does NOT
    affect rig.location (the armature OBJECT's own transform, used by fix
    (2) above) because it isn't F-curve-driven by the action at all - only
    POSE BONE properties are. The fix: bone.keyframe_insert() at the exact
    integer frame being rendered bakes the override directly into the
    F-curve's own keyframe data, so re-evaluating that same frame reproduces
    exactly the value just inserted, immune to any internal re-evaluation.

(5) ATTACK/HIT/SPELL "FLOATS ABOVE GROUND" + "GOES SIDEWAYS INSTEAD OF
    TOWARD THE ENEMY" (round 3, developer feedback - TWO attempts, this is
    the second/real one): the OLD per-action correction (see the JOBS loop
    below) only aligns each clip's OWN FRAME 0 to the shared anchor point -
    it does nothing for drift DURING the clip. These 5 combat clips have
    real, uncorrected root motion baked in (a genuine step/lunge/twist as
    part of the choreography), and measuring the RENDERED frames' own
    silhouette bbox confirmed it's substantial: spell3's feet-height
    fraction alone swings 0.775->0.854 across its 105 frames (reads as
    visibly rising off the ground mid-swing) while its silhouette also
    drifts ~30% of the frame width sideways.

    FIRST ATTEMPT (rejected after re-verification): generalized fix (2)'s
    world-X correction with a naive world-Z (vertical) correction - hold
    both the mesh's world-X center and world-Z MIN at a fixed reference.
    Packed and pixel-measured: hit/spell1/spell2 genuinely improved, but
    attack's drift spread WORSENED (0.017->0.111) and spell3 barely moved
    (0.079->0.078) - the developer's live feedback (the sprite still bobbed
    up and down oddly) confirmed this before the pack was even re-shipped.
    Root-caused via two rounds of perturbation diagnostics (world_to_
    camera_view against a raw world-space point shift, NOT rig.location -
    rig.location is expressed in the pivot's own ROTATED local space, which
    made a first diagnostic attempt self-contradictory): this camera has a
    real ELEVATION (ELEV 22deg), so on-screen-VERTICAL is a MIX of world-Y
    and world-Z - correcting Z alone leaves real residual drift on any clip
    with real world-Y motion (a lunge/step), exactly matching attack/spell3
    being the worst offenders (they have the most forward/backward motion).
    ALSO found, independently: the existing/shipped world-X correction
    (fix 2, still used verbatim for idle) used the WRONG angle for its
    local<->world decomposition - yaw+FACE_FIX (20deg) instead of the
    pivot's own actual rotation (the raw yaw, 90deg) - a longer-standing bug
    masked until now by idle's small drift magnitudes.

    REAL FIX (see calibrate_jacobian/solve_min_norm_correction above): stop
    hand-deriving which world axes matter and by how much. Empirically
    CALIBRATE a 2x3 Jacobian (per attempted local rig.location axis ->
    resulting on-screen (u,v) shift, via world_to_camera_view) once per clip
    per label (Back/Front - each label rotates the mesh to a different
    world orientation via the yaw-driven pivot, so BOTH the reference point
    AND the Jacobian must be established separately per label, never
    shared - a first draft of this fix reused one world-space reference
    Vector across both labels and was caught + fixed before ever rendering:
    see render_both_grounded's own docstring). Every rendered frame then
    solves the MINIMUM-NORM local rig.location delta that cancels the
    measured (du, dv) drift from that label's own reference (u, v) - the
    smallest possible shift, which structurally can't inject motion along
    whichever local axis happens to be invisible to the camera (the pseudo-
    inverse zeroes that axis's own Jacobian column out on its own). Non-
    rendering validation against the real "Attack" action's own keyframed
    motion (bypassing Blender's render step entirely) confirmed this
    achieves near machine-precision-exact correction (residuals of
    +-0.00000 across 5 sampled frames spanning the whole clip) before
    committing to another multi-minute render.
    Two per-action choices carried over unchanged from the first attempt:
      - freeze_legs: True for idle only (fix 3's leg/hip freeze - a real
        idle SHOULD hold its stance); False for the 5 combat clips (a
        sword swing needs its full leg motion - only the character's
        OVERALL position is grounded/centered, not any individual bone).
      - ref_mode: "median" for idle (a LOOPING clip's natural resting spot
        is best represented by the middle of its own range); "frame0" for
        the 5 one-shot combat clips (holds the character exactly where the
        PRECEDING idle frame left it, so switching animations in-game never
        visibly teleports the character - the swing plays out and returns
        to that same spot instead of sliding away during it).
    This deliberately does NOT try to make the character visibly WALK
    toward the enemy in the baked render - that's a separate, existing,
    per-character-agnostic runtime system (SpriteLab's own attack "lunge"
    FX, which moves the whole sprite pivot at the moment a skill fires,
    independent of whatever pose is baked into the spritesheet). Grounding+
    centering the BAKED animation is what makes that runtime lunge read
    correctly instead of fighting the sprite's own uncontrolled baked drift.

    ROUND 3 (a further correctness fix found AFTER packing+live-measuring
    the round-2 output, not caught by the non-rendering validation above):
    round 2's reference point - world (x_center, y_center, z_min), a single
    composite Vector projected as one unit - fixed the SIDEWAYS drift
    completely (measured centerX_frac spread ~0 on every packed clip, both
    views) but left the VERTICAL ("floats up and down") drift barely
    improved on the worst clips (spell3/attack): world z_min is the lowest
    WORLD vertex, which does NOT, under this camera's real elevation
    (screen-v mixes world-Y and world-Z), generally project to the lowest
    ON-SCREEN pixel - and the composite point isn't even a real mesh
    vertex, just an arbitrary combination of independently-extreme x/y/z,
    valid only as a bound for a genuinely box-shaped mesh (a humanoid's
    convex hull is nothing like its own bounding box). See screen_uv's own
    docstring for the real fix (true screen-space projection, a stride-10
    vertex subsample for the vertical/feet target, proven exact for the
    horizontal target since this camera's rotation is X-only) and the
    measurements that led to it."""
import bpy, sys, os, math, json
from mathutils import Vector, Quaternion, Matrix
from bpy_extras.object_utils import world_to_camera_view

# fix (3): leg/hip bones frozen to their own mean pose for the idle action only
DAMP_BONES = ["Hips", "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot"]

argv = sys.argv[sys.argv.index("--") + 1:]
BASE_BLEND, SCRIPT_PY, OUT_DIR = argv[0], argv[1], argv[2]
FILL = float(argv[3]) if len(argv) > 3 else None

bpy.ops.wm.open_mainfile(filepath=BASE_BLEND)

ns = {"__name__": "sprite_cam_v6", "__file__": SCRIPT_PY}
with open(SCRIPT_PY, encoding="utf-8") as f:
    exec(compile(f.read(), SCRIPT_PY, "exec"), ns)

# --- bug 1 fix: rig-specific facing offset, set on the exec'd namespace only,
# never edits sprite_cam_v6.py itself ---
ns["FACE_FIX"] = -70.0

JOBS = [
    ("Combat_Stance", "idle"),
    ("Attack", "attack"),
    ("Hit_Reaction_1", "hit"),
    ("Left_Slash", "spell1"),
    ("Double_Combo_Attack", "spell2"),
    ("Sword_Judgment", "spell3"),
]

rig = ns["_rig"]()
meshes = ns["_meshes"](rig)
scn = bpy.context.scene

ns["act"](JOBS[0][0])
if FILL is not None:
    ns["cfg"](fill=FILL, apply=False)
ns["cam_setup"]()  # ends by calling set_yaw(YAW_ALLY) = 90 with the fix
ns["check_fit"]()
ns["phaser_numbers"]()

root = ns["_root_bone"](rig)
fac = rig.scale.x
home = rig.location.copy()
scn.frame_set(scn.frame_start)
bpy.context.view_layer.update()
anchor = rig.pose.bones[root].head.copy()
print(f"OPCAM2_ROOT::{root}")


def screen_uv(cam, dg=None, feet_stride=10):
    """The reference (u, v) THIS CAMERA renders for the CURRENT pose.

    ROUND 3 of fix 5 - a genuine correctness fix, found via LIVE pixel-
    measurement of a fully packed+rendered sheet (not just non-rendering
    validation, which only proves the correction cancels drift in whatever
    quantity it's TOLD to track - it can't catch the target quantity itself
    being the wrong one). The v1 UV-fix (bbox_ref_point's world x-center/
    y-center/z-min, projected as ONE composite point) fixed the SIDEWAYS
    drift completely (measured centerX_frac spread ~0 across every clip,
    both views) but left the VERTICAL ("floats up and down") drift almost
    unchanged for the worst clips (spell3/attack) - because world z-min
    (the lowest WORLD vertex) does NOT, in general, project to the lowest
    ON-SCREEN pixel under this camera's real elevation (screen-v is a MIX
    of world-Y and world-Z - confirmed earlier for fix 5 round 2's own
    diagnosis). The composite point (x_center, y_center, z_min) is also not
    even a REAL mesh point - it's an arbitrary combination of independently-
    extreme x/y/z, which is only guaranteed to bound the true screen extreme
    for a genuinely BOX-shaped mesh (a humanoid character's convex hull is
    nothing like its own axis-aligned bounding box, so this bound isn't
    tight for v).

    U (horizontal) needed no fix: this camera's rotation_euler is (90-elev,
    0, 0) - rotation ONLY around world-X - so its own "right" screen axis
    stays permanently aligned with world +X (rotating a vector around its
    own axis never moves that axis), making U a PURE, single-variable
    function of world-X alone, independent of Y and Z. Confirmed both
    geometrically (the argument above) and empirically (every CALIB log
    line's Jacobian shows du/dz=0). world x-center is therefore already
    EXACT for U - no per-vertex projection needed, and this is exactly why
    the sideways-drift fix already worked perfectly on the first try.

    V (feet) needed the real fix: measure the TRUE screen-space minimum-v
    (v INCREASES upward on this camera - confirmed via a head-bone-vs-
    foot-bone projection test: head v=0.618 > foot v=0.343 - so "feet" =
    MIN v, not max) by projecting actual mesh vertices, not a derived
    world point. Projecting all ~177k vertices measured at ~0.95s/frame -
    would add ~25 minutes across a full render. A stride-10 subsample
    (~17.7k verts/frame, ~0.18s/frame) was measured to match the full-
    vertex min_v to within 0.00005 (both measured directly on this exact
    rig before choosing this) - projecting every vertex is not necessary
    for an accurate result, only a representative sample of them."""
    dg = dg or bpy.context.evaluated_depsgraph_get()
    mnx, mxx = 1e9, -1e9
    min_v = 1e9
    for o in meshes:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        mw = ev.matrix_world
        for i, v in enumerate(me.vertices):
            w = mw @ v.co
            mnx = min(mnx, w.x)
            mxx = max(mxx, w.x)
            if i % feet_stride == 0:
                uv = world_to_camera_view(scn, cam, w)
                min_v = min(min_v, uv.y)
        ev.to_mesh_clear()
    x_center = (mnx + mxx) / 2.0
    # y/z don't matter for u (proven above) - 0,0 is an arbitrary, stable choice
    u = world_to_camera_view(scn, cam, Vector((x_center, 0.0, 0.0))).x
    return (u, min_v)


def calibrate_jacobian(cam, dg, eps=0.05):
    """fix 5 - the REAL correction target is the RENDERED (u,v) pixel
    position, not an indirect world-axis proxy (see screen_uv's own
    docstring for the two real bugs this went through before landing here).
    Rather than hand-derive which world axes matter (error-prone - an
    earlier x/y decomposition attempt silently used the wrong angle, yaw+
    FACE_FIX instead of the pivot's own real yaw), measure the actual
    sensitivity empirically: nudge rig.location by `eps` along each of its
    OWN 3 local axes (whatever they map to in world/camera space - doesn't
    matter, this is measured, not assumed) and record how much screen_uv's
    own (u,v) moves. Returns a 2x3 Jacobian (as a mathutils.Matrix,
    rows=[du,dv], cols=[dlocal_x,dlocal_y,dlocal_z])."""
    home = rig.location.copy()
    base_u, base_v = screen_uv(cam, dg)
    cols = []
    for axis in ("x", "y", "z"):
        rig.location = home.copy()
        setattr(rig.location, axis, getattr(home, axis) + eps)
        bpy.context.view_layer.update()
        u, v = screen_uv(cam, dg)
        cols.append(((u - base_u) / eps, (v - base_v) / eps))
    rig.location = home.copy()
    bpy.context.view_layer.update()
    # rows = [du/dx du/dy du/dz], [dv/dx dv/dy dv/dz]
    return Matrix(((cols[0][0], cols[1][0], cols[2][0]),
                   (cols[0][1], cols[1][1], cols[2][1])))


def solve_min_norm_correction(J, du, dv):
    """Minimum-norm solution of J @ d = (du, dv) for the 3-unknown local
    rig.location delta d - i.e. the SMALLEST possible shift that cancels the
    measured on-screen drift. Deliberately minimum-norm (not "put it all in
    Z" as the original fix 5 did): it never has to guess which axis the
    real-world drift lives in, and can never inject spurious motion along
    whichever local axis happens to be invisible to the camera (its own
    view direction) - the pseudo-inverse handles that automatically, since
    that axis's own Jacobian column is all-zero and drops out on its own.

    GOTCHA (caught by non-rendering validation before ever rendering a
    frame): Blender's mathutils.Matrix.transposed() only supports SQUARE
    matrices - confirmed via a standalone test (a real library limitation,
    not a usage mistake) - so J.transposed() on this genuinely 2x3 Jacobian
    (2 screen axes, 3 rig.location unknowns) raises "only square matrices
    are supported". The pseudo-inverse math is done manually on J's own two
    ROW tuples instead of relying on Matrix ops for the non-square case -
    mathematically identical to a proper J^T, just computed directly."""
    r0, r1 = J[0], J[1]  # du/d(x,y,z), dv/d(x,y,z)
    # M = J @ J^T (2x2, symmetric): M[i][j] = dot(row_i, row_j)
    m00 = r0[0] * r0[0] + r0[1] * r0[1] + r0[2] * r0[2]
    m01 = r0[0] * r1[0] + r0[1] * r1[1] + r0[2] * r1[2]
    m11 = r1[0] * r1[0] + r1[1] * r1[1] + r1[2] * r1[2]
    det = m00 * m11 - m01 * m01
    if abs(det) < 1e-9:
        return Vector((0.0, 0.0, 0.0))
    w0 = (m11 * du - m01 * dv) / det
    w1 = (-m01 * du + m00 * dv) / det
    # d = J^T @ w = w0*row0 + w1*row1 (J^T's columns ARE J's rows)
    return Vector((r0[0] * w0 + r1[0] * w1,
                   r0[1] * w0 + r1[1] * w1,
                   r0[2] * w0 + r1[2] * w1))


def render_both(out_name, base):
    for label, yaw in (("Back", ns["YAW_ALLY"]), ("Front", ns["YAW_ENEMY"])):
        ns["set_yaw"](yaw)
        outdir = os.path.join(base, label, out_name)
        os.makedirs(outdir, exist_ok=True)
        scn.render.filepath = os.path.join(outdir, "f_")
        bpy.ops.render.render(animation=True, write_still=False)


def render_both_grounded(out_name, base, action_name, base_rig_loc, freeze_legs, ref_mode):
    """Per-frame ON-SCREEN (u,v) stabilization (fix 5 - see screen_uv's own
    docstring for the full history: two real bugs found and fixed after
    this first shipped) + optional leg/hip rotation freeze (fix 3), render
    one still per frame. freeze_legs=True only for idle (a stance should
    hold); ref_mode="median" for idle (its own natural resting spot across
    the loop), "frame0" for the 5 one-shot combat clips (hold wherever the
    clip STARTS, so it never visibly teleports when triggered mid-battle,
    and returns to that exact spot instead of drifting away during it).

    GOTCHA caught before rendering anything (would have silently broken
    whichever of Back/Front didn't happen to match pass-1's leftover pivot
    state): the screen-space reference (u,v) is NOT shared across labels.
    Back (yaw 90) and Front (yaw 270) rotate the SAME character to
    genuinely different world positions (they're parented under a Z-rotated
    pivot), which project to genuinely different (u,v) even for the exact
    same world content - a value captured once under one yaw is physically
    meaningless once reused after set_yaw() has moved the mesh. So pass 1
    (the reference measurement) is redone per-label, right after that
    label's own set_yaw() call, using the SAME un-frozen/raw pose screen_uv
    gives (matching how idle's own already-shipped, already-verified-good
    round-1 fix measured its reference - a "natural resting spot" computed
    from the animated pose, not the frozen one; freezing shifts the
    silhouette only a little, and re-deriving that interaction here isn't
    worth the added risk right now)."""
    orig_action = bpy.data.actions[action_name]
    fs, fe = scn.frame_start, scn.frame_end
    dg = bpy.context.evaluated_depsgraph_get()

    if freeze_legs:
        # work on a DUPLICATE action so the original is never touched
        action = orig_action.copy()
        action.name = action_name + "_grounded"
        rig.animation_data.action = action
    else:
        action = orig_action
        rig.animation_data.action = orig_action

    # fix 3's mean leg/hip pose: bone-LOCAL rotations, entirely independent
    # of the pivot's world yaw - safe (and correct) to compute exactly once,
    # regardless of which label is about to render.
    mean_quats = None
    if freeze_legs:
        rig.location = base_rig_loc.copy()
        bpy.context.view_layer.update()
        quat_sums = {name: [0.0, 0.0, 0.0, 0.0] for name in DAMP_BONES}
        for f in range(fs, fe + 1):
            scn.frame_set(f)
            bpy.context.view_layer.update()
            for name in DAMP_BONES:
                b = rig.pose.bones[name]
                q = b.rotation_quaternion if b.rotation_mode == 'QUATERNION' else b.rotation_euler.to_quaternion()
                s = quat_sums[name]
                s[0] += q.w; s[1] += q.x; s[2] += q.y; s[3] += q.z
        n = fe - fs + 1
        mean_quats = {}
        for name in DAMP_BONES:
            s = quat_sums[name]
            q = Quaternion((s[0] / n, s[1] / n, s[2] / n, s[3] / n))
            q.normalize()
            mean_quats[name] = q
        print(f"LEG_FREEZE::{out_name}::bones={list(mean_quats.keys())}")

    for label, yaw in (("Back", ns["YAW_ALLY"]), ("Front", ns["YAW_ENEMY"])):
        ns["set_yaw"](yaw)
        cam = scn.camera

        # pass 1, THIS label only: measure the TRUE screen-space (u,v)
        # reference under THIS label's own pivot rotation (round-2's own
        # cross-label fix, kept) - now via screen_uv (round-3's real-feet
        # fix), not a world-point-then-projected composite.
        rig.location = base_rig_loc.copy()
        bpy.context.view_layer.update()
        uvs = []
        for f in range(fs, fe + 1):
            scn.frame_set(f)
            bpy.context.view_layer.update()
            uvs.append(screen_uv(cam, dg))

        if ref_mode == "median":
            us = sorted(uv[0] for uv in uvs)
            vs = sorted(uv[1] for uv in uvs)
            ref_uv = (us[len(us) // 2], vs[len(vs) // 2])
        else:  # "frame0" - hold wherever the clip's own first frame put it
            ref_uv = uvs[0]

        us_raw = [uv[0] for uv in uvs]
        vs_raw = [uv[1] for uv in uvs]
        print(f"GROUND::{out_name}::{label}::ref_uv=({ref_uv[0]:.4f},{ref_uv[1]:.4f})"
              f"::u_spread={max(us_raw)-min(us_raw):.4f}::v_spread={max(vs_raw)-min(vs_raw):.4f}")

        J = calibrate_jacobian(cam, dg)
        print(f"CALIB::{out_name}::{label}::J={[[round(v,4) for v in row] for row in J]}")
        outdir = os.path.join(base, label, out_name)
        os.makedirs(outdir, exist_ok=True)
        for i, f in enumerate(range(fs, fe + 1)):
            scn.frame_set(f)
            bpy.context.view_layer.update()

            # fix 3: freeze leg/hip bones to their own mean pose (bake via
            # keyframe_insert so it survives render.render()'s internal
            # re-evaluation - see gotcha 4 in the module docstring)
            if freeze_legs:
                for name in DAMP_BONES:
                    b = rig.pose.bones[name]
                    frozen = mean_quats[name]
                    if b.rotation_mode == 'QUATERNION':
                        b.rotation_quaternion = frozen
                        b.keyframe_insert(data_path="rotation_quaternion", frame=f)
                    else:
                        b.rotation_euler = frozen.to_euler(b.rotation_euler.order)
                        b.keyframe_insert(data_path="rotation_euler", frame=f)
                bpy.context.view_layer.update()

            # fix 5: cancel the ACTUAL on-screen drift (not an indirect
            # world-axis proxy) - re-measured post-freeze, since freezing
            # the hips/legs itself shifts the silhouette a little
            cur_u, cur_v = screen_uv(cam, dg)
            du = ref_uv[0] - cur_u
            dv = ref_uv[1] - cur_v
            d = solve_min_norm_correction(J, du, dv)
            rig.location.x = base_rig_loc.x + d.x
            rig.location.y = base_rig_loc.y + d.y
            rig.location.z = base_rig_loc.z + d.z
            bpy.context.view_layer.update()

            scn.render.filepath = os.path.join(outdir, f"f_{i:04d}")
            bpy.ops.render.render(write_still=True)
            rig.location = base_rig_loc.copy()
    rig.location = base_rig_loc.copy()
    rig.animation_data.action = orig_action
    bpy.context.view_layer.update()


report = []
for src, out_name in JOBS:
    ns["act"](src)
    a = bpy.data.actions[src]
    scn.frame_set(int(math.floor(a.frame_range[0])))
    bpy.context.view_layer.update()
    h = rig.pose.bones[root].head
    dx = (h.x - anchor.x) * fac if ns["ANCHOR_XY"] else 0.0
    dy = (h.y - anchor.y) * fac if ns["ANCHOR_XY"] else 0.0
    dz = (h.z - anchor.z) * fac if ns["ANCHOR_Z"] else 0.0
    base_loc = Vector((home.x - dx, home.y - dy, home.z - dz))
    rig.location = base_loc.copy()
    ns["act"](src)
    n = scn.frame_end - scn.frame_start + 1
    report.append({"out": out_name, "src": src, "frames": n, "corr_cm": [round(-dx * 100, 1), round(-dy * 100, 1)]})
    if out_name == "idle":
        render_both_grounded(out_name, OUT_DIR, src, base_loc, freeze_legs=True, ref_mode="median")
    else:
        render_both_grounded(out_name, OUT_DIR, src, base_loc, freeze_legs=False, ref_mode="frame0")

rig.location = home
bpy.context.view_layer.update()
print("OPCAM2_REPORT::" + json.dumps(report))
