/**
 * The guild war faucet: a guild of alts
 * with no heroes lost every round by walkover, and the guild that "beat" it
 * was paid every 6 h. A war pays now only when a round COUNTS
 * - both members fielded a team and they are not linked (one address or device,
 * abuse.ts) - and the winner won most of
 * those rounds; a winning member linked to the losing guild is not paid; and
 * the same two guilds pay once a server day (config.guild).
 */
import { describe, expect, it } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";
import { GuildService } from "../../src/game/guild";
import { InMemoryAccountRepository, InMemoryGuildStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";

const NOW = 1_000_000;
const HOUR = 3_600_000;
const { warReward, warElo, warCooldownMs } = DEFAULT_CONFIG.guild;

function setup(linkedPairs: Array<[string, string]> = []) {
  let t = NOW;
  const clock = { now: () => t };
  const accounts = new InMemoryAccountRepository();
  const guilds = new InMemoryGuildStore();
  const linked = (a: string, b: string) => linkedPairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const config = DEFAULT_CONFIG;
  const svc = new GuildService({ presence: NO_PRESENCE, linked, accounts, guilds, clock, config });
  /** A member: `level` for every hero, no team at all with `team: false`. */
  const add = (id: string, opts: { level?: number; team?: boolean } = {}) => {
    const a = createAccount(id, t, DEFAULT_CONFIG, referenceTeam(), id);
    a.runCounter = 1;
    a.gold = 10_000;
    for (const h of a.heroes) h.level = opts.level ?? 1;
    a.activeTeam = opts.team === false ? [] : a.heroes.map((h) => h.instanceId);
    a.guildDefenseTeam = [...a.activeTeam];
    accounts.save(a);
  };
  const found = (leader: string, name: string, tag: string, members: string[] = []) => {
    const g = svc.create({ accountId: leader, name, tag });
    for (const m of members) svc.join({ accountId: m, guildId: g.id });
    return g.id;
  };
  const gold = (id: string) => accounts.get(id)!.gold;
  return { svc, accounts, guilds, add, found, gold, advance: (ms: number) => (t += ms) };
}

describe("guild war rewards: the alt faucet is shut", () => {
  it("the numbers: one counted round, one rewarded war a day between two guilds", () => {
    expect(DEFAULT_CONFIG.guild.warMinCountedRounds).toBe(1);
    expect(DEFAULT_CONFIG.guild.warRewardsPerGuildPairPerDay).toBe(1);
  });

  it("a guild of alts without heroes (walkovers): no reward, no Elo - the audit's faucet", () => {
    const s = setup();
    s.add("main", { level: 30 });
    s.add("alt1", { team: false });
    s.add("alt2", { team: false });
    const mine = s.found("main", "Main", "MN");
    const alts = s.found("alt1", "Alts", "AL", ["alt2"]);
    const gold0 = s.gold("main");
    const elo0 = s.guilds.get(mine)!.elo;

    const r = s.svc.declareWar({ accountId: "main", targetGuildId: alts });
    expect(r.outcome, "it is still a win on the board").toBe("win");
    expect(r.unrewarded).toBe("no-contest");
    expect(r.reward).toBe(0);
    expect(s.gold("main")).toBe(gold0);
    expect(s.guilds.get(mine)!.elo).toBe(elo0);
  });

  it("an alt that fields a team but is linked to its opponent: the round does not count", () => {
    const s = setup([["main", "alt"]]);
    s.add("main", { level: 30 });
    s.add("alt", { level: 1 });
    s.found("main", "Main", "MN");
    const alts = s.found("alt", "Alts", "AL");
    const gold0 = s.gold("main");
    const r = s.svc.declareWar({ accountId: "main", targetGuildId: alts });
    expect(r.outcome).toBe("win");
    expect(r.unrewarded).toBe("no-contest");
    expect(r.reward).toBe(0);
    expect(s.gold("main")).toBe(gold0);
  });

  it("a real war still pays - once a day between the same two guilds, then again the next day", () => {
    const s = setup();
    s.add("main", { level: 30 });
    s.add("rival", { level: 1 });
    const mine = s.found("main", "Main", "MN");
    const rivals = s.found("rival", "Rivals", "RV");
    const elo0 = s.guilds.get(mine)!.elo;
    const gold0 = s.gold("main");

    const first = s.svc.declareWar({ accountId: "main", targetGuildId: rivals });
    expect(first.unrewarded).toBeUndefined();
    expect(first.reward).toBe(warReward.gold);
    expect(s.gold("main")).toBe(gold0 + warReward.gold);
    expect(s.guilds.get(mine)!.elo).toBe(elo0 + warElo);

    // Every cooldown past, the same server day: Elo moves, nobody is paid.
    s.advance(warCooldownMs + 1);
    expect(Math.floor((NOW + warCooldownMs + 1) / 86_400_000), "still the same day").toBe(Math.floor(NOW / 86_400_000));
    const second = s.svc.declareWar({ accountId: "main", targetGuildId: rivals });
    expect(second.unrewarded).toBe("guild-pair-cap");
    expect(second.reward).toBe(0);
    expect(s.gold("main")).toBe(gold0 + warReward.gold);
    expect(s.guilds.get(mine)!.elo).toBe(elo0 + 2 * warElo);

    s.advance(24 * HOUR);
    const third = s.svc.declareWar({ accountId: "main", targetGuildId: rivals });
    expect(third.unrewarded).toBeUndefined();
    expect(s.gold("main")).toBe(gold0 + 2 * warReward.gold);
  });

  it("a winning member linked to anyone in the losing guild is not paid; the others are", () => {
    const s = setup([["m2", "rival"]]);
    s.add("m1", { level: 30 });
    s.add("m2", { level: 30 });
    s.add("rival", { level: 1 });
    s.found("m1", "Main", "MN", ["m2"]);
    const rivals = s.found("rival", "Rivals", "RV");
    const m1Gold = s.gold("m1");
    const m2Gold = s.gold("m2");
    const r = s.svc.declareWar({ accountId: "m1", targetGuildId: rivals });
    expect(r.unrewarded).toBeUndefined();
    expect(s.gold("m1")).toBe(m1Gold + warReward.gold);
    expect(s.gold("m2")).toBe(m2Gold);
  });
});
