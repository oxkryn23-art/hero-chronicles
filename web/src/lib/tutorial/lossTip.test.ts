/**
 * Where the knight's word after the first lost PvE fight shows: back from the
 * fight, outside the tutorial, once. WHEN it is due is the server's
 * (tests/game/lossTip.test.ts).
 */
import { describe, expect, it } from "vitest";
import { LOSS_TIP_LINES, lossTipLines, showLossTip } from "./lossTip";
import { DEFAULT_CONFIG } from "../../../../src/game/config";

const due = { lossTipDue: true, tutorialActive: false, phase: "home", dismissed: false };

describe("showLossTip", () => {
  it("shows when the server says it is due and the player is back from the fight", () => {
    expect(showLossTip(due)).toBe(true);
  });

  it("not before the server says so", () => {
    expect(showLossTip({ ...due, lossTipDue: false })).toBe(false);
    expect(showLossTip({ ...due, lossTipDue: undefined })).toBe(false);
  });

  it("not over the fight or its loading cover", () => {
    for (const phase of ["battle", "loading"]) expect(showLossTip({ ...due, phase }), phase).toBe(false);
  });

  it("not while a tutorial step is up", () => {
    expect(showLossTip({ ...due, tutorialActive: true })).toBe(false);
  });

  it("not again once dismissed, while the server is still being told", () => {
    expect(showLossTip({ ...due, dismissed: true })).toBe(false);
  });
});

describe("the knight's lines", () => {
  it("are the knight's, with the player's own name in them and no placeholder left", () => {
    const lines = lossTipLines("Mira");
    expect(lines).toHaveLength(LOSS_TIP_LINES.length);
    for (const l of lines) {
      expect(l.speaker).toBe("Knight");
      expect(l.portrait).toBe("/ui/portraits/knight.webp?v=2");
      expect(l.text).not.toContain("{name}");
      expect(l.text).not.toContain("{scrolls}");
    }
    expect(lines.map((l) => l.text).join(" ")).toContain("Mira");
  });

  it("open with the brief's \"beginnings are always hard\" and name the scrolls the server hands over", () => {
    const text = lossTipLines("Mira").map((l) => l.text).join(" ");
    expect(text).toMatch(/^Beginnings are always hard/);
    expect(text).toContain(`${DEFAULT_CONFIG.firstLossScrolls} Basic Scrolls`);
    // the count is the server's config, never a number written into the copy
    expect(lossTipLines("Mira", 11).map((l) => l.text).join(" ")).toContain("11 Basic Scrolls");
  });
});
