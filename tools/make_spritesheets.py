#!/usr/bin/env python3
"""
Build Phaser-ready spritesheets from Blender-rendered frame folders.

Expected input layout:

    <src>/<Variant>/<Animation>/0001.png, 0002.png, ...

    Variant  = Back  (seen from behind -> YOUR team / allies)
               Front (seen from the front -> enemies)
    Animation= one folder per animation (combat_idle, Hit, Mage_spell_1, ...)

TWO THINGS KEEP THE CHARACTER FROM JUMPING
------------------------------------------
1. ONE SHARED CROP BOX for every sheet -> identical frameWidth/frameHeight
   everywhere, so no frame-size change can shift the character.

2. PER-ANIMATION ALIGNMENT (--align, on by default). Blender may export each
   animation with the character standing in a slightly different spot. For
   every animation we measure the FEET (bottom edge of the non-transparent
   pixels) and the FEET CENTRE (horizontal centre of the bottom `--feet-band`
   pixels - NOT the whole bbox, because a staff or a cape drags the bbox
   centre sideways), then shift ALL its frames by ONE constant offset so those
   land on the reference animation's anchor.

   The offset is CONSTANT PER ANIMATION on purpose: shifting each frame
   individually would cancel the motion the animator put in (a lunge, the fall
   in `dead`) and turn the animation to mush. Per-animation only removes the
   animation-to-animation jump and leaves the animation itself untouched.

Usage:
    python tools/make_spritesheets.py <animations-dir>/Aqua_animace --name aqua
    python tools/make_spritesheets.py <src> --name <hero> --scale 0.5   # mobile-safe
    python tools/make_spritesheets.py <src> --name <hero> --no-align    # crop only

Requires: Pillow  (pip install pillow)
"""

from __future__ import annotations

import argparse
import math
import re
import statistics
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # pragma: no cover - environment guard
    sys.exit("Pillow is required:  pip install pillow")


# ---------------------------------------------------------------- naming ----
# Folder names differ between render passes (and in casing), so they are
# normalised to one canonical animation name. Add a line to support more.
ANIM_ALIASES = {
    "combat_idle": "idle",
    "combat_new_idle": "idle",
    "newest_idle": "idle",
    "combat_ready": "idle",
    "idle": "idle",
    "hit": "hit",
    "dead": "dead",
    "death": "dead",
    "mage_spell_1": "spell1",
    "mage_spell_2": "spell2",
    "mage_spell_3": "spell3",
    "attack": "attack",
    "cast": "cast",
}

# When several folders in the SAME variant map to the same animation, the one
# listed first wins (earlier = higher priority) and the others are skipped.
ANIM_SOURCE_PRIORITY = {
    "idle": ["newest_idle", "combat_new_idle", "combat_ready", "combat_idle", "idle"],
}

# Source folders to skip entirely. Without this an unrecognised folder becomes
# its own animation and gets a full (large) sheet nobody asked for.
#   idle_moznost - an ALTERNATIVE front idle sitting next to Combat_ready.
#                  Not wired up; move it into ANIM_ALIASES as "idle" to use it.
ANIM_IGNORE = {"idle_moznost"}

# which animations loop forever (Phaser repeat: -1) vs play once (repeat: 0)
LOOPING = {"idle", "run", "walk"}

# Directional variants (4-way facing, e.g. Flena's re-render) alongside
# the original 2-way back/front — added, not replacing, so every existing
# 2-view character's folders still resolve exactly as before.
VARIANT_ALIASES = {
    "back": "back", "front": "front",
    "ne": "ne", "nw": "nw", "se": "se", "sw": "sw",
}


def norm_anim(folder_name: str) -> str:
    key = folder_name.strip().lower()
    if key in ANIM_ALIASES:
        return ANIM_ALIASES[key]
    return re.sub(r"[^a-z0-9]+", "", key)


def norm_variant(folder_name: str) -> str | None:
    return VARIANT_ALIASES.get(folder_name.strip().lower())


def source_rank(anim: str, folder_name: str) -> int:
    order = ANIM_SOURCE_PRIORITY.get(anim)
    if not order:
        return 0
    key = folder_name.strip().lower()
    return order.index(key) if key in order else len(order)


