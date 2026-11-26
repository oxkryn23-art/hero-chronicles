"""
placeholder_material_icon.py - the stand-in icon for a material drop (2026-10-03).

There is no material art at all, so the victory panel drew a material as its
rarity glow over nothing. The designer's rule: a slot is an empty frame or an
item WITH an icon, never the glow alone. Until the materials have art, every
material shows this one neutral crystal cluster (web/src/lib/itemIcons.ts,
materialIconUrl). It is a PLACEHOLDER - drawn in code,
plain on purpose, in the kit's slate and gold.

    python tools/items/placeholder_material_icon.py web/public/items/placeholder-material.png
"""
import sys

from PIL import Image, ImageDraw, ImageFilter

S = 4          # supersampling
W = 256 * S
GOLD = (214, 176, 108, 255)
DARK = (34, 48, 70, 255)
MID = (70, 92, 122, 255)
LIGHT = (128, 152, 184, 255)


def crystal(d: ImageDraw.ImageDraw, cx: float, base: float, w: float, h: float, lean: float = 0.0) -> None:
    """One hexagonal crystal with a long point: a dark left face, a light right
    face. `lean` shifts the point sideways (a fraction of the height)."""
    top = base - h
    tip = top - w * 1.25
    dx = lean * h
    left = [(cx - w / 2, base), (cx - w / 2 + dx, top), (cx + dx * 1.3, tip), (cx, base + w * 0.12)]
    right = [(cx, base + w * 0.12), (cx + dx * 1.3, tip), (cx + w / 2 + dx, top), (cx + w / 2, base)]
    d.polygon(left, fill=MID)
    d.polygon(right, fill=LIGHT)
    outline = [left[0], left[1], left[2], right[2], right[3], left[3]]
    d.line(outline + [outline[0]], fill=GOLD, width=5 * S, joint="curve")
    d.line([left[2], left[3]], fill=GOLD, width=2 * S)


def main(out: str) -> None:
    im = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    shadow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse((W * 0.2, W * 0.74, W * 0.8, W * 0.86), fill=(0, 0, 0, 150))
    im.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(10 * S)))
    d = ImageDraw.Draw(im)
    crystal(d, W * 0.34, W * 0.80, W * 0.15, W * 0.18, lean=-0.45)
    crystal(d, W * 0.67, W * 0.80, W * 0.15, W * 0.14, lean=0.5)
    crystal(d, W * 0.51, W * 0.82, W * 0.19, W * 0.30)
    im.resize((256, 256), Image.LANCZOS).save(out, optimize=True)
    print(out)


if __name__ == "__main__":
    main(sys.argv[1])
