"""Finish the banshee's closed lips IN THE IMAGE of her head avatar (2026-10-08,
the designer's pick, variant C).

    python tools/blender/banshee_avatar_retouch.py <render.png> <out.png>

<render.png> is her 512 px head render made from the .blend that
tools/blender/banshee_avatar_lips.py writes (mouth closed by a shape key,
head levelled with --auto-head-roll). That render still shows a thin pale
crescent between the lips - the upper lip's inner rim is painted light in the
texture. This fills the band between the lips from the lips around it (OpenCV
inpaint, Telea) and draws one thin lip line where they meet, in the colour of
the upper lip's shadow, the corners a touch lower than the middle.

The coordinates are the RENDER's own pixels (the band rows ~376-388, x ~231-285,
the line at y 380.2 in the middle): re-render the head and they must be read
again - print the luminance round the mouth and find the crescent. Avatar only;
the 3D model and the battle sprites are untouched.
"""
import sys

import cv2
import numpy as np
from PIL import Image

CENTRE = (258, 383)          # the middle of the band between the lips
AXES = (27, 5)               # its half-width and half-height
LINE_Y, LINE_X = 380.2, (235, 282)
LINE_BEND = 0.0022           # px of drop per px^2 off the middle: the corners a touch lower
LINE_BGR = (52, 54, 60)      # the upper lip's darkest band (rows 377-379)


def retouch(src: str, out: str) -> None:
    a = np.asarray(Image.open(src).convert("RGBA")).copy()
    bgr = cv2.cvtColor(a[..., :3], cv2.COLOR_RGB2BGR)
    mask = np.zeros(bgr.shape[:2], np.uint8)
    cv2.ellipse(mask, CENTRE, AXES, 0, 0, 360, 255, -1)
    fill = cv2.inpaint(bgr, mask, 5, cv2.INPAINT_TELEA)
    line = np.zeros(bgr.shape[:2], np.float32)
    xs = np.arange(*LINE_X)
    ys = LINE_Y + LINE_BEND * (xs - CENTRE[0]) ** 2
    pts = np.stack([xs, ys], 1).reshape(-1, 1, 2)
    cv2.polylines(line, [np.round(pts * 16).astype(np.int32)], False, 1.0, 2, cv2.LINE_AA, shift=4)
    line = cv2.GaussianBlur(line, (0, 0), 0.7)
    k = (line * 0.85)[..., None]
    lay = fill.astype(np.float32) * (1 - k) + np.array(LINE_BGR, np.float32) * k
    a[..., :3] = cv2.cvtColor(np.clip(lay, 0, 255).astype(np.uint8), cv2.COLOR_BGR2RGB)
    Image.fromarray(a, "RGBA").save(out)


if __name__ == "__main__":
    retouch(sys.argv[1], sys.argv[2])
