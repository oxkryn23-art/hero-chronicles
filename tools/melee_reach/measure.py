"""
Measure every melee fighter's REACH and every fighter's BODY WIDTH on its own
packed frames, for the melee walk-up (web/src/lib/combat/meleeReach.ts).

  python tools/melee_reach/measure.py            # writes web/src/lib/combat/meleeReach.json

Read straight off the pixels (alpha > 128) of web/public/sprites/packed, in
fractions of the character's body height (charHeightPx), relative to its
standing column (`_meta_<char>.originX`) and feet (`feetRatio`):

  body   the torso's width - per row of the band from 35% to 75% of the body
         height up from the feet, the leftmost and rightmost opaque pixel,
         the median of each over the band, on idle frame 0. Arms, wings and
         weapons held out wider than the torso are left out by the median.
  reach  how far the swing gets out on the side the fighter faces - the
         furthest opaque pixel, over every frame of the swing, in the rows
         from the knees (25%) to a head above it (110%). A back view faces
         RIGHT, a front view LEFT (Battle.svelte: melee is never mirrored).

Melee fighters are the ATTACK_KIND_BY_ID rows marked "melee" in
web/src/lib/attackKind.ts; every fighter with an idle sheet gets a body.
"""
import json, os, re, statistics
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
PACKED = os.path.join(ROOT, "web", "public", "sprites", "packed")
OUT = os.path.join(ROOT, "web", "src", "lib", "combat", "meleeReach.json")
SWINGS = ("spell1", "spell1_crit", "spell2", "spell2_crit", "spell3", "spell3_crit", "attack")

manifest = json.load(open(os.path.join(PACKED, "manifest.json"), encoding="utf-8"))
kinds = open(os.path.join(ROOT, "web", "src", "lib", "attackKind.ts"), encoding="utf-8").read()
melee = sorted(set(re.findall(r"^\s+(\w+): \"melee\"", kinds, re.M)))


def frames(key):
    m = manifest[key]
    sheet = Image.open(os.path.join(PACKED, key + ".png")).convert("RGBA").getchannel("A")
    fw, fh, cols = m["frameWidth"], m["frameHeight"], m["cols"]
    for i in range(m["frames"]):
        c, r = i % cols, i // cols
        yield sheet.crop((c * fw, r * fh, (c + 1) * fw, (r + 1) * fh))


def extents(alpha, y0, y1):
    """Per row in [y0, y1): (leftmost, rightmost) opaque x, rows with nothing left out."""
    w = alpha.width
    px = alpha.load()
    out = []
    for y in range(max(0, y0), min(alpha.height, y1)):
        xs = [x for x in range(w) if px[x, y] > 128]
        if xs:
            out.append((xs[0], xs[-1]))
    return out


result = {}
for char in sorted({k.split("_")[0] for k in manifest if not k.startswith("_")}):
    meta = manifest.get(f"_meta_{char}")
    if not meta or not isinstance(meta.get("originX"), dict):
        continue
    views = {}
    for view, ox in meta["originX"].items():
        idle = f"{char}_{view}_idle"
        if idle not in manifest:
            continue
        m = manifest[idle]
        H, feet, cx = m["charHeightPx"], m["feetRatio"] * m["frameHeight"], ox * m["frameWidth"]
        first = next(frames(idle))
        band = extents(first, int(feet - 0.75 * H), int(feet - 0.35 * H))
        if not band:
            continue
        body = {"left": round((cx - statistics.median(l for l, _ in band)) / H, 4),
                "right": round((statistics.median(r for _, r in band) - cx) / H, 4)}
        entry = {"body": body}
        if char in melee:
            faces = 1 if view in ("back", "ne", "se") else -1
            reach = {}
            for anim in SWINGS:
                key = f"{char}_{view}_{anim}"
                if key not in manifest:
                    continue
                sm = manifest[key]
                sH, sfeet, scx = sm["charHeightPx"], sm["feetRatio"] * sm["frameHeight"], ox * sm["frameWidth"]
                best = 0.0
                for fr in frames(key):
                    for l, r in extents(fr, int(sfeet - 1.1 * sH), int(sfeet - 0.25 * sH)):
                        best = max(best, (r - scx) / sH if faces > 0 else (scx - l) / sH)
                reach[anim] = round(best, 4)
            entry["faces"] = "right" if faces > 0 else "left"
            entry["reach"] = reach
        views[view] = entry
    if views:
        result[char] = views

json.dump({"generatedBy": "tools/melee_reach/measure.py", "melee": melee, "chars": result},
          open(OUT, "w", encoding="utf-8", newline="\n"), indent=1, sort_keys=True)
print("wrote", OUT)
for c in melee:
    for v, e in result.get(c, {}).items():
        print(c, v, e["body"], e.get("faces"), e.get("reach"))
for c in ("skeleton", "gargoyle", "zombie"):
    print("body", c, {v: e["body"] for v, e in result.get(c, {}).items()})
