"""Proof that mask_shift finds the offset it claims to, run outside Blender.

    python tools/blender/mask_shift_selftest.py

Prints one line per case and exits non-zero on the first failure, so
`tests/tools/maskShift.test.ts` can run it as one command and quote its output.

THE CASES ARE THE ONES THAT MATTER, not a sweep:
  - no movement at all, which must come back as exactly (0, 0). A guard that
    fires on an unchanged pair would be turned off within a day.
  - the real failure, reproduced: 18 px down. It must be seen AND its sign must
    be right, because a guard that says "18 px higher" sends the developer to
    the wrong end of the camera.
  - a shift of 1 px, which must pass the tolerance, and one of 4, which must
    not - the boundary is the whole behaviour.
  - a mask with the face moved but the SILHOUETTE unchanged, which is exactly
    what fooled the eye the first time. This is why the red channel is read and
    the alpha is not.
  - a real pair off disk when one is there, so the maths is not only ever shown
    synthetic input.
"""
from __future__ import annotations

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mask_shift as ms                                        # noqa: E402

FAILED = []


def check(name, got, want):
    ok = got == want
    print(f"  {'ok  ' if ok else 'FAIL'}  {name}: got {got}, want {want}")
    if not ok:
        FAILED.append(name)


def head(size=512, cx=256, cy=256):
    """A crude head: an opaque blob, with a face of skin inside it.

    The face is deliberately much smaller than the blob and off its centre, so
    that moving the face without moving the blob is possible - which is the
    case the alpha silhouette cannot see.
    """
    y, x = np.mgrid[0:size, 0:size]
    img = np.zeros((size, size, 4), np.uint8)
    blob = ((x - size // 2) ** 2 / 150.0 ** 2 + (y - size // 2) ** 2 / 190.0 ** 2) < 1.0
    img[..., 3] = np.where(blob, 255, 0)
    # the face: two brows, two lid openings and a nose, as skin
    for ox, oy, rx, ry in ((-40, -30, 26, 9), (40, -30, 26, 9),
                           (-38, 0, 20, 12), (38, 0, 20, 12), (0, 34, 12, 30)):
        m = ((x - (cx + ox)) ** 2 / float(rx) ** 2 + (y - (cy + oy)) ** 2 / float(ry) ** 2) < 1.0
        img[..., 0] = np.where(m & blob, 255, img[..., 0])
    return img


def moved(dx, dy, size=512):
    """The same blob, with only the FACE moved - the silhouette does not budge."""
    return head(size, 256 + dx, 256 + dy)


print("mask_shift selftest")

a = head()
check("an unchanged pair is (0, 0)", ms.shift_between(a, a)[:2], (0, 0))

check("the real failure: the face 18 px lower",
      ms.shift_between(moved(0, 18), a)[:2], (0, 18))
check("and its sign, the other way", ms.shift_between(moved(0, -18), a)[:2], (0, -18))
check("sideways too", ms.shift_between(moved(-7, 0), a)[:2], (-7, 0))
check("both at once", ms.shift_between(moved(5, -11), a)[:2], (5, -11))

# THE SILHOUETTE IS NOT ENOUGH, stated as a measurement rather than a comment.
sa = (a[..., 3] > 127)
sb = (moved(0, 18)[..., 3] > 127)
iou = float((sa & sb).sum()) / float((sa | sb).sum())
same = bool((sa == sb).all())
print(f"  info  with the face 18 px down, the alpha silhouette is identical: {same} (IoU {iou:.4f})")
if not same:
    FAILED.append("the fixture's silhouette moved - the case it demonstrates is not set up")

# The boundary, which is the whole of the guard's behaviour.
for d, should_stop in ((1, False), (3, False), (4, True), (18, True)):
    try:
        ms.check(moved(0, d), a, "the recorded pair", tolerance=ms.DEFAULT_TOLERANCE)
        stopped = False
    except SystemExit as e:
        stopped = True
        msg = str(e)
    check(f"a {d} px shift {'stops' if should_stop else 'passes'}", stopped, should_stop)
    if stopped and should_stop:
        if str(d) not in msg or "lower" not in msg:
            print(f"  FAIL  the message does not say how far or which way: {msg}")
            FAILED.append("message")

# A pair off disk, so this is not only ever shown its own fixtures.
HERE = os.path.dirname(os.path.abspath(__file__))
real = os.path.join(HERE, "mask_edits", "flena_source", "mask.png")
if os.path.exists(real):
    try:
        from PIL import Image
        m = np.array(Image.open(real).convert("RGBA"))
        check("a real mask against itself", ms.shift_between(m, m)[:2], (0, 0))
        rolled = np.roll(m, 18, axis=0)
        check("a real mask rolled 18 px down", ms.shift_between(rolled, m)[:2], (0, 18))
        print(f"  info  sharpness on the real pair: {ms.shift_between(rolled, m)[2]:.1f}")
    except ImportError:
        print("  skip  no PIL outside Blender - the disk case did not run")
else:
    print(f"  skip  no {real} - the disk case did not run")

print("FAILED: " + ", ".join(FAILED) if FAILED else "all cases passed")
sys.exit(1 if FAILED else 0)
