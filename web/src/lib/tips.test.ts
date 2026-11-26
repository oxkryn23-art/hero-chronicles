/**
 * The loading screen's tips quote the server's numbers, never their own (the
 * "5,000 Gold" for an autoplay the server sold for
 * 100,000).
 */
import { describe, expect, it } from "vitest";
import { availableTips, setTipFacts, TIPS } from "./tips";

describe("loading tips", () => {
  it("the autoplay tip is made from the server's facts (prove origin: numbers no config holds)", () => {
    const tips = availableTips({ autoplayUnlockCost: 123_457 });
    const autoplay = tips.filter((t) => t.startsWith("Autoplay unlocks"));
    expect(autoplay).toEqual(["Autoplay unlocks once for 123,457 Gold — then it's free forever."]);
  });

  it("no tip names a level gate for autoplay (there is none since 2026-11-12)", () => {
    for (const t of availableTips({ autoplayUnlockCost: 1 })) {
      if (/autoplay/i.test(t)) expect(t, t).not.toMatch(/level/i);
    }
  });

  it("before the account has loaded, a tip that needs a server number is left out, not guessed", () => {
    const tips = availableTips(null);
    expect(tips.some((t) => t.startsWith("Autoplay unlocks"))).toBe(false);
    expect(tips.length).toBe(TIPS.length - TIPS.filter((t) => typeof t === "function").length);
  });

  it("no tip states a gold price of its own", () => {
    for (const t of TIPS) if (typeof t === "string") expect(t, t).not.toMatch(/\d[\d,]*\s*Gold/);
  });

  it("setTipFacts is what randomTip's list reads (api.ts calls it with /api/account)", () => {
    setTipFacts({ autoplayUnlockCost: 98_765 });
    expect(availableTips().some((t) => t.includes("98,765 Gold"))).toBe(true);
  });
});
