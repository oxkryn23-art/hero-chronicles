import { ApiError, CONNECTION_LOST, CONNECTION_LOST_MESSAGE } from "./api";
import { formatDuration } from "./energyInfo";
import { DEFAULT_CONFIG } from "../../../src/game/config";

/**
 * What the player READS when something they did failed - the one translation
 * from a failure (the server's code and text, a dropped connection, the
 * client's own refusal) to a short, plain English sentence, and, where a cure
 * is one press away, the press.
 *
 * The server's text is written for the log as much as for the player: lower
 * case, ids in it ("account does not own hero 3f2a..."), "HTTP 502" when a
 * proxy answered, "slow down". None of that reaches the player any more: a
 * code that has a sentence here gets it, a text that looks technical gets the
 * generic sentence, and everything else is the server's own words tidied into
 * a sentence (capital, full stop, " - " split into two sentences).
 *
 * Nothing here decides a rule or a price: numbers in a sentence are read out
 * of the server's own text, never computed again on the client.
 */

/** A press the notice offers: what it opens. */
export type NoticeAction = { label: string; to: "refill" | "premium" };

export interface PlayerNotice {
  text: string;
  action?: NoticeAction;
}

export const GENERIC_TEXT = "That did not work. Please try again.";
export const SERVER_DOWN_TEXT = "Something went wrong on our side. Please try again in a moment.";
export const RATE_LIMITED_TEXT = "Too many tries at once. Wait a moment and try again.";
export const SESSION_TEXT = "Your session has ended. Press PLAY to continue.";

const REFILL: NoticeAction = { label: "REFILL", to: "refill" };
const SHOP: NoticeAction = { label: "SHOP", to: "premium" };

