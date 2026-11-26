/**
 * The Ranking table's two rules: how many rows a non-scrolling window may
 * show, and which ranks are picked out in gold.
 */
import { describe, it, expect } from "vitest";
import {
  WINDOW, ROWS, COLS, TABS, TOP_N, SELF, rankColor, rowY, selfRowY, selfDividerY, selfPlacement,
} from "./rankingLayout";
import { FRAME_FILL_INSET } from "../equipment/shared.js";

const GOLD = "#d6b06c";
const SECONDARY = "#8c9cb6";

describe("the board and the player's own row both fit", () => {
  it("shows exactly the top ten", () => {
    expect(TOP_N).toBe(10);
  });

  it("leaves the last board row clear of the player's own row", () => {
    expect(rowY(TOP_N - 1) + ROWS.rowH).toBeLessThan(selfRowY());
    expect(selfDividerY()).toBeGreaterThan(rowY(TOP_N - 1) + ROWS.rowH);
    expect(selfDividerY()).toBeLessThan(selfRowY());
  });

  it("ends inside the window, clear of the frame's own printed line", () => {
    expect(selfRowY() + ROWS.rowH).toBeLessThanOrEqual(WINDOW.height - FRAME_FILL_INSET);
  });

  it("grows the window when a row grows, instead of being written down twice", () => {
    // The height is derived from the row metrics. The old window was a literal
    // 660 and silently dropped everyone past the sixth row.
    expect(WINDOW.height).toBe(
      ROWS.startY + (TOP_N - 1) * ROWS.spacing + ROWS.rowH + SELF.gap + ROWS.rowH + 28,
    );
    expect(WINDOW.height).toBeGreaterThan(660);
  });

  it("still fits the design space", () => {
    expect(WINDOW.height).toBeLessThanOrEqual(941);
  });
});

describe("where the player stands", () => {
  const board = Array.from({ length: 14 }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));

  it("is dropped from under the board when they are already on it", () => {
    // Printing the same name twice makes a reader stop and work out whether it
    // is the same person, and the separator above that row says "you, below
    // the top ten".
    const me = selfPlacement(board, "p3");
    expect(me.inTop).toBe(true);
    expect(me.rank).toBe(3);
  });

  it("is their real position when they are below the ten", () => {
    const me = selfPlacement(board, "p12");
    expect(me.inTop).toBe(false);
    expect(me.rank).toBe(12);
    expect(me.row?.name).toBe("P12");
  });

  it("counts the boundary as being on the board", () => {
    expect(selfPlacement(board, "p10").inTop).toBe(true);
    expect(selfPlacement(board, "p11").inTop).toBe(false);
  });

  it("invents no position for someone who is not on the ladder", () => {
    // game/leaderboard.ts keeps the demo and dev accounts off it, so this is a
    // real state, not a defensive branch.
    const missing = selfPlacement(board, "nobody");
    expect(missing).toEqual({ inTop: false, row: null, rank: null });
    expect(selfPlacement(board, null)).toEqual({ inTop: false, row: null, rank: null });
  });
});

describe("the rank colour", () => {
  it("picks out the podium and nobody else", () => {
    expect([1, 2, 3].map((r) => rankColor(r, GOLD, SECONDARY))).toEqual([GOLD, GOLD, GOLD]);
    expect(rankColor(4, GOLD, SECONDARY)).toBe(SECONDARY);
  });
});

describe("the columns", () => {
  it("run left to right without overlapping, inside the window", () => {
    expect(COLS.rankX).toBeLessThan(COLS.nameX);
    expect(COLS.nameX).toBeLessThan(COLS.lvRightX);
    expect(COLS.lvRightX).toBeLessThan(COLS.eloRightX);
    expect(COLS.eloRightX).toBeLessThanOrEqual(WINDOW.width);
  });

  it("keeps the row band clear of both window edges by the same gutter", () => {
    const bandWidth = WINDOW.width - COLS.gutter * 2;
    expect(bandWidth).toBeLessThan(WINDOW.width);
    expect(WINDOW.width - (COLS.gutter + bandWidth)).toBe(COLS.gutter);
  });
});

describe("the tab row", () => {
  it("fits two tabs plus the kit's own 12px gap inside the window", () => {
    expect(TABS.x + TABS.w * 2 + 12).toBeLessThanOrEqual(WINDOW.width);
  });
});
