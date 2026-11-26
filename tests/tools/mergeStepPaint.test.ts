/**
 * FOLDING SIX PAINTED LAYERS INTO ONE `elem_step`, and the rules that decide
 * which layer means which step.
 *
 * The designer paints one colour attribute PER PART of a costume — a layer
 * filled with that step's grey, the part itself white on top. The renderer
 * reads ONE attribute (`render_character.py`'s `elem_step`), so something has
 * to fold them, and that something cannot be exercised by this gate: it needs
 * bpy, a 100 MB .blend, and files that live on one machine. So the RULES live
 * in `tools/blender/step_paint.py` with no Blender in them, and
 * `tools/merge_step_paint_selftest.py` drives them over layers built in a
 * temp process — no .blend, no Blender, reproducible in a clean checkout.
 *
 * THE EXPECTATIONS BELOW ARE COMPUTED HERE, in TypeScript, from the layers the
 * driver reports building, against `RAMP_LEVEL_PAINT` imported from
 * `web/src/lib/combat/elementRamp.ts` — the palette the SHADER reads. That
 * import is the origin: it is not a copy of the Python table, it is the other
 * end of the contract, so a palette that drifts between the two fails here
 * rather than as a costume recoloured at the wrong level.
 *
 * WHAT THE FIXTURE ALREADY CAUGHT, before any of this shipped: `step_paint`
 * treated anything below 0.05 linear as "erased", and steps 1 and 2 are
 * 0.0103 and 0.0331 — so on a file painted dagerna's way, where the step is
 * only in the FILL, hair and eyes were dropped from the fold in silence. No
 * render would have shown it as anything but "the designer must have missed a
 * bit".
 *
 * INVERSE-VERIFIED, one deliberate break per claim, each watched to fail and
 * then reverted:
 *   - fill wins over name  -> "feekin's beard" fails (step 2 instead of 3)
 *   - overlaps take the HIGHER step -> the overlap test fails (5 instead of 1)
 *   - ERASED_BELOW back to 0.05 -> "dagerna's convention" fails, steps 1 and 2
 *     missing entirely, which is the original bug
 *   - `step6_rest` accepted -> the refusal test fails
 */
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { RAMP_LEVEL_PAINT } from "../../web/src/lib/combat/elementRamp";

const REPO = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const DRIVER = join(REPO, "tools", "merge_step_paint_selftest.py");
const RULES = join(REPO, "tools", "blender", "step_paint.py");

const PROBE_OK = "MERGE_STEP_PROBE_OK";

/**
 * Candidate interpreters. The driver needs only the standard library, so the
 * probe just has to prove something that is really Python answered: on Windows
 * a `python3.exe` stub ships on PATH that prints "Python was not found" and
 * exits 9009, so every candidate is RUN and only one that exits 0 and prints
 * the marker counts.
 *
 * NO `skipIf`. A test that goes green by not running would report a working
 * fold on every machine that cannot run it — which is every machine where the
 * rules could next be broken unnoticed.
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
    const r = spawnSync(c.cmd, [...c.args, "-c", `print("${PROBE_OK}")`], { encoding: "utf8" });
    const label = [c.cmd, ...c.args].join(" ");
    if (r.error && (r.error as NodeJS.ErrnoException).code === "ENOENT") {
      tried.push(`${label}: not on PATH`);
      continue;
    }
    if (r.status === 0 && (r.stdout ?? "").includes(PROBE_OK)) return c;
    tried.push(`${label}: ${(r.stderr || r.stdout || "").trim().split("\n")[0] || `exit ${r.status}`}`);
  }
  throw new Error(
    "no Python at all, so tools/blender/step_paint.py cannot be exercised.\n" +
      tried.map((t) => `  - ${t}`).join("\n") +
      "\nThis test does not skip: the fold decides which part of a costume an elemental\n" +
      "variant recolours, and an unrun check on it is exactly the silence that let the\n" +
      "erased-threshold bug reach a shipped tool.",
  );
}

type LayerSpec = { name: string; fill_hex: string | null; part: number[]; erased: number[] };
type Case = {
  case: string;
  nVerts: number;
  input: LayerSpec[];
  refused: { layer: string; problem: string }[];
  classified: {
    name: string; step: number; byName: number | null; byFill: number | null;
    conflict: boolean; fill: string | null; part: number; erased: number;
  }[];
  steps: number[] | null;
  overlaps?: { a: string; b: string; stepA: number; stepB: number; n: number }[];
  colours?: string[];
};
type Report = {
  module: string;
  paint: Record<string, string>;
  paintable: number[];
  cases: Case[];
  refusals: Case[];
  outputDetection: { what: string; isOutput: boolean }[];
  orphans: {
    items: [string, string, number][];
    limited: { count: number; bytes: number; lines: string[] };
    full: { count: number; bytes: number; lines: string[] };
  };
};

let report: Report;

beforeAll(() => {
  const py = resolvePython();
  const r = spawnSync(py.cmd, [...py.args, DRIVER], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  if (r.status !== 0) {
    throw new Error(`the driver exited ${r.status}\n--- stderr ---\n${r.stderr}\n--- stdout ---\n${r.stdout}`);
  }
  const marker = r.stdout.indexOf("SELFTEST_JSON_BEGIN");
  if (marker < 0) throw new Error(`the driver printed no report:\n${r.stdout}\n${r.stderr}`);
  report = JSON.parse(r.stdout.slice(marker).split("\n").slice(1).join("\n"));
});

const caseNamed = (name: string) => {
  const c = [...report.cases, ...report.refusals].find((x) => x.case === name);
  if (!c) throw new Error(`the driver reported no case '${name}'`);
  return c;
};

/** The step a NAME declares, worked out here rather than read from the driver. */
const stepFromName = (name: string): number | null => {
  const m = /step(\d+)/i.exec(name);
  return m ? Number(m[1]) : null;
};

