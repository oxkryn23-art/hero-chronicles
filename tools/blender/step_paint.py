"""The RULES for reading step paint off a .blend, with no Blender in them.

`merge_step_paint.py` is the Blender driver: it opens the file, hands the
colours here, and writes back what comes out. Everything that can be got WRONG
lives in this module instead, because bpy cannot be imported outside Blender
and a rule nobody can test is a rule that drifts.

WHAT A PAINTED PART IS. The designer paints one colour attribute PER PART of
the costume: a layer filled with that step's own grey, the part itself painted
WHITE on top, and black wherever a stroke has to be taken back. Which step a
layer means is read from its NAME first (`step5_lemy` -> 5), and from its FILL
only as a fallback (`#808080` -> 5). The name wins on purpose: feekin's
`step3_vousy` carries the step-2 fill, which is a slip of the colour picker,
and the name is what the designer wrote down deliberately.

THREE CONVENTIONS EXIST IN THE FILES ALREADY PAINTED, and all three have to
keep working, because re-painting them is hours of the developer's time:

    dagerna's body    elem_step, elem_step.001, .002, .003   step from the FILL
    dagerna's dagger  step5_dyka, step5_dykav2, ...          fill BLACK, step from the NAME
    hanca, feekin     step1_vlasy, step2_oci, step5_lemy     name and fill agree
    longbo            step_lemy                              no digit; step from the FILL
    feekin            step3_vousy                            name and fill DISAGREE -> name

The output is one `elem_step` attribute holding the colour the packer and the
shader already agree on (`RAMP_LEVEL_PAINT`, web/src/lib/combat/elementRamp.ts).
"""
from __future__ import annotations

import re
from collections import Counter

# The sRGB hexes tools/blender/README.md 2c tells the developer to paint, and
# web/src/lib/combat/elementRamp.ts reads back. Step 6 is "the rest", which is
# what an unpainted vertex already means, so it is never painted - it is here
# so that a fill landing on it is REFUSED with the right reason rather than
# falling through as "no step at all".
RAMP_LEVEL_PAINT = {1: "#1A1A1A", 2: "#333333", 3: "#4D4D4D", 4: "#666666", 5: "#808080", 6: "#999999"}
PAINTABLE = (1, 2, 3, 4, 5)

#: A layer's own name decides the step when it contains `step` followed by a
#: digit. `step_lemy` does NOT match (an underscore is not a digit) and
#: `elem_step.003` does NOT match (a dot is not a digit) - both fall through to
#: the fill, which is what those two files rely on.
NAME_STEP = re.compile(r"step(\d+)", re.IGNORECASE)

