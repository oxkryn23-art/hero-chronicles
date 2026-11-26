/**
 * The guild windows on the PC layout (the developer, 2026-10-18; since
 * 2026-10-31 his pick F of the UI proposals, on the PC kit): the guild on the
 * left, a table beside it with every column lined up under its header, every
 * row the same height and every member's actions IN that member's row (no strip
 * under it).
 *
 * Coordinates are relative to the WINDOW (ui/pcKit.ts PC_FULL_WINDOW) or to the
 * part they are named after. PcGuild.svelte (the GUILD window) and
 * PcGuildHall.svelte (one guild) stand on the same left column, so moving from
 * one to the other keeps the frame.
 *
 * What a row OFFERS is never decided here: `rowActions` (guildMemberActions.ts)
 * reads the server's own table (src/game/guildRoles.ts). This file only puts
 * each offered action in its own fixed slot, so the buttons of every row stand
 * in the same columns whatever that row offers.
 */
import type { GuildRole } from "../api";
import { GUILD_RANK } from "../../../../src/game/guildRoles";
import { PC_BODY, PC_FULL_WINDOW } from "../ui/pcKit";
import type { MemberRowActions } from "./guildMemberActions";

/** Where a large kit window's content stands: under the title row, the same margin left and right. */
export const PC_CONTENT = (() => {
  const y = 96;
  return { x: PC_BODY.side, y, w: PC_FULL_WINDOW.w - PC_BODY.side * 2, h: PC_FULL_WINDOW.h - y - PC_BODY.bottom };
})();

/**
 * A table that takes a whole panel (the hall's REQUESTS and INVITES): the tool
 * row (title left, search and buttons right), the column headers, then the rows.
 */
export const TABLE = {
  pad: 20,
  toolY: 18,
  toolH: 44,
  headY: 78,
  rowsY: 104,
  rowH: 74,
  rowGap: 0,
  /** A cell's text inset from the row's own edge. */
  cellPad: 16,
  btnH: 36,
  btnGap: 8,
  btnText: 16,
  avatar: 58,
};
export const ROW_W = PC_CONTENT.w - TABLE.pad * 2;

/** The column both guild windows stand on: the crest, three facts, ABOUT, and its buttons on the floor. */
export const GUILD_SIDE = (() => {
  const w = 340, h = PC_CONTENT.h, tileGap = 10;
  return {
    x: PC_CONTENT.x, y: PC_CONTENT.y, w, h,
    crest: { h: 300, emblem: 190, emblemY: 14, nameY: 212, subY: 256 },
    tile: { y: 312, h: 72, gap: tileGap, w: (w - tileGap * 2) / 3 },
    aboutY: 396,
    /** The buttons on the column's floor, and the gap above and between them. */
    btnH: 46,
    gap: 12,
    btnGap: 8,
    /** A panel's title row (ui/pcKit.css `.pc-panel-head`). */
    panelHead: 46,
    pad: 16,
  };
})();
/** How tall ABOUT is: to the floor, or to the buttons standing on it. */
export const aboutHeight = (buttons: boolean): number =>
  GUILD_SIDE.h - GUILD_SIDE.aboutY - (buttons ? GUILD_SIDE.btnH + GUILD_SIDE.gap : 0);

const SIDE_BTN_MIN: Record<string, number> = { leave: 96, disband: 112 };
/** The room each button on the column's floor gets: the first takes what the others leave. */
export function sideButtonWidths(keys: readonly string[]): number[] {
  const free = GUILD_SIDE.w - GUILD_SIDE.btnGap * Math.max(0, keys.length - 1);
  const rest = keys.slice(1).reduce((n, k) => n + (SIDE_BTN_MIN[k] ?? 0), 0);
  return keys.map((k, i) => (i === 0 ? free - rest : (SIDE_BTN_MIN[k] ?? 0)));
}
/** INVITE PLAYER is the whole word where it fits (the developer's pick F), INVITE beside DISBAND. */
export const inviteWord = (w: number): string => (w >= 172 ? "INVITE PLAYER" : "INVITE");

