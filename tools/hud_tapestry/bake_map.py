"""
bake_map.py - the world-map strip on the village's ADVENTURE tapestry (PC HUD).

    python tools/hud_tapestry/bake_map.py

Cuts the strip of the painted world map the tapestry shows (Dragonscar, the
Arena, Nelychbo) out of web/public/world/map/world-map-4096.jpg, and for every
region whose territory reaches into the strip one colour layer: the strip cut
to that region's own territory in web/public/world/regions_paint.png (the map
scene's ownership paint, PALETTE order = Start.js REGIONS), its edge feathered.
The tapestry draws the strip dimmed as "not yet open" and a region's layer over
it once the account has unlocked that region (account.unlockedRegions).

Writes web/public/hud/tapestry/map.jpg, open-<region>.webp, and the strip's
manifest web/src/lib/adventureTapestry.json (its rect on the map and the
regions that have a layer) - the one place the strip is defined; the component
reads it, and so does this script on the next run. Change the strip there and
run this again.
"""
import json
import os
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MAP = os.path.join(ROOT, "web/public/world/map/world-map-4096.jpg")
PAINT = os.path.join(ROOT, "web/public/world/regions_paint.png")
OUT = os.path.join(ROOT, "web/public/hud/tapestry")
MANIFEST = os.path.join(ROOT, "web/src/lib/adventureTapestry.json")

# Start.js: REGIONS ids, and PALETTE in the same order
IDS = ["nelychbo", "windhaven", "sunderash", "frosthold", "dragonscar", "verdanthia", "mirehollow", "hellvorge", "aurelium", "arena"]
PALETTE = [(162, 108, 255), (84, 182, 255), (224, 180, 106), (159, 216, 255), (255, 122, 60),
           (140, 224, 106), (127, 143, 90), (255, 77, 60), (255, 233, 168), (201, 201, 214)]
# a region's layer is baked only if this much of the strip is its territory
MIN_SHARE = 0.01
FEATHER = 10  # px of the paint (2048 wide), the edge where a layer fades out


def main():
    with open(MANIFEST, encoding="utf-8") as f:
        man = json.load(f)
    sx, sy, sw, sh = (man["strip"][k] for k in ("x", "y", "w", "h"))  # fractions of the whole map
    ow, oh = man["size"]["w"], man["size"]["h"]  # pixels baked (2x what the tapestry draws)

    mp = Image.open(MAP).convert("RGB")
    W, H = mp.size
    box = (round(sx * W), round(sy * H), round((sx + sw) * W), round((sy + sh) * H))
    strip = mp.crop(box).resize((ow, oh), Image.LANCZOS)
    os.makedirs(OUT, exist_ok=True)
    strip.save(os.path.join(OUT, "map.jpg"), quality=86, optimize=True)

    paint = Image.open(PAINT).convert("RGB")
    PW, PH = paint.size
    pbox = (round(sx * PW), round(sy * PH), round((sx + sw) * PW), round((sy + sh) * PH))
    pstrip = paint.crop(pbox)
    px = pstrip.load()
    layers = []
    for rid, col in zip(IDS, PALETTE):
        m = Image.new("L", pstrip.size, 0)
        mpx = m.load()
        n = 0
        for y in range(pstrip.size[1]):
            for x in range(pstrip.size[0]):
                if px[x, y] == col:
                    mpx[x, y] = 255
                    n += 1
        path = os.path.join(OUT, f"open-{rid}.webp")
        if n < MIN_SHARE * pstrip.size[0] * pstrip.size[1]:
            if os.path.exists(path):
                os.remove(path)
            continue
        m = m.filter(ImageFilter.GaussianBlur(FEATHER)).resize((ow, oh), Image.LANCZOS)
        layer = strip.convert("RGBA")
        layer.putalpha(m)
        layer.save(path, quality=84, method=6)
        layers.append(rid)
        print(f"open-{rid}.webp  {n / (pstrip.size[0] * pstrip.size[1]):.0%} of the strip")

    man["layers"] = layers
    with open(MANIFEST, "w", encoding="utf-8", newline="\n") as f:
        json.dump(man, f, indent=2)
        f.write("\n")
    print("map.jpg", strip.size, "->", os.path.relpath(OUT, ROOT))


if __name__ == "__main__":
    main()
