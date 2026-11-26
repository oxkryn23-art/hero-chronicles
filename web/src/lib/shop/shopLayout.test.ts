/**
 * The Shop's geometry. These check the RULES the layout has to satisfy — the
 * grid is centred, the tabs do not overlap, the price button sits inside its
 * card — rather than restating the constants, which a copy of the file would
 * satisfy just as well.
 */
import { describe, it, expect } from "vitest";
import { CONTENT, GRID, CARD, TABS, cardPosition, priceBox, SIDEBAR, SEAM } from "./shopLayout";

describe("the card grid", () => {
  it("is centred in the content panel, with equal margins either side", () => {
    const first = cardPosition(0);
    const last = cardPosition(GRID.cols - 1);
    const leftMargin = first.x - CONTENT.x;
    const rightMargin = CONTENT.x + CONTENT.w - (last.x + GRID.cardW);
    expect(leftMargin).toBeCloseTo(rightMargin, 6);
    expect(leftMargin).toBeGreaterThan(0);
  });

  it("wraps after a full row and drops by the card plus the gap", () => {
    expect(cardPosition(GRID.cols).x).toBe(cardPosition(0).x);
    expect(cardPosition(GRID.cols).y - cardPosition(0).y).toBe(GRID.cardH + GRID.gapY);
  });

  it("leaves a real gap between neighbours — no two cards' frame lines touch", () => {
    expect(cardPosition(1).x - (cardPosition(0).x + GRID.cardW)).toBe(GRID.gapX);
  });

  it("keeps both rows inside the content panel", () => {
    const last = cardPosition(GRID.cols * GRID.rows - 1);
    expect(last.y + GRID.cardH).toBeLessThanOrEqual(CONTENT.y + CONTENT.h);
  });
});

describe("a card's price button", () => {
  it("sits inside the card, clear of both side edges by the same margin", () => {
    const { x, y } = cardPosition(0);
    const p = priceBox(x, y);
    expect(p.x - x).toBe(CARD.priceMarginX);
    expect(x + GRID.cardW - (p.x + p.w)).toBe(CARD.priceMarginX);
    expect(p.y + p.h).toBeLessThan(y + GRID.cardH);
  });

  it("clears the rarity line above it, so the two never collide", () => {
    const { x, y } = cardPosition(0);
    expect(priceBox(x, y).y).toBeGreaterThan(y + CARD.subOffsetY);
  });
});

describe("the stacked sidebar tabs", () => {
  it("leave a real gap rather than overlapping their own frame lines", () => {
    // The bug this spacing exists to prevent: ys 56 apart with h 62 glued the
    // two tabs' printed lines together.
    for (let i = 1; i < TABS.ys.length; i++) expect(TABS.ys[i]! - TABS.ys[i - 1]!).toBeGreaterThan(TABS.h);
  });

  it("stack evenly, from the top, with no hole where a tab was", () => {
    const steps = TABS.ys.slice(1).map((y, i) => y - TABS.ys[i]!);
    expect(new Set(steps).size).toBe(1);
    expect(TABS.ys[0]).toBe(226);
  });

  it("fit inside the sidebar panel", () => {
    expect(TABS.x).toBeGreaterThanOrEqual(SIDEBAR.x);
    expect(TABS.x + TABS.w).toBeLessThanOrEqual(SIDEBAR.x + SIDEBAR.w);
    for (const y of TABS.ys) expect(y + TABS.h).toBeLessThanOrEqual(SIDEBAR.y + SIDEBAR.h);
  });

  it("has a label and a key per row", () => {
    expect(TABS.labels).toHaveLength(TABS.ys.length);
    expect(TABS.keys).toHaveLength(TABS.ys.length);
  });
});

describe("the gradient the two panels share", () => {
  it("spans both of them, so no colour jump can appear at the seam", () => {
    expect(SEAM.x).toBeLessThanOrEqual(SIDEBAR.x + 4);
    expect(SEAM.x + SEAM.w).toBeGreaterThanOrEqual(CONTENT.x + CONTENT.w - 4);
  });
});
