"""Smooth the LIGHT on a head avatar's skin, and nothing else.

WHY THIS EXISTS. Measured on dagerna (2026-09-28): her unlit albedo, rendered
at the avatar's own pose, is clean and even; the render lays hard-edged flat
planes of light and shade across her cheeks, forehead, nose and chin. The
mesh itself is faceted - smoothing its normals in Blender did not remove the
planes - so the fix has to be in the picture: the TEXTURE is kept exactly and
only the LIGHT on it is smoothed.

HOW. With the albedo rendered beside the colour (same scene, same camera,
emission of each material's own base colour), every skin pixel splits into
albedo x shading, in linear light:

    shading = render / albedo

The shading is blurred - in log space, so a shadow and a highlight weigh the
same - with a Gaussian of `sigma` px that only ever averages SKIN pixels, and
multiplied back onto the albedo. The texture's own detail (pores, freckles,
lip lines) is in the albedo and survives untouched; the planes' hard edges are
in the shading and do not. The large-scale light that gives the face its form
(sigma is a few pixels, a cheek is a hundred) survives too.

ONLY SKIN, BY CONSTRUCTION. The weight is the skin (eroded 2 px, blurred 1.2,
so the change fades in rather than stepping) MULTIPLIED BY THE SKIN, so a
pixel the mask does not call skin has weight zero and comes back byte for
byte. That matters beyond looks: skin is the one thing a variant never
recolours, so a change confined to it cannot reach any element's colour. The
first version blurred the weight without that product and moved 183 hair
pixels on dagerna; the selftest holds the line.

TONE, optional: a per-channel gain on the same skin weight, from a brightness
and a warmth - red up and blue down by `warmth`, all three by `brightness`.

NO bpy. numpy + a separable blur, so `skin_smooth_selftest.py` proves it
outside Blender and `tests/tools/skinSmooth.test.ts` runs that on every
`npm test`. render_avatar.py does the Blender half: the albedo pass, and
reading and writing the pixels.
"""
from __future__ import annotations

import numpy as np

#: The skin is eroded this far before the fade-in is blurred, so the mask's own
#: anti-aliased rim (half skin, half hair) is never the source of anything.
ERODE = 2
#: The fade-in of the weight (Gaussian sigma, px).
FADE = 1.2
#: An edge in the shading, for the report: a gradient (per px, L*) above this.
EDGE = 1.5


def _kernel(sigma: float) -> np.ndarray:
    r = max(1, int(round(3 * sigma)))
    x = np.arange(-r, r + 1, dtype=np.float64)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    return k / k.sum()


def blur(a: np.ndarray, sigma: float) -> np.ndarray:
    """Separable Gaussian with edge padding over the first two axes."""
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


def erode(mask: np.ndarray, px: int) -> np.ndarray:
    m = mask.copy()
    for _ in range(px):
        n = m.copy()
        n[1:, :] &= m[:-1, :]
        n[:-1, :] &= m[1:, :]
        n[:, 1:] &= m[:, :-1]
        n[:, :-1] &= m[:, 1:]
        m = n
    return m


def to_lin(u8: np.ndarray) -> np.ndarray:
    c = u8.astype(np.float64) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb8(lin: np.ndarray) -> np.ndarray:
    x = np.clip(lin, 0.0, 1.0)
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)
    return np.clip(np.rint(s * 255.0), 0, 255).astype(np.uint8)


def weight(skin: np.ndarray) -> np.ndarray:
    """How much of the change a pixel takes: 0 anywhere that is not skin."""
    w = blur(erode(skin, ERODE).astype(np.float64), FADE)
    return np.clip(w * 1.2, 0.0, 1.0) * skin


def lstar(lin: np.ndarray) -> np.ndarray:
    y = lin @ np.array([0.2126, 0.7152, 0.0722])
    f = np.where(y > 0.008856, np.cbrt(y), 7.787 * y + 16 / 116)
    return 116 * f - 16


def grow(mask: np.ndarray, px: int) -> np.ndarray:
    return ~erode(~mask, px)


def _nsmooth(a, w, sigma):
    w = w.astype(np.float64)
    return blur(a * w, sigma) / np.maximum(blur(w, sigma), 1e-6)


def face_core(skin, albedo_lin) -> np.ndarray:
    """Where the count is taken: the skin 3 px in from every edge, minus the
    FEATURES - eyes, brows, lips, nostrils, anything whose albedo is more than
    22 L* off the skin around it - because their outlines are drawing, not
    facets, and a rim of skin next to hair carries the hair's shadow."""
    core = erode(skin, 3)
    La = lstar(albedo_lin)
    feat = grow(np.abs(La - _nsmooth(La, core, 6.0)) > 22, 2)
    return core & ~feat


def shading_edges(render_lin, albedo_lin, where) -> int:
    """Pixels on `where` whose shading (render L* - albedo L*) jumps by more
    than EDGE per px: the planes' outlines, counted."""
    s = lstar(render_lin) - lstar(albedo_lin)
    sm = _nsmooth(s, where, 0.7)
    gy, gx = np.gradient(sm)
    return int(((np.hypot(gx, gy) > EDGE) & erode(where, 2)).sum())


def apply(render: np.ndarray, albedo: np.ndarray, skin: np.ndarray, sigma: float,
          brightness: float = 1.0, warmth: float = 0.0) -> tuple[np.ndarray, dict]:
    """`render` and `albedo` HxWx4 uint8, top row first, the same frame; `skin`
    HxW bool. Returns the render with the light on its skin smoothed (and the
    skin toned), and a report. Off the skin, every byte is the render's."""
    if render.shape != albedo.shape:
        raise ValueError(f"albedo {albedo.shape[1]}x{albedo.shape[0]} is not the render's "
                         f"{render.shape[1]}x{render.shape[0]}")
    skin = skin & (render[..., 3] == 255)
    w = weight(skin)
    R = to_lin(render[..., :3])
    A = to_lin(albedo[..., :3])
    out = R.copy()
    if sigma and sigma > 0:
        take = erode(skin, 1).astype(np.float64)
        log_s = np.log(np.maximum(R, 1e-4) / np.maximum(A, 1e-4))
        num = blur(log_s * take[..., None], sigma)
        den = blur(take, sigma)[..., None]
        smooth = A * np.exp(num / np.maximum(den, 1e-6))
        out = R * (1 - w[..., None]) + smooth * w[..., None]
    if brightness != 1.0 or warmth:
        gain = brightness * np.array([1 + warmth, 1.0, 1 - warmth])
        out = out * (1 + (gain - 1) * w[..., None])
    res = render.copy()
    touched = w > 0
    res[..., :3][touched] = to_srgb8(out[touched])
    changed = np.any(res != render, axis=-1)
    core = face_core(skin, A)
    report = dict(skin_px=int(skin.sum()), changed_px=int(changed.sum()),
                  off_skin_changed=int((changed & ~skin).sum()), core_px=int(core.sum()),
                  edges_before=shading_edges(R, A, core),
                  edges_after=shading_edges(to_lin(res[..., :3]), A, core))
    return res, report
