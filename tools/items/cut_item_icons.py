"""
Cut the designer's item icons out of their baked backgrounds.

The source folder is `items/<slot>/<classes>/<file>` (see CLASS_FOLDERS for how a
folder name maps to hero classes). Almost every file is a JPG — or a PNG without
alpha — whose "transparent" checkerboard is real pixels. A PNG that does carry
alpha is respected as it is.

Per image, the background is detected from its border ring:
  * checker — the baked checkerboard;
  * flat    — one uniform colour (one priest weapon sits on flat dark grey).

Then, in three steps:
  1. Background. Candidates are light, neutral pixels, and every candidate
     component touching the image border is background (the border flood
     fill). That alone bites into anything light and neutral that touches the
     background — the first version took chunks out of a marbled sword — so
     afterwards only flooded pixels within 6 px of a "core" checker pixel stay
     background: neutral, flat (a checker square has no texture) and inside
     one of the file's own two checker tones, read off its border. Those tones
     differ from file to file (the dark one runs from 191 to 242 across this
     set). Using core pixels to build the components instead, before the
     flood, fragmented the background: seams and JPG noise are neither flat
     nor in a band, and eye holes fell apart.
     The reach alone failed systematically in narrow gaps — between a sleeve
     and a robe, between the points of a cuff, between two boots — where JPG
     blurs the checkerboard so no pixel is flat: the whole gap went back to
     the item as a white strip (18 icons, 2026-09-16). So a flooded region the
     reach would give back stays background when, as a whole, it is light
     and neutral, walled by dark item and at least a few pixels wide (see
     blurred_gaps). Light metal next to the background fails the wall: its
     own neighbours are lighter metal, not dark cloth.
  2. Enclosed components (a mask's eye holes, the inside of a bow, the gap
     between two boots) are background when they form the checkerboard:
     either their tones sit on a checker grid of the file's square size, with
     the phase fitted per tile (a generated checkerboard drifts — one global
     phase was a whole square off by the far side of the mask sheet), or most
     of their pixels are flat, tone-matching checker pixels, or — for a strip
     narrower than about one square, like the gap between two boots, which
     cannot show the grid across its width — its values along its length
     alternate between the two tones in square-long runs, or it is long and
     thin (5x or more) and hardly darker than the checker's dark tone (JPG blur
     washes some gaps to one grey-white with no rhythm). An opening too small
     for any of that — a lace loop, a hole in a staff's head — is background
     when it is light, walled by dark item and a few pixels wide
     (light_openings). A metal highlight is
     light and neutral too, and a streaky one flips tone along a row, but it
     fits no grid, is not flat, has no square-long rhythm, and is neither that
     thin nor that light.
  3. Defringe: in a 2 px band along the cut, each pixel's alpha is estimated
     from its distance to the colour of the nearest background pixel, and its
     colour is un-mixed from that background. Kills the light halo JPG
     antialiasing leaves.
  4. Leftovers: opaque components touching the image border, or tiny next to
     the item, are dropped.
  5. Trimmed, fitted into a square with a margin, saved as RGBA PNG.

`4differentMaskNeedToCut.*` is a 2x2 sheet: split into four icons first.

Every enclosed region near a decision boundary, and every large enclosed region
kept, is printed as REVIEW for a human to look at.

A file the generic cut gets wrong gets its own exception in FILE_OVERRIDES, and
an id that must survive a folder change is pinned in PINNED_IDS. Both are keyed
by the source file's hash and say why they exist.

Usage:
  python tools/items/cut_item_icons.py --src <items folder> --out <dir> [--only <substring> ...] [--previews]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

OUT_SIZE = 256
MARGIN = 0.08  # of OUT_SIZE, each side

ALL_CLASSES = ["mage", "hunter", "warrior", "cleric"]
# The designer's folder names, read by meaning (his call, 2026-09-15). "priest"
# is the `cleric` class. A single-class folder means only that class, with or
# without an `only_` prefix.
CLASS_FOLDERS = {
    "hunter": ["hunter"],
    "warrior": ["warrior"],
    "mage": ["mage"],
    "priest": ["cleric"],
    "only_priest": ["cleric"],
    "mage+priest": ["mage", "cleric"],
    "priest+mage": ["mage", "cleric"],
    "mage+priest+hunter": ["mage", "cleric", "hunter"],
    "hunter+warrior+priest+mage": ALL_CLASSES,
    "ring_is_universal": ALL_CLASSES,
}
# Each class has exactly one mythical helmet: the priest+mage folder's goes to
# mage, only_priest's to cleric (designer, 2026-09-15).
MYTHICAL_CLASS_OVERRIDE = {"priest+mage": ["mage"], "only_priest": ["cleric"]}

# The rarities an art is drawn for, its `tier` (the designer, 2026-10-12): in the
# weapon, armor, boots and gloves slots each class has exactly one piece of art
# that drops ONLY as legendary or mythical, listed here by id; the rest of those
# slots drop only as common to epic. Helmets keep what they had - the mythical
# helmets mythical only, every other helmet common to legendary - and a ring is
# drawn for every rarity. A new file in one of the four slots is common to epic
# until it is named here.
LEGENDARY_MYTHICAL_IDS = {
    "weapon-cleric-1", "weapon-hunter-2", "weapon-mage-1", "weapon-warrior-1",
    "armor-hunter-1", "armor-mage-cleric-1", "armor-warrior-2",
    "boots-hunter-2", "boots-mage-cleric-1", "boots-warrior-2",
    "gloves-mage-cleric-hunter-5", "gloves-warrior-1",
}


def art_tier(item_id: str, slot: str, mythical: bool) -> str:
    if mythical:
        return "mythical"
    if slot == "helmet":
        return "common-legendary"
    if slot == "ring":
        return "all"
    return "legendary-mythical" if item_id in LEGENDARY_MYTHICAL_IDS else "common-epic"

MASK_SHEET = re.compile(r"^4differentMaskNeedToCut", re.I)

# Background detection from the border ring.
CHECKER_MIN = 150      # darkest channel of a checker pixel (detection only)
CHECKER_RANGE = 30     # max channel spread of a checker pixel (detection only)
# Max channel distance from the flat background colour. The one flat file's
# border varies by at most 3; 14 ate the book's dark cover edge, 6 keeps it.
FLAT_TOL = 6

# Checker candidates.
NEUTRAL_RANGE = 14     # max channel spread of a checker pixel
BAND_PAD = 3           # added around each tone band measured on the border
FLAT_STD = 5.0         # max local standard deviation (5x5) of a checker square's interior
CORE_REACH = 6         # flooded background farther than this from a core checker pixel goes back to the item
# ...unless the region it would give back is a blurred gap (blurred_gaps). Measured on
# the 37 gap regions of the 2026-09-16 scan: light-and-neutral share 0.49-0.96, median
# item value around them 8-42, share of their outline that is background 0.04-0.37,
# width 4-10 px.
GAP_TONED_MIN = 0.45   # share of its pixels that are neutral and at least the dark checker tone - 8
GAP_WALL_MAX = 60      # median value of the item pixels around it
GAP_OPEN_MAX = 0.40    # share of its outline that is background the reach keeps
GAP_WIDTH_MIN = 4.0    # px; anything thinner is left to the defringe band

# Enclosed holes.
HOLE_MIN_PX = 250      # an enclosed region smaller than this is left alone
# Measured over the full set: real holes fit 0.85-0.99 (the lowest a gap
# between two boots, narrower than one square); the nearest kept region that
# is not checker, 0.76. With the file's own tone bands the gauntlet's chrome
# cuff (0.80 on fixed tones) no longer comes up at all. Anything near a
# threshold is printed for a human.
CHECKER_FIT_MIN = 0.84
CORE_HOLE_MIN = 0.55   # share of flat, tone-matching pixels that makes a region checker...
CORE_HOLE_FIT_MIN = 0.70  # ...provided it does not contradict the grid outright
# A big region that is mostly flat checker pixels is checker even when the grid
# fit is low: the inside of one bow, on a very low-contrast checkerboard (tones
# 240 and 252), fit 0.80 with 54% core. The nearest big region that is not
# checker, a sword blade, has 0% core.
BIG_HOLE_PX = 10000
BIG_HOLE_CORE_MIN = 0.50
CHECKER_FIT_REVIEW = (0.75, 0.95)
# An enclosed light region the tests above keep — a lace loop, an opening in a staff's
# head — is still background when it is blurred checker walled by dark item
# (light_openings). Measured 2026-09-16 over every enclosed light region the cut kept
# (2389): the lace loops, the staff openings and the boot wedges pass; no metal
# engraving does — the gauntlet's silver lines are narrower than OPENING_WIDTH_MIN or
# not walled by dark. Regions that stay: a slit narrower than that (a cut in a cloak)
# and flecks walled by lighter metal.
OPENING_MIN_PX = 40
OPENING_TONED_MIN = 0.7   # share of its pixels that are neutral and at least the dark checker tone - 8
OPENING_WALL_MAX = 60     # median value of the pixels around it
OPENING_WIDTH_MIN = 6.0   # px
REVIEW_KEPT_PX = 5000  # every kept enclosed region at least this big is printed

# Defringe and leftovers.
FRINGE_BAND = 2        # px
FRINGE_FULL = 110      # colour distance at which a band pixel is fully opaque
FRINGE_ZERO = 22       # colour distance below which a band pixel is background
KEEP_FRACTION = 0.01   # a component smaller than this share of the largest is dropped

# Per-file exceptions, keyed by the first 12 hex digits of the source file's
# SHA-256: the designer's file names are not English, and a hash cannot follow a
# re-exported file by accident. Every entry says why it exists.
#   candidate_min    — replaces CHECKER_MIN as the floor of a background candidate;
#   restore_off_grid — gives back background next to the item that contradicts the
#                      fitted checker grid (see off_grid_edge);
#   blurred_gaps     — False turns the blurred-gap test off for the file;
#   light_openings   — False turns the light-opening test off for the file.
FILE_OVERRIDES = {
    # weapon-warrior-1, the marbled sword (designer, 2026-09-15: "the blade bevel
    # must stay"). Its bevel is light grey — 120-200 over most of the blade, but
    # 212-230 over two stretches, which is this file's own dark checker tone
    # (220-232). The generic cut flooded the bevel as background and bit steps
    # out of the upper blade edge (10356 px given back by CORE_REACH, the rest
    # lost). Measured: a floor of 210 keeps every bevel pixel darker than the
    # checker and leaves no core checker pixel in the icon; 180 and 200 still
    # bite, 217 drops a whole dark-square band. Where the bevel matches the dark
    # tone no colour threshold can tell it apart — only its position can: it
    # crosses light squares, where the grid says the pixel must be light.
    "34e7081be59f": {"candidate_min": 210, "restore_off_grid": True},
}

# Item ids pinned to a source file, keyed the same way. A saved piece of gear
# names its art by id, so an id must keep its picture when a folder gains or
# loses a file: ids are otherwise numbered in folder order, and a new file that
# sorts first shifts every id after it.
PINNED_IDS = {
    # The staff re-exported without its smoke (designer, 2026-09-15). It replaces
    # the first weapon-mage-1, whose smoke was blended into the checkerboard and
    # could not be cut (the old source was moved out of the item folder).
    "e749a552acd7": "weapon-mage-1",
    "d3506ce992af": "weapon-mage-2",  # the staff with the teal stone
    "cf23dbc96f0c": "weapon-mage-3",  # the small wand, added 2026-09-15
}


def border_ring(a: np.ndarray, width: int = 6) -> np.ndarray:
    return np.concatenate([
        a[:width].reshape(-1, a.shape[-1]), a[-width:].reshape(-1, a.shape[-1]),
        a[:, :width].reshape(-1, a.shape[-1]), a[:, -width:].reshape(-1, a.shape[-1]),
    ])


def background_model(rgb: np.ndarray):
    ring = border_ring(rgb).astype(int)
    mn = ring.min(1)
    spread = ring.max(1) - mn
    if ((mn >= CHECKER_MIN) & (spread <= CHECKER_RANGE)).mean() > 0.9:
        return "checker", None
    median = np.median(ring, 0)
    if (np.abs(ring - median).max(1) <= FLAT_TOL).mean() > 0.9:
        return "flat", median
    raise ValueError("border is neither a checkerboard nor one flat colour")


def tone_bands(irgb: np.ndarray):
    """The checkerboard's two tones, as (low, high) value bands, read off the border:
    the two strongest peaks of its light neutral pixels' values, each band the
    run of values around its peak.

    Peaks, not a two-cluster split: an item touching the edge puts its own grey
    pixels in the ring, and a split drifted towards them (a dark band of 150-201
    for one mask erased every core pixel there). The checkerboard fills most of
    the ring, so its two tones stay the two peaks."""
    ring = border_ring(irgb)
    light = (ring.min(1) >= CHECKER_MIN) & ((ring.max(1) - ring.min(1)) <= 8)
    vals = np.round(ring[light].mean(1)).astype(int)
    hist = np.bincount(vals, minlength=256).astype(float)
    smooth = np.convolve(hist, np.ones(3) / 3, mode="same")
    p1 = int(np.argmax(smooth))
    others = smooth.copy()
    others[max(0, p1 - 8):p1 + 9] = 0
    p2 = int(np.argmax(others))
    dark_peak, light_peak = sorted((p1, p2))
    mid = (dark_peak + light_peak) / 2

    def run(p: int):
        lo = hi = p
        while lo > 0 and smooth[lo - 1] >= 0.1 * smooth[p]:
            lo -= 1
        while hi < 255 and smooth[hi + 1] >= 0.1 * smooth[p]:
            hi += 1
        return lo, hi

    dlo, dhi = run(dark_peak)
    llo, _ = run(light_peak)
    return (dlo - BAND_PAD, min(dhi + BAND_PAD, mid)), (max(llo - BAND_PAD, mid), 255.0)


def checker_candidates(irgb: np.ndarray, bands, candidate_min: int = CHECKER_MIN):
    v = irgb.mean(2)
    neutral = (irgb.max(2) - irgb.min(2)) <= NEUTRAL_RANGE
    (d0, d1), (l0, l1) = bands
    in_band = ((v >= d0) & (v <= d1)) | ((v >= l0) & (v <= l1))
    mean = ndi.uniform_filter(v, 5)
    std = np.sqrt(np.maximum(ndi.uniform_filter(v * v, 5) - mean * mean, 0))
    core = neutral & in_band & (std <= FLAT_STD)
    # Components are built on light-and-neutral alone, which keeps the
    # background connected across seams and JPG noise. Filtering by `core`
    # BEFORE labelling fragmented it — eye holes fell apart, specks ringed the
    # items — so `cut()` applies the core reach only after the flood.
    generous = (irgb.min(2) >= candidate_min) & (irgb.max(2) - irgb.min(2) <= CHECKER_RANGE)
    return generous, core


def _period(line: np.ndarray, split: float):
    """Square size along one all-background line of the checkerboard."""
    tone = line >= split
    changes = np.nonzero(np.diff(tone.astype(np.int8)))[0] + 1
    runs = np.diff(changes)
    runs = runs[runs >= 4]  # a JPG seam pixel is not a square
    if len(runs) < 3:
        return None
    return int(round(float(np.median(runs))))


def checker_size(irgb: np.ndarray, bg: np.ndarray, bands):
    """Square size (x, y), read off a row and a column of known background near the border."""
    h, w, _ = irgb.shape
    v = irgb.mean(2)
    split = (bands[0][1] + bands[1][0]) / 2
    row = next((y for y in range(2, h // 6) if bg[y].all()), None)
    col = next((x for x in range(2, w // 6) if bg[:, x].all()), None)
    if row is None or col is None:
        return None
    sx, sy = _period(v[row], split), _period(v[:, col], split)
    if sx is None or sy is None:
        return None
    return sx, sy


def checker_fit(values: np.ndarray, ys: np.ndarray, xs: np.ndarray, size, bands) -> float:
    """How well one region's tones match a checkerboard of this square size, the phase
    fitted per tile (either parity), weighted by pixels. 0 when not two-toned."""
    (d0, d1), (l0, l1) = bands
    high = (values >= l0) & (values <= l1)
    low = (values >= d0) & (values <= d1)
    decisive = high | low
    if high.mean() < 0.10 or low.mean() < 0.10 or decisive.mean() < 0.5:
        return 0.0
    sx, sy = size
    tile = 5 * max(sx, sy)
    hd, yd, xd = high[decisive], ys[decisive], xs[decisive]
    keys = (yd // tile) * 1_000_000 + (xd // tile)
    total = weight = 0.0
    for key in np.unique(keys):
        sel = keys == key
        n = int(sel.sum())
        if n < sx * sy:
            continue
        th, ty, tx = hd[sel], yd[sel], xd[sel]
        best = 0.0
        for oy in range(sy):
            rows = (ty - oy) // sy
            for ox in range(sx):
                agree = float(np.mean(th == (((tx - ox) // sx + rows) % 2 == 0)))
                best = max(best, agree, 1.0 - agree)
        total += best * n
        weight += n
    return total / weight if weight else 0.0


def sliver_is_checker(values: np.ndarray, ys: np.ndarray, xs: np.ndarray, size, bands) -> bool:
    """A strip narrower than about one square — the gap between two boots — cannot show
    the grid across its width, so read it along its length instead: the mean value at
    each step must alternate between the two tones in runs about one square long. A
    chrome highlight is a continuous gradient along its length and has no such rhythm."""
    sx, sy = size
    square = max(sx, sy)
    w, h = int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1)
    along, short, long_ = (ys, w, h) if h >= w else (xs, h, w)
    if short > 1.5 * square or long_ < 3 * square:
        return False
    # A gap between two items with no rhythm to read (JPG blur washes a strip
    # this narrow to one grey-white): long and thin, and hardly darker than
    # the checker's dark tone. Measured: the gaps are 7-11x longer than wide
    # with their 25th percentile within 6 of that tone; the gauntlet's chrome
    # cuff is 2.3x and drops 13 below it.
    if long_ / max(short, 1) >= 5 and float(np.percentile(values, 25)) >= bands[0][0] - 10:
        return True
    idx = along - along.min()
    profile = np.bincount(idx, weights=values) / np.maximum(np.bincount(idx), 1)
    split = (bands[0][1] + bands[1][0]) / 2
    tone = profile >= split
    changes = np.nonzero(np.diff(tone.astype(np.int8)))[0] + 1
    runs = np.diff(changes)  # full runs only: the first and last are cut by the strip's ends
    if len(runs) < 2 or tone.all() or not tone.any():
        return False
    ok = (runs >= 0.6 * square) & (runs <= 1.4 * square)
    return bool(ok.mean() >= 0.6)


def blurred_gaps(irgb: np.ndarray, bg: np.ndarray, reach: np.ndarray, bands) -> np.ndarray:
    """Flooded background the core reach would give back that is a gap, not item:
    each connected region of it, judged whole, is mostly light and neutral, walled by
    dark item, mostly closed (little of its outline is kept background) and wide enough
    not to be a mere edge. Returns the pixels that stay background."""
    h, w, _ = irgb.shape
    v = irgb.mean(2)
    toned = ((irgb.max(2) - irgb.min(2)) <= NEUTRAL_RANGE) & (v >= bands[0][0] - 8)
    far = bg & ~reach
    comp, _ = ndi.label(far, structure=np.ones((3, 3)))
    keep = np.zeros_like(bg)
    for i, sl in enumerate(ndi.find_objects(comp), start=1):
        if sl is None:
            continue
        y0, y1 = max(sl[0].start - 3, 0), min(sl[0].stop + 3, h)
        x0, x1 = max(sl[1].start - 3, 0), min(sl[1].stop + 3, w)
        region = comp[y0:y1, x0:x1] == i
        if region.sum() < 10:
            continue
        ring = ndi.binary_dilation(region, iterations=2) & ~region
        wall = ring & ~bg[y0:y1, x0:x1]
        if not wall.any():
            continue
        open_share = float((ring & bg[y0:y1, x0:x1] & reach[y0:y1, x0:x1]).sum()) / float(ring.sum())
        width = 2.0 * float(ndi.distance_transform_edt(region).max())
        if (float(toned[y0:y1, x0:x1][region].mean()) >= GAP_TONED_MIN
                and float(np.median(v[y0:y1, x0:x1][wall])) <= GAP_WALL_MAX
                and open_share <= GAP_OPEN_MAX and width >= GAP_WIDTH_MIN):
            keep[y0:y1, x0:x1] |= region
    return keep


def light_openings(irgb: np.ndarray, labels: np.ndarray, edge_labels: np.ndarray, bg: np.ndarray, core: np.ndarray, bands) -> list:
    """Enclosed light regions the hole tests kept that are blurred checker: an opening
    this small shows the checkerboard blurred to one soft white — no core pixel, too
    small to fit the grid. Such a region is mostly light and neutral, walled by dark
    item and at least OPENING_WIDTH_MIN wide. Marks each one background in `bg` and
    returns their records."""
    h, w, _ = irgb.shape
    v = irgb.mean(2)
    toned = ((irgb.max(2) - irgb.min(2)) <= NEUTRAL_RANGE) & (v >= bands[0][0] - 8)
    edge_set = set(edge_labels.tolist())
    records = []
    for i, sl in enumerate(ndi.find_objects(labels), start=1):
        if sl is None or i in edge_set:
            continue
        y0, y1 = max(sl[0].start - 3, 0), min(sl[0].stop + 3, h)
        x0, x1 = max(sl[1].start - 3, 0), min(sl[1].stop + 3, w)
        region = labels[y0:y1, x0:x1] == i
        px = int(region.sum())
        if px < OPENING_MIN_PX or bg[y0:y1, x0:x1][region].all():
            continue
        ring = ndi.binary_dilation(region, iterations=2) & ~region
        width = 2.0 * float(ndi.distance_transform_edt(region).max())
        toned_share = float(toned[y0:y1, x0:x1][region].mean())
        wall = float(np.median(v[y0:y1, x0:x1][ring]))
        if toned_share >= OPENING_TONED_MIN and wall <= OPENING_WALL_MAX and width >= OPENING_WIDTH_MIN:
            bg[y0:y1, x0:x1] |= region
            ys, xs = np.nonzero(region)
            records.append({"px": px, "bbox": [int(xs.min()) + x0, int(ys.min()) + y0, int(xs.max()) + x0, int(ys.max()) + y0],
                            "fit": 0.0, "core": round(float(core[y0:y1, x0:x1][region].mean()), 3), "sliver": False,
                            "via": f"light opening, toned {toned_share:.2f}, wall {wall:.0f}, width {width:.1f}"})
    return records


def off_grid_edge(irgb: np.ndarray, bg: np.ndarray, core: np.ndarray, bands, size) -> np.ndarray:
    """Background within half a square of the item that is clearly darker than the light
    tone where the fitted grid has a light square. That is the item, flooded because
    its colour matches the DARK checker tone. The opposite case (light where the grid
    has a dark square) is deliberately not used: the sword's source has faded dark
    squares, and trusting them gave white checker chunks back to the blade. The
    grid's phase is fitted per tile on
    core pixels, as in checker_fit; pixels within 2 px of a square boundary are not
    judged (JPG blurs the seams). Where the item happens to match the square under it
    there is nothing to contradict, so the gaps between contradicting pixels along
    the edge are closed — only near them, so a concave checker corner with no
    contradiction nearby is never filled. Returns the pixels to give back."""
    h, w, _ = irgb.shape
    sx, sy = size
    square = max(sx, sy)
    v = irgb.mean(2)
    l0 = bands[1][0]
    near = bg & (ndi.distance_transform_edt(bg) <= square // 2)
    yy_all, xx_all = np.mgrid[0:h, 0:w]
    wrong = np.zeros((h, w), bool)
    tile = 5 * square
    pad = 5
    for ty in range(0, h, tile):
        for tx in range(0, w, tile):
            sl = (slice(ty, min(ty + tile, h)), slice(tx, min(tx + tile, w)))
            if not near[sl].any():
                continue
            fit_on = core[sl] & bg[sl]
            if fit_on.sum() < 4 * sx * sy:
                continue
            yy, xx = yy_all[sl], xx_all[sl]
            light = v[sl] >= l0
            best = (0.0, 0, 0, False)
            for oy in range(sy):
                for ox in range(sx):
                    parity = ((xx - ox) // sx + (yy - oy) // sy) % 2 == 0
                    agree = float(np.mean(light[fit_on] == parity[fit_on]))
                    for score, inverted in ((agree, False), (1.0 - agree, True)):
                        if score > best[0]:
                            best = (score, ox, oy, inverted)
            score, ox, oy, inverted = best
            if score < 0.9:
                continue
            expect_light = (((xx - ox) // sx + (yy - oy) // sy) % 2 == 0) ^ inverted
            mx, my = (xx - ox) % sx, (yy - oy) % sy
            judged = (mx >= 2) & (mx < sx - 2) & (my >= 2) & (my < sy - 2)
            vt = v[sl]
            wrong[sl] = near[sl] & judged & expect_light & (vt < l0 - pad)
    # The JPG halo around a dark edge is darker than the light tone too, and giving
    # it back put white specks on the crossguard: a bevel is flat and lies more than
    # a halo's width away from the dark item pixels, a halo is neither.
    mean = ndi.uniform_filter(v, 5)
    std = np.sqrt(np.maximum(ndi.uniform_filter(v * v, 5) - mean * mean, 0))
    dark = ~bg & (v < 150)
    wrong &= (std <= 8) & (ndi.distance_transform_edt(~dark) > 3)
    # JPG noise contradicts the grid in single pixels; the item does so in runs.
    comp, n = ndi.label(wrong, structure=np.ones((3, 3)))
    if n:
        sizes = ndi.sum(np.ones_like(comp), comp, index=np.arange(1, n + 1))
        wrong &= np.isin(comp, np.nonzero(sizes >= 12)[0] + 1)
    if not wrong.any():
        return wrong
    # A diagonal edge crosses a dark square over up to ~1.4 squares, so the gap
    # to close is that long.
    r = square
    disk = (np.hypot(*np.mgrid[-r:r + 1, -r:r + 1]) <= r)
    closed = ndi.binary_closing(~bg | wrong, structure=disk)
    return near & (wrong | (closed & (ndi.distance_transform_edt(~wrong) <= r)))


def cut(rgb: np.ndarray, overrides: dict | None = None):
    overrides = overrides or {}
    h, w, _ = rgb.shape
    mode, flat = background_model(rgb)
    irgb = rgb.astype(int)
    core = bands = None
    if mode == "checker":
        bands = tone_bands(irgb)
        cand, core = checker_candidates(irgb, bands, overrides.get("candidate_min", CHECKER_MIN))
    else:
        cand = np.abs(irgb - flat).max(2) <= FLAT_TOL

    labels, n = ndi.label(cand)
    edge_labels = np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))
    edge_labels = edge_labels[edge_labels != 0]
    bg = np.isin(labels, edge_labels)
    restored_px = gap_px = 0
    if core is not None:
        reach = ndi.distance_transform_edt(~core) <= CORE_REACH
        gaps = blurred_gaps(irgb, bg, reach, bands) if overrides.get("blurred_gaps", True) else np.zeros_like(bg)
        restored_px = int((bg & ~reach & ~gaps).sum())
        gap_px = int(gaps.sum())
        bg &= reach | gaps
    border_px = int(bg.sum())

    holes, kept = [], []
    size = checker_size(irgb, bg, bands) if mode == "checker" else None
    if size is not None:
        sizes = ndi.sum(np.ones_like(labels), labels, index=np.arange(1, n + 1))
        mean_val = irgb.mean(2)
        edge_set = set(edge_labels.tolist())
        for lab in np.nonzero(sizes >= HOLE_MIN_PX)[0] + 1:
            if lab in edge_set:
                continue
            ys, xs = np.nonzero(labels == lab)
            fit = checker_fit(mean_val[ys, xs], ys, xs, size, bands)
            core_frac = float(core[ys, xs].mean())
            sliver = sliver_is_checker(mean_val[ys, xs], ys, xs, size, bands)
            record = {"px": int(len(ys)), "bbox": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())],
                      "fit": round(fit, 3), "core": round(core_frac, 3), "sliver": sliver}
            if (fit >= CHECKER_FIT_MIN
                    or (core_frac >= CORE_HOLE_MIN and fit >= CORE_HOLE_FIT_MIN)
                    or (len(ys) >= BIG_HOLE_PX and core_frac >= BIG_HOLE_CORE_MIN)
                    or sliver):
                bg[ys, xs] = True
                holes.append(record)
            else:
                kept.append(record)

    if mode == "checker" and overrides.get("light_openings", True):
        holes += light_openings(irgb, labels, edge_labels, bg, core, bands)

    grid_restored_px = 0
    if overrides.get("restore_off_grid") and size is not None:
        back = off_grid_edge(irgb, bg, core, bands, size)
        grid_restored_px = int(back.sum())
        bg &= ~back

    alpha = np.where(bg, 0.0, 1.0)
    out = irgb.astype(float)

    # Defringe along the cut.
    dist, (iy, ix) = ndi.distance_transform_edt(~bg, return_indices=True)
    band = (~bg) & (dist <= FRINGE_BAND)
    by, bx = np.nonzero(band)
    B = irgb[iy[by, bx], ix[by, bx]].astype(float)
    C = irgb[by, bx].astype(float)
    d = np.abs(C - B).max(1)
    a = np.clip((d - FRINGE_ZERO) / (FRINGE_FULL - FRINGE_ZERO), 0.0, 1.0)
    safe = np.maximum(a, 1e-3)[:, None]
    F = np.clip((C - (1 - a)[:, None] * B) / safe, 0, 255)
    alpha[by, bx] = a
    out[by, bx] = np.where(a[:, None] > 0, F, C)

    # Leftovers: keep the item, drop specks and anything on the image border.
    solid = alpha > 0
    comp, m = ndi.label(solid, structure=np.ones((3, 3)))
    dropped = 0
    if m:
        sizes = ndi.sum(np.ones_like(comp), comp, index=np.arange(1, m + 1))
        touching = set(np.unique(np.concatenate([comp[0], comp[-1], comp[:, 0], comp[:, -1]])).tolist()) - {0}
        keep_min = max(64, KEEP_FRACTION * sizes.max())
        for lab in range(1, m + 1):
            if sizes[lab - 1] < keep_min or lab in touching:
                alpha[comp == lab] = 0
                dropped += 1

    rgba = np.dstack([np.clip(out, 0, 255), alpha * 255]).astype(np.uint8)
    stats = {
        "mode": mode, "flat_bg": None if flat is None else [int(v) for v in flat],
        "tone_bands": None if bands is None else [[round(x, 1) for x in b] for b in bands],
        "checker_size": size, "border_bg_px": border_px, "restored_px": restored_px, "gap_px": gap_px, "enclosed_holes": holes,
        "enclosed_kept": kept, "dropped_components": dropped, "grid_restored_px": grid_restored_px,
    }
    return rgba, bg, stats


def fit_square(rgba: np.ndarray) -> Image.Image:
    ys, xs = np.nonzero(rgba[..., 3] > 0)
    crop = rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1].astype(float)
    # Resize premultiplied, so transparent pixels' colour cannot bleed into the edge.
    a = crop[..., 3:4] / 255
    pre = np.dstack([crop[..., :3] * a, crop[..., 3]]).astype(np.uint8)
    inner = int(OUT_SIZE * (1 - 2 * MARGIN))
    ch, cw = pre.shape[:2]
    scale = inner / max(ch, cw)
    size = (max(1, round(cw * scale)), max(1, round(ch * scale)))
    small = np.asarray(Image.fromarray(pre, "RGBA").resize(size, Image.LANCZOS)).astype(float)
    sa = small[..., 3:4] / 255
    un = np.where(sa > 0, small[..., :3] / np.maximum(sa, 1e-3), 0)
    small = np.dstack([np.clip(un, 0, 255), small[..., 3]]).astype(np.uint8)
    canvas = Image.new("RGBA", (OUT_SIZE, OUT_SIZE), (0, 0, 0, 0))
    canvas.paste(Image.fromarray(small, "RGBA"), ((OUT_SIZE - size[0]) // 2, (OUT_SIZE - size[1]) // 2))
    return canvas


def previews(src_rgb: np.ndarray, bg: np.ndarray, icon: Image.Image, holes: list, path: str) -> None:
    """[removed pixels over the source] [icon on magenta] [icon on the slot base], side by side."""
    over = src_rgb.copy()
    over[bg] = (over[bg] * 0.3 + np.array([255, 0, 60]) * 0.7).astype(np.uint8)
    for hole in holes:
        x0, y0, x1, y1 = hole["bbox"]
        over[y0:y1 + 1, [x0, x1]] = (255, 230, 0)
        over[[y0, y1], x0:x1 + 1] = (255, 230, 0)
    tile = 384
    left = Image.fromarray(over).resize((tile, tile), Image.LANCZOS)
    mag = Image.new("RGBA", (tile, tile), (255, 0, 255, 255))
    base = Image.new("RGBA", (tile, tile), (0x10, 0x1D, 0x2F, 255))
    big = icon.resize((tile, tile), Image.LANCZOS)
    mag.alpha_composite(big)
    base.alpha_composite(big)
    sheet = Image.new("RGB", (tile * 3 + 20, tile), (40, 40, 40))
    sheet.paste(left, (0, 0))
    sheet.paste(mag.convert("RGB"), (tile + 10, 0))
    sheet.paste(base.convert("RGB"), (tile * 2 + 20, 0))
    sheet.save(path)


def residual_fringe(icon: Image.Image) -> int:
    """Light, neutral, visible pixels right next to transparency — a leftover halo."""
    a = np.asarray(icon).astype(int)
    alpha = a[..., 3]
    near = ndi.binary_dilation(alpha == 0, iterations=2) & (alpha > 40)
    mn = a[..., :3].min(2)
    light = (mn >= 200) & (a[..., :3].max(2) - mn <= 14)
    return int((near & light).sum())


def sources(src: str):
    for slot in sorted(os.listdir(src)):
        for folder in sorted(os.listdir(os.path.join(src, slot))):
            base = os.path.join(src, slot, folder)
            for name in sorted(os.listdir(base)):
                yield slot, folder, name, os.path.join(base, name)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", nargs="*", default=[])
    ap.add_argument("--previews", action="store_true")
    ap.add_argument("--catalog", help="also write the item catalog as a TypeScript module (src/game/itemCatalog.ts)")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)

    manifest = []
    counters: dict[str, int] = {}
    pinned_ids = set(PINNED_IDS.values())
    seen_digests: set[str] = set()
    all_ids: list[str] = []
    for slot, folder, name, path in sources(args.src):
        rel = f"{slot}/{folder}/{name}"
        if folder not in CLASS_FOLDERS:
            raise SystemExit(f"unknown class folder: {slot}/{folder}")
        with open(path, "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()[:12]
        seen_digests.add(digest)
        mythical = slot == "helmet" and "mythical" in name.lower()
        classes = MYTHICAL_CLASS_OVERRIDE.get(folder, CLASS_FOLDERS[folder]) if mythical else CLASS_FOLDERS[folder]
        class_key = "all" if sorted(classes) == sorted(ALL_CLASSES) else "-".join(classes)
        is_sheet = bool(MASK_SHEET.match(name))
        # Ids are numbered in folder order over ALL files, so a filtered run
        # (--only) names an icon exactly as the full run does. A pinned file
        # keeps its pinned id and takes no number; no other file takes a pinned one.
        if mythical:
            ids = [f"{slot}-{class_key}-mythical"]
        elif is_sheet:
            ids = [f"{slot}-{class_key}-mask-{i + 1}" for i in range(4)]
        elif digest in PINNED_IDS:
            ids = [PINNED_IDS[digest]]
        else:
            key = f"{slot}-{class_key}"
            counters[key] = counters.get(key, 0) + 1
            while f"{key}-{counters[key]}" in pinned_ids:
                counters[key] += 1
            ids = [f"{key}-{counters[key]}"]
        all_ids.extend(ids)
        if args.only and not any(o.lower() in rel.lower() for o in args.only):
            continue

        with Image.open(path) as im:
            has_alpha = im.mode in ("RGBA", "LA") and im.getchannel("A").getextrema()[0] < 255
            full = np.asarray(im.convert("RGBA" if has_alpha else "RGB"))

        pieces = [full]
        if is_sheet:
            hh, ww = full.shape[0] // 2, full.shape[1] // 2
            pieces = [full[:hh, :ww], full[:hh, ww:], full[hh:, :ww], full[hh:, ww:]]

        for i, piece in enumerate(pieces):
            if has_alpha:
                rgba, bg, stats = piece, piece[..., 3] == 0, {"mode": "source-alpha", "enclosed_holes": []}
                src_rgb = piece[..., :3]
            else:
                rgba, bg, stats = cut(piece, FILE_OVERRIDES.get(digest))
                src_rgb = piece
            icon = fit_square(rgba)
            item_id = ids[i]
            out_path = os.path.join(args.out, f"{item_id}.png")
            icon.save(out_path)
            entry = {
                "id": item_id, "slot": slot, "classes": classes, "tier": art_tier(item_id, slot, mythical),
                "source": rel + (f" [{['top-left', 'top-right', 'bottom-left', 'bottom-right'][i]}]" if len(pieces) > 1 else ""),
                "sha256_12": digest, "overrides": FILE_OVERRIDES.get(digest),
                "residual_fringe_px": residual_fringe(icon), **stats,
            }
            manifest.append(entry)
            if args.previews:
                previews(src_rgb, bg, icon, stats.get("enclosed_holes", []), os.path.join(args.out, f"{item_id}.preview.jpg"))
            print(f"{item_id:32} {stats['mode']:12} holes={len(stats.get('enclosed_holes', []))} "
                  f"dropped={stats.get('dropped_components', 0)} fringe={entry['residual_fringe_px']}  <- {entry['source']}")
            lo, hi = CHECKER_FIT_REVIEW
            for kind, recs in (("removed", stats.get("enclosed_holes", [])), ("kept", stats.get("enclosed_kept", []))):
                for r in recs:
                    near_fit = lo <= r["fit"] <= hi
                    big_kept = kind == "kept" and r["px"] >= REVIEW_KEPT_PX
                    # Removed by a rule other than a clear grid fit: say which.
                    by_other_rule = kind == "removed" and r["fit"] < CHECKER_FIT_MIN
                    if near_fit or big_kept or by_other_rule:
                        why = r.get("via") or ("sliver" if r.get("sliver") else ("big+core" if r["px"] >= BIG_HOLE_PX else "grid/core"))
                        print(f"    REVIEW {kind} enclosed region fit={r['fit']} core={r['core']} px={r['px']} "
                              f"bbox={r['bbox']}{' via ' + why if kind == 'removed' else ''}")

    duplicates = sorted({i for i in all_ids if all_ids.count(i) > 1})
    if duplicates:
        raise SystemExit(f"duplicate item ids: {duplicates}")
    # A pinned or overridden file that is gone is a picture a saved item can no
    # longer show, or an exception nobody needs — say so, loudly.
    for digest, item_id in PINNED_IDS.items():
        if digest not in seen_digests:
            print(f"WARNING pinned id {item_id} has no source file (sha256 {digest}...)")
    for digest in FILE_OVERRIDES:
        if digest not in seen_digests:
            print(f"WARNING override for sha256 {digest}... matches no source file")

    with open(os.path.join(args.out, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1, ensure_ascii=False)
    if args.catalog:
        write_catalog(args.catalog, manifest)


def write_catalog(path: str, manifest: list) -> None:
    """The item catalog both the server (which art a rolled piece gets) and the client
    (which icon to show) read — generated here, next to the icons, so the two can
    never list different items."""
    lines = [
        "/**",
        " * GENERATED by tools/items/cut_item_icons.py from the designer's item folder.",
        " * Do not edit by hand — re-run the tool. One entry per icon in web/public/items/.",
        " *",
        " * `classes` is who may wear a piece drawn with this art; `tier` is the",
        " * rarities it is drawn for (the designer, 2026-10-12; the tool's",
        " * LEGENDARY_MYTHICAL_IDS and art_tier). Weapons, armor, boots and gloves are",
        " * either common to epic or - one per slot and class - legendary and mythical;",
        " * helmets are common to legendary, except the four mythical helmets, one per",
        " * class, which only a mythical helmet uses; rings are every rarity.",
        " */",
        'import type { GearSlot, HeroClass } from "./types";',
        "",
        'export type ArtTier = "common-epic" | "legendary-mythical" | "mythical" | "common-legendary" | "all";',
        "",
        "export interface ItemArt {",
        "  id: string;",
        "  slot: GearSlot;",
        "  classes: readonly HeroClass[];",
        "  tier: ArtTier;",
        "}",
        "",
        "export const ITEM_CATALOG: readonly ItemArt[] = [",
    ]
    for e in manifest:
        classes = ", ".join(f'"{c}"' for c in e["classes"])
        lines.append(f'  {{ id: "{e["id"]}", slot: "{e["slot"]}", classes: [{classes}], tier: "{e["tier"]}" }},')
    lines += ["];", ""]
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines))


if __name__ == "__main__":
    main()