/**
 * One guild's window: the tabs in the title row, then three columns - the
 * guild, its members, its chat, the outer two of one width. The chat is the
 * viewer's own guild's only, so another guild's members take its room too. The
 * other tabs take all three.
 */
export const HALL = (() => {
  const { x, y, w, h } = PC_CONTENT;
  const gap = 20, side = GUILD_SIDE.w, chat = GUILD_SIDE.w, pad = 6;
  const mainX = x + side + gap;
  const mainW = w - side - chat - gap * 2;
  const mainWideW = w - side - gap;
  return {
    y, h, pad, gap,
    chat: { x: mainX + mainW + gap, y, w: chat, h },
    main: { x: mainX, y, w: mainW, h },
    mainWide: { x: mainX, y, w: mainWideW, h },
    full: { x, y, w, h },
    rowW: mainW - pad * 2,
    rowWideW: mainWideW - pad * 2,
    rowH: 74,
    avatar: 58,
    /** The search and SORT over the list, the headers, then the framed list. */
    toolH: 44,
    sortW: 170,
    headY: 56,
    listY: 82,
    /** A row's two tiers of actions, and SHOW between them. */
    slotH: 30,
    slotGap: 4,
    visitH: 36,
  };
})();

/**
 * A column: where its text starts (`x`, left) or ends (`x`, right), in row
 * coordinates - its header stands on the same edge, so a header and its
 * values line up whatever their lengths. `w` is the room the text has.
 */
export interface Column {
  key: string;
  head: string;
  x: number;
  w: number;
  align: "left" | "right";
}

/**
 * The GUILD window for a player browsing (the developer's round of 2026-10-31):
 * the column above - the form that founds a guild or the viewer's own guild -
 * and BROWSE GUILDS with rows large enough for a crest and a name over its tag.
 */
export const BROWSE = (() => {
  const { x, y, w, h } = PC_CONTENT;
  const gap = 20, pad = 6, sidePad = 20;
  const mainW = w - GUILD_SIDE.w - gap;
  const rowW = mainW - pad * 2;
  const P = 12;
  const slotW = { accept: 100, primary: 110, show: 84 };
  const show = rowW - P - slotW.show;
  const primary = show - TABLE.btnGap - slotW.primary;
  const accept = primary - TABLE.btnGap - slotW.accept;
  return {
    y, h, pad, rowW, rowH: 78, rowGap: 0, emblem: 66, btnH: 38, btnText: 16, sidePad, sideIn: GUILD_SIDE.w - sidePad * 2,
    toolH: HALL.toolH, headY: HALL.headY, listY: HALL.listY, cellPad: P,
    main: { x: x + GUILD_SIDE.w + gap, y, w: mainW, h },
    slotW,
    slots: { show, primary, accept },
    cols: {
      guild: { key: "guild", head: "GUILD", x: P, w: 400, align: "left" },
      level: { key: "level", head: "LEVEL", x: 480, w: 62, align: "right" },
      elo: { key: "elo", head: "ELO", x: 560, w: 60, align: "right" },
      members: { key: "members", head: "MEMBERS", x: 658, w: 90, align: "right" },
      leader: { key: "leader", head: "LEADER", x: 678, w: 100, align: "left" },
      join: { key: "join", head: "JOIN", x: 786, w: 132, align: "left" },
    } as const satisfies Record<string, Column>,
  };
})();
export const browseRowTop = (i: number): number => i * (BROWSE.rowH + BROWSE.rowGap);
export const browseRowsHeight = (n: number): number => (n ? n * BROWSE.rowH + (n - 1) * BROWSE.rowGap : 0);

export const hallRowTop = (i: number): number => i * HALL.rowH;
export const hallRowsHeight = (n: number): number => n * HALL.rowH;
export const rowTop = (i: number): number => i * (TABLE.rowH + TABLE.rowGap);
export const rowsHeight = (n: number): number => (n ? n * TABLE.rowH + (n - 1) * TABLE.rowGap : 0);
export function rowsViewport(panelH: number): { x: number; y: number; w: number; h: number } {
  return { x: TABLE.pad, y: TABLE.rowsY, w: ROW_W, h: panelH - TABLE.rowsY - TABLE.pad };
}

