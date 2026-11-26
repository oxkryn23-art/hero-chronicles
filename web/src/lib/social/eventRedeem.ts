/**
 * What redeeming a code does to the window's own state.
 *
 * Small enough to inline, kept out here because it carries two rules worth
 * holding onto. The Phaser version needed a whole mechanism for the first of
 * them — the code box was an HTML input over the canvas whose value was
 * one-way, so emptying it meant handing the overlay a NEW field key to force
 * it to build a fresh input, and a test existed to prove the wrapper was told
 * to re-read. In DOM the box is a bound value and none of that exists, so the
 * rules are tested directly instead.
 */

export interface RedeemState {
  code: string;
  message: string | null;
  busy: boolean;
}

export interface RedeemResult {
  ok: boolean;
  message: string;
}

/** A code with nothing in it is not a code, and one request at a time. */
export function canSubmit(code: string, busy: boolean): boolean {
  return code.trim().length > 0 && !busy;
}

/**
 * Where the window lands once the server has answered.
 *
 * A SUCCESSFUL redeem empties the box: leaving the code in it invites a second
 * press that can only fail. A FAILED one keeps what was typed — a rejected
 * code is usually a typo, and clearing it would make the player type the whole
 * thing again to fix one character.
 */
export function afterRedeem(prev: RedeemState, result: RedeemResult): RedeemState {
  return {
    code: result.ok ? "" : prev.code,
    message: result.message,
    busy: false,
  };
}
