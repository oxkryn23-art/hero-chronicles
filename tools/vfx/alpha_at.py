"""alpha_at.py POINTS.json - for each {sheet, frame, x, y}: the strongest alpha within RADIUS px of (x, y) in that
frame of web/public/sprites/packed/<sheet>.png (the manifest's grid). Prints one JSON list of numbers.

For tests/tools/launchPoints.test.ts: a shot's launch point (web/src/lib/combat/bowDraw.ts) is a pixel measured on
the figure - the barrel's mouth, the staff's tip, a hand - so it must lie on the figure's own silhouette."""
import json, os, sys
from PIL import Image

RADIUS = 3
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PACKED = os.path.join(REPO, "web", "public", "sprites", "packed")
manifest = json.load(open(os.path.join(PACKED, "manifest.json"), encoding="utf-8"))
sheets = {}
out = []
for p in json.load(open(sys.argv[1], encoding="utf-8")):
    m = manifest[p["sheet"]]
    img = sheets.get(p["sheet"]) or sheets.setdefault(p["sheet"], Image.open(os.path.join(PACKED, p["sheet"] + ".png")).convert("RGBA"))
    fw, fh, cols = m["frameWidth"], m["frameHeight"], m["cols"]
    ox, oy = (p["frame"] % cols) * fw, (p["frame"] // cols) * fh
    best = 0
    for dy in range(-RADIUS, RADIUS + 1):
        for dx in range(-RADIUS, RADIUS + 1):
            x, y = p["x"] + dx, p["y"] + dy
            if 0 <= x < fw and 0 <= y < fh:
                best = max(best, img.getpixel((ox + x, oy + y))[3])
    out.append(best)
print(json.dumps(out))
