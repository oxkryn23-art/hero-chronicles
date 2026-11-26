"""Fold the designer's per-part paint layers into the single `elem_step` the
renderer reads.

    blender -b <paint.blend> -P tools/blender/merge_step_paint.py -- \
        --out <merged.blend> [--into <sibling.blend>] [--base <base.blend>] [--dry-run]
        [--skip <layer,layer>] [--part-at <step>:<value>] [--prefer <step>] [--unskin <step>]

WHY THIS EXISTS. The render pass reads ONE attribute, `elem_step`
(render_character.py:725), and the designer paints ONE LAYER PER PART - a fill
in that step's grey with the part itself white on top. Folding six layers into
one by hand in Blender is a vertex-colour mix per layer in the right order with
the right threshold, and getting it wrong does not look wrong: a step that
landed one value off still renders, still packs, and only shows up as a variant
recolouring the wrong half of a costume. So the fold is a tool, its rules are
in step_paint.py where they can be tested without Blender, and every decision
it makes is printed.

WHAT IT REPORTS, always, whether or not it writes:
  - every layer it found, which step it read, and WHERE from (name or fill)
  - every layer it skipped, and why
  - every CONFLICT between a layer's name and its fill (the name wins)
  - every vertex painted into two parts, per pair (the lower step wins)
  - the final histogram of vertices per step

AND IT STOPS, loudly, on: a step outside 1-5, a layer whose step cannot be
determined at all, and a result with no painted vertex in it. The last one is
the important one - a fold that silently produced nothing would pass every
later gate, because an unpainted character is a legal character.

WHICH FILE IT WRITES INTO, and why it is not `mask_blend`. Pointing a config's
`mask_blend` at the painted file is the cheap route, and it is WRONG for these
characters: render_character.py:192 opens `mask_blend` INSTEAD OF the base for
the mask pass, so everything that file holds is what gets rendered - including
where a bone-parented prop sits, which lives on the object and differs between
a character's own files. Measured here: longbo's bow is 0.169 m from where
Longbo2.blend has it, and hanca's prop moves 0.360 m between Hanca1 and
Hanca2. A mask rendered with the prop in the wrong place does not fail - it
protects the wrong pixels. So the attribute moves INTO the file that will be
rendered (`--into`), index to index, with the same co_sha check
copy_mask_attribute.py makes, and `--base` prints the position comparison that
justifies the choice for the file at hand.

The input file is never written. `--out` is always a separate path.
"""
import datetime
import os
import shutil
import struct
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import step_paint as sp                                    # noqa: E402

ATTR = "elem_step"
#: Where a folded layer goes. It is KEPT, renamed, never deleted: it is the
#: developer's own painting, and it is the only place a part's outline exists.
PART_PREFIX = "part_"

argv = sys.argv[sys.argv.index("--") + 1:]


def arg(flag, default=None):
    return argv[argv.index(flag) + 1] if flag in argv else default


OUT = arg("--out")
INTO = arg("--into")
BASE = arg("--base")
DRY = "--dry-run" in argv
#: Layers to leave out of the fold, by exact name, comma separated. A part can
#: be painted more than once while the developer is choosing between versions -
#: dagerna's dagger has `step5_dyka`, `step5_dykav2` and `step5_dykav3`, and
#: only v2 shipped. Folding all three would quietly weld the union of them onto
#: the prop, which is not a picture anybody approved.
SKIP = [s for s in (arg("--skip", "") or "").split(",") if s]
#: `--part-at <step>:<value>[,<step>:<value>]` - what counts as "in the part"
#: for ONE step, instead of step_paint's PART_AT. A stroke laid down at partial
#: opacity leaves its vertices between the two classes (step_paint's AMBIGUOUS
#: band reports exactly those), and at 0.5 they fall out of the mask; a lower
#: value takes them in. Per step rather than global because widening every
#: layer at once moves parts nobody asked about. Absent is PART_AT for
#: everything, which is what every fold before this did.
PART_AT = {}
for _spec in (arg("--part-at", "") or "").split(","):
    if _spec:
        _s, _, _v = _spec.partition(":")
        PART_AT[int(_s)] = float(_v)
