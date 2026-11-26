/**
 * The ranked clocks' words: the turn clock over a battle and the pick's
 * countdown. Whole seconds, rounded UP - "0" only once the time is really
 * gone, so a turn never reads as over while the server still waits.
 */
export function secondsLeft(ms: number): number {
  return Math.max(0, Math.ceil(ms / 1000));
}

export function clockText(yourTurn: boolean, ms: number, opponentAway = false, opponentLoading = false): string {
  const s = secondsLeft(ms);
  if (yourTurn) return `YOUR TURN · ${s}`;
  // Their screen is still building the fight (a slow connection): the server waits for it.
  if (opponentLoading) return `OPPONENT LOADING · ${s}`;
  return opponentAway ? `OPPONENT AWAY · ${s}` : `OPPONENT'S TURN · ${s}`;
}

/** The opponent has gone: how long the server still waits before it settles the match as their forfeit. */
export function awayText(ms: number): string {
  return `OPPONENT DISCONNECTED · ${secondsLeft(ms)} s TO RETURN`;
}

/** The turns the AI took for them in a row, of the ones that end the match sooner. */
export function missedText(missed: number, max: number): string {
  return `Missed turns ${missed} of ${max} - then they forfeit`;
}
