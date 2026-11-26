"""
alpha_clean.py - clean the background out of a generated RGBA picture, for tools/vfx/cut_variants.py.

clean(a) takes a float32 HxWx4 array and returns (a, veil threshold): a half-transparent veil over the frame
goes to alpha 0, the object's body is made opaque, its dark fringe takes the colour of the nearest opaque pixel,
a leftover background block, frame or flakes are keyed out, and alpha far from the object is set to exactly 0.
Requirements: numpy, scipy.
"""

BORDER = 16      # px of the frame's edge read for the veil
VEIL_PAD = 8     # the threshold sits this far over the veil
NEAR_PX = 4      # alpha may live only this close to the object (alpha >= 128 after the clean-up)
HAZE_MAX = 0.15  # at most this share of the visible pixels only half-there


def clean(a, rescale: bool = True, thick_veil: bool = False):
    """
    The background out. A generator's "transparent" PNG can carry a half-transparent near-black veil over the
    whole frame (alpha 14-127, median 81, RGB about 16,0,0) and a dark fringe round the object.
    - the veil's level: the 99.5th percentile of alpha further than BORDER px from the object, plus VEIL_PAD;
      alpha is rescaled from it - the veil goes to 0, soft edges stay soft - and the body inside the object's
      outline is made opaque;
    - the fringe: every pixel not fully opaque takes the colour of the nearest fully opaque one (defringe);
    - a leftover background block, frame or flakes keyed out (key_block, drop_frame, despeckle);
    - alpha further than NEAR_PX from the object is set to exactly 0.
    `a`: float32 HxWx4. Returns (a, veil threshold).
    """
    import numpy as np
    from scipy import ndimage
    A = a[..., 3]
    # the veil thickens towards the object (typically ~90 at the frame's edge, 127 next to the object), so it
    # is read everywhere further than BORDER px from the object, not only at the frame's edge
    # where the object begins: alpha 128 - or, when that covers most of the frame (a thick veil:
    # alpha 100-200 all over, the object 230-255), the split Otsu finds between the two
    cut = max(128.0, otsu(A)) if thick_veil else 128.0
    obj0 = A >= cut
    far = ~ndimage.binary_dilation(obj0, iterations=BORDER) if obj0.any() else np.ones_like(obj0)
    level = float(np.percentile(A[far], 99.5)) if far.any() else 0.0
    t = min(level + VEIL_PAD, 200.0) if rescale else 0.0  # a light-on-black alpha is already clear of its speckle
    A2 = np.clip((A - t) / (255 - t), 0, 1) * 255
    # inside the object's own outline (its holes filled, 2 px in from the edge) the alpha is the source's: a body
    # that is itself half transparent goes patchy when rescaled
    inside = ndimage.binary_erosion(ndimage.binary_fill_holes(obj0), iterations=2) if obj0.any() else obj0
    # the body is opaque: a half-transparent body would show the map through it
    A2[inside] = 255
    solid = A2 >= 250
    if solid.any():
        _, (iy, ix) = ndimage.distance_transform_edt(~solid, return_indices=True)
        soft = ~solid & (A2 > 0) & ~inside  # the fringe only: inside the outline the colours are the model's
        a[..., :3][soft] = a[..., :3][iy[soft], ix[soft]]
    A2 = key_block(a, A2)
    A2 = drop_frame(A2)
    A2 = despeckle(a, A2)
    obj = A2 >= 128
    near = ndimage.binary_dilation(obj, iterations=NEAR_PX) if obj.any() else obj
    A2[~near] = 0
    a[..., 3] = A2
    return a, t


SPECKLE_SHARE = 0.005  # a separate island of alpha smaller than this share of the biggest one is speckle
FLAKE_GAP = 6          # px: a piece further than this from the biggest can be a flake of background
FLAKE_DARK = 70        # ... when its mean brightness (max of RGB) is under this
FRAME_BAND = 4         # px of a straight band along the visible part's box edge read for a leftover frame
FRAME_FILL = 0.5       # a side whose band is this full is a frame line
FRAME_SIDES = 3        # this many such sides: a frame


def flakes(a, A):
    """
    The pieces of background left apart from the object (e.g. dull olive-brown flakes, up to a tenth the size
    of the object - while wind's own streaks and lightning's sparks are
    separate pieces too, from 1 % to half its size): a piece of alpha >= 32 further than FLAKE_GAP px from the
    biggest one is background when it is dark (mean brightness under FLAKE_DARK) or tiny (under 24 px). Size alone
    cannot tell them apart; brightness can. Returns the mask of them.
    """
    import numpy as np
    from scipy import ndimage
    lab, n = ndimage.label(A >= 32)
    if not n:
        return np.zeros(A.shape, bool)
    sizes = np.bincount(lab.ravel())
    sizes[0] = 0
    biggest = lab == int(sizes.argmax())
    near = ndimage.binary_dilation(biggest, iterations=FLAKE_GAP)
    bright = a[..., :3].max(-1)
    mean_bright = ndimage.mean(bright, lab, index=np.arange(n + 1))
    away = np.zeros(n + 1, bool)
    away[np.unique(lab[~near & (lab > 0)])] = True
    touching = np.zeros(n + 1, bool)
    touching[np.unique(lab[near & (lab > 0)])] = True
    bad = away & ~touching & ((np.asarray(mean_bright) < FLAKE_DARK) | (sizes < 24))
    bad[0] = False
    return bad[lab]


