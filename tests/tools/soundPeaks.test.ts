/**
 * A BATTLE SOUND OPENS WITH ITS PEAK (2026-10-05).
 *
 * A hit's, a tick's or an effect's sound starts with its number; at 2x/3x the
 * next turn follows a few hundred ms later and whatever is still sounding is
 * faded then (web/src/lib/Battle.svelte, fadeTurnSounds). Fourteen sounds came
 * to their loudest 0.3 to 1.5 s in - hex.hit 1.06 s, curse.cast 1.46 s - so the
 * hit was heard after its number and, at a faster battle, the fade took the
 * peak itself. They were re-cut in tools/audio/battle_sfx.json (the run-up
 * before the peak cut, a 5 ms fade-in, the tail shortened); this keeps every
 * shipped file that way.
 *
 * Which sounds: every impact, tick and effect (they play with a number), every
 * hit and death voice (they play with the hit and the death take), and
 * the three casts whose peak came after the take's strike. The other casts are
 * left out on purpose: a swing or a charge swells towards the strike frame,
 * which comes later in the take, and starting it at its peak would put the
 * whoosh before the weapon moves.
 *
 * `tools/audio/sound_shape.py` reads the files the game ships (Ogg Vorbis,
 * which only Python reads here) and prints each one's 50 ms RMS every 10 ms.
 * The peak is found here, from those numbers - the driver computes nothing.
 *
 * IT NEEDS PYTHON WITH numpy AND soundfile, AND FAILS HARD WITHOUT THEM - as
 * tests/tools/packMasks.test.ts does, for the same reason: a check that goes
 * green by not running is the silence it is here to break.
 */
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { HAS_AUDIO } from "../pipelineSources";

const REPO = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const DRIVER = join(REPO, "tools", "audio", "sound_shape.py");

/**
 * A sound counts as at its peak once it is within this much of its loudest.
 * Not 1 dB: a sustained sound (the plague's wind) wavers by a dB or two the
 * whole way through, and its loudest 50 ms can come anywhere in it.
 */
const NEAR_DB = 2;
/** ...and it must get there within this long of starting. */
const BY_S = 0.25;
/** The casts held to it too: their peak came after the take's strike. */
const PEAK_FIRST_CASTS = new Set(["sfx_spell_curse_cast.ogg", "sfx_spell_plague_cast.ogg", "sfx_spell_water_wave_cast.ogg"]);

const PROBE_OK = "SOUND_SHAPE_PROBE_OK";
const PROBE = `import numpy, soundfile; print("${PROBE_OK}")`;
const CANDIDATES = [process.env.SOUND_SHAPE_PYTHON, process.env.PYTHON, "python", "py", "python3"]
  .filter((c): c is string => !!c)
  .map((c) => {
    const [cmd = "", ...args] = c.trim().split(/\s+/);
    return { cmd, args };
  })
  .filter((c) => c.cmd.length > 0);

/** Every candidate is run, not trusted by name (packMasks.test.ts: the Windows python3 stub). */
function resolvePython(): { cmd: string; args: string[] } {
  const tried: string[] = [];
  for (const c of CANDIDATES) {
    const r = spawnSync(c.cmd, [...c.args, "-c", PROBE], { encoding: "utf8" });
    const label = [c.cmd, ...c.args].join(" ");
    if (r.error && (r.error as NodeJS.ErrnoException).code === "ENOENT") {
      tried.push(`${label}: not on PATH`);
      continue;
    }
    if (r.status === 0 && (r.stdout ?? "").includes(PROBE_OK)) return c;
    tried.push(`${label}: ${(r.stderr || r.stdout || "").trim().split("\n")[0] || `exit ${r.status}`}`);
  }
  throw new Error(
    "no Python with numpy and soundfile, so the battle sounds cannot be read.\n" +
      tried.map((t) => `  - ${t}`).join("\n") +
      "\nInstall them (`python -m pip install numpy soundfile`), or point SOUND_SHAPE_PYTHON at one that has them.",
  );
}

type Report = { windowS: number; stepS: number; files: { file: string; role: string; rms: number[] }[] };
let report: Report;

