"""Solve the exact `frame_fill` a character needs, from ONE render.

WHY: `measure_fit` (sprite_cam_v6's `check_fit`) answers a different question
than the one that decides whether a frame clips. It reports the size of the
character's silhouette WITHOUT the per-frame grounding correction the real
render applies, so for a take that TRAVELS it over-reports badly. But the
reverse also happens, and that one is not documented anywhere: a character can
clip while `measure_fit` reads comfortable, because what clips is not size alone, it is size PLUS where the frame is aimed.

The camera aims at a fixed `_aim_z() = REF_HEIGHT * 0.5` and its ortho scale
is `REF_HEIGHT / FRAME_FILL`, so a standing character's feet sit at frame
fraction `0.5 + FILL/2` — 78% down the frame at fill 0.6. That leaves ~22% of
the frame unused BELOW the feet while an overhead weapon swing runs off the
TOP. Lowering the fill shrinks the character (helping the top) but also moves
the feet up (helping again) — both linear, hence solvable rather than guessed:

    v(F) = 0.5 - proj * F / REF_HEIGHT

for any world point, where `proj` is that point's own projected offset from
the aim point and is F-independent (the ortho scale is the only term the fill
touches; cam rotation and aim are not). The per-frame grounding correction
pins each frame's anchor to the REFERENCE frame's normalized (u,v), and that
reference is itself measured at the same fill, so the same linearity carries
through the correction. Therefore, from one render at F0:

    v_edge(F) = 0.5 - (0.5 - v_edge(F0)) * F / F0

and the largest fill that keeps every edge inside a margin `m` is

    F_max = (0.5 - m) * F0 / max_over_frames_and_edges |v_edge(F0) - 0.5|

USAGE — the two-render method (deterministic, no trial and error):

  1. render at a deliberately SAFE-LOW fill (0.40-0.45), so nothing clips and
     every edge is measurable,
  2. python tools/blender/solve_fill.py <render_out> <fill_used> [--margin M]
  3. put the reported fill in the config, render once more, and confirm with
     check_clipping.py.

A CLIPPED frame in the input makes the answer a LOWER BOUND, not an answer —
its true edge is off-canvas and unmeasurable — so the script says so loudly
rather than reporting a number that looks precise. Re-run step 1 lower.
"""
import sys
from pathlib import Path

try:
    import numpy as np
    from PIL import Image
except ImportError:
    sys.exit("needs Pillow + numpy:  pip install pillow numpy")

ALPHA_MIN = 8
DEFAULT_MARGIN = 0.04  # keep 4% of the frame clear on every side


def worst_offset(root: Path):
    """max |v-0.5| over every edge of every frame, and whether any clipped."""
    worst, where, clipped = 0.0, None, []
    for view in sorted(p for p in root.iterdir() if p.is_dir()):
        for anim in sorted(p for p in view.iterdir() if p.is_dir()):
            a_worst, a_where = 0.0, None
            for f in sorted(anim.glob("*.png")):
                a = np.array(Image.open(f).convert("RGBA").getchannel("A"))
                ys, xs = np.where(a > ALPHA_MIN)
                if len(xs) == 0:
                    continue
                H, W = a.shape
                if ys.min() == 0 or ys.max() == H - 1 or xs.min() == 0 or xs.max() == W - 1:
                    clipped.append(f"{view.name}/{anim.name}/{f.name}")
                for off in ((ys.min() + 0.5) / H, (ys.max() + 0.5) / H,
                            (xs.min() + 0.5) / W, (xs.max() + 0.5) / W):
                    d = abs(off - 0.5)
                    if d > a_worst:
                        a_worst, a_where = d, f.name
            if a_where:
                print(f"  {view.name}/{anim.name:<12} worst |v-0.5| = {a_worst:.4f}  ({a_where})")
                if a_worst > worst:
                    worst, where = a_worst, f"{view.name}/{anim.name}/{a_where}"
    return worst, where, clipped


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__.strip().splitlines()[0] + "\n\n"
                 "usage: solve_fill.py <render_out_dir> <fill_used> [--margin 0.04]")
    root, f0 = Path(sys.argv[1]), float(sys.argv[2])
    margin = DEFAULT_MARGIN
    if "--margin" in sys.argv:
        margin = float(sys.argv[sys.argv.index("--margin") + 1])

    print(f"=== per-animation worst edge offset (rendered at fill {f0}) ===")
    worst, where, clipped = worst_offset(root)
    if worst == 0.0:
        sys.exit("no frames found")

    f_max = (0.5 - margin) * f0 / worst
    print(f"\nworst edge overall: |v-0.5| = {worst:.4f}   ({where})")
    print(f"margin: {margin:.3f} of the frame on every side")
    print(f"\nmax safe frame_fill = {f_max:.3f}")
    if clipped:
        print(f"\n!! {len(clipped)} CLIPPED frame(s) in this render — first "
              f"{clipped[0]}.\n   Their true edge is off-canvas, so the number "
              f"above is an UPPER bound that is\n   itself too high. Re-render "
              f"lower (try {f_max * 0.8:.2f}) and run this again.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
