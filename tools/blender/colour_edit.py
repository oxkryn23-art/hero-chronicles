"""A hand-marked retouch of a head avatar's COLOUR render, laid so it does not
read as a patch.

WHY THIS EXISTS. Some of what is wrong on a head is in the render itself and a
mask cannot touch it. Measured on dagerna (2026-09-28), rendering her unlit
albedo, her normals and her depth at the avatar's own pose: a lighter streak
baked into the texture at the root of her nose, creases in the mesh across her
chin and at the corners of her mouth, a facet line across her right cheek. The
mask only says what gets RECOLOURED; these are there in the base colour, in
every variant, and the only thing that removes them is changing pixels.

WHAT THE DEVELOPER PAINTS, AND WHAT IS TAKEN FROM IT. A layer the size of the
render, opaque where the render is wrong and transparent everywhere else.
Only WHERE is taken from it. The colour painted there is ignored on purpose:
a brush colour is one flat value, and a flat value over a face is the smudge
this is meant to remove. The colour is recomputed from the skin around it
instead, three steps:

  1. FILL from the surround - a harmonic fill (every pixel the mean of its
     neighbours) over the marked region grown by 1 px INTO SKIN, taking its
     boundary only from SKIN pixels. A lip, a brow or a strand of hair beside the mark
     is not skin and is not averaged in, so a retouch at a mouth corner does
     not pull the lip's red across the cheek.
  2. GRAIN back from the render - the fill is smooth and skin is not, so the
     render's own fine detail (the image minus its 1.2 px blur) is added back
     where it is no larger than what the skin around the mark carries (4x its
     spread). Anything larger is DROPPED, not clipped: a clipped edge still
     comes back as a line of maximum-grain pixels, and a pore never reaches
     that size. The pores come back; the step at a plate's edge does not.
     And wherever the lightly blurred picture is far steeper than the skin
     around the mark (EDGE_K), nothing is put back at all: at 4x a plate's
     step would otherwise come back through the limit as 'detail'.
  3. FEATHER across the edge - the blend weight is the mark blurred (sigma
     0.6), and full inside the painted strokes themselves, so the change
     fades out over about one pixel rather than stopping at a line the
     developer's brush drew.

THE NUMBERS, 2026-09-28. The first set (grow 2, sigma 1.2, grain 2x) read as
too soft on dagerna: inside the marks the grain came out at 0.59 of the skin
around them. This set (grow 1, sigma 0.6, grain 4x) puts it at 1.02 and the
change reaches 1 px past a mark instead of 2 - the designer's pick of three.
THE PRICE: a mark has to COVER what it corrects. A pixel one past the mark is
only ~80% replaced, so a defect the brush falls short of by a pixel keeps a
fifth of its step. The old set forgave that; this one trades it for less blur.

NO bpy. Everything here is numpy, so `colour_edit_selftest.py` proves it
outside Blender and `tests/tools/colourEdit.test.ts` runs that on every
`npm test`. render_avatar.py does the Blender half: reading the pixels, the
frame check against `<id>_source/`, and writing the result back.
"""
from __future__ import annotations

import numpy as np

#: How far the mark is grown before filling, and before feathering.
GROW_FILL = 1
GROW_FEATHER = 0
#: The feather, in pixels (Gaussian sigma).
FEATHER = 0.6
#: The grain: the scale of "fine detail", and how much of it is allowed back,
#: as a multiple of the spread the surrounding skin carries.
GRAIN_SIGMA = 1.2
GRAIN_KEEP = 4.0
#: How much steeper than the surrounding skin's (90th percentile) a gradient has
#: to be to count as an EDGE, from which no grain is put back.
EDGE_K = 2.5
#: Harmonic fill iterations. The marks are a few pixels wide; this converges
#: long before, and is cheap on the bounding box it runs over.
FILL_ITERS = 600


def _kernel(sigma: float) -> np.ndarray:
    r = max(1, int(round(3 * sigma)))
    x = np.arange(-r, r + 1, dtype=np.float64)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    return k / k.sum()


def blur(a: np.ndarray, sigma: float) -> np.ndarray:
    """Separable Gaussian with edge padding, over the first two axes."""
    k = _kernel(sigma)
    r = len(k) // 2
    out = a.astype(np.float64)
    for axis in (0, 1):
        pad = [(0, 0)] * out.ndim
        pad[axis] = (r, r)
        p = np.pad(out, pad, mode="edge")
        acc = np.zeros_like(out)
        for i, w in enumerate(k):
            sl = [slice(None)] * out.ndim
            sl[axis] = slice(i, i + out.shape[axis])
            acc += w * p[tuple(sl)]
        out = acc
    return out