#: `--prefer <step>[,<step>]` - steps that win an overlap instead of the lower
#: one. See step_paint.merge. Absent is the rule every fold before this used.
PREFER = tuple(int(x) for x in (arg("--prefer", "") or "").split(",") if x)
#: `--unskin <step>[,<step>]` - clear the `skin` flag on the vertices of that
#: step, in the written file only.
#:
#: WHY IT IS NOT THE SAME QUESTION AS THE STEP. `skin` means "never recolour"
#: and the step means "which part is this"; a vertex carries both, and skin
#: wins in the shader. Mesna's beard is painted over skin - 637 of the 899
#: beard vertices that survive the fold are also skin - so the beard is in the
#: mask and cannot take a colour. Naming step 3 here says the beard is a PART,
#: not bare face. Absent changes nothing, which is what every fold did before.
UNSKIN = tuple(int(x) for x in (arg("--unskin", "") or "").split(",") if x)

def _same_file(a, b):
    """True when two paths name the same file, case and links included.

    `os.path.samefile` needs both to exist, which is right here: --out is
    allowed not to exist yet, and if it does not it cannot be an input.
    """
    if not a or not b:
        return False
    try:
        return os.path.exists(a) and os.path.exists(b) and os.path.samefile(a, b)
    except OSError:
        return False


PAINT = bpy.data.filepath
if not PAINT:
    raise SystemExit("STOP: no input file - run this as `blender -b <paint.blend> -P ...`")
if not DRY and not OUT:
    raise SystemExit("STOP: --out <merged.blend> is required (or --dry-run)")
if OUT and os.path.abspath(OUT) == os.path.abspath(PAINT):
    raise SystemExit("STOP: --out is the input file. This never overwrites the file the "
                     "developer painted in.")


def co_sha(mesh):
    """The same identity copy_mask_attribute.py checks: sha1 over every vertex
    coordinate, in order, rounded to 5 decimals."""
    import hashlib
    h = hashlib.sha1()
    for v in mesh.vertices:
        h.update(struct.pack("<3f", *(round(c, 5) for c in v.co)))
    return h.hexdigest()[:16]


def mesh_objects():
    return [o for o in bpy.data.objects if o.type == "MESH"]


def read_colours(attr, n):
    buf = [0.0] * (n * 4)
    attr.data.foreach_get("color", buf)
    return [tuple(buf[i * 4:i * 4 + 3]) for i in range(n)]


print(f"MERGE::input::{PAINT}")

# --- classify every layer in the file --------------------------------------
per_mesh = {}          # object name -> dict(verts, co_sha, layers, skipped)
problems = []
for ob in mesh_objects():
    me = ob.data
    n = len(me.vertices)
    layers, skipped = [], []
    for a in list(me.color_attributes):
        if a.name == "skin":
            skipped.append(f"{a.name} (the skin mask, which is its own channel)")
            continue
        if a.name in SKIP:
            skipped.append(f"{a.name} (--skip)")
            continue
        if a.domain != "POINT":
            # Step paint is per vertex. A CORNER layer is one value per loop -
            # Meshy's own `Attribute` layer is one, all white, on every mesh in
            # this roster - and folding it would claim the whole body.
            skipped.append(f"{a.name} (on the {a.domain} domain, not POINT)")
            continue
        colours = read_colours(a, n)
        if a.name == ATTR and sp.looks_like_output(colours):
            skipped.append(f"{a.name} (this tool's own output from an earlier run)")
            continue
        # A layer an earlier run already folded is folded AGAIN, under its
        # original name. It is NOT skipped: the ordinary next thing to do is
        # paint one more part and re-fold, and skipping the parts that were
        # there before would write an `elem_step` holding only the new one -
        # a costume that recolours in one place, from a run that said DONE.
        logical = a.name[len(PART_PREFIX):] if a.name.startswith(PART_PREFIX) else a.name
        layer = sp.Layer(ob.name, logical, colours, PART_AT)
        if layer.problem:
            problems.append(layer.problem)
        else:
            layers.append(layer)
    per_mesh[ob.name] = {"verts": n, "co_sha": co_sha(me), "layers": layers, "skipped": skipped}
    print(f"MERGE::mesh::{ob.name} verts={n} co_sha={per_mesh[ob.name]['co_sha']} "
          f"world={[round(v, 4) for v in ob.matrix_world.translation]}")
    for s in skipped:
        print(f"MERGE::skipped::{ob.name}/{s}")
    for ly in layers:
        print(f"MERGE::layer::{ly.describe()}")
        if ly.conflict:
            print(f"MERGE::CONFLICT::{ob.name}/{ly.name} names step {ly.by_name} but is filled "
                  f"{sp.linear_to_hex(ly.fill)} = step {ly.by_fill}. Using the NAME "
                  f"({ly.by_name}) - a name is written deliberately, a fill is picked.")

