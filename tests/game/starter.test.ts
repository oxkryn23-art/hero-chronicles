/**
 * What a brand-new account actually is.
 *
 * It used to be a full team of four handed out identically to everyone. Since
 * 2026-09-08 it is the opposite: NO heroes, because the tutorial is a single
 * x10 opening and the roster it produces is the player's own (the designer's
 * design: the player gets ten scrolls and opens them with the x10 summon).
 *
 * Since 2026-09-27 it holds NO SCROLLS either. The ten are still the tutorial's,
 * but they are handed over by its Shop step (`grant.scrolls`) instead of being
 * in the bag at creation, so the player is shown where scrolls come from. This
 * file holds that contract, so changing it is a decision someone makes on
 * purpose.
 */

import { describe, it, expect } from "vitest";
import { createAccount, referenceTeam, DEFAULT_CONFIG, STARTER_SCROLLS } from "../../src/game/config";
import { summonBatch } from "../../src/game/summon";

describe("starter account", () => {
  it("owns no heroes and no scrolls — the tutorial hands those over", () => {
    const a = createAccount("p", 0, DEFAULT_CONFIG);
    expect(a.heroes, "a new account is not handed a team any more").toEqual([]);
    expect(a.inventory.scrolls, "the Shop step grants these, not createAccount").toBe(0);
    expect(a.inventory.premiumScrolls, "the tutorial is classic scrolls only").toBe(0);
    expect(a.activeTeam).toEqual([]);
    expect(a.defenseTeam).toEqual([]);
  });

  // The other side of the same contract: SOMETHING in the tutorial has to give
  // the scrolls, or a new account can never summon at all. Found by walking it.
  it("the tutorial has a step that grants exactly the scrolls the x10 spends", () => {
    const granting = DEFAULT_CONFIG.tutorial.steps.filter((s) => s.grant?.scrolls);
    expect(granting, "no tutorial step hands over any scrolls").toHaveLength(1);
    expect(granting[0]!.grant!.scrolls).toBe(STARTER_SCROLLS);
  });

  it("the x10 opening spends every starting scroll and leaves a full roster", () => {
    // The whole tutorial, end to end. Ten pulls is more than the four heroes a
    // battle line needs, so no roll can leave a player unable to field a team.
    const a = createAccount("p", 0, DEFAULT_CONFIG);
    a.inventory.scrolls = STARTER_SCROLLS; // what the tutorial's Shop step grants
    const res = summonBatch({ account: a, batchId: "tutorial", count: STARTER_SCROLLS, premium: false, now: 0, config: DEFAULT_CONFIG });

    expect(res).toHaveLength(STARTER_SCROLLS);
    expect(a.inventory.scrolls, "all ten are spent").toBe(0);
    expect(a.heroes).toHaveLength(STARTER_SCROLLS);
    expect(a.heroes.length).toBeGreaterThanOrEqual(DEFAULT_CONFIG.fuse.minHeroesKept);
    // Every pull is a real, registered hero — not an id the roster lost.
    for (const h of a.heroes) expect(DEFAULT_CONFIG.heroes[h.heroId], h.heroId).toBeDefined();
  });

  it("two accounts do not get the same roster", () => {
    // The point of the change: the first team is the player's own roll. Seeded
    // per account, so this is deterministic rather than flaky.
    const roll = (id: string) => {
      const a = createAccount(id, 0, DEFAULT_CONFIG);
      a.inventory.scrolls = STARTER_SCROLLS;
      summonBatch({ account: a, batchId: `t:${id}`, count: STARTER_SCROLLS, premium: false, now: 0, config: DEFAULT_CONFIG });
      return a.heroes.map((h) => h.heroId).join(",");
    };
    expect(roll("alice")).not.toBe(roll("bob"));
  });

  it("registers the ryass hero template", () => {
    expect(DEFAULT_CONFIG.heroes.ryass?.name).toBe("Ryass");
  });

  it("every hero on the reference team has a class (monsters stay classless)", () => {
    // referenceTeam() is what the tests and the difficulty curve field now
    // that nobody is handed a starter team.
    for (const h of referenceTeam()) {
      expect(DEFAULT_CONFIG.heroes[h.heroId]?.class, h.heroId).toBeDefined();
    }
    expect(DEFAULT_CONFIG.heroes.skeleton?.class).toBeUndefined();
  });
});
