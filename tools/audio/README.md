# Audio tools

| script | what it does |
|---|---|
| `master_music_loop.py` | masters a delivered music track into a seamless, loudness-matched Ogg loop |
| `battle_sfx.py` | builds the battle's spell sound effects from source recordings, per `battle_sfx.json`, and writes `web/public/audio/BATTLE_SFX.md` |
| `sound_shape.py` | prints the loudness envelope of every shipped battle sound as JSON, for `tests/tools/soundPeaks.test.ts` |

Requirements: Python with `numpy`, `scipy` and `soundfile` (libsndfile 1.1 or
newer, for Ogg Vorbis `compression_level`). No ffmpeg.

## Music loops

The audio engine loops the whole decoded buffer and nothing else. It does not
trim silence, pick loop points or level anything at run time, so a track that
was not mastered loops with whatever gap, click or loudness it was delivered
with. Sound effects and jingles are one-shots and do not need this.

The files listed in `web/public/audio/MANIFEST.md` ship exactly as delivered
(already cut, looped and levelled); a new copy of one of them is checked against
its md5 there, not re-mastered. Their level in the game is set by the music
channel (`MUSIC_CHANNEL` in `web/src/lib/audio/levels.ts`), not per file.

Any other track:

1. **Keep the delivered file.** Master from it, never from a previous master.
   It does not go into `web/public/audio/` itself.
2. **Find the tempo, the metre and the beat the last note starts on**, from
   the composer's project or by measuring. The loop must end on a bar line
   after the last note starts. That gives `--beats`.
3. **Run it:**

   ```
   python tools/audio/master_music_loop.py <delivered file> <name>.ogg --bpm <bpm> --beats <beats>
   ```

   It prints a before/after table and refuses (non-zero exit, no output file)
   if the decoded result has the wrong length, leading silence, a seam larger
   than ordinary sample steps, a header-only file, or a note still sounding
   right after the loop end.
4. **Listen to the seam** and the whole loop once. The numbers catch a click
   and a gap, not an encode that sounds worse.
5. **Put the `.ogg` in `web/public/audio/`** and set `file:` on its row in
   `web/src/lib/audio/cues.ts`.

### A track with its own fade-in and fade-out

Such a track has no bar to cut on: a loop of the whole file dips to silence at
every seam. Take the loop out of its steady middle instead:

- `--start-seconds S` starts the loop at S (after the fade-in);
- `--crossfade X` cross-fades the X seconds that follow the loop end over the
  loop's first X seconds (equal power), so the seam hands over to music that
  really follows. The "note still sounding" refusal does not apply here;
- `--beats` still counts whole beats, so the rhythm runs on across the seam.

Pick S and the length where the music on both sides of the seam is most alike.
The landing page's loop was made this way:

```
python tools/audio/master_music_loop.py landing.mp3 music_landing.ogg --bpm 63 --beats 84 --start-seconds 17.5 --crossfade 4 --target-lufs -20.0
```

`-20.0` LUFS rather than the default `-15.6` because the landing plays under the
same music channel level as the delivered loops.

### What it does, and the numbers it uses

| step | setting | why |
|---|---|---|
| cut | `--beats` beats at `--bpm`, after an `.mp3`'s 1105-sample LAME delay | a bar-exact loop keeps the rhythm across the seam |
| wrap | 1.5 s after the loop end mixed over its start, last 50 ms faded | the ring-out a continuous performance would have, instead of a gap |
| compress | 5 ms RMS detector, threshold = the loop's 90th percentile, 3:1, 6 dB knee, 3 ms attack, 120 ms release, run over two cycles | lowers transients, leaves the body |
| level | integrated -15.6 LUFS (BS.1770) by default, `--target-lufs` to change | every track at the same level |
| limit | -1 dBTP ceiling, 4x oversampled, 5 ms lookahead | a safety net; rarely touches anything after the level match |
| encode | Ogg Vorbis, `compression_level` 0.7, written in 65,536-frame blocks | smallest file that decodes sample-exact; libsndfile writing a long Vorbis stream in one call produces a header-only file |

**Why Ogg and not MP3.** Chromium decodes an MP3 without its LAME gapless header
with the encoder delay left in: 1105 samples of silence at the head of every
loop. Ogg Vorbis carries exact sample positions. `cues.ts` records the one
browser caveat (Safari before 17).

## Battle sound effects

```
python tools/audio/battle_sfx.py --src "<folder of source recordings>" [--src <another folder>]
```

`tools/audio/battle_sfx.json` has one entry per output file: its layers (source
file, `start`, `dur`), and optional shaping (pitch, reverse, stretch, filters,
fades, tail, shelf, drive). The script cuts and mixes the layers (never touching
the sources), fades and levels the result, writes it to `web/public/audio/` as
Ogg Vorbis, and regenerates `web/public/audio/BATTLE_SFX.md` with every file's
origin, cut, loudness and md5. To swap a sound, change its entry and run it
again. The source recordings are not in the repository.

`python tools/audio/sound_shape.py` reads the shipped files back; the test that
runs it checks that every battle sound reaches its peak right at its event.
