#!/usr/bin/env python3
"""convert_drawing.py - turn a hand-drawn PNG into a mask overlay the guard accepts.

    python tools/blender/mask_edits/convert_drawing.py <drawing.png> <out.png>
        [--step-for-round 2] [--coverage 0.5] [--report-only]

WHAT A DRAWING IS ALLOWED TO LOOK LIKE. Whatever the paint program produced:
a WHITE background instead of a transparent one, strokes in an APPROXIMATE
dark green rather than the exact byte values, and an ANTIALIASED edge. None of
those three survive into the overlay, because `apply_mask_edit` in
render_avatar.py refuses anything that is not an exact step colour - and it
refuses rather than rounding on purpose, since a silently rounded colour is a
part recoloured at the wrong step with nothing on screen to say so.

This is the converter that stands between the two. It is NOT part of the
render: the overlay is a file on disk, and this only writes it.

THE THREE CONVERSIONS

  1. BACKGROUND -> TRANSPARENT. A pixel counts as background if it is
     transparent already, or if it is near-white. Near-white rather than
     exactly white because a JPEG round trip or a soft brush leaves 254s.

  2. COLOUR -> THE NEAREST STEP. Every ink pixel is snapped to whichever
     allowed colour it is closest to in RGB. The distances are printed, and a
     pixel further than --max-dist from every allowed colour is a STOP, not a
     guess: "dark green" that is nearer to step 3 than to step 1 is a drawing
     nobody can read back, and quietly picking one is how a beard ends up at
     the eyes' step.

  3. ANTIALIASING -> GONE. A pixel is kept at FULL opacity when its alpha (or,
     on a white background, its coverage) is at or above --coverage, and
     dropped entirely below it. The default 0.5 is the ordinary "more than
     half the pixel is ink" rule, which keeps a stroke the width it was drawn
     and does not grow it by a ring.

WHAT IT PRINTS, and why the printing is the point: how many pixels went to
each step, how many were partial and which way each went, and the blobs it
found with their bounding boxes. The blob list is how the DEVELOPER checks that
the converter read his drawing the way he meant it - an iris that came out as
step 1 is obvious in that list and invisible in the PNG, which is 26/255 green
on black either way.
"""
from __future__ import annotations

import argparse
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

#: The overlay's vocabulary, as `apply_mask_edit` and tests/tools/maskEdit.test.ts
#: both spell it. Kept here as a literal rather than imported because
#: render_avatar.py only runs inside Blender; the two are held together by the
#: test, which reads this file's table and the renderer's.
STEP_COLOURS: dict[tuple[int, int, int], str] = {
    (0, 26, 0): "step 1",
    (0, 51, 0): "step 2",
    (0, 77, 0): "step 3",
    (0, 102, 0): "step 4",
    (0, 128, 0): "step 5",
    (0, 0, 0): "step 6 (the costume proper)",
    (255, 0, 0): "skin - never recolour",
    (255, 255, 0): "a protected prop",
}


