"""add_monster_eyes.py - put GLOWING EYES into a COPY of a monster's .blend.

    blender -b <source.blend> --python tools/blender/add_monster_eyes.py -- <eyes.json> <copy.blend>

THE SOURCE IS NEVER WRITTEN. The file Blender opened is saved under a new name
(`save_as_mainfile(copy=True)`), and the script refuses a target path equal to
the source. A sprite render then points a COPY of the character's config at the
copy (`base_blend`), with every other field unchanged.

WHY 3D AND NOT A 2D PAINT. The head avatars get their eyes painted on in 2D
(web/src/lib/monsterAvatarAura.ts, paintEyes: the socket darkened, then an
added-light glow, positions from MONSTER_EYES in monsterArt.ts) because an
avatar is ONE still picture. A battle sheet is hundreds of frames in which the
head turns, dips and leaves the frame's centre; a sphere bound to the head bone
follows all of that and is hidden by the skull where the skull is in front of
it, with no per-frame bookkeeping. The deathknight's and the gargoyle's eyes are
already this: light IN the render, kept their own colour through a mask.

WHAT IT ADDS. One small UV sphere per eye, in the socket, with an EMISSION-only
material: a hot core where the sphere faces the camera, the ember colour towards
its rim, darkening to `rim` at the very edge (the avatar's darkened socket ring).
Emission is not lit, so the key/fill/rim lights of sprite_cam_v6.py do not
change it, and at strength 1 under the Standard view transform a colour renders
as itself - no bloom, no glare node, nothing spills onto the skull.

BOUND BY A CHILD OF CONSTRAINT, NOT PARENTED. sprite_cam_v6.py's `_meshes()`
collects every mesh whose PARENT is the rig, and that list feeds the rig-scale
calibration and the fit checks. A constraint keeps the eyes out of it, so the
camera, the scale and the grounding come out exactly as they do without eyes.
The constraint's inverse is taken in the REST pose, so the eye stays where the
config put it relative to the bone; when cam_setup() scales the rig the eye
scales and moves with it.

THE CONFIG (JSON):

    {
      "bone": "mixamorig:Head",
      "eyes": [[x, y, z], [x, y, z]],    # REST-pose world coordinates, as opened
      "radius": 0.015,                     # world units, as opened
      "core": [255, 200, 120],             # sRGB 0-255: the centre facing the camera
      "color": [255, 110, 25],             # sRGB 0-255: the ember
      "rim": [60, 12, 4],                  # sRGB 0-255: the very edge
      "strength": 1.0,
      "additive": true,                    # optional: added light, no coverage (see below)
      "halo": {"radius": 0.015, "color": [210, 225, 255], "strength": 0.55, "fade": 0.55}
    }

`additive` makes each sphere ADD its light over what is behind it and cover
nothing, so an eye that would stand past the face's profile on some frame
cannot change the silhouette (the banshee, 2026-10-09). `halo` adds a second,
larger additive sphere round each eye, brightest facing the camera and gone
at its own edge - a soft glow round the core; keep it inside the sockets.

The default colours are EYE_GLOWS.ember from monsterAvatarAura.ts (color and
core), so the sprite's eyes are the avatar's.
"""
import bpy, sys, os, json
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
CFG_PATH, OUT_PATH = argv[0], argv[1]
cfg = json.load(open(CFG_PATH, encoding="utf-8"))

src = os.path.normcase(os.path.abspath(bpy.data.filepath))
dst = os.path.normcase(os.path.abspath(OUT_PATH))
if src == dst:
    raise SystemExit("STOP: the output path is the source .blend - this script only ever writes a copy")

rigs = [o for o in bpy.data.objects if o.type == "ARMATURE"]
if len(rigs) != 1:
    raise SystemExit(f"STOP: expected one armature, found {len(rigs)}")
rig = rigs[0]
bone = cfg.get("bone", "mixamorig:Head")
if bone not in rig.pose.bones:
    raise SystemExit(f"STOP: no bone {bone!r} on {rig.name}")


