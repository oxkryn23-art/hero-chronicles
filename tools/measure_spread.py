"""Ground-line and horizontal spread across a character's animations.

The packer anchors HORIZONTALLY across
animations but deliberately not vertically, because stance depth is animation
content — so each take's frame 0 lands wherever its own pose puts it, and if
those disagree enough the character visibly steps up or down when the
animation switches. The rule quotes ~5% of the frame height as the point where
that becomes noticeable.

This measures it, so the number in that rule is reproducible rather than
remembered. It reads the PACKED sheets, not the raw render, because that is
what the game actually plays.

PER VIEW, and that matters: a 2-view character has two numbers and the worse
one is the one you would see. Measuring the two views together instead reports
the difference BETWEEN the views — which is not a defect, they are different
silhouettes — and the mistake is not academic: rule 6f's own table recorded
memfis at 3.7% (its back view) while its front view is 10.87%.

`dead` is reported both ways. The packer skips it when anchoring (falling
sideways is the intent, not drift), so a big number that is only dead is
usually fine.

Usage:
  python tools/measure_spread.py               # every packed character
  python tools/measure_spread.py hanca longbo  # just these
"""
import sys, json
from pathlib import Path

try:
    import numpy as np
    from PIL import Image
except ImportError:
    sys.exit("needs Pillow + numpy:  pip install pillow numpy")

PACKED = Path("web/public/sprites/packed")
ALPHA_MIN = 8
FLAG_PCT = 5.0  # rule 6f's own "can be visible" mark

# Animation names that themselves contain an underscore, so a naive
# rsplit("_", 1) on "<view>_<anim>" tears them in half and invents a view.
# ("back_spell1_crit" -> view "back_spell1", anim "crit"), which is how this
# first came out. Match these before falling back to the split.
_UNDERSCORE_ANIMS = ("spell1_crit", "spell3_crit")


def _split_view_anim(rest: str):
    for a in _UNDERSCORE_ANIMS:
        if rest.endswith("_" + a):
            return rest[: -len(a) - 1], a
    return rest.rsplit("_", 1)


def frame0_bottom(path: Path, fw: int, fh: int):
    """Bottom edge of frame 0's silhouette, and the frame height."""
    a = np.array(Image.open(path).convert("RGBA").getchannel("A"))[0:fh, 0:fw]
    ys, xs = np.where(a > ALPHA_MIN)
    if len(xs) == 0:
        return None
    return int(ys.max())


def spread_for(char: str, manifest: dict):
    per_view: dict[str, dict[str, int]] = {}
    heights: dict[str, int] = {}
    for key, v in manifest.items():
        if key.startswith("_") or not key.startswith(char + "_"):
            continue
        view, anim = _split_view_anim(key[len(char) + 1:])
        bot = frame0_bottom(PACKED / f"{key}.png", v["frameWidth"], v["frameHeight"])
        if bot is None:
            continue
        per_view.setdefault(view, {})[anim] = bot
        heights[view] = v["frameHeight"]
    out = {}
    for view, anims in per_view.items():
        fh = heights[view]
        allv = list(anims.values())
        nodead = [b for a, b in anims.items() if a != "dead"]
        lo_a, hi_a = min(allv), max(allv)
        # Name BOTH ends, not "the worst one": the spread is a gap between two
        # animations and either can be the odd one out, so reporting a single
        # name picks a side arbitrarily (hanca's gap is spell2 sitting high
        # against hit, and a midpoint-distance rule names hit).
        highest = min(anims, key=lambda a: anims[a])  # smallest y = highest up
        lowest = max(anims, key=lambda a: anims[a])
        out[view] = (100 * (hi_a - lo_a) / fh,
                     100 * (max(nodead) - min(nodead)) / fh if nodead else 0.0,
                     f"{highest} highest / {lowest} lowest")
    return out


def main():
    manifest = json.loads((PACKED / "manifest.json").read_text(encoding="utf-8"))
    chars = sys.argv[1:] or sorted(
        k[len("_meta_"):] for k in manifest if k.startswith("_meta_")
    )
    print(f"{'character':<14}{'view':<8}{'all':>9}{'no dead':>10}   ends of the gap")
    for char in chars:
        res = spread_for(char, manifest)
        if not res:
            print(f"{char:<14}(no packed sheets)")
            continue
        for view, (a, n, worst) in sorted(res.items()):
            flag = "  <-- over rule 6f's ~5%" if a > FLAG_PCT else ""
            print(f"{char:<14}{view:<8}{a:>8.2f}%{n:>9.2f}%   {worst}{flag}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
