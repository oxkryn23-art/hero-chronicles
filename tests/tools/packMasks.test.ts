/**
 * THE PACKER'S GREEN CHANNEL — the one step between a painted `elem_step` and
 * a shader that can read it.
 *
 * `tools/repack_sheets.py`'s `pack_masks` used to write an 8-bit GREYSCALE
 * sheet built from the mask render's red channel alone. The shader samples
 * `.r` and `.g` out of that one texture, and on an "L" PNG green IS red — so
 * a step painted in Blender never survived the trip, and every skin pixel read
 * as step 10 while everything else read as step 6. Nothing caught it: the gate
 * is vitest, the packer is Python, and the only existing check on a mask
 * (web/src/lib/spritePipeline.test.ts) looks at sheets that already shipped,
 * which is too late and says nothing about a sheet packed tomorrow.
 *
 * This test closes that gap. `tools/pack_masks_selftest.py` builds a synthetic
 * two-frame RGBA mask render in a temp directory — no .blend, no render tree,
 * no shipped sheet — runs the REAL `pack_masks` over it by importing the
 * module, and reports both the input it built and the channels that came back.
 * The arithmetic below is done here, in TypeScript, from that input: the
 * driver never computes an expectation, because a driver that checked its own
 * output would carry any bug in the packer straight into the answer.
 *
 * IT NEEDS PYTHON, WITH numpy AND Pillow, AND IT FAILS HARD WITHOUT THEM.
 * There is no `skipIf` here on purpose. A test that goes green by not running
 * is exactly the failure this file was written against — it would report a
 * working packer on every machine that cannot run the packer at all, which is
 * every machine where the bug could next be introduced unnoticed. Anyone who
 * can repack sprites already has this interpreter; if the gate cannot find
 * one, that is a fact worth stopping for, and the failure message says which
 * candidates were tried and what each one was missing.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const DRIVER = join(REPO, "tools", "pack_masks_selftest.py");
const PACKER = join(REPO, "tools", "repack_sheets.py");

/** Printed by the probe below; anything else means we did not find Python. */
const PROBE_OK = "PACK_MASKS_PROBE_OK";
const PROBE = `import numpy, PIL; print("${PROBE_OK}")`;

/**
 * Candidate interpreters, in the order worth trying on the machines this repo
 * is built on. `python3` is LAST and deliberately not trusted by name: on
 * Windows a `python3.exe` stub ships on PATH that prints "Python was not
 * found" and exits 9009. So every candidate is *run*, and only one that exits
 * 0 AND prints the marker counts — resolving on PATH proves nothing.
 */
const CANDIDATES = [process.env.PACK_MASKS_PYTHON, process.env.PYTHON, "python", "py", "python3"]
  .filter((c): c is string => !!c)
  .map((c) => {
    const [cmd = "", ...args] = c.trim().split(/\s+/);
    return { cmd, args };
  })
  .filter((c) => c.cmd.length > 0);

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
    const why = (r.stderr || r.stdout || "").trim().split("\n")[0] || `exit ${r.status}`;
    tried.push(`${label}: ${why}`);
  }
  throw new Error(
    "no Python with numpy and Pillow, so tools/repack_sheets.py cannot be exercised.\n" +
      tried.map((t) => `  - ${t}`).join("\n") +
      "\nInstall them (`python -m pip install numpy Pillow`), or point PACK_MASKS_PYTHON\n" +
      "at an interpreter that has them. This test does not skip: the packer writes the\n" +
      "mask sheets the elemental recolour reads, and an unrun check on it is the exact\n" +
      "silence that let a whole channel go missing.",
  );
}

type Report = {
  packer: string;
  stepByte: number;
  sheet: { name: string; mode: string; width: number; height: number; red: number[]; green: number[]; blue: number[] };
  input: {
    frameWidth: number;
    frameHeight: number;
    cols: number;
    rows: number;
    frames: { alpha: number[]; skin: number[]; step: number[] }[];
  };
};

