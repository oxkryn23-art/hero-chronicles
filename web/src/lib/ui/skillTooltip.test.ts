/**
 * A skill's card or window is always whole, readable and over what it
 * explains (2026-11-10): the fight's skill card had its top-left corner drawn
 * as a blurred square over its title's first letter, the scene showing
 * through its words, and the spell window beside a unit stood half outside
 * the PC box at 1280x680.
 *
 * - the corners' classes are their own: `.tl` is the fight's turn line, which
 *   pcKit.css blurs behind in the PC box, and `.bl` is index.html's boot
 *   splash (size containment) - under those names a corner took both;
 * - the card and the spell window are SOLID (`--ob-tip-solid`, no alpha);
 * - a popup past the edge it can be seen in goes to the other side, and is
 *   moved back in when that is no better (keepInside.ts).
 */
import { render } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import PcCorners from "./PcCorners.svelte";
import { overflowOf, placeInside, shiftInto, type Rect } from "./keepInside";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("the window's corners", () => {
  it("carry only their own classes - never a bare tl / tr / bl / br", () => {
    const { container } = render(PcCorners);
    const corners = [...container.querySelectorAll("svg")];
    expect(corners).toHaveLength(4);
    for (const c of corners) {
      for (const cls of c.classList) expect(cls === "pc-win-corner" || cls.startsWith("pc-wc-"), cls).toBe(true);
    }
  });

  it("are placed by those classes, and the names they left are still other things' rules", () => {
    const kit = read("./pcKit.css");
    for (const k of ["tl", "tr", "bl", "br"]) expect(kit).toContain(`.pc-win-corner.pc-wc-${k} {`);
    // why the old names may never come back: the rules that would take them again
    expect(read("../../../index.html")).toMatch(/\.bl \{[^}]*container-type: size/);
    expect(kit).toMatch(/\.pcb\.port :is\(\.tl\b/);
  });
});

describe("a skill's card and window are solid", () => {
  const solid = /--ob-tip-solid:\s*([^;]+);/.exec(read("./pcKit.css"))?.[1] ?? "";
  it("--ob-tip-solid has no see-through colour in it", () => {
    expect(solid).not.toBe("");
    expect(solid).not.toMatch(/rgba|hsla|transparent|\/\s*0?\.\d/);
  });
  it("the fight's card, the spell window and the lock tip take it, and the card blurs nothing", () => {
    const hud = read("../combat/PcBattleHud.svelte");
    expect(hud).toMatch(/\.pcb\.port \.tip \{ border: 0; border-radius: 0; background: var\(--ob-tip-solid\); -webkit-backdrop-filter: none; backdrop-filter: none; \}/);
    // ...and the glass every other HUD panel takes in the box is not the card's (it outranked the card's own rule)
    const glass = /\.pcb\.port :is\(([^)]*)\) \{ border: 0; border-radius: 0; background: var\(--ob-win\); \}/.exec(hud)?.[1] ?? "";
    expect(glass).not.toBe("");
    expect(glass.split(",").map((s) => s.trim())).not.toContain(".tip");
    expect(hud).toMatch(/\.pcb > \.tip \{ z-index: 20; \}/);
    expect(read("../SkillInfo.svelte")).toMatch(/\.skillinfo\.kit:not\(\.inline\)::before \{[^}]*background: var\(--ob-tip-solid\)/);
    expect(read("./pcKit.css")).toMatch(/html\.pc \.lock-tip \{[^}]*background: var\(--ob-tip-solid\)/);
  });
});

describe("keepInside", () => {
  const box: Rect = { l: 0, t: 0, r: 1280, b: 680 };
  const at = (l: number, t: number, w = 300, h = 200): Rect => ({ l, t, r: l + w, b: t + h });

  it("a popup that fits stays where its own CSS puts it", () => {
    expect(placeInside(at(900, 100), at(200, 100), box, 8)).toEqual({ flip: false, dx: 0, dy: 0 });
  });
  it("past the right edge it goes to the other side, whole", () => {
    expect(placeInside(at(1100, 100), at(400, 100), box, 8)).toEqual({ flip: true, dx: 0, dy: 0 });
  });
  it("past the bottom it is moved up, its side kept", () => {
    expect(placeInside(at(900, 600), at(200, 600), box, 8)).toEqual({ flip: false, dx: 0, dy: -128 });
  });
  it("when the other side is no better it stays and is moved back in", () => {
    expect(placeInside(at(1100, 100), at(-300, 100), box, 8)).toEqual({ flip: false, dx: -128, dy: 0 });
  });
  it("past both edges a popup larger than the box keeps its top-left in", () => {
    expect(shiftInto({ l: -50, t: -20, r: 1400, b: 700 }, box, 8)).toEqual({ dx: 58, dy: 28 });
  });
  it("measures the worst side", () => {
    expect(overflowOf(at(1100, 600), box, 8)).toBe(128);
    expect(overflowOf(at(100, 100), box, 8)).toBe(0);
  });
});