# ------------------------------------------------------------- discovery ----
def discover(src: Path):
    """-> [(variant, anim, folder_name, [frame paths sorted])], best source per anim"""
    best: dict[tuple[str, str], tuple[int, str, list[Path]]] = {}
    for variant_dir in sorted(p for p in src.iterdir() if p.is_dir()):
        variant = norm_variant(variant_dir.name)
        if variant is None:
            print(f"  ! skipping unknown variant folder: {variant_dir.name}")
            continue
        for anim_dir in sorted(p for p in variant_dir.iterdir() if p.is_dir()):
            if anim_dir.name.strip().lower() in ANIM_IGNORE:
                print(f"  ~ skipping {variant}/{anim_dir.name} (in ANIM_IGNORE)")
                continue
            frames = sorted(anim_dir.glob("*.png"))
            if not frames:
                print(f"  ! no PNGs in {anim_dir}")
                continue
            anim = norm_anim(anim_dir.name)
            rank = source_rank(anim, anim_dir.name)
            # NOTE: subsampling happens later (main), once max_frames is known
            key = (variant, anim)
            prev = best.get(key)
            if prev is None or rank < prev[0]:
                if prev is not None:
                    print(f"  ~ {variant}/{anim}: using '{anim_dir.name}' instead of '{prev[1]}'")
                best[key] = (rank, anim_dir.name, frames)
            else:
                print(f"  ~ {variant}/{anim}: keeping '{prev[1]}', skipping '{anim_dir.name}'")
    return [(v, a, src_name, frames) for (v, a), (_r, src_name, frames) in sorted(best.items())]


# ------------------------------------------------------------- alignment ----
def feet_metrics(img: Image.Image, feet_band: int):
    """(feet centre x, feet y) of one frame, or None when fully transparent.

    The centre is taken from the BOTTOM `feet_band` pixels of the content, not
    from the whole bbox - a staff/cape would otherwise pull the centre sideways.
    """
    alpha = img.getchannel("A")
    bb = alpha.getbbox()
    if not bb:
        return None
    l, t, r, b = bb
    band_top = max(t, b - feet_band)
    band_bb = alpha.crop((l, band_top, r, b)).getbbox()
    cx = l + (band_bb[0] + band_bb[2]) / 2 if band_bb else (l + r) / 2
    return cx, float(b)


def measure_anchor(frames: list[Path], anchor_frames: int, feet_band: int):
    """Median (feet centre x, feet y) over the first `anchor_frames` frames."""
    xs, ys = [], []
    for f in frames[: max(1, anchor_frames)]:
        with Image.open(f) as im:
            m = feet_metrics(im.convert("RGBA"), feet_band)
        if m:
            xs.append(m[0])
            ys.append(m[1])
    if not xs:
        return None
    return statistics.median(xs), statistics.median(ys)


def compute_offsets(entries, ref_anim: str, anchor_frames: int, target_frames: int, feet_band: int):
    """-> {(variant, anim): (dx, dy)} aligning every animation to the reference
    animation of its OWN variant (back/front are never both on screen for one
    unit, and their camera angles genuinely differ).

    Two different statistics on purpose:
      * the REFERENCE (idle) is measured over `anchor_frames` (median) - it
        loops and bobs, so its average standing spot is the honest target;
      * every OTHER animation is measured over `target_frames` (default 1 =
        frame 0) - frame 0 is what is actually shown at the moment you switch
        to it, so matching that is what removes the visible jump.
    """
    measured = {}
    for variant, anim, _src, frames in entries:
        n = anchor_frames if anim == ref_anim else target_frames
        m = measure_anchor(frames, n, feet_band)
        if m:
            measured[(variant, anim)] = m

    offsets = {}
    for variant in sorted({v for v, _a, _s, _f in entries}):
        anchor = measured.get((variant, ref_anim))
        if anchor is None:  # no reference animation -> fall back to this variant's first
            cands = [k for k in measured if k[0] == variant]
            if not cands:
                continue
            anchor = measured[sorted(cands)[0]]
            print(f"  ! {variant}: no '{ref_anim}' animation, anchoring on {sorted(cands)[0][1]}")
        for (v, anim), (cx, cy) in measured.items():
            if v != variant:
                continue
            offsets[(v, anim)] = (round(anchor[0] - cx), round(anchor[1] - cy))
    return offsets, measured


