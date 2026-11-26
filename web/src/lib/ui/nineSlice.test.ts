/**
 * A frame smaller than its own corners.
 *
 * The kit lays nine regions out at a fixed 26px inset. A 74x26 button is
 * shorter than two corners stacked, so there is no layout: the corners overlap
 * and the frame paints as four clipped brackets. Phaser's nineFrame has always
 * scaled the whole drawing down instead, and the DOM windows sit beside Phaser
 * ones — the two have to agree or the same button looks different in each.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { frameShrink, insetOf, INSET } from "./nineSlice";

// From the repo, not from import.meta.url: vitest does not hand this file a
// file:// URL (same note as auraPipeline.test.ts).
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("frameShrink", () => {
  it("is the rule Phaser's own nineFrame uses, not a second one", () => {
    // Taken from the Phaser source rather than restated here: if that scale
    // is ever re-measured, this fails instead of quietly diverging.
    const phaser = read("src/lib/equipment/shared.js");
    const fn = phaser.match(/export function nineFrame\([^)]*\) \{([\s\S]*?)\n\}/);
    expect(fn, "nineFrame").not.toBeNull();
    const body = fn![1]!;
    const min = body.match(/const min = INSET \* (\d+);/);
    const scale = body.match(/const scale = Math\.min\(1, w \/ min, h \/ min\);/);
    expect(min, "nineFrame's own minimum").not.toBeNull();
    expect(scale, "nineFrame's own scale").not.toBeNull();

    const theirs = (w: number, h: number) => {
      const m = INSET * Number(min![1]);
      return Math.min(1, w / m, h / m);
    };
    for (const [w, h] of [[74, 26], [200, 52], [52, 52], [400, 300], [40, 40], [26, 900]]) {
      expect(frameShrink(w!, h!), `${w}x${h}`).toBe(theirs(w!, h!));
    }
  });

  it("leaves every box that fits its corners alone", () => {
    // Everything shipped before the Settings window was 52+ in both axes, and
    // none of it may shift by a pixel.
    for (const [w, h] of [[52, 52], [240, 52], [232, 274], [1000, 700]]) {
      expect(frameShrink(w!, h!)).toBe(1);
    }
  });

  it("shrinks by whichever axis is tightest", () => {
    expect(frameShrink(74, 26)).toBe(0.5); // the support-id COPY button
    expect(frameShrink(26, 74)).toBe(0.5);
    expect(frameShrink(13, 26)).toBe(0.25);
  });

  it("takes an inset per side, for an asset that is not sliced squarely", () => {
    // divider.png is the one: Phaser nine-slices it 80/0/80/0 — two fixed
    // end-caps and a middle stretched sideways, nothing to protect top or
    // bottom. A side with no inset must not make the whole frame shrink to
    // nothing, which a square minimum would.
    const divider = { left: 80, top: 0, right: 80, bottom: 0 };
    expect(insetOf(divider)).toEqual(divider);
    expect(insetOf(26)).toEqual({ left: 26, top: 26, right: 26, bottom: 26 });
    expect(frameShrink(1330, 24, divider)).toBe(1);
    expect(frameShrink(80, 24, divider)).toBe(0.5); // narrower than its two caps
  });

  it("is what buildFrame lays the regions out with", () => {
    // Without this the function could be right and unused — which is exactly
    // the state the DOM kit was in until 2026-09-18.
    const src = read("src/lib/ui/nineSlice.ts");
    const build = src.match(/export async function buildFrame\(([\s\S]*?)\n\}/);
    expect(build, "buildFrame").not.toBeNull();
    const body = build![1]!;
    expect(body).toMatch(/const shrink = frameShrink\(w, h, inset\);/);
    expect(body).toMatch(/setTransform\(r \* shrink, 0, 0, r \* shrink, 0, 0\)/);
    // and the regions are placed in the frame's own space, not the box's
    expect(body).toMatch(/const dw = w \/ shrink;/);
    expect(body).toMatch(/const dh = h \/ shrink;/);
    expect(body).not.toMatch(/, w - s,/);
    expect(body).not.toMatch(/, h - s,/);
    // ...from the four sides, not one square inset
    expect(body).toMatch(/insetOf\(inset\)/);
    expect(body).toMatch(/const midSW = iw - l - r2;/);
    expect(body).toMatch(/const midSH = ih - t - b;/);
  });
});
