/**
 * tools/screen_fit/landing_grid.cjs - the landing at every window size (the designer's 960x830 report, 2026-11-04).
 * Its `judge` decides what is a defect from the measured boxes; these hold that it catches each kind the designer
 * saw (the menu over the title, a play cut at the bottom, the counts gone) and passes a page that
 * fits, the counts hidden by design included.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const grid = require("../../tools/screen_fit/landing_grid.cjs") as {
  range: (s: string) => number[];
  sizes: (o: { widths: string; heights: string; phones: string }) => { kind: string; w: number; h: number }[];
  judge: (m: unknown) => string[];
};

const b = (l: number, t: number, r: number, bo: number) => ({ l, t, r, b: bo });
/** The 1920x1080 page as it is drawn: every part apart and inside. */
const fits = () => ({
  W: 1920, H: 1080, scrolls: false,
  parts: {
    nav: [b(1410, 46, 1560, 67), b(1600, 46, 1700, 67), b(1820, 46, 1848, 67)],
    title: [b(480, 92, 1440, 214)],
    plays: [b(343, 860, 943, 936), b(977, 860, 1577, 936)],
    stats: [b(608, 970, 1312, 1002)], statsHidden: false, statsMissing: false,
  },
});

describe("landing_grid judge", () => {
  it("passes a page that fits", () => {
    expect(grid.judge(fits())).toEqual([]);
  });

  it("the counts hidden by design on a short window are no defect; gone without that, they are", () => {
    const m = fits();
    m.parts.stats = []; m.parts.statsHidden = true;
    expect(grid.judge(m)).toEqual([]);
    m.parts.statsHidden = false;
    expect(grid.judge(m)).toContain("the counts are not shown and not hidden");
  });

  it("catches what the designer saw at 960x830: the menu in the title, a play cut, the counts out", () => {
    const m = fits();
    m.parts.nav[0] = b(700, 80, 900, 101);
    expect(grid.judge(m)).toContain("nav over title");
    const cut = fits();
    cut.parts.plays[1] = b(977, 1050, 1577, 1126);
    expect(grid.judge(cut).some((x) => x.startsWith("plays[1] out of the window"))).toBe(true);
    const one = fits();
    one.parts.plays.pop();
    expect(grid.judge(one)).toContain("1 PLAY buttons shown, not 2");
    const low = fits();
    low.parts.stats = [b(608, 1070, 1312, 1102)];
    expect(grid.judge(low).some((x) => x.startsWith("stats[0] out of the window"))).toBe(true);
    const scroll = fits();
    scroll.scrolls = true;
    expect(grid.judge(scroll)).toContain("the page scrolls");
  });

  it("walks the designer's grid: 800..2560 by 80 and 600..1440 by 80, the ends included, then the phones", () => {
    expect(grid.range("800-2560:80")).toHaveLength(23);
    expect(grid.range("600-1440:80")).toEqual([600, 680, 760, 840, 920, 1000, 1080, 1160, 1240, 1320, 1400, 1440]);
    const s = grid.sizes({ widths: "800-2560:80", heights: "600-1440:80", phones: "844x390" });
    expect(s.filter((x) => x.kind === "window")).toHaveLength(23 * 12);
    expect(s[s.length - 1]).toEqual({ kind: "phone", w: 844, h: 390 });
  });
});
