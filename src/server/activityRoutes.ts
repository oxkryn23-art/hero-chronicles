/**
 * Which player requests the activity log records (src/game/activity.ts), and
 * what of each it keeps. One table, read by one middleware in index.ts, so a
 * route is recorded by adding a row here rather than a line in its handler.
 *
 * `fields` is a WHITELIST of request-body keys: nothing else of a body is
 * kept, and a field is kept only as a scalar (cleanDetail). A path parameter
 * the pattern captures is kept under `param`.
 *
 * Battles are not rows here: a manual battle settles on whichever action
 * finishes it, so index.ts asks the battle itself (ManualBattles.settledInfo)
 * after those requests, and reads the outcome of an auto run and a quick play
 * from its own answer (`battleFromResponse`).
 */

import type { ActivityKind, ActivityValue } from "../game/activity";

export interface ActivityRule {
  pattern: RegExp;
  kind: ActivityKind;
  what: string;
  /** Request-body keys to keep. Absent: the body is not read at all (the avatar upload is 1 MB). */
  fields?: string[];
  /** Name of the first capture group of `pattern`, if any. */
  param?: string;
}

export const ACTIVITY_RULES: readonly ActivityRule[] = [
  { pattern: /^\/api\/account\/name$/, kind: "name", what: "Name set", fields: ["name"] },
  { pattern: /^\/api\/account\/avatar$/, kind: "name", what: "Profile photo uploaded" },
  { pattern: /^\/api\/summon$/, kind: "purchase", what: "Summon", fields: ["free", "premium"] },
  { pattern: /^\/api\/summon\/x10$/, kind: "purchase", what: "Summon x10", fields: ["premium"] },
  { pattern: /^\/api\/shop\/daily\/buy$/, kind: "purchase", what: "Daily Shop buy", fields: ["offerId"] },
  { pattern: /^\/api\/shop\/daily\/refresh$/, kind: "purchase", what: "Daily Shop refresh" },
  { pattern: /^\/api\/shop\/goods\/buy$/, kind: "purchase", what: "Shop goods bought", fields: ["item"] },
  { pattern: /^\/api\/pvp\/arena-buy$/, kind: "purchase", what: "Arena Shop buy", fields: ["item"] },
  { pattern: /^\/api\/autoplay\/unlock$/, kind: "purchase", what: "Autoplay unlocked" },
  { pattern: /^\/api\/quests\/([^/]+)\/claim$/, kind: "reward", what: "Quest reward claimed", param: "questId" },
  { pattern: /^\/api\/redeem$/, kind: "reward", what: "Redeem code", fields: ["code"] },
];

export function activityRule(method: string, path: string): { rule: ActivityRule; param: string | null } | null {
  if (method !== "POST") return null;
  for (const rule of ACTIVITY_RULES) {
    const m = rule.pattern.exec(path);
    if (m) return { rule, param: m[1] !== undefined ? decodeURIComponent(m[1]) : null };
  }
  return null;
}

/** Keep `fields` of a parsed request body, nothing else. */
export function pickFields(body: unknown, fields: readonly string[] | undefined): Record<string, unknown> {
  if (!fields || !body || typeof body !== "object") return {};
  const b = body as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const f of fields) if (f in b) out[f] = b[f];
  return out;
}

/** A path that can finish a manual battle: an action, an auto step, a quit. */
export const MANUAL_SETTLE_PATH = /^\/api\/battles\/([^/]+)\/(actions|auto-step|forfeit)$/;
/** A battle action whose time counts toward the bot signals (a manual battle's or a PvP fight's). */
export const BATTLE_ACTION_PATH = /^\/api\/(battles\/[^/]+\/actions|pvp\/(casual|ranked)\/[^/]+\/act)$/;

/** The battles answered in one response: an auto run, a quick play. */
export const RESPONSE_BATTLE_PATHS: Record<string, string> = {
  "/api/runs": "Auto run",
  "/api/quickplay": "Quick play",
};

/** The outcome fields of a run / quick play answer, or null when it is none of those shapes. */
export function battleFromResponse(res: unknown): Record<string, ActivityValue> | null {
  if (!res || typeof res !== "object") return null;
  const r = res as Record<string, unknown>;
  const out: Record<string, ActivityValue> = {};
  if (typeof r.dungeonId === "string") out.dungeonId = r.dungeonId;
  if (typeof r.outcome === "string") out.outcome = r.outcome;
  if (typeof r.runs === "number") out.runs = r.runs;
  if (typeof r.wins === "number") out.wins = r.wins;
  if (typeof r.energySpent === "number") out.energySpent = r.energySpent;
  const rewards = r.rewards as Record<string, unknown> | undefined;
  if (rewards && typeof rewards.gold === "number") out.gold = rewards.gold;
  return Object.keys(out).length ? out : null;
}