# A --skip that matched nothing is a typo, and a typo'd skip folds in exactly
# the layer it was meant to leave out - the one failure mode of this flag that
# produces a finished, wrong file rather than an error.
if SKIP:
    seen = {a.name for ob in mesh_objects() for a in ob.data.color_attributes}
    unmatched = [s for s in SKIP if s not in seen]
    if unmatched:
        raise SystemExit(f"STOP: --skip names no such attribute: {', '.join(unmatched)}. "
                         f"The file has: {', '.join(sorted(seen))}")

if problems:
    for p in problems:
        print(f"MERGE::PROBLEM::{p}")
    raise SystemExit(f"STOP: {len(problems)} layer(s) have no usable step (listed above). "
                     f"Nothing was written.")

# --- fold -------------------------------------------------------------------
folded = {}            # object name -> steps per vertex
total_painted = 0
for name, info in per_mesh.items():
    if not info["layers"]:
        continue
    steps, overlaps = sp.merge(info["layers"], info["verts"], PREFER)
    for (a, b, sa, sb), n in sorted(overlaps.items(), key=lambda kv: -kv[1]):
        print(f"MERGE::overlap::{name}: {n} vertices are in both '{a}' (step {sa}) and "
              f"'{b}' (step {sb}) - kept at step "
              f"{sb if sb in PREFER else sa if sa in PREFER else min(sa, sb)}")
    hist = {}
    for s in steps:
        if s:
            hist[s] = hist.get(s, 0) + 1
    painted = sum(hist.values())
    total_painted += painted
    folded[name] = steps
    print(f"MERGE::steps::{name} painted={painted} of {info['verts']} "
          f"({', '.join(f'step {s}: {c}' for s, c in sorted(hist.items()))})")

if total_painted == 0:
    raise SystemExit("STOP: the fold produced no painted vertex at all. An unpainted "
                     "character renders and packs without complaint, so this cannot be "
                     "allowed to pass quietly.")

# --- where the prop sits, in the paint file against the base ----------------
# This is what decides between `mask_blend` (render the painted file) and
# moving the attribute into the file that will be rendered.
if BASE:
    here = {o.name: [round(v, 4) for v in o.matrix_world.translation] for o in mesh_objects()}
    paint_path = PAINT
    bpy.ops.wm.open_mainfile(filepath=BASE)
    moved = []
    for o in mesh_objects():
        there = [round(v, 4) for v in o.matrix_world.translation]
        mine = here.get(o.name)
        if mine is None:
            print(f"MERGE::base::{o.name} is in {os.path.basename(BASE)} only")
            continue
        # Straight-line distance, the same measure copy_mask_attribute.py's
        # note is written in, so the two tools' numbers can be compared.
        d = sum((a - b) ** 2 for a, b in zip(mine, there)) ** 0.5
        print(f"MERGE::base::{o.name} paint={mine} base={there} delta={d:.4f} m")
        if d > 0.001:
            moved.append((o.name, d))
    if moved:
        print("MERGE::verdict::mask_blend is NOT safe here - "
              + ", ".join(f"{n} moves {d:.3f} m" for n, d in moved)
              + ". render_character.py opens mask_blend INSTEAD OF the base, so the mask "
                "would be rendered with the prop in the wrong place. Use --into.")
    else:
        print("MERGE::verdict::every object sits within 1 mm of the base, so mask_blend "
              "would render the same silhouette. --into is still the safer route.")
    bpy.ops.wm.open_mainfile(filepath=paint_path)

if DRY:
    print("MERGE::DONE::--dry-run, nothing written")
    raise SystemExit(0)

# --- write ------------------------------------------------------------------


