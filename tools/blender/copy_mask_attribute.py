"""Copy the painted mask attribute from one .blend into another.

    blender -b <target.blend> -P tools/blender/copy_mask_attribute.py -- \
        --from <source.blend> [--mesh <object name>] [--attr skin]

WHY THIS EXISTS. A character split across several .blend files has the mask
painted in exactly one of them, and the other passes need it too. Pointing
--mask at the painted file instead is the cheaper answer and works when the
files agree - but they do not always: longbo's bow sits 0.178 m apart between
his two files (9% of his height, ~28 px on a sprite) even though the meshes,
the rest pose and every action are identical, because a bone-parented prop's
placement lives on the OBJECT and is in none of those. So the mask has to move
into the file that will render it.

WHY AN INDEX-TO-INDEX COPY IS EXACT. The attribute is per-POINT: one colour per
vertex, in vertex order. When two files hold the same mesh in the same order,
copying element i to element i is the identity - no interpolation, no nearest-
neighbour search, nothing to be approximately right. That premise is the whole
risk, so it is CHECKED rather than assumed: same vertex count, and the same
sha1 over every vertex coordinate in order. A mismatch is a refusal, because a
mask copied onto a different vertex order does not look broken - it looks like
a face painted onto a leg.

Blender's own Data Transfer modifier with Topology mapping does the same thing
from the UI, and will happily accept a mesh whose topology does not match.

The target is copied to <name>.bak-<timestamp>.blend before anything is
written, because this rewrites a file the designer painted by hand.
"""
import bpy, sys, os, shutil, hashlib, struct, datetime

argv = sys.argv[sys.argv.index("--") + 1:]


def arg(flag, default=None):
    return argv[argv.index(flag) + 1] if flag in argv else default


SRC = arg("--from")
ATTR = arg("--attr", "skin")
MESH_OBJ = arg("--mesh")  # optional: which object, when a file has several
if not SRC:
    raise SystemExit("STOP: --from <source.blend> is required")

TARGET = bpy.data.filepath
if not TARGET:
    raise SystemExit("STOP: no target file - run this as `blender -b <target.blend> -P ...`")
if os.path.abspath(SRC) == os.path.abspath(TARGET):
    raise SystemExit("STOP: source and target are the same file")


def co_sha(mesh):
    """Same recipe the file comparison uses: sha1 over every vertex coordinate,
    in order, rounded to 5 decimals."""
    h = hashlib.sha1()
    for v in mesh.vertices:
        h.update(struct.pack("<3f", *(round(c, 5) for c in v.co)))
    return h.hexdigest()[:16]


def body_of(objects, label):
    """The mesh that carries the attribute, or - when picking - the biggest one.

    A painted mask is on the BODY, and on this roster the body is by a wide
    margin the largest mesh (longbo: 153144 vertices against 25618 and 25418 for
    bow and quiver). Naming --mesh overrides the guess.
    """
    meshes = [o for o in objects if o.type == "MESH"]
    if MESH_OBJ:
        named = [o for o in meshes if o.name == MESH_OBJ]
        if not named:
            raise SystemExit(
                f"STOP: {label} has no mesh object named '{MESH_OBJ}'. It has: "
                + " | ".join(sorted(o.name for o in meshes)))
        return named[0]
    if not meshes:
        raise SystemExit(f"STOP: {label} has no mesh objects")
    return max(meshes, key=lambda o: len(o.data.vertices))


dst_obj = body_of(bpy.data.objects, f"target {os.path.basename(TARGET)}")

# --- read the source's attribute, without keeping the source around ---------
# Appended rather than linked: a linked datablock cannot be purged out of the
# file afterwards, and this must leave no trace of the source behind.
#
# Every collection an append can touch is snapshotted first, so the cleanup can
# remove EXACTLY what arrived. The obvious `orphans_purge()` is wrong here: it
# purges the TARGET's own unused datablocks too. Measured on longbo - it took
# the file from 213 MB to 165 MB, dropping 48 MB of the designer's own orphans
# that had nothing to do with this copy. A tool asked to move one attribute
# must move one attribute.
COLLECTIONS = ("objects", "meshes", "materials", "images", "armatures",
               "actions", "node_groups", "collections", "textures")
before_ids = {name: set(getattr(bpy.data, name)) for name in COLLECTIONS}
with bpy.data.libraries.load(SRC, link=False) as (data_from, data_to):
    data_to.objects = list(data_from.objects)
appended = [o for o in set(bpy.data.objects) - before_ids["objects"]]
if not appended:
    raise SystemExit(f"STOP: nothing could be appended from {SRC}")

