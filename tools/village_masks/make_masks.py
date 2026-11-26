"""
make_masks.py - the village's five full-picture masks, made from the designer's exports.

    python tools/village_masks/make_masks.py

The masters are tools/village_masks/source/*.png (6656 x 3712), kept as they
came and never served. The game loads what this writes into web/public/village/
at SIZE, the pixel grid of bg/village.jpg, the picture they were painted over.

Why this size: a mask is drawn stretched over the village's canvas, and that
canvas is 2560 x 1440 on every device (VillageScene.svelte, W x H; the screen
only scales it with CSS), so a phone loads the same file a PC does. On the GPU
a master took 94 MB, five of them 471 MB, with nothing to show for it: the
picture under them has 2560 pixels across at every zoom.

The filter: BOX, the mean of the master's pixels, with the colour weighted by
alpha. These masks are almost binary, and a filter with negative lobes (Lanczos)
rings along their hard edges. Colour counts too: the samplers read alpha x
brightness, and the masters' transparent pixels are black, which an unweighted
resize would mix into the rim. Picked from frozen renders of the real scene
(2026-10-30). Rerun after a new export, and bump MASK_V in
VillageScene.svelte. web/src/lib/villageMasks.test.ts holds the size.
"""
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "source"
OUT = HERE.parent.parent / "web" / "public" / "village"

MASKS = ("MaskY", "MaskX", "maskWaterfall", "locationWaterfall", "locationSummon")
SIZE = (2560, 1428)


def shrink(src: Image.Image, size: tuple[int, int]) -> Image.Image:
    """A box resize of straight-alpha RGBA, averaged in premultiplied alpha."""
    rgba = np.asarray(src.convert("RGBA"), dtype=np.float32) / 255
    alpha = rgba[..., 3]

    def resized(channel: np.ndarray) -> np.ndarray:
        return np.asarray(Image.fromarray(channel, "F").resize(size, Image.BOX))

    new_alpha = resized(alpha)
    out = np.zeros((size[1], size[0], 4), np.uint8)
    out[..., 3] = np.round(np.clip(new_alpha, 0, 1) * 255)
    seen = out[..., 3] > 0  # where the alpha rounded to 0 the colour stays black, as in the masters
    for c in range(3):
        colour = np.divide(resized(rgba[..., c] * alpha), new_alpha, where=seen, out=np.zeros_like(new_alpha))
        out[..., c] = np.round(np.clip(colour, 0, 1) * 255)
    return Image.fromarray(out, "RGBA")


def main() -> None:
    for name in MASKS:
        with Image.open(SOURCE / f"{name}.png") as src:
            shrink(src, SIZE).save(OUT / f"{name}.png", optimize=True)
        f = OUT / f"{name}.png"
        with Image.open(f) as im:
            print(f"{f.name:22} {im.width} x {im.height}  {f.stat().st_size / 1024:6.0f} KB")


if __name__ == "__main__":
    main()
