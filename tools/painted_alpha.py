"""
Report the cut-out of every painted VFX picture (web/src/assets/vfx/painted).

A driver, not a checker, like tools/vfx_frame_edges.py: it measures and prints
JSON, and the test that runs it (paintedEdges.test.ts) decides what passes.

For each file, frame by frame (a strip of `frames` frames, or one frame when
the file is a still - paintedVfx.ts reads it the same way), it finds:

  - the largest alpha in each of the four outermost bands of `--margin` px:
    anything but 0 is artwork cut off by its own frame - a straight edge, a
    rectangle, on screen;
  - `faint`: the share of the outer band (a tenth of the frame on each side)
    that is faintly there (0 < alpha < 48) - a weak fill spanning the frame is
    a pale rectangle of background round the effect.

    python tools/painted_alpha.py --dir web/src/assets/vfx/painted --margin 2 --geometry '{"name": {"w":..,"h":..,"frames":..}}'
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image

FAINT = 48


def frame_report(alpha, x0: int, w: int, h: int, margin: int) -> dict:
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
    bw, bh = max(1, w // 10), max(1, h // 10)
    band = faint = 0
    for y in range(h):
        inner_row = bh <= y < h - bh
        for x in range(w):
            if inner_row and bw <= x < w - bw:
                continue
            band += 1
            a = alpha[x0 + x, y]
            if 0 < a < FAINT:
                faint += 1
    return {"top": top, "bottom": bottom, "left": left, "right": right, "faint": faint / max(1, band)}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True)
    ap.add_argument("--margin", type=int, default=2)
    ap.add_argument("--geometry", required=True, help='JSON {"<name>": {"w": int, "h": int, "frames": int}} - PAINTED')
    args = ap.parse_args()
    geometry = json.loads(args.geometry)
    out = []
    for f in sorted(Path(args.dir).glob("*.png")):
        spec = geometry.get(f.stem)
        im = Image.open(f).convert("RGBA")
        frames = 1
        if spec and spec["frames"] > 1 and im.width >= im.height * (spec["w"] * spec["frames"] / spec["h"]) / 2:
            frames = spec["frames"]
        fw = im.width // frames
        alpha = im.getchannel("A").load()
        out.append({"name": f.stem, "known": spec is not None, "width": im.width, "height": im.height, "frames": frames,
                    "edges": [{"frame": i, **frame_report(alpha, i * fw, fw, im.height, args.margin)} for i in range(frames)]})
    json.dump({"margin": args.margin, "faint": FAINT, "files": out}, sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main())