def blobs(mask: np.ndarray) -> list[tuple[int, tuple[int, int, int, int], tuple[float, float]]]:
    """8-connected components as (pixel count, bbox x0,y0,x1,y1, centroid x,y)."""
    lab = np.zeros(mask.shape, np.int32)
    out: list[tuple[int, tuple[int, int, int, int], tuple[float, float]]] = []
    n = 0
    for y0, x0 in zip(*np.nonzero(mask)):
        if lab[y0, x0]:
            continue
        n += 1
        lab[y0, x0] = n
        q = deque([(y0, x0)])
        px: list[tuple[int, int]] = []
        while q:
            y, x = q.popleft()
            px.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if (0 <= yy < mask.shape[0] and 0 <= xx < mask.shape[1]
                            and mask[yy, xx] and not lab[yy, xx]):
                        lab[yy, xx] = n
                        q.append((yy, xx))
        a = np.array(px)
        out.append((len(px),
                    (int(a[:, 1].min()), int(a[:, 0].min()), int(a[:, 1].max()), int(a[:, 0].max())),
                    (float(a[:, 1].mean()), float(a[:, 0].mean()))))
    return sorted(out, reverse=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("drawing")
    ap.add_argument("out")
    ap.add_argument("--coverage", type=float, default=0.5,
                    help="ink from this coverage up, background below (default 0.5)")
    ap.add_argument("--white", type=int, default=230,
                    help="a pixel with every channel at or above this is background (default 230)")
    ap.add_argument("--max-dist", type=float, default=60.0,
                    help="STOP if an ink colour is further than this from every allowed one")
    ap.add_argument("--report-only", action="store_true", help="measure, write nothing")
    args = ap.parse_args()

    src = Path(args.drawing)
    im = Image.open(src)
    a = np.array(im.convert("RGBA"))
    h, w = a.shape[:2]
    rgb = a[..., :3].astype(np.int32)
    al = a[..., 3].astype(np.float32) / 255.0

    # COVERAGE, and it is the PRODUCT of the two ways a pixel can be background,
    # not the larger of them. A transparent-background drawing hides its
    # background in the alpha and leaves the RGB under it at whatever the paint
    # program felt like - usually 0,0,0, which is pure black and an allowed
    # colour, so reading the RGB alone turns the whole background into step 6.
    # (That is not hypothetical: it is what the first version of this file did
    # to all three of the designer's drawings.) A white-background drawing has
    # alpha 1 everywhere and hides its background in the RGB. Multiplying makes
    # either one enough to call a pixel background, and makes a half-covered
    # edge come out at a half in both:
    #   transparent bg  0.0 * 1.0   = 0     white bg   1.0 * 0.0 = 0
    #   edge, transp.   0.5 * 1.0   = 0.5   edge, wh.  1.0 * 0.5 = 0.5
    near_white = np.all(rgb >= args.white, axis=-1)
    white_cov = np.where(near_white, 0.0, (255 - rgb.min(axis=-1)) / 255.0)
    cov = al * white_cov

    ink = cov >= args.coverage
    partial = (cov > 0.0) & (cov < 1.0)
    dropped = partial & ~ink
    kept = partial & ink

    print(f"{src.name}  {w}x{h}  mode {im.mode}")
    print(f"  ink pixels: {int(ink.sum())}   background: {int((~ink).sum())}")
    print(f"  partial coverage (antialiasing): {int(partial.sum())} px"
          f"  -> kept at full opacity {int(kept.sum())}, dropped {int(dropped.sum())}"
          f"  (threshold {args.coverage})")

    if not ink.any():
        print("STOP: the drawing has no ink at all", file=sys.stderr)
        return 1

    # COLOUR -> NEAREST STEP. On the ink only; the background's colour is
    # whatever the paint program left under the transparency and means nothing.
    allowed = np.array(list(STEP_COLOURS.keys()), np.int32)
    # UN-COMPOSITE FROM THE WHITE FIRST. A soft brush on a white background
    # leaves its edge pixels part stroke and part paper, so the colour stored
    # there is neither - a blurred #001A00 edge reads as rgb(39,86,46), which is
    # 60-odd from every allowed colour and would be refused as unreadable even
    # though the stroke itself is perfectly clear. The paint program composited
    # `stroke*cov + 255*(1-cov)`; this undoes exactly that, so an edge pixel is
    # matched on the colour it was DRAWN in rather than on how much paper shows
    # through it. On a transparent-background drawing white_cov is 1 wherever
    # there is any ink, so this is the identity and nothing moves.
    wc = np.clip(white_cov, 1e-6, 1.0)[..., None]
    straight = np.clip((rgb - 255.0 * (1.0 - wc)) / wc, 0, 255)
    ink_rgb = np.rint(straight[ink]).astype(np.int32)
    d = np.linalg.norm(ink_rgb[:, None, :] - allowed[None, :, :], axis=-1)
    pick = d.argmin(axis=1)
    worst = float(d.min(axis=1).max())
    if worst > args.max_dist:
        bad = ink_rgb[d.min(axis=1) > args.max_dist]
        uniq = sorted(set(map(tuple, bad.tolist())))[:8]
        print(f"STOP: {len(bad)} ink pixel(s) are more than {args.max_dist} from every allowed "
              f"colour, e.g. {uniq}. Repaint them or widen --max-dist.", file=sys.stderr)
        return 1
    print(f"  worst colour distance to an allowed step: {worst:.1f} (limit {args.max_dist})")

    out = np.zeros((h, w, 4), np.uint8)
    idx = np.zeros((h, w), np.int32) - 1
    idx[ink] = pick
    for i, col in enumerate(allowed):
        m = idx == i
        if not m.any():
            continue
        out[m, :3] = col.astype(np.uint8)
        out[m, 3] = 255
        name = STEP_COLOURS[tuple(int(c) for c in col)]
        hexs = "#%02X%02X%02X" % tuple(int(c) for c in col)
        bs = blobs(m)
        moved = int((np.any(rgb[m] != col, axis=-1)).sum())
        print(f"  {hexs}  {name}: {int(m.sum())} px in {len(bs)} blob(s)"
              f"   ({moved} of them had a different colour in the drawing)")
        for n, bb, c in bs[:12]:
            print(f"      {n:6d} px  bbox x{bb[0]}..{bb[2]} y{bb[1]}..{bb[3]}"
                  f"  centroid ({c[0]:.0f},{c[1]:.0f})")

    if args.report_only:
        print("  --report-only: nothing written")
        return 0
    Image.fromarray(out, "RGBA").save(args.out)
    print(f"  wrote {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