let dir = "";
let report: Report;

beforeAll(() => {
  const py = resolvePython();
  dir = mkdtempSync(join(tmpdir(), "packmask-"));
  const r = spawnSync(py.cmd, [...py.args, DRIVER, "--out", dir], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) {
    throw new Error(
      `tools/pack_masks_selftest.py exited ${r.status}\n--- stderr ---\n${r.stderr}\n--- stdout ---\n${r.stdout}`,
    );
  }
  const marker = r.stdout.indexOf("SELFTEST_JSON_BEGIN");
  if (marker < 0) throw new Error(`the driver printed no report:\n${r.stdout}\n${r.stderr}`);
  report = JSON.parse(r.stdout.slice(marker).split("\n").slice(1).join("\n"));
});

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/**
 * Where sheet pixel (x, y) came from: the frame's channels, and the offset
 * inside them. Both lookups throw rather than returning undefined — a sheet
 * whose grid does not match the frames the driver reported is a broken
 * fixture, and quietly comparing `undefined` would read as a pass.
 */
function source(x: number, y: number, inp: Report["input"]) {
  const { frameWidth: fw, frameHeight: fh, cols } = inp;
  const idx = Math.floor(y / fh) * cols + Math.floor(x / fw);
  const f = inp.frames[idx];
  if (!f) throw new Error(`sheet pixel (${x},${y}) wants frame ${idx}; the driver reported ${inp.frames.length}`);
  return { f, at: (y % fh) * fw + (x % fw) };
}

/** One byte out of a reported channel, loudly. */
function at(a: number[], i: number): number {
  const v = a[i];
  if (v === undefined) throw new Error(`offset ${i} is outside a channel of ${a.length}`);
  return v;
}

describe("pack_masks writes the step into the mask sheet's green channel", () => {
  it("it was the shipped packer that ran, not a copy of it", () => {
    // The origin claim this whole file rests on. The driver imports
    // tools/repack_sheets.py and reports the __file__ that answered; a
    // reimplementation living next to the test would pass every assertion
    // below and prove nothing about what ships.
    expect(resolve(report.packer)).toBe(PACKER);
  });

  it("the packed mask is RGB, not greyscale", () => {
    // The bug, stated in one byte of metadata. An "L" sheet cannot hold a
    // second channel at all, so everything further down is unreachable.
    expect(report.sheet.mode, "an 'L' sheet means green was thrown away again").toBe("RGB");
  });

  it("red is the skin mask times the silhouette, byte for byte", () => {
    // Red carries the whole of the packer's OLD behaviour. If this moves, an
    // existing character's recolour moves with it — so it is checked against
    // the arithmetic itself, on every pixel, not sampled.
    const { sheet, input } = report;
    const bad: string[] = [];
    for (let y = 0; y < sheet.height; y++) {
      for (let x = 0; x < sheet.width; x++) {
        const { f, at: i } = source(x, y, input);
        const want = Math.floor((at(f.skin, i) * at(f.alpha, i)) / 255);
        const got = at(sheet.red, y * sheet.width + x);
        if (got !== want) bad.push(`(${x},${y}) red ${got} want ${want}`);
      }
    }
    expect(bad.slice(0, 8)).toEqual([]);
  });

  it("green is elem_step times the silhouette, byte for byte", () => {
    const { sheet, input } = report;
    const bad: string[] = [];
    for (let y = 0; y < sheet.height; y++) {
      for (let x = 0; x < sheet.width; x++) {
        const { f, at: i } = source(x, y, input);
        const want = Math.floor((at(f.step, i) * at(f.alpha, i)) / 255);
        const got = at(sheet.green, y * sheet.width + x);
        if (got !== want) bad.push(`(${x},${y}) green ${got} want ${want}`);
      }
    }
    expect(bad.slice(0, 8)).toEqual([]);
  });

  it("the painted byte arrives as 0x1A where the step was painted, and 0 where it was not", () => {
    // The assertion in the terms the designer paints in. 0x1A is what
    // tools/blender/README.md tells them to use for step 1 and what
    // elementRamp.ts's rampStepOf reads back as step 1; a sheet that carried
    // "some green" without carrying THAT byte would be a different step.
    const { sheet, input, stepByte } = report;
    let painted = 0;
    let leaked = 0;
    for (let y = 0; y < sheet.height; y++) {
      for (let x = 0; x < sheet.width; x++) {
        const { f, at: i } = source(x, y, input);
        const got = at(sheet.green, y * sheet.width + x);
        if (at(f.step, i) === stepByte && at(f.alpha, i) === 255) {
          expect(got, `step pixel (${x},${y}) came back ${got}`).toBe(stepByte);
          painted++;
        } else if (at(f.step, i) === 0 && got !== 0) {
          leaked++;
        }
      }
    }
    expect(painted, "the fixture painted no fully-opaque step pixel at all").toBeGreaterThan(0);
    expect(leaked, "green appeared where nothing was painted").toBe(0);
  });

  it("green is carried where red is 0 — the case a greyscale sheet cannot represent", () => {
    // The old sheet could not tell these apart: on an "L" PNG green equals red,
    // so a step painted on a NON-skin part came back as 0. This is the pixel
    // class that has to survive, named separately so that losing it fails with
    // the reason rather than as one line in a byte diff.
    const { sheet, stepByte } = report;
    let n = 0;
    for (let i = 0; i < sheet.green.length; i++) {
      if (sheet.green[i] === stepByte && sheet.red[i] === 0) n++;
    }
    expect(n, "no pixel carries a step while carrying no skin").toBeGreaterThan(0);
  });

  it("blue stays empty, so there is room for whatever the mask carries next", () => {
    expect(report.sheet.blue.some((v) => v !== 0)).toBe(false);
  });
});

