"""Master a music track into a seamless, loudness-matched game loop (.ogg).

MANDATORY for every music file before it goes into web/public/audio/ — see
tools/audio/README.md. The engine loops the whole decoded buffer and nothing
else: it no longer trims silence or picks loop points, so whatever this script
writes is exactly what the player hears, every time round.

What it does, in order:
  1. CUT a bar-exact loop: `--beats` beats at `--bpm`, starting after the
     encoder delay of an .mp3 source (auto-detected) or at `--start-samples`.
  2. WRAP the ring-out: whatever sounds after the loop end (reverb, the last
     note's decay) is mixed back over the loop's start, so the seam carries
     the same tail it would in a continuous performance instead of a gap.
  3. COMPRESS transients, not the music: stereo-linked, soft-knee, 5 ms RMS
     detector, threshold at the loop's own 90th percentile, 3:1, 3 ms attack,
     120 ms release. Runs over the loop twice so its state at the seam is the
     steady one, not a cold start.
  4. MATCH loudness to `--target-lufs` (BS.1770 integrated, K-weighted, gated),
     so every track in the game sits at the same level.
  5. LIMIT to -1 dBTP (4x oversampled peak, 5 ms lookahead). At the default
     settings this rarely does anything.
  6. ENCODE Ogg Vorbis IN BLOCKS. libsndfile 1.2.2 writing a long Vorbis
     stream in one call produces a 4,333-byte file of headers and no audio,
     and says nothing. That is what the first delivered village .ogg was.
  7. VERIFY by decoding the result: exact length, no leading silence, a seam
     smaller than ordinary sample steps, and not header-only. Exits non-zero
     on any failure and prints before/after numbers either way.

Usage:
  python tools/audio/master_music_loop.py SRC OUT.ogg --bpm 108 --beats 208

The village track: 108 BPM, 4/4, last note on beat 206, so 208 beats (52
bars). Choosing --beats is the one musical decision: the loop must end on a
bar line AFTER the last note starts. The script refuses a loop end that cuts
a sounding note (see --max-tail-dbfs).
"""
import argparse
import math
import os
import sys

import numpy as np
import soundfile as sf
from scipy.ndimage import maximum_filter1d, minimum_filter1d, uniform_filter1d
from scipy.signal import lfilter, resample_poly

SILENCE = 0.002          # ~ -54 dBFS
LAME_DELAY = 1105        # 576 + 529 samples at the head of a decoded LAME mp3
BLOCK = 65536            # frames per libsndfile write — see step 6 above


# ---------------------------------------------------------------- measurement
def _rbj_high_shelf(G, Q, fc, sr):
    A = 10 ** (G / 40)
    w0 = 2 * math.pi * fc / sr
    al = math.sin(w0) / (2 * Q)
    c = math.cos(w0)
    b = [A * ((A + 1) + (A - 1) * c + 2 * math.sqrt(A) * al), -2 * A * ((A - 1) + (A + 1) * c),
         A * ((A + 1) + (A - 1) * c - 2 * math.sqrt(A) * al)]
    a = [(A + 1) - (A - 1) * c + 2 * math.sqrt(A) * al, 2 * ((A - 1) - (A + 1) * c),
         (A + 1) - (A - 1) * c - 2 * math.sqrt(A) * al]
    return np.array(b) / a[0], np.array(a) / a[0]


def _rbj_high_pass(Q, fc, sr):
    w0 = 2 * math.pi * fc / sr
    al = math.sin(w0) / (2 * Q)
    c = math.cos(w0)
    b = [(1 + c) / 2, -(1 + c), (1 + c) / 2]
    a = [1 + al, -2 * c, 1 - al]
    return np.array(b) / a[0], np.array(a) / a[0]


def integrated_lufs(x, sr):
    """ITU-R BS.1770-4 integrated loudness: K-weighting, 400 ms blocks, two gates."""
    b, a = _rbj_high_shelf(3.999843853973347, 0.7071752369554196, 1681.974450955533, sr)
    y = lfilter(b, a, x, axis=0)
    b, a = _rbj_high_pass(0.5003270373238773, 38.13547087602444, sr)
    y = lfilter(b, a, y, axis=0)
    win, hop = int(0.4 * sr), int(0.1 * sr)
    z = np.array([np.mean(y[s:s + win] ** 2, axis=0).sum() for s in range(0, len(y) - win + 1, hop)])
    l = -0.691 + 10 * np.log10(np.maximum(z, 1e-20))
    l = l[l > -70]
    rel = 10 * math.log10(np.mean(10 ** (l / 10))) - 10
    l = l[l > rel]
    return 10 * math.log10(np.mean(10 ** (l / 10)))


