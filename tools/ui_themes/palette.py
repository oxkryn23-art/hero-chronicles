"""palette.py - the measured palette sheet (analysis.png) from analyze.cjs's probes.

    python tools/ui_themes/palette.py PROBE_DIR PLATE_JPG OUT_PNG

Each swatch is the MEDIAN pixel of its probe's box in the screenshot (what the
player sees: the HUD's picture under its veil, a window's gradient), with its
hex, HSL and its role. The landing's and loading plate's colours come from the
plate file itself and Landing.svelte's / index.html's own values.
"""
import colorsys
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

probe_dir, plate_path, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
d = json.loads((probe_dir / "probes.json").read_text())


def median(img, box):
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    x1, y1 = max(x1, x0 + 1), max(y1, y0 + 1)
    px = list(img.crop((x0, y0, x1, y1)).convert("RGB").getdata())
    return tuple(sorted(c[i] for c in px)[len(px) // 2] for i in range(3))


def hsl(rgb):
    h, l, s = colorsys.rgb_to_hls(*[c / 255 for c in rgb])
    return round(h * 360), round(s * 100), round(l * 100)


rows = []  # (group, name, rgb, note)
GROUP = {"home": "PC HUD (bar, menu)", "shop": "Windows (Shop)", "character": "Windows (Heroes)", "map": "Scene viewport", "battle": "Scene viewport"}
for sc, v in d.items():
    img = Image.open(v["shot"])
    for name, p in v["probes"].items():
        # these two boxes land on a word or a portrait, not on a fill: their computed values are in probes.json
        if not p or name in ("tab on", "battle panel"):
            continue
        rows.append((GROUP.get(sc, sc), f"{sc}: {name}", median(img, (p["x0"], p["y0"], p["x1"], p["y1"])), "measured"))

plate = Image.open(plate_path).convert("RGB")
W, H = plate.size
rows.append(("Landing / loading", "plate: sky", median(plate, (W * 0.3, H * 0.05, W * 0.7, H * 0.25)), "plate file"))
rows.append(("Landing / loading", "plate: middle", median(plate, (W * 0.35, H * 0.4, W * 0.65, H * 0.6)), "plate file"))
rows.append(("Landing / loading", "plate: ground", median(plate, (W * 0.2, H * 0.8, W * 0.8, H * 0.97)), "plate file"))
for name, rgb in [("landing panel rgba(30,32,62)", (30, 32, 62)), ("landing deep rgba(9,12,26)", (9, 12, 26)),
                  ("landing silver rgba(201,205,218)", (201, 205, 218)), ("landing violet glow rgba(214,170,255)", (214, 170, 255))]:
    rows.append(("Landing / loading", name, rgb, "source value"))
for name, rgb in [("token --ob-win top #0a1426", (10, 20, 38)), ("token --hud-edge #13294a", (19, 41, 74)),
                  ("token --obsidian-fill mid #17181f", (23, 24, 31)), ("token frame gold #8a6a32", (138, 106, 50)),
                  ("token --ob-title #f8e3b4", (248, 227, 180)), ("token --hud-item #e2f2f8", (226, 242, 248)),
                  ("token aurora #3c7d70", (60, 125, 112))]:
    rows.append(("Source tokens", name, rgb, "source value"))

try:
    font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 18)
    bold = ImageFont.truetype("C:/Windows/Fonts/segoeuib.ttf", 22)
except OSError:
    font = bold = ImageFont.load_default()
RH, SW = 40, 110
groups = []
for r in rows:
    if r[0] not in groups:
        groups.append(r[0])
height = 70 + sum(46 + RH * sum(1 for r in rows if r[0] == g) for g in groups) + 20
img = Image.new("RGB", (1300, height), (18, 18, 22))
dr = ImageDraw.Draw(img)
dr.text((20, 18), "Measured UI palette (today's look, 1920x1080) - median pixel of each probe", font=bold, fill=(235, 235, 235))
y = 70
for g in groups:
    dr.text((20, y + 8), g, font=bold, fill=(240, 210, 140))
    y += 46
    for grp, name, rgb, note in rows:
        if grp != g:
            continue
        dr.rectangle((20, y, 20 + SW, y + RH - 6), fill=rgb, outline=(90, 90, 90))
        h, s, l = hsl(rgb)
        dr.text((150, y + 6), f"{name}", font=font, fill=(230, 230, 230))
        dr.text((660, y + 6), "#%02x%02x%02x" % rgb, font=font, fill=(230, 230, 230))
        dr.text((790, y + 6), f"H {h:3d}  S {s:3d}%  L {l:3d}%", font=font, fill=(200, 200, 200))
        dr.text((1060, y + 6), note, font=font, fill=(150, 150, 150))
        y += RH
img.save(out)
for r in rows:
    print(f"{r[0]:22s} {r[1]:42s} #%02x%02x%02x" % r[2], hsl(r[2]))
