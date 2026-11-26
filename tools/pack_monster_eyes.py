"""pack_monster_eyes.py - put a monster's GLOWING EYES into its packed battle
sheets without moving anything else, and give every sheet the mask that keeps
the eyes out of the battle recolour.

    python tools/pack_monster_eyes.py <id> --orig <render_out> --eyes <eye render_out>
    python tools/pack_monster_eyes.py <id> --mask-only        # eyes already in the render
    python tools/pack_monster_eyes.py <id> --check            # what a test would say

The eye config is tools/blender/configs/eyes/<id>.json: the spheres / texture glow tools/blender/add_monster_eyes.py
puts into a COPY of the .blend, and the `gate` that finds the glow on a sheet.

WHY NOT A REPACK. A full repack does not reproduce the shipped sheets (it drops
--fix-idle-sway corrections, and a replaced idle is built from another take),
and --replace-anim re-derives the idle's sway. So the transform is SOLVED
instead, per sheet, from the ORIGINAL raw frames: the packer's own frame pick,
the build's idle sway roll (repack_sheets.sway_shift_for_idle), the stored crop
box and scale, and for each packed frame the integer shift that reproduces
today's frame BYTE FOR BYTE. A frame no shift reproduces is a STOP. The very
same numbers are then applied to the eye render's frames - nothing is measured
off them - so the geometry cannot move: the alpha channel of every new sheet
must hash to what it hashed to before (`alpha_before`, written into the eye
config the first time, from the sheets as they were), or nothing is written.

THE MASK. Red (the shader's `skin`, never recoloured) where a pixel is in the
gate's hue window, saturated, bright and opaque - monster_glow_mask.py's recipe
for the head avatars - restricted to within 3 px of where the eye render
differs from today's sheet (so a part of the body that shares the hue is never
kept), grown by one pixel. Green and blue 0: no step paint, so every other
pixel is drawn exactly as with no mask at all (rampStepOf(0) is the last step).
A sheet that already ships a mask keeps it and gets the eyes MERGED into its
red. With --mask-only there is no eye render to compare, so the gate alone
decides - use it only where the gate was checked on every frame to find
nothing but the eyes (the deathknight's blue, 2026-10-09).

Writes the sheets and `<sheet>_mask.png` into web/public/sprites/packed, the
`mask` field on each manifest entry, and stamps sha / maskSha / _version
through repack_sheets.write_manifest - the one place the manifest is written.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "tools"))
from repack_sheets import sway_shift_for_idle, write_manifest  # noqa: E402

PACKED = REPO / "web" / "public" / "sprites" / "packed"
EYES_DIR = REPO / "tools" / "blender" / "configs" / "eyes"
ANIMS = ("idle", "hit", "dead", "spell1", "spell2", "spell3")


def alpha_sha(rgba: np.ndarray) -> str:
    """The alpha channel's fingerprint - what the eyes may never change."""
    return hashlib.sha256(np.ascontiguousarray(rgba[..., 3]).tobytes()).hexdigest()[:16]


def gate(rgba: np.ndarray, g: dict) -> np.ndarray:
    """The glow's pixels: in the hue window, saturated, bright and opaque. A WHITE
    glow has no hue (the banshee's, 2026-10-09): `hue: null` drops the hue test,
    and `sat_max` keeps only pixels at most that saturated - near-white. The zone
    in main() is what keeps her pale skin out: only pixels the eye render changed."""
    rgb = rgba[..., :3].astype(float) / 255
    a = rgba[..., 3].astype(float) / 255
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    s = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
    r, gg, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    sf = np.maximum(d, 1e-6)
    h = np.where(mx == r, ((gg - b) / sf) % 6, np.where(mx == gg, (b - r) / sf + 2, (r - gg) / sf + 4)) * 60
    sat_ok = (s >= g["sat"]) & (s <= g.get("sat_max", 1.0))
    if g["hue"] is None:
        return sat_ok & (mx >= g["val"]) & (a > 0.5)
    lo, hi = g["hue"]
    inh = (h >= lo) & (h <= hi) if lo <= hi else (h >= lo) | (h <= hi)
    return inh & (d > 0) & sat_ok & (mx >= g["val"]) & (a > 0.5)


def pick(n_frames: int, n_src: int) -> list[int]:
    return [round(i * n_src / n_frames) % n_src for i in range(n_frames)] if n_src > n_frames else list(range(n_src))


def crop(path: Path, e: dict) -> Image.Image:
    cl, ct, cr, cb = e["cropBox"]
    return Image.open(path).convert("RGBA").crop((cl, ct, cr, cb))


def packed_frame(path: Path, e: dict, roll: int) -> np.ndarray:
    cl, ct, cr, cb = e["cropBox"]
    f = crop(path, e)
    if roll:
        f = Image.fromarray(np.roll(np.array(f), int(roll), axis=1), "RGBA")
    if e.get("resized", True):
        f = f.resize((int(round((cr - cl) * e["scale"])), int(round((cb - ct) * e["scale"]))), Image.LANCZOS)
    return np.array(f)


def shifted(a: np.ndarray, dx: int, dy: int) -> np.ndarray:
    o = np.zeros_like(a)
    h, w = a.shape[:2]
    ys, yd = (slice(0, h - dy), slice(dy, h)) if dy >= 0 else (slice(-dy, h), slice(0, h + dy))
    xs, xd = (slice(0, w - dx), slice(dx, w)) if dx >= 0 else (slice(-dx, w), slice(0, w + dx))
    o[yd, xd] = a[ys, xs]
    return o


