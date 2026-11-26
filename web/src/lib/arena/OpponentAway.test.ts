/** The opponent gone: the server's countdown to their forfeit and their missed turns, in words (no emoji). */
import { render } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import OpponentAway from "./OpponentAway.svelte";
import { awayText, missedText } from "./turnClock";

describe("OpponentAway", () => {
  it("says the server's seconds, rounded up, and the missed turns", () => {
    const { container } = render(OpponentAway, { props: { forfeitInMs: 71_200, receivedAt: performance.now(), missed: 1, maxMissed: 3 } });
    const text = container.textContent ?? "";
    expect(text).toContain("OPPONENT DISCONNECTED · 72 s TO RETURN");
    expect(text).toContain("Missed turns 1 of 3 - then they forfeit");
    expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  });
  it("never counts below zero", () => {
    expect(awayText(-500)).toBe("OPPONENT DISCONNECTED · 0 s TO RETURN");
    expect(missedText(0, 3)).toBe("Missed turns 0 of 3 - then they forfeit");
  });
});
