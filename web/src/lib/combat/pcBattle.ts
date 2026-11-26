/**
 * The PC battle HUD's data (PcBattleHud.svelte): pure choices over the
 * battle's own state and log, so a test can hold them without a battle.
 *
 *   - the turn order: the turns the screen has not played yet, which the
 *     engine has already resolved (they sit in the log), then the server's
 *     projection beyond the pending decision (src/engine/preview.ts);
 *   - the log: the battle's own events, cut at the turn the screen has
 *     reached - the response carries turns the screen has not shown yet
 *     (`battle` is the server's state AFTER the whole response), and the log must not tell them first;
 *   - the HP shadow over a target: the server's estimate, looked up, at its
 *     average.
 */
import type { BattleEvent } from "../api";
import { BLESSINGS, isBlessingId } from "../../../../src/engine/blessings";
import { isMinigameRound } from "../../../../src/engine/rounds";
import type { BlessingId } from "../../../../src/types/entities";

/** The fight's clock as the HUD writes it: "MM : SS". */
export function fightClockText(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, "0")} : ${String(s % 60).padStart(2, "0")}`;
}

export interface TimelineUnit { id: string; name: string; side: "ally" | "enemy"; portrait: string | null }
export interface PcSkill { state: "ready" | "cooldown" | "locked"; turns?: number; label?: string; id?: string; selected?: boolean; busy?: boolean; reach?: string; cooldownText?: string; description?: string | null }
/** An ally's plate on the PC battle HUD: x is the centre of its bars on the field (.battle px), null until measured. */
/**
 * The plates' centres, pushed apart so no two overlap and none leaves the
 * field: in x order, each at least `w + gap` right of the one before, then the
 * whole row moved left if it runs off the right edge (never past the left
 * one). Allies standing close (an arena scene) get side by side plates instead
 * of stacked ones. Null (not measured yet) stays null.
 */
export function spreadPlates(xs: readonly (number | null)[], w: number, gap: number, fieldW: number, fromX = 0): (number | null)[] {
  const order = xs.map((x, i) => ({ x, i })).filter((p): p is { x: number; i: number } => p.x != null).sort((a, b) => a.x - b.x);
  const out: (number | null)[] = xs.map(() => null);
  const min = fromX + w / 2 + gap;
  let prev = -Infinity;
  const placed = order.map((p) => (prev = Math.max(p.x, min, prev + w + gap)));
  const over = placed.length ? placed[placed.length - 1]! - (fieldW - (w / 2 + gap)) : 0;
  const shift = Math.max(0, Math.min(over, placed.length ? placed[0]! - min : 0));
  order.forEach((p, j) => (out[p.i] = placed[j]! - shift));
  return out;
}

export interface PcAlly { id: string; name: string; portrait: string | null; hp: number; maxHp: number; alive: boolean; now: boolean; actsIn: number | null; x: number | null }

/** A box in .battle px (the window's): left, top, right, bottom. */
export interface Box { l: number; t: number; r: number; b: number }
/** A figure on the field as the skills must keep clear of it: its body, its bars and its click area. */
export interface PcFigure { id: string; side: "ally" | "enemy"; boxes: Box[] }

/** One skill button at k = 1, and its key cap, which hangs under it. */
export const SKILL_SIZE = 96;
export const SKILL_CAP = 22;
/** Centre to centre along the skills' arc, at k = 1. */
const SKILL_STEP = 112;
/** The middle skill sits this much further from the hero than the outer two: the arc. */
const SKILL_SAG = 22;
/** Room kept to every figure, HUD piece and the window's edge, at k = 1 - a picked skill grows 14 % (7 px a side, its key cap with it). */
export const SKILL_GAP = 16;
/** The sizes tried, largest first: a smaller arc only where the full one fits nowhere. */
const SKILL_SCALES = [1, 0.85, 0.7, 0.55];
/** The step of the search over the window, in px. */
const SKILL_GRID = 8;

/** Where the skills stand: each button's centre, the scale they are drawn at, and whether the place is clear. */
export interface SkillPlace { centres: Array<{ x: number; y: number }>; scale: number; clear: boolean }

/** The boxes the buttons at these centres cover, key caps included. */
export function skillBoxes(p: Pick<SkillPlace, "centres" | "scale">, k: number): Box[] {
  const h = (SKILL_SIZE / 2) * k * p.scale, cap = SKILL_CAP * k * p.scale;
  return p.centres.map((c) => ({ l: c.x - h, t: c.y - h, r: c.x + h, b: c.y + h + cap }));
}

const near = (a: Box, b: Box, gap: number) => a.l < b.r + gap && b.l < a.r + gap && a.t < b.b + gap && b.t < a.b + gap;

/**
 * Where the acting hero's skills go (the developer, 2026-10-18: on the PC every
 * figure can always be clicked, and the skills never cover one nor leave the
 * window). The arc stood over the hero's bars, where every Nelychbo scene puts
 * the enemy row, and a press on an enemy under it pressed the skill (measured
 * 2026-10-18: 32 of 32 at 1920). So the place is SEARCHED for: the nearest one
 * to the spot under the hero's feet where the buttons - an arc (a row bowed
 * away from the hero) or a column beside it - keep `SKILL_GAP` clear of every
 * figure (the hero's own too), every piece of HUD and the window's edge; at
 * full size if such a place exists anywhere, else at the next smaller size.
 * Nowhere at all (a field packed edge to edge): the smallest arc under the
 * feet, kept in the window, `clear: false`.
 */
export function placeSkills(o: { n: number; actor: Box; obstacles: readonly Box[]; view: { w: number; h: number }; k: number }): SkillPlace {
  const { n, actor, obstacles, view, k } = o;
  const ax = (actor.l + actor.r) / 2, ay = (actor.t + actor.b) / 2;
  const centresOf = (cx: number, cy: number, s: number, column: boolean) => {
    const step = SKILL_STEP * k * s, sag = SKILL_SAG * k * s;
    return Array.from({ length: n }, (_, i) => {
      const along = (i - (n - 1) / 2) * step, bow = i === (n - 1) / 2 ? sag : 0;
      return column ? { x: cx + (cx >= ax ? bow : -bow), y: cy + along } : { x: cx + along, y: cy + (cy >= ay ? bow : -bow) };
    });
  };
  for (const s of SKILL_SCALES) {
    const half = (SKILL_SIZE / 2) * k * s, gap = SKILL_GAP * k * s;
    const want = { x: ax, y: actor.b + gap + half };
    const spots: Array<{ x: number; y: number; d: number }> = [];
    for (let y = 0; y <= view.h; y += SKILL_GRID) for (let x = 0; x <= view.w; x += SKILL_GRID) spots.push({ x, y, d: Math.hypot(x - want.x, y - want.y) });
    spots.sort((a, b) => a.d - b.d);
    for (const p of spots) for (const column of [false, true]) {
      const place = { centres: centresOf(p.x, p.y, s, column), scale: s };
      const boxes = skillBoxes(place, k);
      if (boxes.some((b) => b.l < gap || b.t < gap || b.r > view.w - gap || b.b > view.h - gap)) continue;
      if (boxes.some((b) => near(b, actor, gap) || obstacles.some((ob) => near(b, ob, gap)))) continue;
      return { ...place, clear: true };
    }
  }
  const s = SKILL_SCALES[SKILL_SCALES.length - 1]!;
  const half = (SKILL_SIZE / 2) * k * s, span = ((n - 1) / 2) * SKILL_STEP * k * s + half + SKILL_GAP * k * s;
  const x = Math.min(Math.max(ax, span), view.w - span);
  const y = Math.min(actor.b + half + SKILL_GAP * k * s, view.h - half - (SKILL_CAP + SKILL_GAP + SKILL_SAG) * k * s);
  return { centres: centresOf(x, y, s, false), scale: s, clear: false };
}

/**
 * Where the picked skill's card goes: the nearest place to the right of the
 * skills (anywhere in the window, searched as the skills are) that covers no
 * figure, no HUD and none of the skills - so it never hides the figure being
 * aimed at.
 * Nowhere clear: right of the skills (left where the window ends), kept in the
 * window. Its top-left corner, in .battle px.
 */
export function placeCard(o: { skills: readonly Box[]; size: { w: number; h: number }; obstacles: readonly Box[]; view: { w: number; h: number }; gap: number }): { left: number; top: number; clear: boolean } {
  const { skills, size, obstacles, view, gap } = o;
  if (!skills.length) return { left: gap, top: gap, clear: false };
  const g = { l: Math.min(...skills.map((b) => b.l)), t: Math.min(...skills.map((b) => b.t)), r: Math.max(...skills.map((b) => b.r)), b: Math.max(...skills.map((b) => b.b)) };
  const want = { left: g.r + gap, top: g.t };
  const spots: Array<{ left: number; top: number; d: number }> = [];
  const push = (left: number, top: number) => spots.push({ left, top, d: Math.hypot(left - want.left, top - want.top) });
  for (let y = 0; y <= view.h - size.h; y += SKILL_GRID) for (let x = 0; x <= view.w - size.w; x += SKILL_GRID) push(x, y);
  spots.sort((a, b) => a.d - b.d);
  for (const p of spots) {
    const box = { l: p.left, t: p.top, r: p.left + size.w, b: p.top + size.h };
    if (box.l < gap || box.t < gap || box.r > view.w - gap || box.b > view.h - gap) continue;
    if ([...skills, ...obstacles].some((ob) => near(box, ob, gap))) continue;
    return { left: p.left, top: p.top, clear: true };
  }
  const left = g.r + gap + size.w <= view.w - gap ? g.r + gap : g.l - gap - size.w;
  return { left: Math.max(gap, left), top: Math.max(gap, Math.min(g.t, view.h - gap - size.h)), clear: false };
}

/** A plate at k = 1: full, and slim (name and bar only) where the full one would stand over an ally's feet. */
export const PLATE_H = 70;
export const PLATE_SLIM_H = 40;
/** The plates' distance from the window's bottom, and the room they keep under the lowest ally. */
export const PLATE_BOTTOM = 10;
const PLATE_CLEAR = 6;

/**
 * How the allies' plates are drawn (the developer, 2026-10-18: a plate never
 * covers an ally's feet - Nelychbo 1-7 stands its heroes so low that the full
 * plate did, by 6-17 px). Full at the HUD's scale where it fits under the
 * lowest ally, else slim, shrunk further only where even the slim one does not
 * fit (never under half size).
 */
export function plateFit(lowestAlly: number | null, viewH: number, k: number): { slim: boolean; scale: number } {
  if (lowestAlly == null) return { slim: false, scale: k };
  const room = viewH - PLATE_BOTTOM - lowestAlly - PLATE_CLEAR;
  if (room >= PLATE_H * k) return { slim: false, scale: k };
  return { slim: true, scale: Math.max(0.5, Math.min(k, room / PLATE_SLIM_H)) };
}
export type LogTone = "ally" | "enemy" | "dmg" | "heal" | "crit" | "muted";
export interface LogLine { key: string; turn: number; parts: Array<{ t: string; c?: LogTone }> }
export interface DamageEstimate { min: number; max: number; kills: boolean }
export type DamagePreview = Record<string, Record<string, Record<string, DamageEstimate>>>;
/** One side of a PvP match as the PC battle HUD names it: the player, or the opponent. */
export interface VersusSide { name: string; avatar: string | null; rating?: number | null }
/**
 * Who fights whom in a PvP match, and ranked's turn clock: the server's ms
 * left on the turn as of `at` (performance.now() when it arrived), counted
 * down between polls only - the server decides when a turn runs out.
 */
export interface PcVersus {
  you: VersusSide;
  foe: VersusSide;
  clock?: { yourTurn: boolean; endsInMs: number; at: number; opponentAway: boolean; opponentLoading?: boolean } | null;
}

/** How many diamonds the turn order draws. */
export const TIMELINE_LENGTH = 11;

/**
 * The coming turns, the one on screen now first: the played order's entries
 * from the turn now playing on (`cursor` turns have started on screen), then
 * the projection. `cursor` 0 (nothing played yet) starts at the first.
 */
export function timelineIds(played: readonly string[], cursor: number, projected: readonly string[]): string[] {
  const queued = played.slice(Math.max(0, cursor - 1));
  return [...queued, ...projected].slice(0, TIMELINE_LENGTH);
}

/**
 * Where the log is cut: just before the turn-start AFTER the one now playing,
 * so a turn's lines appear as its turn begins on screen and never earlier.
 * `cursor` turns have started on screen.
 */
export function logCut(log: readonly BattleEvent[], cursor: number): number {
  let seen = 0;
  for (let i = 0; i < log.length; i++) {
    if (log[i]!.type !== "turn-start") continue;
    if (seen === cursor) return i;
    seen++;
  }
  return log.length;
}

const EFFECT_NAME: Record<string, string> = {
  "atk-up": "Attack up", "atk-down": "Attack down", "def-up": "Defense up", "def-down": "Defense down",
  "spd-up": "Speed up", "spd-down": "Speed down", stun: "Stun", "dot-poison": "Poison", "dot-burn": "Burn", "dot-bleed": "Bleed",
};
const effectName = (e: string) => EFFECT_NAME[e] ?? e.replace(/-/g, " ");

/**
 * The log as lines, the newest last, at most `max`. Who is who comes from
 * `units` (id -> name and side); a skill's name from `skillNames` where the
 * client has it, else the line says what it did without naming it.
 */
export function logLines(
  log: readonly BattleEvent[],
  units: ReadonlyMap<string, { name: string; side: "ally" | "enemy" }>,
  skillNames: ReadonlyMap<string, string>,
  max = 60,
): LogLine[] {
  const who = (id: string | undefined) => {
    const u = id ? units.get(id) : undefined;
    return { t: u?.name ?? "Someone", c: (u?.side ?? "muted") as LogTone };
  };
  const out: LogLine[] = [];
  log.forEach((e, i) => {
    const ev = e as BattleEvent & Record<string, unknown>;
    const turn = Number(ev.turn ?? 0);
    const key = `${i}`;
    switch (e.type) {
      case "skill-used": {
        const name = skillNames.get(String(ev.skillId));
        out.push({ key, turn, parts: [who(String(ev.sourceId)), { t: name ? ` casts ${name}` : " acts" }] });
        break;
      }
      case "damage":
        if (ev.overkill) break;
        out.push({ key, turn, parts: [{ t: "  " }, who(String(ev.targetId)), { t: " takes " }, { t: Number(ev.amount).toLocaleString("en-US"), c: ev.crit ? "crit" : "dmg" }, ...(ev.crit ? [{ t: " crit", c: "crit" as LogTone }] : [])] });
        break;
      case "heal":
        out.push({ key, turn, parts: [{ t: "  " }, who(String(ev.targetId)), { t: " heals " }, { t: `+${Number(ev.amount).toLocaleString("en-US")}`, c: "heal" }] });
        break;
      case "effect-applied":
        out.push({ key, turn, parts: [{ t: "  " }, who(String(ev.targetId)), { t: ` gets ${effectName(String(ev.effect))} (${ev.duration} turn${ev.duration === 1 ? "" : "s"})` }] });
        break;
      case "effect-resisted":
        out.push({ key, turn, parts: [{ t: "  " }, who(String(ev.targetId)), { t: ` resists ${effectName(String(ev.effect))}`, c: "muted" }] });
        break;
      case "turn-skipped":
        out.push({ key, turn, parts: [who(String(ev.unitId)), { t: " is stunned and skips the turn", c: "muted" }] });
        break;
      case "unit-defeated":
        out.push({ key, turn, parts: [who(String(ev.unitId)), { t: " is defeated" }] });
        break;
      case "unit-revived":
        out.push({ key, turn, parts: [who(String(ev.unitId)), { t: " rises again" }] });
        break;
      case "wave-start":
        out.push({ key, turn, parts: [{ t: `Wave ${ev.wave ?? ""}`.trim(), c: "muted" }] });
        break;
      default:
        break;
    }
  });
  return out.slice(-max);
}

/** The server's estimate of a cast aimed at `aimId`, for the unit `hitId`, or null. */
export function estimateFor(preview: DamagePreview | undefined, skillId: string | null | undefined, aimId: string, hitId: string): DamageEstimate | null {
  if (!preview || !skillId) return null;
  return preview[skillId]?.[aimId]?.[hitId] ?? null;
}

/** Every unit a cast aimed at `aimId` would hit, with the server's estimate for each (an area spell: all of them). */
export function hitsFor(preview: DamagePreview | undefined, skillId: string | null | undefined, aimId: string): Record<string, DamageEstimate> {
  if (!preview || !skillId) return {};
  return preview[skillId]?.[aimId] ?? {};
}

/**
 * The HP a cast takes on average: the middle of the server's range, the lower
 * number and the higher (a crit) alike. Where the caster cannot crit, or
 * always does, the range is one number and that is it.
 */
export function averageLoss(est: Pick<DamageEstimate, "min" | "max">): number {
  return (est.min + est.max) / 2;
}

/**
 * The HP a cast would take, as one span of a target's bar in percent of its
 * max HP: from the HP left after the average loss (averageLoss) to the HP
 * now. Never below empty.
 */
export function hpGhost(hp: number, maxHp: number, est: Pick<DamageEstimate, "min" | "max">): { left: number; width: number } {
  const pct = (v: number) => (100 * Math.max(0, Math.min(maxHp, v))) / Math.max(1, maxHp);
  const now = pct(hp), after = pct(hp - averageLoss(est));
  return { left: after, width: Math.max(0, now - after) };
}

// --- the Arena's rounds, minigames and blessings ---------------------------

/** The round each turn of the log was played in, in the order of its turn-starts (the server's `round-start` events). */
export function logRounds(log: readonly BattleEvent[]): number[] {
  const out: number[] = [];
  let round = 0;
  for (const e of log) {
    if (e.type === "round-start") round = Number(e.round ?? round);
    else if (e.type === "turn-start") out.push(round);
  }
  return out;
}

/**
 * Where the turn order draws the coming minigame: before the first entry that
 * opens a round the Arena plays one before (rounds 3, 6, ...: the engine's
 * own `isMinigameRound`), counted in the order the HUD draws it. `rounds` is
 * the round of each entry, the one acting now first. Null when no such round
 * starts within the order - the HUD then names how far away it is instead.
 */
export function minigameMarkerAt(rounds: readonly number[]): number | null {
  for (let i = 1; i < rounds.length; i++) {
    if (rounds[i] !== rounds[i - 1] && isMinigameRound(rounds[i]!)) return i;
  }
  return null;
}

/**
 * The coming minigame as the turn order draws it: `at` the index in the order
 * it goes before (minigameMarkerAt; null when its round is further off), the
 * reward (blessingName) and how many rounds away it is.
 */
export interface PcMinigameMark { at: number | null; reward: string; roundsAway: number }

/** A blessing in force as the screen has it: whose, which, and its last turn. */
export interface ShownBlessing { side: "ally" | "enemy"; id: BlessingId; untilTurn: number }

/**
 * The blessings in force at the screen's place in the log - every
 * `blessing-applied` before `cut` not yet followed by its `blessing-expired`.
 * Read off the log, never the state: the state is the server's AFTER the whole
 * response, ahead of the beats still playing it.
 */
export function blessingsAt(log: readonly BattleEvent[], cut: number): ShownBlessing[] {
  const held = new Map<string, ShownBlessing>();
  for (const e of log.slice(0, cut)) {
    if (e.type !== "blessing-applied" && e.type !== "blessing-expired") continue;
    const side = e.side === "enemy" ? "enemy" : "ally";
    const id = String(e.blessing) as BlessingId;
    if (!isBlessingId(id)) continue;
    if (e.type === "blessing-applied") held.set(`${side}:${id}`, { side, id, untilTurn: Number(e.untilTurn) });
    else held.delete(`${side}:${id}`);
  }
  return [...held.values()];
}

/**
 * How many unit-turns are over at the screen's place in the log: every turn
 * before the one it has started, and that one too once a minigame has come
 * after it (the minigame opens the next round, so its turn is done).
 */
export function playedAt(log: readonly BattleEvent[], cut: number): number {
  let started = 0;
  let closed = false;
  for (const e of log.slice(0, cut)) {
    if (e.type === "turn-start") { started = Number(e.turn ?? started); closed = false; }
    else if (e.type === "minigame" && Number(e.turn) === started) closed = true;
  }
  return closed ? started : Math.max(0, started - 1);
}

/** A blessing's name and what it does, from the engine's own numbers: "FURY +30% DMG". */
export function blessingName(id: BlessingId): string {
  const b = BLESSINGS[id];
  if (b.dealtPct) return `${id.toUpperCase()} +${b.dealtPct}% DMG`;
  if (b.takenPct) return `${id.toUpperCase()} -${b.takenPct}% DMG TAKEN`;
  return `${id.toUpperCase()} +${b.spdPct}% SPD`;
}

/**
 * One side's blessing lines under its name: "FURY +30% DMG · 12", the number
 * the unit-turns it still holds for (`played`: playedAt), the one now playing
 * included.
 */
export function blessingLines(shown: readonly ShownBlessing[], side: "ally" | "enemy", played: number): string[] {
  return shown
    .filter((b) => b.side === side)
    .map((b) => `${blessingName(b.id)} · ${Math.max(0, b.untilTurn - played)}`);
}

/** Flip the engine's sides of the log's blessing events, for the player who plays the "enemy" side. */
export function mirrorBlessingEvents(log: readonly BattleEvent[]): BattleEvent[] {
  return log.map((e) =>
    e.type === "blessing-applied" || e.type === "blessing-expired" ? { ...e, side: e.side === "enemy" ? "ally" : "enemy" } : e,
  );
}
