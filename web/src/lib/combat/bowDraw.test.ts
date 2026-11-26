/**
 * The arrow on the drawn bow (bowDraw.ts): each measured pixel turns into a
 * point against its own sheet's standing column, feet and body height in the
 * manifest - worked by hand here for Flena from behind, so a change to the
 * conversion (or a measurement read against the wrong sheet) shows.
 */
import { describe, it, expect } from "vitest";
import { bowDrawAt, BOW_DRAW_MEASURED } from "./bowDraw";

describe("the arrow on the drawn bow", () => {
  it("Flena ne, f45: x 216, y 89 on a 315 x 356 frame, standing column 0.49931, feet 0.9949, body 310 px", () => {
    const at = bowDrawAt("flena", "ne")!;
    expect(at.dx).toBeCloseTo((216 - 0.49931 * 315) / 310, 6);
    expect(at.up).toBeCloseTo((0.9949 * 356 - 89) / 310, 6);
  });

  it("every view of both archers is measured, and sits up at the shoulders, within an arm's reach of the body", () => {
    expect(Object.keys(BOW_DRAW_MEASURED.flena!).sort()).toEqual(["ne", "nw", "se", "sw"]);
    expect(Object.keys(BOW_DRAW_MEASURED.longbo!).sort()).toEqual(["back", "front"]);
    for (const [art, views] of Object.entries(BOW_DRAW_MEASURED)) {
      for (const view of Object.keys(views)) {
        const at = bowDrawAt(art, view)!;
        expect(at.up, `${art} ${view}`).toBeGreaterThan(0.65);
        expect(at.up, `${art} ${view}`).toBeLessThan(0.95);
        expect(Math.abs(at.dx), `${art} ${view}`).toBeLessThan(0.35);
      }
    }
  });

  it("no measurement for anyone else", () => {
    expect(bowDrawAt("hanca", "back")).toBeNull();
    expect(bowDrawAt("flena", null)).toBeNull();
  });
});
