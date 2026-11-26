/**
 * The Friends window's layout. The rule that matters most here is the one the
 * scene did not have: a list must have a real bottom, because the server lets
 * a player hold far more rows than the window can show.
 */
import { describe, it, expect } from "vitest";
import { FRAME_FILL_INSET } from "../equipment/shared.js";
import {
  WINDOW, TABS, SEARCH, ROW_SPACING, ROW_BUTTON, GUTTER,
  FRIENDS_LIST, REQUESTS_LIST, REQUESTS_HEADER_Y, CLEAR_BUTTON,
  rowsInView, searchRow,
} from "./friendsLayout";

/** What the server actually allows, from config.friends. */
const SERVER_CAP = 50;

describe("the lists have a real bottom", () => {
  it("end inside the window, clear of its own printed line", () => {
    for (const l of [FRIENDS_LIST, REQUESTS_LIST]) {
      expect(l.y + l.h).toBeLessThanOrEqual(WINDOW.height - FRAME_FILL_INSET);
      expect(l.x).toBeGreaterThanOrEqual(FRAME_FILL_INSET);
      expect(l.x + l.w).toBeLessThanOrEqual(WINDOW.width - FRAME_FILL_INSET);
    }
  });

  it("show fewer rows than a player can have — which is why they scroll", () => {
    // The scene drew all of them anyway: 50 friends came to 3,500px of rows in
    // a 600px window. The bound is the point, not the exact number.
    expect(rowsInView(FRIENDS_LIST.h)).toBeGreaterThan(0);
    expect(rowsInView(FRIENDS_LIST.h)).toBeLessThan(SERVER_CAP);
    expect(rowsInView(REQUESTS_LIST.h)).toBeLessThan(SERVER_CAP);
  });

  it("gives the requests tab more room than the friends tab — it has no search row", () => {
    expect(REQUESTS_LIST.h).toBeGreaterThan(FRIENDS_LIST.h);
    expect(REQUESTS_LIST.y).toBeLessThan(FRIENDS_LIST.y);
  });

  it("counts a row as visible only when the whole row fits", () => {
    expect(rowsInView(ROW_SPACING * 3)).toBe(3);
    expect(rowsInView(ROW_SPACING * 3 - 1)).toBe(2);
    expect(rowsInView(0)).toBe(0);
  });
});

describe("the search row", () => {
  it("starts on the gutter and stays inside the opposite one", () => {
    // Not flush right: the scene's own widths (770 + 20 + 190) leave 20px of
    // slack against the 1000px between the gutters. Carried over as it is.
    const r = searchRow();
    expect(r.fieldX).toBe(GUTTER);
    expect(r.buttonX).toBe(r.fieldX + r.fieldW + SEARCH.gap);
    expect(r.buttonX + r.buttonW).toBeLessThanOrEqual(WINDOW.width - GUTTER);
  });

  it("keeps the field wider than the button — one holds a typed name", () => {
    const r = searchRow();
    expect(r.fieldW).toBeGreaterThan(r.buttonW);
  });

  it("sits between the tabs and the list, touching neither", () => {
    expect(SEARCH.y).toBeGreaterThan(TABS.y + TABS.h);
    expect(SEARCH.y + SEARCH.h).toBeLessThan(FRIENDS_LIST.y);
  });
});

describe("a row's buttons", () => {
  it("fit two side by side inside the list, with the kit's gap", () => {
    // ACCEPT + DECLINE is the widest a row gets.
    const twoWide = ROW_BUTTON.w * 2 + ROW_BUTTON.gap;
    expect(twoWide).toBeLessThan(REQUESTS_LIST.w);
  });

  it("are shorter than the row, so two rows' buttons cannot touch", () => {
    expect(ROW_BUTTON.h).toBeLessThan(ROW_SPACING);
  });
});

describe("the requests header", () => {
  it("sits below the tab row rather than through it", () => {
    // At LIST_TOP - 34 this line ran straight through the FRIENDS tab button.
    expect(REQUESTS_HEADER_Y).toBeGreaterThan(TABS.y + TABS.h);
    expect(REQUESTS_HEADER_Y + CLEAR_BUTTON.h / 2).toBeLessThanOrEqual(REQUESTS_LIST.y);
  });
});