def cell(sheet: np.ndarray, e: dict, i: int) -> np.ndarray:
    r, c = divmod(i, e["cols"])
    fw, fh = e["frameWidth"], e["frameHeight"]
    return sheet[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw]


def solve(e: dict, files: list[Path], ship: np.ndarray, is_idle: bool, search: int = 40):
    """Per frame: (raw index, sway roll, dx, dy) that reproduce `ship` byte for byte."""
    idx = pick(e["frames"], len(files))
    rolls = [0] * len(idx)
    if is_idle and not e.get("replacedAnimation"):
        _r, _s, applied, _t, _c = sway_shift_for_idle([np.array(crop(files[k], e))[:, :, 3] for k in idx])
        rolls = [int(v) for v in applied]
    out = []
    for i in range(e["frames"]):
        a, s = packed_frame(files[idx[i]], e, rolls[i]), cell(ship, e, i)
        dx0 = e["anchorShift"]
        found = (dx0, 0) if np.array_equal(shifted(a, dx0, 0), s) else None
        for dy in range(-search, search + 1):
            if found:
                break
            for dx in range(dx0 - search, dx0 + search + 1):
                if np.array_equal(shifted(a, dx, dy), s):
                    found = (dx, dy)
                    break
        if found is None:
            raise SystemExit(f"STOP: frame {i} (raw {idx[i]}) of this sheet is reproduced by no shift - "
                             f"its transform is not known, so the eyes cannot be placed on it")
        out.append((idx[i], rolls[i], *found))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("id")
    ap.add_argument("--orig", help="the render_out today's sheets were packed from")
    ap.add_argument("--eyes", help="the render_out of the .blend copy with eyes, same config, same job order")
    ap.add_argument("--mask-only", action="store_true", help="the eyes are in the render already: masks only")
    ap.add_argument("--check", action="store_true", help="report only, write nothing")
    a = ap.parse_args()
    cfg_path = EYES_DIR / f"{a.id}.json"
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    g = cfg["gate"]
    man_path = PACKED / "manifest.json"
    man = json.loads(man_path.read_text())
    keys = [f"{a.id}_front_{an}" for an in ANIMS if f"{a.id}_front_{an}" in man]
    before = cfg.setdefault("alpha_before", {})
    if a.check:
        bad = 0
        for k in keys:
            sheet = np.array(Image.open(PACKED / f"{k}.png").convert("RGBA"))
            ok = before.get(k) == alpha_sha(sheet) and bool(man[k].get("mask"))
            bad += not ok
            print(f"{k}: alpha {'unchanged' if before.get(k) == alpha_sha(sheet) else 'CHANGED'}, mask {man[k].get('mask')}")
        return 1 if bad else 0
    if not a.mask_only and not (a.orig and a.eyes):
        raise SystemExit("STOP: give --orig and --eyes, or --mask-only")
    for k in keys:
        e = man[k]
        ship = np.array(Image.open(PACKED / f"{k}.png").convert("RGBA"))
        # first run: the sheets as they were ARE the reference; later runs
        # compare against that, never against what is on disk now
        before.setdefault(k, alpha_sha(ship))
        if alpha_sha(ship) != before[k]:
            raise SystemExit(f"STOP: {k}'s alpha on disk is not the recorded alpha_before - "
                             f"the sheet was changed by something else since; resolve that first")
        if a.mask_only:
            sheet, zone = ship, np.ones(ship.shape[:2], bool)
        else:
            src = cfg.get("source_folders", {}).get(k.split("_front_")[1], k.split("_front_")[1])
            orig = sorted((Path(a.orig) / "front" / src).glob("f_*.png"))
            eyes = sorted((Path(a.eyes) / "front" / src).glob("f_*.png"))
            if len(orig) != e["srcFrames"] or len(eyes) != e["srcFrames"]:
                raise SystemExit(f"STOP: {k} was packed from {e['srcFrames']} frames; "
                                 f"{len(orig)} in --orig, {len(eyes)} in --eyes")
            plan = solve(e, orig, ship, k.endswith("_idle"))
            sheet = np.zeros_like(ship)
            for i, (ri, roll, dx, dy) in enumerate(plan):
                r, c = divmod(i, e["cols"])
                fw, fh = e["frameWidth"], e["frameHeight"]
                sheet[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw] = shifted(packed_frame(eyes[ri], e, roll), dx, dy)
            zone = ndimage.binary_dilation(np.abs(sheet.astype(int) - ship.astype(int)).max(-1) > 8, iterations=3)
        if alpha_sha(sheet) != before[k]:
            raise SystemExit(f"STOP: {k}: the eye sheet's alpha differs from the sheet's before the eyes - "
                             f"the render did not land where today's did (job order? config?). Nothing written.")
        red = np.asarray(Image.fromarray((gate(sheet, g) & zone).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(3)))
        mask = np.zeros(ship.shape[:2] + (3,), np.uint8)
        if e.get("mask"):
            old = np.array(Image.open(PACKED / e["mask"]).convert("RGB"))
            mask[:] = old
            mask[..., 0] = np.maximum(old[..., 0], red)
        else:
            mask[..., 0] = red
        if not a.mask_only:
            Image.fromarray(sheet).save(PACKED / f"{k}.png")
        name = e.get("mask") or f"{k}_mask.png"
        Image.fromarray(mask).save(PACKED / name)
        e["mask"] = name
        frames_with = sum(bool(cell(red[..., None], e, i).any()) for i in range(e["frames"]))
        print(f"{k}: geometry unchanged (alpha {before[k]}), eyes kept on {frames_with}/{e['frames']} frames")
    cfg_path.write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")
    version = write_manifest(man, man_path)
    print(f"manifest stamped, _version {version}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
