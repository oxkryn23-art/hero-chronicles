/**
 * The leader's queue screen: the mode switch and how long someone has waited.
 */
import { describe, it, expect } from "vitest";
import { policyToggle, waitedLabel } from "./guildRequests";

describe("the mode switch", () => {
  it("says what the guild does now, and separately what the button would do", () => {
    // A single word for both is how a toggle gets pressed by mistake: "OPEN"
    // on a button reads as the current state to half the people who see it.
    const open = policyToggle("open");
    expect(open.label).toBe("OPEN");
    expect(open.action).toBe("TAKE REQUESTS");
    expect(open.next).toBe("request");

    const request = policyToggle("request");
    expect(request.label).toBe("REQUEST ONLY");
    expect(request.action).toBe("OPEN TO ALL");
    expect(request.next).toBe("open");
  });

  it("always offers the other mode, never the one it is already in", () => {
    for (const policy of ["open", "request"] as const) {
      expect(policyToggle(policy).next).not.toBe(policy);
    }
  });
});

describe("how long they have waited", () => {
  it("answers in the coarsest unit that is still true", () => {
    expect(waitedLabel(0)).toBe("just now");
    expect(waitedLabel(59_000)).toBe("just now");
    expect(waitedLabel(60_000)).toBe("1 min ago");
    expect(waitedLabel(59 * 60_000)).toBe("59 min ago");
    expect(waitedLabel(60 * 60_000)).toBe("1 h ago");
    expect(waitedLabel(23 * 3_600_000)).toBe("23 h ago");
    expect(waitedLabel(24 * 3_600_000)).toBe("1 d ago");
    expect(waitedLabel(8 * 24 * 3_600_000)).toBe("8 d ago");
  });

  it("never reads as the future when the clocks disagree", () => {
    // The timestamp is the SERVER's and the subtraction happens on the client,
    // so a skewed device can produce a negative age.
    expect(waitedLabel(-5_000)).toBe("just now");
  });
});
