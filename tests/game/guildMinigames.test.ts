/**
 * A guild war's battles play the Arena's minigames by roll (guild.ts
 * warMinigames): each side at its own member's measured pass rate
 * (minigame.ts memberPassRate), seeded off the battle. The engine's
 * `resolveBattle` is wrapped to see what the war hands it - the rolls a
 * member with a perfect record makes can only have come from that record.
 */
import { describe, expect, it, vi } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";

const seen: Array<{ seed: string | number; roll?: (n: number) => readonly { side: string; id: string }[] }> = [];
vi.mock("../../src/engine/index", async (orig) => {
  const real = await orig<typeof import("../../src/engine/index")>();
  return {
    ...real,
    resolveBattle: (input: Parameters<typeof real.resolveBattle>[0], decide?: Parameters<typeof real.resolveBattle>[1], opts?: Parameters<typeof real.resolveBattle>[2]) => {
      seen.push({ seed: input.seed, ...(opts?.minigame ? { roll: opts.minigame } : {}) });
      return real.resolveBattle(input, decide, opts);
    },
  };
});

import { GuildService } from "../../src/game/guild";
import { InMemoryAccountRepository, InMemoryGuildStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { GameConfig, MinigameLogEntry } from "../../src/game/types";
import { withMinigames } from "./minigamesOn.fixture";

const NOW = 5_000_000;
const log = (passed: boolean): MinigameLogEntry[] =>
  Array.from({ length: 50 }, (_, i) => ({ kind: "math", passed, ms: 500, matchId: `m${i}`, at: i }));

// The minigames' own tests: switched on here, off in the game (minigamesOn.fixture.ts).
function war(config: GameConfig = withMinigames(DEFAULT_CONFIG)) {
  const accounts = new InMemoryAccountRepository();
  const guilds = new InMemoryGuildStore();
  const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds, clock: fixedClock(NOW), config });
  for (const [id, passed] of [["a1", true], ["b1", false]] as const) {
    const a = createAccount(id, NOW, config, referenceTeam(), id.toUpperCase());
    a.runCounter = 1;
    a.gold = 10_000;
    a.minigameLog = log(passed);
    accounts.save(a);
  }
  const ga = svc.create({ accountId: "a1", name: "Aces", tag: "ACE" });
  const gb = svc.create({ accountId: "b1", name: "Bunglers", tag: "BUN" });
  seen.length = 0;
  svc.declareWar({ accountId: "a1", targetGuildId: gb.id });
  void ga;
  return seen.slice();
}

describe("a guild war's minigames", () => {
  it("roll each side at its own member's rate: the perfect record passes far more than the failing one", () => {
    const battles = war();
    expect(battles).toHaveLength(1);
    const roll = battles[0]!.roll;
    expect(roll).toBeDefined();
    let ally = 0;
    let enemy = 0;
    for (let n = 1; n <= 400; n++) {
      const grants = roll!(n);
      if (grants.some((g) => g.side === "ally")) ally += 1;
      if (grants.some((g) => g.side === "enemy")) enemy += 1;
      // both sides play for the same blessing
      expect(new Set(grants.map((g) => g.id)).size).toBeLessThanOrEqual(1);
    }
    expect(ally / 400).toBeGreaterThan(0.78); // 0.85
    expect(enemy / 400).toBeLessThan(0.32); // 0.25
    // seeded: asking again gives the same
    expect(roll!(7)).toEqual(roll!(7));
  });

  it("are off with the Arena's minigames off - the game's default since 2026-11-11", () => {
    const battles = war(DEFAULT_CONFIG);
    expect(battles[0]!.roll).toBeUndefined();
  });
});
