import { describe, it, expect } from "vitest";
import { summonLock, summonX10Lock } from "./summonLocks";

const w = (freeRollReady: boolean, scrolls: number, premiumScrolls: number) => ({ freeRollReady, scrolls, premiumScrolls });

describe("summonLocks", () => {
  it("a basic pull needs the free roll or one scroll", () => {
    expect(summonLock("basic", w(true, 0, 0))).toBeNull();
    expect(summonLock("basic", w(false, 1, 0))).toBeNull();
    expect(summonLock("basic", w(false, 0, 5))).toBe("No summon scrolls left");
  });
  it("a premium pull needs a premium scroll - the free roll is basic only", () => {
    expect(summonLock("premium", w(true, 9, 0))).toBe("No premium summon scrolls left");
    expect(summonLock("premium", w(false, 0, 1))).toBeNull();
  });
  it("x10 needs ten of its own kind and says how many there are", () => {
    expect(summonX10Lock("basic", w(true, 9, 99))).toBe("Needs 10 summon scrolls (you have 9)");
    expect(summonX10Lock("basic", w(false, 10, 0))).toBeNull();
    expect(summonX10Lock("premium", w(true, 99, 7))).toBe("Needs 10 premium summon scrolls (you have 7)");
  });
});
