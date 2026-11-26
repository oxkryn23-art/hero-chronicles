"""
Report the transparent margin of every frame of every VFX sheet.

A driver, not a checker: it measures and prints JSON, and the test that runs
it decides what is acceptable. A driver that carried its own expectation would
report a pass on the day the expectation and the rule drifted apart.

For each sheet it walks the strip frame by frame and, for each frame, finds the
largest alpha found in each of the four outermost bands of `--margin` pixels.
Zero on all four is a frame that cannot show its own cell edge.

    python tools/vfx_frame_edges.py --dir web/public/vfx/fx --margin 2

Output (stdout, one JSON object):

    {"margin": 2,
     "sheets": [{"name": "spark", "file": "spark.png", "width": 1020,
                 "height": 156, "frames": 6, "frameWidth": 170,
                 "edges": [{"frame": 0, "top": 0, "bottom": 0,
                            "left": 0, "right": 0}, ...]}]}

`frames` is derived from the manifest passed in with --geometry, because a
strip's own pixels cannot say how many frames it holds.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image


def edges_of(alpha, x0: int, w: int, h: int, margin: int) -> dict[str, int]:
    """The largest alpha in each outer band of one frame."""
    m = min(margin, w, h)
    top = bottom = left = right = 0
    for y in range(m):
        for x in range(w):
            top = max(top, alpha[x0 + x, y])
            bottom = max(bottom, alpha[x0 + x, h - 1 - y])
    for x in range(m):
        for y in range(h):
            left = max(left, alpha[x0 + x, y])
            right = max(right, alpha[x0 + w - 1 - x, y])
    return {"top": top, "bottom": bottom, "left": left, "right": right}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True, help="directory holding the sheets")
    ap.add_argument("--margin", type=int, default=2, help="how many pixels in from each edge")
    ap.add_argument(
        "--geometry",
        required=True,
        help='JSON {"<name>": {"w": int, "h": int, "n": int}} — the caller owns the frame grid',
    )
    args = ap.parse_args()

    root = Path(args.dir)
    geometry = json.loads(args.geometry)
    out = []
    for name, g in geometry.items():
        path = root / f"{name}.png"
        if not path.exists():
            out.append({"name": name, "file": str(path), "missing": True})
            continue
        img = Image.open(path).convert("RGBA")
        alpha = img.split()[3].load()
        w, h, n = int(g["w"]), int(g["h"]), int(g["n"])
        edges = []
        # Only walk the frames the geometry claims, and only while they fit:
        # a strip narrower than w*n is a separate complaint, which the caller
        # already makes from width/height.
        for f in range(n):
            x0 = f * w
            if x0 + w > img.width or h > img.height:
                break
            edges.append({"frame": f, **edges_of(alpha, x0, w, h, args.margin)})
        out.append({
            "name": name, "file": path.name,
            "width": img.width, "height": img.height,
            "frames": n, "frameWidth": w, "frameHeight": h,
            "edges": edges,
        })

    json.dump({"margin": args.margin, "sheets": out}, sys.stdout)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
