/**
 * NO VFX FRAME MAY TOUCH ITS OWN CELL EDGE.
 *
 * Every one of these sheets is drawn with the separated additive blend, and an
 * additive quad adds its whole rectangle. Artwork that runs off the edge of its
 * cell therefore stops in a straight line exactly where the cell does, and what
 * the player sees is a bright rectangle sitting on the fighter — not a flame,
 * a box. It is invisible in the strip, invisible in a texture viewer, and
 * obvious only in motion over a dark background, which is the worst place for
 * a defect to first appear.
 *
 * This is what keeps the rule: the outermost MARGIN pixels of every frame of every sheet must be
 * fully transparent.
 *
 * IT NEEDS PYTHON WITH Pillow, AND IT FAILS HARD WITHOUT IT — same reasoning
 * as tests/tools/packMasks.test.ts, whose Python resolution this copies: a
 * check that goes green by not running is the failure it was written against.
 * Pillow is the decoder this repo already has; nothing new was added to read a
 * PNG.
 */
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SHEETS } from "./spellVfx";

// From the working directory, not import.meta.url: vitest does not hand this
// file a file:// URL (the same note phaserRendering.test.ts carries). The web
// suite runs with `web/` as its cwd.
const REPO = resolve(process.cwd(), "..");
const DRIVER = join(REPO, "tools", "vfx_frame_edges.py");
const FX_DIR = join(REPO, "web", "public", "vfx", "fx");

/** How far in from each edge must be empty, in px. */
const MARGIN = 2;

const PROBE_OK = "VFX_EDGES_PROBE_OK";
const PROBE = `import PIL; print("${PROBE_OK}")`;

/**
 * Candidates in the order worth trying here. `python3` is LAST and not
 * trusted by name: on Windows a `python3.exe` stub ships on PATH that prints
 * "Python was not found" and exits 9009, so every candidate is RUN and only
 * one that exits 0 and prints the marker counts.
 */
const CANDIDATES = [process.env.VFX_EDGES_PYTHON, process.env.PACK_MASKS_PYTHON, process.env.PYTHON, "python", "py", "python3"]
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
    "no Python with Pillow, so the VFX sheets cannot be read.\n" +
      tried.map((t) => `  - ${t}`).join("\n") +
      "\nInstall it (`python -m pip install Pillow`), or point VFX_EDGES_PYTHON at an\n" +
      "interpreter that has it. This test does not skip: a frame that touches its own\n" +
      "cell edge draws a rectangle over a fighter, and nothing else in the build looks.",
  );
}

type Edge = { frame: number; top: number; bottom: number; left: number; right: number };
type Sheet = {
  name: string; file?: string; missing?: boolean;
  width?: number; height?: number; frames?: number; frameWidth?: number; frameHeight?: number;
  edges?: Edge[];
};

function run(): { margin: number; sheets: Sheet[] } {
  const py = resolvePython();
  const geometry = JSON.stringify(SHEETS);
  const r = spawnSync(
    py.cmd,
    [...py.args, DRIVER, "--dir", FX_DIR, "--margin", String(MARGIN), "--geometry", geometry],
    { encoding: "utf8", maxBuffer: 1 << 26 },
  );
  if (r.status !== 0) {
    throw new Error(`vfx_frame_edges.py exited ${r.status}\n${(r.stderr || r.stdout || "").trim()}`);
  }
  return JSON.parse(r.stdout);
}

describe("VFX sheets keep their frames off the cell edge", () => {
  const report = run();

  it("reads every sheet SHEETS declares", () => {
    expect(report.sheets.length).toBe(Object.keys(SHEETS).length);
    const missing = report.sheets.filter((s) => s.missing).map((s) => s.name);
    expect(missing, "sheets named by SHEETS but not on disk").toEqual([]);
  });

  it("and every frame of every one of them", () => {
    // Without this the check below passes for a sheet whose frames were never
    // walked - the same "green because nothing ran" this file exists against.
    for (const s of report.sheets) {
      expect(s.edges?.length, `${s.name}: frames walked`).toBe((SHEETS as Record<string, { n: number }>)[s.name]!.n);
    }
    const total = report.sheets.reduce((n, s) => n + (s.edges?.length ?? 0), 0);
    expect(total).toBeGreaterThan(100); // 14 sheets, 6-10 frames each
  });

  it(`has nothing but transparency in the outer ${MARGIN} px of any frame`, () => {
    const bad: string[] = [];
    for (const s of report.sheets) {
      for (const e of s.edges ?? []) {
        for (const side of ["top", "bottom", "left", "right"] as const) {
          if (e[side] !== 0) {
            bad.push(
              `${s.name} frame ${e.frame} ${side} edge: alpha ${e[side]} within ${MARGIN} px ` +
                `(frame ${s.frameWidth}x${s.frameHeight}) — it will draw as a rectangle`,
            );
          }
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
