"""
Build the battle's spell sound effects from a folder of source recordings.

    python tools/audio/battle_sfx.py --src "<folder of source recordings>" [--src <another folder>]

`--src` may be given more than once: a layer's `src` is read from the first
folder that has it (extra sources kept beside the main folder, outside the
repository - each one's origin is in its entry's `why`).

Reads `tools/audio/battle_sfx.json` - one entry per file it writes - and for
each: cuts its layers out of their source files (never touching the sources),
mixes them, fades it in and out, levels it and writes it to `web/public/audio/`
as Ogg Vorbis. Then writes `web/public/audio/BATTLE_SFX.md`: every file, where
it came from, what was cut, how loud it came out and its md5.

To swap a sound: change its entry's layers (source path, `start`, `dur`) and
run this again.

An entry can also shape the sound: a layer's `pitch` (semitones, as a sampler
plays it faster or slower), `reverse` (its cut played backwards), `stretch` (its cut
made that many times as long at the same pitch), its own `lowpass_hz` / `highpass_hz`
(gentler, 2nd order - one layer's colour) and its own `fade_in` / `fade_out` (seconds: one
part of a source crossfaded into another without a click at the cut), the entry's `lowpass_hz` / `highpass_hz`,
`fade_in` (with `fade_in_curve` 2 for a soft swell), `fade_out`, and `tail_s`
/ `tail_mix` (a plain decaying tail); `shelf_hz` / `shelf_db` a high shelf
(above `shelf_hz` turned up or down by `shelf_db` - a gentler hand on the top
than a lowpass's cut), and `drive_db` a soft saturation (the sound pushed
`drive_db` into a tanh curve and brought back: fuller, rougher, louder in its
body - a shout from full lungs). An entry marked `preview_only` (a
candidate, an old take) is written only with --preview-dir, never into the
game. The cue table (web/src/lib/audio/spellCues.ts) names the
FILE, so nothing else changes.

LEVELS. A one-shot is levelled on its loudest 400 ms (BS.1770 momentary,
K-weighted - the same meter master_music_loop.py integrates over a loop),
because an integrated number over a 0.3 s file means nothing. The targets
are in the json, by role; they sit at the package's effects (web/public/audio
sfx_*: -9 to -23, median about -15 LUFS momentary max), and a battle plays
many of them, so an impact is -15, a cast -17, a battle cry -16, an effect
and a DoT tick -19. A hit is mostly its first few milliseconds, so at its
target its peak would often be over full scale: a lookahead limiter
(master_music_loop.py's, 4x oversampled, -1 dBTP) takes the peak down, by AT
MOST MAX_LIMIT_DB - past that the whole file is turned down instead and ends
under its target, which the table says, with how much the limiter took.

PEAK FIRST. An impact, a tick or an effect plays with its number, and at
2x/3x the next turn follows a few hundred ms later - so it must come to its
loudest within 250 ms of starting (as must the casts listed in the test).
Cut a late peak's run-up off (`start`), give it a short `fade_in` against a
click and shorten its tail (`dur`); tests/tools/soundPeaks.test.ts reads the
shipped files (through tools/audio/sound_shape.py) and fails otherwise.

Requirements: numpy, scipy, soundfile (libsndfile 1.1+, which also reads mp3).
"""
import argparse, hashlib, json, math, os, sys

import numpy as np
import soundfile as sf
from scipy.ndimage import maximum_filter1d, minimum_filter1d, uniform_filter1d
from scipy.signal import butter, lfilter, resample_poly, sosfilt

sys.path.insert(0, os.path.dirname(__file__))
from master_music_loop import _rbj_high_shelf, _rbj_high_pass  # noqa: E402

RATE = 44100
BLOCK = 65536          # libsndfile: write Ogg in blocks, one-call writes come out empty
PEAK_CEILING_DB = -1.0
MAX_LIMIT_DB = 6.0     # the most the limiter may take off a transient
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))


