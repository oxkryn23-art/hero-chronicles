/**
 * The Guild Detail window's layout. Several of these numbers were measured
 * against a live render and each cost a bug; the tests state the rule each one
 * enforces, not the number.
 */
import { describe, it, expect } from "vitest";
import { FRAME_FILL_INSET, HEROES_BAR } from "../equipment/shared.js";
import {
  WINDOW, SIDEBAR_X, SIDEBAR_W, PANEL_TOP, PANEL_H, PANEL_GAP, CONTENT_X, CONTENT_W,
  SIDEBAR_TABS, SIDEBAR_TAB_W, sidebarTabY, EMBLEM, emblemY, CONTENT_HEADER,
  ROW, ROW_CONTENT, ROW_ACTIONS, rosterViewport, rosterTops, memberRowButtons, shown, memberCountLabel, MISSING,
  DEFENSE_TAB, DEFENSE_BAR,
} from "./guildDetailLayout";
import { AVATAR_KINDS } from "../bakedArt";

// My Guild's DEFENSE TEAM tab: four slots and a smaller copy of the Heroes
// screen's bar, all inside the content panel.
describe("the defense team tab", () => {
  const B = DEFENSE_BAR;
  const tilesEnd = B.tileX + (B.tileCount - 1) * B.spacing + B.tileSize;

  it("draws the bar from the same keys as the Heroes screen's, smaller", () => {
    expect(Object.keys(B).sort()).toEqual(Object.keys(HEROES_BAR).sort());
    expect(B.tileSize).toBeLessThan(HEROES_BAR.tileSize);
  });

  // A size the bake does not paint draws no avatar at all (bakedArt.ts).
  it("uses only tile sizes the bake paints", () => {
    const framed = AVATAR_KINDS.filter((k) => k.framed && !k.dim).map((k) => k.size);
    expect(framed).toContain(B.tileSize);
    expect(framed).toContain(DEFENSE_TAB.slotSize);
  });

  it("keeps both arrows and every tile inside the panel, the row centred", () => {
    expect(B.chevronPrevX - B.chevronW / 2).toBeGreaterThanOrEqual(CONTENT_HEADER.inset);
    expect(B.chevronX + B.chevronW / 2).toBeLessThanOrEqual(CONTENT_W - CONTENT_HEADER.inset);
    expect(Math.abs(B.tileX - (CONTENT_W - tilesEnd))).toBeLessThanOrEqual(1);
    const slotsW = 4 * DEFENSE_TAB.slotSize + 3 * DEFENSE_TAB.slotGap;
    expect(Math.abs(DEFENSE_TAB.slotsX - (CONTENT_W - DEFENSE_TAB.slotsX - slotsW))).toBeLessThanOrEqual(1);
  });

  it("stacks header, slots, HEROES and the bar with equal gaps, inside the panel", () => {
    const top = DEFENSE_TAB.slotsY - CONTENT_HEADER.lineY;
    const middle = (B.headingY - 12) - (DEFENSE_TAB.slotsY + DEFENSE_TAB.slotSize);
    const bottom = PANEL_H - (B.tileY + B.tileSize);
    expect(middle).toBe(top);
    expect(Math.abs(bottom - top)).toBeLessThanOrEqual(3);
    expect(B.tileY + B.tileSize).toBeLessThan(PANEL_H);
  });

  it("leaves room for four sidebar tabs above the emblem", () => {
    expect(sidebarTabY(3) + SIDEBAR_TABS.h).toBeLessThan(emblemY() - PANEL_TOP);
  });
});

describe("the two panels", () => {
  it("stand side by side with a real gap, never overlapping", () => {
    // They used to overlap by 10px and the join was hidden under six
    // hand-drawn rectangles; a painted colour cannot follow a 9-slice's
    // antialiased line, and three rounds of tuning never made it disappear.
    expect(CONTENT_X).toBe(SIDEBAR_X + SIDEBAR_W + PANEL_GAP);
    expect(PANEL_GAP).toBeGreaterThan(0);
  });

  it("end inside the window, clear of its printed line", () => {
    expect(PANEL_TOP + PANEL_H).toBeLessThanOrEqual(WINDOW.height - FRAME_FILL_INSET);
    expect(CONTENT_X + CONTENT_W).toBeLessThanOrEqual(WINDOW.width - FRAME_FILL_INSET);
    expect(SIDEBAR_X).toBeGreaterThanOrEqual(FRAME_FILL_INSET);
  });
});

