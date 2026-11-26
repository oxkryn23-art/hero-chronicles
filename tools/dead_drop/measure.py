"""How far each frame of a death take must be drawn DOWN so the corpse lies on
the ground instead of hanging over it.

    python tools/dead_drop/measure.py            # writes web/src/lib/combat/deadDrop.json
    python tools/dead_drop/measure.py --strips D  # also before/after strips into D

WHY. render_character.py's grounding pass pins every frame's LOWEST point to the
ground line. That is right while a figure stands. A death take ends lying down,
seen by a camera 10 degrees above the floor, and then the lowest point on screen
is whatever lies NEAREST the camera: the witch's staff, the death knight's sword,
the gargoyle's tail. That tip is pinned to the floor and the body, lying behind
it, is drawn above the ground line - "the corpse falls, then rises and hangs in
the air" (the designer, 2026-10-11). The witch's take is the plainest case: at
frame 22 she lies on the ground, at frame 23 her staff swings down toward the
camera and the whole body pops up ~90 px.

WHAT. The GROUND is where the figure stands in its idle: the idle sheet's feet
(the median lowest row of its frames) - the row the scene puts on the shadow's
anchor, 1-2 px over feetRatio's row (2026-10-12, the designer: "the ground is
where the feet touch the shadow in the idle stance, not the bottom of frame 0
or the tip of a sword or a scythe"). Frame 0 of a death take does not always
stand there: the lich's 6 px over it, Flena's 12, Mohan's back 18 under it -
the take began with a jump. drop[i] = ground - the body's bottom in frame i, the
body's bottom the HIGHEST of three estimates (a body is never drawn hanging on
something lower than itself):
  - the frame's lowest row: right while the figure stands on its feet;
  - on a LYING frame (LYING_BAND), the lowest row at least BODY_FRAC as wide as
    the frame's widest (a staff, a sword, a tail tip are narrow; a lying body
    is the widest thing there), as a suffix minimum over the take so a lying
    corpse never rises back;
  - for a sheet whose model has a prop of its own (MODEL_LIFT, blender_lift.py),
    the lowest row less how far the model's body stands over its prop;
  - for a sheet in THIN_PROP, the lowest row at least SHAFT_PX wide;
  - for a sheet with a model floor (MODEL_LIFT "floor", the gargoyle's tail),
    frame 0's lowest row moved down by how far the model's lowest point sinks.
Values are in PACKED-SHEET px, negative where a frame stands below the ground;
the scene multiplies by the sprite's scale.
"""
import json, sys, os
import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PACKED = os.path.join(ROOT, "web", "public", "sprites", "packed")
OUT = os.path.join(ROOT, "web", "src", "lib", "combat", "deadDrop.json")
ALPHA = 128
BODY_FRAC = 0.25
# A frame counts as LYING once its wide band (the rows at least BODY_FRAC wide)
# is at most this share of the standing figure's height (frame 0's alpha
# extent). Only a lying frame is measured; every other frame's raw drop is 0.
# Without the gate a standing figure with a wide prop - the lich's scythe and
# robe against two thin legs - measured its knees as the "body bottom" and
# sank into the floor 16 px while still on its feet.
LYING_BAND = 0.5
# A death take whose PROP - its own object in the model - is pinned to the floor
# on frames the figure still stands, kneels or sits: the lich's scythe from
# frame 6 on held his feet up to 89 px over the floor (2026-10-12, "the lich
# dies in the air"). blender_lift.py measures, per frame, how far the body
# stands over the prop on the model itself.
MODEL_LIFT = os.path.join(ROOT, "tools", "dead_drop", "model_lift.json")
# Sheets with a long thin prop that blender_lift.py cannot measure (their .blend
# does not match the sheet): Grayet's spear pinned his lying body 40-70 px up
# (frames 25-29). Their body's bottom is also the lowest row at least SHAFT_PX
# wide - a spear's shaft is 6-11 px across, his feet and his body 17 and more
# (standing he hung on it too, 30 px at frames 6 and 11).
THIN_PROP = {"grayet_back_dead", "grayet_front_dead"}
SHAFT_PX = 14