def preserve_parts(label_only=False):
    """Rename every layer that reads as painted PART to `part_*`, in whatever
    file is currently open.

    Two jobs in one pass. It frees the output name - dagerna's own layers ARE
    called `elem_step`, `elem_step.001` and so on, so without this the output
    would collide with its own input and Blender would silently suffix it. And
    it is what makes `write_attr` safe to let delete: after this, an attribute
    still called `elem_step` is either this tool's own output from an earlier
    run or something that reads as no part at all. Nothing the designer painted
    is ever removed - the part layers are the only place a part's outline
    exists, and re-painting one is an evening.
    """
    for ob in mesh_objects():
        me = ob.data
        for a in list(me.color_attributes):
            if a.name == "skin" or a.name.startswith(PART_PREFIX) or a.domain != "POINT":
                continue
            colours = read_colours(a, len(me.vertices))
            if a.name == ATTR and sp.looks_like_output(colours):
                continue                       # our own output: write_attr replaces it
            if sp.Layer(ob.name, a.name, colours).problem:
                continue                       # reads as no part: leave it alone
            old = a.name
            a.name = PART_PREFIX + old
            print(f"MERGE::renamed::{'(target) ' if label_only else ''}{ob.name}/{old} -> {a.name}")


def write_attr(mesh, steps, label):
    existing = mesh.color_attributes.get(ATTR)
    if existing is not None:
        # Whatever this is, preserve_parts() has already decided it is not a
        # painted part - so it is this tool's own output, and replacing it is
        # the point of running again.
        print(f"MERGE::replacing::{label} already had '{ATTR}' ({existing.domain}/{existing.data_type})")
        mesh.color_attributes.remove(existing)
    attr = mesh.color_attributes.new(name=ATTR, type="FLOAT_COLOR", domain="POINT")
    flat = []
    for c in sp.colours_for(steps):
        flat.extend(c)
    attr.data.foreach_set("color", flat)
    # Read it back off the mesh rather than trusting the write: same count of
    # painted vertices, and the same step on each one.
    back = read_colours(mesh.color_attributes.get(ATTR), len(mesh.vertices))
    wrong = 0
    for i, s in enumerate(steps):
        want = sp.PAINT_LINEAR.get(s, (0.0, 0.0, 0.0))
        if max(abs(back[i][k] - want[k]) for k in range(3)) > 1e-4:
            wrong += 1
    if wrong:
        raise SystemExit(f"STOP: wrote '{ATTR}' on {label} but {wrong} vertices read back wrong")
    print(f"MERGE::wrote::{label}/{ATTR} verified on {len(steps)} vertices")
    if UNSKIN:
        unskin(mesh, steps, label)


def unskin(mesh, steps, label):
    """Clear `skin` on every vertex whose step is named in UNSKIN.

    Written into the SAME file the steps go into, because the two travel
    together: a step that says "this is the beard" and a skin flag that says
    "this is bare face" are the same vertex disagreeing with itself, and the
    shader believes the second one.
    """
    # "skin" is the name the designer paints and mask_mode.MASK_ATTR reads;
    # spelled out rather than imported because that module needs bpy's
    # material nodes and this one only needs the string.
    attr = mesh.color_attributes.get("skin")
    if attr is None:
        print(f"MERGE::unskin::{label} has no 'skin' attribute - nothing to clear")
        return
    n = len(mesh.vertices)
    cols = read_colours(attr, n)
    cleared = 0
    flat = []
    for i in range(n):
        c = cols[i]
        if steps[i] in UNSKIN and sp.is_part(c):
            c = (0.0, 0.0, 0.0)
            cleared += 1
        flat.extend([c[0], c[1], c[2], 1.0])
    attr.data.foreach_set("color", flat)
    back = read_colours(mesh.color_attributes.get("skin"), n)
    still = sum(1 for i in range(n) if steps[i] in UNSKIN and sp.is_part(back[i]))
    if still:
        raise SystemExit(f"STOP: cleared 'skin' on {label} but {still} vertices read back as skin")
    print(f"MERGE::unskin::{label}: cleared 'skin' on {cleared} vertices of step(s) "
          f"{','.join(str(x) for x in UNSKIN)}, verified")


