"""mask_mode.py - put the MASK materials on a character, for any renderer.

WHY IT IS ITS OWN FILE. It was inside render_character.py, which is a flat
script: it parses argv and opens a .blend at import time, so nothing can import
a function out of it. render_avatar.py needs the SAME mask - the head's avatar
and the head's mask have to agree pixel for pixel, or a recolour paints the
wrong parts of a face - and the way to guarantee that is the way the sheet
pipeline already states it: "EVERY GUARANTEE OF ALIGNMENT COMES FROM REUSING
THE SAME CODE PATH". A second copy of these three functions would be a second
thing to keep in step, which is the failure this repo keeps paying for.

MOVED, NOT REWRITTEN. The bodies below are render_character.py's own, verbatim,
with the four values that were module globals there passed in as arguments
instead. Held to it by rendering: one mask frame drawn through the old code and
through this one is byte-identical - see the commit that moved it.
"""
import bpy

# The attribute is called "skin" and it means "DO NOT RECOLOUR". Those are not
# the same thing: longbo's bow and quiver are protected by it and neither is
# skin. The name is kept rather than corrected because it is written into the
# developer's own painted .blend files - renaming it means renaming an attribute
# by hand in every file that already carries one, and getting that wrong is a
# silently unmasked character. So: the name is history, the meaning is here.
MASK_ATTR = "skin"

# The SECOND painted attribute, in the mask's green channel: which step of the
# elemental recolour a part belongs to (0.1 hair ... 0.5 trims; unpainted is
# the last step, the costume proper). Optional per character and absent on
# every character painted before it existed - a mesh without it reads 0, which
# is exactly "this part is at the last step". See web/src/lib/combat/
# elementRamp.ts for the numbering and tools/blender/README.md (2c) for what
# the designer paints.
STEP_ATTR = "elem_step"


def mask_material(blue=0.0):
    """One emission material carrying BOTH painted attributes, one per channel.

        RED   = `skin`      - do not recolour (see MASK_ATTR's own note)
        GREEN = `elem_step` - WHICH STEP this part belongs to, over ten:
                              0.1 hair, 0.2 eyes, 0.3 beard, 0.4 ornaments,
                              0.5 trims. Unpainted reads 0, which the shader
                              takes as the LAST step - so a character is only
                              painted where a part stops EARLY, and every mask
                              rendered before this existed keeps meaning
                              exactly what it meant (green 0 everywhere but
                              skin, i.e. the whole costume at the last step).

    A mesh carrying neither attribute reads 0 in both, which is the right
    answer for it - not skin, and part of the costume proper. So this can go on
    every slot of every mesh without first asking which ones were painted.
    """
    m = bpy.data.materials.new("_MASK_FROM_VERTEX_COLOR")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Strength"].default_value = 1.0

    # ShaderNodeAttribute rather than ShaderNodeVertexColor: it reads ANY named
    # geometry attribute, whether Vertex Paint made it per-point or per-corner,
    # and its name has been stable across Blender versions.
    def _attr(name):
        a = nt.nodes.new("ShaderNodeAttribute")
        a.attribute_type = "GEOMETRY"
        a.attribute_name = name
        return a

    skin = _attr(MASK_ATTR)
    step = _attr(STEP_ATTR)
    # Both are painted as GREYS, so either one's red carries the whole value.
    sep_skin = nt.nodes.new("ShaderNodeSeparateColor")
    sep_step = nt.nodes.new("ShaderNodeSeparateColor")
    comb = nt.nodes.new("ShaderNodeCombineColor")
    nt.links.new(skin.outputs["Color"], sep_skin.inputs["Color"])
    nt.links.new(step.outputs["Color"], sep_step.inputs["Color"])
    nt.links.new(sep_skin.outputs["Red"], comb.inputs["Red"])
    nt.links.new(sep_step.outputs["Red"], comb.inputs["Green"])
    # BLUE marks a mesh the packer may snap (the `snap` argument). Flat, so at the
    # prop's own silhouette it comes out as COVERAGE - which is what lets the
    # packer leave a pixel that is half prop and half body alone.
    comb.inputs["Blue"].default_value = blue
    nt.links.new(comb.outputs["Color"], emit.inputs["Color"])
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return m


