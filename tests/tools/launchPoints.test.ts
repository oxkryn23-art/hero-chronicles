/**
 * Every shot's launch point (web/src/lib/combat/bowDraw.ts, 2026-10-11) is a pixel MEASURED on a frame - the
 * barrel's mouth, the staff's tip, a thrust-out hand, the drawn arrow - so it must lie on the figure's own
 * silhouette in exactly that sheet and frame (tools/vfx/alpha_at.py reads the packed PNG). A number copied
 * from another view, another take or another frame, or simply guessed, lands in the air beside the figure.
 * And it is measured on the frame the shot leaves, or one before it (hitTiming.ts).
 */
import { describe, expect, it } from "vitest";
import { HAS_PACKED_PNG } from "../pipelineSources";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BOW_DRAW_MEASURED, LAUNCH_MEASURED } from "../../web/src/lib/combat/bowDraw";
import { IMPACT_FRAMES } from "../../web/src/lib/combat/hitTiming";
import { AIR_SWEEP } from "../../web/src/lib/combat/spellLooks";

type Point = { sheet: string; frame: number; x: number; y: number };
const REPO = path.resolve(__dirname, "../..");
function alphaAt(points: Point[]): number[] {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "launch-")), "points.json");
  writeFileSync(file, JSON.stringify(points));
  return JSON.parse(execFileSync("python", ["tools/vfx/alpha_at.py", file], { cwd: REPO, encoding: "utf8" }));
}
const all = (table: Record<string, Record<string, Point>>) =>
  Object.entries(table).flatMap(([key, views]) => Object.entries(views).map(([view, p]) => ({ name: `${key} ${view}`, p })));

describe("a shot's launch point lies on the figure", () => {
  const measured = [...all(LAUNCH_MEASURED), ...all(BOW_DRAW_MEASURED)];

  it("every measured point is on its own sheet's frame, its view's own sheet", () => {
    for (const { name, p } of measured) {
      const [art, view] = [name.split(/[: ]/)[0]!, name.split(" ").at(-1)!];
      expect(p.sheet.startsWith(`${art}_${view}_`), `${name} reads ${p.sheet}`).toBe(true);
    }
  });

  it.skipIf(!HAS_PACKED_PNG)("every point is on the silhouette, and the same point moved off the figure is not", () => {
    const alphas = alphaAt(measured.map((m) => m.p));
    const off = measured.filter((m) => alphas[measured.indexOf(m)]! <= 40).map((m) => m.name);
    expect(off, "measured in the air beside the figure").toEqual([]);
    // inversely: the barrel's mouth taken 40 px up into the sky, and Grayet's back tip from his front sheet's frame
    const hanca = LAUNCH_MEASURED["hanca:spell1"]!.back!;
    const grayetFront = LAUNCH_MEASURED["grayet:spell1"]!.front!;
    const back = LAUNCH_MEASURED["grayet:spell1"]!.back!;
    const [sky, wrongView] = alphaAt([{ ...hanca, y: hanca.y - 40 }, { ...grayetFront, x: back.x, y: back.y }]);
    expect(sky, "above the barrel: air").toBeLessThanOrEqual(40);
    expect(wrongView, "the back view's tip on the front sheet: air").toBeLessThanOrEqual(40);
  }, 60000);

  it("each take's point is measured at the frame its shot leaves, or the one before", () => {
    for (const [key, views] of Object.entries(LAUNCH_MEASURED)) {
      const [art, take] = key.split(":") as [string, string];
      // Memfis 2's air wave leaves his cut at AIR_SWEEP.from (its blows land later, as it reaches the line)
      const leaves = key === "memfis:spell2" ? Math.round(AIR_SWEEP.from * 60) : (IMPACT_FRAMES as Record<string, Record<string, number[]>>)[art]?.[take]?.[0];
      // Ryass 2 pours from his held-out hands (f16-f46) and keeps the release fraction's f18 - its point from the hold
      if (key === "ryass:spell2") { expect(leaves).toBeUndefined(); continue; }
      for (const [view, p] of Object.entries(views)) {
        expect(leaves, `${key} has a measured release`).toBeDefined();
        expect(leaves! - p.frame, `${key} ${view}: measured at f${p.frame}, leaves at f${leaves}`).toBeGreaterThanOrEqual(0);
        expect(leaves! - p.frame, `${key} ${view}`).toBeLessThanOrEqual(2);
      }
    }
  });
});
