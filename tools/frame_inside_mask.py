"""
frame_inside_mask.py - the INSIDE of a frame image, as a mask (2026-10-04).

A frame drawn over a panel (the reward scene's cisteborder.png) is mostly
see-through: its interior, and holes in its corner ornament. Whatever sits
under the panel - the reward scene's smoke - must fill all of that and stop
at the frame's OUTER edge. This finds that edge from the frame itself:

  - every pixel with alpha below --threshold is "clear";
  - clear pixels joined (4-way) to the image's border are OUTSIDE the frame;
  - everything else - the frame's own strokes, its interior, and clear holes
    that the strokes enclose - is INSIDE;
  - the inside is shrunk by --erode pixels, so the fill tucks under the outer
    line instead of touching its anti-aliased rim.

The mask is written at 1/--scale of the frame's size (white, alpha = inside),
and is used stretched over the same box as the frame (CSS mask-size 100% 100%),
so it lines up with the frame however the frame is scaled.

    python tools/frame_inside_mask.py web/public/chest/cisteborder.png web/public/chest/cisteborder-inside.png

web/src/lib/frameMask.test.ts rebuilds the same answer from the frame and
holds the committed mask to it.
"""
import argparse

import numpy as np
from PIL import Image
from scipy import ndimage


def inside_mask(alpha: np.ndarray, threshold: int, erode: int) -> np.ndarray:
    clear = alpha < threshold
    labels, _ = ndimage.label(clear)  # 4-connectivity by default
    border = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    outside = np.isin(labels, border[border > 0])
    inside = ~outside
    if erode > 0:
        inside = ndimage.binary_erosion(inside, iterations=erode, border_value=0)
    return inside


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("frame")
    ap.add_argument("out")
    ap.add_argument("--threshold", type=int, default=10)
    ap.add_argument("--erode", type=int, default=2)
    ap.add_argument("--scale", type=int, default=2)
    a = ap.parse_args()

    frame = Image.open(a.frame).convert("RGBA")
    alpha = np.asarray(frame)[:, :, 3]
    inside = inside_mask(alpha, a.threshold, a.erode)

    w, h = frame.size
    small = Image.fromarray((inside * 255).astype(np.uint8), "L").resize((w // a.scale, h // a.scale), Image.BOX)
    out = Image.new("RGBA", small.size, (255, 255, 255, 0))
    out.putalpha(small)
    out.save(a.out, optimize=True)
    held = np.asarray(small) >= 128
    print(f"{a.out}: {small.size[0]}x{small.size[1]}, inside {held.mean() * 100:.1f}% "
          f"(frame {w}x{h}, threshold {a.threshold}, erode {a.erode}px)")


if __name__ == "__main__":
    main()
