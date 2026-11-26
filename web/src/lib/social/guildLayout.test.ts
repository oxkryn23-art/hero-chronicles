/**
 * The Guild window's layout and its two pure helpers.
 */
import { describe, it, expect } from "vitest";
import { FRAME_FILL_INSET } from "../equipment/shared.js";
import {
  WINDOW, TOP_SECTION, BROWSE_SECTION, PAD, CREATE_ROW, createRow, MY_BUTTON,
  myGuildButtons, SEARCH, searchRow, BROWSE_ROW, ROW_BUTTON, SAMPLE_SIZE,
  browseRowY, browseRowButtons, pickSample, findGuild,
} from "./guildLayout";

describe("the two sections", () => {
  it("stack without overlapping, both clear of the window's printed line", () => {
    expect(TOP_SECTION.y + TOP_SECTION.h).toBeLessThan(BROWSE_SECTION.y);
    expect(BROWSE_SECTION.y + BROWSE_SECTION.h).toBeLessThanOrEqual(WINDOW.height - FRAME_FILL_INSET);
    expect(TOP_SECTION.x).toBeGreaterThanOrEqual(FRAME_FILL_INSET);
  });

  it("are the same width — one replaces the other for a guild member", () => {
    expect(BROWSE_SECTION.w).toBe(TOP_SECTION.w);
    expect(BROWSE_SECTION.x).toBe(TOP_SECTION.x);
  });
});

describe("the create form", () => {
  it("runs name, TAG then CREATE, left to right inside the section", () => {
    const r = createRow();
    expect(r.nameX).toBe(PAD);
    expect(r.tagX).toBe(r.nameX + r.nameW + CREATE_ROW.gap);
    expect(r.buttonX).toBe(r.tagX + r.tagW + CREATE_ROW.gap);
    expect(r.buttonX + r.buttonW).toBeLessThanOrEqual(TOP_SECTION.w);
  });

  it("gives the name the most room — a tag is at most five characters", () => {
    const r = createRow();
    expect(r.nameW).toBeGreaterThan(r.tagW);
  });
});

describe("the member's own buttons", () => {
  it("centres the pair in the section rather than centring LEAVE alone", () => {
    // Centring LEAVE on its own and hanging MY GUILD under it pushed the
    // second button past the section's bottom edge.
    const b = myGuildButtons();
    const pairH = MY_BUTTON.h * 2 + MY_BUTTON.gap;
    expect(b.leaveY).toBe((TOP_SECTION.h - pairH) / 2);
    expect(b.detailY + MY_BUTTON.h).toBeLessThanOrEqual(TOP_SECTION.h);
    expect(b.detailY - (b.leaveY + MY_BUTTON.h)).toBe(MY_BUTTON.gap);
  });
});

describe("the search row", () => {
  it("sits at the section's right edge, box then button", () => {
    const r = searchRow();
    expect(r.buttonX + r.buttonW).toBe(BROWSE_SECTION.w - PAD);
    expect(r.inputX + r.inputW + SEARCH.gap).toBe(r.buttonX);
    expect(r.inputX).toBeGreaterThan(PAD);
  });
});

describe("the browse rows", () => {
  it("fit the sample inside the section", () => {
    const last = browseRowY(SAMPLE_SIZE - 1);
    const btn = browseRowButtons(last);
    expect(btn.showY + ROW_BUTTON.h).toBeLessThanOrEqual(BROWSE_SECTION.h);
  });

  it("stack JOIN above SHOW GUILD with the kit's own gap", () => {
    const btn = browseRowButtons(browseRowY(0));
    expect(btn.showY - (btn.joinY + ROW_BUTTON.h)).toBe(ROW_BUTTON.gap);
  });

  it("leave a real gap between rows — a divider sits in it", () => {
    expect(BROWSE_ROW.spacing).toBeGreaterThan(ROW_BUTTON.h * 2 + ROW_BUTTON.gap);
  });
});

describe("the sample", () => {
  const guilds = Array.from({ length: 9 }, (_, i) => ({ id: `g${i}`, name: `G${i}`, tag: `T${i}` }));

  it("takes as many as the section can show, never more", () => {
    expect(pickSample(guilds).length).toBe(SAMPLE_SIZE);
  });

  it("takes everything when there is less than a full sample", () => {
    expect(pickSample(guilds.slice(0, 2)).length).toBe(2);
    expect(pickSample([]).length).toBe(0);
  });

  it("draws without repeating a guild", () => {
    const ids = pickSample(guilds, 3, () => 0.5).map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the search", () => {
  const guilds = [
    { id: "a", name: "Iron Vanguard", tag: "IRNV" },
    { id: "b", name: "Dawn Wardens", tag: "DAWN" },
  ];

  it("matches a name or a tag, ignoring case, on part of the word", () => {
    expect(findGuild(guilds, "vanguard")?.id).toBe("a");
    expect(findGuild(guilds, "dawn")?.id).toBe("b");
    expect(findGuild(guilds, "IRNV")?.id).toBe("a");
    expect(findGuild(guilds, "ward")?.id).toBe("b");
  });

  it("finds nothing for an empty query rather than the first guild", () => {
    expect(findGuild(guilds, "")).toBeNull();
    expect(findGuild(guilds, "   ")).toBeNull();
  });

  it("returns null when nothing matches", () => {
    expect(findGuild(guilds, "nope")).toBeNull();
  });
});
