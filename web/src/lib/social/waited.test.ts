/**
 * One "how long ago" formatter, shared by the guild join queue and the friend
 * inbox. Both compute the age on the CLIENT from a SERVER timestamp, which is
 * why a negative age has to read as "just now" rather than as the future.
 */
import { describe, it, expect } from "vitest";
import { waitedLabel } from "./waited";
import { waitedLabel as fromGuild } from "./guildRequests";

describe("waitedLabel", () => {
  it("answers in the coarsest unit that is still true", () => {
    expect(waitedLabel(0)).toBe("just now");
    expect(waitedLabel(59_000)).toBe("just now");
    expect(waitedLabel(60_000)).toBe("1 min ago");
    expect(waitedLabel(59 * 60_000)).toBe("59 min ago");
    expect(waitedLabel(60 * 60_000)).toBe("1 h ago");
    expect(waitedLabel(23 * 3_600_000)).toBe("23 h ago");
    expect(waitedLabel(24 * 3_600_000)).toBe("1 d ago");
    expect(waitedLabel(30 * 24 * 3_600_000)).toBe("30 d ago");
  });

  it("never reads as the future when the clocks disagree", () => {
    expect(waitedLabel(-5_000)).toBe("just now");
    expect(waitedLabel(-5 * 3_600_000)).toBe("just now");
  });

  it("is the SAME function the guild queue uses, not a copy of it", () => {
    // Two copies of a time formatter drift, and then two screens disagree
    // about what "1 d ago" means.
    expect(fromGuild).toBe(waitedLabel);
  });
});
