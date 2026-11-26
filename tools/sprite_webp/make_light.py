"""
make_light.py - lighter copies of what the Arena's pick and a fight's first frame download.

    python tools/sprite_webp/make_light.py            # write what is missing or stale
    python tools/sprite_webp/make_light.py --check    # verify, write nothing (exit 1 on a problem)

WHY (2026-11-10): at 1.5 s latency and 200 KB/s (a slow mobile connection) the Arena's pick
asked for every roster avatar at once - 97 PNGs of ~115 KB at twice their size on screen - and the fight's map
behind it was a 4096 x 2272 JPEG of ~2 MB, wider than any field it is drawn on below a 2560 window.

WHAT IS WRITTEN

1. THE MAPS: every map in web/public/bg/official/index.json at least MIN_MAP_W wide (the developer's upscaled maps -
   the Arena's and the dungeons' scenes) gets a copy at EXACTLY half its width and height, so its shape - which
   places a published scene's figures (Battle.svelte mapAspect) - is the same to the last pixel: a lossy WebP,
   Lanczos-downscaled, in web/public/bg/official-half/, at the first of MAP_QUALITIES that is at least MIN_PSNR dB
   against the downscaled original (the loss of the WebP step alone; measured and printed per map). A map no
   quality brings there stays full, and says why.
   web/src/lib/backdropHalf.json: url path of the map -> {sha: the JPEG's fingerprint, w, h, file, q, psnr}, or
   {sha, skip: why} for a map left full.
   web/src/lib/backdropFile.ts uses the copy where the browser decodes WebP and the field it is drawn on is no
   wider in device pixels than the copy; the full JPEG stays for anything larger, and for every other browser.

2. THE PICK'S AVATARS: the baked kinds PICK_KINDS (bakedArt.ts AVATAR_KINDS; files painted at twice their CSS size)
   of every hero get, beside the PNG,
     <kind>.webp     the same pixels, lossless, all four channels decoded again and compared;
     <kind>@1x.webp  the PNG Lanczos-halved to its CSS size, lossless - for a stage drawn at resolution 1
                     (ui/nineSlice.ts stageResolution), where the browser would otherwise halve the 2x file itself.
   web/src/lib/bakedWebp.json: url path of the PNG -> its fingerprint. A re-bake changes the fingerprints:
   bakedArt.test.ts fails until this is run again, and bakedArt.ts never serves a WebP the list does not name.

The originals stay: they are what the pipeline writes, and the fallback.
"""
import argparse
import hashlib
import io
import json
import math
import sys
from multiprocessing import Pool
from pathlib import Path
from urllib.parse import unquote

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "web" / "public"
MAP_INDEX = PUBLIC / "bg" / "official" / "index.json"
MAP_OUT_DIR = PUBLIC / "bg" / "official-half"
MAP_JSON = ROOT / "web" / "src" / "lib" / "backdropHalf.json"
AVATAR_DIR = PUBLIC / "heroes" / "baked" / "avatars"
AVATAR_JSON = ROOT / "web" / "src" / "lib" / "bakedWebp.json"

MIN_MAP_W = 3000
MAP_QUALITIES = (92, 95, 97, 99)
MIN_PSNR = 40.0
PICK_KINDS = ["128-slot", "120-slot"]
SHA_CHUNK = 128 * 1024


def fingerprint(path: Path) -> str:
    """make_webp.py's: sha256(size + head + tail)[:16]."""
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


def psnr(a: Image.Image, b: Image.Image) -> float:
    from PIL import ImageChops, ImageStat
    diff = ImageChops.difference(a.convert("RGB"), b.convert("RGB"))
    mse = sum(v * v for v in ImageStat.Stat(diff).rms) / 3
    return math.inf if mse == 0 else 20 * math.log10(255 / math.sqrt(mse))


# --- the maps ---------------------------------------------------------------------------------------------------

def map_paths() -> list:
    """Every map url path in the index (raw, as the index stores it) whose file is at least MIN_MAP_W wide."""
    out = []
    for e in json.loads(MAP_INDEX.read_text("utf-8")):
        url = e.get("url") if isinstance(e, dict) else None
        if not url or not url.startswith("/bg/official/"):
            continue
        f = PUBLIC / unquote(url)[1:]
        if f.exists() and Image.open(f).size[0] >= MIN_MAP_W:
            out.append(unquote(url))
    return sorted(set(out))


def half_name(url: str) -> str:
    return "/bg/official-half/" + Path(url).stem + ".webp"