def momentary_max(x):
    b, a = _rbj_high_shelf(3.999843853973347, 0.7071752369554196, 1681.974450955533, RATE)
    y = lfilter(b, a, x, axis=0)
    b, a = _rbj_high_pass(0.5003270373238773, 38.13547087602444, RATE)
    y = lfilter(b, a, y, axis=0)
    win, hop = int(0.4 * RATE), int(0.05 * RATE)
    if len(y) < win:
        y = np.concatenate([y, np.zeros((win - len(y), y.shape[1]))])
    z = [np.mean(y[s:s + win] ** 2, axis=0).sum() for s in range(0, len(y) - win + 1, hop)]
    return -0.691 + 10 * math.log10(max(max(z), 1e-20))


def true_peak(x):
    pad = 64
    return np.max(np.abs(np.stack([resample_poly(np.concatenate([np.zeros(pad), x[:, c], np.zeros(pad)]), 4, 1)
                                   for c in range(x.shape[1])], axis=1)))


def limit(x, ceiling_db, lookahead_ms=5.0):
    """master_music_loop.limit for a one-shot: the edges are silence, not the loop's other end."""
    la = int(lookahead_ms / 1000 * RATE)
    ceil = 10 ** (ceiling_db / 20)
    pad = 64
    over4 = np.max(np.abs(np.stack(
        [resample_poly(np.concatenate([np.zeros(pad), x[:, c], np.zeros(pad)]), 4, 1)[4 * pad:-4 * pad:4]
         for c in range(x.shape[1])], axis=1)), axis=1)
    peak = np.maximum(np.max(np.abs(x), axis=1), over4[:len(x)])
    need = np.minimum(1.0, ceil / np.maximum(maximum_filter1d(peak, 2 * la + 1, mode="nearest"), 1e-12))
    g = uniform_filter1d(minimum_filter1d(need, 2 * la + 1, mode="nearest"), 2 * la + 1, mode="nearest")
    return x * g[:, None], float(-20 * math.log10(max(float(g.min()), 1e-12)))


def find(src_roots, rel):
    """The first of `src_roots` that has `rel`."""
    for root in src_roots:
        path = os.path.join(root, rel)
        if os.path.exists(path):
            return path
    raise SystemExit(f"{rel}: in none of {src_roots}")


