/**
 * The GUILD window's geometry, carried over from GuildScene.js. Coordinates
 * are relative to the WINDOW, not the stage.
 *
 * The browse list still shows a RANDOM SAMPLE of three, re-picked whenever a
 * genuinely new guild list arrives. That was a workaround for a section that
 * could not scroll — the kit has ScrollList now, so showing the whole list is
 * possible, but swapping a sample for a full list is a product decision and
 * nobody has made it. Parity for now.
 */
export const WINDOW = { width: 1072, height: 720 };
export const SECTION_X = 36;
export const SECTION_W = WINDOW.width - SECTION_X * 2;
export const TOP_Y = 96;
/** The "Found a Guild" / "My Guild" section — one height, whichever shows. */
export const TOP_H = 150;
const GAP = 20;
const BOTTOM_MARGIN = 20;

export const TOP_SECTION = { x: SECTION_X, y: TOP_Y, w: SECTION_W, h: TOP_H };
export const BROWSE_SECTION = {
  x: SECTION_X,
  y: TOP_Y + TOP_H + GAP,
  w: SECTION_W,
  h: WINDOW.height - (TOP_Y + TOP_H + GAP) - BOTTOM_MARGIN,
};

/** Padding inside a section, and where its heading sits. */
export const PAD = 24;
export const HEADING_Y = 20;

/** The create form: name, TAG, CREATE. */
export const CREATE_ROW = { y: 62, h: 54, nameW: 560, tagW: 150, buttonW: 166, gap: 20 };

export function createRow(): {
  nameX: number; nameW: number; tagX: number; tagW: number; buttonX: number; buttonW: number;
} {
  const nameX = PAD;
  const tagX = nameX + CREATE_ROW.nameW + CREATE_ROW.gap;
  return {
    nameX,
    nameW: CREATE_ROW.nameW,
    tagX,
    tagW: CREATE_ROW.tagW,
    buttonX: tagX + CREATE_ROW.tagW + CREATE_ROW.gap,
    buttonW: CREATE_ROW.buttonW,
  };
}

/** LEAVE above MY GUILD, the pair centred together in the section. */
export const MY_BUTTON = { w: 140, h: 46, gap: 10, marginRight: 20 };

export function myGuildButtons(): { x: number; leaveY: number; detailY: number } {
  const pairH = MY_BUTTON.h * 2 + MY_BUTTON.gap;
  const leaveY = (TOP_H - pairH) / 2;
  return {
    x: SECTION_W - MY_BUTTON.w - MY_BUTTON.marginRight,
    leaveY,
    detailY: leaveY + MY_BUTTON.h + MY_BUTTON.gap,
  };
}

/**
 * MY GUILD's own picture and members (2026-10-11): the guild's emblem on the
 * left, its name and line beside it, and under them a strip of the members'
 * portraits - as many as fit before the buttons, then "+N".
 */
export const MY_EMBLEM = { size: 110 };
export const MY_TEXT_X = PAD + MY_EMBLEM.size + 20;
/** 52: a 9-slice is never drawn smaller than twice its 26 px inset. */
export const MEMBER_STRIP = { y: 80, size: 52, gap: 8 };

/** How many member portraits the strip has room for, beside the buttons. */
export function memberStripFits(): number {
  const room = myGuildButtons().x - 20 - MY_TEXT_X;
  return Math.max(0, Math.floor((room + MEMBER_STRIP.gap) / (MEMBER_STRIP.size + MEMBER_STRIP.gap)));
}

/**
 * The strip's contents: the members that fit, and how many did not. When some
 * do not, the last slot gives way to the "+N", so the count is never hidden
 * behind a portrait.
 */
export function memberStrip<T>(members: readonly T[], fits = memberStripFits()): { shown: T[]; more: number } {
  if (members.length <= fits) return { shown: [...members], more: 0 };
  const shown = members.slice(0, Math.max(0, fits - 1));
  return { shown, more: members.length - shown.length };
}

/** A browse row's emblem, and where the row's text starts beside it. */
export const ROW_EMBLEM = { size: 76 };
export const ROW_TEXT_X = PAD + ROW_EMBLEM.size + 18;

/** The search box and its button, in the browse section's own header. */
export const SEARCH = { y: 14, h: 36, inputW: 200, buttonW: 90, gap: 8 };

export function searchRow(): { inputX: number; inputW: number; buttonX: number; buttonW: number } {
  const buttonX = SECTION_W - PAD - SEARCH.buttonW;
  return {
    inputX: buttonX - SEARCH.gap - SEARCH.inputW,
    inputW: SEARCH.inputW,
    buttonX,
    buttonW: SEARCH.buttonW,
  };
}

/** A browse row: two stacked buttons make it tall, which is why only three fit. */
export const BROWSE_ROW = { startY: 76, spacing: 124, dividerOffset: 12 };
export const ROW_BUTTON = { w: 140, h: 46, gap: 10, marginRight: 20 };
/** How many guilds the sample holds — what the section can actually show. */
export const SAMPLE_SIZE = 3;

export function browseRowY(i: number): number {
  return BROWSE_ROW.startY + i * BROWSE_ROW.spacing;
}

/** The stacked JOIN + SHOW GUILD pair, centred in the row. */
export function browseRowButtons(rowTop: number): { x: number; joinY: number; showY: number } {
  const pairH = ROW_BUTTON.h * 2 + ROW_BUTTON.gap;
  const joinY = rowTop + (BROWSE_ROW.spacing - 20 - pairH) / 2 + 4;
  return {
    x: SECTION_W - ROW_BUTTON.w - ROW_BUTTON.marginRight,
    joinY,
    showY: joinY + ROW_BUTTON.h + ROW_BUTTON.gap,
  };
}

/**
 * A random sample of the full list. Re-picked only when a genuinely new list
 * arrives, never on every render — a sample that reshuffled under the player's
 * cursor would move the row they were reaching for.
 */
export function pickSample<T>(guilds: readonly T[], count = SAMPLE_SIZE, rnd = Math.random): T[] {
  const pool = [...guilds];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

/**
 * Case-insensitive name/tag substring match over the WHOLE list — it is
 * already fetched in full, so this needs no server endpoint. A hit opens the
 * guild's own window directly.
 */
export function findGuild<T extends { name: string; tag: string }>(
  guilds: readonly T[],
  query: string,
): T | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return guilds.find((g) => g.name.toLowerCase().includes(q) || g.tag.toLowerCase().includes(q)) ?? null;
}
