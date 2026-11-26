/**
 * The result panel a settled live match shows (arena/MatchResult.svelte) - a
 * ranked match's Elo and what it paid (Gold, Arena Points), or an event match's points on the event's ladder - built from the
 * server's settlement alone. A reward row stands only when it paid something: a loss, a draw or a win over the daily cap shows
 * no "+0 Gold".
 *
 * A match the opponent left during the pick settles before any battle exists
 * (no `state`), and the player has WON it. Until 2026-10-19 that win came out
 * as the red error toast with the error sound ("X left the match."), the look
 * of a failure; it is the same result panel now, with who left as its first
 * row (`pickLeftPanel`).
 */
import type { PvpResultPanel } from "../Battle.svelte";
import type { LiveMatchView, LiveSettlementView, PvpConfigView, TrialSettlementView } from "../api";
import { unrewardedNote } from "../pvpUnrewarded";

const TITLE = { win: "VICTORY", lose: "DEFEAT", draw: "DRAW" } as const;

/** The panel for a settled live match. */
export function liveResultPanel(
  m: Pick<LiveMatchView, "kind">,
  s: LiveSettlementView,
  pvpConfig: PvpConfigView | null,
): PvpResultPanel {
  if (m.kind === "trial") return trialResultPanel(s);
  if (s.unrewarded === "training") {
    return {
      title: TITLE[s.outcome],
      outcome: s.outcome,
      rows: [{ label: "Match", value: "Training - unranked" }],
      note: unrewardedNote(s.unrewarded, pvpConfig),
    };
  }
  return {
    title: TITLE[s.outcome],
    outcome: s.outcome,
    rows: [
      { label: "Elo", value: `${s.ratingBefore} → ${s.ratingAfter}` },
      // The Gold a ranked win credits (capped per day on the server) and the
      // Arena Points - each only when it is more than nothing.
      ...((s.gold ?? 0) > 0 ? [{ label: "Gold", value: `+${s.gold}`, icon: "gold" as const }] : []),
      ...((s.points ?? 0) > 0 ? [{ label: "Arena Points", value: `${s.points}` }] : []),
    ],
    // A win that paid nothing used to render as a silent "200 → 200"; the
    // server says WHY, so say it.
    note: unrewardedNote(s.unrewarded, pvpConfig),
  };
}

/** Why an event match paid nothing, in the player's words (trial.ts TrialUnrewarded). */
const TRIAL_UNREWARDED: Record<NonNullable<TrialSettlementView["unrewarded"]>, string> = {
  "daily-limit": "You have played today's rewarded matches - this one earned no points. More tomorrow.",
  "linked-accounts": "No points: you and your opponent play from the same address or device.",
  "short-match": "No points: the match ended too soon to count.",
  "opponent-cap": "No points: you have beaten this opponent as often as counts today.",
  excluded: "Your account is not on this event's ladder.",
  "event-over": "The event was over before this match counted.",
};

/** An event match: its points, the streak, the total - and why it paid nothing, when it did. */
export function trialResultPanel(s: LiveSettlementView): PvpResultPanel {
  const t = s.trial;
  if (!t) return { title: TITLE[s.outcome], outcome: s.outcome, rows: [] };
  const notes = [
    t.decidedBy === "hp" ? "Decided by the HP each side had left at the turn limit." : "",
    t.decidedBy === "forfeit" ? (t.outcome === "win" ? "Your opponent left the match." : "A forfeit counts as a loss.") : "",
    t.unrewarded ? TRIAL_UNREWARDED[t.unrewarded] : t.rewardedLeft === 0 ? "That was your last rewarded match today." : "",
  ].filter(Boolean);
  return {
    title: TITLE[t.outcome],
    outcome: t.outcome,
    rows: [
      { label: "Event points", value: `+${t.points}` },
      { label: "Win streak", value: `${t.streak}` },
      { label: "Your total", value: `${t.total}` },
    ],
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
}

/**
 * A match settled before its battle began - someone left the pick. The
 * player's own leave (a loss they chose) shows nothing; the opponent's is a
 * win and shows the result, with who left. Null when there is nothing to show.
 */
export function pickLeftPanel(
  m: Pick<LiveMatchView, "kind" | "opponentName" | "settlement">,
  pvpConfig: PvpConfigView | null,
): PvpResultPanel | null {
  const s = m.settlement;
  if (!s || s.outcome !== "win") return null;
  const panel = liveResultPanel(m, s, pvpConfig);
  // "Opponent" as the label, never the name: MatchResult keys its rows on the
  // label, and a player called "Elo" would collide with the Elo row.
  return { ...panel, rows: [{ label: "Opponent", value: `${m.opponentName} left the match` }, ...panel.rows] };
}
