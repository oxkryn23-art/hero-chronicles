#!/usr/bin/env python
"""
Mirror the developer's "official idea" map backgrounds into web/public so the
Sprite Lab background picker can list + serve them, and read each map's light.

    python tools/sync_backgrounds.py [--masks DIR]

SOURCE : assets/Combat/maps/UpscaleOff  (in the repo; 2026-10-12)
DEST   : web/public/bg/official/  (+ index.json = [{label, url, light?}] the picker fetches)

The web app can only serve files under web/public, so images live in the source
folder and get copied here. Sprite Lab's "Add maps from folder" button does the
same as this, minus the light (src/server/syncBackgrounds.ts - the rules below
are that file's, kept the same here): an entry made from the folder carries
`"folder": true`, and one whose file has left the folder (deleted, or renamed -
the new name is added) drops out of the index. A new map comes in with
`"pool": false` - pickable, not in the battles. A map that lives only in the
repo is kept whole, its `"picker": false` with it. index.json keeps its line
endings and is not rewritten when nothing changed. This script deletes no file
from web/public; the button deletes the copy of a map that left the folder,
unless a published scene uses it.

LIGHT (2026-10-08, the designer's format). A map lit by a sun or a moon has a
MASK beside it in the source folder: `<map name>.light.png` - the map's size,
black, with a white disc where the light is. This reads the disc's centre
(the mean of its pixels brighter than mid grey) as fractions of the picture,
0..1 from the top left, and writes it into the map's index entry:

    "light": { "x": 0.233, "y": 0.11 }

The game reads only that (battleBackdrop.ts); the masks are never copied into
web/public. A `length` written into an entry by hand (how long the shadows are,
1 = default) is kept across syncs. A map with no mask keeps the light its entry
already has (delete it from index.json to take it away); one that never had
one has no `light`: its shadows lie straight under the figures. `--masks DIR`
reads the masks from DIR instead of the source folder.
"""
import argparse
import io
import json
import os
import shutil
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# the same folder as src/server/syncBackgrounds.ts BACKGROUND_SOURCE_DIR
SRC = os.path.join(ROOT, "assets", "Combat", "maps", "UpscaleOff")
DEST = os.path.join(ROOT, "web", "public", "bg", "official")
EXTS = {".jpg", ".jpeg", ".png", ".webp"}
MASK_SUFFIX = ".light.png"


def label_from(name: str) -> str:
    base = os.path.splitext(name)[0].replace("_", " ").replace("-", " ").strip()
    return "Official: " + (base[:1].upper() + base[1:] if base else name)


def light_from_mask(mask_path: str, map_path: str):
    """The centre of the mask's white disc as fractions of the picture, or None (with why)."""
    from PIL import Image  # only a sync that has a mask needs it

    mask = Image.open(mask_path).convert("L")
    with Image.open(map_path) as m:
        if m.size != mask.size:
            print(f"  ! {os.path.basename(mask_path)} is {mask.size[0]}x{mask.size[1]}, its map {m.size[0]}x{m.size[1]} - read as fractions anyway")
    w, h = mask.size
    px = mask.load()
    sx = sy = n = 0
    step = max(1, min(w, h) // 1200)  # a 4K mask need not be read pixel by pixel to find a disc's centre
    for y in range(0, h, step):
        for x in range(0, w, step):
            if px[x, y] > 127:
                sx += x; sy += y; n += 1
    if n == 0:
        return None, "no white in it"
    return {"x": round(sx / n / w, 4), "y": round(sy / n / h, 4)}, None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--masks", default=None, help="read the <map>.light.png masks from here instead of the source folder")
    args = ap.parse_args()
    masks = args.masks or SRC
    os.makedirs(DEST, exist_ok=True)
    old = {}
    index_path = os.path.join(DEST, "index.json")
    before = ""
    if os.path.exists(index_path):
        before = io.open(index_path, encoding="utf-8", newline="").read()
        for e in json.loads(before):
            old[e.get("url")] = e
    if not os.path.isdir(SRC):
        # a folder that is not there is a wrong path, not "every map was deleted": the index stays as it is
        print(f"! source folder not found: {SRC} - index.json left as it is")
        return 1
    index = []
    for name in sorted(os.listdir(SRC)):
        if name.lower().endswith(MASK_SUFFIX) or os.path.splitext(name)[1].lower() not in EXTS:
            continue
        if not os.path.isfile(os.path.join(SRC, name)):
            continue
        shutil.copy2(os.path.join(SRC, name), os.path.join(DEST, name))
        url = f"/bg/official/{name}"
        if url in old:
            # kept whole (its pool, its label), back in the picker; the light is settled below
            entry = {k: v for k, v in old[url].items() if k not in ("picker", "light")}
        else:
            entry = {"label": label_from(name), "url": url, "pool": False}
        entry["folder"] = True
        mask = os.path.join(masks, os.path.splitext(name)[0] + MASK_SUFFIX)
        if os.path.exists(mask):
            light, why = light_from_mask(mask, os.path.join(SRC, name))
            if light:
                length = (old.get(entry["url"], {}).get("light") or {}).get("length")
                if length is not None:
                    light["length"] = length
                entry["light"] = light
            else:
                print(f"  ! {os.path.basename(mask)}: {why} - no light for this map")
        elif (old.get(entry["url"]) or {}).get("light"):
            # no mask (yet): the light already written stays - a sync must not wipe it silently.
            # To take a map's light away, delete its `light` from index.json.
            entry["light"] = old[entry["url"]]["light"]
            print(f"  {name}: no mask - its light kept from index.json")
        index.append(entry)

    # Maps that live in the repo, not in the source folder (map ideas and drafts
    # made in the repo, and every map listed before the source
    # folder moved to assets/Combat/maps/UpscaleOff). A sync rebuilds the index
    # from the source folder, so without this every one of them would drop out of
    # the index while its file stayed on disk. The entry is kept whole: its
    # `"pool": false` keeps it out of the battles (battleBackdrop.ts
    # BATTLE_BACKDROPS), its `"picker": false` out of Sprite Lab's picker. An
    # entry the folder made (`"folder": true`) whose file has left the folder goes.
    synced = {e["url"] for e in index}
    for url, e in old.items():
        if not url or url in synced:
            continue
        if e.get("folder") is True:
            print(f"  {url}: no longer in the folder - dropped from the index")
            continue
        if os.path.exists(os.path.join(DEST, os.path.basename(url))):
            index.append(e)

    nl = "\r\n" if "\r\n" in before else ("\n" if "\n" in before else os.linesep)
    text = json.dumps(index, ensure_ascii=False, indent=2).replace("\n", nl)
    if before.endswith("\n"):
        text += nl
    if text != before:
        with io.open(index_path, "w", encoding="utf-8", newline="") as f:
            f.write(text)

    print(f"synced {len(index)} background(s) → {DEST}")
    for e in index:
        lit = f"  light x {e['light']['x']} y {e['light']['y']}" if "light" in e else "  no light (shadows straight down)"
        print(f"  {e['url']}{lit}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