/**
 * mask_snap — rounding a too-fine painted line up to a whole step.
 *
 * A painted region only survives the render and the downscale if its interior
 * is wide enough to keep its own value somewhere. dagerna's dagger ornaments
 * are a line on a blade carrying 5527 vertices, and one whole version of them
 * arrived in the packed sheet as ZERO pixels of step 5 — painted, rendered,
 * packed, invisible.
 *
 * So render_character.py marks a named prop in the mask's BLUE channel, and
 * the packer rounds the faint green up to a full step THERE and nowhere else.
 * Blue is cleared again before the sheet is written, which is why the test
 * above goes on holding untouched.
 *
 * THREE REGIONS, ONE PER OUTCOME, because two of the three conditions are easy
 * to drop and neither failure would look like anything:
 *
 *     blue 255, green 90  -> promoted (and its skin cleared)
 *     blue 255, green 40  -> below the threshold, untouched
 *     blue 100, green 90  -> not mostly prop, untouched
 */
describe("pack_masks snaps a marked prop, and only where it should", () => {
  let snap: Report & { snap: { threshold: number; faint: number; below: number; halfBlue: number; snapTo: number; blueMin: number } };
  let snapDir = "";

  beforeAll(() => {
    const py = resolvePython();
    snapDir = mkdtempSync(join(tmpdir(), "packsnap-"));
    const r = spawnSync(py.cmd, [...py.args, DRIVER, "--out", snapDir, "--snap"], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0) {
      throw new Error(`the snap fixture exited ${r.status}
${r.stderr}
${r.stdout}`);
    }
    const m = r.stdout.indexOf("SELFTEST_JSON_BEGIN");
    if (m < 0) throw new Error(`no report from the snap fixture:
${r.stdout}
${r.stderr}`);
    snap = JSON.parse(r.stdout.slice(m + "SELFTEST_JSON_BEGIN".length));
  }, 180_000);

  afterAll(() => { if (snapDir) rmSync(snapDir, { recursive: true, force: true }); });

  const count = (arr: number[], v: number) => arr.reduce((n, x) => n + (x === v ? 1 : 0), 0);

  it("rounds a faint trace on the prop up to a whole step", () => {
    const n = count(snap.sheet.green, snap.snap.snapTo);
    expect(n, `no pixel reached ${snap.snap.snapTo}`).toBeGreaterThan(0);
    // and the faint value it came from is gone from that region: what is left
    // at `faint` is the half-blue region, which must NOT have been promoted.
    expect(count(snap.sheet.green, snap.snap.faint), "the half-blue region was promoted too")
      .toBe(n);
  });

  it("leaves a trace BELOW the threshold exactly as it was", () => {
    expect(count(snap.sheet.green, snap.snap.below), "the below-threshold region moved")
      .toBeGreaterThan(0);
  });

  it("leaves a pixel that is only part prop alone", () => {
    // blue 100 is under the blueMin of 127 — half prop, half body. Promoting it
    // would push the recolour onto the body, which is the one thing this must
    // not do, and it is the condition easiest to forget.
    expect(snap.snap.halfBlue).toBeLessThan(snap.snap.blueMin);
    expect(count(snap.sheet.green, snap.snap.faint)).toBeGreaterThan(0);
  });

  it("clears the SKIN on a promoted pixel, or it would draw nothing", () => {
    // The shader multiplies by `1 - skin`. A pixel promoted to step 5 while
    // still marked skin passes the step gate and is then multiplied to zero —
    // right in the green channel, invisible on screen.
    expect(snap.sheet.red.some((v) => v !== 0), "skin survived on a promoted pixel").toBe(false);
  });

  it("still writes blue as empty", () => {
    // The channel is a working one, not a new contract: it exists between the
    // render pass and the packer and must not reach the shader.
    expect(snap.sheet.blue.some((v) => v !== 0)).toBe(false);
  });

  it("really exercised the packer, not a stub", () => {
    expect(snap.packer).toMatch(/repack_sheets\.py$/);
    expect(snap.snap.threshold).toBeGreaterThan(0);
  });
});

