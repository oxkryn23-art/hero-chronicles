#!/usr/bin/env python3
"""pack_masks_selftest.py - drive the REAL `repack_sheets.pack_masks` over a
synthetic mask render and print what came out, as JSON on stdout.

WHY THIS EXISTS. `pack_masks` is where a painted `elem_step` crosses from
Blender into a file the shader can sample, and it is the one step that once
threw the step away: it built an 8-bit greyscale sheet out of the red channel
alone, so green came back equal to red and every step read wrong. Nothing in
the repo would have noticed - the gate is vitest, the packer is Python, and
the only check on a mask sheet is on the sheets that already shipped.

So this builds its own input: a two-frame RGBA "render" with a silhouette, a
skin half and a painted step region, in a temp directory. No .blend, no render
tree, no shipped sheet - the fixture is reproducible on any machine and the
test can run in a clean checkout.

It deliberately computes NO expectation. It reports the input it built and the
channels that came back, and `tests/tools/packMasks.test.ts` does the
arithmetic independently, in another language. A driver that both built the
expectation and checked it would pass just as happily with the packer's own
bug copied into it.

    python tools/pack_masks_selftest.py --out <dir>
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent

# A hard, early failure with a readable reason beats an ImportError traceback
# arriving at a TypeScript test through a pipe.
try:
    import numpy as np
    from PIL import Image
except ImportError as exc:                                   # pragma: no cover
    sys.exit(f"SELFTEST: this driver needs numpy and Pillow ({exc}). "
             f"Install them for {sys.executable}:  "
             f"{sys.executable} -m pip install numpy Pillow")

sys.path.insert(0, str(HERE))
import repack_sheets as rs                              # noqa: E402 - the real thing

# The byte tools/blender/README.md 2c tells the developer to paint for step 1,
# and the byte web/src/lib/combat/elementRamp.ts reads back as step 1.
STEP_BYTE = 0x1A

CHAR = "packmaskselftest"
VIEW_OUT, VIEW_SRC = "front", "Front"
# "dead" on purpose: the fixture has no idle, so the cross-animation anchor has
# no reference to shift it by (it was also the one take ANCHOR_SKIP_ANIMS
# skipped, until 2026-10-04), and the idle sway roll only runs on "idle" - the
# packed pixels are the rendered ones and an assertion can be about the
# channel arithmetic alone.
ANIM = "dead"
FW, FH = 32, 24
N_FRAMES = 2


def _silhouette() -> np.ndarray:
    """Alpha, shared by the colour and the mask frame - the packer refuses a
    mask whose silhouette has drifted from the colour pass, and rightly so."""
    a = np.zeros((FH, FW), np.uint8)
    a[3:21, 4:28] = 255
    # One half-covered edge column, so the `* alpha // 255` the packer applies
    # to BOTH channels is actually exercised rather than multiplied by 1.
    a[3:21, 27] = 128
    return a


# The snap fixture's own bytes. Faint green is what a too-fine painted line
# arrives as after the downscale; the threshold sits between the two.
SNAP_THRESHOLD = 72
SNAP_FAINT = 90       # above it: must be rounded up to a whole step
SNAP_BELOW = 40       # below it: must be left exactly as it is
SNAP_HALF_BLUE = 100  # a pixel that is only part prop: must be left alone


def _snap_frames():
    """(colour, mask) for the SNAP case, with one region per outcome.

    Blue marks the prop. Three regions, chosen so that a snap which ignored
    either condition would be caught:

        A  blue 255, green 90  -> promoted to a full step, skin cleared
        B  blue 255, green 40  -> below the threshold, untouched
        C  blue 100, green 90  -> not mostly prop, untouched

    Region A also carries SKIN, because promoting a pixel without clearing its
    skin term would look right in the green channel and still draw nothing —
    the shader multiplies by `1 - skin`.
    """
    alpha = _silhouette()
    out = []
    for i in range(N_FRAMES):
        colour = np.zeros((FH, FW, 4), np.uint8)
        colour[..., 0] = np.linspace(20, 235, FW, dtype=np.uint8)[None, :]
        colour[..., 1] = 90 + 40 * i
        colour[..., 2] = 140
        colour[..., 3] = alpha

        mask = np.zeros((FH, FW, 4), np.uint8)
        drawn = alpha == 255          # full coverage only, so `* alpha // 255`
        A = np.zeros_like(drawn); A[5:9, 6:12] = True;  A &= drawn
        B = np.zeros_like(drawn); B[11:15, 6:12] = True; B &= drawn
        C = np.zeros_like(drawn); C[5:9, 16:22] = True;  C &= drawn
        mask[..., 0] = np.where(A, 200, 0)                      # skin on A
        mask[..., 1] = np.where(A | C, SNAP_FAINT, np.where(B, SNAP_BELOW, 0))
        mask[..., 2] = np.where(A | B, 255, np.where(C, SNAP_HALF_BLUE, 0))
        mask[..., 3] = alpha
        out.append((colour, mask))
    return out


def _frames():
    """(colour RGBA, mask RGBA) per frame.

    The mask's RED is `skin` (left half), its GREEN is `elem_step` painted on
    part of the NON-skin half - which is the case a greyscale sheet destroys
    and a same-value-in-all-channels sheet cannot distinguish. The painted
    region moves between the two frames so that packing frame 0 twice is a
    failure rather than a coincidence.
    """
    alpha = _silhouette()
    out = []
    for i in range(N_FRAMES):
        colour = np.zeros((FH, FW, 4), np.uint8)
        # A lightness gradient, so the window measurement inside pack_masks has
        # real pixels to look at instead of one flat tone.
        colour[..., 0] = np.linspace(20, 235, FW, dtype=np.uint8)[None, :]
        colour[..., 1] = 90 + 40 * i
        colour[..., 2] = 140
        colour[..., 3] = alpha

        mask = np.zeros((FH, FW, 4), np.uint8)
        drawn = alpha > 0
        skin = drawn.copy()
        skin[:, FW // 2:] = False
        mask[..., 0] = np.where(skin, 255, 0)
        step = drawn.copy()
        step[:, : FW // 2] = False
        step[: 12 + 3 * i, :] = False
        mask[..., 1] = np.where(step, STEP_BYTE, 0)
        mask[..., 3] = alpha
        out.append((colour, mask))
    return out


#: The four ways blue can appear in a mask frame. Only the first is the
#: mask_snap marker; the packer has to pack the other three without complaint,
#: because they are what three real render trees look like today.
MARKERS = {
    # mask_snap ran: blue says prop, red says not skin. No threshold resolved
    # for a synthetic character, so this one must STOP.
    "orphan": "blue 255 where skin is 0",
    # the OLD mask material emitted `skin` alone, so blue IS red - lena,
    # grayet and memfis still have trees like this
    "greyscale": "blue == red everywhere",
    # a mesh in mask_protect renders flat white
    "protected": "blue == red == 255 on the prop",
    # blue below SNAP_BLUE_MIN is half a pixel of prop at its own silhouette
    "faint": "blue 100, under SNAP_BLUE_MIN",
    # A REAL marker, on a prop so fine that the DOWNSCALE washes it out. The
    # check has to read the frames as RENDERED: mohan's pack was stopped on
    # 2026-09-23 by a marker that exists in no rendered frame of his and that
    # the LANCZOS pass invented on 27 of them, and the same resize can take a
    # real one away. Either way, asking the resized copy is asking the
    # resampler what the render painted.
    "diluted": "a real marker, one pixel wide, that a 2:1 downscale washes below SNAP_BLUE_MIN",
}

#: The `diluted` fixture renders at twice the packed size, because a fixture
#: that does not resize cannot say anything about what the resize does.
RESAMPLE_MODES = {"diluted"}


def _upscale2(a: np.ndarray) -> np.ndarray:
    """Nearest-neighbour x2, so the fixture can be rendered big and packed small
    without inventing any value that was not already in it."""
    return np.repeat(np.repeat(a, 2, axis=0), 2, axis=1)


def _marker_frames(mode: str):
    """Frames whose BLUE channel carries one of the four cases above.

    Green and red are the plain fixture's, so a failure here is about blue and
    about nothing else.
    """
    out = []
    for colour, mask in _frames():
        mask = mask.copy()
        alpha = mask[..., 3]
        drawn = alpha > 0
        if mode == "orphan":
            region = np.zeros_like(drawn); region[6:14, 18:28] = True; region &= drawn
            mask[..., 0] = np.where(region, 0, mask[..., 0])      # not skin
            mask[..., 2] = np.where(region, 255, 0)
        elif mode == "greyscale":
            mask[..., 2] = mask[..., 0]                            # blue IS red
        elif mode == "protected":
            region = np.zeros_like(drawn); region[6:14, 18:28] = True; region &= drawn
            mask[..., 0] = np.where(region, 255, mask[..., 0])     # flat white prop
            mask[..., 2] = np.where(region, 255, 0)
        elif mode == "faint":
            region = np.zeros_like(drawn); region[6:14, 18:28] = True; region &= drawn
            mask[..., 0] = np.where(region, 0, mask[..., 0])
            mask[..., 2] = np.where(region, 100, 0)
        elif mode == "diluted":
            colour, mask = _upscale2(colour), _upscale2(mask)
            # One column wide, on the non-skin half, fully drawn: blue 255 and
            # red 0 is the marker by every reading of it. At half the size it
            # is a quarter of a pixel and lands well under SNAP_BLUE_MIN, so a
            # check that reads the resized copy sees nothing at all.
            solid = mask[..., 3] == 255
            stripe = np.zeros_like(solid)
            stripe[8:40, 45] = True
            stripe &= solid
            mask[..., 2] = np.where(stripe, 255, 0)
            mask[..., 0] = np.where(stripe, 0, mask[..., 0])
        else:
            raise SystemExit(f"SELFTEST: no marker mode '{mode}'")
        out.append((colour, mask))
    return out


def build(out_dir: Path, snap: bool = False, marker: str = "") -> dict:
    render = out_dir / "render"
    colour_dir = render / VIEW_SRC / ANIM
    mask_dir = render / "_mask" / VIEW_SRC / ANIM
    packed = out_dir / "packed"
    for d in (colour_dir, mask_dir, packed):
        d.mkdir(parents=True, exist_ok=True)

    frames = _marker_frames(marker) if marker else (_snap_frames() if snap else _frames())
    for i, (colour, mask) in enumerate(frames):
        Image.fromarray(colour, "RGBA").save(colour_dir / f"f{i:03d}.png")
        Image.fromarray(mask, "RGBA").save(mask_dir / f"f{i:03d}.png")

    # pack_masks reproduces the COLOUR pack's geometry out of the manifest and
    # refuses to write when the reproduction disagrees, so the fixture has to
    # state a geometry it can actually reproduce: no crop, no resize, no anchor.
    big = marker in RESAMPLE_MODES
    manifest = {
        "_version": "selftest",
        f"_meta_{CHAR}": {
            # A resizing fixture states the RENDERED box and the scale back down
            # to the packed one; everything else states the packed box and no
            # resize at all.
            "cropBox": [0, 0, FW * 2, FH * 2] if big else [0, 0, FW, FH],
            "scale": 0.5 if big else 1.0,
            "resize": big,
            "anchorReference": None,
        },
        f"{CHAR}_{VIEW_OUT}_{ANIM}": {
            "frameWidth": FW,
            "frameHeight": FH,
            "frames": N_FRAMES,
            "anchorShift": 0,
            "cols": N_FRAMES,
            "rows": 1,
        },
    }
    (packed / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    return {
        "cfg": {
            "root": render,
            "views": {VIEW_OUT: VIEW_SRC},
            "anims": {ANIM: {"folder": ANIM}},
        },
        "packed": packed,
        "frames": frames,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True, help="empty temp directory to work in")
    ap.add_argument("--snap", action="store_true",
                    help="run the mask_snap fixture instead of the plain one")
    ap.add_argument("--marker", default="", choices=sorted(MARKERS) + [""],
                    help="run one of the BLUE-channel fixtures: which kinds of blue the "
                         "packer must refuse and which it must pack without complaint")
    args = ap.parse_args()
    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    # The function under test, by name. Renaming or losing it must stop the run
    # with a sentence, not surface as an AttributeError three frames deep.
    if not callable(getattr(rs, "pack_masks", None)):
        sys.exit(f"SELFTEST: {rs.__file__} has no callable `pack_masks`. "
                 f"The function this test exists for is gone or renamed.")

    fixture = build(out_dir, snap=args.snap, marker=args.marker)
    shipped = (REPO / "web" / "public" / "sprites" / "packed").resolve()
    if fixture["packed"].resolve() == shipped:
        sys.exit("SELFTEST: refusing to run against the shipped packed folder.")
    if args.snap:
        # The threshold normally comes out of the character's blender config,
        # which a synthetic character does not have. Patched here rather than
        # given production code a test hook: this driver already reaches into
        # the module for OUT_DIR and BAK_DIR, and the thing under test is what
        # pack_masks DOES with the number, not where it reads it from.
        rs._snap_threshold = lambda _char, _root=None: SNAP_THRESHOLD
    rs.OUT_DIR = fixture["packed"]
    rs.BAK_DIR = fixture["packed"] / "_bak_originals"

    if args.marker:
        # WHAT IS UNDER TEST is whether the packer REFUSES, and whether it
        # leaves the sheet unwritten when it does. No threshold is patched in:
        # a synthetic character has no blender config, which is exactly the
        # "the render marked a prop and nothing here would use it" case.
        name = f"{CHAR}_{VIEW_OUT}_{ANIM}{rs.MASK_SUFFIX}.png"
        raised, message = False, ""
        try:
            rs.pack_masks(CHAR, fixture["cfg"])
        except SystemExit as exc:
            raised, message = True, str(exc)
        print("SELFTEST_JSON_BEGIN")
        print(json.dumps({
            "packer": str(Path(rs.__file__).resolve()),
            "marker": args.marker,
            "what": MARKERS[args.marker],
            "raised": raised,
            "message": message,
            "sheetWritten": (fixture["packed"] / name).is_file(),
            "blueMin": int(rs.SNAP_BLUE_MIN),
        }))
        return 0

    added = rs.pack_masks(CHAR, fixture["cfg"])
    key = f"{CHAR}_{VIEW_OUT}_{ANIM}"
    if key not in added:
        sys.exit(f"SELFTEST: pack_masks wrote nothing for {key} (got {added}).")

    im = Image.open(fixture["packed"] / added[key])
    mode = im.mode
    a = np.asarray(im.convert("RGB"))

    report = {
        # Which file actually did the work - the whole point of importing it
        # rather than reimplementing it.
        "packer": str(Path(rs.__file__).resolve()),
        "stepByte": STEP_BYTE,
        "snap": {"threshold": SNAP_THRESHOLD, "faint": SNAP_FAINT,
                 "below": SNAP_BELOW, "halfBlue": SNAP_HALF_BLUE,
                 "snapTo": int(rs.SNAP_TO_BYTE), "blueMin": int(rs.SNAP_BLUE_MIN)},
        "sheet": {
            "name": added[key],
            "mode": mode,
            "width": int(a.shape[1]),
            "height": int(a.shape[0]),
            "red": a[..., 0].ravel().tolist(),
            "green": a[..., 1].ravel().tolist(),
            "blue": a[..., 2].ravel().tolist(),
        },
        "input": {
            "frameWidth": FW,
            "frameHeight": FH,
            "cols": N_FRAMES,
            "rows": 1,
            "frames": [
                {
                    "alpha": m[..., 3].ravel().tolist(),
                    "skin": m[..., 0].ravel().tolist(),
                    "step": m[..., 1].ravel().tolist(),
                }
                for _, m in fixture["frames"]
            ],
        },
    }
    print("SELFTEST_JSON_BEGIN")
    print(json.dumps(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
