/**
 * Redeeming a code. These are the rules the deleted EventScene.test.ts was
 * really protecting — it had to check that the wrapper was told to re-read its
 * fields and that the field came back under a new key, because the code box was
 * an HTML input over the canvas whose value was one-way. In DOM the box is a
 * bound value, so the rules can be stated directly.
 */
import { describe, it, expect } from "vitest";
import { canSubmit, afterRedeem } from "./eventRedeem";

describe("when REDEEM can be pressed", () => {
  it("not on an empty box, and not on whitespace", () => {
    expect(canSubmit("", false)).toBe(false);
    expect(canSubmit("   ", false)).toBe(false);
    expect(canSubmit("HC2026", false)).toBe(true);
  });

  it("not while a request is already in flight — one code at a time", () => {
    expect(canSubmit("HC2026", true)).toBe(false);
  });
});

describe("what a redeem leaves behind", () => {
  const typed = { code: "HC2026", message: null, busy: true };

  it("empties the box when the code worked", () => {
    // Leaving it there invites a second press that can only fail: a code is
    // spent once.
    expect(afterRedeem(typed, { ok: true, message: "+500 gold" })).toEqual({
      code: "",
      message: "+500 gold",
      busy: false,
    });
  });

  it("KEEPS what was typed when it did not", () => {
    // A rejected code is usually a typo. Clearing it would make the player
    // retype the whole thing to fix one character.
    expect(afterRedeem(typed, { ok: false, message: "Unknown code." })).toEqual({
      code: "HC2026",
      message: "Unknown code.",
      busy: false,
    });
  });

  it("shows the server's own message either way, and always stops being busy", () => {
    expect(afterRedeem(typed, { ok: false, message: "Already redeemed." }).message)
      .toBe("Already redeemed.");
    expect(afterRedeem(typed, { ok: true, message: "" }).busy).toBe(false);
  });
});