/** The first whole number in `s` after `before` (e.g. "level 10" -> 10). */
function numberAfter(s: string, before: RegExp): number | null {
  const m = new RegExp(before.source + String.raw`\s*([\d,]+)`, "i").exec(s);
  if (!m) return null;
  const n = Number(m[1]!.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

const fmt = (n: number) => n.toLocaleString("en-US");

/**
 * A server text that is not for a player's eyes: an id, a status line, a
 * stack, a raw unit. Seen in the inventory of 2026-11-11 (unowned hero ids,
 * "unknown dungeon x", "HTTP 502", "bad user json").
 */
export function looksTechnical(s: string): boolean {
  return (
    /\bHTTP\s*\d{3}\b/i.test(s) ||
    /failed to fetch|networkerror|^\s*load failed\.?\s*$|unexpected (error|token|end)/i.test(s) ||
    /\b(undefined|null|NaN|json|nonce|stack|TypeError|SyntaxError)\b/.test(s) ||
    /[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s) ||
    /\b[0-9a-f]{12,}\b/i.test(s) ||
    /\b[A-Za-z0-9]{32,}\b/.test(s) ||
    /\b(guest|dev):[\w-]+/.test(s) ||
    /^unknown \w/i.test(s.trim()) ||
    /[{}<>]/.test(s)
  );
}

/** The server's own words as a sentence: a capital, " - " split in two, a full stop. */
export function asSentence(s: string): string {
  let t = s.trim().replace(/\s+/g, " ");
  if (!t) return GENERIC_TEXT;
  // "x - y" / "x — y" read as two sentences ("you have bought this once today - it is back tomorrow")
  t = t.replace(/\s+[-–—]\s+(\S)/g, (_m, c: string) => `. ${c.toUpperCase()}`);
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (!/[.!?)]$/.test(t)) t += ".";
  else if (t.endsWith(")")) t += ".";
  return t;
}

/** Codes whose own text means nothing to a player: always the generic sentence. */
const TECHNICAL_CODES = new Set([
  "UNOWNED_HERO", "UNKNOWN_ACCOUNT", "UNKNOWN_DUNGEON", "UNKNOWN_REPORT_CASE",
  "QUEST_NOT_FOUND", "QUEST_UNKNOWN_PLACE", "GEAR_NOT_FOUND", "BAD_STAGE", "EMPTY_SUMMON_POOL",
  "JSON_REQUIRED", "NOT_FOUND", "ARENA_BAD_REQUEST",
  "ARENA_UNKNOWN_ITEM", "ARENA_REQUEST_REUSED", "SPEND_BAD_REQUEST", "SPEND_REQUEST_REUSED",
  "PURCHASE_UNKNOWN_ITEM", "PVP_UNKNOWN_DIFFICULTY", "PVP_NO_LISTENER", "PVP_NO_MINIGAME", "TRIAL_BAD_REQUEST",
  "REPORT_UNKNOWN_CATEGORY", "ADMIN_BAD_GRANT", "DAILY_SHOP_UNKNOWN_OFFER", "INTERNAL_ERROR",
]);

/** Codes the server sends when IT failed, not the player's request. */
const SERVER_DOWN_CODES = new Set(["INTERNAL", "INTERNAL_ERROR"]);

/** Codes that are a level lock: "... level N ..." in the server's text. */
const LEVEL_LOCKS = new Set(["AUTOPLAY_LOCKED", "SACRIFICE_LOCKED", "UPGRADE_LOCKED"]);

/** Codes that are a daily cap with nothing more to say than that. */
const DAILY_CAPS = new Set(["PURCHASE_CAP_REACHED", "ARENA_DAILY_LIMIT"]);

function byCode(code: string, msg: string): PlayerNotice | null {
  if (SERVER_DOWN_CODES.has(code)) return { text: SERVER_DOWN_TEXT };
  if (TECHNICAL_CODES.has(code)) return { text: GENERIC_TEXT };
  if (LEVEL_LOCKS.has(code)) {
    const lv = numberAfter(msg, /level/);
    return { text: lv == null ? "Not unlocked yet." : `Unlocks at level ${lv}.` };
  }
  if (DAILY_CAPS.has(code)) return { text: "Daily limit reached. Back tomorrow." };
  switch (code) {
    case CONNECTION_LOST:
      return { text: CONNECTION_LOST_MESSAGE };
    case "RATE_LIMITED":
    case "DM_RATE_LIMITED":
    case "REDEEM_RATE_LIMITED":
      return { text: RATE_LIMITED_TEXT };
    case "SESSION_INVALID":
    case "SESSION_REQUIRED":
      return { text: SESSION_TEXT };
    case "PAYLOAD_TOO_LARGE":
      return { text: "That file is too large." };
    case "NOT_ENOUGH_ENERGY": {
      const need = numberAfter(msg, /need/);
      const have = numberAfter(msg, /have/);
      const wait = need != null && have != null && need > have
        ? ` Enough in about ${formatDuration((need - have) * DEFAULT_CONFIG.energy.regenMs).replace(/ /g, "\u00a0")}.`
        : "";
      return { text: `Not enough energy.${wait}`, action: REFILL };
    }
    case "NOT_ENOUGH_GOLD": {
      const need = numberAfter(msg, /(?:need|costs)/);
      return { text: need == null ? "Not enough gold." : `Not enough gold. You need ${fmt(need)}.` };
    }
    case "NOT_ENOUGH_MATERIALS":
      return { text: "Not enough materials." };
    case "NOT_ENOUGH_POINTS":
      return { text: "Not enough Arena Points." };
    case "NO_SCROLLS":
      return { text: "No summon scrolls left." };
    case "NO_PREMIUM_SCROLLS":
      return { text: "No premium scrolls left.", action: SHOP };
    case "FREE_ROLL_NOT_READY":
      return { text: "The free summon is not ready yet." };
    case "DAILY_SHOP_NO_REFRESHES":
      return { text: "No refreshes left today." };
    case "DAILY_SHOP_SOLD_OUT":
      return { text: "Sold out." };
    case "SPELL_LEVEL_LOCKED": {
      const lv = numberAfter(msg, /needs level/);
      return { text: lv == null ? "This spell is still locked." : `Unlocks at hero level ${lv}.` };
    }
    case "GEAR_LEVEL_TOO_LOW": {
      const lv = numberAfter(msg, /hero level/);
      return { text: lv == null ? "The hero's level is too low." : `Needs hero level ${lv}.` };
    }
    case "GEAR_WRONG_CLASS":
      return { text: "This hero cannot wear this item." };
    case "GEAR_MAX_LEVEL":
      return { text: "Already at the highest level." };
    case "UPGRADE_MAX_RARITY":
      return { text: "Already at the highest rarity." };
    case "DUNGEON_LOCKED": {
      // "<region> - <place> (normal) is locked: clear <place> first"
      const why = /is locked:\s*(.+)$/.exec(msg)?.[1];
      return { text: why ? `Locked. ${asSentence(why)}` : "This place is still locked." };
    }
    case "REGION_LOCKED":
      return { text: "This region is still locked." };
    case "TOWER_LOCKED":
      return { text: "The Tower is not open yet." };
    case "PVP_LOCKED":
      return { text: "The Arena opens when the tutorial is finished." };
    case "PVP_NOT_YOUR_TURN":
      return { text: /not your turn/i.test(msg) ? "It is not your turn." : "That move is not possible right now." };
    case "PVP_MATCH_NOT_FOUND":
    case "PVP_MATCH_OVER":
      return { text: "This match is already over." };
    case "BATTLE_OTHER_TAB":
      return { text: "This fight is being played in another window." };
    case "BANNED":
    case "DELETE_BANNED":
      return { text: "This account is banned." };
    case "QUICKPLAY_LOCKED": {
      // "beat <place> 3× first to unlock quickplay (cleared 1)"
      const m = /(\d+)\s*×/.exec(msg);
      const n = m ? Number(m[1]) : null;
      return { text: n == null ? "Quick play is still locked for this place." : `Win here ${n} times to unlock quick play.` };
    }
  }
  return null;
}

/**
 * The notice for any failure. `fallback` is the sentence for a failure that
 * carries no usable text of its own.
 */
export function playerError(e: unknown, fallback: string = GENERIC_TEXT): PlayerNotice {
  if (e instanceof ApiError) {
    const known = e.code ? byCode(e.code, e.message) : null;
    if (known) return known;
    if (e.status >= 500 || e.status === 0) return { text: e.status === 0 ? CONNECTION_LOST_MESSAGE : SERVER_DOWN_TEXT };
    if (e.status === 429) return { text: RATE_LIMITED_TEXT };
    if (e.status === 401) return { text: SESSION_TEXT };
    return { text: !e.message.trim() || looksTechnical(e.message) ? fallback : asSentence(e.message) };
  }
  // fetch's own rejection: the server never answered
  if (e instanceof TypeError) return { text: CONNECTION_LOST_MESSAGE };
  const msg = typeof e === "string" ? e : e instanceof Error ? e.message : "";
  if (!msg || looksTechnical(msg)) return { text: fallback };
  return { text: asSentence(msg) };
}

/** Only the sentence - for a line that stands beside its own control (a window's status line). */
export function playerErrorText(e: unknown, fallback?: string): string {
  return playerError(e, fallback).text;
}
