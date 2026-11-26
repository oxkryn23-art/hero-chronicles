"""Did anything actually render off the edge of the canvas?

`measure_fit` (sprite_cam_v6's `check_fit`) reports occupancy WITHOUT the
grounding correction that the real render applies per frame, so for a take
where the character TRAVELS it over-reports -- sometimes wildly (Lena's `dead` measured 179.9%, and 0 of 210 rendered frames were
actually clipped). The answer to that is a test render rather than
by lowering `frame_fill`, because a needlessly low fill throws away source
pixels before the LANCZOS downscale.

This is the "and then look" half of that rule, done by measurement instead of
by eye: a frame is clipped when a non-transparent pixel sits on the outermost
row or column, i.e. the silhouette was cut off by the canvas rather than
ending inside it.

Usage:
  python tools/blender/check_clipping.py <render_out_dir> [--quiet]

Prints one line per animation per view, and a non-zero exit if anything is
clipped, so it can gate a pack step.
"""
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("needs Pillow:  pip install pillow")

ALPHA_MIN = 8  # ignore near-transparent antialiasing dust


def clipped_edges(path: Path):
    """Which edges of this frame have real content sitting on them."""
    im = Image.open(path).convert("RGBA")
    a = im.getchannel("A")
    w, h = im.size
    px = a.load()
    hits = []
    if any(px[x, 0] > ALPHA_MIN for x in range(w)):
        hits.append("top")
    if any(px[x, h - 1] > ALPHA_MIN for x in range(w)):
        hits.append("bottom")
    if any(px[0, y] > ALPHA_MIN for y in range(h)):
        hits.append("left")
    if any(px[w - 1, y] > ALPHA_MIN for y in range(h)):
        hits.append("right")
    return hits


def main():
    root = Path(sys.argv[1])
    quiet = "--quiet" in sys.argv
    if not root.is_dir():
        sys.exit(f"not a directory: {root}")

    bad = 0
    for view in sorted(p for p in root.iterdir() if p.is_dir()):
        for anim in sorted(p for p in view.iterdir() if p.is_dir()):
            frames = sorted(anim.glob("*.png"))
            if not frames:
                continue
            offenders = []
            for f in frames:
                hits = clipped_edges(f)
                if hits:
                    offenders.append((f.name, hits))
            if offenders:
                bad += len(offenders)
                first = offenders[0]
                print(
                    f"  CLIPPED  {view.name}/{anim.name:<12} "
                    f"{len(offenders)}/{len(frames)} frames, first {first[0]} ({','.join(first[1])})"
                )
            elif not quiet:
                print(f"  ok       {view.name}/{anim.name:<12} {len(frames)} frames")

    print(f"\n{'CLIPPED FRAMES: ' + str(bad) if bad else 'No clipped frames.'}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
