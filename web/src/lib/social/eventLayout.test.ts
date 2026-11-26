/**
 * The Event window's layout rules: the two sections fit the window, the code
 * row is one small row inside its section, the event's two columns and every
 * button fit their section at the kit's smallest 9-slice, and the countdown
 * reads in days and hours (hours and minutes on the last day).
 */
import { describe, it, expect } from "vitest";
import { FRAME_FILL_INSET } from "../equipment/shared.js";
import {
  WINDOW, EVENT_SECTION, REDEEM_SECTION, PAD, EVENT_BODY, REDEEM_BODY, LEFT, RIGHT, LADDER,
  redeemRow, statBox, findButtons, agentButton, tabButton, formatEndsIn, formatWait,
} from "./eventLayout";

describe("the two sections", () => {
  it("stack without overlapping, both clear of the window's own printed line", () => {
    // FRAME_FILL_INSET, not INSET: the 9-slice's corner is 26px, but the line
    // it prints sits 4px in from the edge, and that line is what a section
    // must not run under.
    const edge = FRAME_FILL_INSET;
    expect(EVENT_SECTION.y + EVENT_SECTION.h).toBeLessThan(REDEEM_SECTION.y);
    expect(REDEEM_SECTION.y + REDEEM_SECTION.h).toBeLessThanOrEqual(WINDOW.height - edge);
    expect(EVENT_SECTION.x).toBeGreaterThanOrEqual(edge);
    expect(EVENT_SECTION.x + EVENT_SECTION.w).toBeLessThanOrEqual(WINDOW.width - edge);
  });

  it("are the same width and sit on the same left edge", () => {
    expect(REDEEM_SECTION.w).toBe(EVENT_SECTION.w);
    expect(REDEEM_SECTION.x).toBe(EVENT_SECTION.x);
  });
});

describe("the code row", () => {
  it("is one row: label, box, button and its answer, inside the section's paddings", () => {
    const r = redeemRow();
    expect(r.labelX).toBe(PAD);
    expect(r.fieldX).toBe(PAD + REDEEM_BODY.labelW);
    expect(r.buttonX).toBe(r.fieldX + r.fieldW);
    expect(r.messageX).toBeGreaterThan(r.buttonX + r.buttonW);
    expect(r.messageX + REDEEM_BODY.messageW).toBe(REDEEM_SECTION.w - PAD);
  });

  it("leaves the box the larger share — it holds typed text, the button one word", () => {
    const r = redeemRow();
    expect(r.fieldW).toBeGreaterThan(r.buttonW);
  });

  it("fits inside the section's own height, at the kit's smallest 9-slice", () => {
    const r = redeemRow();
    expect(r.y + r.h).toBeLessThan(REDEEM_SECTION.h);
    expect(r.h).toBeGreaterThanOrEqual(52); // twice the 26 px inset
  });

  it("is small: the event has the window", () => {
    expect(REDEEM_SECTION.h * 4).toBeLessThan(EVENT_SECTION.h);
  });
});

describe("the event", () => {
  const boxes = () => [
    ...Array.from({ length: EVENT_BODY.stats.count }, (_, i) => statBox(i)),
    findButtons().find, findButtons().cancel,
    ...Array.from({ length: EVENT_BODY.agents.count }, (_, i) => agentButton(i)),
    tabButton(0), tabButton(1),
  ];

  it("keeps every box inside the section's paddings, at the kit's smallest 9-slice", () => {
    for (const b of boxes()) {
      expect(b.x).toBeGreaterThanOrEqual(PAD);
      expect(b.x + b.w).toBeLessThanOrEqual(EVENT_SECTION.w - PAD);
      expect(b.y + b.h).toBeLessThanOrEqual(EVENT_SECTION.h - PAD);
      expect(Math.min(b.w, b.h)).toBeGreaterThanOrEqual(52);
    }
  });

  it("keeps the left column's rows in its column, and the right column's in its", () => {
    for (const b of [statBox(EVENT_BODY.stats.count - 1), findButtons().cancel, agentButton(EVENT_BODY.agents.count - 1)]) {
      expect(b.x + b.w).toBeLessThanOrEqual(LEFT.x + LEFT.w);
    }
    expect(tabButton(0).x).toBe(RIGHT.x);
    expect(tabButton(1).x + tabButton(1).w).toBe(RIGHT.x + RIGHT.w);
    expect(LEFT.x + LEFT.w).toBeLessThan(RIGHT.x);
  });

  it("stacks the left column without overlap: stats, find, the Agent, the note", () => {
    expect(statBox(0).y + statBox(0).h).toBeLessThan(findButtons().find.y);
    expect(findButtons().find.y + findButtons().find.h).toBeLessThan(EVENT_BODY.agentLabelY);
    expect(EVENT_BODY.agentLabelY).toBeLessThan(agentButton(0).y);
    expect(agentButton(0).y + agentButton(0).h).toBeLessThan(EVENT_BODY.noteY);
  });

  it("fits a ten-row ladder and the player's own row under its tabs", () => {
    expect(LADDER.rowsY).toBeGreaterThan(tabButton(0).y + tabButton(0).h);
    expect(LADDER.rowsY + 11 * LADDER.rowH).toBeLessThanOrEqual(EVENT_SECTION.h - PAD + 8);
  });
});

describe("the countdown", () => {
  const H = 60 * 60 * 1000;

  it("reads in days and hours, and in hours and minutes on the last day", () => {
    const now = 1_700_000_000_000;
    expect(formatEndsIn(now + (2 * 24 + 14) * H, now)).toBe("ends in 2d 14h");
    expect(formatEndsIn(now + 3 * H + 5 * 60_000, now)).toBe("ends in 3h 05m");
  });

  it("never counts backwards once the event is over", () => {
    const now = 1_700_000_000_000;
    expect(formatEndsIn(now - 5 * H, now)).toBe("ends in 0h 00m");
  });

  it("counts a search in minutes and seconds", () => {
    expect(formatWait(7_400)).toBe("0:07");
    expect(formatWait(75_000)).toBe("1:15");
  });
});