def db(v):
    return 20 * np.log10(np.maximum(v, 1e-12))


def short_rms(x, sr, ms):
    return np.sqrt(uniform_filter1d(np.mean(x ** 2, axis=1), max(1, int(ms / 1000 * sr)), mode="wrap"))


def true_peak_dbtp(x):
    return float(db(max(np.max(np.abs(resample_poly(x[:, c], 4, 1))) for c in range(x.shape[1]))))


def report(x, sr):
    r10 = db(short_rms(x, sr, 10))
    rms = math.sqrt(float(np.mean(x ** 2)))
    return {
        "integrated LUFS": integrated_lufs(x, sr),
        "true peak dBTP": true_peak_dbtp(x),
        "crest dB": float(db(np.max(np.abs(x)))) - float(db(rms)),
        "peaks over body dB (10ms RMS p99-p50)": float(np.percentile(r10, 99) - np.percentile(r10, 50)),
        "seconds": len(x) / sr,
    }


# ----------------------------------------------------------------- processing
def compress(x, sr, thr_db, ratio=3.0, knee_db=6.0, attack_ms=3.0, release_ms=120.0, rms_ms=5.0):
    over = db(short_rms(x, sr, rms_ms)) - thr_db
    slope = 1 / ratio - 1
    gr = np.where(over <= -knee_db / 2, 0.0,
                  np.where(over >= knee_db / 2, slope * over, slope * (over + knee_db / 2) ** 2 / (2 * knee_db)))
    aA = math.exp(-1 / (attack_ms / 1000 * sr))
    aR = math.exp(-1 / (release_ms / 1000 * sr))
    sm = np.empty_like(gr)
    y = 0.0
    for _ in range(2):  # pass 1 only warms the smoother up for the seam; pass 2 is kept
        for i in range(len(gr)):
            g = gr[i]
            y = aA * y + (1 - aA) * g if g < y else aR * y + (1 - aR) * g
            sm[i] = y
    return x * (10 ** (sm / 20))[:, None], sm


