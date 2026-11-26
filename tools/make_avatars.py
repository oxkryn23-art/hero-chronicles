"""Generate the 2D battle art for a HERO_SHEETS character from its
already-packed idle spritesheet — the repeatable version of the one-off
process used for skeleton/deathknight (commit 417b1d0, no script was ever
saved). Reconstructed pixel-for-pixel from those two shipped images:

  - Pick the idle frame with the HIGHEST alpha coverage (idle sway is tiny —
    every frame is basically the same standing pose, this just avoids a
    frame caught mid-antialiasing-blend at a loop seam).
  - CHARACTER ART (408x612 RGBA PNG): trim that frame to its alpha bbox
    (+pad), then CONTAIN-fit into 408x612 (scale by whichever axis binds,
    centre both axes, transparent padding). Verified against the shipped
    skeleton/deathknight files: both fill 611/612 px of height and are
    horizontally centred to within a few px.

NO PORTRAITS AT ALL, since 2026-10-04. Every hero (2026-09-30) and every
monster (2026-10-03) is drawn by its own head avatar (render_avatar.py, baked
by tools/bake_variants), and the last portrait files were parked in
web/_legacy_prerepack/heroes/portraits/. This script used to cut a 1024 px
portrait around the widest shoulder row of the idle frame; that crop, its
shoulder-search heuristic and SHOULDER_SEARCH_OVERRIDE are gone, so a --all run
cannot put a portrait back. git history has them.

THE CHARACTER'S RECOLOUR MASK (2026-09-30), for a HERO: the same frame of the
packed `_mask.png` sheet, the same crop box, the same scale and offset - but
resized NEAREST, because its channels are codes (skin in red, the step in
green), and a filtered edge would invent steps that no part has. The pair is
made together or not at all: a mask cut against a character from an older
pack lands on the wrong pixels and colours the edges. NOTHING SHIPS IT today:
the summon platform and the Heroes panel recolour a full-body RENDER instead
(heroes/fronts/, render_avatar.py --full-body), and the re-cut characters it
was first made for were taken back. It stays so a sheet-cut pair can be made
again without re-deriving how.

USAGE
  python tools/make_avatars.py <char> --view <front|back|ne|nw|se|sw> [--preview]
  python tools/make_avatars.py --all           # every character in ROSTER, real files

Without --preview, files are written directly to web/public/heroes/characters/
<char>.png (and <char>_mask.png for a hero) — the caller is responsible for .bak'ing an existing
file first (this script does NOT do it, so a --preview run and a real run are
byte-identical code paths).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / "web/public/sprites/packed/manifest.json"
SHEET_DIR = ROOT / "web/public/sprites/packed"
CHAR_OUT = ROOT / "web/public/heroes/characters"

CHAR_W, CHAR_H = 408, 612
ALPHA_THRESHOLD = 10
TRIM_PAD = 4  # px of alpha-bbox padding before either crop, avoids clipping AA edges


# 11 of the 12 characters in the packed manifest + which idle VIEW to source
# the avatar from. (The count used to say "10"; it was stale — the manifest
# has held 12 for a while.) Hero-type (back+front) -> front (the
# avatar looks at the viewer); front-only monsters -> front (their only view);
# flena is `directional` (ne/nw/se/sw, no front) -> `sw`, chosen by
# rendering + LOOKING at all 4 (ne/se are profile-ish or back, sw is the one
# clean face+bow+ready-stance view).
#
# `knight` is the 12th and is deliberately NOT here (removed 2026-09-03).
# She still has packed sheets, so --all would have generated her avatar just
# fine — that is the problem: her art was deliberately retired (moved out of
# web/public/heroes/{portraits,characters}/ to web/_legacy_prerepack/ and
# dropped from heroArt.ts's ART_IDS when her HeroTemplate went in Phase 2), so
# a --all run would silently put it back. Add her here again only together
# with restoring her ART_IDS entry.
# The monsters: their character art is cut without a mask - they have no
# elemental variants for one to recolour. A hero gets its mask too (see the header).
MONSTER_IDS = {"witch", "deathknight", "skeleton", "zombie", "gargoyle", "gravedigger", "banshee", "bonegolem", "lich"}

ROSTER: dict[str, str] = {
    "flena": "sw",
    "memfis": "front",
    "lena": "front",
    "ryass": "front",
    "witch": "front",
    "deathknight": "front",
    "skeleton": "front",
    "zombie": "front",
    "gargoyle": "front",
    "grayet": "front",
    "dagerna": "front",
    "gravedigger": "front",
    "banshee": "front",
    "bonegolem": "front",
    "lich": "front",
    "hanca": "front",
    "longbo": "front",
    "mesna": "front",
    "mohan": "front",
    "feekin": "front",
}


def load_manifest() -> dict:
    return json.loads(MANIFEST.read_text(encoding="utf-8"))


def idle_frames(char: str, view: str, manifest: dict, suffix: str = "") -> list[Image.Image]:
    """The idle sheet's frames; `suffix="_mask"` reads the recolour mask sheet,
    which the packer lays out on the SAME grid as the colour sheet."""
    key = f"{char}_{view}_idle"
    if key not in manifest:
        raise SystemExit(f"no '{key}' entry in {MANIFEST} — is this character/view packed?")
    spec = manifest[key]
    fw, fh, cols, n = spec["frameWidth"], spec["frameHeight"], spec["cols"], spec["frames"]
    sheet_path = SHEET_DIR / f"{key}{suffix}.png"
    if not sheet_path.exists():
        raise SystemExit(f"sheet missing on disk: {sheet_path}")
    sheet = Image.open(sheet_path).convert("RGBA")
    frames = []
    for i in range(n):
        r, c = divmod(i, cols)
        frames.append(sheet.crop((c * fw, r * fh, c * fw + fw, r * fh + fh)))
    return frames


def alpha_coverage(frame: Image.Image) -> int:
    a = np.array(frame)[:, :, 3]
    return int((a > ALPHA_THRESHOLD).sum())


def pick_best_frame(frames: list[Image.Image]) -> tuple[Image.Image, int]:
    covs = [alpha_coverage(f) for f in frames]
    best_i = int(np.argmax(covs))
    return frames[best_i], best_i


def alpha_bbox(frame: Image.Image, pad: int = TRIM_PAD) -> tuple[int, int, int, int]:
    a = np.array(frame)[:, :, 3]
    ys, xs = np.where(a > ALPHA_THRESHOLD)
    if len(ys) == 0:
        raise SystemExit("frame has no alpha content at all — wrong sheet?")
    y0, y1 = max(0, ys.min() - pad), min(frame.height, ys.max() + 1 + pad)
    x0, x1 = max(0, xs.min() - pad), min(frame.width, xs.max() + 1 + pad)
    return (int(x0), int(y0), int(x1), int(y1))


def trim_to_alpha_bbox(frame: Image.Image, pad: int = TRIM_PAD) -> Image.Image:
    return frame.crop(alpha_bbox(frame, pad))


def fit_box(cw: int, ch: int) -> tuple[int, int, int, int]:
    """Contain-fit a cw x ch content into CHAR_W x CHAR_H: its size and offset."""
    scale = min(CHAR_W / cw, CHAR_H / ch)
    new_w, new_h = max(1, round(cw * scale)), max(1, round(ch * scale))
    return new_w, new_h, (CHAR_W - new_w) // 2, (CHAR_H - new_h) // 2


def make_character_art(content: Image.Image) -> Image.Image:
    """Contain-fit `content` (already trimmed) into CHAR_W x CHAR_H, transparent pad."""
    new_w, new_h, off_x, off_y = fit_box(*content.size)
    resized = content.resize((new_w, new_h), Image.LANCZOS)
    canvas = Image.new("RGBA", (CHAR_W, CHAR_H), (0, 0, 0, 0))
    canvas.paste(resized, (off_x, off_y), resized)
    return canvas


def make_character_mask(mask_content: Image.Image) -> Image.Image:
    """The mask's own crop through the SAME fit as make_character_art, NEAREST.
    RGB, black (step 6, not skin) wherever the character art is padding."""
    new_w, new_h, off_x, off_y = fit_box(*mask_content.size)
    resized = mask_content.convert("RGB").resize((new_w, new_h), Image.NEAREST)
    canvas = Image.new("RGB", (CHAR_W, CHAR_H), (0, 0, 0))
    canvas.paste(resized, (off_x, off_y))
    return canvas


def generate(char: str, view: str, manifest: dict) -> dict:
    frames = idle_frames(char, view, manifest)
    best, idx = pick_best_frame(frames)
    box = alpha_bbox(best)
    content = best.crop(box)
    char_art = make_character_art(content)
    mask = None
    if char not in MONSTER_IDS:
        masks = idle_frames(char, view, manifest, "_mask")
        if len(masks) != len(frames):
            raise SystemExit(f"{char}: mask sheet has {len(masks)} frames, colour sheet {len(frames)}")
        mask = make_character_mask(masks[idx].crop(box))
    return {
        "mask": mask,
        "box": box,
        "char": char,
        "view": view,
        "frame_index": idx,
        "frame_count": len(frames),
        "content_size": content.size,
        "character_art": char_art,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("char", nargs="?", help="character id (must be in ROSTER, or pass --view to override)")
    ap.add_argument("--view", help="override ROSTER's view for this one character")
    ap.add_argument("--all", action="store_true", help="generate every character in ROSTER")
    ap.add_argument("--preview", metavar="DIR", help="write PNG previews to DIR instead of the real web/public paths")
    args = ap.parse_args()

    if not args.all and not args.char:
        ap.error("pass a character id or --all")

    manifest = load_manifest()
    targets = list(ROSTER.items()) if args.all else [(args.char, args.view or ROSTER.get(args.char, "front"))]

    for char, view in targets:
        result = generate(char, view, manifest)
        print(
            f"{char:14s} view={view:5s} frame {result['frame_index']:>3d}/{result['frame_count']} "
            f"trimmed content={result['content_size'][0]}x{result['content_size'][1]}"
        )
        if args.preview:
            out = Path(args.preview)
            out.mkdir(parents=True, exist_ok=True)
            result["character_art"].save(out / f"{char}_character.png")
            if result["mask"] is not None:
                result["mask"].save(out / f"{char}_character_mask.png")
        else:
            CHAR_OUT.mkdir(parents=True, exist_ok=True)
            result["character_art"].save(CHAR_OUT / f"{char}.png")
            if result["mask"] is not None:
                result["mask"].save(CHAR_OUT / f"{char}_mask.png")


if __name__ == "__main__":
    main()
