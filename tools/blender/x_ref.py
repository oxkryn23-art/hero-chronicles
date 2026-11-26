"""Which horizontal reference the grounding pass pins - and nothing else.

Deliberately bpy-FREE so the decision can be exercised without Blender:
`python tools/blender/x_ref.py --self-test`. render_character.py imports it;
repack_sheets.py reads the same names out of a render's own _render_meta.json.

BACKGROUND (measured, not assumed)
----------------------------------
render_character.py's screen_uv() pins u = the world-X BBOX MIDPOINT of every
armature-modified mesh vertex. That is an EXTREMES-based statistic, so it
carries a prop exactly like a centroid does: one straw fibre or a swung axe
moves min_x/max_x, the correction then translates the WHOLE RIG to cancel it,
and the character's own feet slide across the screen. Measured on 17
characters' idles (native px, RES 1024), feet slide on screen if the grounding
pinned each candidate:

    char          bbox   p20_trim   mean   median   hips   feet   raw feet
    gargoyle     34.31      15.04  12.41    18.00  17.70   0.00       5.35
    longbo       19.87       1.16   0.89     2.36   0.71   0.00       0.00
    mohan        18.39       4.22   4.46     3.01   3.08   0.00       0.01
    witch        15.62       5.38   6.02     6.93   0.83   0.00       0.07
    flena     13.38      10.57  11.80    25.77   7.21   0.00       0.01
    dagerna      12.21      39.41  37.17    45.60  30.13   0.00       2.26
    lena         11.92       8.11   9.02     9.25  13.54   0.00       0.33
    mesna        10.47       8.89  14.17    24.01  28.85   0.00       0.47
    ryass         9.25       7.68   8.60     9.71  14.15   0.00       0.30
    grayet        8.69       2.45   1.85     1.72   1.08   0.00       0.04
    feekin        5.28       8.45   9.52    11.63   8.41   0.00       0.24
    gravedigger   5.02       1.09   1.30     2.00   1.20   0.00       0.10
    hanca         2.19       1.10   1.94     1.27   1.04   0.00       0.03
    zombie        0.76      32.57  29.31    33.78  34.71   0.00       0.56
    skeleton      0.67       7.89   7.09     8.47   7.59   0.00       0.49
    memfis   0.55       1.23   1.12     1.50   1.24   0.00       0.03
    deathknight   0.14       3.01   3.10     4.28   3.54   0.00       0.14

Characters made WORSE than today's bbox: p20_trim 6, mean 7, median 9,
hips 9, feet 0. Every mass-based statistic - trimmed or not - fails on the
characters whose body mass genuinely swings while the feet stay planted
(zombie 34.7px of hip sway, dagerna 30.1, mesna 28.9): pinning the mass
pins the one thing that IS moving and slides the feet instead. Only the
foot BONES are immune, because they are not geometry at all.

WHY "feet" IS NOT SAFE EVERYWHERE
--------------------------------
Feet are planted in idle (raw travel <=0.6px on 15 of 17 characters), but
they genuinely travel in one-shot takes - lena's dead 600px, dagerna's dead
309px, mohan's spell1 58px. Pinning those would delete the lunge and the
fall and slide the world instead. Hence AUTO: measure the take's own foot
travel first (bones only - cheap, no mesh evaluation) and fall back to bbox
whenever the feet are the thing that moves.
"""

MODES = ("bbox", "feet", "p20_trim", "auto")
DEFAULT_MODE = "bbox"

# Native render px of foot-bone travel, above which a take counts as one where
# the feet genuinely move and "auto" must NOT pin them. The measured gap is
# wide: every idle lands at <=5.35px, every dead/spell measured lands at
# >=3.61px but is typically tens to hundreds. 10 sits in that gap.
AUTO_THRESHOLD_PX = 10.0


def validate_mode(mode):
    """Config values are typos waiting to happen; a wrong one must not fall
    back to a default silently - that is how a character gets rendered
    against a reference nobody chose."""
    if mode not in MODES:
        raise ValueError(f'x_ref "{mode}" is not one of {MODES}')
    return mode


def resolve_mode(mode, feet_travel_px, threshold=AUTO_THRESHOLD_PX):
    """The concrete reference this job will use. Only "auto" ever looks at
    feet_travel_px; the three explicit modes are returned as-is so a config
    that pins one always gets it, whatever the take does.

    feet_travel_px: peak-to-peak screen travel of the foot bones across the
    take's own frames, in native render px, measured BEFORE any correction.
    """
    validate_mode(mode)
    if mode != "auto":
        return mode
    if feet_travel_px is None:
        return "bbox"
    return "bbox" if feet_travel_px > threshold else "feet"


def _self_test():
    checks = []

    def eq(name, got, want):
        checks.append((name, got == want, got, want))

    # The two synthetic takes: 12px of foot travel is over the threshold (a
    # lunge/fall - keep bbox, do not delete the motion), 0px is under it (a
    # planted idle - pin the feet).
    eq("auto/12px -> bbox", resolve_mode("auto", 12.0), "bbox")
    eq("auto/0px -> feet", resolve_mode("auto", 0.0), "feet")
    # Exactly at the threshold counts as planted (strictly-greater falls back).
    eq("auto/10px -> feet", resolve_mode("auto", 10.0), "feet")
    eq("auto/10.01px -> bbox", resolve_mode("auto", 10.01), "bbox")
    # A take we could not measure must not silently pin anything.
    eq("auto/None -> bbox", resolve_mode("auto", None), "bbox")
    # An explicit mode ignores the take entirely, in both directions.
    eq("feet/12px stays feet", resolve_mode("feet", 12.0), "feet")
    eq("bbox/0px stays bbox", resolve_mode("bbox", 0.0), "bbox")
    eq("p20_trim/0px stays p20_trim", resolve_mode("p20_trim", 0.0), "p20_trim")
    # A custom threshold is honoured.
    eq("auto/12px thr=20 -> feet", resolve_mode("auto", 12.0, threshold=20.0), "feet")
    # The default is the old behaviour, so an existing config renders the same.
    eq("default is bbox", DEFAULT_MODE, "bbox")
    # A typo raises rather than defaulting.
    try:
        validate_mode("p20trim")
        checks.append(("typo raises", False, "no raise", "ValueError"))
    except ValueError:
        checks.append(("typo raises", True, "ValueError", "ValueError"))

    bad = [c for c in checks if not c[1]]
    for name, ok, got, want in checks:
        print(f"  {'ok  ' if ok else 'FAIL'} {name:32s} got={got!r} want={want!r}")
    print(f"\n{len(checks) - len(bad)}/{len(checks)} passed")
    return 1 if bad else 0


if __name__ == "__main__":
    import sys
    if "--self-test" in sys.argv:
        raise SystemExit(_self_test())
    print(__doc__)
    print(f"modes: {MODES}\ndefault: {DEFAULT_MODE}\nauto threshold: {AUTO_THRESHOLD_PX}px")
