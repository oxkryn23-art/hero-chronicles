"""The three small pictures index.html carries inline (web/src/lib/boot/), so the loading screen has its picture and
its mist with the first paint, before any file has arrived:

  plate-lqip.webp      the landing's plate (landing/v2/plate-1920.webp), pre-blurred, 240 px wide - drawn under the
                       sharp plate until that has arrived, and scaled to the very same box
  fog-lqip.webp        the mist's texture (landing/v2/fog.png) at 3/16 - the CSS mist's strips; the mist is soft,
                       its detail is not missed
  fog-mask-lqip.webp   the mist's mask (landing/v2/fog-mask.png) at half - where the mist over the plate may show; the
                       WebGL mist reads the same bytes, so it needs no request either

    python tools/loading_v2/make_inline.py           write them and print their sizes
    python tools/loading_v2/make_inline.py --check   exit 1 unless the files are what this script makes

web/src/lib/boot/inlineAssets.test.ts holds that index.html inlines exactly these bytes.
"""
import io
import os
import sys

from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "web", "public", "landing", "v2")
OUT = os.path.join(ROOT, "web", "src", "lib", "boot")


def webp(im: Image.Image, **kw) -> bytes:
    b = io.BytesIO()
    im.save(b, "WEBP", method=6, **kw)
    return b.getvalue()


def make() -> dict:
    out = {}
    plate = Image.open(os.path.join(SRC, "plate-1920.webp")).convert("RGB")
    small = plate.resize((240, 135), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.6))
    out["plate-lqip.webp"] = webp(small, quality=46)

    fog = Image.open(os.path.join(SRC, "fog.png")).convert("RGBA")
    out["fog-lqip.webp"] = webp(fog.resize((192, 48), Image.LANCZOS), quality=55, alpha_quality=60)

    mask = Image.open(os.path.join(SRC, "fog-mask.png")).convert("RGBA")
    out["fog-mask-lqip.webp"] = webp(mask.resize((240, 135), Image.LANCZOS), lossless=True)
    return out


def main() -> int:
    files = make()
    if "--check" in sys.argv:
        bad = [n for n, b in files.items() if not os.path.exists(os.path.join(OUT, n)) or open(os.path.join(OUT, n), "rb").read() != b]
        for n in bad:
            print(f"{n}: not what make_inline.py makes - run it", file=sys.stderr)
        return 1 if bad else 0
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for n, b in files.items():
        with open(os.path.join(OUT, n), "wb") as f:
            f.write(b)
        b64 = (len(b) + 2) // 3 * 4
        total += b64
        print(f"{n}: {len(b)} B ({b64} B as base64)")
    print(f"together {total} B as base64")
    return 0


if __name__ == "__main__":
    sys.exit(main())
