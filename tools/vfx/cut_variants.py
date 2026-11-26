"""
Cut ONE strip of many different impact pictures out of a few source pictures (e.g. dark violet / black
formless smoke), so every hit looks a little different instead of repeating one pattern. Any character's impact
can be built this way.

    python tools/vfx/cut_variants.py --src a.png b.png ... --out web/src/assets/vfx/painted/imp_smoke.png \
        --frames 16 --size 256 --seed 11 [--darken 0.55 1.0] [--crop 0.38 0.75]

Each frame: one of the sources (in turn), a window cut out of it round a point of its own mass (`--crop`: the
window's side as a share of the source's object), turned by any angle and maybe mirrored, then laid under a soft
mask - a radial fall-off whose rim is warped by smooth noise, so no frame's outline is a circle and none shows
the window's straight edge - and darkened towards black by a factor drawn from `--darken`. A frame with too little
in it is cut again. Seeded: a rerun writes the same strip.

What it guarantees, for web/src/lib/combat/paintedEdges.test.ts: alpha 0 in
the outer 10 % of every frame (more than the test's 2 px, so a turn in the game cannot bring an edge in), and no
faint fill there. The game picks a frame per hit (web/src/lib/combat/impactVariety.ts) and turns, mirrors and
scales it again, so sixteen frames read as many more.

A source is any RGBA picture; its background is cleaned out first by tools/vfx/alpha_clean.py's clean().
Requirements: numpy, scipy, Pillow.
"""
import argparse, os, sys

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def load(path):
    a = np.asarray(Image.open(path).convert("RGBA")).astype(np.float32)
    import alpha_clean  # the veil and fringe out, alpha 0 away from the object
    a, _ = alpha_clean.clean(a)
    return a


def smooth_noise(rng, n, scale):
    """Smooth noise in -1..1 on an n x n grid, features about `scale` px."""
    g = rng.standard_normal((max(2, n // scale + 2),) * 2)
    z = ndimage.zoom(g, n / (g.shape[0] - 1), order=3)[:n, :n]
    return z / (np.abs(z).max() + 1e-6)


def mask(rng, n):
    """1 in the middle, falling to 0 by a rim that wanders between 0.55 and 0.8 of the half side."""
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    c = (n - 1) / 2
    r = np.hypot(xx - c, yy - c) / c
    # the rim stays inside 0.8 of the half side: the outer tenth of the frame is cleared after, and a rim
    # running past it would be cut there in a straight line
    rim = np.clip(0.64 + 0.2 * smooth_noise(rng, n, max(8, n // 4)), 0.4, 0.8)
    inner = rim * 0.62
    m = np.clip((rim - r) / np.maximum(rim - inner, 1e-3), 0, 1)
    return m * m * (3 - 2 * m)  # smoothstep


def cut(rng, src, size, crop, darken):
    A = src[..., 3]
    ys, xs = np.nonzero(A > 40)
    if len(xs) == 0:
        return None
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    obj = max(x1 - x0, y1 - y0)
    side = int(obj * rng.uniform(*crop))
    # round a point of the smoke's own outline half the time, so its wisps and curls make the frame's shape
    edge = ndimage.binary_dilation(A > 40, iterations=6) & ~ndimage.binary_erosion(A > 40, iterations=side // 6 + 1)
    ex, ey = np.nonzero(edge.T)
    if len(ex) and rng.random() < 0.5:
        k = rng.integers(len(ex)); cx, cy = ex[k], ey[k]
    else:
        k = rng.integers(len(xs)); cx, cy = xs[k], ys[k]
    im = Image.fromarray(np.clip(src, 0, 255).astype(np.uint8), "RGBA")
    pad = side
    big = Image.new("RGBA", (im.width + 2 * pad, im.height + 2 * pad), (0, 0, 0, 0))
    big.paste(im, (pad, pad))
    # where the source picture ends: a cut whose smoke reaches past it would show the picture's straight edge
    valid = Image.new("L", big.size, 0)
    valid.paste(255, (pad + 2, pad + 2, pad + im.width - 2, pad + im.height - 2))
    # a window 1.5 times as big turned, then its middle cut: no corner of the turned window ever shows
    half = int(side * 0.75)
    box = (cx + pad - half, cy + pad - half, cx + pad + half, cy + pad + half)
    turn, flip = float(rng.uniform(0, 360)), rng.random() < 0.5
    q = (2 * half - side) // 2
    def shape(img, resample):
        img = img.crop(box).rotate(turn, resample=resample)
        img = img.crop((q, q, q + side, q + side))
        return (img.transpose(Image.FLIP_LEFT_RIGHT) if flip else img).resize((size, size), resample)
    win, ok = shape(big, Image.BICUBIC), shape(valid, Image.NEAREST)
    a = np.asarray(win).astype(np.float32)
    a[..., 3] *= mask(rng, size)
    if (a[..., 3][np.asarray(ok) < 128] > 6).any():
        return None
    f = rng.uniform(*darken)
    a[..., :3] *= f
    a[..., 3][a[..., 3] < 6] = 0
    return a


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", nargs="+", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--frames", type=int, default=16)
    ap.add_argument("--size", type=int, default=256)
    ap.add_argument("--seed", type=int, default=11)
    ap.add_argument("--crop", type=float, nargs=2, default=(0.45, 0.9))
    ap.add_argument("--darken", type=float, nargs=2, default=(0.55, 1.0))
    ap.add_argument("--min-fill", type=float, default=0.18, help="least mean alpha (0..1) inside the inner half")
    o = ap.parse_args()
    rng = np.random.default_rng(o.seed)
    srcs = [load(p) for p in o.src]
    n = o.size
    band = max(3, n // 10)
    strip = np.zeros((n, n * o.frames, 4), np.float32)
    for i in range(o.frames):
        a = None
        for t in range(400):
            # its own source first; one that keeps failing hands the frame on to the next
            a = cut(rng, srcs[(i + t // 80) % len(srcs)], n, o.crop, o.darken)
            if a is None:
                continue
            inner = a[n // 4:3 * n // 4, n // 4:3 * n // 4, 3].mean() / 255
            if inner >= o.min_fill:
                break
            a = None
        if a is None:
            raise SystemExit(f"frame {i}: no cut met --min-fill in 400 tries")
        a[:band, :, 3] = 0; a[-band:, :, 3] = 0; a[:, :band, 3] = 0; a[:, -band:, 3] = 0
        strip[:, i * n:(i + 1) * n] = a
        print(f"frame {i}: inner fill {inner:.2f}")
    Image.fromarray(np.clip(strip, 0, 255).astype(np.uint8), "RGBA").save(o.out)
    print("wrote", o.out)


if __name__ == "__main__":
    main()