try:
    src_obj = body_of(appended, f"source {os.path.basename(SRC)}")
    src_mesh, dst_mesh = src_obj.data, dst_obj.data

    print(f"COPYMASK::source::{os.path.basename(SRC)} {src_obj.name} {len(src_mesh.vertices)} verts")
    print(f"COPYMASK::target::{os.path.basename(TARGET)} {dst_obj.name} {len(dst_mesh.vertices)} verts")

    if len(src_mesh.vertices) != len(dst_mesh.vertices):
        raise SystemExit(
            f"STOP: vertex counts differ - source {len(src_mesh.vertices)}, target "
            f"{len(dst_mesh.vertices)}. An index-to-index copy would put the mask "
            f"on the wrong geometry.")

    s_sha, d_sha = co_sha(src_mesh), co_sha(dst_mesh)
    print(f"COPYMASK::co_sha::source {s_sha}  target {d_sha}")
    if s_sha != d_sha:
        raise SystemExit(
            f"STOP: the two meshes hold different vertices, or the same vertices in a "
            f"different order (co_sha {s_sha} vs {d_sha}). Copying element i to "
            f"element i would scatter the mask across the body.")

    src_attr = src_mesh.color_attributes.get(ATTR)
    if src_attr is None:
        have = " | ".join(a.name for a in src_mesh.color_attributes) or "(none)"
        raise SystemExit(f"STOP: source mesh has no '{ATTR}' colour attribute. It has: {have}")
    if src_attr.domain != "POINT":
        # A CORNER attribute is one value per LOOP, and loops are only in the
        # same order when the polygons are too. That is a different check than
        # the one above, so rather than half-do it: refuse.
        raise SystemExit(
            f"STOP: '{ATTR}' is on the {src_attr.domain} domain. This copies POINT "
            f"attributes, where index i is vertex i; a corner attribute needs the "
            f"loop order checked as well.")

    existing = dst_mesh.color_attributes.get(ATTR)
    if existing is not None:
        print(f"COPYMASK::replacing::target already had '{ATTR}' ({existing.domain}/{existing.data_type})")
        dst_mesh.color_attributes.remove(existing)

    dst_attr = dst_mesh.color_attributes.new(name=ATTR, type=src_attr.data_type, domain="POINT")
    painted = 0
    for i, s in enumerate(src_attr.data):
        c = s.color
        dst_attr.data[i].color = c
        if c[0] + c[1] + c[2] > 0.15:
            painted += 1
    print(f"COPYMASK::copied::{len(src_attr.data)} values, {painted} painted "
          f"({100.0 * painted / max(len(src_attr.data), 1):.1f}%)")

    # Read it back off the TARGET rather than trusting the loop: same count,
    # and the same number of painted vertices as the source had.
    check = dst_mesh.color_attributes.get(ATTR)
    back = sum(1 for d in check.data if d.color[0] + d.color[1] + d.color[2] > 0.15)
    if back != painted:
        raise SystemExit(f"STOP: wrote {painted} painted vertices but read back {back}")
finally:
    # Remove only what the append brought in, newest kind first so a mesh is
    # unused by the time it is reached. Anything still in use is left alone -
    # if the target legitimately shares a datablock, removing it would be the
    # damage, not the tidiness.
    removed = 0
    for name in COLLECTIONS:
        coll = getattr(bpy.data, name)
        for item in list(set(coll) - before_ids[name]):
            try:
                if name == "objects" or item.users == 0:
                    coll.remove(item, do_unlink=True)
                    removed += 1
            except Exception as exc:      # a datablock another one still holds
                print(f"COPYMASK::left_behind::{name}/{item.name}: {exc}")
    # Second sweep: removing the objects orphans their meshes and materials,
    # which were still in use during the first pass.
    for name in COLLECTIONS:
        coll = getattr(bpy.data, name)
        for item in list(set(coll) - before_ids[name]):
            try:
                if item.users == 0:
                    coll.remove(item)
                    removed += 1
            except Exception:
                pass
    print(f"COPYMASK::cleanup::removed {removed} appended datablocks")

# Save the file the way it was saved: a .blend is compressed or not, and
# writing it back the other way changes its size by tens of megabytes for
# reasons that have nothing to do with this edit. Measured on longbo: saving
# his compressed 213 MB file uncompressed produced 265 MB, which read at first
# glance like the source's data having been left inside it. Blender exposes no
# "was this compressed" flag, so read the magic: a compressed .blend starts
# with zstd's 28 b5 2f fd, an uncompressed one with "BLENDER".
with open(TARGET, "rb") as fh:
    WAS_COMPRESSED = fh.read(4) == bytes([0x28, 0xB5, 0x2F, 0xFD])
print(f"COPYMASK::format::{'compressed' if WAS_COMPRESSED else 'uncompressed'}")

stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
backup = f"{os.path.splitext(TARGET)[0]}.bak-{stamp}.blend"
shutil.copy2(TARGET, backup)
print(f"COPYMASK::backup::{backup}")

bpy.ops.wm.save_as_mainfile(filepath=TARGET, compress=WAS_COMPRESSED)
print(f"COPYMASK::saved::{TARGET}")
print(f"COPYMASK::DONE::'{ATTR}' copied into {dst_obj.name}")
