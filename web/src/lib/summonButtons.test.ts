/**
 * SUMMON ×10 stands on one line (alpha.4.1, 2026-10-18). In a 190px button
 * with 26px padding at each side the label "SUMMON ×10" broke onto two lines
 * and "80,000" ran into the frame. On one line its group is 204px wide -
 * measured in Chrome with Cinzel loaded (the basic x10: label, coin, 80,000).
 * jsdom lays out no text, so this holds the two numbers the fix rests on: the
 * room inside the button against that width, and the rule that a label never
 * wraps. The live check is tools/screen_fit/fit.cjs plus a measure of the
 * label's lines at 1920, 1366, 1280x680, 2560 and a phone.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** "SUMMON ×10" + coin + "80,000" on one line, in px (measured, see above). */
const X10_GROUP_ONE_LINE_PX = 204;

const css = readFileSync(resolve(process.cwd(), "src", "lib", "Summon.svelte"), "utf8").split("<style>")[1] ?? "";
const rule = (sel: string) => {
  const m = css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/\./g, "\\.")}\\s*\\{([^}]*)\\}`));
  return m?.[1] ?? "";
};
const px = (decl: string, prop: string) => {
  const m = decl.match(new RegExp(`(?:^|;|\\s)${prop}:\\s*([^;]+)`));
  return m ? m[1]!.trim().split(/\s+/).map((v) => parseFloat(v)) : [];
};

describe("the Summon buttons", () => {
  it("hold the x10 label, its coin and its price on one line, inside their padding", () => {
    const btn = rule(".pbtn");
    const [width] = px(btn, "width");
    const pad = px(btn, "padding");
    const side = pad.length >= 2 ? pad[1]! : pad[0]!;
    expect(width! - 2 * side).toBeGreaterThanOrEqual(X10_GROUP_ONE_LINE_PX);
  });

  it("never wrap a label", () => {
    expect(rule(".plabel-group")).toMatch(/white-space:\s*nowrap/);
    expect(rule(".plabel")).toMatch(/white-space:\s*nowrap/);
  });
});