#: A vertex belongs to the part when it is brighter than half. Every paint fill
#: sits below that with room to spare - the brightest, step 6, is 0.319 in
#: linear light - so the two classes cannot touch.
PART_AT = 0.5
#: Black: the stroke was taken back here. It has to sit BELOW step 1, which is
#: 0.0103 in linear light - the hexes are sRGB and their linear values are far
#: darker than they read. At the obvious 0.05 this swallowed steps 1 and 2
#: whole: their fills counted as "erased", `fill_of` skipped them, and a file
#: painted dagerna's way (the step only in the fill) lost its hair and its eyes
#: silently. Caught by the synthetic fixture, never by a render.
ERASED_BELOW = 0.004
#: How far either side of PART_AT counts as nobody's idea of a decision. These
#: are REPORTED, not refused: an antialiased brush edge leaves a few, and a
#: layer painted at half opacity leaves thousands.
AMBIGUOUS = (0.35, 0.65)
#: How close a fill has to sit to a paint colour, in linear light. The closest
#: two paint colours are 0.0228 apart, so this cannot reach the wrong one.
FILL_TOLERANCE = 0.005
#: A fill has to be GREY. A coloured layer is somebody's scratch pad.
GREY_WITHIN = 0.01


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def linear_to_srgb(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def hex_to_linear(h: str):
    h = h.lstrip("#")
    return tuple(srgb_to_linear(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


def linear_to_hex(rgb) -> str:
    return "#" + "".join(f"{round(max(0.0, min(1.0, linear_to_srgb(c))) * 255):02X}" for c in rgb[:3])


#: step -> the linear triple a Blender colour attribute holds for it.
PAINT_LINEAR = {s: hex_to_linear(h) for s, h in RAMP_LEVEL_PAINT.items()}


def step_from_name(name: str):
    """The step a layer's NAME declares, or None. Raises for a step nobody paints."""
    m = NAME_STEP.search(name)
    if not m:
        return None
    n = int(m.group(1))
    if n not in PAINTABLE:
        raise ValueError(
            f"'{name}' names step {n}, and only {PAINTABLE} are ever painted. Step 6 is "
            f"what an unpainted vertex already means, and outside 1-6 there is no step at all.")
    return n


def mean(c) -> float:
    return (c[0] + c[1] + c[2]) / 3.0


def is_part(c, at: float = PART_AT) -> bool:
    return mean(c) > at


def is_erased(c) -> bool:
    return max(c[0], c[1], c[2]) < ERASED_BELOW


def fill_of(colours):
    """The layer's FILL: the commonest colour that is not the part.

    Black is NOT excluded here, deliberately. A layer painted white on black -
    the dagger's - has black as its commonest colour, and black is not one of
    the paint colours, so `step_from_fill` returns None for it and the name has
    to supply the step. Excluding black instead would mean guessing at the next
    commonest colour, which on such a layer is an antialiased edge.
    """
    counts = Counter(tuple(round(v, 4) for v in c[:3]) for c in colours)
    for colour, _n in counts.most_common():
        if is_part(colour):
            continue
        return colour
    return None


def step_from_fill(fill):
    """The step a FILL means, or None when it means nothing.

    Nearest paint colour within FILL_TOLERANCE, and grey. A fill that is almost
    but not one of them is NOT quietly rounded: "nearly #666666" is far more
    likely to be a colour picked in the wrong space than a step.
    """
    if fill is None:
        return None
    if max(fill) - min(fill) > GREY_WITHIN:
        return None
    best, best_d = None, None
    for s, target in PAINT_LINEAR.items():
        d = max(abs(fill[i] - target[i]) for i in range(3))
        if best_d is None or d < best_d:
            best, best_d = s, d
    if best_d is None or best_d > FILL_TOLERANCE:
        return None
    return best


class Layer:
    """One painted attribute, classified.

    `problem` is SET rather than raised, so one run reports every bad layer in
    a file instead of stopping on the first. The developer is painting in
    Blender; a tool that makes them come back six times is a tool they stop
    running.
    """

    def __init__(self, mesh: str, name: str, colours, part_at: dict | None = None):
        self.mesh = mesh
        self.name = name
        self.problem = None
        self.by_name = None
        try:
            self.by_name = step_from_name(name)
        except ValueError as exc:
            self.problem = str(exc)
        self.fill = fill_of(colours)
        self.by_fill = step_from_fill(self.fill)
        self.step = self.by_name if self.by_name is not None else self.by_fill
        self.conflict = (self.by_name is not None and self.by_fill is not None
                         and self.by_name != self.by_fill)
        # PART_AT unless this step was given its own. A LOWER threshold takes
        # in the soft edge of a brush stroke - the band AMBIGUOUS reports and
        # 0.5 throws away - which is the difference between a moustache whose
        # bristles were painted at partial opacity being in the mask and not.
        # It is per STEP and not global on purpose: widening every layer at
        # once moves parts nobody asked about, and the report below prints the
        # value used so a run cannot be read without seeing it.
        self.part_at = (part_at or {}).get(self.step, PART_AT)
        self.part = [i for i, c in enumerate(colours) if is_part(c, self.part_at)]
        self.erased = sum(1 for c in colours if is_erased(c))
        lo, hi = AMBIGUOUS
        self.ambiguous = sum(1 for c in colours if lo < mean(c) <= hi)
        if self.problem is None and self.step is None:
            self.problem = (
                f"'{name}' on {mesh} says no step: its name holds no `step<N>` and its fill "
                f"{linear_to_hex(self.fill) if self.fill else '(none - it is white and black only)'} "
                f"is not one of {', '.join(RAMP_LEVEL_PAINT[s] for s in PAINTABLE)}. "
                f"Rename it `step<N>_<part>` or refill it.")
        elif self.problem is None and self.step not in PAINTABLE:
            self.problem = f"'{name}' on {mesh} resolves to step {self.step}, outside {PAINTABLE}."

    def describe(self) -> str:
        src = "name" if self.by_name is not None else "fill"
        fill = linear_to_hex(self.fill) if self.fill else "(white/black only)"
        return (f"{self.mesh}/{self.name}: step {self.step} from {src} "
                f"(name={self.by_name} fill={fill}->{self.by_fill}) "
                f"part={len(self.part)} erased={self.erased} ambiguous={self.ambiguous}"
                + (f" part_at={self.part_at}" if self.part_at != PART_AT else ""))


def merge(layers, n_verts: int, prefer=()):
    """Fold classified layers into one step per vertex.

    A vertex painted into two parts takes the LOWER step, because `level` is a
    "recolour everything at or below" gate: the lower step is the one that
    still recolours at both levels, so the part survives whichever level the
    developer picks later. Every overlap is returned, so it is a decision they
    can see rather than one this function made quietly.

    `prefer` names steps that win an overlap ANYWAY. It exists because the
    rule above is about which step survives a LEVEL, and that is not the same
    question as which part a vertex belongs to: mesna's beard and his hair are
    painted over each other where they meet, and "the lower wins" hands 417
    beard vertices to the hair. Empty is the rule as it was, and a preferred
    step is applied last, so two preferred steps still settle by the lower.
    """
    steps = [0] * n_verts
    owner = [None] * n_verts
    overlaps = Counter()
    # Preferred layers go LAST and overwrite, which is what makes them win.
    for layer in sorted(layers, key=lambda ly: (ly.step in prefer, ly.step)):
        for i in layer.part:
            if steps[i]:
                if steps[i] != layer.step:
                    overlaps[(owner[i], layer.name, steps[i], layer.step)] += 1
                if layer.step not in prefer:
                    continue                  # already lower: the lower one wins
            steps[i] = layer.step
            owner[i] = layer.name
    return steps, overlaps


def looks_like_output(colours) -> bool:
    """True when a layer is THIS TOOL'S OWN `elem_step`, not a painted part.

    The two are told apart by what they hold, not by what they are called -
    dagerna's part layers ARE named `elem_step`, `elem_step.001` and so on, so
    the name proves nothing. A part layer has WHITE in it, because white is how
    a part is marked. A folded output never does: it holds black and the paint
    colours and nothing else.

    Without this, folding a file a second time - after the developer adds one
    more part - reads the previous output as a layer with an unreadable fill
    and stops, which is a refusal for the most ordinary thing there is to do.
    """
    for c in colours:
        if is_part(c):
            return False
    for c in {tuple(round(v, 4) for v in c[:3]) for c in colours}:
        if is_erased(c):
            continue
        if step_from_fill(c) is None:
            return False
    return True


def describe_orphans(items, limit=8):
    """Summarise the datablocks a save is about to drop.

    WHY THIS IS REPORTED AT ALL. Blender does not write a datablock with zero
    users, so saving a file is also a purge of whatever nothing points at any
    more - and the designer sees only that their .blend got smaller. Measured:
    folding hanca's steps took Hanca3.blend from 154 MB to 66 MB, and the 88 MB
    were five unused duplicate copies of one 4096x4096 texture. Nothing in use
    was lost, but finding that out took a datablock census against a backup.
    A tool that shrinks somebody's file by half says so before it does it.

    `items` is (collection, name, bytes), where bytes is 0 when the size is not
    cheaply knowable - only images carry one. Returns (count, total_bytes,
    lines), largest first, with the tail collapsed into one line.
    """
    rows = sorted(items, key=lambda it: (-it[2], it[0], it[1]))
    total = sum(it[2] for it in rows)
    lines = [f"{c}/{n}" + (f" ({b / 1e6:.1f} MB)" if b else "") for c, n, b in rows[:limit]]
    if len(rows) > limit:
        rest = rows[limit:]
        rest_bytes = sum(it[2] for it in rest)
        lines.append(f"and {len(rest)} more"
                     + (f" ({rest_bytes / 1e6:.1f} MB)" if rest_bytes else ""))
    return len(rows), total, lines


def colours_for(steps):
    """Per-vertex linear RGBA for an `elem_step` attribute. Step 0 is black."""
    black = (0.0, 0.0, 0.0)
    return [tuple(PAINT_LINEAR.get(s, black)) + (1.0,) for s in steps]