def load(src_roots, layer):
    x, sr = sf.read(find(src_roots, layer["src"]), always_2d=True, dtype="float64")
    s0 = int(layer.get("start", 0) * sr)
    n = int(layer["dur"] * sr) if "dur" in layer else len(x) - s0
    x = x[s0:s0 + n]
    if layer.get("reverse"):
        x = x[::-1]  # played backwards (2026-10-08: a swell into the sound it leads to)
    if sr != RATE:
        g = math.gcd(RATE, sr)
        x = np.stack([resample_poly(x[:, c], RATE // g, sr // g) for c in range(x.shape[1])], axis=1)
    if layer.get("pitch"):
        # +n semitones = played 2^(n/12) faster (shorter and higher), as a sampler would
        up, down = int(round(1000 * 2 ** (-layer["pitch"] / 12))), 1000
        g = math.gcd(up, down)
        x = np.stack([resample_poly(x[:, c], up // g, down // g) for c in range(x.shape[1])], axis=1)
    if layer.get("stretch"):
        x = stretch(x, layer["stretch"])
    if layer.get("lowpass_hz"):
        x = sosfilt(butter(2, layer["lowpass_hz"], "low", fs=RATE, output="sos"), x, axis=0)
    if layer.get("highpass_hz"):
        x = sosfilt(butter(2, layer["highpass_hz"], "high", fs=RATE, output="sos"), x, axis=0)
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    # a layer's own fades (2026-10-11): one part of a source crossfaded into another without a click at the cut
    fi, fo = int(layer.get("fade_in", 0) * RATE), int(layer.get("fade_out", 0) * RATE)
    if fi:
        x[:fi] *= np.linspace(0, 1, min(fi, len(x)))[:, None]
    if fo:
        fo = min(fo, len(x))
        x[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 2
    return x[:, :2] * 10 ** (layer.get("gain_db", 0) / 20)


def stretch(x, factor, win_s=0.046):
    """Time-stretch (2026-10-08): `factor` times as long at the same pitch - WSOLA: overlapping
    windows laid out `factor` times further apart, each taken where it best continues the last."""
    win = int(win_s * RATE)
    hop = win // 2
    tol = win // 4
    mono = x.mean(axis=1)
    pad = np.zeros(win + 2 * tol + int(hop / factor) + 1)
    src = np.concatenate([mono, pad])
    srcx = np.concatenate([x, np.zeros((len(pad), x.shape[1]))])
    n_out = int(len(x) * factor)
    w = np.hanning(win)
    out = np.zeros((n_out + win, x.shape[1]))
    norm = np.zeros(n_out + win)
    prev = 0
    for k, at in enumerate(range(0, n_out, hop)):
        pos = 0
        if k:
            want = src[prev + hop:prev + hop + win]
            nominal = int(k * hop / factor)
            lo, hi = max(0, nominal - tol), min(len(mono) - 1, nominal + tol)
            pos = max(range(lo, hi + 1), key=lambda p: float(np.dot(src[p:p + win], want))) if hi > lo else min(nominal, len(mono) - 1)
        out[at:at + win] += srcx[pos:pos + win] * w[:, None]
        norm[at:at + win] += w
        prev = pos
    return out[:n_out] / np.maximum(norm[:n_out], 1e-3)[:, None]


def tail(y, seconds, mix):
    """A plain tail: the sound convolved with exponentially decaying noise (-60 dB at `seconds`), mixed in."""
    n = int(seconds * RATE)
    rng = np.random.default_rng(7)  # fixed: a rebuild writes the same file
    ir = rng.standard_normal(n) * np.exp(-6.9 * np.arange(n) / n)
    ir /= np.sqrt(np.sum(ir ** 2))
    wet = np.stack([np.convolve(y[:, c], ir) for c in range(y.shape[1])], axis=1)
    out = np.zeros((len(y) + n - 1, y.shape[1]))
    out[:len(y)] += y * (1 - mix)
    out += wet * mix
    return out


def build(src_root, item):
    parts = [(int(l.get("offset", 0) * RATE), load(src_root, l)) for l in item["layers"]]
    n = max(o + len(p) for o, p in parts)
    y = np.zeros((n, 2))
    for o, p in parts:
        y[o:o + len(p)] += p
    if item.get("lowpass_hz"):
        y = sosfilt(butter(4, item["lowpass_hz"], "low", fs=RATE, output="sos"), y, axis=0)
    if item.get("highpass_hz"):
        y = sosfilt(butter(2, item["highpass_hz"], "high", fs=RATE, output="sos"), y, axis=0)
    if item.get("shelf_hz"):
        b, a = _rbj_high_shelf(float(item.get("shelf_db", 0)), 0.7071, float(item["shelf_hz"]), RATE)
        y = lfilter(b, a, y, axis=0)
    if item.get("drive_db"):
        g = 10 ** (item["drive_db"] / 20)
        peak = float(np.max(np.abs(y))) or 1.0
        y = np.tanh(g * y / peak) / np.tanh(g) * peak
    if item.get("tail_s"):
        y = tail(y, item["tail_s"], item.get("tail_mix", 0.35))
    n = len(y)
    fi = int(item.get("fade_in", 0.003) * RATE)
    fo = int(item.get("fade_out", min(0.12, 0.3 * n / RATE)) * RATE)
    if fi:
        y[:fi] *= (np.linspace(0, 1, fi) ** item.get("fade_in_curve", 1))[:, None]
    if fo:
        y[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 2
    if item.get("mono", True):
        y = np.repeat(y.mean(axis=1, keepdims=True), 1, axis=1)
    before = momentary_max(y)
    y *= 10 ** ((item["target"] - before) / 20)
    # how far over the ceiling the peak is at the target; past MAX_LIMIT_DB the file is turned down
    over = 20 * math.log10(true_peak(y) + 1e-12) - PEAK_CEILING_DB
    held = over > MAX_LIMIT_DB
    if held:
        y *= 10 ** (-(over - MAX_LIMIT_DB) / 20)
    y, taken = limit(y, PEAK_CEILING_DB)
    return y, {"source_lufs": round(before, 1), "lufs": round(momentary_max(y), 1),
               "peak_dbfs": round(20 * math.log10(float(np.max(np.abs(y))) + 1e-12), 1),
               "limited_db": round(taken, 1),
               "seconds": round(len(y) / RATE, 3), "held_by_peak": held}


def write_ogg(path, y):
    """Write `y` as Ogg Vorbis - unless the file there already decodes to the same samples. libsndfile gives
    every Ogg stream a random serial number, so a rebuild would otherwise change the bytes of every file, and
    the diff would hide the one sound that changed."""
    tmp = path + ".tmp.ogg"
    with sf.SoundFile(tmp, "w", RATE, y.shape[1], format="OGG", subtype="VORBIS", compression_level=0.4) as f:
        for i in range(0, len(y), BLOCK):
            f.write(y[i:i + BLOCK])
    back, sr = sf.read(tmp, always_2d=True)
    if sr != RATE or abs(len(back) - len(y)) > RATE // 100:
        os.remove(tmp)
        raise SystemExit(f"{path}: decoded back {len(back)} frames at {sr} Hz, wrote {len(y)}")
    if os.path.exists(path):
        old, osr = sf.read(path, always_2d=True)
        if osr == sr and old.shape == back.shape and float(np.max(np.abs(old - back))) < 1e-6:
            os.remove(tmp)
            return False
    os.replace(tmp, path)
    return True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, action="append", help="the folder of source recordings (read only); more than one: the first that has a file")
    ap.add_argument("--json", default=os.path.join(HERE, "battle_sfx.json"))
    ap.add_argument("--out", default=os.path.join(REPO, "web", "public", "audio"))
    ap.add_argument("--preview-dir", default=None,
                    help="where entries marked preview_only (candidates, an old take) are written; skipped without it")
    args = ap.parse_args()
    spec = json.load(open(args.json, encoding="utf-8"))
    rows = []
    for item in spec["files"]:
        if item.get("preview_only") and not args.preview_dir:
            continue
        y, m = build(args.src, item)
        out = os.path.join(args.preview_dir if item.get("preview_only") else args.out, item["file"])
        changed = write_ogg(out, y)
        md5 = hashlib.md5(open(out, "rb").read()).hexdigest()
        if not item.get("preview_only"):
            rows.append((item, m, md5))
        flag = " (under its target: the peak)" if m["held_by_peak"] else ""
        print(f"{'*' if changed else ' '} {item['file']:34s} {m['seconds']:5.2f}s  {m['source_lufs']:6.1f} -> {m['lufs']:6.1f} LUFS  peak {m['peak_dbfs']:5.1f}  limited {m['limited_db']:4.1f} dB{flag}")
    with open(os.path.join(args.out, "BATTLE_SFX.md"), "w", encoding="utf-8", newline="\n") as f:
        f.write("# Battle spell sounds\n\n")
        f.write("Built by `tools/audio/battle_sfx.py` from `tools/audio/battle_sfx.json` out of a folder of\n"
                "source recordings outside the repository, which is read and never changed (each extra source's\n"
                "origin is in its battle_sfx.json entry). Levels: loudest 400 ms\n"
                "(BS.1770 momentary), peak held to -1 dBFS. Licence: none of the source files came with a\n"
                "licence or a readme - every one is **licence not verified** until its source is known\n"
                "(a name like `mixkit-*`, `freesound_community-*` or a pack name says where to look).\n\n")
        f.write("| file | role | seconds | LUFS (target) | peak dBFS | md5 | made from |\n|---|---|---|---|---|---|---|\n")
        for item, m, md5 in rows:
            made = "; ".join(f"`{l['src']}` {l.get('start', 0):.2f}s +{l.get('dur', 0):.2f}s" + (f" pitch {l['pitch']:+g}" if l.get("pitch") else "")
                             + (f" at {l['offset']:.2f}s" if l.get("offset") else "") for l in item["layers"])
            held = " - held by the peak" if m["held_by_peak"] else ""
            f.write(f"| {item['file']} | {item['role']} | {m['seconds']:.2f} | {m['lufs']} ({item['target']}){held} | "
                    f"{m['peak_dbfs']} | `{md5}` | {made} |\n")


if __name__ == "__main__":
    main()
