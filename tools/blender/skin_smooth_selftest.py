"""Proof that skin_smooth.py does what its docstring says, without Blender.

Each case prints `  ok    <name>` or `  FAIL  <name>`; the last line is
"all cases passed" only when every case did. tests/tools/skinSmooth.test.ts
runs this and checks both.
"""
from __future__ import annotations

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import skin_smooth as ss  # noqa: E402

H = W = 120
rng = np.random.default_rng(11)
yy, xx = np.mgrid[0:H, 0:W]
# a face: skin in an ellipse, hair everywhere around it
skin = ((xx - 60) / 42.0) ** 2 + ((yy - 62) / 52.0) ** 2 <= 1
# albedo: an even skin tone with pore-scale detail; hair dark brown
alb = np.zeros((H, W, 3))
alb[...] = (95, 60, 45)
alb[skin] = (205, 160, 140)
alb += rng.normal(0, 3.0, alb.shape)
# shading: a smooth form (lit from the left) times hard-edged FACETS on the skin
form = 0.75 + 0.25 * (1 - xx / W)
facet = np.ones((H, W))
facet[(yy > 40) & (yy < 70) & (xx > 30) & (xx < 55)] = 0.80
facet[(yy > 75) & (xx > 60) & (xx < 90)] = 1.15
def u8(a):
    out = np.zeros((H, W, 4), np.uint8)
    out[..., :3] = np.clip(np.rint(a), 0, 255)
    out[..., 3] = 255
    return out
ALB = u8(alb)
lin_a = ss.to_lin(ALB[..., :3])
REN = ALB.copy()
REN[..., :3] = ss.to_srgb8(lin_a * (form * facet)[..., None])

failures = 0


def case(name, ok, detail=""):
    global failures
    print(f"  {'ok  ' if ok else 'FAIL'}  {name}" + (f"   ({detail})" if detail else ""))
    failures += 0 if ok else 1


# 1. switched off: the same bytes
out, rep = ss.apply(REN, ALB, skin, 0.0)
case("off (sigma 0, no tone) changes nothing, byte for byte", np.array_equal(out, REN))

# 2. on: the facets' edges go
out, rep = ss.apply(REN, ALB, skin, 5.0)
case("the facets' outlines go: shading edges drop by more than 70%",
     rep["edges_after"] < 0.3 * rep["edges_before"], f"{rep['edges_before']} -> {rep['edges_after']}")

# 3. NOTHING off the skin moves - the property the first version broke
off = ~skin
case("not one pixel off the skin changes", np.array_equal(out[off], REN[off]) and rep["off_skin_changed"] == 0,
     f"{int(np.any(out[off] != REN[off], axis=-1).sum())} px")

# 4. the texture's detail survives: pore-scale spread on the skin core, before and after
core = ss.erode(skin, 8)
hp = lambda a: (ss.lstar(ss.to_lin(a[..., :3])) - ss.lstar(ss.to_lin(ss.blur(a[..., :3].astype(float), 1.0).clip(0, 255).astype(np.uint8))))
g_in, g_out = hp(REN)[core & (facet == 1)].std(), hp(out)[core & (facet == 1)].std()
case("the texture's own detail is kept (70-130%)", 0.7 * g_in < g_out < 1.3 * g_in, f"{g_out:.2f} vs {g_in:.2f}")

# 5. the form survives: away from the facets, the left-to-right fall of light
#    is what it was (the facets themselves sit on both sides and would hide it)
far = core & (ss.blur((facet != 1).astype(float), 6) < 1e-3)
def fall(img):
    L = ss.lstar(ss.to_lin(img[..., :3]))
    return L[far & (xx < 40)].mean() - L[far & (xx > 80)].mean()
f_in, f_out = fall(REN), fall(out)
case("the large-scale form is kept (the fall of light within 80-120%)",
     f_in > 2.0 and 0.8 * f_in < f_out < 1.2 * f_in, f"{f_out:+.1f} vs {f_in:+.1f} L*")

# 6. tone alone moves only skin, and in the asked direction
out_t, _ = ss.apply(REN, ALB, skin, 0.0, brightness=1.15, warmth=0.05)
case("tone alone: nothing off the skin moves", np.array_equal(out_t[off], REN[off]))
d = out_t[core].astype(int) - REN[core].astype(int)
case("tone alone: brighter, red up more than blue", d[:, 0].mean() > d[:, 2].mean() > 0,
     f"R {d[:, 0].mean():+.1f} G {d[:, 1].mean():+.1f} B {d[:, 2].mean():+.1f}")

#    ...and it fades in at the skin's edge instead of stepping there
rim = skin & ~ss.erode(skin, 2)
d_rim = (out_t[rim].astype(int) - REN[rim].astype(int))[:, 0].mean()
case("tone alone: fades in at the skin's edge (rim moves under half the core)",
     d_rim < 0.5 * d[:, 0].mean(), f"rim R {d_rim:+.1f} vs core {d[:, 0].mean():+.1f}")

# 7. only SKIN light is averaged: a hair shadow around the face is not pulled in
dark = REN.copy()
dark[..., :3][off] = ss.to_srgb8(lin_a[off] * 0.3)
out_d, _ = ss.apply(dark, ALB, skin, 5.0)
band = ss.erode(skin, 3) & ~ss.erode(skin, 9) & (ss.blur((facet != 1).astype(float), 6) < 1e-3)
dL = (ss.lstar(ss.to_lin(out_d[..., :3])) - ss.lstar(ss.to_lin(dark[..., :3])))[band].mean()
case("a dark hair shadow beside the skin is not averaged into it (edge band within 1 L*)",
     abs(dL) < 1.0, f"{dL:+.2f} L*")

# 8. a transparent render pixel is never touched even if the mask says skin
R2 = REN.copy()
R2[60, 60, 3] = 0
out2, _ = ss.apply(R2, ALB, skin, 5.0)
case("a transparent pixel is left alone", np.array_equal(out2[60, 60], R2[60, 60]))

print("all cases passed" if failures == 0 else f"{failures} case(s) FAILED")
sys.exit(1 if failures else 0)