if INTO:
    # The attribute moves into the file that will actually be RENDERED. Index
    # to index, which is the identity only while the two files hold the same
    # vertices in the same order - so that is checked, not assumed, exactly as
    # copy_mask_attribute.py checks it.
    mine = {n: (i["co_sha"], i["verts"]) for n, i in per_mesh.items()}
    bpy.ops.wm.open_mainfile(filepath=INTO)
    print(f"MERGE::into::{INTO}")
    # The TARGET may hold paint of its own, and `elem_step` is a name a part
    # layer legitimately has. Free the name there the same way, so nothing the
    # developer painted in that file is what gets removed.
    preserve_parts(label_only=True)
    carried = 0
    for ob in mesh_objects():
        if ob.name not in folded:
            continue
        me = ob.data
        want_sha, want_n = mine[ob.name]
        have_sha, have_n = co_sha(me), len(me.vertices)
        print(f"MERGE::into_mesh::{ob.name} verts {want_n} -> {have_n}, co_sha {want_sha} -> {have_sha}")
        if want_n != have_n or want_sha != have_sha:
            raise SystemExit(
                f"STOP: {ob.name} holds different vertices, or the same ones in a different "
                f"order, in {os.path.basename(INTO)} (co_sha {want_sha} vs {have_sha}). An "
                f"index-to-index copy would scatter the steps across the body.")
        write_attr(me, folded[ob.name], ob.name)
        carried += 1
    missing = [n for n in folded if n not in {o.name for o in mesh_objects()}]
    if missing:
        raise SystemExit(f"STOP: {os.path.basename(INTO)} has no mesh named "
                         + ", ".join(missing) + " - the paint would be left behind.")
    if carried == 0:
        raise SystemExit(f"STOP: nothing was carried into {os.path.basename(INTO)}")
else:
    preserve_parts()
    for ob in mesh_objects():
        if ob.name in folded:
            write_attr(ob.data, folded[ob.name], ob.name)

# WHAT THIS SAVE WILL DROP. Blender does not write a datablock nothing points
# at, so every save is also a purge. On hanca that took Hanca3.blend from
# 154 MB to 66 MB - five unused duplicate copies of one 4096x4096 texture -
# and the only visible sign was a file half the size. Say it before doing it.
orphans = []
for _name in ("images", "meshes", "materials", "objects", "actions", "armatures",
              "node_groups", "textures", "collections", "worlds", "cameras", "lights"):
    _coll = getattr(bpy.data, _name, None)
    if _coll is None:
        continue
    for _item in _coll:
        if getattr(_item, "users", 1) != 0:
            continue
        # Only an image knows its own size cheaply; everything else reports 0,
        # which describe_orphans prints as a name without a number rather than
        # as "0 MB".
        _bytes = 0
        _packed = getattr(_item, "packed_file", None)
        if _packed is not None:
            _bytes = _packed.size
        orphans.append((_name, _item.name, _bytes))
if orphans:
    n_orphans, total_bytes, lines = sp.describe_orphans(orphans)
    print(f"MERGE::orphans::{n_orphans} datablock(s) have no users and will NOT be written"
          + (f", {total_bytes / 1e6:.1f} MB of packed data" if total_bytes else ""))
    for line in lines:
        print(f"MERGE::orphan::{line}")

# A .blend is compressed or not, and writing it back the other way changes its
# size by tens of megabytes for reasons that have nothing to do with this edit.
# Blender exposes no "was this compressed" flag, so read the magic: compressed
# starts with zstd's 28 b5 2f fd, uncompressed with "BLENDER".
source_for_format = INTO or PAINT
with open(source_for_format, "rb") as fh:
    compressed = fh.read(4) == bytes([0x28, 0xB5, 0x2F, 0xFD])
print(f"MERGE::format::{'compressed' if compressed else 'uncompressed'}")

# --out MUST NOT BE AN INPUT. Nothing here writes its input - checked with
# three distinct files - but the save below does not care what the path is,
# and on Windows the filesystem is CASE-INSENSITIVE: `Mesna.blend` and
# `mesna.blend` are one file. That is how a fold came to overwrite the very
# .blend it had just read, and the only clue was a hash that no longer matched
# the source. Refused rather than reported, because the file is gone by then.
for _role, _path in (("the paint file", PAINT), ("--into", INTO), ("--base", BASE)):
    if _same_file(OUT, _path):
        raise SystemExit(
            f"STOP: --out is {_role} ({OUT}). Saving would overwrite the file this fold "
            f"reads from, and on a case-insensitive filesystem two spellings of one name "
            f"are one file. Nothing was written.")

if os.path.exists(OUT):
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = f"{os.path.splitext(OUT)[0]}.bak-{stamp}.blend"
    shutil.copy2(OUT, backup)
    print(f"MERGE::backup::{backup}")

bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=compressed)
print(f"MERGE::saved::{OUT}")
print(f"MERGE::DONE::{total_painted} vertices carry '{ATTR}'")
