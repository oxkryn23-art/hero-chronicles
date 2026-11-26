"""
mist_motion.py - the frames mist_record.cjs wrote: an animated GIF of them, and how much the mist moved.

    python tools/landing/mist_motion.py OUT_DIR [--width 960]

Writes OUT_DIR/mist.gif (the frames at their own pace, scaled to --width) and prints, for the mist left alone (the
frames before the pointer's sweep), the mean change of the valley's pixels between frames 2.5 s apart, 0..255 - the
painting under the mist does not move, so what changes there is the mist (and the glow on the lake). Then the same
across the sweep: how much more the pointer moved it. A mist that does not move scores near the JPEG noise, ~0.5.
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageStat


def valley(im):
    w, h = im.size
    # the lake and the valley the mist lies over: clear of the title, the controls and the fireflies' loop
    return im.crop((int(w * 0.22), int(h * 0.42), int(w * 0.95), int(h * 0.66))).convert("L")


def change(a, b):
    return ImageStat.Stat(ImageChops.difference(valley(a), valley(b))).mean[0]


def main():
    out = Path(sys.argv[1])
    width = int(sys.argv[sys.argv.index("--width") + 1]) if "--width" in sys.argv else 960
    meta = json.loads((out / "frames.json").read_text(encoding="utf-8"))
    frames = meta["frames"]
    ims = [Image.open(out / f["file"]).convert("RGB") for f in frames]
    # alone: pairs 2.5 s apart, both before the sweep
    alone = []
    for i, f in enumerate(frames):
        for j in range(i + 1, len(frames)):
            if frames[j]["ms"] >= meta["sweepAt"]:
                break
            if abs(frames[j]["ms"] - f["ms"] - 2500) < 80:
                alone.append(change(ims[i], ims[j]))
                break
    # the sweep: the frame just before it against the one at its middle
    before = max((i for i, f in enumerate(frames) if f["ms"] < meta["sweepAt"]), default=None)
    mid = min((i for i, f in enumerate(frames) if f["ms"] >= meta["sweepAt"] + 600), default=None)
    near = None
    if before is not None and mid is not None:
        near = change(ims[before], ims[mid])
        span = (frames[mid]["ms"] - frames[before]["ms"]) / 1000
    small = [im.resize((width, round(im.size[1] * width / im.size[0])), Image.LANCZOS) for im in ims]
    durs = [max(40, frames[i + 1]["ms"] - frames[i]["ms"]) for i in range(len(frames) - 1)] + [400]
    pal = [im.quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE) for im in small]
    pal[0].save(out / "mist.gif", save_all=True, append_images=pal[1:], duration=durs, loop=0, optimize=False)
    label = frames[-1]["label"]
    print(f"{meta['browser']} motion={meta['motion']}: {label}")
    if alone:
        print(f"  left alone, 2.5 s apart: mean change {sum(alone) / len(alone):.2f} (min {min(alone):.2f}, {len(alone)} pairs)")
    if near is not None:
        print(f"  across the pointer's sweep ({span:.1f} s): {near:.2f}")
    print(f"  {out / 'mist.gif'}")


if __name__ == "__main__":
    main()