def grow(mask: np.ndarray, px: int) -> np.ndarray:
    """Binary dilation by `px` with a 3x3 cross, repeated."""
    m = mask.copy()
    for _ in range(px):
        n = m.copy()
        n[1:, :] |= m[:-1, :]
        n[:-1, :] |= m[1:, :]
        n[:, 1:] |= m[:, :-1]
        n[:, :-1] |= m[:, 1:]
        m = n
    return m


def harmonic_fill(rgb: np.ndarray, region: np.ndarray, known: np.ndarray,
                  iters: int = FILL_ITERS) -> np.ndarray:
    """Replace `region` with the smooth surface that meets `known` at its edge.

    A pixel that is neither known nor in the region (hair, a lip, the
    background) takes no part: it is neither averaged in nor assigned.
    """
    out = rgb.astype(np.float64).copy()
    if not region.any():
        return out
    ys, xs = np.where(region)
    y0, y1 = max(ys.min() - 2, 0), min(ys.max() + 3, rgb.shape[0])
    x0, x1 = max(xs.min() - 2, 0), min(xs.max() + 3, rgb.shape[1])
    sub = out[y0:y1, x0:x1]
    reg = region[y0:y1, x0:x1]
    take = (known | region)[y0:y1, x0:x1].astype(np.float64)
    ring = grow(reg, 3) & known[y0:y1, x0:x1] & ~reg
    if ring.any():
        sub[reg] = sub[ring].mean(axis=0)          # a start near the answer
    for _ in range(iters):
        acc = np.zeros_like(sub)
        cnt = np.zeros(sub.shape[:2])
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            s = np.roll(np.roll(sub, dy, 0), dx, 1)
            w = np.roll(np.roll(take, dy, 0), dx, 1)
            acc += s * w[..., None]
            cnt += w
        upd = reg & (cnt > 0)
        sub[upd] = acc[upd] / cnt[upd][:, None]
    out[y0:y1, x0:x1] = sub
    return out


def apply(render: np.ndarray, edit: np.ndarray, skin: np.ndarray | None = None) -> tuple[np.ndarray, dict]:
    """The retouched render and a report. `render` and `edit` are HxWx4 uint8,
    top row first; `skin` is HxW bool (True where the mask says skin), or None
    to treat every opaque pixel as a boundary it may learn from.

    Pixels the retouch does not reach come back BYTE FOR BYTE.
    """
    if render.shape != edit.shape:
        raise ValueError(f"edit is {edit.shape[1]}x{edit.shape[0]}, render is "
                         f"{render.shape[1]}x{render.shape[0]}")
    marked = edit[..., 3] > 127
    report = {"marked_px": int(marked.sum())}
    if not marked.any():
        report["changed_px"] = 0
        return render.copy(), report
    opaque = render[..., 3] == 255
    rgb = render[..., :3].astype(np.float64)
    skinny = (skin if skin is not None else opaque) & opaque
    # grown into SKIN only: the marked pixels themselves are the developer's
    # word, the growth around them is ours and must not step onto a lip
    region = (marked & opaque) | (grow(marked, GROW_FILL) & skinny)
    known = skinny & ~region
    filled = harmonic_fill(rgb, region, known)
    # the render's own grain, clipped to what the skin around the mark carries
    hp = rgb - blur(rgb, GRAIN_SIGMA)
    ring = grow(region, 4) & known
    spread = hp[ring].std(axis=0) if ring.any() else np.full(3, 2.0)
    lim = GRAIN_KEEP * np.maximum(spread, 0.5)
    # EDGES ARE NOT GRAIN, whatever the limit. A generous GRAIN_KEEP lets part
    # of a plate's step through as 'detail'; a step is where the lightly
    # blurred picture has a gradient far above anything the skin around the
    # mark has, and there nothing of the render's own detail is put back.
    lum = blur(rgb @ np.array([0.2126, 0.7152, 0.0722]), 1.0)
    gy, gx = np.gradient(lum)
    grad = np.hypot(gx, gy)
    gref = np.percentile(grad[ring], 90) if ring.any() else 1.0
    edge = grow(grad > EDGE_K * max(gref, 0.5), 1)
    fill = filled + np.where((np.abs(hp) <= lim) & ~edge[..., None], hp, 0.0)
    a = blur(grow(marked, GROW_FEATHER).astype(np.float64), FEATHER)
    a = np.maximum(np.clip(a * 1.6, 0.0, 1.0), marked.astype(np.float64))
    a = np.where(region, a, 0.0)                    # the fill only exists here
    out_rgb = rgb * (1.0 - a[..., None]) + fill * a[..., None]
    out = render.copy()
    touched = a > 0
    out[..., :3][touched] = np.clip(np.rint(out_rgb[touched]), 0, 255).astype(np.uint8)
    changed = np.any(out != render, axis=-1)
    report.update(changed_px=int(changed.sum()),
                  mean_abs_change=round(float(np.abs(out_rgb - rgb)[marked].mean()), 2),
                  grain_limit=[round(float(v), 2) for v in lim])
    return out, report
