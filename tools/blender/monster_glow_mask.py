"""monster_glow_mask.py - a monster head's mask that keeps its GLOWING parts its own colour.

    python tools/blender/monster_glow_mask.py <head.png> <mask.png> --hue LO,HI

A monster's head avatar is drawn through its battle ramp whole (web/src/lib/
monsterAvatarAura.ts): the painter's black mask recolours every pixel. A glow
- the deathknight's blue eyes in his helmet - is the brightest thing in the
render, so the ramp takes it to its palest stop and it comes out a flat white
(2026-10-04). This writes the mask that leaves such a glow alone: RED (the
mask's "skin", which the recolour never touches - combat/rampCanvas.ts) where
the render is saturated, bright and inside the hue window, black everywhere
else, which is the black mask's own "recolour this".

The hue window is HSV degrees, and may wrap: `--hue 180,250` is the
deathknight's blue, `--hue 340,20` a red. A pixel counts when its saturation
is at least `--sat` (0.35), its value at least `--val` (0.35) and its alpha
over half; the mask is then grown by one pixel so the glow's own soft rim is
kept with it. `--keep N` keeps only the N largest connected parts - the two
eyes - and drops the rest: a glow also lights the skin round it, and on the
gargoyle that lit lid under his left eye passed the hue test (2026-10-04).

Run it on the head render the avatar ships, and re-run it after every
re-render: the mask is that render's twin (tools/blender/README.md,
section 4).
"""
import argparse

import numpy as np
from PIL import Image, ImageFilter

ap = argparse.ArgumentParser()
ap.add_argument("head")
ap.add_argument("mask")
ap.add_argument("--hue", required=True, help="LO,HI in HSV degrees; LO > HI wraps through 0")
ap.add_argument("--sat", type=float, default=0.35, help="the least saturation a glow pixel has")
ap.add_argument("--val", type=float, default=0.35, help="the least HSV value a glow pixel has")
ap.add_argument("--keep", type=int, default=0, help="keep only the N largest connected parts (0 = all)")
args = ap.parse_args()
lo, hi = (float(v) for v in args.hue.split(","))

im = np.asarray(Image.open(args.head).convert("RGBA")).astype(float) / 255
rgb, a = im[..., :3], im[..., 3]
mx, mn = rgb.max(-1), rgb.min(-1)
d = mx - mn
s = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
safe = np.maximum(d, 1e-6)
h = np.where(mx == r, ((g - b) / safe) % 6, np.where(mx == g, (b - r) / safe + 2, (r - g) / safe + 4)) * 60
in_hue = (h >= lo) & (h <= hi) if lo <= hi else (h >= lo) | (h <= hi)
glow = in_hue & (d > 0) & (s >= args.sat) & (mx >= args.val) & (a > 0.5)
if args.keep:
    from scipy import ndimage
    lab, n = ndimage.label(glow)
    if n > args.keep:
        sizes = ndimage.sum(glow, lab, range(1, n + 1))
        keep = 1 + np.argsort(-sizes)[: args.keep]
        glow = np.isin(lab, keep)

grown = np.asarray(Image.fromarray((glow * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)))
out = np.zeros(im.shape[:2] + (3,), np.uint8)
out[..., 0] = grown
Image.fromarray(out).save(args.mask)
print(f"MASK::{args.mask} {int((grown > 0).sum())} glow px, hue {lo:g}-{hi:g}, sat {args.sat:g}, val {args.val:g}, keep {args.keep or 'all'}")