def limit(x, sr, ceiling_db, lookahead_ms=5.0):
    la = int(lookahead_ms / 1000 * sr)
    ceil = 10 ** (ceiling_db / 20)
    pad = 64
    over4 = np.max(np.abs(np.stack(
        [resample_poly(np.concatenate([x[-pad:, c], x[:, c], x[:pad, c]]), 4, 1)[4 * pad:-4 * pad:4]
         for c in range(x.shape[1])], axis=1)), axis=1)
    peak = np.maximum(np.max(np.abs(x), axis=1), over4[:len(x)])
    need = np.minimum(1.0, ceil / np.maximum(maximum_filter1d(peak, 2 * la + 1, mode="wrap"), 1e-12))
    g = uniform_filter1d(minimum_filter1d(need, 2 * la + 1, mode="wrap"), 2 * la + 1, mode="wrap")
    return x * g[:, None]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("src")
    ap.add_argument("out", help="output .ogg")
    ap.add_argument("--bpm", type=float, required=True)
    ap.add_argument("--beats", type=int, required=True, help="loop length in beats; end on a bar line after the last note")
    ap.add_argument("--start-samples", default="auto", help="'auto' skips a silent LAME delay on .mp3, else 0")
    ap.add_argument("--start-seconds", type=float, default=None,
                    help="start the loop here instead (a track that fades in: start after the fade)")
    ap.add_argument("--tail", type=float, default=1.5, help="seconds after the loop end wrapped over its start")
    ap.add_argument("--crossfade", type=float, default=0.0,
                    help="seconds: instead of adding the tail, cross-fade (equal power) the music that follows the "
                         "loop end into the loop's start - for a track with no clean ending to cut on")
    ap.add_argument("--target-lufs", type=float, default=-15.6, help="the village track's level; keep tracks equal")
    ap.add_argument("--vorbis-quality", type=float, default=0.7, help="libsndfile compression_level, 0 best .. 1 smallest")
    ap.add_argument("--max-tail-dbfs", type=float, default=-35.0,
                    help="refuse if the first 100 ms after the loop end is louder than this (a note is being cut)")
    args = ap.parse_args()

    x, sr = sf.read(args.src, always_2d=True, dtype="float64")
    loud = np.max(np.abs(x), axis=1) >= SILENCE
    if args.start_seconds is not None:
        start = int(round(args.start_seconds * sr))
    elif args.start_samples == "auto":
        start = LAME_DELAY if args.src.lower().endswith(".mp3") and not loud[:LAME_DELAY].any() else 0
    else:
        start = int(args.start_samples)
    L = int(round(args.beats * 60 / args.bpm * sr))
    print(f"source {args.src}: {sr} Hz, {x.shape[1]} ch, {len(x) / sr:.3f} s; loop starts at sample {start}, "
          f"{args.beats} beats @ {args.bpm} BPM = {L} samples ({L / sr:.4f} s)")
    if start + L > len(x):
        sys.exit(f"FAIL: the loop ({start + L} samples) is longer than the source ({len(x)})")

    after = x[start + L:start + L + int(0.1 * sr)]
    if args.crossfade > 0 and start + L + int(args.crossfade * sr) > len(x):
        sys.exit("FAIL: the source ends before the cross-fade after the loop end does")
    if not args.crossfade and len(after) and float(db(math.sqrt(float(np.mean(after ** 2))))) > args.max_tail_dbfs:
        sys.exit(f"FAIL: {db(math.sqrt(float(np.mean(after ** 2)))):.1f} dBFS right after the loop end — a note is still "
                 f"sounding there; end the loop on a later bar line (more --beats)")

    before = report(x[start:], sr)

    loop = x[start:start + L].copy()
    tail = x[start + L:start + L + int(args.tail * sr)].copy()
    if args.crossfade > 0:
        # Sample 0 of the loop follows its last sample, so it must BE the music that follows the loop end;
        # over the cross-fade that hands over to the loop's own start. Equal power: uncorrelated pads
        # keep their level through the seam.
        n = int(args.crossfade * sr)
        t = np.linspace(0, math.pi / 2, n)[:, None]
        loop[:n] = x[start + L:start + L + n] * np.cos(t) + loop[:n] * np.sin(t)
    elif len(tail):
        fade = min(len(tail), int(0.05 * sr))
        tail[-fade:] *= np.linspace(1, 0, fade)[:, None]
        loop[:len(tail)] += tail

    thr = float(np.percentile(db(short_rms(loop, sr, 5)), 90))
    print(f"compressing: threshold {thr:.1f} dBFS (90th percentile of 5 ms RMS), 3:1, knee 6 dB, 3 ms / 120 ms "
          f"(pure Python, about a minute)")
    y, gr = compress(loop, sr, thr)
    y *= 10 ** ((args.target_lufs - integrated_lufs(y, sr)) / 20)
    y = limit(y, sr, -1.2)

    tmp = args.out + ".part"
    with sf.SoundFile(tmp, "w", sr, y.shape[1], format="OGG", subtype="VORBIS",
                      compression_level=args.vorbis_quality) as f:
        data = y.astype(np.float32)
        for i in range(0, len(data), BLOCK):
            f.write(data[i:i + BLOCK])

    # ---- verify what a decoder hands back, not what we meant to write
    d, dsr = sf.read(tmp, always_2d=True, dtype="float64")
    size = os.path.getsize(tmp)
    steps = np.abs(np.diff(d, axis=0)).max(axis=1)
    jump = float(np.abs(d[-1] - d[0]).max())
    seam_pct = float(np.mean(steps < jump) * 100)
    lead = int(np.argmax(np.max(np.abs(d), axis=1) >= SILENCE))
    after_rep = report(d, dsr)
    problems = []
    if size < 64 * 1024:
        problems.append(f"{size} bytes — header-only output (the libsndfile Vorbis bug?)")
    if len(d) != L:
        problems.append(f"decoded length {len(d)} != loop length {L}")
    if lead > int(0.002 * sr):
        problems.append(f"{lead} samples of leading silence")
    if seam_pct > 95:
        problems.append(f"seam jump {jump:.4f} is larger than {seam_pct:.1f}% of all sample steps (audible click)")

    print(f"\n{'':42}{'before':>10}{'after':>10}")
    for k in before:
        print(f"{k:42}{before[k]:10.2f}{after_rep[k]:10.2f}")
    print(f"{'compressor gain reduction p50 / p99 dB':42}{float(np.percentile(-gr, 50)):10.2f}{float(np.percentile(-gr, 99)):10.2f}")
    print(f"{'seam jump percentile of sample steps':42}{'':>10}{seam_pct:10.1f}")
    print(f"{'file bytes':42}{os.path.getsize(args.src):10d}{size:10d}")

    if problems:
        os.remove(tmp)
        sys.exit("FAIL: " + "; ".join(problems))
    os.replace(tmp, args.out)
    print(f"\nOK: wrote {args.out}")


if __name__ == "__main__":
    main()
