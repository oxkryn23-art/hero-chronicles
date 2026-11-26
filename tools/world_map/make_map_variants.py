"""
make_map_variants.py - the world map's web files, made from the designer's render.

    python tools/world_map/make_map_variants.py

The master is tools/world_map/mapa_master.jpg (6656 x 3712, 8.8 MB): the
developer's own render, kept as it came and never served. The game loads one
of the files this writes into web/public/world/map/ instead:

    world-map-4096.avif / .webp / .jpg   desktop (4096 x 2284)
    world-map-2048.avif / .webp / .jpg   mobile  (2048 x 1142, the size of land_mask.png)
    world-map-640.jpg                    the blurred backdrop behind the letterbox

Why these sizes: the map is always shown whole (contain-fit, Start.js's cover
scale on a box of the map's own ratio), the canvas draws at CSS pixels, and
the closest zoom is the unlock cutscene's PLAQUE_MAX_ZOOM (1.7). A 2560-wide
window therefore never needs more than ~4350 source pixels across, and 4096
is also the largest texture every WebGL device takes; 6656 was not. Which one
a browser gets is web/src/lib/world/mapAssets.ts's pickMapFile().

THE ARENA RETOUCH (2026-10-12): arena_retouch.png is laid over the master
before anything is resized - the only change made to the designer's render,
kept as its own file so the master stays as it came. The generated arena had
thin gold needles on every tower roof and crosses and spikes along its rim
that read as AI artefacts; the designer asked for them gone or cut down to
caps. Each was refilled by hand at master resolution: the tower needles row by
row from the sea beside them, the rim spikes from the pixels unlike the box's
own background (OpenCV Navier-Stokes inpaint), the front-left one along the
seat rows behind it; the stub is left as a cap. Round 2 (the developer's
marks, 2026-10-12): the caps and figurines left on the rim and the figure on
both of the gate's wings are gone too - under the rim's top edge the stone is
continued along the edge, above it the water is relaxed from the real water
round it. Round 3: the two rim ends are plain stone end blocks (Leonardo
inpaint on a 4.8x crop, the right one first emptied of its boat-shaped
ornament; the water round each relaxed from the real water). Round 4: the
gate roof is the designer's pick A - a clean gable from a Leonardo inpaint,
the ornaments' background rebuilt from the original (shore continued, water
retextured by a low-strength inpaint and recoloured from the real deep water). Round 5: the
front - the figurines on the inner parapet in front of the arena floor and the
spike on the left front tower - refilled by hand (along the parapet, the floor
relaxed from round it); the figure at the shadow edge on the left and the
curls on the right inner rim are left as rendered. Placed at ARENA_RETOUCH_AT; its
transparent pixels leave the master as it is.

Needs Pillow >= 11.3 (AVIF). Rerun after the master changes; the qualities
below were picked by eye at 1:1 and at the cutscene zoom (2026-10-11).
"""
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
MASTER = HERE / "mapa_master.jpg"
ARENA_RETOUCH = HERE / "arena_retouch.png"
ARENA_RETOUCH_AT = (2745, 1015)  # its top-left corner in the master
OUT = HERE.parent.parent / "web" / "public" / "world" / "map"

SIZES = (4096, 2048)
AVIF = {"quality": 60, "speed": 4}
WEBP = {"quality": 86, "method": 6}
JPEG = {"quality": 85, "optimize": True, "progressive": True}
BACKDROP_W = 640


def resized(src: Image.Image, width: int) -> Image.Image:
    return src.resize((width, round(src.height * width / src.width)), Image.LANCZOS)


def main() -> None:
    src = Image.open(MASTER).convert("RGB")
    src.paste(Image.open(ARENA_RETOUCH).convert("RGBA"), ARENA_RETOUCH_AT, Image.open(ARENA_RETOUCH).convert("RGBA"))
    OUT.mkdir(parents=True, exist_ok=True)
    for width in SIZES:
        img = resized(src, width)
        img.save(OUT / f"world-map-{width}.avif", "AVIF", **AVIF)
        img.save(OUT / f"world-map-{width}.webp", "WEBP", **WEBP)
        img.save(OUT / f"world-map-{width}.jpg", "JPEG", **JPEG)
    resized(src, BACKDROP_W).save(OUT / f"world-map-{BACKDROP_W}.jpg", "JPEG", quality=75, optimize=True, progressive=True)
    for f in sorted(OUT.iterdir()):
        with Image.open(f) as im:
            print(f"{f.name:18} {im.width} x {im.height}  {f.stat().st_size / 1024:7.0f} KB")


if __name__ == "__main__":
    main()