# ------------------------------------------------------------ crop box ------
def union_bbox(entries, pad: int, offsets):
    """Union of the alpha bboxes over EVERY frame, AFTER each animation's
    alignment shift, + padding."""
    left = top = math.inf
    right = bottom = -math.inf
    src_w = src_h = 0
    scanned = 0

    for variant, anim, _src, frames in entries:
        dx, dy = offsets.get((variant, anim), (0, 0))
        for f in frames:
            with Image.open(f) as im:
                im = im.convert("RGBA")
                src_w, src_h = im.size
                bb = im.getchannel("A").getbbox()
            scanned += 1
            if bb:
                left = min(left, bb[0] + dx)
                top = min(top, bb[1] + dy)
                right = max(right, bb[2] + dx)
                bottom = max(bottom, bb[3] + dy)

    if right < 0:
        sys.exit("Every frame is fully transparent - nothing to crop.")

    # NOTE: no clamping to the source size - a shifted frame may legitimately
    # extend past the original border; Pillow pads the crop with transparency.
    box = (int(left) - pad, int(top) - pad, int(right) + pad, int(bottom) + pad)
    return box, scanned, (src_w, src_h)


# ---------------------------------------------------------- subsampling -----
def subsample(entries, max_frames: int, fps: int):
    """Evenly thin out any animation longer than `max_frames`.

    A very long take (e.g. a 250-frame idle) grids into a sheet taller than the
    GPU's max texture size, which fails to upload at all - the sprite then just
    doesn't render. Keeping every Nth frame preserves the FULL motion and its
    real-time duration; only the temporal resolution drops, so the animation
    must then be played back at a proportionally lower frameRate (reported per
    animation below, and stored as `fps` in heroAnims.ts).
    """
    if max_frames <= 0:
        return entries, {}
    out, played_fps = [], {}
    for variant, anim, src_name, frames in entries:
        n = len(frames)
        if n <= max_frames:
            out.append((variant, anim, src_name, frames))
            continue
        step = math.ceil(n / max_frames)
        kept = frames[::step]
        new_fps = max(1, round(fps / step))
        played_fps[(variant, anim)] = new_fps
        print(f"  ~ {variant}/{anim}: {n} frames is too many -> keeping every {step}. "
              f"frame {len(kept)}, play at {new_fps} fps (same speed)")
        out.append((variant, anim, src_name, kept))
    return out, played_fps