const P = 12;
/** The member table: the portrait and the name with when they were last seen under it, their rank, level and Elo. ACTIONS takes the rest of the row. */
export const MEMBER_COLS = {
  member: { key: "member", head: "MEMBER", x: P, w: 244, align: "left" },
  role: { key: "role", head: "RANK", x: 264, w: 92, align: "left" },
  level: { key: "level", head: "LV", x: 400, w: 36, align: "right" },
  elo: { key: "elo", head: "ELO", x: 456, w: 50, align: "right" },
} as const satisfies Record<string, Column>;
/** Another guild's table has no chat beside it and only SHOW in a row: the same columns, spread. */
export const MEMBER_COLS_WIDE = {
  member: { key: "member", head: "MEMBER", x: P, w: 460, align: "left" },
  role: { key: "role", head: "RANK", x: 500, w: 120, align: "left" },
  level: { key: "level", head: "LV", x: 680, w: 60, align: "right" },
  elo: { key: "elo", head: "ELO", x: 800, w: 80, align: "right" },
} as const satisfies Record<string, Column>;

/** The request and invitation tables: the player, their level, when. */
export const PLAYER_COLS = {
  player: { key: "player", head: "PLAYER", x: TABLE.cellPad, w: 640, align: "left" },
  level: { key: "level", head: "LEVEL", x: 780, w: 60, align: "right" },
  when: { key: "when", head: "", x: 860, w: 300, align: "left" },
} as const satisfies Record<string, Column>;

/** A request's or an invitation's buttons, right to left. */
export type BrowseSlotKey = "primary" | "show";
export const BROWSE_SLOT_W: Record<BrowseSlotKey, number> = { primary: 120, show: 120 };
export function browseSlotXs(rowW: number = ROW_W): Record<BrowseSlotKey, number> {
  const show = rowW - TABLE.cellPad - BROWSE_SLOT_W.show;
  return { show, primary: show - TABLE.btnGap - BROWSE_SLOT_W.primary };
}

/** Where a column's text sits in a row: its left edge, or its right edge. */
export const colLeft = (c: Column): number => (c.align === "left" ? c.x : c.x - c.w);
export const colRight = (c: Column): number => (c.align === "left" ? c.x + c.w : c.x);

// ---------------------------------------------------------------- actions --

/**
 * Every action a member row can show. Words of 16 design px do not fit five in a
 * line beside a name, so they stand in two tiers (the kit's text floor,
 * 2026-10-31): MAKE <rank> over DEMOTE, MAKE LEADER over KICK, and SHOW outermost
 * between the tiers. Each has a fixed slot, so a row that offers less leaves its
 * slot empty and the rest stay in their columns; a row with SHOW alone is one
 * button, as in the developer's pick.
 */
export type SlotKey = "promote" | "demote" | "transfer" | "kick" | "visit";
export const SLOT_ORDER: readonly SlotKey[] = ["promote", "demote", "transfer", "kick", "visit"];
export const SLOT_W: Record<SlotKey, number> = { promote: 160, demote: 160, transfer: 150, kick: 150, visit: 84 };

/** Each slot's left edge in a row of width `rowW`, laid out from the right. */
export function slotXs(rowW: number = HALL.rowW): Record<SlotKey, number> {
  const visit = rowW - P - SLOT_W.visit;
  const transfer = visit - TABLE.btnGap - SLOT_W.transfer;
  const promote = transfer - TABLE.btnGap - SLOT_W.promote;
  return { promote, demote: promote, transfer, kick: transfer, visit };
}
/** Each slot's top inside a row and its height. */
export function slotBox(key: SlotKey): { y: number; h: number } {
  const { rowH, slotH, slotGap, visitH } = HALL;
  if (key === "visit") return { y: (rowH - visitH) / 2, h: visitH };
  const top = (rowH - slotH * 2 - slotGap) / 2;
  return { y: key === "promote" || key === "transfer" ? top : top + slotH + slotGap, h: slotH };
}
/** Where the actions begin: nothing else in the row may reach past it. */
export const actionsLeft = (rowW: number = HALL.rowW): number => slotXs(rowW).promote;

