"""Proof that colour_edit.py does what its docstring says, without Blender.

Each case prints `  ok    <name>` or `  FAIL  <name>`; the last line is
"all cases passed" only when every case did. tests/tools/colourEdit.test.ts
runs this and checks both.
"""
from __future__ import annotations

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import colour_edit as ce  # noqa: E402

H = W = 96
rng = np.random.default_rng(7)
yy, xx = np.mgrid[0:H, 0:W]
# skin: a smooth gradient with pore-scale grain
clean = np.stack([150 + 0.3 * xx, 115 + 0.2 * yy, 100 + 0.1 * (xx + yy)], -1)
clean += rng.normal(0, 2.0, clean.shape)
# a bright plate with hard edges, the thing to remove
plate = (yy >= 30) & (yy < 50) & (xx >= 30) & (xx < 55)
broken = clean.copy()
broken[plate] += 35.0
# a lip beside it: dark red, not skin
lip = (yy >= 30) & (yy < 50) & (xx >= 58) & (xx < 70)
broken[lip] = clean[lip] = (120, 40, 45)
skin = ~lip


def rgba(a):
    out = np.zeros((H, W, 4), np.uint8)
    out[..., :3] = np.clip(np.rint(a), 0, 255)
    out[..., 3] = 255
    return out


R, C = rgba(broken), rgba(clean)
failures = 0


def case(name, ok, detail=""):
    global failures
    print(f"  {'ok  ' if ok else 'FAIL'}  {name}" + (f"   ({detail})" if detail else ""))
    failures += 0 if ok else 1


# 1. nothing painted -> the same bytes
empty = np.zeros((H, W, 4), np.uint8)
out, rep = ce.apply(R, empty, skin)
case("an empty layer changes nothing, byte for byte", np.array_equal(out, R) and rep["changed_px"] == 0)

# the developer's mark: rough - one pixel past the plate on every side and two
# past it on the right - in a flat colour that is NOT the skin's. It COVERS the
# plate: with the 2026-09-28 numbers (grow 1, feather 0.6) that is the
# contract, see colour_edit.py's THE PRICE.
edit = np.zeros((H, W, 4), np.uint8)
mark = (yy >= 29) & (yy < 51) & (xx >= 29) & (xx < 57)
edit[mark] = (200, 60, 200, 255)
out, rep = ce.apply(R, edit, skin)
o = out[..., :3].astype(float)
c = C[..., :3].astype(float)

# 2. the plate is gone
err = np.abs(o - c)[plate].mean()
case("the plate is gone: mean |out - clean| over it under 4", err < 4.0, f"{err:.2f}")

# 3. no hard edge left where the plate's edge was
def edge(a):
    gy, gx = np.gradient(a.mean(-1))
    return np.hypot(gx, gy)
band = ce.grow(plate, 1) & ~ce.grow(~plate, 1) & skin
e_out, e_clean = np.percentile(edge(o)[band], 95), np.percentile(edge(c)[band], 95)
case("the plate's edge does not survive: p95 gradient within 1.6x clean", e_out < 1.6 * e_clean,
     f"{e_out:.1f} vs {e_clean:.1f}")

# 4. the painted colour is not used
magenta = np.abs(o[mark] - (200, 60, 200)).mean()
case("the brush colour is ignored (magenta nowhere)", magenta > 60, f"distance {magenta:.0f}")

# 5. grain comes back, not a smooth smear
hp = lambda a: (a - ce.blur(a, 1.2)).mean(-1)
g_out, g_clean = hp(o)[plate].std(), hp(c)[plate].std()
case("grain is kept: high-pass spread within 50-150% of clean", 0.5 * g_clean < g_out < 1.5 * g_clean,
     f"{g_out:.2f} vs {g_clean:.2f}")

# 6. the lip beside the mark does not bleed in
near_lip = mark & (xx >= 52)
red = (o[..., 0] - o[..., 1])[near_lip].mean() - (c[..., 0] - c[..., 1])[near_lip].mean()
case("a non-skin neighbour is not averaged in (R-G shift under 5)", abs(red) < 5, f"{red:+.1f}")
case("the lip itself is untouched", np.array_equal(out[lip], R[lip]))

# 7. far from the mark, nothing moves
far = ~ce.grow(mark, 4)
case("pixels 4+ px from the mark come back byte for byte", np.array_equal(out[far], R[far]))

# 8. the edge exclusion is what removes the step at this much grain: the same
#    mark with it switched off leaves the plate's outline in the picture
_k = ce.EDGE_K
ce.EDGE_K = 1e9
_o, _ = ce.apply(R, edit, skin)
ce.EDGE_K = _k
_e = np.percentile(edge(_o[..., :3].astype(float))[band], 95)
case("without the edge exclusion the plate's outline would come back", _e > 1.6 * e_clean,
     f"{_e:.1f} vs {e_clean:.1f}")

# 9. a transparent render pixel is never painted
Rt = R.copy()
Rt[40, 40, 3] = 0
out_t, _ = ce.apply(Rt, edit, skin)
case("a transparent pixel is left alone", np.array_equal(out_t[40, 40], Rt[40, 40]))

print("all cases passed" if failures == 0 else f"{failures} case(s) FAILED")
sys.exit(1 if failures else 0)
