"""The GIF of a load that tools/loading_v2/measure.cjs recorded (--out DIR).

    python tools/loading_v2/gif.py DIR [--fps 10] [--until 9000] [--width 640] [--out file.gif]

The screencast's frames are sampled on an even clock (a frame shows until the next one came), each stamped with its
time after navigation start and the marks reached by then (fcp, plate, mist, ...), so two GIFs side by side compare.
"""
import argparse
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont, ImageStat


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("dir")
    ap.add_argument("--fps", type=int, default=10)
    ap.add_argument("--until", type=int, default=None, help="ms after navigation start to stop at (default: the last frame)")
    ap.add_argument("--start", type=int, default=0)
    ap.add_argument("--width", type=int, default=640)
    ap.add_argument("--out", default=None)
    a = ap.parse_args()
    meta = json.load(open(os.path.join(a.dir, "frames.json"), encoding="utf-8"))
    frames = sorted(meta["frames"], key=lambda f: f["ms"])
    if not frames:
        print("no frames", file=sys.stderr)
        return 1
    marks = sorted(((v, k) for k, v in meta["marks"].items() if v is not None))
    until = a.until if a.until is not None else frames[-1]["ms"] + 500
    step = 1000 // a.fps
    font = ImageFont.load_default()
    out = []
    i = 0
    cache = {}
    for t in range(a.start, until, step):
        while i + 1 < len(frames) and frames[i + 1]["ms"] <= t:
            i += 1
        f = frames[i]
        if f["ms"] > t:
            img = Image.new("RGB", (a.width, a.width * 9 // 16), (255, 255, 255))  # before the first frame: a blank page
        else:
            if f["file"] not in cache:
                im = Image.open(os.path.join(a.dir, "frames", f["file"])).convert("RGB")
                h = round(im.height * a.width / im.width)
                cache[f["file"]] = im.resize((a.width, h), Image.LANCZOS)
            img = cache[f["file"]].copy()
        d = ImageDraw.Draw(img)
        reached = [k for v, k in marks if v <= t]
        label = f"{t / 1000:5.1f} s  " + " ".join(reached[-4:])
        d.rectangle((0, 0, a.width, 14), fill=(0, 0, 0))
        d.text((4, 2), label, fill=(160, 255, 210), font=font)
        out.append(img.convert("P", palette=Image.ADAPTIVE, colors=128))
    dest = a.out or os.path.join(a.dir, "load.gif")
    out[0].save(dest, save_all=True, append_images=out[1:], duration=step, loop=0, optimize=True)
    print(f"{dest}: {len(out)} frames, {os.path.getsize(dest) // 1024} KB")
    flashes(frames, a.dir, until)
    return 0


def flashes(frames, d, until):
    """Every screencast frame's mean brightness: a hand-over that shows a blank or black page for a moment is a dip
    against the frames before and after it. Printed, with the frames that dip more than 35 %."""
    lum = []
    for f in frames:
        if f["ms"] > until:
            break
        st = ImageStat.Stat(Image.open(os.path.join(d, "frames", f["file"])).convert("L").resize((96, 54)))
        lum.append((f["ms"], st.mean[0], st.stddev[0]))
    dips = []
    for i in range(1, len(lum) - 1):
        t = lum[i][0]
        # against what was just on screen (0.4 s) and what comes (1.5 s): a darker screen held steady is not a dip
        before = [v for u, v, _ in lum[:i] if u >= t - 400]
        after = [v for u, v, _ in lum[i + 1:] if u <= t + 1500]
        if before and after and lum[i][1] < 0.65 * min(max(before), max(after)):
            dips.append(lum[i])
    # a blank page is one flat colour; the first frame with a picture on it has some spread
    first = next((t for t, _, s in lum if s > 4), None)
    print(f"brightness: first frame with a picture at {first} ms; frames dipping over 35 % against the 0.4 s before and the 1.5 s after: {len(dips)}"
          + ("".join(f"\n  {t} ms: {v:.1f}" for t, v, _ in dips[:12])) + ("\n  ..." if len(dips) > 12 else ""))


if __name__ == "__main__":
    sys.exit(main())