const RANK_WORD: Record<GuildRole, string> = { leader: "LEADER", deputy: "DEPUTY", officer: "OFFICER", member: "MEMBER" };
const RANK_NAME: Record<GuildRole, string> = { leader: "Leader", deputy: "Deputy", officer: "Officer", member: "Member" };

export interface RowSlot {
  key: SlotKey;
  /** What the button says. */
  text: string;
  /** What a screen reader (and a test) reads: the action and whom it is for. */
  label: string;
  danger: boolean;
}

/**
 * The buttons of one member row, in slot order: only what `acts` (the
 * server's own rules) offers, plus SHOW,
 * which everyone has (it shows the player's profile), except on a stand-in row that is no real account.
 */
export function rowSlots(acts: MemberRowActions, name: string, opts: { isMine: boolean; visitable: boolean }): RowSlot[] {
  const out: RowSlot[] = [];
  if (acts.promote) out.push({ key: "promote", text: `MAKE ${RANK_WORD[acts.promote]}`, label: `Make ${name} ${RANK_NAME[acts.promote]}`, danger: false });
  if (acts.demote) out.push({ key: "demote", text: "DEMOTE", label: `Demote ${name} to ${RANK_NAME[acts.demote]}`, danger: false });
  if (acts.transfer) out.push({ key: "transfer", text: "MAKE LEADER", label: `Hand the leadership to ${name}`, danger: false });
  if (acts.kick) out.push({ key: "kick", text: "KICK", label: `Kick ${name}`, danger: true });
  if (opts.visitable) {
    out.push({ key: "visit", text: "SHOW", label: `Show ${name}`, danger: false });
  }
  return out;
}

// ------------------------------------------------------- search and sort --

export type MemberSort = "rank" | "level" | "elo" | "name";
export const SORTS: readonly MemberSort[] = ["rank", "level", "elo", "name"];
export const SORT_LABEL: Record<MemberSort, string> = { rank: "RANK", level: "LEVEL", elo: "ELO", name: "NAME" };
/** The SORT button's next order. */
export const nextSort = (s: MemberSort): MemberSort => SORTS[(SORTS.indexOf(s) + 1) % SORTS.length] ?? "rank";
/** The column a sort belongs to, for its header. */
export const SORT_COLUMN: Record<MemberSort, keyof typeof MEMBER_COLS> = { rank: "role", level: "level", elo: "elo", name: "member" };

export interface SortableMember {
  name: string;
  role: GuildRole;
  level: number;
  elo?: number | null;
}

const byName = (a: SortableMember, b: SortableMember) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

/**
 * The roster in the chosen order: rank and the numbers highest first, the
 * name A to Z. Ties fall back to rank, then the name, so the order is the
 * same on every render. A member with no Elo (an old server) goes last.
 */
export function sortMembers<T extends SortableMember>(members: readonly T[], sort: MemberSort): T[] {
  const rank = (a: T, b: T) => GUILD_RANK[b.role] - GUILD_RANK[a.role];
  const elo = (m: T) => (typeof m.elo === "number" && Number.isFinite(m.elo) ? m.elo : -Infinity);
  const first = {
    rank,
    level: (a: T, b: T) => b.level - a.level,
    elo: (a: T, b: T) => (elo(b) === elo(a) ? 0 : elo(b) > elo(a) ? 1 : -1),
    name: byName,
  }[sort];
  return [...members].sort((a, b) => first(a, b) || rank(a, b) || byName(a, b));
}

/** The members whose name holds the query, any case; an empty query keeps them all. */
export function searchMembers<T extends { name: string }>(members: readonly T[], query: string): T[] {
  const q = query.trim().toLocaleLowerCase("en");
  return q ? members.filter((m) => m.name.toLocaleLowerCase("en").includes(q)) : [...members];
}

/** A number as the tables print it: 48,210. */
export const fmt = (n: number): string => n.toLocaleString("en-US");
