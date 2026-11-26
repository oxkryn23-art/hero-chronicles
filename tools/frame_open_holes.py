"""
frame_open_holes.py - make the reward frame's corner holes see-through (2026-10-04).

cisteborder.png's corner ornament has two heart curls per corner, and each
one's interior is a round black spot. They were painted black and fully
opaque; the designer wants the panel's smoke to show through them. This cuts exactly those spots out and leaves every other
pixel of the frame as it was.

How a spot is found. The four corners are drawn alike but not mirror-exact,
and a heart's outline has small gaps through which its black runs on into the
rest of the ornament - so each spot is named by an ELLIPSE of its own, in
SPOTS, measured on the frame around the heart's ring and kept just inside it:
  - "dark" = opaque, near-black pixels (luminance < --dark);
  - "line" = the light strokes (luminance >= --line), dilated by --close px;
  - the spot is the dark region not crossed by the dilated line, INSIDE the
    ellipse, joined to its centre - the ellipse is what stops a gap from
    leaking the spot into the ornament around it. The heart's own light
    swirls are not dark, so they stay;
  - it is grown back by --close px, still inside the ellipse and the dark,
    so it reaches the strokes it was dilated away from;
  - its edge is feathered (gaussian, --feather px) and the frame's alpha is
    multiplied by (1 - spot): the strokes' own anti-aliased rims stay.

    python tools/frame_open_holes.py web/_legacy_prerepack/chest/cisteborder.png web/public/chest/cisteborder.png

Then the smoke's mask is rebuilt from the new frame (tools/frame_inside_mask.py)
- the spots are enclosed by the frame, so they are inside it.
web/src/lib/frameMask.test.ts holds both files to these rules.
"""
import argparse

import numpy as np
from PIL import Image
from scipy import ndimage

# The two heart curls in each corner: centre and radii (frame pixels,
# 2688x1536) of an ellipse just inside each heart's ring, measured on the frame.
SPOTS = [
    (112, 76, 21, 12), (65, 114, 12, 17),  # top-left: the top heart, the side heart
    (2577, 76, 20, 12), (2616, 115, 12, 18),  # top-right
    (61, 1421, 15, 20), (100, 1451, 17, 16),  # bottom-left: the side heart, the bottom heart
    (2617, 1421, 16, 19), (2585, 1451, 21, 16),  # bottom-right
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("--dark", type=float, default=40)
    ap.add_argument("--line", type=float, default=90)
    ap.add_argument("--close", type=int, default=2)
    ap.add_argument("--feather", type=float, default=0.8)
    a = ap.parse_args()

    img = Image.open(a.src).convert("RGBA")
    px = np.asarray(img).astype(np.float64)
    h, w = px.shape[:2]
    lum = px[:, :, 0] * 0.299 + px[:, :, 1] * 0.587 + px[:, :, 2] * 0.114
    alpha = px[:, :, 3]
    dark = (lum < a.dark) & (alpha > 200)
    line = ndimage.binary_dilation(lum >= a.line, iterations=a.close)
    yy, xx = np.mgrid[0:h, 0:w]

    spots = np.zeros((h, w), bool)
    for (cx, cy, rx, ry) in SPOTS:
        ell = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1
        labels, _ = ndimage.label(dark & ~line & ell)
        k = labels[cy, cx]
        if k == 0:
            win = labels[cy - 3:cy + 4, cx - 3:cx + 4]
            ks = win[win > 0]
            if not len(ks):
                raise SystemExit(f"no dark spot at the centre of ({cx},{cy}); refusing")
            k = np.bincount(ks).argmax()
        region = labels == k
        grown = ndimage.binary_dilation(region, iterations=a.close) & dark & ell
        spots |= grown
        print(f"spot ({cx},{cy}) {rx}x{ry}: {int(region.sum())} px, {int(grown.sum())} px grown back "
              f"({int(grown.sum()) * 100 // int(ell.sum())}% of its ellipse)")

    soft = np.clip(ndimage.gaussian_filter(spots.astype(np.float64), a.feather) * 1.0, 0, 1)
    soft = np.maximum(soft, spots.astype(np.float64))  # fully clear inside, feathered only outward
    out = px.copy()
    out[:, :, 3] = np.round(alpha * (1 - soft))
    Image.fromarray(out.astype(np.uint8), "RGBA").save(a.out, optimize=True)
    changed = int((out[:, :, 3] != alpha).sum())
    print(f"{a.out}: {changed} px of alpha changed, {int(spots.sum())} px fully clear")


if __name__ == "__main__":
    main()
