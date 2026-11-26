#!/usr/bin/env python3
"""
build_masks_from_paint.py — Overlord Rising

Takes regions_paint.png from tools/region_painter.html and turns it into
fog-of-war masks. Each location has its own color in the paint file; a pixel
belongs to exactly one location, so the border between neighbors is already
resolved by the paint itself.

INPUT
    regions_paint.png   the painted map from the editor (index colors, black = nothing)
    worldmap.png         the clean map

OUTPUT (into --out)
    masks/mask_<id>.png   silhouette for Phaser's BitmapMask (one per location)
    masks/mask_sea.png    inverse of the union of every island mask (= the sea);
                           NOT a location, not in regions.json — WorldMapScene
                           hardcodes it into the revealed set on every refresh()
    regions.json          center + radius + bbox for the camera and the cutscene
    worldmap_dark.png     the darkened map layer
    debug_paint.png       a sanity-check preview (only with --debug)

USAGE
    pip install pillow numpy scipy
    python tools/build_masks_from_paint.py \
        --map assets/world/worldmap.png \
        --paint tools/regions_paint.png \
        --out assets/world --debug

PARAMETERS
    --grow        grow the painted area by this many px (default 0 — paint exactly)
    --feather     edge softness; default 1.2% of the map width
    --mask-scale  masks are saved downscaled (default 0.5)
    --min-part    drop fragments smaller than this fraction of the largest part (default 0.02)
"""

import argparse
import json
import os

import numpy as np
from PIL import Image, ImageOps, ImageEnhance, ImageFilter
from scipy import ndimage

# order and colors MUST match region_painter.html
PALETTE = [
    ("nelychbo",   (162, 108, 255)),
    ("windhaven",  (84, 182, 255)),
    ("sunderash",  (224, 180, 106)),
    ("frosthold",  (159, 216, 255)),
    ("dragonscar", (255, 122, 60)),
    ("verdanthia", (140, 224, 106)),
    ("mirehollow", (127, 143, 90)),
    ("hellvorge",  (255, 77, 60)),
    ("aurelium",   (255, 233, 168)),
    ("arena",      (201, 201, 214)),
]


def darken(img, desat=0.82, bright=0.44, contrast=0.85, tint=(38, 52, 48), tint_amt=0.26, blur=0.5):
    gray = ImageOps.grayscale(img).convert("RGB")
    out = Image.blend(img, gray, desat)
    out = ImageEnhance.Brightness(out).enhance(bright)
    out = ImageEnhance.Contrast(out).enhance(contrast)
    out = Image.blend(out, Image.new("RGB", img.size, tint), tint_amt)
    return out.filter(ImageFilter.GaussianBlur(blur)) if blur else out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--map", required=True)
    ap.add_argument("--paint", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--grow", type=float, default=0.0)
    ap.add_argument("--feather", type=float, default=None)
    ap.add_argument("--mask-scale", type=float, default=0.5)
    ap.add_argument("--min-part", type=float, default=0.02)
    ap.add_argument("--skip-dark", action="store_true")
    ap.add_argument("--debug", action="store_true")
    args = ap.parse_args()

    src = Image.open(args.map).convert("RGB")
    W, H = src.size
    feather = args.feather if args.feather is not None else W * 0.012
    print(f"map {W}x{H}   feather={feather:.0f}px   grow={args.grow:.0f}px")

    paint = Image.open(args.paint).convert("RGB")
    if paint.size != (W, H):
        print(f"paint {paint.size[0]}x{paint.size[1]} -> resizing to {W}x{H}")
        paint = paint.resize((W, H), Image.NEAREST)
    pa = np.asarray(paint).astype(np.int16)

    masks_dir = os.path.join(args.out, "masks")
    os.makedirs(masks_dir, exist_ok=True)
    ms = args.mask_scale
    out_size = (max(1, int(W * ms)), max(1, int(H * ms)))

    meta = {}
    used = np.zeros((H, W), bool)

    for rid, col in PALETTE:
        # tolerance for possible JPEG/resize drift
        d = np.abs(pa - np.array(col, dtype=np.int16)).sum(axis=2)
        m = d < 40
        if m.sum() < 200:
            print(f"  !! {rid:12s} not painted — skipping")
            continue

        # drop stray fragments (an accidental click elsewhere on the map)
        lab, n = ndimage.label(m)
        if n > 1:
            sz = ndimage.sum(m, lab, range(1, n + 1))
            keep = [i + 1 for i in range(n) if sz[i] >= sz.max() * args.min_part]
            dropped = n - len(keep)
            m = np.isin(lab, keep)
            if dropped:
                print(f"     {rid}: dropped {dropped} fragment(s)")

        m = ndimage.binary_fill_holes(m)
        if args.grow > 0:
            m = ndimage.distance_transform_edt(~m) <= args.grow

        used |= m

        img = Image.fromarray((m * 255).astype(np.uint8)).resize(out_size, Image.LANCZOS)
        img = img.filter(ImageFilter.GaussianBlur(max(1.0, feather * ms)))
        img.save(os.path.join(masks_dir, f"mask_{rid}.png"))

        ys, xs = np.where(m)
        x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
        meta[rid] = {
            "cx": round((x0 + x1) / 2 / W, 5),
            "cy": round((y0 + y1) / 2 / H, 5),
            "r": round(max(x1 - x0, y1 - y0) / 2 / W, 5),
            "bbox": [round(x0 / W, 5), round(y0 / H, 5), round(x1 / W, 5), round(y1 / H, 5)],
        }
        print(f"  {rid:12s} {m.mean()*100:5.1f} %  center=({meta[rid]['cx']:.3f},{meta[rid]['cy']:.3f})")

    missing = [rid for rid, _ in PALETTE if rid not in meta]
    if missing:
        print(f"\nMISSING: {', '.join(missing)} — paint them in region_painter.html")
    print(f"islands cover {used.mean()*100:.1f} % of the map, the rest ({100-used.mean()*100:.1f} %) is sea")

    # sea = inverse of the union of ALL island masks (before their own feather —
    # `used` is still a hard edge), with the SAME feather as the islands. That
    # way both feathered edges (the island feathers outward, the sea feathers
    # inward) meet exactly on the original hard boundary -> a soft transition
    # with no seam and no overlap. The sea is NOT a location (it's not in
    # regions.json) — the scene hardcodes it into the revealed set regardless
    # of player progress.
    sea = ~used
    sea_img = Image.fromarray((sea * 255).astype(np.uint8)).resize(out_size, Image.LANCZOS)
    sea_img = sea_img.filter(ImageFilter.GaussianBlur(max(1.0, feather * ms)))
    sea_img.save(os.path.join(masks_dir, "mask_sea.png"))
    print(f"  {'sea':12s} {sea.mean()*100:5.1f} %  (sea — always revealed)")

    with open(os.path.join(args.out, "regions.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"-> {os.path.join(args.out, 'regions.json')}")

    if not args.skip_dark:
        p = os.path.join(args.out, "worldmap_dark.png")
        darken(src).save(p)
        print(f"-> {p}")

    if args.debug:
        dark = darken(src)
        alpha = Image.fromarray((used * 255).astype(np.uint8)).filter(
            ImageFilter.GaussianBlur(max(1.0, feather)))
        p = os.path.join(args.out, "debug_paint.png")
        Image.composite(src, dark, alpha).save(p)
        print(f"-> {p}  (this is how the map would look with everything unlocked)")


if __name__ == "__main__":
    main()
