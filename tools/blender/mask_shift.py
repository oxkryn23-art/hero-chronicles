"""How far one mask has moved against another, in whole pixels.

WHY THIS EXISTS. A 2D overlay (`mask_edits/<id>_mask_edit.png`) is pixels, and
pixels only mean anything in the frame they were drawn in. Change `--zoom`,
`--cam-height`, `--cam-yaw` or the pose and the same overlay lands somewhere
else on the head -- and nothing complains, because every colour in it is still
legal and every pixel still falls inside the square.

That is not hypothetical. flena's drawings were made over a render taken at
`--cam-height -0.035`; re-rendering her at the otherwise identical
`--cam-height 0` moved the face 18 px down and put her two iris circles on the
brow. The renderer reported "laid over 1330 pixels" and was telling the truth.
The only thing that caught it was looking.

So the frame gets recorded -- `mask_edits/<id>_source/mask.png` is the mask the
overlay was drawn against -- and this measures the distance between that and
whatever is being rendered now.

WHY THE RED CHANNEL. Red is `skin`, and on a head avatar skin IS the face: the
brow, the nose, the cheeks, the lid openings. It is the one channel whose
pattern moves with the face rather than with the silhouette. An alpha
silhouette is far too blunt for this -- measured on the 18 px failure above, the
silhouette overlap was still 0.92 and its best offset was zero, because the
hair and the quiver are most of the outline and they did not move.

WHY PHASE CORRELATION rather than a search. It is one FFT pair and a peak
instead of a loop over every candidate offset, and it returns the same integer
answer; a 61x61 search over 512x512 is a billion multiplies in numpy and this
is a handful of milliseconds. Whitening the cross-spectrum (dividing by its own
magnitude) is what makes the peak sharp: without it the correlation of two
large blobs of skin is a broad hill whose top wanders.

NO bpy. Everything here is numpy, so `mask_shift_selftest.py` can prove it
outside Blender and `tests/tools/maskShift.test.ts` can run that on every
`npm test`.
"""
from __future__ import annotations

import numpy as np

#: Whole pixels of movement that still count as the same frame. One is a
#: rounding difference between two renders of the same camera; the failure this
#: exists for was eighteen. Three leaves room for the first without coming
#: anywhere near the second.
DEFAULT_TOLERANCE = 3


def _face_plane(rgba: np.ndarray) -> np.ndarray:
    """The red (skin) channel as float, mean removed, zero outside the figure.

    Zeroing on alpha matters: the background is red 0 everywhere, and a large
    constant field drags the mean around and flattens the peak.
    """
    a = np.asarray(rgba)
    if a.ndim != 3 or a.shape[2] < 4:
        raise ValueError(f"expected an RGBA image, got shape {a.shape}")
    red = a[..., 0].astype(np.float64)
    inside = a[..., 3].astype(np.float64) > 127.0
    red = np.where(inside, red, 0.0)
    n = float(inside.sum())
    if n < 16:
        raise ValueError("the image has almost no opaque pixels - not a mask")
    red = red - red.sum() / n * inside
    return np.where(inside, red, 0.0)


def shift_between(now: np.ndarray, recorded: np.ndarray) -> tuple[int, int, float]:
    """Where `now`'s face sits relative to `recorded`'s, as (dx, dy, sharpness).

    POSITIVE dy means the face is LOWER in `now` than it was in `recorded`,
    positive dx means further right, which is the direction an overlay drawn on
    `recorded` would have to be moved to land correctly on `now`.

    `sharpness` is the peak's height over the mean of the correlation surface.
    It is reported rather than acted on: a mask with no skin at all (a monster,
    a helmet) correlates against noise, and the caller should be able to say so
    instead of trusting a number that means nothing.
    """
    a, b = _face_plane(now), _face_plane(recorded)
    if a.shape != b.shape:
        raise ValueError(f"different sizes: {a.shape} and {b.shape}")
    fa = np.fft.rfft2(a)
    fb = np.fft.rfft2(b)
    cross = fa * np.conj(fb)
    cross /= np.abs(cross) + 1e-12
    surf = np.fft.irfft2(cross, s=a.shape)
    peak = int(np.argmax(surf))
    dy, dx = divmod(peak, surf.shape[1])
    h, w = surf.shape
    # The correlation surface wraps: an offset of -2 comes back as h - 2.
    if dy > h // 2:
        dy -= h
    if dx > w // 2:
        dx -= w
    top = float(surf.flat[peak])
    sharpness = (top - float(surf.mean())) / (float(surf.std()) + 1e-12)
    return int(dx), int(dy), sharpness


def check(now: np.ndarray, recorded: np.ndarray, where: str,
          tolerance: int = DEFAULT_TOLERANCE) -> tuple[int, int, float]:
    """`shift_between`, but raising SystemExit when the frame has moved.

    The message says HOW FAR and in which direction, because "the overlay does
    not fit" is not actionable and "the face is 18 px lower than when the
    overlay was drawn" names the camera argument to go and look at.
    """
    dx, dy, sharp = shift_between(now, recorded)
    if abs(dx) > tolerance or abs(dy) > tolerance:
        raise SystemExit(
            f"STOP: this render is not the frame the overlay was drawn for. "
            f"The face sits {abs(dx)} px {'right' if dx > 0 else 'left'} and "
            f"{abs(dy)} px {'lower' if dy > 0 else 'higher'} than in {where} "
            f"(tolerance {tolerance}). Either render with the camera arguments "
            f"that made {where}, or re-make that pair and re-draw the overlay "
            f"against it. Applying it as it stands would put the paint on the "
            f"wrong part of the head and report success."
        )
    return dx, dy, sharp
