"""
make_icons.py - the element medallions: every element's orb inside the one frame.

    python tools/elements/make_icons.py                 # write web/public/elements/
    python tools/elements/make_icons.py --check         # verify, write nothing
    python tools/elements/make_icons.py --orbs SRC      # (once) cut the orbs and the frame

WHAT IS WRITTEN, for each of the eight elements (ELEMENTS below):
  - web/public/elements/<el>.png        256 x 256, the full frame
  - web/public/elements/small/<el>.png   64 x 64, the small frame (see SMALL)

THE SOURCES, in tools/elements/source/ (committed, processed):
  - frame.png  the developer's frame (2026-11-12), its white haze outside the
               ring cleared and the ring centred on the canvas, 1024 x 1024.
  - orbs/<el>.png  the orb that sits in the frame's opening, a square with a
               round alpha. light and dark: the designer's own pictures
               (2026-11-12) cut to their circle. The other six: the disc from
               inside the old silver frame of the medallions they replaced
               (web/public/elements/<el>.png at d282f8e6), radius 92 of 256.
The designer's ORIGINALS stay outside the repo, in an <assets>/elements/ folder
(light.png, dark.png, frame.png); `--orbs` re-cuts the sources from them.

THE SMALL FRAME (SMALL): at 64 px the frame's four spikes and its two-tone
ring blur into a grey rim around a smaller orb. The small icon is the same
frame without the spikes, its ring redrawn flat in the same two tones (a dark
outline, the silver band, the gold line next to the orb), the orb as large as
the opening allows - it is what every chip
(24 px on screen), the summon result's medallion and the Phaser chips draw.
"""
import argparse
import io
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
SRC = Path(__file__).resolve().parent / "source"
OUT = ROOT / "web" / "public" / "elements"
ELEMENTS = ["fire", "water", "wind", "earth", "ice", "lightning", "light", "dark"]
OLD_SIX = ELEMENTS[:6]
OLD_COMMIT = "d282f8e6"
OLD_ORB_R = 92  # of the old 256 px medallion: inside its silver frame's inner shadow

WORK = 1024  # the frame's working size
BIG = 256
SMALL = 64


def _largest(mask: np.ndarray) -> np.ndarray:
    lab, n = ndimage.label(mask)
    if n == 0:
        return mask
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    return lab == (1 + int(np.argmax(sizes)))