def lin(c):
    """sRGB 0-255 -> linear 0-1, which is what a Blender colour socket holds."""
    out = []
    for v in c[:3]:
        v = v / 255.0
        out.append(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


core = lin(cfg.get("core", [255, 200, 120]))
ember = lin(cfg.get("color", [255, 110, 25]))
rim = lin(cfg.get("rim", [60, 12, 4]))
strength = float(cfg.get("strength", 1.0))
radius = float(cfg.get("radius", 0.015))

mat = bpy.data.materials.new("MonsterEyeGlow")
mat.use_nodes = True
nt = mat.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
out = nt.nodes.new("ShaderNodeOutputMaterial")
emi = nt.nodes.new("ShaderNodeEmission")
emi.inputs["Strength"].default_value = strength
lw = nt.nodes.new("ShaderNodeLayerWeight")
lw.inputs["Blend"].default_value = 0.5
ramp = nt.nodes.new("ShaderNodeValToRGB")
# Facing: 0 where the surface looks straight at the camera, 1 at the silhouette.
els = ramp.color_ramp.elements
els[0].position, els[0].color = 0.0, core
els[1].position, els[1].color = 0.85, rim
mid = els.new(0.45)
mid.color = ember
nt.links.new(lw.outputs["Facing"], ramp.inputs["Fac"])
nt.links.new(ramp.outputs["Color"], emi.inputs["Color"])
if cfg.get("additive"):
    # ADDED LIGHT WITH NO COVERAGE (the banshee, 2026-10-09): emission summed
    # with a Transparent BSDF, so the sphere adds its glow over whatever is
    # behind it and covers nothing. Where it overhangs the face's profile - her
    # far eye on a three-quarter head, 1-2 px past the brow - the alpha stays
    # what the body made it, and the sheet's silhouette cannot move.
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    add = nt.nodes.new("ShaderNodeAddShader")
    nt.links.new(tr.outputs["BSDF"], add.inputs[0])
    nt.links.new(emi.outputs["Emission"], add.inputs[1])
    nt.links.new(add.outputs["Shader"], out.inputs["Surface"])
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
else:
    nt.links.new(emi.outputs["Emission"], out.inputs["Surface"])


def halo_material(h):
    """A HALO round each eye (the banshee, 2026-10-09: her white eyes as plain as
    the skeleton's orange at battle size): a second, larger sphere of ADDED light
    that covers nothing (emission + Transparent BSDF, as `additive`), brightest
    where it faces the camera and fading to nothing at its silhouette, so it
    reads as a soft disc of glow round the eye and never as an edge. The face in
    front of its back half hides that half as it hides any surface."""
    m = bpy.data.materials.new("MonsterEyeHalo")
    m.use_nodes = True
    t = m.node_tree
    for n in list(t.nodes):
        t.nodes.remove(n)
    o = t.nodes.new("ShaderNodeOutputMaterial")
    e = t.nodes.new("ShaderNodeEmission")
    e.inputs["Strength"].default_value = float(h.get("strength", 0.8))
    w = t.nodes.new("ShaderNodeLayerWeight")
    w.inputs["Blend"].default_value = 0.5
    r = t.nodes.new("ShaderNodeValToRGB")
    el = r.color_ramp.elements
    el[0].position, el[0].color = 0.0, lin(h.get("color", [220, 232, 255]))
    el[1].position, el[1].color = float(h.get("fade", 0.6)), (0.0, 0.0, 0.0, 1.0)
    t.links.new(w.outputs["Facing"], r.inputs["Fac"])
    t.links.new(r.outputs["Color"], e.inputs["Color"])
    tr_ = t.nodes.new("ShaderNodeBsdfTransparent")
    a_ = t.nodes.new("ShaderNodeAddShader")
    t.links.new(tr_.outputs["BSDF"], a_.inputs[0])
    t.links.new(e.outputs["Emission"], a_.inputs[1])
    t.links.new(a_.outputs["Shader"], o.inputs["Surface"])
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "BLENDED"
    return m


halo = cfg.get("halo")
halo_mat = halo_material(halo) if halo else None

# The rest pose is where the coordinates were read, and where the inverse is taken.
pose_position = rig.data.pose_position
rig.data.pose_position = "REST"
bpy.context.view_layer.update()
bone_world_rest = rig.matrix_world @ rig.pose.bones[bone].matrix

made = []
for i, p in enumerate(cfg.get("eyes", [])):
    me = bpy.data.meshes.new(f"MonsterEye{i}")
    ob = bpy.data.objects.new(f"MonsterEye{i}", me)
    bpy.context.scene.collection.objects.link(ob)
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=radius)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = True
    me.materials.append(mat)
    ob.visible_shadow = False
    if cfg.get("attach", "bone") == "skin":
        # SKINNED LIKE THE SURFACE UNDER IT: an Armature constraint carrying the
        # bone weights of the body vertex nearest the eye, so the eye moves
        # exactly as that piece of face does (linear blend skinning, the rig's
        # own scale included). Needed where the eye region is not weighted to
        # the head bone alone - on the gargoyle a Child Of bound right eye drifted
        # 13 raw px off its socket on a turned head (2026-10-09). No parent, so
        # the eye stays out of sprite_cam_v6.py's `_meshes()`.
        body = max((o for o in bpy.data.objects if o.type == "MESH" and o.parent == rig
                    and any(m.type == "ARMATURE" for m in o.modifiers)), key=lambda o: len(o.data.vertices))
        P = Vector(p)
        k = min(range(len(body.data.vertices)),
                key=lambda i: (body.matrix_world @ body.data.vertices[i].co - P).length)
        names = {g.index: g.name for g in body.vertex_groups}
        ws = [(names[g.group], g.weight) for g in body.data.vertices[k].groups
              if g.weight > 0 and names[g.group] in rig.data.bones and rig.data.bones[names[g.group]].use_deform]
        tot = sum(w for _, w in ws)
        if not ws or tot <= 0:
            raise SystemExit(f"STOP: {ob.name}: the vertex nearest {p} carries no deform weights")
        # The Armature constraint is only right on an object PARENTED to the
        # armature (Blender's own requirement: without it the rig's object
        # transform - which cam_setup() changes - is not applied, and the eyes
        # landed on the gargoyle's belly). A parent of `rig` would put the eye
        # into sprite_cam_v6.py's `_meshes()`, which feeds the rig scale and
        # the grounding, so the constraint sits on an EMPTY parented to the rig
        # and the sphere hangs off the empty.
        anchor = bpy.data.objects.new(f"MonsterEyeAnchor{i}", None)
        bpy.context.scene.collection.objects.link(anchor)
        anchor.parent = rig
        anchor.matrix_parent_inverse = Matrix.Identity(4)
        anchor.matrix_world = Matrix.Translation(P)
        ob.parent = anchor
        ob.matrix_parent_inverse = Matrix.Identity(4)
        ob.matrix_basis = Matrix.Identity(4)
        con = anchor.constraints.new("ARMATURE")
        for nm, w in ws:
            t = con.targets.new()
            t.target = rig
            t.subtarget = nm
            t.weight = w / tot
        print(f"EYES::{ob.name} skinned like vertex {k} "
              f"({(body.matrix_world @ body.data.vertices[k].co - P).length:.4f} away): "
              + ", ".join(f"{nm} {w / tot:.3f}" for nm, w in sorted(ws, key=lambda x: -x[1])))
    else:
        ob.location = Vector(p)
        con = ob.constraints.new("CHILD_OF")
        con.target = rig
        con.subtarget = bone
        con.inverse_matrix = bone_world_rest.inverted()
    made.append(ob.name)
    if halo_mat is not None:
        # the halo hangs off whatever carries the eye - the same anchor, or the
        # same bone - so the two can never part
        hm = bpy.data.meshes.new(f"MonsterEyeHalo{i}")
        hb = bmesh.new()
        bmesh.ops.create_uvsphere(hb, u_segments=24, v_segments=16, radius=float(halo["radius"]))
        hb.to_mesh(hm)
        hb.free()
        for poly in hm.polygons:
            poly.use_smooth = True
        hm.materials.append(halo_mat)
        ho = bpy.data.objects.new(f"MonsterEyeHalo{i}", hm)
        bpy.context.scene.collection.objects.link(ho)
        ho.visible_shadow = False
        if ob.parent is not None:
            ho.parent = ob.parent
            ho.matrix_parent_inverse = Matrix.Identity(4)
            ho.matrix_basis = Matrix.Identity(4)
        else:
            ho.location = Vector(p)
            hc = ho.constraints.new("CHILD_OF")
            hc.target = rig
            hc.subtarget = bone
            hc.inverse_matrix = bone_world_rest.inverted()
        made.append(ho.name)