def white_material():
    """Flat white emission - a whole mesh protected without being painted."""
    m = bpy.data.materials.new("_MASK_PROTECT_WHITE")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    emit = nt.nodes.new("ShaderNodeEmission")
    emit.inputs["Strength"].default_value = 1.0
    emit.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    nt.links.new(emit.outputs["Emission"], out.inputs["Surface"])
    return m


def enter_mask_mode(protect=frozenset(), snap=frozenset(), snap_threshold=0):
    """Put the emission material on every slot and report how many meshes carry
    the `skin` attribute. Returns 0 when neither a painted mesh nor a
    mask_protect mesh exists, which is the caller's cue to skip rather than
    render 2000 black frames nobody can use."""
    both = protect & snap
    if both:
        raise SystemExit(
            f"STOP: {sorted(both)} is in BOTH mask_protect and mask_snap. One says "
            f"never recolour this mesh, the other says recolour it more precisely; "
            f"they cannot both be true of one prop.")
    mat = mask_material()
    snap_mat = mask_material(blue=1.0) if snap else None
    white = white_material()
    painted, meshes, seen, protected, snapped = 0, 0, set(), [], []
    stepped = 0
    unknown = set(protect) | set(snap)
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        meshes += 1
        names = [a.name for a in obj.data.color_attributes]
        seen.update(names)
        if MASK_ATTR in names:
            painted += 1
        if STEP_ATTR in names:
            stepped += 1
        use = mat
        if obj.name in protect:
            use = white
            protected.append(obj.name)
            unknown.discard(obj.name)
        elif obj.name in snap:
            use = snap_mat
            snapped.append(obj.name)
            unknown.discard(obj.name)
        if not obj.material_slots:
            obj.data.materials.append(use)
        else:
            for slot in obj.material_slots:
                slot.material = use
    print(f"MASK::attribute::{painted} of {meshes} meshes carry '{MASK_ATTR}'")
    # Reported either way. Zero is normal and means "no steps painted on this
    # character": every part lands on the last step and only a level-6 variant
    # of them can look like anything. Said out loud so a character painted for
    # steps and rendered before the paint was saved does not pass silently.
    print(f"MASK::steps::{stepped} of {meshes} meshes carry '{STEP_ATTR}'")
    if protected:
        print(f"MASK::protected::{' | '.join(sorted(protected))}")
    if snapped:
        print(f"MASK::snap::{' | '.join(sorted(snapped))} at threshold {snap_threshold}")
    if unknown:
        # A STOP, not a warning. A misspelled object name means that prop is
        # silently recoloured, and a mask is exactly the kind of asset whose
        # being wrong looks like nothing at all.
        have = " | ".join(sorted(o.name for o in bpy.data.objects if o.type == "MESH"))
        raise SystemExit(
            f"STOP: mask_protect/mask_snap name {sorted(unknown)}, which no mesh in "
            f"this file matches. Meshes here: {have}")
    if painted == 0 and not protected:
        found = " | ".join(sorted(seen)) if seen else "(none)"
        print(f"MASK::color_attributes_found::{found}")
    if painted == 0 and protected:
        # Legitimate for a fully clothed character whose only concern is a
        # sword. Very much NOT legitimate when someone added mask_protect to a
        # config whose file was never painted - the result renders happily,
        # packs happily, and protects a prop while leaving the face to be
        # recoloured. Loud, because nothing else about it looks wrong.
        print(f"MASK::WARNING::no mesh carries '{MASK_ATTR}' - this mask protects the "
              f"{len(protected)} listed mesh(es) and NOTHING ELSE. If this character has "
              f"visible skin, the wrong file is loaded or it was never painted.")
    return painted + len(protected)
