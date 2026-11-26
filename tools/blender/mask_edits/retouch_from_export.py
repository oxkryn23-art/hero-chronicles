"""Turn a retouched copy of a render into the `<id>_colour_edit.png` layer.

The easy way to mark what is wrong on a head is to paint straight onto a copy
of `<id>_source/render.png` and export the whole picture. That export is the
render PLUS the strokes, so the strokes are found by difference: every pixel
the export changed, on a pixel the render has fully opaque.

    python tools/blender/mask_edits/retouch_from_export.py \
        masky/<id>_colour_<date>.png <id>_source/render.png <id>_colour_edit.png

WHY ONLY FULLY OPAQUE PIXELS. A paint program re-rounds the half-transparent
rim of the silhouette on export; on dagerna's first export that was 3471
pixels of the 4438 that differed, none of them painted. `--min-diff` does the
same for a stroke's faint antialiased fringe.

The layer keeps the painted colour for anyone looking at it, but
render_avatar.py reads only WHERE - see tools/blender/colour_edit.py.

NEW STROKES ARE ADDED TO THE LAYER THAT IS THERE. `<id>_source/render.png` is
the FINISHED render, retouch included, so an export painted over it differs
from it only where the new strokes are - and writing just those would throw
the earlier marks away. So an existing `out` is kept and the new strokes are
laid over it; `--replace` starts a layer from nothing.
"""
from __future__ import annotations

import argparse
import sys

import numpy as np
from PIL import Image


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("export")
    ap.add_argument("render")
    ap.add_argument("out")
    ap.add_argument("--min-diff", type=int, default=12,
                    help="sum of |dR|+|dG|+|dB| a pixel must change by to count (default 12)")
    ap.add_argument("--report-only", action="store_true")
    ap.add_argument("--replace", action="store_true",
                    help="start the layer from nothing instead of adding to an existing one")
    a = ap.parse_args()
    e = np.array(Image.open(a.export).convert("RGBA")).astype(int)
    r = np.array(Image.open(a.render).convert("RGBA")).astype(int)
    if e.shape != r.shape:
        print(f"STOP: {a.export} is {e.shape[1]}x{e.shape[0]}, the render is {r.shape[1]}x{r.shape[0]}")
        return 1
    d = np.abs(e[..., :3] - r[..., :3]).sum(-1)
    solid = r[..., 3] == 255
    painted = solid & (d >= a.min_diff)
    rim = (r[..., 3] > 0) & (~solid) & (np.any(e != r, axis=-1))
    print(f"{a.export}: {int(painted.sum())} painted px on the opaque render, "
          f"{int(rim.sum())} changed px on the half-transparent rim ignored")
    ys, xs = np.where(painted)
    if not len(ys):
        print("STOP: nothing painted - is this the right render?")
        return 1
    print(f"  bbox x{xs.min()}..{xs.max()} y{ys.min()}..{ys.max()}, mean change {d[painted].mean():.0f}")
    if a.report_only:
        print("  --report-only: nothing written")
        return 0
    import os
    if os.path.exists(a.out) and not a.replace:
        out = np.array(Image.open(a.out).convert("RGBA"))
        if out.shape != e.shape:
            print(f"STOP: the existing {a.out} is {out.shape[1]}x{out.shape[0]}; --replace to start over")
            return 1
        kept = int((out[..., 3] > 127).sum())
    else:
        out = np.zeros_like(e, dtype=np.uint8)
        kept = 0
    out[painted, :3] = e[painted, :3]
    out[painted, 3] = 255
    total = int((out[..., 3] > 127).sum())
    Image.fromarray(out, "RGBA").save(a.out)
    print(f"  wrote {a.out}: {kept} px it already had, {total} px now")
    return 0


if __name__ == "__main__":
    sys.exit(main())