# --------------------------------------------------------------- layout -----
def grid_for(n: int, fw: int, cols_pref: int, max_width: int):
    """Single row while it fits in max_width, otherwise a grid."""
    if n * fw <= max_width:
        return n, 1
    cols = min(cols_pref, max(1, max_width // fw))
    return cols, math.ceil(n / cols)


# ----------------------------------------------------------------- build ----
def build(entries, box, offsets, out_dir: Path, name: str, scale: float, cols_pref: int, max_width: int,
          anim_scale: dict[str, float] | None = None):
    """Render the sheets.

    PER-ANIMATION SCALE is allowed (`anim_scale`) even though the crop box is
    shared. That is safe because placement is driven by FRACTIONS of the frame
    (feet / charFrac), which a uniform scale preserves - so a long animation can
    be rendered smaller to fit more frames in one texture (keeping full fps)
    while the dramatic short ones stay at full resolution.
    """
    crop_w = box[2] - box[0]
    crop_h = box[3] - box[1]
    anim_scale = anim_scale or {}

    out_dir.mkdir(parents=True, exist_ok=True)
    results = []

    for variant, anim, src_name, frames in entries:
        s = scale * anim_scale.get(anim, 1.0)
        fw = max(1, round(crop_w * s))
        fh = max(1, round(crop_h * s))
        resize = (fw, fh) != (crop_w, crop_h)
        dx, dy = offsets.get((variant, anim), (0, 0))
        # cropping at (box - offset) is the same as shifting the frame by
        # +offset and then cropping at box - one operation instead of two
        src_box = (box[0] - dx, box[1] - dy, box[2] - dx, box[3] - dy)
        n = len(frames)
        cols, rows = grid_for(n, fw, cols_pref, max_width)
        sheet = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))

        for i, f in enumerate(frames):
            with Image.open(f) as im:
                tile = im.convert("RGBA").crop(src_box)  # out-of-bounds pads transparent
            if resize:
                tile = tile.resize((fw, fh), Image.LANCZOS)
            sheet.paste(tile, ((i % cols) * fw, (i // cols) * fh))

        filename = f"{name}_{variant}_{anim}.png"
        sheet.save(out_dir / filename)
        results.append({
            "file": filename, "key": f"{name}_{variant}_{anim}",
            "variant": variant, "anim": anim, "source": src_name,
            "frames": n, "fw": fw, "fh": fh, "cols": cols, "rows": rows,
            "offset": (dx, dy),
            "sheet_w": sheet.width, "sheet_h": sheet.height,
        })
        sheet.close()

    return results, (crop_w, crop_h)


# ------------------------------------------------------------- verify -------
def verify_alignment(results, out_dir: Path, feet_band: int, anchor_frames: int):
    """Re-measure the feet on the FINISHED sheets. Uses the SAME statistic the
    alignment used (median over the first `anchor_frames` frames) - comparing a
    median-based anchor against a single frame 0 would report the animation's
    own motion as if it were misalignment."""
    print()
    print("-" * 72)
    print("ALIGNMENT CHECK (measured on the OUTPUT sheets)")
    print("-" * 72)
    # Measured as FRACTIONS of the frame, not pixels: animations may be rendered
    # at different per-animation scales, so raw pixel positions are not comparable.
    per_variant: dict[str, list[tuple[str, float, float, float, float]]] = {}
    for r in results:
        xs, ys = [], []
        band = max(1, round(feet_band * r["fh"] / max(1, max(x["fh"] for x in results))))
        with Image.open(out_dir / r["file"]) as im:
            sheet = im.convert("RGBA")
            for i in range(min(max(1, anchor_frames), r["frames"])):
                x0, y0 = (i % r["cols"]) * r["fw"], (i // r["cols"]) * r["fh"]
                m = feet_metrics(sheet.crop((x0, y0, x0 + r["fw"], y0 + r["fh"])), band)
                if m:
                    xs.append(m[0] / r["fw"])
                    ys.append(m[1] / r["fh"])
            # frame 0 alone, reported for context (includes real motion)
            f0 = feet_metrics(sheet.crop((0, 0, r["fw"], r["fh"])), band)
        if xs:
            per_variant.setdefault(r["variant"], []).append(
                (r["anim"], statistics.median(xs), statistics.median(ys),
                 f0[0] / r["fw"] if f0 else 0, f0[1] / r["fh"] if f0 else 0)
            )

    # FRAME 0 is the pass/fail metric: it is the frame shown at the moment you
    # switch animation, and it is what the alignment targets. The median column
    # is context only - it moves with each animation's own motion.
    ref = max(r["fh"] for r in results)  # express the spread in px of the biggest frame
    ok = True
    for variant, rows in sorted(per_variant.items()):
        sx = (max(fx for _a, _x, _y, fx, _fy in rows) - min(fx for _a, _x, _y, fx, _fy in rows)) * ref
        sy = (max(fy for _a, _x, _y, _fx, fy in rows) - min(fy for _a, _x, _y, _fx, fy in rows)) * ref
        print(f"\n  {variant}:  FRAME-0 spread  centre = {sx:.1f}px   feet-line = {sy:.1f}px   <- the switch-moment jump")
        for anim, x, y, fx, fy in sorted(rows):
            print(f"    {anim:8} frame0 centre={fx:.4f} feet={fy:.4f}   (median over anchor frames: {x:.4f} / {y:.4f})")
        if sx > 5 or sy > 5:
            ok = False
    print()
    print("  -> aligned: switching animation moves the character by at most a few px" if ok
          else "  -> WARNING: frame 0 still differs between animations, check the source renders")
    print("  note: positions are FRACTIONS of the frame (animations may use different scales);")
    print("        the median column drifting from frame0 is each animation's OWN motion, not misalignment")
    return [(v, [(a, x, y) for a, x, y, _fx, _fy in rows]) for v, rows in sorted(per_variant.items())]


# ---------------------------------------------------------------- report ----
def report(results, frame_size, box, src_size, out_dir: Path, asset_prefix: str, fps: int, per_variant):
    crop_w, crop_h = frame_size
    print()
    print("=" * 72)
    print(f"SHARED CROP BOX (l,t,r,b) = {box}   from source {src_size[0]}x{src_size[1]}  ({crop_w}x{crop_h})")
    print("Frame sizes per sheet below - a scaled animation still lines up, because")
    print("placement uses FRACTIONS of the frame (feet / charFrac), not pixels.")
    print(f"output dir: {out_dir}")
    print("=" * 72)
    print()

    hdr = f"{'file':30} {'frame':>10} {'frames':>6} {'fps':>4} {'shift':>10} {'grid':>7} {'sheet px':>12}"
    print(hdr)
    print("-" * len(hdr))
    oversized = []
    for r in results:
        shift = f"{r['offset'][0]:+d},{r['offset'][1]:+d}"
        grid = f"{r['cols']}x{r['rows']}"
        size = f"{r['sheet_w']}x{r['sheet_h']}"
        frame = f"{r['fw']}x{r['fh']}"
        flag = ""
        if r["sheet_w"] > 4096 or r["sheet_h"] > 4096:
            flag = "  <-- over 4096"
            oversized.append(r)
        print(f"{r['file']:30} {frame:>10} {r['frames']:>6} {r.get('fps', fps):>4} {shift:>10} {grid:>7} {size:>12}{flag}")

    # the feet line each variant now shares, as a fraction of frameHeight
    print()
    print("heroAnims.ts values (fractions of the frame - scale independent):")
    for variant, rows in per_variant:
        feet = statistics.median([y for _a, _x, y in rows])
        print(f"    {variant}: feet = {feet:.4f}")

    print()
    print("-" * 72)
    print("PHASER CODE")
    print("-" * 72)
    print("\n// --- preload() ---")
    for r in results:
        print(
            f"this.load.spritesheet('{r['key']}', '{asset_prefix}/{r['file']}', "
            f"{{ frameWidth: {r['fw']}, frameHeight: {r['fh']} }});"
        )

    print("\n// --- create() ---")
    for r in results:
        repeat = -1 if r["anim"] in LOOPING else 0
        note = "" if r.get("fps", fps) == fps else "   // thinned -> lower fps keeps the original speed"
        print(
            f"this.anims.create({{ key: '{r['key']}', "
            f"frames: this.anims.generateFrameNumbers('{r['key']}', "
            f"{{ start: 0, end: {r['frames'] - 1} }}), "
            f"frameRate: {r.get('fps', fps)}, repeat: {repeat} }});{note}"
        )

    if oversized:
        print()
        print("!" * 72)
        print("WARNING: these sheets exceed 4096px, which some mobile GPUs cannot")
        print("sample. Re-run with --scale to shrink (e.g. --scale 0.5):")
        for r in oversized:
            print(f"  {r['file']}  {r['sheet_w']}x{r['sheet_h']}")
        print("!" * 72)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src", type=Path, help="folder holding the Back/ and Front/ render passes")
    ap.add_argument("--out", type=Path, default=Path("web/public/sprites"),
                    help="output folder (default: web/public/sprites - served at /sprites)")
    ap.add_argument("--name", default=None, help="hero name prefix (default: source folder name, lowercased)")
    ap.add_argument("--pad", type=int, default=8, help="padding around the shared crop box (default 8)")
    ap.add_argument("--cols", type=int, default=8, help="columns when a single row would be too wide (default 8)")
    ap.add_argument("--max-width", type=int, default=4096, help="max sheet width before gridding (default 4096)")
    ap.add_argument("--scale", type=float, default=1.0, help="scale every frame (0.5 = half size) (default 1.0)")
    ap.add_argument("--fps", type=int, default=24, help="frameRate written into the generated Phaser code")
    ap.add_argument("--asset-prefix", default="assets/sprites",
                    help="path prefix used in the generated load.spritesheet() calls")
    ap.add_argument("--no-align", action="store_true", help="skip per-animation alignment (shared crop only)")
    ap.add_argument("--ref-anim", default="idle", help="animation every other one is aligned to (default idle)")
    ap.add_argument("--anchor-frames", type=int, default=5,
                    help="frames averaged (median) when measuring the REFERENCE animation (default 5)")
    ap.add_argument("--target-frames", type=int, default=1,
                    help="frames averaged for every other animation; 1 = frame 0, the frame shown "
                         "at the moment you switch to it (default 1)")
    ap.add_argument("--feet-band", type=int, default=12,
                    help="height in px of the bottom band used as 'the feet' (default 12)")
    ap.add_argument("--anim-scale", default="", metavar="idle=0.7,dead=0.8",
                    help="extra scale for specific animations. A long animation rendered smaller fits "
                         "more frames in one texture, so it can keep its FULL frame rate (smooth) while "
                         "short dramatic ones stay sharp. Placement still lines up, because it uses "
                         "fractions of the frame, not pixels.")
    ap.add_argument("--max-frames", type=int, default=0,
                    help="thin any animation longer than this by keeping every Nth frame, and report a "
                         "proportionally lower playback fps so the speed is unchanged (0 = off). Needed "
                         "for very long takes: their sheet can exceed the GPU max texture size and then "
                         "fails to upload entirely.")
    args = ap.parse_args()

    if not args.src.is_dir():
        sys.exit(f"source folder not found: {args.src}")

    name = (args.name or args.src.name).strip().lower().replace(" ", "_")
    name = re.sub(r"[^a-z0-9_]+", "", name) or "hero"

    print(f"scanning {args.src} ...")
    entries = discover(args.src)
    if not entries:
        sys.exit("no <Variant>/<Animation>/*.png folders found")

    for variant, anim, src_name, frames in entries:
        print(f"  {variant:5} {anim:8} <- {src_name:18} {len(frames):>3} frames")

    if args.max_frames > 0:
        print(f"\nthinning animations longer than {args.max_frames} frames ...")
        entries, played_fps = subsample(entries, args.max_frames, args.fps)
    else:
        played_fps = {}

    if args.no_align:
        offsets = {}
        print("\nalignment DISABLED (--no-align)")
    else:
        print(f"\naligning every animation to '{args.ref_anim}' (feet + feet-centre, one constant shift per animation) ...")
        offsets, measured = compute_offsets(
            entries, args.ref_anim, args.anchor_frames, args.target_frames, args.feet_band
        )
        for (v, a), (dx, dy) in sorted(offsets.items()):
            cx, cy = measured[(v, a)]
            print(f"  {v:5} {a:8} measured centre={cx:7.1f} feet={cy:7.1f}  ->  shift {dx:+d},{dy:+d}")

    print("\ncomputing ONE shared crop box across every (aligned) frame ...")
    box, scanned, src_size = union_bbox(entries, args.pad, offsets)
    print(f"  scanned {scanned} frames -> crop {box} ({box[2]-box[0]}x{box[3]-box[1]})")

    print("\nwriting spritesheets ...")
    anim_scale = {}
    for part in filter(None, (p.strip() for p in args.anim_scale.split(","))):
        k, _, v = part.partition("=")
        anim_scale[norm_anim(k)] = float(v)
    if anim_scale:
        print(f"\nper-animation scale: {anim_scale}")

    results, frame_size = build(entries, box, offsets, args.out, name, args.scale, args.cols,
                                args.max_width, anim_scale)
    for r in results:
        r["fps"] = played_fps.get((r["variant"], r["anim"]), args.fps)

    per_variant = verify_alignment(results, args.out, args.feet_band, args.anchor_frames)
    report(results, frame_size, box, src_size, args.out, args.asset_prefix.rstrip("/"), args.fps, per_variant)


if __name__ == "__main__":
    main()