/** The step a FILL means, by looking the hex up in the SHADER's own palette. */
const stepFromFill = (hex: string | null): number | null => {
  if (!hex) return null;
  const want = hex.toUpperCase();
  for (const [step, h] of Object.entries(RAMP_LEVEL_PAINT)) {
    if (h.toUpperCase() === want) return Number(step);
  }
  return null;
};

/** What the fold should produce, from the layers the driver says it built. */
function expected(c: Case): number[] {
  const steps = new Array<number>(c.nVerts).fill(0);
  const resolved = c.input
    .map((l) => ({ l, step: stepFromName(l.name) ?? stepFromFill(l.fill_hex) }))
    .filter((x): x is { l: LayerSpec; step: number } => x.step !== null)
    .sort((a, b) => a.step - b.step);          // lower step claims a vertex first
  for (const { l, step } of resolved) {
    for (const i of l.part) if (!steps[i]) steps[i] = step;
  }
  return steps;
}

describe("the fold reads the step off the layer", () => {
  it("it was the shipped rules module that ran", () => {
    // The origin claim the whole file rests on: a reimplementation living next
    // to the test would satisfy every assertion below and prove nothing about
    // what merge_step_paint.py uses.
    expect(resolve(report.module)).toBe(RULES);
  });

  it("paints the palette the SHADER reads, hex for hex", () => {
    // Not a copy pinned here — RAMP_LEVEL_PAINT is imported from
    // elementRamp.ts, which is what rampStepOf reads back out of the mask. The
    // Blender side and the GLSL side agree, or this fails.
    expect(report.paint).toEqual(
      Object.fromEntries(Object.entries(RAMP_LEVEL_PAINT).map(([k, v]) => [k, v])),
    );
  });

  it("only 1 to 5 are paintable — 6 is what unpainted already means", () => {
    expect(report.paintable).toEqual([1, 2, 3, 4, 5]);
    expect(Object.keys(RAMP_LEVEL_PAINT).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  for (const name of ["dagerna-fill-only", "dagger-name-only", "hanca-longbo-mixed", "feekin-name-beats-fill"]) {
    it(`${name}: every vertex lands on the step its layers imply`, () => {
      const c = caseNamed(name);
      expect(c.refused, `${name} refused a layer it should have accepted`).toEqual([]);
      expect(c.steps, `${name} produced no steps at all`).not.toBeNull();
      expect(c.steps).toEqual(expected(c));
      // and it is not vacuously empty: the fixture painted something
      expect(c.steps!.some((s) => s > 0), `${name} painted nothing`).toBe(true);
    });
  }

  it("dagerna's convention: the step comes out of the FILL, and 1 and 2 survive it", () => {
    // The regression this fixture found. Her layers are Blender's auto-suffixes
    // — `elem_step`, `elem_step.001` — so the NAME says nothing and the fill is
    // the only signal. Steps 1 and 2 are 0.0103 and 0.0331 in linear light, and
    // an "is this black?" threshold set by eye in sRGB swallows both.
    const c = caseNamed("dagerna-fill-only");
    for (const cl of c.classified) {
      expect(cl.byName, `${cl.name} should say nothing in its name`).toBeNull();
      expect(cl.byFill, `${cl.name} took no step from its fill`).not.toBeNull();
    }
    expect(new Set(c.steps!.filter((s) => s > 0)), "steps 1 and 2 were dropped again")
      .toEqual(new Set([1, 2, 4, 5]));
  });

  it("the dagger's convention: white on black, the step only in the name", () => {
    const c = caseNamed("dagger-name-only");
    for (const cl of c.classified) {
      expect(cl.byFill, `${cl.name} must take nothing from a black fill`).toBeNull();
      expect(cl.byName).toBe(5);
    }
  });

  it("longbo's `step_lemy`: no digit in the name, so the fill decides", () => {
    const cl = caseNamed("hanca-longbo-mixed").classified.find((x) => x.name === "step_lemy")!;
    expect(stepFromName("step_lemy"), "an underscore is not a digit").toBeNull();
    expect(cl.byName).toBeNull();
    expect(cl.step).toBe(5);
  });

  it("feekin's beard: the NAME beats the fill, and the disagreement is reported", () => {
    // `step3_vousy` carries the step-2 fill. The designer's rule: a name is
    // written down deliberately, a fill is picked off a colour wheel.
    const cl = caseNamed("feekin-name-beats-fill").classified.find((x) => x.name === "step3_vousy")!;
    expect(cl.byName).toBe(3);
    expect(cl.byFill).toBe(2);
    expect(cl.conflict, "a name/fill disagreement must be reported, not swallowed").toBe(true);
    expect(cl.step, "the fill won").toBe(3);
  });

  it("a vertex in two parts takes the LOWER step, and the overlap is listed", () => {
    // `level` is a "recolour everything at or below" gate, so the lower step is
    // the one that still recolours at both levels — the part survives whichever
    // level is picked later.
    const c = caseNamed("hanca-longbo-mixed");
    const both = c.input.find((l) => l.name === "step1_vlasy")!.part
      .filter((i) => c.input.find((l) => l.name === "step_lemy")!.part.includes(i));
    expect(both.length, "the fixture has no overlap in it").toBeGreaterThan(0);
    for (const i of both) expect(c.steps![i], `vertex ${i} took the higher step`).toBe(1);
    expect(c.overlaps).toEqual([
      { a: "step1_vlasy", b: "step_lemy", stepA: 1, stepB: 5, n: both.length },
    ]);
  });

  it("writes each step's own paint colour, and black where nothing is painted", () => {
    const c = caseNamed("hanca-longbo-mixed");
    c.steps!.forEach((s, i) => {
      expect(c.colours![i], `vertex ${i} (step ${s})`).toBe(s ? RAMP_LEVEL_PAINT[s] : "#000000");
    });
  });
});

describe("what the fold refuses", () => {
  const cases: [string, string, RegExp][] = [
    ["step-outside-1-5", "step7_nothing", /only \(1, 2, 3, 4, 5\) are ever painted/],
    ["step-6-is-not-painted", "step6_rest", /only \(1, 2, 3, 4, 5\) are ever painted/],
    ["no-step-anywhere", "scratch", /says no step/],
    ["coloured-fill", "notes", /says no step/],
  ];
  for (const [name, layer, why] of cases) {
    it(`${name}: refuses '${layer}' and folds nothing`, () => {
      const c = caseNamed(name);
      expect(c.refused.map((r) => r.layer)).toEqual([layer]);
      expect(c.refused[0]!.problem).toMatch(why);
      expect(c.classified, "a refused layer was folded anyway").toEqual([]);
      expect(c.steps, "a file of refused layers produced steps").toBeNull();
    });
  }

  it("but NOT its own output, so a file can be folded twice", () => {
    // Fold, notice a part is missing, paint it, fold again. Without this the
    // second run reads the first run's `elem_step` as a layer with an
    // unreadable fill and stops - a refusal for the most ordinary thing there
    // is to do. Told apart by CONTENT, not by name: a folded layer has no
    // white in it, and white is how a part is marked. dagerna's part layers
    // are called `elem_step` too, so the name proves nothing.
    const d = report.outputDetection;
    expect(d.map((x) => x.isOutput), d.map((x) => x.what).join(" | "))
      .toEqual([true, false, false, true]);
  });

  it("a fill that is NEARLY a paint colour is refused, not rounded", () => {
    // #5E5E5E is 8 bytes off #666666. Rounding it would turn a colour picked in
    // the wrong space into a step, silently and plausibly.
    const c = caseNamed("no-step-anywhere");
    expect(c.input[0]!.fill_hex).toBe("#5E5E5E");
    expect(Object.values(RAMP_LEVEL_PAINT)).not.toContain("#5E5E5E");
    expect(c.refused).toHaveLength(1);
  });
});

/**
 * WHAT A SAVE DROPS, said out loud before it drops it.
 *
 * Blender does not write a datablock nothing points at, so saving a .blend is
 * also a purge. Folding hanca's steps took Hanca3.blend from 154 MB to 66 MB;
 * the 88 MB were five unused duplicate copies of one 4096x4096 texture, and
 * the only sign was a file half the size. Nothing in use had been lost, but
 * establishing that took a datablock census against a backup.
 *
 * ONLY THE SUMMARY IS TESTED HERE, and the reason is worth stating rather than
 * leaving as a gap: the part that can be wrong in an interesting way is the
 * bpy walk over `bpy.data` — whether it looks at the right collections, and
 * whether `users == 0` means what it appears to. That needs Blender and a
 * .blend, neither of which this gate has, and a fake `bpy` would test the fake.
 * It was verified by hand instead, against Hanca3.blend's backup: the census
 * found exactly the five images below, 88,039,965 bytes, and the file shrank
 * by 88,007,106. The sizes in the fixture are those five.
 */
describe("the orphan census", () => {
  const ITEM_BYTES = 17607993;

  it("counts every orphan and adds up only the bytes that are known", () => {
    const { items, full } = report.orphans;
    expect(items.length).toBeGreaterThan(0);
    expect(full.count).toBe(items.length);
    expect(full.bytes).toBe(items.reduce((n, [, , b]) => n + b, 0));
    // the real case: five copies of one texture
    expect(items.filter(([, , b]) => b === ITEM_BYTES)).toHaveLength(5);
    expect(full.bytes).toBe(5 * ITEM_BYTES);
  });

  it("puts the biggest first, so the line that explains the file is line one", () => {
    const sized = report.orphans.full.lines.filter((l) => l.includes(" MB"));
    expect(sized.length).toBe(5);
    expect(report.orphans.full.lines.slice(0, 5)).toEqual(sized);
  });

  it("prints a size only where one is known", () => {
    // Only an image knows its own bytes cheaply. A mesh reporting "0.0 MB"
    // would read as "this is empty" rather than "nobody asked".
    const { items, full } = report.orphans;
    for (const [coll, name, bytes] of items) {
      const line = full.lines.find((l) => l.startsWith(`${coll}/${name}`));
      expect(line, `${coll}/${name} is not in the report`).toBeDefined();
      expect(line!.includes(" MB"), `${coll}/${name} bytes=${bytes}`).toBe(bytes > 0);
    }
  });

  it("collapses the tail without losing its bytes", () => {
    const { items, limited } = report.orphans;
    expect(limited.count, "the count is of everything, not of what was printed")
      .toBe(items.length);
    expect(limited.lines).toHaveLength(4);          // 3 shown + the tail
    const shown = items.slice().sort((a, b) => b[2] - a[2]).slice(0, 3);
    const rest = items.reduce((n, [, , b]) => n + b, 0) - shown.reduce((n, [, , b]) => n + b, 0);
    expect(limited.lines[3]).toBe(`and ${items.length - 3} more (${(rest / 1e6).toFixed(1)} MB)`);
  });
});