/**
 * THE BLUE CHANNEL, AND THE SILENCE IT USED TO SHIP IN.
 *
 * `mask_snap` marks a prop in the mask render's BLUE channel and the packer
 * rounds faint green up to a whole step THERE. The number it needs comes out
 * of the character's Blender config — and that lookup was `<char>.json`, which
 * hanca (Hanca1/2/3) and longbo (Longbo1/2) do not have. So for them the
 * render marked a prop, `_snap_threshold` answered 0, the promotion never ran,
 * blue was dropped with the rest of the channel, and the ornament shipped as
 * an interpolation nobody's step gate opens for. No error, no warning, a
 * finished sheet.
 *
 * Two halves fix that and both are tested here. The lookup now pairs configs
 * to a character by `out_dir` — the directory the render writes into and the
 * packer reads from — so a character's several configs are all found. And a
 * frame carrying the MARKER with no threshold resolved is a hard STOP with
 * nothing written.
 *
 * "CARRYING THE MARKER" IS NOT "HAVING BLUE IN IT", which is the part worth
 * getting right: three different things put blue into a mask frame and only
 * one of them is mask_snap. The old mask material emitted `skin` alone, so
 * blue is a copy of red — lena, grayet and memfis still have trees like that,
 * and a naive `blue > 127` reports 8852 px on lena's idle. A mesh in
 * `mask_protect` renders flat white, blue 255 AND red 255. The marker is
 * "blue says prop AND red says not skin", measured at 0 px on lena, grayet,
 * memfis and hanca-with-mask_protect, and 473 px on dagerna, who really does
 * use mask_snap.
 *
 * INVERSE-VERIFIED: dropping the `red < SNAP_BLUE_MIN` half makes the
 * greyscale fixture fail (the old material reads as a marker); dropping the
 * check entirely makes the orphan fixture fail (a marked sheet ships).
 */
