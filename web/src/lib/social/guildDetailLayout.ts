/**
 * The GUILD DETAIL window's geometry, carried over from GuildDetailScene.js.
 * Coordinates are relative to the WINDOW, not the stage.
 *
 * Several numbers here were measured against a live render and cost a bug
 * each; none of them were re-derived for the DOM version.
 */
export const WINDOW = { width: 1200, height: 760 };

export const SIDEBAR_X = 30;
export const SIDEBAR_W = 216;
export const PANEL_TOP = 108;
const PANEL_BOTTOM_MARGIN = 30;

/**
 * The sidebar and the content panel stand side by side with a real gap. They
 * used to OVERLAP by 10px and hide the join under six hand-drawn rectangles;
 * a painted colour cannot follow a 9-slice's antialiased line and a flat patch
 * cannot follow a gradient, and three rounds of tuning never made that join
 * disappear. So they are two complete frames with nothing drawn between them.
 */
export const PANEL_GAP = 12;

export const PANEL_H = WINDOW.height - PANEL_TOP - PANEL_BOTTOM_MARGIN;
export const CONTENT_X = SIDEBAR_X + SIDEBAR_W + PANEL_GAP;
export const CONTENT_W = WINDOW.width - SIDEBAR_X - CONTENT_X;

export const SIDEBAR_HEADER = { labelY: 26, lineY: 50, lineInset: 20 };
export const SIDEBAR_TABS = { relX: 20, h: 58, gap: 12, firstY: 70 };

export function sidebarTabY(i: number): number {
  return SIDEBAR_TABS.firstY + i * (SIDEBAR_TABS.h + SIDEBAR_TABS.gap);
}
export const SIDEBAR_TAB_W = SIDEBAR_W - SIDEBAR_TABS.relX * 2;

/**
 * The footer is laid out UP from the panel's bottom edge minus `bottomPad`.
 * At a fixed reserve of 150 the meta line ran 6px past the panel's edge; at
 * 160 it stopped overrunning but sat ~3px off it, thinner than the frame's own
 * printed line, so it read as glued to it. Stating the pad rather than leaving
 * it to whatever a reserve happens not to use is what stops that recurring.
 */
export const EMBLEM = { size: 96, metaGap: 42, metaH: 19, bottomPad: 18 };

export function emblemY(): number {
  return PANEL_TOP + PANEL_H - EMBLEM.bottomPad - EMBLEM.metaH - EMBLEM.metaGap - EMBLEM.size;
}

export const CONTENT_HEADER = { titleY: 22, lineY: 54, inset: 24 };

export const ROW = { h: 84, spacing: 94 };

/**
 * The name / last-seen / role stack has to fit INSIDE the row frame's printed
 * line. Measured on an 84px row: the line runs rows 4-6 at the top and 78-80
 * at the bottom, so the free interior is 7..77. The role label used to start
 * at 64 and end at 81 — right over the bottom line. Stacked with 2px between
 * them and centred in that interior they run 10..74: 4px clear of each line,
 * and centred on the avatar (12..72) as well.
 */
export const ROW_CONTENT = {
  avatarSize: 60, avatarOffset: 12,
  nameOffsetX: 88, nameOffsetY: 10, nameSize: 20,
  lastSeenOffsetX: 88, lastSeenOffsetY: 37, lastSeenSize: 14,
  roleOffsetX: 88, roleOffsetY: 57, roleSize: 13,
  contribGapFromBtn: 20, contribValueSize: 20, contribCaptionSize: 12,
  btnW: 130, btnH: 44, btnMarginRight: 20,
  /** MANAGE, left of VISIT: it opens the row's own buttons (ROW_ACTIONS). */
  manageW: 116, manageGap: 10,
};

/**
 * A row's MANAGE opens a strip of buttons under that row - promote, demote,
 * hand over, remove - and pushes the rows below it down: the actions stay at
 * the member they are about, with no page of their own (the developer,
 * 2026-10-17). Each button is as wide as its own label needs.
 */
export const ROW_ACTIONS = {
  h: 56, btnH: 44, gap: 10, btnGap: 10, x: ROW_CONTENT.nameOffsetX,
  widths: { promote: 170, demote: 210, transfer: 240, kick: 110 },
};

/** The rank on every row, in its own colour: gold for the leader, as the frame. */
export const ROLE_COLOR: Record<string, string> = {
  leader: "#f5d696",
  deputy: "#e8a96a",
  officer: "#8cbeeb",
  member: "#5c6a80",
};

/**
 * The GUILD INFO tab, under its six facts (CONTENT_HEADER.lineY + 30, 40 a
 * row): the description, its EDIT, and - for the leader - DISBAND at the
 * panel's foot. Content-panel coordinates.
 */
export const INFO_ROW = { firstY: CONTENT_HEADER.lineY + 30, step: 40 };
export const DESCRIPTION = {
  labelY: INFO_ROW.firstY + 6 * INFO_ROW.step + 12,
  textY: INFO_ROW.firstY + 6 * INFO_ROW.step + 46,
  h: 112, btnW: 120, btnH: 40, btnGap: 10,
};
export const DISBAND_BUTTON = { w: 210, h: 44, bottomPad: 24 };

/** One waiting player, in the leader's queue. */
export const REQUEST_ROW = {
  h: 78, gap: 10, btnW: 108, btnH: 40, btnGap: 10, marginRight: 20,
  /** The asker's portrait, inside the row's own line, and the text beside it. */
  pic: 56, picInset: 12, textX: 82,
};
export const POLICY_BUTTON = { w: 190, h: 44 };

