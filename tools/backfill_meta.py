"""ONE-OFF backfill of `_meta_<char>` into packed/manifest.json.

repack_sheets.py writes `_meta_<char>` itself from now on (see its own
process_character), but the 6 characters already on disk were packed before
that existed. Rather than burn ~10 minutes re-rendering them just to obtain
values that are fully recoverable from what already shipped, this derives the
same block from the packed sheets + the existing manifest:

  cropBox / scale / resize / charHeightPx / feetRatio  -> already per-entry in
      the manifest (identical across every entry of one character, asserted).
  anchorReference / idleCentroids -> MEASURED off the packed idle sheet's own
      frame 0, using the same band_centroid() the packer anchors with. Post
      anchor, idle sits ON its reference by construction, so measuring it back
      recovers the reference exactly (verified: flena's 4 views come back
      within 0.5px of the 152.06 the packer logged).

Safe to re-run: it only ever rewrites the `_meta_*` keys.

    python tools/backfill_meta.py [--dry-run]
"""
from __future__ import annotations
import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from repack_sheets import (  # noqa: E402  (path set above)
    OUT_DIR, CHARACTERS, HERO_TARGET_PX, FRAME_TARGETS, FRAME_TARGET_OVERRIDES,
    ANCHOR_CLIP_PX, ANCHOR_BAND_FRAC, ANCHOR_SKIP_ANIMS, band_centroid,
)


def split_key(k: str):
    p = k.split("_")
    ch, vw, an = p[0], p[1], "_".join(p[2:])
    for b in ("spell1", "spell2", "spell3"):
        if an.startswith(b):
            return ch, vw, b
    return ch, vw, an


def idle_frame0_centroid(key: str, m: dict) -> float | None:
    a = np.asarray(Image.open(OUT_DIR / f"{key}.png").convert("RGBA"))
    return band_centroid(a[:m["frameHeight"], :m["frameWidth"], 3])


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    man_path = OUT_DIR / "manifest.json"
    manifest = json.loads(man_path.read_text())

    for char, cfg in CHARACTERS.items():
        entries = {k: v for k, v in manifest.items()
                   if not k.startswith("_meta_") and split_key(k)[0] == char}
        if not entries:
            print(f"  ! {char}: no packed entries, skipped")
            continue

        # these must be identical across every entry of one character — that
        # invariant IS the "one shared crop box / one scale" rule, so assert
        # it rather than silently taking the first value.
        for field in ("cropBox", "scale", "charHeightPx", "resized"):
            vals = {json.dumps(v[field]) for v in entries.values()}
            if len(vals) != 1:
                raise SystemExit(f"STOP: {char} has {len(vals)} different `{field}` values "
                                 f"across its sheets ({vals}) — the shared-geometry invariant "
                                 f"is broken, refusing to write a _meta that claims otherwise.")
        any_entry = next(iter(entries.values()))

        views = list(cfg["views"].keys())
        directional = len(views) > 2

        idle_cent, feet = {}, {}
        for v in views:
            k = f"{char}_{v}_idle"
            if k not in entries:
                continue
            c = idle_frame0_centroid(k, entries[k])
            if c is not None:
                idle_cent[v] = round(c, 4)
            feet[v] = round(entries[k]["feetRatio"], 4)

        if not idle_cent:
            raise SystemExit(f"STOP: {char} has no measurable idle — cannot recover an anchor reference.")

        spread = round(max(idle_cent.values()) - min(idle_cent.values()), 4)
        if directional and spread > 3.0:
            raise SystemExit(f"STOP: {char} is directional but its idle centroids spread {spread:.2f}px "
                             f"across views ({idle_cent}) — that character was NOT packed with a shared "
                             f"anchor reference, so back-filling one would be a lie. Re-pack it.")

        targets = dict(FRAME_TARGETS)
        targets.update(FRAME_TARGET_OVERRIDES.get(char, {}))

        meta = {
            "anchorReference": (round(float(np.median(list(idle_cent.values()))), 4)
                                if directional else dict(idle_cent)),
            "anchorMode": "median_across_views" if directional else "per_view",
            "anchorClipPx": ANCHOR_CLIP_PX,
            "anchorBandFrac": ANCHOR_BAND_FRAC,
            "anchorSkipAnims": sorted(ANCHOR_SKIP_ANIMS),
            "idleCentroids": idle_cent,
            "idleCentroidSpread": spread,
            # see repack_sheets.py's own originX comment — same metric, same
            # derivation, kept in step so a re-run produces the packer's shape
            "originX": {v: round(c / entries[f"{char}_{v}_idle"]["frameWidth"], 5)
                        for v, c in idle_cent.items()},
            "cropBox": any_entry["cropBox"],
            "scale": any_entry["scale"],
            "resize": any_entry["resized"],
            "charHeightPx": any_entry["charHeightPx"],
            "feetRatio": feet if len(feet) > 1 else round(next(iter(feet.values())), 4),
            "directional": directional,
            "views": views,
            "frameTargets": targets,
            "backfilled": True,
        }
        manifest[f"_meta_{char}"] = meta
        print(f"  {char:<13} anchor={meta['anchorReference']} ({meta['anchorMode']}) "
              f"spread={spread}px scale={meta['scale']:.4f} views={views}")

    if args.dry_run:
        print("\n--dry-run: manifest NOT written")
        return 0
    man_path.write_text(json.dumps(manifest, indent=2))
    n = sum(1 for k in manifest if k.startswith("_meta_"))
    print(f"\nmanifest written: {n} _meta_* blocks, {len(manifest) - n} sheet entries")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
