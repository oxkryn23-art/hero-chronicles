/** Each redeem failure the server tells apart reads as its own message, keyed
 * by the server's error CODE — not by its wording, which says something else. */

import { describe, it, expect } from "vitest";
import { ApiError } from "./api";
import { REDEEM_SUCCESS, redeemErrorMessage, redeemSuccessMessage } from "./redeemMessages";

// The server's own message text for each code (src/game/redeem.ts), so the
// test fails if the mapping ever falls back to passing that text through.
const fromServer = (code: string, message: string) => new ApiError(message, code, 400);

describe("redeemErrorMessage", () => {
  it("names each case the server distinguishes", () => {
    expect(redeemErrorMessage(fromServer("REDEEM_NOT_FOUND", "that code doesn't exist"))).toBe("Code doesn't exist");
    expect(redeemErrorMessage(fromServer("REDEEM_ALREADY_USED", "you already redeemed this code"))).toBe("Code has been used");
    expect(redeemErrorMessage(fromServer("REDEEM_EXHAUSTED", "that code has already been fully claimed"))).toBe("Code has been used");
    expect(redeemErrorMessage(fromServer("REDEEM_EXPIRED", "that code has expired"))).toBe("Code expired");
  });

  it("says any other failure as the player's sentence (playerError)", () => {
    expect(redeemErrorMessage(fromServer("REDEEM_INVALID", "enter a code"))).toBe("Enter a code.");
    expect(redeemErrorMessage(new TypeError("Failed to fetch"))).toBe("Connection lost. Check your connection and try again.");
    expect(redeemErrorMessage(new ApiError("", null, 400))).toBe("Couldn't redeem the code.");
  });

  it("the success line is the developer's wording, followed by what the code gave", () => {
    expect(REDEEM_SUCCESS).toBe("Code has been redeemed");
    expect(redeemSuccessMessage({ gold: 1000, scrolls: 2 })).toBe("Code has been redeemed — 1,000 gold, 2 scrolls");
    expect(redeemSuccessMessage({ scrolls: 1, premiumScrolls: 3, energy: 20, items: { "upgradeq1": 5 } }))
      .toBe("Code has been redeemed — 1 scroll, 3 premium scrolls, 20 energy, 5x upgradeq1");
    expect(redeemSuccessMessage({ gold: 1500 })).toBe("Code has been redeemed — 1,500 gold");
    expect(redeemSuccessMessage({})).toBe("Code has been redeemed");
  });
});
