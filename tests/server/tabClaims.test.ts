/** One window plays a fight (src/server/tabClaims.ts). */
import { describe, expect, it } from "vitest";
import { TabClaims, fightOfPath, tabIdOf } from "../../src/server/tabClaims";

describe("TabClaims", () => {
  it("the first window with an id claims; another, and none at all, is refused", () => {
    const c = new TabClaims(() => 0);
    expect(c.check("f", "tab-one-0001")).toBe(true);
    expect(c.holder("f")).toBe("tab-one-0001");
    expect(c.check("f", "tab-two-0002")).toBe(false);
    expect(c.check("f", null)).toBe(false);
    expect(c.check("f", "tab-one-0001")).toBe(true);
  });

  it("a request without an id claims nothing, so it shuts nobody out", () => {
    const c = new TabClaims(() => 0);
    expect(c.check("f", null)).toBe(true);
    expect(c.holder("f")).toBeNull();
    expect(c.check("f", "tab-one-0001")).toBe(true);
  });

  it("take hands the fight to the window that rejoins", () => {
    const c = new TabClaims(() => 0);
    c.check("f", "tab-one-0001");
    c.take("f", "tab-two-0002");
    expect(c.check("f", "tab-one-0001")).toBe(false);
    expect(c.check("f", "tab-two-0002")).toBe(true);
  });

  it("stays bounded under ids nobody plays", () => {
    let now = 0;
    const c = new TabClaims(() => now);
    for (let i = 0; i < 30_000; i++) { now += 1; c.check(`f${i}`, "tab-one-0001"); }
    expect(c.size()).toBeLessThanOrEqual(20_000);
    // the newest is kept
    expect(c.holder("f29999")).toBe("tab-one-0001");
  });
});

describe("fightOfPath / tabIdOf", () => {
  it("names the fight of every route that moves one, and none for the routes that start or list", () => {
    expect(fightOfPath("/api/battles/b1")).toBe("pve:b1");
    expect(fightOfPath("/api/battles/b1/actions")).toBe("pve:b1");
    expect(fightOfPath("/api/battles/b1/forfeit")).toBe("pve:b1");
    expect(fightOfPath("/api/battles")).toBeNull();
    expect(fightOfPath("/api/pvp/casual/m1")).toBe("casual:m1");
    expect(fightOfPath("/api/pvp/casual/m1/minigame/2")).toBe("casual:m1");
    expect(fightOfPath("/api/pvp/casual/start")).toBeNull();
    expect(fightOfPath("/api/pvp/casual/difficulties")).toBeNull();
    for (const tail of ["act", "pick", "ready", "forfeit", "minigame/1"]) expect(fightOfPath(`/api/pvp/ranked/m2/${tail}`)).toBe("live:m2");
    expect(fightOfPath("/api/pvp/ranked/poll")).toBeNull();
    expect(fightOfPath("/api/pvp/ranked/queue")).toBeNull();
  });

  it("takes a plain short id only", () => {
    expect(tabIdOf("tab-one-0001")).toBe("tab-one-0001");
    expect(tabIdOf("short")).toBeNull();
    expect(tabIdOf("x".repeat(65))).toBeNull();
    expect(tabIdOf("tab one 0001")).toBeNull();
    expect(tabIdOf(undefined)).toBeNull();
  });
});
