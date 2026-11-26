/**
 * The turn clock's words: an opponent whose screen is still building the
 * fight is shown as loading (the server waits for it, pvp-live.ts
 * loadGraceMs), not as away and not as simply "their turn".
 */
import { describe, expect, it } from "vitest";
import { clockText } from "./turnClock";

describe("the turn clock's words", () => {
  it("says whose turn it is, and why the opponent's runs long", () => {
    expect(clockText(true, 12_000, false, true)).toMatch(/^YOUR TURN · /);
    expect(clockText(false, 12_000)).toMatch(/^OPPONENT'S TURN · /);
    expect(clockText(false, 12_000, true)).toMatch(/^OPPONENT AWAY · /);
    expect(clockText(false, 42_000, false, true)).toMatch(/^OPPONENT LOADING · /);
    // Loading wins over away: a slow link polls late, and that is the truer word.
    expect(clockText(false, 42_000, true, true)).toMatch(/^OPPONENT LOADING · /);
  });
});