/**
 * The leader's INVITES tab: a name field and INVITE under the header, then
 * the invitations still open, one REQUEST_ROW-shaped row each with CANCEL.
 */
export const INVITE_FORM = { y: 74, h: 46, fieldW: 360, buttonW: 150, gap: 12 };
export const INVITE_LIST_Y = INVITE_FORM.y + INVITE_FORM.h + 44;

/**
 * The DEFENSE TEAM tab (own guild only): the team that defends this player in
 * a guild war. The four slots, then a smaller copy of the Heroes screen's
 * HEROES bar to pick from, in content-panel coordinates.
 *
 * The tile sizes are ones the bake already paints (bakedArt.ts AVATAR_KINDS:
 * 128 and 120, framed) - a size outside that list draws no avatar at all.
 * 120 leaves room for six tiles a page between the two arrows; the slots keep
 * the Heroes screen's 128. The three gaps - under the header rule, between the
 * slots and the HEROES heading, under the bar - are equal.
 */
const DEF_SLOT = 128;
const DEF_TILE = 120;
const DEF_GAP = 12;
const DEF_HEADING_H = 24;
const DEF_HEADING_TO_TILES = 20;
const DEF_ARROW_W = 28;
const DEF_ARROW_GAP = 14;
const DEF_TILE_COUNT = 6;
const defRowsH = DEF_SLOT + DEF_HEADING_H + DEF_HEADING_TO_TILES + DEF_TILE;
const defSpace = Math.floor((PANEL_H - CONTENT_HEADER.lineY - defRowsH) / 3);
const defSlotsY = CONTENT_HEADER.lineY + defSpace;
const defHeadingY = defSlotsY + DEF_SLOT + defSpace + DEF_HEADING_H / 2;
const defTilesW = DEF_TILE_COUNT * DEF_TILE + (DEF_TILE_COUNT - 1) * DEF_GAP;
const defTileX = Math.round((CONTENT_W - defTilesW) / 2);
const defDividerX = CONTENT_HEADER.inset + 140;

export const DEFENSE_TAB = {
  slotSize: DEF_SLOT,
  slotGap: DEF_GAP,
  slotsY: defSlotsY,
  slotsX: Math.round((CONTENT_W - (4 * DEF_SLOT + 3 * DEF_GAP)) / 2),
};

/** The HEROES bar's own shape (HEROES_BAR in equipment/shared.js), shrunk to fit. */
export const DEFENSE_BAR = {
  headingX: CONTENT_HEADER.inset, headingY: defHeadingY, headingCap: 16,
  dividerX: defDividerX, dividerY: defHeadingY, dividerW: CONTENT_W - CONTENT_HEADER.inset - defDividerX,
  tileX: defTileX, tileY: defHeadingY + DEF_HEADING_H / 2 + DEF_HEADING_TO_TILES, tileSize: DEF_TILE,
  spacing: DEF_TILE + DEF_GAP,
  tileCount: DEF_TILE_COUNT,
  chevronX: defTileX + defTilesW + DEF_ARROW_GAP + DEF_ARROW_W / 2, chevronW: DEF_ARROW_W,
  chevronPrevX: defTileX - DEF_ARROW_GAP - DEF_ARROW_W / 2,
};

/** Where the roster scrolls, inside the content panel. */
export function rosterViewport(): { x: number; y: number; w: number; h: number } {
  const top = PANEL_TOP + CONTENT_HEADER.lineY + 16;
  return {
    x: CONTENT_HEADER.inset,
    y: top,
    w: CONTENT_W - CONTENT_HEADER.inset * 2,
    h: PANEL_TOP + PANEL_H - top - 16,
  };
}

/** Where the buttons sit in a member row of this width. */
export function memberRowButtons(rowW: number, mayManage: boolean): {
  actionX: number; manageX: number; contribX: number; btnY: number;
} {
  const C = ROW_CONTENT;
  const actionX = rowW - C.btnW - C.btnMarginRight;
  const manageX = actionX - C.manageGap - C.manageW;
  return {
    actionX,
    manageX,
    contribX: (mayManage ? manageX : actionX) - C.contribGapFromBtn,
    btnY: (ROW.h - C.btnH) / 2,
  };
}

/**
 * Each row's top in the roster, with the open row (if any) pushing the rows
 * under it down by its strip, and the roster's whole height.
 */
export function rosterTops(ids: readonly string[], openId: string | null): { tops: number[]; height: number } {
  let y = 0;
  const tops = ids.map((id) => {
    const top = y;
    y += ROW.spacing + (id === openId ? ROW_ACTIONS.h : 0);
    return top;
  });
  // `y` already holds the open row's strip, wherever that row is.
  return { tops, height: ids.length ? y - ROW.spacing + ROW.h : 0 };
}

/** What to print where a guild field is missing — an em dash, never "undefined". */
export const MISSING = "—";

const has = (v: unknown): boolean =>
  v !== undefined && v !== null && v !== "" && !(typeof v === "number" && !Number.isFinite(v));

/** A plain `?? MISSING` would not do: NaN and "" are both "present". */
export function shown(v: unknown): string {
  return has(v) ? `${v}` : MISSING;
}

export function memberCountLabel(memberCount: unknown, memberCap: unknown): string {
  return has(memberCount) && has(memberCap) ? `${memberCount} / ${memberCap}` : MISSING;
}
