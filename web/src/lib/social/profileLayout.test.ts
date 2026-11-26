/**
 * The Profile window's layout, and the one rule that is not just a number:
 * a value too wide for its card steps down rather than being cut.
 */
import { describe, it, expect } from "vitest";
import { FRAME_FILL_INSET } from "../equipment/shared.js";
import {
  WINDOW, CONTENT, AVATAR, AVATAR_PHOTO, NAME, LEVEL, ACTION, CARDS, CARD_VALUE_PAD, ACH,
  TOP_BTN, GEAR_ICON_BOX, gearButtonX, fitFontSize,
} from "./profileLayout";

describe("the window's blocks", () => {
  it("all sit inside it, clear of its own printed line", () => {
    const edge = FRAME_FILL_INSET;
    expect(AVATAR.x).toBeGreaterThanOrEqual(edge);
    expect(CARDS.x + CARDS.w * 2 + CARDS.gap).toBeLessThanOrEqual(WINDOW.width - edge);
    expect(ACH.tileY + ACH.size).toBeLessThanOrEqual(WINDOW.height - edge);
  });

  it("stacks name, level and the action button without overlapping", () => {
    expect(NAME.y).toBeLessThan(LEVEL.y);
    expect(LEVEL.y + LEVEL.size).toBeLessThanOrEqual(ACTION.y);
    expect(ACTION.y + ACTION.h).toBeLessThanOrEqual(CARDS.y);
  });

  it("keeps the name column clear of the avatar", () => {
    expect(NAME.x).toBeGreaterThanOrEqual(AVATAR.x + AVATAR.size);
  });

  it("lays the eight achievement tiles out with a real gap", () => {
    expect(ACH.spacing).toBeGreaterThan(ACH.size);
    expect(ACH.tileX + 7 * ACH.spacing + ACH.size).toBeLessThanOrEqual(WINDOW.width - FRAME_FILL_INSET);
  });

  it("spans the achievement row edge to edge, like the cards above it", () => {
    // the developer's ask: the row symmetric from both sides of the window,
    // not stopping short on the right
    expect(ACH.tileX).toBe(CONTENT.left);
    expect(ACH.tileX + 7 * ACH.spacing + ACH.size).toBe(CONTENT.right);
    expect(CARDS.x).toBe(CONTENT.left);
    expect(CARDS.x + CARDS.w * 2 + CARDS.gap).toBe(CONTENT.right);
    expect(CONTENT.left).toBe(WINDOW.width - CONTENT.right);
  });

  it("keeps the photo inside the frame's gold line, which is drawn under it", () => {
    // the frame is a 9-slice, so its line stays where the asset prints it,
    // FRAME_FILL_INSET to FRAME_FILL_INSET + 1 px in, whatever the box size;
    // the photo starts past it, with a pixel of the frame's dark between
    expect(AVATAR_PHOTO.inset).toBeGreaterThan(FRAME_FILL_INSET + 1);
  });
});

describe("the settings gear", () => {
  it("sits left of the home button, with the kit's gap", () => {
    const homeX = WINDOW.width - TOP_BTN.size - TOP_BTN.marginR;
    expect(gearButtonX() + TOP_BTN.size + TOP_BTN.gap).toBe(homeX);
  });

  it("uses a smaller glyph box than the house, so the two READ the same size", () => {
    // icon_settings fills 93% of its canvas against icon_home's 78%, so an
    // equal box renders the gear visibly bigger.
    expect(GEAR_ICON_BOX).toBeLessThan(30);
  });
});

describe("a value too wide for its card", () => {
  // A measure that is simply proportional to length — enough to exercise the rule.
  const measure = (text: string, px: number) => text.length * px * 0.6;

  it("steps down until it fits rather than being cut", () => {
    const maxW = CARDS.w - CARD_VALUE_PAD;
    const long = "THE EXCEEDINGLY LONG GUILD NAME";
    const px = fitFontSize(long, maxW, 36, measure);
    expect(px).toBeLessThan(36);
    expect(measure(long, px)).toBeLessThanOrEqual(maxW);
  });

  it("leaves a value that already fits at full size", () => {
    expect(fitFontSize("1840", CARDS.w - CARD_VALUE_PAD, 36, measure)).toBe(36);
  });

  it("stops at a floor rather than shrinking to nothing", () => {
    const px = fitFontSize("X".repeat(500), 10, 36, measure);
    expect(px).toBe(12);
  });
});