def encode_map(url: str):
    src = PUBLIC / url[1:]
    im = Image.open(src)
    im.load()
    w, h = im.size
    if w % 2 or h % 2:
        return url, None, f"odd size {w}x{h}: half would change its shape"
    ref = im.convert("RGB").resize((w // 2, h // 2), Image.LANCZOS)
    for q in MAP_QUALITIES:
        buf = io.BytesIO()
        ref.save(buf, "WEBP", quality=q, method=6)
        data = buf.getvalue()
        back = Image.open(io.BytesIO(data))
        back.load()
        p = psnr(ref, back)
        if back.size == (w // 2, h // 2) and p >= MIN_PSNR:
            return url, {"sha": fingerprint(src), "w": w // 2, "h": h // 2, "file": half_name(url), "q": q,
                         "psnr": round(p, 1), "_bytes": data,
                         "_note": f"{src.stat().st_size / 1e6:.2f} MB -> {len(data) / 1e6:.2f} MB, q{q}, {p:.1f} dB"}, None
    return url, None, f"PSNR {p:.1f} dB at q{MAP_QUALITIES[-1]}, under {MIN_PSNR}"


# --- the avatars ------------------------------------------------------------------------------------------------

def avatar_pngs() -> list:
    return sorted(str(p.relative_to(PUBLIC)).replace("\\", "/") for k in PICK_KINDS for p in AVATAR_DIR.glob(f"*/{k}.png"))


def encode_avatar(rel: str):
    png = PUBLIC / rel
    im = Image.open(png)
    im.load()
    if "srgb" not in im.info and any(k in im.info for k in ("gamma", "chromaticity", "icc_profile")):
        return rel, None, "colour chunks"
    rgba = im.convert("RGBA")
    out = []
    small = rgba.resize((rgba.width // 2, rgba.height // 2), Image.LANCZOS)
    for pic in (rgba, small):
        buf = io.BytesIO()
        pic.save(buf, "WEBP", lossless=True, quality=100, method=6, exact=True)
        data = buf.getvalue()
        back = Image.open(io.BytesIO(data))
        back.load()
        if back.size != pic.size or back.convert("RGBA").tobytes() != pic.tobytes():
            return rel, None, "decoded pixels differ"
        out.append(data)
    if len(out[0]) >= png.stat().st_size:
        return rel, None, "not smaller"
    return rel, {"sha": fingerprint(png), "_full": out[0], "_one": out[1]}, None


def run(check: bool, jobs: int) -> int:
    problems = []
    maps_have = json.loads(MAP_JSON.read_text("utf-8")) if MAP_JSON.exists() else {}
    av_have = json.loads(AVATAR_JSON.read_text("utf-8")) if AVATAR_JSON.exists() else {}
    if check:
        for url in map_paths():
            e = maps_have.get(url)
            if not e or e["sha"] != fingerprint(PUBLIC / url[1:]) or ("file" in e and not (PUBLIC / e["file"][1:]).exists()):
                problems.append(f"map {url}: stale or missing")
        for rel in avatar_pngs():
            sha = av_have.get("/" + rel)
            stem = PUBLIC / rel[:-4]
            if sha != fingerprint(PUBLIC / rel) or not Path(f"{stem}.webp").exists() or not Path(f"{stem}@1x.webp").exists():
                problems.append(f"avatar /{rel}: stale or missing")
        for p in problems[:20]:
            print(p)
        print(f"{len(problems)} problem(s)")
        return 1 if problems else 0

    MAP_OUT_DIR.mkdir(parents=True, exist_ok=True)
    maps = {}
    before = after = 0
    with Pool(jobs) as pool:
        for url, e, why in pool.imap_unordered(encode_map, map_paths()):
            if e is None:
                print(f"  map left full: {url}: {why}")
                maps[url] = {"sha": fingerprint(PUBLIC / url[1:]), "skip": why}
                continue
            (PUBLIC / e["file"][1:]).write_bytes(e.pop("_bytes"))
            print(f"  {Path(url).name}: {e.pop('_note')}")
            before += (PUBLIC / url[1:]).stat().st_size
            after += (PUBLIC / e["file"][1:]).stat().st_size
            maps[url] = e
    MAP_JSON.write_text(json.dumps(dict(sorted(maps.items())), indent=1) + "\n", "utf-8")
    print(f"maps: {sum('file' in e for e in maps.values())} of {len(maps)}, {before / 1e6:.1f} MB -> {after / 1e6:.1f} MB")

    avatars = {}
    b0 = b1 = b2 = 0
    with Pool(jobs) as pool:
        for rel, e, why in pool.imap_unordered(encode_avatar, avatar_pngs(), chunksize=8):
            stem = PUBLIC / rel[:-4]
            if e is None:
                print(f"  avatar left as PNG: {rel}: {why}")
                for f in (Path(f"{stem}.webp"), Path(f"{stem}@1x.webp")):
                    if f.exists():
                        f.unlink()
                continue
            Path(f"{stem}.webp").write_bytes(e["_full"])
            Path(f"{stem}@1x.webp").write_bytes(e["_one"])
            b0 += (PUBLIC / rel).stat().st_size
            b1 += len(e["_full"])
            b2 += len(e["_one"])
            avatars["/" + rel] = e["sha"]
    AVATAR_JSON.write_text(json.dumps(dict(sorted(avatars.items())), indent=1) + "\n", "utf-8")
    n = max(1, len(avatars))
    print(f"avatars: {len(avatars)}, PNG {b0 / n / 1e3:.0f} KB -> WebP {b1 / n / 1e3:.0f} KB, at 1x {b2 / n / 1e3:.0f} KB (each, mean)")
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--jobs", type=int, default=6)
    a = ap.parse_args()
    sys.exit(run(a.check, a.jobs))