describe("the sidebar", () => {
  it("stacks its tabs with a gap, inside the panel's width", () => {
    expect(sidebarTabY(1) - sidebarTabY(0)).toBe(SIDEBAR_TABS.h + SIDEBAR_TABS.gap);
    expect(SIDEBAR_TAB_W).toBeLessThan(SIDEBAR_W);
  });

  it("keeps three tabs clear of the emblem below them", () => {
    // A leader gets a third tab; it must not run into the footer.
    expect(PANEL_TOP + sidebarTabY(2) + SIDEBAR_TABS.h).toBeLessThan(emblemY());
  });

  it("leaves the meta line a real gap above the panel's bottom edge", () => {
    // At a fixed reserve the line ran 6px PAST the edge; raised, it sat ~3px
    // off it — thinner than the frame's own line, so it read as glued to it.
    const metaBottom = emblemY() + EMBLEM.size + EMBLEM.metaGap + EMBLEM.metaH;
    const panelBottom = PANEL_TOP + PANEL_H;
    expect(metaBottom).toBeLessThanOrEqual(panelBottom);
    expect(panelBottom - metaBottom).toBeGreaterThanOrEqual(EMBLEM.bottomPad - 1);
  });
});

describe("the roster viewport", () => {
  it("starts below the header line and ends inside the panel", () => {
    const v = rosterViewport();
    expect(v.y).toBeGreaterThan(PANEL_TOP + CONTENT_HEADER.lineY);
    expect(v.y + v.h).toBeLessThanOrEqual(PANEL_TOP + PANEL_H);
    expect(v.w).toBeLessThan(CONTENT_W);
  });

  it("shows several rows but not a full guild — which is why it scrolls", () => {
    const v = rosterViewport();
    const fits = Math.floor(v.h / ROW.spacing);
    expect(fits).toBeGreaterThan(1);
    expect(fits).toBeLessThan(20); // a full guild is 20
  });
});

describe("a member row", () => {
  it("keeps the text stack inside the frame's own printed line", () => {
    // Measured on an 84px row: the line runs 4-6 at the top and 78-80 at the
    // bottom, so the interior is 7..77. The role label used to end at 81.
    const top = ROW_CONTENT.nameOffsetY;
    const bottom = ROW_CONTENT.roleOffsetY + ROW_CONTENT.roleSize;
    expect(top).toBeGreaterThanOrEqual(7);
    expect(bottom).toBeLessThanOrEqual(77);
  });

  it("puts MANAGE left of the action button, and contribution left of both", () => {
    const w = rosterViewport().w;
    const withManage = memberRowButtons(w, true);
    expect(withManage.manageX + ROW_CONTENT.manageW).toBeLessThanOrEqual(withManage.actionX);
    expect(withManage.contribX).toBeLessThan(withManage.manageX);
  });

  it("fits an open row's every button in the roster's width (the leader on an officer: all four)", () => {
    const { widths, btnGap, x } = ROW_ACTIONS;
    const all = widths.promote + widths.demote + widths.transfer + widths.kick + 3 * btnGap;
    expect(x + all).toBeLessThanOrEqual(rosterViewport().w);
  });

  it("an open row pushes only the rows under it down, by its strip", () => {
    const closed = rosterTops(["a", "b", "c"], null);
    expect(closed.tops).toEqual([0, ROW.spacing, 2 * ROW.spacing]);
    expect(closed.height).toBe(2 * ROW.spacing + ROW.h);
    const open = rosterTops(["a", "b", "c"], "b");
    expect(open.tops).toEqual([0, ROW.spacing, 2 * ROW.spacing + ROW_ACTIONS.h]);
    expect(open.height).toBe(closed.height + ROW_ACTIONS.h);
    expect(rosterTops(["a", "b", "c"], "c").height).toBe(closed.height + ROW_ACTIONS.h);
    expect(rosterTops([], null).height).toBe(0);
  });

  it("moves contribution across when there is no MANAGE, rather than leaving a hole", () => {
    const w = rosterViewport().w;
    expect(memberRowButtons(w, false).contribX).toBeGreaterThan(memberRowButtons(w, true).contribX);
  });

  it("centres the buttons in the row", () => {
    expect(memberRowButtons(600, true).btnY).toBe((ROW.h - ROW_CONTENT.btnH) / 2);
  });

  it("keeps the action button clear of the row's right edge", () => {
    // Flush against the edge it would sit on the frame's own printed line.
    const w = rosterViewport().w;
    const b = memberRowButtons(w, false);
    expect(w - (b.actionX + ROW_CONTENT.btnW)).toBe(ROW_CONTENT.btnMarginRight);
    expect(ROW_CONTENT.btnMarginRight).toBeGreaterThan(FRAME_FILL_INSET);
  });
});

describe("a missing field", () => {
  it("prints a dash, never 'undefined' or 'NaN'", () => {
    // This screen once showed "undefined" and "NaN-NaN-NaN" after being handed
    // an account instead of a guild.
    expect(shown(undefined)).toBe(MISSING);
    expect(shown(null)).toBe(MISSING);
    expect(shown("")).toBe(MISSING);
    expect(shown(Number.NaN)).toBe(MISSING);
  });

  it("prints a real value when there is one", () => {
    expect(shown("Iron Vanguard")).toBe("Iron Vanguard");
    expect(shown(0)).toBe("0");
  });

  it("treats a half-known member count as unknown", () => {
    expect(memberCountLabel(3, 20)).toBe("3 / 20");
    expect(memberCountLabel(3, undefined)).toBe(MISSING);
    expect(memberCountLabel(undefined, 20)).toBe(MISSING);
  });
});
