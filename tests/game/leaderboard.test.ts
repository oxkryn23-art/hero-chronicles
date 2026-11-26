/**
 * Leaderboards: players ranked by Elo (default) or level with the other as the
 * tiebreaker, and guilds ranked by Elo with a rounded-average-level row.
 */

import { describe, it, expect } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";
import { LeaderboardService } from "../../src/game/leaderboard";
import { GuildService } from "../../src/game/guild";
import { InMemoryAccountRepository, InMemoryGuildStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";

const NOW = 1;

function setup() {
  const accounts = new InMemoryAccountRepository();
  const guildStore = new InMemoryGuildStore();
  const guilds = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds: guildStore, clock: fixedClock(NOW), config: DEFAULT_CONFIG });
  const lb = new LeaderboardService({ accounts, guilds: guildStore, config: DEFAULT_CONFIG });
  const addPlayer = (id: string, name: string, level: number, elo: number) => {
    const a = createAccount(id, NOW, DEFAULT_CONFIG, undefined, name);
    // Every player is on the ladder (see accountKind.onLadder).
    a.playerLevel = level;
    a.pvpRating = elo;
    a.runCounter = 1; // past the social gate — see AccountConfig.minRunsForSocial
    a.gold = DEFAULT_CONFIG.guild.createCostGold; // founding costs gold
    accounts.save(a);
  };
  const setGuildElo = (guildId: string, elo: number) => {
    const g = guildStore.get(guildId)!;
    g.elo = elo;
    guildStore.save(g);
  };
  return { accounts, guildStore, guilds, lb, addPlayer, setGuildElo };
}

describe("LeaderboardService", () => {
  it("ranks players by Elo by default (level breaks ties)", () => {
    const { lb, addPlayer } = setup();
    addPlayer("a", "A", 5, 1200);
    addPlayer("b", "B", 10, 1000);
    addPlayer("c", "C", 20, 1300);
    const byElo = lb.players("elo");
    expect(byElo.map((r) => r.name)).toEqual(["C", "A", "B"]); // 1300 > 1200 > 1000
    expect(byElo.map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(byElo[0]!.elo).toBe(1300);
  });

  it("ranks players by level when asked", () => {
    const { lb, addPlayer } = setup();
    addPlayer("a", "A", 5, 1200);
    addPlayer("b", "B", 10, 1000);
    addPlayer("c", "C", 20, 1300);
    expect(lb.players("level").map((r) => r.name)).toEqual(["C", "B", "A"]); // 20 > 10 > 5
  });

  it("ranks guilds by Elo with rounded-average-level rows", () => {
    const { lb, guilds, addPlayer, setGuildElo } = setup();
    addPlayer("c", "Cleo", 15, 1000);
    addPlayer("d", "Dax", 7, 1000);
    addPlayer("e", "Eve", 10, 1000);
    addPlayer("f", "Fay", 20, 1000);
    const alpha = guilds.create({ accountId: "c", name: "Alpha", tag: "AL" });
    guilds.join({ accountId: "d", guildId: alpha.id });
    const beta = guilds.create({ accountId: "e", name: "Beta", tag: "BE" });
    guilds.join({ accountId: "f", guildId: beta.id });
    setGuildElo(alpha.id, 1100);
    setGuildElo(beta.id, 1400);

    const board = lb.guilds();
    expect(board.map((r) => r.name)).toEqual(["Beta", "Alpha"]); // 1400 > 1100
    expect(board[0]!.rank).toBe(1);
    expect(board[0]!.level).toBe(15); // (10 + 20) / 2
    expect(board[1]!.level).toBe(11); // (15 + 7) / 2 = 11
  });
});
