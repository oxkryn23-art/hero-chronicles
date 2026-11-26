#!/usr/bin/env python3
"""merge_step_paint_selftest.py - drive the REAL `tools/blender/step_paint`
over synthetic paint layers and print what came out, as JSON on stdout.

WHY THIS EXISTS. `merge_step_paint.py` is the step between six hand-painted
layers in Blender and the single `elem_step` the renderer reads, and it cannot
be exercised by anything in the gate: it needs bpy, it needs a 100 MB .blend,
and the files it would run on are on one machine. So the RULES live in
`step_paint.py` with no Blender in them, and this drives those rules over
layers built here - no .blend, no Blender, reproducible in a clean checkout.

THREE CONVENTIONS, one case each, because all three are in files the developer
has already painted and re-painting them is hours of their time:

    dagerna      `elem_step`, `elem_step.001`...    the step is in the FILL
    her dagger   `step5_dyka`                       fill BLACK, step in the NAME
    hanca etc.   `step1_vlasy`, `step_lemy`,        name and fill agree, or only
                 `step3_vousy`                      the fill, or they DISAGREE

plus the refusals: a step nobody paints, a layer that says nothing, and a fold
that comes out empty.

IT DELIBERATELY COMPUTES NO EXPECTATION. It reports the layers it built and
the steps that came back, and `tests/tools/mergeStepPaint.test.ts` does the
arithmetic independently, in another language, against the palette exported by
`web/src/lib/combat/elementRamp.ts`. A driver that both built the expectation
and checked it would pass just as happily with the tool's own bug copied into
it.

    python tools/merge_step_paint_selftest.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "blender"))
import step_paint as sp                                    # noqa: E402 - the real thing

N_VERTS = 40


def layer(name: str, fill_hex: str | None, part: list[int], erased: list[int] | None = None):
    """One synthetic paint layer, in the form the Blender driver hands over.

    `fill_hex` is the sRGB the developer would type into Blender's Hex field;
    None means the layer is white-on-black, which is how the dagger's are
    painted. `part` is white, `erased` is black, everything else is the fill.
    """
    erased = erased or []
    base = sp.hex_to_linear(fill_hex) if fill_hex else (0.0, 0.0, 0.0)
    cols = [base] * N_VERTS
    for i in erased:
        cols[i] = (0.0, 0.0, 0.0)
    for i in part:
        cols[i] = (1.0, 1.0, 1.0)
    return {"name": name, "fill_hex": fill_hex, "part": sorted(part), "erased": sorted(erased),
            "colours": cols}


def run(case_name: str, specs: list[dict]) -> dict:
    layers, bad = [], []
    for s in specs:
        ly = sp.Layer("Body", s["name"], s["colours"])
        if ly.problem:
            bad.append({"layer": s["name"], "problem": ly.problem})
            continue
        layers.append(ly)
    out = {
        "case": case_name,
        "nVerts": N_VERTS,
        "input": [{k: v for k, v in s.items() if k != "colours"} for s in specs],
        "refused": bad,
        "classified": [
            {"name": ly.name, "step": ly.step, "byName": ly.by_name, "byFill": ly.by_fill,
             "conflict": ly.conflict, "fill": sp.linear_to_hex(ly.fill) if ly.fill else None,
             "part": len(ly.part), "erased": ly.erased}
            for ly in layers
        ],
    }
    if layers:
        steps, overlaps = sp.merge(layers, N_VERTS)
        out["steps"] = steps
        out["overlaps"] = [{"a": a, "b": b, "stepA": sa, "stepB": sb, "n": n}
                           for (a, b, sa, sb), n in sorted(overlaps.items())]
        out["colours"] = [sp.linear_to_hex(c) for c in sp.colours_for(steps)]
    else:
        out["steps"] = None
    return out


CASES = [
    # dagerna's body: Blender's own auto-suffixes, so NOTHING is in the names.
    # Every step has to come out of the fill.
    ("dagerna-fill-only", [
        layer("elem_step", "#1A1A1A", part=[0, 1, 2, 3]),
        layer("elem_step.001", "#333333", part=[10]),
        layer("elem_step.002", "#666666", part=[20, 21]),
        layer("elem_step.003", "#808080", part=[30, 31, 32]),
    ]),
    # dagerna's dagger: white on black, no fill to read at all. The name is the
    # only thing that says step 5, and two versions of the same part coexist.
    ("dagger-name-only", [
        layer("step5_dyka", None, part=[5, 6]),
        layer("step5_dykav2", None, part=[5, 6, 7, 8]),
    ]),
    # hanca and longbo: a name that agrees, a name with no digit in it at all
    # (`step_lemy` - the underscore is not a digit, so the fill decides), and a
    # layer that overlaps the first.
    ("hanca-longbo-mixed", [
        layer("step1_vlasy", "#1A1A1A", part=[0, 1, 2, 3, 4], erased=[39]),
        layer("step2_oci", "#333333", part=[7]),
        layer("step4_ozdoby", "#666666", part=[12, 13]),
        layer("step_lemy", "#808080", part=[3, 4, 20, 21, 22]),   # 3 and 4 overlap step 1
    ]),
    # feekin: the name says 3, the fill says 2. The designer's rule is that the
    # NAME wins - a name is written down, a fill is picked out of a colour
    # wheel, and this one is a known slip.
    ("feekin-name-beats-fill", [
        layer("step1_vlasy", "#1A1A1A", part=[0]),
        layer("step3_vousy", "#333333", part=[1, 2, 3]),
    ]),
]

REFUSALS = [
    # A step nobody paints. 6 is what an unpainted vertex already means and 7
    # does not exist, so both are refusals rather than clamps.
    ("step-outside-1-5", [layer("step7_nothing", "#808080", part=[0, 1])]),
    ("step-6-is-not-painted", [layer("step6_rest", "#999999", part=[0, 1])]),
    # Nothing to read: no digit in the name, and a fill that is not a paint
    # colour. "Nearly #666666" is refused rather than rounded.
    ("no-step-anywhere", [layer("scratch", "#5E5E5E", part=[0, 1])]),
    # A coloured fill is somebody's scratch pad, not a step.
    ("coloured-fill", [layer("notes", "#804020", part=[0, 1])]),
]


def folded_output():
    """What a FOLDED `elem_step` holds: black, and the paint colours. No white.

    This is the layer a second run has to recognise as its own, or the most
    ordinary thing there is - fold, notice a part is missing, paint it, fold
    again - stops with "this layer says no step".
    """
    cols = [(0.0, 0.0, 0.0)] * N_VERTS
    for i, step in ((0, 1), (1, 1), (10, 2), (20, 4), (30, 5)):
        cols[i] = sp.PAINT_LINEAR[step]
    return cols


def output_detection():
    """`looks_like_output` told apart from the part layer it shares a NAME with."""
    part_named_elem_step = layer("elem_step", "#1A1A1A", part=[0, 1, 2])["colours"]
    return [
        {"what": "a folded elem_step: black plus paint colours, no white",
         "isOutput": sp.looks_like_output(folded_output())},
        {"what": "dagerna's own part layer, also called elem_step, with white in it",
         "isOutput": sp.looks_like_output(part_named_elem_step)},
        {"what": "a part layer painted white on black (the dagger's)",
         "isOutput": sp.looks_like_output(layer("step5_dyka", None, part=[5, 6])["colours"])},
        {"what": "an all-black layer nobody painted",
         "isOutput": sp.looks_like_output([(0.0, 0.0, 0.0)] * N_VERTS)},
    ]


def orphan_report():
    """`describe_orphans` over the real case it was written for.

    hanca's Hanca3.blend held five unused duplicates of one 4096x4096 texture;
    saving it dropped them and the file went from 154 MB to 66 MB with nothing
    to say why. The five sizes here are the ones measured in that file.
    """
    items = [("images", f"Meshy_AI__0902194321_texture.png.{i:03d}", 17607993) for i in range(1, 6)]
    items += [("meshes", "orphan_mesh", 0), ("materials", "orphan_material", 0)]
    n, total, lines = sp.describe_orphans(items, limit=3)
    full_n, full_total, full_lines = sp.describe_orphans(items, limit=99)
    return {"items": items, "limited": {"count": n, "bytes": total, "lines": lines},
            "full": {"count": full_n, "bytes": full_total, "lines": full_lines}}


def main() -> int:
    report = {
        "module": str(Path(sp.__file__).resolve()),
        "paint": sp.RAMP_LEVEL_PAINT,
        "paintable": list(sp.PAINTABLE),
        "cases": [run(name, specs) for name, specs in CASES],
        "refusals": [run(name, specs) for name, specs in REFUSALS],
        "outputDetection": output_detection(),
        "orphans": orphan_report(),
    }
    print("SELFTEST_JSON_BEGIN")
    print(json.dumps(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
