"""
make_webp.py - a lossless WebP beside every packed sprite sheet and skin mask.

    python tools/sprite_webp/make_webp.py            # what is missing or stale
    python tools/sprite_webp/make_webp.py --all      # every sheet again
    python tools/sprite_webp/make_webp.py --check    # verify, write nothing

    (each also does the large UI pictures in UI_FILES: the menus, the chest, the summon)

WHY: the packed sheets are PNG up to 5.4 MB; the tutorial alone moves ~56 MB of
them. Lossless WebP of the same pixels is 30-45 % smaller (measured 2026-11-02:
gargoyle_front_idle 5.55 -> 3.75 MB).

WHAT IS WRITTEN, for every manifest entry (web/public/sprites/packed/manifest.json)
and its mask, when the WebP is smaller:
  - `<name>.webp` beside `<name>.png` - lossless, `exact` (the colour under a
    transparent pixel kept too), and DECODED AGAIN AND COMPARED with the PNG, all
    four channels of every pixel, before it is kept: a file that differs by one
    value is not written.
  - `webp.json` beside the manifest: `<file name>.png -> the PNG's fingerprint`
    (repack_sheets.py sheet_fingerprint, the manifest's own `sha` / `maskSha`)
    of the PNG it was made from.

The game (web/src/lib/sheetFormat.ts) loads a sheet's WebP only where the
browser decodes WebP and webp.json's fingerprint is the manifest's: a repack
that forgets to run this leaves the PNG in use, never a stale picture.
`web/src/lib/sheetFormat.test.ts` fails on a stale or missing entry.

A PNG carrying its own colour handling (gAMA, cHRM or iCCP without an sRGB
chunk) is left as PNG: a browser colour-manages those, and a WebP without the
same chunk would be drawn differently. With an sRGB chunk a decoder ignores
gAMA and cHRM, and a WebP with no profile is sRGB too. The run says which.

THE LARGE UI PICTURES (UI_FILES, 2026-11-02): the PNGs over 1 MB the menus, the
chest and the summon load - each lossless as the sheets, in
web/src/lib/webpUi.json by their URL path; web/src/lib/webpUi.ts swaps the URL.

The PNG stays: it is the source the pipeline writes, and the fallback.
"""
import argparse
import hashlib
import io
import json
import sys
from multiprocessing import Pool
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PACKED = ROOT / "web" / "public" / "sprites" / "packed"
OUT = PACKED / "webp.json"
PUBLIC = ROOT / "web" / "public"
UI_OUT = ROOT / "web" / "src" / "lib" / "webpUi.json"
# the PNGs over 1 MB that a menu, the chest or the summon loads (grep web/src for each before adding one)
UI_FILES = [
    "ui/nelychbo2/close-x3.png", "ui/nelychbo2/dropinfo-bg.png", "ui/nelychbo2/unitinfo-bg.png",
    "ui/nelychbo2/regionmenu-border.png", "ui/nelychbo2/regionmenu-row.png", "ui/nelychbo2/regionmenu-pill.png",
    "chest/reward-clock.png", "chest/chestkaOpen.png", "chest/chestkaMidopen.png", "chest/chestkaClosed.png",
    "summon/spell3.png", "summon/scroll-premium.png",
]
SHA_CHUNK = 128 * 1024


def fingerprint(path: Path) -> str:
    """repack_sheets.py sheet_fingerprint: sha256(size + head + tail)[:16]."""
    size = path.stat().st_size
    n = min(SHA_CHUNK, size)
    h = hashlib.sha256()
    h.update(str(size).encode("utf-8"))
    with path.open("rb") as fh:
        head = fh.read(n)
        fh.seek(size - n)
        tail = fh.read(n)
    h.update(head)
    h.update(tail)
    return h.hexdigest()[:16]


def rgba(im: Image.Image) -> bytes:
    return im.convert("RGBA").tobytes()


