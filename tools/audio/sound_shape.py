#!/usr/bin/env python3
"""sound_shape.py - print the loudness envelope of every battle sound the game
plays, as JSON on stdout, for tests/tools/soundPeaks.test.ts.

WHY THIS EXISTS. A battle sound starts with its event - a hit's sound with its
number - and at 2x/3x the next turn follows within a few hundred ms. Fourteen
of them came to their loudest 0.3 to 1.5 s in (hex.hit 1.06 s, curse.cast
1.46 s): the hit was heard after the number, and at a faster battle the fade
into the next turn took the peak itself (2026-10-05). They were re-cut in
tools/audio/battle_sfx.json; this is what keeps the files that way. The gate is
vitest and the files are Ogg Vorbis, which only Python (soundfile) reads here.

It reads web/public/audio's files - the ones the game ships, not a rebuild -
for every entry of battle_sfx.json that is not preview_only, and reports each
one's role and its 50 ms RMS every 10 ms. It deliberately computes NO peak and
no verdict: the test does that, in another language.

    python tools/audio/sound_shape.py
"""
from __future__ import annotations

import json
import os

import numpy as np
import soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
WINDOW_S, STEP_S = 0.050, 0.010


def envelope(path: str) -> list[float]:
    x, sr = sf.read(path, always_2d=True, dtype="float64")
    x = x.mean(axis=1)
    w = max(1, int(WINDOW_S * sr))
    rms = np.sqrt(np.convolve(x ** 2, np.ones(w) / w, "same"))
    return [round(float(v), 7) for v in rms[:: max(1, int(STEP_S * sr))]]


def main() -> int:
    spec = json.load(open(os.path.join(HERE, "battle_sfx.json"), encoding="utf-8"))
    files = [
        {"file": it["file"], "role": it["role"],
         "rms": envelope(os.path.join(REPO, "web", "public", "audio", it["file"]))}
        for it in spec["files"] if not it.get("preview_only")
    ]
    print("SOUND_SHAPE_JSON_BEGIN")
    print(json.dumps({"windowS": WINDOW_S, "stepS": STEP_S, "files": files}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
