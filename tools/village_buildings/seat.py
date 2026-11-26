"""
Seat a generated village building on the island's ground.

    python tools/village_buildings/seat.py            # writes both buildings
    python tools/village_buildings/seat.py --check    # exit 1 if a written file differs

The Leonardo pictures (web/public/buildings/) were generated alone, from their
own camera, and were drawn straight onto the island: no shadow, a hard tile
edge, and the Sacrifice Hall seen from a steeper camera than the island. Read
off the base's diamond: for a square on the ground seen at elevation e, its two
near edges slope e*tan(a) and e/tan(a), so e = sqrt(product of the slopes). The
island's own deck (locationSummon.png, r 83.1 x 48.7) gives e = 0.59. The forge
measures 0.50 and 0.66 -> e = 0.58, the island's; the hall 0.51 and 1.20 ->
e = 0.78, which is why it looked tipped up at the viewer.

What each building gets (the designer's ask of 2026-10-12, "sit them on the
grass at the right angle, a shadow, nothing floating"):
- sacrifice: squashed vertically to 0.85 about its bottom corner - the base
  comes down to e = 0.66 while the dome keeps its shape (a vertical shear that
  made the diamond symmetric leaned the dome, and squashing all the way to 0.59
  flattened it); a contact shadow.
- upgrade: its angle is the island's; the hard rim of its yellow-grass tile is
  faded out over 12 px so the tile melts into the island's grass, and a
  contact shadow.

The shadow is its own picture, <id>_shadow.png, the same 512 square as the
building so VillageScene draws it with the building's own placement, under it,
and it never joins the building's pixel-perfect click target. It is the base's
diamond (the three visible corners and the fourth by symmetry) grown 8%,
blurred, shifted down-right, with a tight dark line where the base meets the
ground, faded out over the square's last 24 px.

2026-10-28, the icon pack's buildings (the designer approved the pack): the
pictures as delivered are in tools/village_buildings/source/, and both were
drawn at the island's camera - the hall measures 0.61 and 0.65 -> e = 0.63,
the forge 0.64 and 0.67 -> e = 0.65 - so neither is squashed, and the forge
stands on a stone slab with no grass rim to fade. Each keeps its contact
shadow. The forge's banner hangs out past its base on the right, so its base
corners are read below y 300 (`low`), not 200. The Leonardo pictures these
replaced are in git at 136b28b7 (sacrifice) and 3973451f (upgrade); with
squash 0.85 and feather 12 they gave the files of 2026-10-12.

The sources are files in the repo, so a rerun gives the same files:
"""
import argparse, sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "web" / "public" / "buildings"
SRC = Path(__file__).resolve().parent / "source"

# id -> how it is seated; `low` is the y below which the base's corners are read
BUILDINGS = {
    "sacrifice": dict(squash=1.0, feather=0, low=200, shadow=dict(alpha=0.65, blur=12)),
    "upgrade": dict(squash=1.0, feather=0, low=300, shadow=dict(alpha=0.55, blur=9)),
}


def source(name: str) -> Image.Image:
    return Image.open(SRC / f"{name}.png").convert("RGBA")


def corners(a: np.ndarray, low_y: int = 200):
    """The base diamond's left, bottom and right corners (alpha > 64, lower part of the square)."""
    m = a[..., 3] > 64
    ys, xs = np.nonzero(m)
    b = (float(xs[ys.argmax()]), float(ys.max()))
    low = ys > low_y
    l = (float(xs[low].min()), float(ys[low][xs[low].argmin()]))
    r = (float(xs[low].max()), float(ys[low][xs[low].argmax()]))
    return l, b, r


def squash(img: Image.Image, f: float) -> Image.Image:
    if f == 1.0:
        return img
    _, (xb, yb), _ = corners(np.array(img))
    # output y' = yb + f*(y - yb); PIL wants input = A * output
    return img.transform(img.size, Image.AFFINE, (1, 0, 0, 0, 1 / f, yb - yb / f), resample=Image.BICUBIC)


def feather(img: Image.Image, px: int) -> Image.Image:
    """Fade the ground tile's rim - only below the base's far edges, so the walls and the roof keep theirs."""
    if not px:
        return img
    a = np.array(img).astype(np.float32)
    l, b, r = corners(a.astype(np.uint8))
    t = (l[0] + r[0] - b[0], l[1] + r[1] - b[1])
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]

    def below(p, q, margin):
        return yy > p[1] + (xx - p[0]) * (q[1] - p[1]) / (q[0] - p[0]) - margin

    zone = np.where(xx < t[0], below(l, t, 8), below(t, r, 8))
    d = ndi.distance_transform_edt(a[..., 3] > 64)
    a[..., 3] = np.where(zone, a[..., 3] * np.clip(d / px, 0, 1), a[..., 3])
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def shadow(img: Image.Image, alpha: float, blur: int, grow=1.08, off=(6, 4), ao=0.5, low_y: int = 200) -> Image.Image:
    l, b, r = corners(np.array(img), low_y)
    t = (l[0] + r[0] - b[0], l[1] + r[1] - b[1])
    c = ((l[0] + r[0]) / 2, (l[1] + r[1] + b[1] + t[1]) / 4)

    def g(p, s):
        return (c[0] + (p[0] - c[0]) * s + off[0], c[1] + (p[1] - c[1]) * s + off[1])

    soft = Image.new("L", img.size, 0)
    ImageDraw.Draw(soft).polygon([g(p, grow) for p in (l, b, r, t)], fill=int(255 * alpha))
    soft = soft.filter(ImageFilter.GaussianBlur(blur))
    tight = Image.new("L", img.size, 0)
    ImageDraw.Draw(tight).polygon([g(p, 1.0) for p in (l, b, r, t)], fill=int(255 * ao))
    tight = tight.filter(ImageFilter.GaussianBlur(3))
    al = np.maximum(np.array(soft), np.array(tight)).astype(np.float32)
    # the blur reaches the square's edge on the hall: fade the last 24 px so no straight cut shows
    h, w = al.shape
    yy, xx = np.mgrid[0:h, 0:w]
    edge = np.minimum.reduce([xx, yy, w - 1 - xx, h - 1 - yy]).astype(np.float32)
    al = (al * np.clip(edge / 24, 0, 1)).astype(np.uint8)
    out = np.zeros((*al.shape, 4), np.uint8)
    out[..., 3] = al
    return Image.fromarray(out)


def seat(name: str):
    how = BUILDINGS[name]
    art = feather(squash(source(name), how["squash"]), how["feather"])
    return art, shadow(art, **how["shadow"], low_y=how["low"])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    bad = 0
    for name in BUILDINGS:
        art, sh = seat(name)
        for im, path in ((art, OUT / f"{name}.png"), (sh, OUT / f"{name}_shadow.png")):
            if args.check:
                same = path.exists() and np.array_equal(np.array(Image.open(path).convert("RGBA")), np.array(im))
                print(("ok   " if same else "DIFF ") + str(path.relative_to(REPO)))
                bad += not same
            else:
                im.save(path)
                print("wrote", path.relative_to(REPO))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