def frames_of(key, e):
    fw, fh, cols, n = e["frameWidth"], e["frameHeight"], e["cols"], e["frames"]
    a = np.array(Image.open(os.path.join(PACKED, key + ".png")).getchannel("A"))
    return [a[(i // cols) * fh:(i // cols + 1) * fh, (i % cols) * fw:(i % cols + 1) * fw] for i in range(n)]


def idle_ground(key, manifest):
    """The row the idle's feet stand on: the median lowest row of its frames."""
    idle = key[:-len("_dead")] + "_idle"
    return int(np.median([bottom(f) for f in frames_of(idle, manifest[idle])]))


def bottom(f):
    ys = np.where((f > ALPHA).any(1))[0]
    return int(ys.max())


def drops_of(frames, ground, above=None, thin=False, floor=None):
    ys0 = np.where((frames[0] > ALPHA).any(1))[0]
    stand_h = max(1, int(ys0.max() - ys0.min())) if len(ys0) else 1
    low, wide = [], []
    for i, f in enumerate(frames):
        b = bottom(f)
        w = (f > ALPHA).sum(1)
        rows = np.where(w >= BODY_FRAC * max(1, w.max()))[0]
        is_lying = len(rows) and (rows.max() - rows.min()) <= LYING_BAND * stand_h
        low.append(ground - b if above is None else max(ground - b, ground - (b - above[i])))
        if floor is not None:
            low[-1] = max(low[-1], ground - bottom(frames[0]) + floor[i])
        if thin:
            body = np.where(w >= SHAFT_PX)[0]
            if len(body):
                low[-1] = max(low[-1], ground - int(body.max()))
        wide.append(ground - int(rows.max()) if is_lying else ground - b)
    # a lying corpse never rises back: the wide band's drop is the least of itself and every later frame's
    # (a standing frame counts with its lowest row, so one frame that only LOOKS lying - a staff held flat -
    # is outvoted by the frames after it)
    wide = list(np.minimum.accumulate(wide[::-1])[::-1])
    return [int(max(l, y)) for l, y in zip(low, wide)]


def strip(key, e, frames, drops, path):
    fw, fh = e["frameWidth"], e["frameHeight"]
    g = idle_ground(key, json.load(open(os.path.join(PACKED, "manifest.json"))))
    idx = list(range(0, len(frames), 3)) + [len(frames) - 1]
    s = 0.5
    w, h = int(fw * s), int((fh + max(0, max(drops))) * s)
    img = Image.new("RGBA", (w * len(idx), h * 2), (55, 65, 55, 255))
    d = ImageDraw.Draw(img)
    for row, shift in ((0, False), (1, True)):
        for k, i in enumerate(idx):
            f = Image.fromarray(frames[i]).convert("L")
            src = Image.open(os.path.join(PACKED, key + ".png"))
            cols = e["cols"]
            cell = src.crop(((i % cols) * fw, (i // cols) * fh, (i % cols + 1) * fw, (i // cols + 1) * fh)).resize((w, int(fh * s)))
            y = row * h + (int(drops[i] * s) if shift else 0)
            d.line([(k * w, row * h + g * s), ((k + 1) * w, row * h + g * s)], fill=(210, 60, 60, 255))
            img.alpha_composite(cell, (k * w, y))
            d.text((k * w + 3, row * h + 3), f"{i}{' +%d' % drops[i] if shift else ''}", fill=(255, 255, 0, 255))
    img.save(path)


def main():
    strips = sys.argv[sys.argv.index("--strips") + 1] if "--strips" in sys.argv else None
    manifest = json.load(open(os.path.join(PACKED, "manifest.json")))
    model = json.load(open(MODEL_LIFT))  # required: without it every prop hangs again
    lifts, floors = model["above"], model["floor"]
    out = {}
    for key in sorted(k for k in manifest if k.endswith("_dead")):
        e = manifest[key]
        frames = frames_of(key, e)
        ground = idle_ground(key, manifest)
        above = lifts.get(key)
        assert above is None or len(above) == len(frames), f"{key}: model_lift.json has {len(above)} frames, the sheet {len(frames)} - re-run blender_lift.py"
        drops = drops_of(frames, ground, above, key in THIN_PROP, floors.get(key))
        out[key] = drops
        print(f"{key:24s} ground {ground}  {' '.join(map(str, drops))}")
        if strips:
            os.makedirs(strips, exist_ok=True)
            strip(key, e, frames, drops, os.path.join(strips, key + ".png"))
    with open(OUT, "w", newline="\n") as fh:
        fh.write("{\n" + ",\n".join(f'  "{k}": {json.dumps(v, separators=(",", ":"))}' for k, v in out.items()) + "\n}\n")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