def encode(png_name: str, base: Path = PACKED):
    """(png name, fingerprint, webp bytes or None, why not)."""
    png = base / png_name
    sha = fingerprint(png)
    im = Image.open(png)
    im.load()
    colour = [] if "srgb" in im.info else [k for k in ("gamma", "chromaticity", "icc_profile") if k in im.info]
    if colour:
        return png_name, sha, None, f"colour chunks {colour}"
    want = rgba(im)
    buf = io.BytesIO()
    im.convert("RGBA").save(buf, "WEBP", lossless=True, quality=100, method=4, exact=True)
    data = buf.getvalue()
    back = Image.open(io.BytesIO(data))
    back.load()
    if back.size != im.size or rgba(back) != want:
        return png_name, sha, None, "decoded pixels differ"
    if len(data) >= png.stat().st_size:
        return png_name, sha, None, "not smaller"
    return png_name, sha, data, None


def encode_ui(name: str):
    return encode(name, PUBLIC)


def ui(check: bool, jobs: int) -> int:
    """The UI pictures: the same, by their URL path ("/chest/chestkaOpen.png")."""
    have = json.loads(UI_OUT.read_text("utf-8")) if UI_OUT.exists() else {}
    if check:
        bad = [f"{u}: stale or missing" for u in have
               if not (PUBLIC / (u[1:-4] + ".webp")).exists() or have[u] != fingerprint(PUBLIC / u[1:])]
        for line in bad:
            print(line)
        return 1 if bad else 0
    out = {}
    with Pool(jobs) as pool:
        for n, sha, data, why in pool.imap_unordered(encode_ui, UI_FILES):
            webp = PUBLIC / (n[:-4] + ".webp")
            if data is None:
                print(f"  UI left as PNG - {n}: {why}")
                if webp.exists():
                    webp.unlink()
                continue
            webp.write_bytes(data)
            out["/" + n] = sha
            print(f"  {n}: {(PUBLIC / n).stat().st_size / 1e6:.2f} -> {len(data) / 1e6:.2f} MB")
    UI_OUT.write_text(json.dumps(dict(sorted(out.items())), indent=1) + "\n", "utf-8")
    return 0


def wanted() -> list:
    """Every sheet and mask the manifest names: `<key>.png` and its `mask`."""
    man = json.loads((PACKED / "manifest.json").read_text("utf-8"))
    out = []
    for key, e in man.items():
        if key.startswith("_") or not isinstance(e, dict):
            continue
        out.append(f"{key}.png")
        if e.get("mask"):
            out.append(e["mask"])
    return sorted(set(out))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--jobs", type=int, default=16)
    a = ap.parse_args()
    ui_bad = ui(a.check, a.jobs)
    have = json.loads(OUT.read_text("utf-8")) if OUT.exists() else {}
    names = wanted()

    if a.check:
        bad = []
        for n in names:
            if n in have:
                webp = PACKED / (n[:-4] + ".webp")
                if not webp.exists():
                    bad.append(f"{n}: no {webp.name}")
                elif have[n] != fingerprint(PACKED / n):
                    bad.append(f"{n}: stale (made from {have[n]})")
        stray = [n for n in have if n not in names]
        for line in bad + [f"{n}: not in the manifest" for n in stray]:
            print(line)
        print(f"{len(have)} WebP, {len(bad) + len(stray)} wrong")
        return 1 if bad or stray or ui_bad else 0

    todo = [n for n in names if a.all or n not in have or have[n] != fingerprint(PACKED / n)]
    print(f"{len(names)} sheets and masks, {len(todo)} to encode")
    saved = 0
    left = []
    with Pool(a.jobs) as pool:
        for i, (n, sha, data, why) in enumerate(pool.imap_unordered(encode, todo), 1):
            webp = PACKED / (n[:-4] + ".webp")
            if data is None:
                have.pop(n, None)
                if webp.exists():
                    webp.unlink()
                left.append(f"{n}: {why}")
                continue
            webp.write_bytes(data)
            have[n] = sha
            saved += (PACKED / n).stat().st_size - len(data)
            if i % 50 == 0:
                print(f"  {i}/{len(todo)}")
    for n in [n for n in have if n not in names]:
        have.pop(n)
        stale = PACKED / (n[:-4] + ".webp")
        if stale.exists():
            stale.unlink()
    OUT.write_text(json.dumps(dict(sorted(have.items())), indent=1) + "\n", "utf-8")
    print(f"{len(have)} WebP in {OUT.name}; this run saved {saved / 1e6:.1f} MB")
    for line in left:
        print("  left as PNG -", line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
