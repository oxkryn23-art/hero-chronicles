/**
 * What the Event window says about the launch event (src/game/trial.ts), from
 * the server's view alone: the countdown, whether a match can start and why
 * not, the four numbers of your standing, the ladder with your own row under
 * it, and what the end pays. Pure, so every sentence is tested without a
 * window.
 */
import type { AgentDifficulty, TrialView } from "../api";
import { formatSpan } from "./eventLayout";

export const EVENT_DESCRIPTION =
  "Both players get a random four at level 20 with legendary gear - your own heroes stay home. Win to climb the ladder; its top is paid when the event ends.";

export const ARENA_LOCKED = "The Arena opens when the tutorial is finished";

/** The countdown beside the event's kind, by phase. */
export function countdownText(v: TrialView, now: number): string {
  if (v.phase === "upcoming" && v.startsAt !== null) return `starts in ${formatSpan(v.startsAt - now)}`;
  if ((v.phase === "running" || v.phase === "paused") && v.endsAt !== null) return `ends in ${formatSpan(v.endsAt - now)}`;
  if (v.phase === "ended") return "over";
  return "";
}

/**
 * Why no match can start now, or null when one can. The Arena's own gate
 * first (arenaGate.ts), then the event's phase, then the account.
 */
export function blockedReason(v: TrialView | null, pvpOpen: boolean): string | null {
  if (!pvpOpen) return ARENA_LOCKED;
  if (!v) return "Loading the event...";
  if (v.me.excluded) return "Your account is not taking part in this event.";
  switch (v.phase) {
    case "none": return "No event is running right now - check back soon.";
    case "upcoming": return "The event has not started yet.";
    case "paused": return "The event is paused - matches resume soon.";
    case "ended": return "The event is over.";
    default: return null;
  }
}

/** The line under the buttons: an error, the search, the final result, or how today stands. */
export function noteText(v: TrialView | null, opts: { error: string; searching: boolean; blocked: string | null; agentAfterS: number }): string {
  if (opts.error) return opts.error;
  if (opts.searching) return `Searching for an opponent - the Agent steps in after ${opts.agentAfterS} s alone.`;
  if (v?.phase === "ended" && v.me.final) {
    const f = v.me.final;
    const paid = [f.gold ? `${f.gold.toLocaleString("en-US")} Gold` : "", f.premiumScrolls ? `${f.premiumScrolls} Premium Scrolls` : "", f.title ? `the title ${f.title}` : ""].filter(Boolean);
    return `You finished #${f.rank} with ${f.points} points${paid.length ? ` - ${paid.join(", ")}` : ""}.`;
  }
  if (opts.blocked) return opts.blocked;
  if (!v) return "";
  const left = Math.max(0, v.me.dailyLimit - v.me.rewardedToday);
  return left > 0
    ? `${left} of ${v.me.dailyLimit} rewarded matches left today. A forfeit counts as a loss.`
    : "No rewarded matches left today - matches still count for your streak. More tomorrow.";
}

/** Your four numbers. */
export function myStats(v: TrialView | null): Array<{ label: string; value: string }> {
  const me = v?.me;
  return [
    { label: "POINTS", value: `${me?.points ?? 0}` },
    { label: "RANK", value: me?.rank ? `#${me.rank}` : "-" },
    { label: "WON - LOST", value: `${me?.wins ?? 0} - ${me?.losses ?? 0}` },
    { label: "STREAK", value: `${me?.streak ?? 0}` },
  ];
}

/** A stat's name as the PC layout's tile says it, under its number. */
export const statCaption = (label: string): string =>
  label.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * Your row, pinned under the ladder on the PC layout: there whether or not you
 * have scored. Your place and points are the ladder's own while you stand on
 * it, and the server's view of you past its end; no rank is "not ranked yet"
 * (`points` null), never a zero that reads as a place.
 */
export function pinnedRow(v: TrialView | null, myId: string | null): { rank: string; name: string; points: string | null } {
  const onLadder = myId === null ? undefined : v?.ladder.find((r) => r.accountId === myId);
  const rank = onLadder?.rank ?? v?.me.rank ?? null;
  const points = onLadder?.points ?? v?.me.points ?? 0;
  return { rank: rank ? `#${rank}` : "-", name: "You", points: rank ? points.toLocaleString("en-US") : null };
}

/** The Agent's three levels, in order, with what a win over each is worth. */
export function agentChoices(v: TrialView | null): Array<{ difficulty: AgentDifficulty; label: string; points: string; name: string }> {
  const order: AgentDifficulty[] = ["apprentice", "veteran", "champion"];
  return order.map((d) => {
    const a = v?.agents.find((x) => x.difficulty === d);
    return { difficulty: d, label: d.toUpperCase(), points: a ? `+${a.winPoints} a win` : "", name: a?.name ?? "" };
  });
}

/** The ladder's rows, and yours under them when you are not among them. */
export function ladderRows(v: TrialView | null, myId: string | null): { rows: Array<{ id: string; rank: string; name: string; points: string; mine: boolean }>; mine: { rank: string; name: string; points: string } | null } {
  const rows = (v?.ladder ?? []).map((r) => ({ id: r.accountId, rank: `#${r.rank}`, name: r.name, points: `${r.points}`, mine: r.accountId === myId }));
  const inTop = rows.some((r) => r.mine);
  const mine = v && !inTop && v.me.rank !== null ? { rank: `#${v.me.rank}`, name: "You", points: `${v.me.points}` } : null;
  return { rows, mine };
}

/** What the end pays, one line a tier, then the rest and the points table. */
export function prizeLines(v: TrialView | null): Array<{ ranks: string; prize: string }> {
  if (!v) return [];
  const lines = v.prizes.map((p) => ({
    ranks: p.fromRank === p.toRank ? `#${p.fromRank}` : `#${p.fromRank} - ${p.toRank}`,
    prize: [`${p.gold.toLocaleString("en-US")} Gold`, p.premiumScrolls ? `${p.premiumScrolls} Premium Scroll${p.premiumScrolls === 1 ? "" : "s"}` : "", p.title ? `"${p.title}"` : ""].filter(Boolean).join(", "),
  }));
  lines.push({ ranks: "Others", prize: `${v.participation.gold.toLocaleString("en-US")} Gold after ${v.participation.minMatches} matches` });
  return lines;
}

/** How points are made, in two lines. */
export function pointsRules(v: TrialView | null): string[] {
  if (!v) return [];
  const p = v.points;
  const a = p.agentWin;
  return [
    `Win: +${p.pvpWin} against a player, +${a.apprentice} / +${a.veteran} / +${a.champion} against the Agent.`,
    `A streak adds +${p.streakStep} a win (up to +${p.streakMax}); a fought loss +${p.loss}. ${v.me.dailyLimit} rewarded matches a day.`,
  ];
}