def cut_frame(src: Path) -> Image.Image:
    """The ring alone, centred, haze outside it gone, on a WORK square."""
    im = np.asarray(Image.open(src).convert("RGBA")).astype(np.float32)
    a = im[..., 3]
    ring = _largest(a > 128)
    keep = ndimage.binary_dilation(ring, iterations=4)
    a = np.where(keep, a, 0)
    # the opening: the transparent area holding the picture's centre
    h, w = a.shape
    opening = ndimage.label(a < 128)[0]
    lab_c = opening[h // 2, w // 2]
    hole = opening == lab_c
    ys, xs = np.nonzero(hole)
    cy, cx = ys.mean(), xs.mean()
    # everything in the hole is clear: no haze inside the ring either
    a = np.where(ndimage.binary_erosion(hole, iterations=2), 0, a)
    ys, xs = np.nonzero(a > 8)
    half = float(np.max(np.hypot(ys - cy, xs - cx))) + 2
    out = im.copy()
    out[..., 3] = a
    img = Image.fromarray(out.clip(0, 255).astype(np.uint8), "RGBA")
    box = (cx - half, cy - half, cx + half, cy + half)
    return img.resize((WORK, WORK), Image.LANCZOS, box=box)


def opening_radius(frame: Image.Image) -> float:
    """Radius of the frame's opening, in the frame's own pixels (centred)."""
    a = np.asarray(frame)[..., 3]
    lab = ndimage.label(a < 128)[0]
    hole = lab == lab[a.shape[0] // 2, a.shape[1] // 2]
    return float(np.sqrt(hole.sum() / np.pi))


def cut_orb_from_original(src: Path, size: int = 512) -> Image.Image:
    """The developer's orb: its circle, squared, alpha kept (no halo: its own cutout)."""
    im = Image.open(src).convert("RGBA")
    a = np.asarray(im)[..., 3]
    bbox = Image.fromarray(((a > 200) * 255).astype(np.uint8)).getbbox()
    orb = im.crop(bbox).resize((size, size), Image.LANCZOS)
    return _round(orb, size / 2 - 1)


def cut_orb_from_old(el: str) -> Image.Image:
    data = subprocess.run(
        ["git", "-C", str(ROOT), "show", f"{OLD_COMMIT}:web/public/elements/{el}.png"],
        check=True, capture_output=True).stdout
    im = Image.open(io.BytesIO(data)).convert("RGBA")
    c = 128
    orb = im.crop((c - OLD_ORB_R, c - OLD_ORB_R, c + OLD_ORB_R, c + OLD_ORB_R))
    return _round(orb, OLD_ORB_R - 0.5)


def _round(img: Image.Image, r: float) -> Image.Image:
    """A soft-edged circular alpha of radius r on img's centre (1 px ramp)."""
    w, h = img.size
    yy, xx = np.mgrid[0:h, 0:w]
    d = np.hypot(yy + 0.5 - h / 2, xx + 0.5 - w / 2)
    m = np.clip(r - d + 0.5, 0, 1)
    arr = np.asarray(img).astype(np.float32)
    arr[..., 3] = arr[..., 3] * m
    return Image.fromarray(arr.clip(0, 255).astype(np.uint8), "RGBA")


def compose_big(frame: Image.Image, orb: Image.Image) -> Image.Image:
    r = opening_radius(frame) * BIG / WORK
    f = frame.resize((BIG, BIG), Image.LANCZOS)
    d = int(round(2 * (r + 3)))  # the orb tucks 3 px under the ring's inner edge
    o = orb.resize((d, d), Image.LANCZOS)
    out = Image.new("RGBA", (BIG, BIG), (0, 0, 0, 0))
    out.alpha_composite(o, ((BIG - d) // 2, (BIG - d) // 2))
    out.alpha_composite(f)
    return out


# the small frame, drawn at 4x then reduced: the big frame's two tones, flat
OUTLINE = (34, 30, 30, 255)
SILVER = (168, 170, 176, 255)
SILVER_HI = (236, 238, 242, 255)
GOLD = (214, 168, 74, 255)


def compose_small(orb: Image.Image) -> Image.Image:
    k = 4
    S = SMALL * k
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    c = S / 2
    r_outer = c - 1 * k
    band = 5 * k  # the ring, outline included
    r_orb = r_outer - band + 1.5 * k
    d = int(round(2 * r_orb))
    o = orb.resize((d, d), Image.LANCZOS)
    out.alpha_composite(o, (int(round(c - d / 2)), int(round(c - d / 2))))
    ring = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    g = ImageDraw.Draw(ring)
    def circle(r, **kw):
        g.ellipse((c - r, c - r, c + r, c + r), **kw)
    # outside in: a dark outline, the silver band, the gold line next to the orb
    circle(r_outer, outline=OUTLINE, width=band)
    circle(r_outer - 1 * k, outline=SILVER, width=int(2.5 * k))
    circle(r_outer - 3.5 * k, outline=GOLD, width=int(1.5 * k))
    # the silver catching the light along the top, as on the big frame
    ImageDraw.Draw(ring).arc((c - r_outer + 1.6 * k, c - r_outer + 1.6 * k, c + r_outer - 1.6 * k, c + r_outer - 1.6 * k),
                             200, 330, fill=SILVER_HI, width=int(1.0 * k))
    out.alpha_composite(ring)
    return out.resize((SMALL, SMALL), Image.LANCZOS)


def build() -> dict[str, bytes]:
    frame = Image.open(SRC / "frame.png").convert("RGBA")
    files: dict[str, bytes] = {}
    for el in ELEMENTS:
        orb = Image.open(SRC / "orbs" / f"{el}.png").convert("RGBA")
        for rel, img in ((f"{el}.png", compose_big(frame, orb)), (f"small/{el}.png", compose_small(orb))):
            buf = io.BytesIO()
            img.save(buf, "PNG", optimize=True)
            files[rel] = buf.getvalue()
    return files


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--orbs", metavar="SRC", help="the originals' folder: re-cut source/")
    args = ap.parse_args()
    if args.orbs:
        src = Path(args.orbs)
        (SRC / "orbs").mkdir(parents=True, exist_ok=True)
        cut_frame(src / "frame.png").save(SRC / "frame.png", optimize=True)
        for el in ("light", "dark"):
            cut_orb_from_original(src / f"{el}.png").save(SRC / "orbs" / f"{el}.png", optimize=True)
        for el in OLD_SIX:
            cut_orb_from_old(el).save(SRC / "orbs" / f"{el}.png", optimize=True)
        print("source/ cut from", src)
    files = build()
    bad = 0
    for rel, data in files.items():
        p = OUT / rel
        if args.check:
            same = p.exists() and np.array_equal(
                np.asarray(Image.open(p).convert("RGBA")), np.asarray(Image.open(io.BytesIO(data)).convert("RGBA")))
            if not same:
                print("stale:", rel)
                bad += 1
        else:
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(data)
    if not args.check:
        print(f"wrote {len(files)} files to {OUT}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