type MarkerReport = {
  packer: string;
  marker: string;
  what: string;
  raised: boolean;
  message: string;
  sheetWritten: boolean;
  blueMin: number;
};

function runMarker(mode: string): MarkerReport {
  const py = resolvePython();
  const dir = mkdtempSync(join(tmpdir(), `packmarker-${mode}-`));
  try {
    const r = spawnSync(py.cmd, [...py.args, DRIVER, "--out", dir, "--marker", mode], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0) {
      throw new Error(`the ${mode} fixture exited ${r.status}\n${r.stderr}\n${r.stdout}`);
    }
    const m = r.stdout.indexOf("SELFTEST_JSON_BEGIN");
    if (m < 0) throw new Error(`no report from the ${mode} fixture:\n${r.stdout}\n${r.stderr}`);
    return JSON.parse(r.stdout.slice(m).split("\n").slice(1).join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("a mask_snap marker with no threshold is a refusal, not a shrug", () => {
  it("STOPS on a marked frame, and writes no sheet", () => {
    const r = runMarker("orphan");
    expect(r.raised, "the packer packed a marked sheet with nothing to snap it with").toBe(true);
    expect(r.sheetWritten, "it stopped but the sheet is on disk anyway").toBe(false);
    // The message has to say WHERE and HOW MUCH, or it is a wall to stare at.
    expect(r.message).toMatch(/mask_snap marker on \d+ of \d+ frames/);
    expect(r.message).toMatch(/mask_snap_threshold/);
    expect(r.message).toMatch(/_mask/);
  });

  for (const [mode, why] of [
    ["greyscale", "the OLD mask material emitted skin alone, so blue IS red"],
    ["protected", "a mesh in mask_protect renders flat white: blue 255 AND red 255"],
    ["faint", "blue under SNAP_BLUE_MIN is half a pixel of prop at its own silhouette"],
  ] as const) {
    it(`packs "${mode}" without complaint — ${why}`, () => {
      // Each of these is a real render tree today. A check that fired on them
      // would make every existing character unpackable, which is a worse
      // failure than the one being fixed.
      const r = runMarker(mode);
      expect(r.raised, `${mode} was refused: ${r.message.split("\n")[0]}`).toBe(false);
      expect(r.sheetWritten).toBe(true);
    });
  }

  it("really ran the shipped packer for these, too", () => {
    expect(resolve(runMarker("faint").packer)).toBe(PACKER);
  });

  // AND IT READS THE FRAMES AS RENDERED, not a resized copy of them.
  //
  // The mask frames are LANCZOS downscaled on the way into the sheet, and a
  // resampling neither preserves a marker nor refuses to invent one. Mohan's
  // pack was stopped on 2026-09-23 by a marker that exists in no rendered
  // frame of his — his config has no `mask_snap` at all — and that the resize
  // produced on 27 of his 1734 frames. That direction does not reduce to a
  // fixture: cropping the frame around the invented pixel and resizing the
  // crop produces nothing, so it belongs to the resize's phase across the
  // whole image.
  //
  // This is the OTHER direction, which is the one that matters: a real marker
  // one pixel wide is a quarter of a pixel at half the size and lands under
  // SNAP_BLUE_MIN, so a check reading the resized copy would let a marked prop
  // ship — which is the exact silence this whole block was built to end.
  //
  // INVERSE-VERIFIED: pointing the check back at the resized frames makes this
  // pack without complaint, 32 marker pixels in the render and 0 after the
  // downscale (max blue 116, under SNAP_BLUE_MIN's 127).
  it("STOPS on a marker the downscale washes out, because it reads the render", () => {
    const r = runMarker("diluted");
    expect(r.raised, "a marked prop packed because the resize had already erased the marker")
      .toBe(true);
    expect(r.sheetWritten).toBe(false);
    expect(r.message).toMatch(/mask_snap marker on \d+ of \d+ frames/);
  });
});