rig.data.pose_position = pose_position
bpy.context.view_layer.update()


def add_texture_glow(tg):
    """Make the eyes the body's own texture already paints GLOW: emission added
    to the body material wherever the base-colour texel is inside a hue window
    and saturated and bright enough. The glow sits exactly on the painted eye,
    so the head's own geometry hides it where it should be hidden - a sphere
    cannot do that on a face whose eye is a flat painted patch (the gargoyle's,
    2026-10-09: a sphere big enough to read poked out past the brow on a turned
    head). Only the base-colour image texture is read; nothing else in the
    material changes, and every slot that uses that image gets the same glow."""
    lo, hi = (float(v) / 360.0 for v in tg["hue"])
    smin, vmin = float(tg.get("sat", 0.5)), float(tg.get("val", 0.3))
    soft = float(tg.get("soft", 0.08))
    col = lin(tg.get("color", cfg.get("color", [255, 36, 18])))
    st = float(tg.get("strength", strength))
    done = 0
    for o in bpy.data.objects:
        if o.type != "MESH" or not any(m.type == "ARMATURE" for m in o.modifiers):
            continue
        for slot in o.material_slots:
            m = slot.material
            if m is None or not m.use_nodes or m.get("monster_eye_glow"):
                continue
            t = m.node_tree
            outn = next((n for n in t.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None)
            bsdf = next((n for n in t.nodes if n.type == "BSDF_PRINCIPLED"), None)
            tex = None
            if bsdf is not None and bsdf.inputs["Base Color"].links:
                tex = bsdf.inputs["Base Color"].links[0].from_node
            if outn is None or tex is None or tex.type != "TEX_IMAGE":
                continue
            sep = t.nodes.new("ShaderNodeSeparateColor"); sep.mode = "HSV"
            t.links.new(tex.outputs["Color"], sep.inputs["Color"])

            def mnode(op, a, b=None, clamp=True):
                n = t.nodes.new("ShaderNodeMath"); n.operation = op; n.use_clamp = clamp
                for k, v in enumerate((a, b)):
                    if v is None:
                        continue
                    if isinstance(v, (int, float)):
                        n.inputs[k].default_value = v
                    else:
                        t.links.new(v, n.inputs[k])
                return n.outputs[0]

            h, s, v = sep.outputs[0], sep.outputs[1], sep.outputs[2]
            if lo <= hi:
                inh = mnode("MULTIPLY", mnode("GREATER_THAN", h, lo), mnode("LESS_THAN", h, hi))
            else:  # the window wraps through 0 (a red)
                inh = mnode("MAXIMUM", mnode("GREATER_THAN", h, lo), mnode("LESS_THAN", h, hi))
            # soft ramps over sat and value so the glow's edge is not a hard cut
            sr = mnode("DIVIDE", mnode("SUBTRACT", s, smin - soft, clamp=False), 2 * soft)
            vr = mnode("DIVIDE", mnode("SUBTRACT", v, vmin - soft, clamp=False), 2 * soft)
            fac = mnode("MULTIPLY", inh, mnode("MULTIPLY", sr, vr))
            emi = t.nodes.new("ShaderNodeEmission")
            emi.inputs["Color"].default_value = col
            strn = mnode("MULTIPLY", fac, st, clamp=False)
            t.links.new(strn, emi.inputs["Strength"])
            add = t.nodes.new("ShaderNodeAddShader")
            surf = outn.inputs["Surface"].links[0].from_socket
            t.links.new(surf, add.inputs[0])
            t.links.new(emi.outputs["Emission"], add.inputs[1])
            t.links.new(add.outputs["Shader"], outn.inputs["Surface"])
            m["monster_eye_glow"] = True
            done += 1
            print(f"EYES::texture glow on {o.name} / {m.name} (image {tex.image.name if tex.image else None})")
    if not done:
        raise SystemExit("STOP: texture_glow found no body material with an image texture on Base Color")


if cfg.get("texture_glow"):
    add_texture_glow(cfg["texture_glow"])
if not made and not cfg.get("texture_glow"):
    raise SystemExit("STOP: the config adds no eyes (no 'eyes' and no 'texture_glow')")
for n in made:
    o = bpy.data.objects[n]
    print(f"EYES::{n} world {tuple(round(v, 4) for v in o.matrix_world.translation)} parent={o.parent}")

bpy.ops.wm.save_as_mainfile(filepath=OUT_PATH, copy=True)
print(f"EYES::saved copy -> {OUT_PATH} (source untouched: {bpy.data.filepath})")
