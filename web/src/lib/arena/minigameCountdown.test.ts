/**
 * When the minigame card goes up (minigameCountdown.ts): after the replay of
 * the turn before it, but never later than its countdown before the reveal -
 * a 1x screen got 0.26 s of a 3 s countdown while the card waited for the
 * replay (2026-10-18) - and its digit never above the countdown's own.
 */
import { describe, expect, it } from "vitest";
import { cardDue, cardDueInMs, countdownDigit } from "./minigameCountdown";
import type { MinigameView } from "../../../../src/game/minigame";

// an odd countdown, so a hard-coded 3000 cannot pass
const view = (over: Partial<MinigameView> = {}): MinigameView =>
  ({ n: 1, kind: "math", reward: "fury", phase: "countdown", revealInMs: 6000, countdownMs: 2750, deadlineInMs: 9000, yours: null, theirs: null, ...over });

describe("the minigame card's countdown", () => {
  it("waits for the replay while more than the countdown is left", () => {
    expect(cardDue(view(), 1000, 1000, true)).toBe(false);
    expect(cardDue(view(), 1000, 1000 + 3249, true)).toBe(false);
  });

  it("is up over a replay still playing once the countdown is due", () => {
    expect(cardDue(view(), 1000, 1000 + 3250, true)).toBe(true);
    expect(cardDue(view({ revealInMs: 2000 }), 1000, 1000, true)).toBe(true);
    expect(cardDue(view({ phase: "live", revealInMs: 0 }), 1000, 1000, true)).toBe(true);
  });

  it("is up as soon as the replay is over, whatever is left", () => {
    expect(cardDue(view({ revealInMs: 60_000 }), 1000, 1000, false)).toBe(true);
  });

  it("says when a held card falls due", () => {
    expect(cardDueInMs(view(), 1000, 1000)).toBe(3250);
    expect(cardDueInMs(view(), 1000, 1000 + 4000)).toBe(0);
  });

  it("never counts from more than the countdown: spare time is a longer first digit", () => {
    expect(countdownDigit(view({ revealInMs: 4800 }), 0, 0)).toBe(3);
    expect(countdownDigit(view({ countdownMs: 3000, revealInMs: 4800 }), 0, 0)).toBe(3);
    expect(countdownDigit(view({ countdownMs: 4000, revealInMs: 4800 }), 0, 0)).toBe(4);
    expect(countdownDigit(view({ revealInMs: 4800 }), 0, 2900)).toBe(2);
    expect(countdownDigit(view({ revealInMs: 4800 }), 0, 4800)).toBe(0);
  });
});