beforeAll(() => {
  if (!HAS_AUDIO) return; // the pipeline's source files are not in this checkout
  const py = resolvePython();
  const r = spawnSync(py.cmd, [...py.args, DRIVER], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`tools/audio/sound_shape.py exited ${r.status}\n${r.stderr}\n${r.stdout}`);
  const marker = r.stdout.indexOf("SOUND_SHAPE_JSON_BEGIN");
  if (marker < 0) throw new Error(`the driver printed no report:\n${r.stdout}\n${r.stderr}`);
  report = JSON.parse(r.stdout.slice(marker).split("\n").slice(1).join("\n"));
}, 120000);

/** Seconds from the start until the RMS first comes within NEAR_DB of its loudest. */
function atPeak(rms: number[], stepS: number): number {
  const top = Math.max(...rms);
  const i = rms.findIndex((v) => v >= top * 10 ** (-NEAR_DB / 20));
  return i * stepS;
}

describe.skipIf(!HAS_AUDIO)("battle sounds open with their peak", () => {
  it("reads every sound the game ships, with an envelope", () => {
    expect(report.files.length).toBeGreaterThanOrEqual(81);
    for (const f of report.files) expect(f.rms.length, f.file).toBeGreaterThan(5);
  });

  it(`every impact, tick, effect and voice, and the casts listed, is at its peak within ${BY_S * 1000} ms`, () => {
    const held = report.files.filter((f) => ["impact", "tick", "effect", "voice-hit", "voice-death"].includes(f.role) || PEAK_FIRST_CASTS.has(f.file));
    expect(held.filter((f) => f.role.startsWith("voice-")).length, "the voices are held to it").toBeGreaterThanOrEqual(32);
    expect(held.length).toBeGreaterThan(30);
    for (const c of PEAK_FIRST_CASTS) expect(held.some((f) => f.file === c), `${c} is shipped`).toBe(true);
    const late = held
      .map((f) => ({ file: f.file, s: atPeak(f.rms, report.stepS) }))
      .filter((f) => f.s > BY_S)
      .map((f) => `${f.file} at ${f.s.toFixed(2)} s`);
    expect(late, "these come to their loudest too late").toEqual([]);
  });

  // After listening (2026-10-07): the voices rang on - every hit and death
  // voice was cut a fifth shorter. The shipped files, not the build list.
  // The death knight, a boss, may hit a little longer (the designer, 2026-10-08, third listening): 0.45 s
  // The grave digger's hits ring longer (the designer, 2026-10-11: "the hit longer - the animation is longer"; his hit
  // take is 1.3 s): 0.7 s
  const HIT_MAX_S: Record<string, number> = { deathknight: 0.45, gravedigger: 0.7 };
  // The bone golem's and the witch's deaths are longer as heard and approved (the designer, 2026-10-11 round 2:
  // "Bone golem: death B", "Witch: death (the low version)" - 1.75 s and 1.98 s)
  const DEATH_MAX_S: Record<string, number> = { deathknight: 2.0, bonegolem: 1.75, witch: 2.0 };
  it("every voice is short: a hit at most 0.34 s (the death knight's 0.45 s, the grave digger's 0.7 s), a death at most 1.25 s (his 2.0 s, the golem's and the witch's as approved)", () => {
    const voices = report.files.filter((f) => f.role === "voice-hit" || f.role === "voice-death");
    // 67: Mesna's hit b and Mohan's hit a were struck out after listening (2026-10-08), the skeleton's hit c after the fourth
    expect(voices.length).toBeGreaterThanOrEqual(67);
    const long = voices
      .map((f) => ({ f, s: f.rms.length * report.stepS })) // one value per step, the whole file
      .filter(({ f, s }) => s > (f.role === "voice-hit" ? (HIT_MAX_S[f.file.split("_")[2]!] ?? 0.34) : (DEATH_MAX_S[f.file.split("_")[2]!] ?? 1.25)) + 0.01)
      .map(({ f, s }) => `${f.file} ${s.toFixed(2)} s`);
    expect(long, "these ring on").toEqual([]);
  });
});
