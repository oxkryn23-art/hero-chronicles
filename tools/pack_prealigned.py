#!/usr/bin/env python3
"""
Pack PRE-ALIGNED frame folders into grid spritesheets — NO crop, NO align.

The counterpart to make_spritesheets.py for renders that ship already aligned
(the character sits at the SAME position in every frame, and the author's
placement constants — charFrac / feet — are expressed as FRACTIONS OF THE FULL
FRAME). Cropping would silently invalidate those fractions, so this tool only
ever does a UNIFORM resize (fractions are scale-invariant) and a grid paste.

Expected input layout (note: anim/view — the INVERSE of make_spritesheets.py's
variant/anim):

    <src>/<animation>/<back|front>/f_0000.png ...

Usage:
    python tools/pack_prealigned.py "path/to/sprites/frost_mage" \
        --name aqua03 --scale 0.35

Output: web/public/sprites/<name>_<view>_<anim>.png  (variant-anim naming,
the same scheme heroAnims.ts already reads), 11-column grids by default.

Requires: Pillow  (pip install pillow)
"""

from __future__ import annotations

import argparse
import math
import re
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # pragma: no cover - environment guard
    sys.exit("Pillow is required:  pip install pillow")

# Folder names normalised to the game's own AnimName vocabulary.
ANIM_ALIASES = {
    "idle": "idle",
    "cast_01": "cast",
    "cast": "cast",
    # Blender's own duplicate-action suffixes — the designer's exports name the
    # extra spell takes cast_01.001 / .002 / .003 (they came in that way for
    # both aqua 0.3's spell delivery and aqua 0.4's full one). Without these
    # the regex fallback would turn them into "cast01001" etc.
    "cast_01.001": "spell1",
    "cast_01.002": "spell2",
    "cast_01.003": "spell3",
    "attack_01": "attack",
    "attack": "attack",
    "hit": "hit",
    "dead": "dead",
    "die": "dead",
}
VIEWS = ("back", "front")


def norm_anim(name: str) -> str | None:
    key = name.strip().lower()
    if key in ANIM_ALIASES:
        return ANIM_ALIASES[key]
    return re.sub(r"[^a-z0-9]+", "", key) or None


def measure_frame(path: Path):
    """(char height fraction, feet fraction) of one frame — a sanity check
    against the author's own constants, never used to modify anything."""
    with Image.open(path) as im:
        im = im.convert("RGBA")
        w, h = im.size
        bb = im.getchannel("A").getbbox()
    if not bb:
        return None
    return (bb[3] - bb[1]) / h, bb[3] / h, (w, h)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src", type=Path, help="folder holding <anim>/<back|front>/*.png")
    ap.add_argument("--name", required=True, help="character id prefix (e.g. aqua03)")
    ap.add_argument("--out", type=Path, default=Path("web/public/sprites"))
    ap.add_argument("--scale", type=float, default=0.35,
                    help="uniform frame scale (default 0.35 — 1024px source -> 358px frame; "
                         "fractions like charFrac/feet survive any uniform scale)")
    ap.add_argument("--cols", type=int, default=11, help="grid columns (default 11)")
    args = ap.parse_args()

    if not args.src.is_dir():
        sys.exit(f"source folder not found: {args.src}")

    args.out.mkdir(parents=True, exist_ok=True)
    print(f"scanning {args.src} ...")

    results = []
    for anim_dir in sorted(p for p in args.src.iterdir() if p.is_dir()):
        anim = norm_anim(anim_dir.name)
        if not anim:
            print(f"  ! skipping unrecognised folder {anim_dir.name}")
            continue
        for view in VIEWS:
            vdir = anim_dir / view
            if not vdir.is_dir():
                print(f"  ~ {anim}: no {view}/ folder")
                continue
            frames = sorted(vdir.glob("*.png"))
            if not frames:
                print(f"  ! {anim}/{view}: no PNGs")
                continue

            with Image.open(frames[0]) as im0:
                src_w, src_h = im0.size
            fw = max(1, round(src_w * args.scale))
            fh = max(1, round(src_h * args.scale))
            n = len(frames)
            cols = min(args.cols, n)
            rows = math.ceil(n / cols)
            sheet = Image.new("RGBA", (cols * fw, rows * fh), (0, 0, 0, 0))

            for i, f in enumerate(frames):
                with Image.open(f) as im:
                    tile = im.convert("RGBA")
                    if tile.size != (src_w, src_h):
                        sys.exit(f"frame size mismatch in {f} ({tile.size} vs {(src_w, src_h)})")
                    if (fw, fh) != (src_w, src_h):
                        tile = tile.resize((fw, fh), Image.LANCZOS)
                sheet.paste(tile, ((i % cols) * fw, (i // cols) * fh))

            filename = f"{args.name}_{view}_{anim}.png"
            sheet.save(args.out / filename)
            m = measure_frame(frames[0])
            results.append({
                "file": filename, "anim": anim, "view": view, "frames": n,
                "fw": fw, "fh": fh, "cols": cols, "rows": rows,
                "sheet": (sheet.width, sheet.height),
                "measured": m,
            })
            sheet.close()

    print()
    print("=" * 76)
    hdr = f"{'file':28} {'frames':>6} {'frame':>9} {'grid':>7} {'sheet px':>11}  measured char/feet (frame 0)"
    print(hdr)
    print("-" * len(hdr))
    for r in results:
        meas = f"{r['measured'][0]:.4f} / {r['measured'][1]:.4f}" if r["measured"] else "n/a"
        flag = "  <-- over 4096" if max(r["sheet"]) > 4096 else ""
        print(f"{r['file']:28} {r['frames']:>6} {r['fw']}x{r['fh']:>4} "
              f"{r['cols']}x{r['rows']:>2} {r['sheet'][0]}x{r['sheet'][1]:>5}  {meas}{flag}")
    print()
    print("heroAnims.ts: feet/charFrac come from the AUTHOR'S constants (they are")
    print("fractions of the frame, preserved by the uniform scale) — the measured")
    print("column above is only a sanity check against them.")


if __name__ == "__main__":
    main()