def despeckle(a, A):
    """The flakes out (flakes), and the faint alpha round them with them: alpha 0 there."""
    import numpy as np
    from scipy import ndimage
    f = flakes(a, A)
    if not f.any():
        return A
    out = A.copy()
    out[ndimage.binary_dilation(f, iterations=2) & (A < 128) | f] = 0
    return out


def frame_sides(A, at: float = 16) -> int:
    """How many sides of the box round the visible part are a straight line of alpha - a leftover frame."""
    import numpy as np
    vis = A >= at
    if not vis.any():
        return 0
    ys, xs = np.where(vis)
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    b = FRAME_BAND
    bands = [vis[y0:y0 + b, x0:x1 + 1], vis[y1 - b + 1:y1 + 1, x0:x1 + 1],
             vis[y0:y1 + 1, x0:x0 + b].T, vis[y0:y1 + 1, x1 - b + 1:x1 + 1].T]
    return sum(1 for band in bands if band.any(axis=0).mean() >= FRAME_FILL)


def drop_frame(A):
    """A leftover frame (the thin edge of a background square): its band, 2 x FRAME_BAND px in from the visible part's box, is cleared - repeated while one remains."""
    import numpy as np
    out = A.copy()
    for _ in range(3):
        if frame_sides(out) < FRAME_SIDES:
            break
        ys, xs = np.where(out >= 16)
        y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
        d = 2 * FRAME_BAND
        out[y0:y0 + d, x0:x1 + 1] = 0
        out[y1 - d + 1:y1 + 1, x0:x1 + 1] = 0
        out[y0:y1 + 1, x0:x0 + d] = 0
        out[y0:y1 + 1, x1 - d + 1:x1 + 1] = 0
    return out


def otsu(A) -> float:
    """The alpha that best splits `A` into two groups (Otsu's threshold)."""
    import numpy as np
    hist = np.bincount(np.clip(np.nan_to_num(A), 0, 255).astype(int).ravel(), minlength=256).astype(float)
    p = hist / hist.sum()
    w0 = np.cumsum(p)
    mu = np.cumsum(p * np.arange(256))
    with np.errstate(divide="ignore", invalid="ignore"):
        between = (mu[-1] * w0 - mu) ** 2 / (w0 * (1 - w0))
    return float(np.nanargmax(between))


BLOCK_EDGE = 0.6   # the solid part fills this much of its own bounding box's edge: a background block, not an object
BLOCK_TOL = 38.0   # colour distance (on a blurred copy) still counted as the block's colour


def block_edge_fill(A, at: float = 128) -> float:
    """How much of the edge of the box round everything with alpha >= `at` is itself >= `at` - near 1 for a
    leftover rectangle of background."""
    import numpy as np
    solid = A >= at
    if not solid.any():
        return 0.0
    ys, xs = np.where(solid)
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    edge = np.concatenate([solid[y0, x0:x1 + 1], solid[y1, x0:x1 + 1], solid[y0:y1 + 1, x0], solid[y0:y1 + 1, x1]])
    return float(edge.mean())


def key_block(a, A2):
    """
    A leftover opaque background block (e.g. a speckled square under the object, alpha 255): when the solid part fills its bounding box's edge, the block's colour - the median of
    that edge, read on a blurred copy so the speckle does not count - is keyed out as one region grown from the
    edge.
    """
    import numpy as np
    from scipy import ndimage
    if block_edge_fill(A2) < BLOCK_EDGE:
        return A2
    solid = A2 >= 128
    ys, xs = np.where(solid)
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    rgb = np.stack([ndimage.uniform_filter(a[..., c], size=7) for c in range(3)], -1)
    ring = np.zeros_like(solid)
    ring[y0, x0:x1 + 1] = ring[y1, x0:x1 + 1] = True
    ring[y0:y1 + 1, x0] = ring[y0:y1 + 1, x1] = True
    bg = np.median(rgb[ring & solid], axis=0)
    dist = np.sqrt(((rgb - bg) ** 2).sum(-1))
    like = (dist < BLOCK_TOL) & (A2 > 0)
    lab, _ = ndimage.label(like)
    touching = np.unique(lab[ring & like])
    block = np.isin(lab, touching[touching > 0])
    # a soft edge where the block meets the object: alpha ramps over the next BLOCK_TOL of colour distance
    ramp = np.clip((dist - BLOCK_TOL) / BLOCK_TOL, 0, 1)
    edge = ndimage.binary_dilation(block, iterations=2) & ~block
    out = A2.copy()
    out[block] = 0
    out[edge] = np.minimum(out[edge], ramp[edge] * 255)
    return out
