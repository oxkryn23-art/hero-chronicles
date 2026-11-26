/**
 * Leaderboards — read-only rankings over the existing state.
 *
 *  - Players: ranked by Elo (their PvP rating) or by level, with the other as
 *    the tiebreaker. A player's Elo IS their `pvpRating` (gained in PvP).
 *  - Guilds: ranked by guild Elo (gained in guild wars), level (avg member
 *    level) as the tiebreaker.
 *
 * Pure reads — no mutation. Reads accounts (for players + a guild's avg level)
 * and the guild store.
 */

import { onLadder } from "./accountKind";
import { avatarUrlOf } from "./avatar";
import type { AccountRepository, GuildStore } from "./repository";
import type { GameConfig } from "./types";

export interface LeaderboardDeps {
  accounts: AccountRepository;
  guilds: GuildStore;
  config: GameConfig;
}

export type PlayerSort = "elo" | "level";

export interface PlayerRankRow {
  rank: number;
  id: string;
  name: string;
  level: number;
  /** Their uploaded photo, or null (avatarUrlOf). */
  avatarUrl: string | null;
  /** Elo = PvP rating. */
  elo: number;
  wins: number;
  losses: number;
}

export interface GuildRankRow {
  rank: number;
  id: string;
  name: string;
  tag: string;
  /** Live average member level. */
  level: number;
  elo: number;
  memberCount: number;
}

export class LeaderboardService {
  constructor(private readonly deps: LeaderboardDeps) {}

  /**
   * Players ranked by Elo (default) or level; the other field breaks ties.
   *
   * `project` rather than `list`: this reads six scalars per account and builds
   * its own row, so the deep clone `list()` performs for callers that MUTATE
   * what they get was the whole cost of the endpoint. Measured at 8,001
   * accounts: 6.75ms before, against a 0.49ms baseline.
   */
  players(sort: PlayerSort = "elo"): PlayerRankRow[] {
    const rows = this.deps.accounts
      .project((a) =>
        // Bots stay (seeded content, real Elo, most of the ladder), demo/dev go
        // (they were only ever here because they missed the old prefix test),
        // unconnected trials stay out — which was the original intent.
        onLadder(a)
          ? {
              id: a.id,
              name: a.name,
              level: a.playerLevel,
              avatarUrl: avatarUrlOf(a),
              elo: a.pvpRating,
              wins: a.pvpWins,
              losses: a.pvpLosses,
            }
          : null,
      )
      .filter((r): r is NonNullable<typeof r> => r !== null);
    rows.sort((a, b) =>
      sort === "level" ? b.level - a.level || b.elo - a.elo : b.elo - a.elo || b.level - a.level,
    );
    return rows.map((r, i) => ({ rank: i + 1, ...r }));
  }

  /** Guilds ranked by Elo (level breaks ties). */
  guilds(): GuildRankRow[] {
    const rows = this.deps.guilds.list().map((g) => ({
      id: g.id,
      name: g.name,
      tag: g.tag,
      level: this.avgLevel(g.memberIds),
      elo: g.elo,
      memberCount: g.memberIds.length,
    }));
    rows.sort((a, b) => b.elo - a.elo || b.level - a.level);
    return rows.map((r, i) => ({ rank: i + 1, ...r }));
  }

  /**
   * `peek` rather than `get`: this runs once per MEMBER of every guild, and
   * `get()` deep-clones an account to read one number off it.
   */
  private avgLevel(memberIds: string[]): number {
    if (memberIds.length === 0) return 0;
    const sum = memberIds.reduce(
      (s, id) => s + (this.deps.accounts.peek(id, (a) => a.playerLevel) ?? 0),
      0,
    );
    return Math.round(sum / memberIds.length);
  }
}
