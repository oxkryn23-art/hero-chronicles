/**
 * Guilds: create (founder = leader, unique name, upper-cased tag), join (capped),
 * and leave (non-leader removal, a leader refused until leadership is handed
 * over, or disband when the last member leaves).
 */

import { describe, it, expect } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";
import { GuildService } from "../../src/game/guild";
import { InMemoryAccountRepository, InMemoryGuildStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { RunError, type GameConfig } from "../../src/game/types";

const NOW = 1_000_000;

function setup(config: GameConfig = DEFAULT_CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const guilds = new InMemoryGuildStore();
  const clock = fixedClock(NOW);
  const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds, clock, config });
  const add = (id: string, name: string, level = 1) => {
    const a = createAccount(id, NOW, config, referenceTeam(), name);
    a.playerLevel = level;
    a.runCounter = 1; // founding is gated on a played run (minRunsForSocial)
    a.gold = 10_000; // founding costs gold (config.guild.createCostGold)
    accounts.save(a);
  };
  return { accounts, guilds, svc, add, clock };
}

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(RunError);
    expect((err as RunError).code).toBe(code);
    return;
  }
  throw new Error(`expected RunError ${code}, but nothing was thrown`);
}

describe("GuildService", () => {
  it("creates a guild with the founder as leader + first member", () => {
    const { svc, add, accounts } = setup();
    add("p1", "Alice");
    const g = svc.create({ accountId: "p1", name: "Knights", tag: "kn" });
    expect(g.tag).toBe("KN"); // upper-cased
    expect(g.leaderName).toBe("Alice");
    expect(g.members).toHaveLength(1);
    expect(g.members[0]!.isLeader).toBe(true);
    expect(g.elo).toBe(DEFAULT_CONFIG.guild.startElo);
    expect(g.level).toBe(1); // single level-1 member
    expect(g.createdAt).toBe(NOW); // real founding timestamp, exposed on the view
    expect(accounts.get("p1")!.guildId).toBe(g.id);
  });

  it("guild level is the rounded average of member levels", () => {
    const { svc, add } = setup();
    add("p1", "A", 10);
    add("p2", "B", 21);
    const g = svc.create({ accountId: "p1", name: "Avg", tag: "AVG" });
    expect(g.level).toBe(10);
    const joined = svc.join({ accountId: "p2", guildId: g.id });
    expect(joined.level).toBe(16); // round((10 + 21) / 2) = 16
  });

  it("each member row carries that member's own ranked Elo (the PC member list sorts by it)", () => {
    const { svc, add, accounts } = setup();
    add("p1", "A");
    add("p2", "B");
    // Ratings no default could produce, so only the account itself is their source.
    for (const [id, r] of [["p1", 1337], ["p2", 811]] as const) {
      const a = accounts.get(id)!;
      a.pvpRating = r;
      accounts.save(a);
    }
    const g = svc.create({ accountId: "p1", name: "Elo", tag: "ELO" });
    svc.join({ accountId: "p2", guildId: g.id });
    const byId = Object.fromEntries(svc.get(g.id).members.map((m) => [m.id, m.elo]));
    expect(byId).toEqual({ p1: 1337, p2: 811 });
  });

  it("rejects a duplicate name and an already-guilded account", () => {
    const { svc, add } = setup();
    add("p1", "Alice");
    add("p2", "Bob");
    svc.create({ accountId: "p1", name: "Knights", tag: "KN" });
    expectCode(() => svc.create({ accountId: "p2", name: "knights", tag: "KN2" }), "GUILD_NAME_TAKEN");
    expectCode(() => svc.create({ accountId: "p1", name: "Other", tag: "OT" }), "ALREADY_IN_GUILD");
  });

  it("rejects an invalid name or tag", () => {
    const { svc, add } = setup();
    add("p1", "Alice");
    expectCode(() => svc.create({ accountId: "p1", name: "", tag: "KN" }), "GUILD_NAME_INVALID");
    expectCode(() => svc.create({ accountId: "p1", name: "Ok", tag: "X" }), "GUILD_NAME_INVALID");
  });

  it("joins, and rejects a full guild", () => {
    const cfg: GameConfig = { ...DEFAULT_CONFIG, guild: { ...DEFAULT_CONFIG.guild, memberCap: 2 } };
    const { svc, add } = setup(cfg);
    add("p1", "A");
    add("p2", "B");
    add("p3", "C");
    const g = svc.create({ accountId: "p1", name: "Cap", tag: "CAP" });
    svc.join({ accountId: "p2", guildId: g.id });
    expect(svc.get(g.id).memberCount).toBe(2);
    expectCode(() => svc.join({ accountId: "p3", guildId: g.id }), "GUILD_FULL");
  });

  it("a non-leader leaving just removes them", () => {
    const { svc, add } = setup();
    add("p1", "A");
    add("p2", "B");
    const g = svc.create({ accountId: "p1", name: "G", tag: "GG" });
    svc.join({ accountId: "p2", guildId: g.id });
    const r = svc.leave({ accountId: "p2" });
    expect(r.disbanded).toBe(false);
    expect(svc.get(g.id).memberCount).toBe(1);
  });

  it("a leader cannot leave a guild with members until they hand leadership over", () => {
    const { svc, add, accounts } = setup();
    add("p1", "A");
    add("p2", "B");
    const g = svc.create({ accountId: "p1", name: "G", tag: "GG" });
    svc.join({ accountId: "p2", guildId: g.id });
    expectCode(() => svc.leave({ accountId: "p1" }), "GUILD_LEADER_MUST_TRANSFER");
    expect(svc.get(g.id).leaderId).toBe("p1");
    expect(accounts.get("p1")!.guildId).toBe(g.id);
    svc.transferLeadership({ accountId: "p1", memberId: "p2" });
    svc.leave({ accountId: "p1" });
    expect(svc.get(g.id).leaderId).toBe("p2");
    expect(svc.get(g.id).members.map((m) => m.id)).toEqual(["p2"]);
    expect(accounts.get("p1")!.guildId).toBeUndefined();
  });

  it("the last member leaving disbands the guild", () => {
    const { svc, add, guilds } = setup();
    add("p1", "A");
    const g = svc.create({ accountId: "p1", name: "G", tag: "GG" });
    const r = svc.leave({ accountId: "p1" });
    expect(r.disbanded).toBe(true);
    expect(guilds.get(g.id)).toBeUndefined();
    expectCode(() => svc.leave({ accountId: "p1" }), "NOT_IN_GUILD");
  });
});

describe("GuildService — wars", () => {
  /** Setup that can crank a member's heroes to a chosen level (deterministic winner). */
  function warSetup(config: GameConfig = DEFAULT_CONFIG) {
    const base = setup(config);
    const strengthen = (id: string, level: number) => {
      const a = base.accounts.get(id)!;
      for (const h of a.heroes) h.level = level;
      a.activeTeam = a.heroes.map((h) => h.instanceId);
      a.guildDefenseTeam = a.heroes.map((h) => h.instanceId);
      base.accounts.save(a);
    };
    return { ...base, strengthen };
  }

  it("a leader declares war: the stronger guild wins, both Elos move, members are rewarded", () => {
    const { svc, add, accounts, guilds, strengthen } = warSetup();
    add("a1", "A1");
    add("b1", "B1");
    strengthen("a1", 60); // attacker much stronger → deterministic win
    strengthen("b1", 1);
    const ga = svc.create({ accountId: "a1", name: "Attackers", tag: "ATK" });
    const gb = svc.create({ accountId: "b1", name: "Defenders", tag: "DEF" });
    const eloA0 = guilds.get(ga.id)!.elo;
    const eloB0 = guilds.get(gb.id)!.elo;
    const goldA0 = accounts.get("a1")!.gold;
    const { warElo, warReward } = DEFAULT_CONFIG.guild;

    const report = svc.declareWar({ accountId: "a1", targetGuildId: gb.id });

    expect(report.outcome).toBe("win");
    expect(report.battles).toHaveLength(1);
    expect(report.myWins).toBe(1);
    expect(report.theirWins).toBe(0);
    expect(report.eloDelta).toBe(warElo);
    expect(guilds.get(ga.id)!.elo).toBe(eloA0 + warElo); // winner up
    expect(guilds.get(gb.id)!.elo).toBe(eloB0 - warElo); // loser down
    expect(report.reward).toBe(warReward.gold);
    expect(accounts.get("a1")!.gold).toBe(goldA0 + warReward.gold); // winning member paid
    // Gold is the one currency a war pays: the report has no second reward.
    expect(report).not.toHaveProperty("gemReward");
    expect(warReward).toEqual({ gold: warReward.gold });
    expect(guilds.get(ga.id)!.lastWarAt).toBe(NOW); // cooldown anchored
  });

  it("losing the war moves Elo the other way and pays nothing", () => {
    const { svc, add, accounts, guilds, strengthen } = warSetup();
    add("a1", "A1");
    add("b1", "B1");
    strengthen("a1", 1); // attacker much weaker → deterministic loss
    strengthen("b1", 60);
    const ga = svc.create({ accountId: "a1", name: "Weak", tag: "WK" });
    const gb = svc.create({ accountId: "b1", name: "Strong", tag: "ST" });
    const goldA0 = accounts.get("a1")!.gold;
    const { warElo } = DEFAULT_CONFIG.guild;

    const report = svc.declareWar({ accountId: "a1", targetGuildId: gb.id });

    expect(report.outcome).toBe("lose");
    expect(report.eloDelta).toBe(-warElo);
    expect(report.reward).toBe(0);
    expect(guilds.get(ga.id)!.elo).toBe(DEFAULT_CONFIG.guild.startElo - warElo);
    expect(guilds.get(gb.id)!.elo).toBe(DEFAULT_CONFIG.guild.startElo + warElo);
    expect(accounts.get("a1")!.gold).toBe(goldA0); // loser unpaid
  });

  it("enforces the per-guild cooldown after a war", () => {
    const { svc, add, strengthen } = warSetup();
    add("a1", "A1");
    add("b1", "B1");
    strengthen("a1", 60);
    strengthen("b1", 1);
    svc.create({ accountId: "a1", name: "Attackers", tag: "ATK" });
    const gb = svc.create({ accountId: "b1", name: "Defenders", tag: "DEF" });
    svc.declareWar({ accountId: "a1", targetGuildId: gb.id });
    // same fixed clock → still inside the cooldown window
    expectCode(() => svc.declareWar({ accountId: "a1", targetGuildId: gb.id }), "WAR_COOLDOWN");
  });

  it("guards: not in a guild, not the leader, self, unknown target", () => {
    const { svc, add } = warSetup();
    add("a1", "A1");
    add("a2", "A2");
    add("b1", "B1");
    add("lonely", "Lonely");
    const ga = svc.create({ accountId: "a1", name: "Attackers", tag: "ATK" });
    svc.join({ accountId: "a2", guildId: ga.id }); // a2 is a member, not leader
    const gb = svc.create({ accountId: "b1", name: "Defenders", tag: "DEF" });

    expectCode(() => svc.declareWar({ accountId: "lonely", targetGuildId: gb.id }), "NOT_IN_GUILD");
    expectCode(() => svc.declareWar({ accountId: "a2", targetGuildId: gb.id }), "GUILD_NO_RIGHT");
    expectCode(() => svc.declareWar({ accountId: "a1", targetGuildId: ga.id }), "WAR_SELF");
    expectCode(() => svc.declareWar({ accountId: "a1", targetGuildId: "guild-nope" }), "GUILD_NOT_FOUND");
  });
});

describe("the social gate on founding (AccountConfig.minRunsForSocial)", () => {
  // Founding is gated; JOINING is not. A guild's own members decide who gets
  // in, and being invited on day one is normal play — so the two are pinned
  // separately, and the join() case exists to catch the gate spreading.
  function base() {
    const accounts = new InMemoryAccountRepository();
    const guilds = new InMemoryGuildStore();
    const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds, clock: fixedClock(NOW), config: DEFAULT_CONFIG });
    const put = (id: string, runs: number) => {
      const a = createAccount(id, NOW, DEFAULT_CONFIG, referenceTeam(), id);
      a.runCounter = runs;
      a.gold = 10_000; // founding costs gold; this block is about the run gate
      accounts.save(a);
    };
    return { accounts, svc, put };
  }

  it("refuses to found a guild from an account that has never finished a run", () => {
    const { svc, put } = base();
    put("fresh", 0);
    expectCode(() => svc.create({ accountId: "fresh", name: "Sybils", tag: "SYB" }), "SOCIAL_LOCKED");
  });

  it("allows founding once a run is on the account", () => {
    const { svc, put } = base();
    put("played", DEFAULT_CONFIG.account.minRunsForSocial);
    expect(svc.create({ accountId: "played", name: "Real", tag: "REAL" }).name).toBe("Real");
  });

  // joining now has the same gate
  // as founding. It used to be open, so a flood of fresh guests could fill any
  // guild - 19 of them locked a guild shut for good.
  it("gates joining the same way - an account that has never finished a run cannot join", () => {
    const { svc, put, accounts } = base();
    put("founder", 1);
    put("fresh", 0);
    const g = svc.create({ accountId: "founder", name: "Open", tag: "OPEN" });
    let code: string | undefined;
    try {
      svc.join({ accountId: "fresh", guildId: g.id });
    } catch (err) {
      code = (err as RunError).code;
    }
    expect(code).toBe("SOCIAL_LOCKED");
    expect(accounts.get("fresh")!.guildId).toBeUndefined();
    put("played", 1);
    expect(svc.join({ accountId: "played", guildId: g.id }).memberCount).toBe(2);
  });
});

describe("guild war cannot be farmed", () => {
  const HOUR = 60 * 60 * 1000;
  const { warReward, warCooldownMs } = DEFAULT_CONFIG.guild;

  function farmSetup() {
    const base = setup();
    const strengthen = (id: string, level: number) => {
      const a = base.accounts.get(id)!;
      for (const h of a.heroes) h.level = level;
      a.activeTeam = a.heroes.map((h) => h.instanceId);
      a.guildDefenseTeam = a.heroes.map((h) => h.instanceId);
      base.accounts.save(a);
    };
    const gold = (id: string) => base.accounts.get(id)!.gold;
    return { ...base, strengthen, gold };
  }

  it("the numbers: founding 2000 gold, 6 h between declarations, 6 h on the target, 6 h per account reward", () => {
    expect(DEFAULT_CONFIG.guild.createCostGold).toBe(2000);
    expect(warCooldownMs).toBe(6 * HOUR);
    expect(DEFAULT_CONFIG.guild.targetCooldownMs).toBe(6 * HOUR);
    expect(DEFAULT_CONFIG.guild.warRewardCooldownMs).toBe(6 * HOUR);
  });

  it("founding costs 2000 gold, and is refused without it", () => {
    const { svc, add, accounts, gold } = farmSetup();
    add("rich", "Rich");
    add("poor", "Poor");
    const p = accounts.get("poor")!;
    p.gold = 1999;
    accounts.save(p);
    svc.create({ accountId: "rich", name: "Paid", tag: "PD" });
    expect(gold("rich")).toBe(10_000 - 2000);
    expectCode(() => svc.create({ accountId: "poor", name: "Broke", tag: "BR" }), "NOT_ENOUGH_GOLD");
    expect(gold("poor")).toBe(1999);
  });

  it("found, declare, disband, found again: the victim guild is not paid twice within 6 h", () => {
    const { svc, add, strengthen, clock, gold } = farmSetup();
    add("s1", "Strong");
    add("t1", "Throwaway");
    strengthen("s1", 60);
    strengthen("t1", 1);
    const gs = svc.create({ accountId: "s1", name: "Strong", tag: "STR" });

    svc.create({ accountId: "t1", name: "Throw1", tag: "T1" });
    expect(svc.declareWar({ accountId: "t1", targetGuildId: gs.id }).outcome).toBe("lose");
    const afterFirst = gold("s1");
    svc.leave({ accountId: "t1" }); // last member: the guild is disbanded

    clock.advance(60_000);
    svc.create({ accountId: "t1", name: "Throw2", tag: "T2" }); // a fresh guild, no war cooldown of its own
    expectCode(() => svc.declareWar({ accountId: "t1", targetGuildId: gs.id }), "WAR_TARGET_COOLDOWN");
    expect(gold("s1")).toBe(afterFirst);

    clock.advance(6 * HOUR);
    svc.declareWar({ accountId: "t1", targetGuildId: gs.id });
    expect(gold("s1"), "after 6 h the next war pays again").toBe(afterFirst + warReward.gold);
  });

  it("a guild attacked once cannot be attacked by ANOTHER guild within 6 h", () => {
    const { svc, add, clock } = farmSetup();
    for (const id of ["a", "b", "c"]) add(id, id.toUpperCase());
    svc.create({ accountId: "a", name: "Alpha", tag: "AA" });
    const gb = svc.create({ accountId: "b", name: "Bravo", tag: "BB" });
    svc.create({ accountId: "c", name: "Charlie", tag: "CC" });
    svc.declareWar({ accountId: "a", targetGuildId: gb.id });
    clock.advance(6 * HOUR - 1);
    expectCode(() => svc.declareWar({ accountId: "c", targetGuildId: gb.id }), "WAR_TARGET_COOLDOWN");
    clock.advance(1);
    expect(() => svc.declareWar({ accountId: "c", targetGuildId: gb.id })).not.toThrow();
  });

  it("a guild declares again only after 6 h", () => {
    const { svc, add, clock } = farmSetup();
    for (const id of ["a", "b", "c"]) add(id, id.toUpperCase());
    svc.create({ accountId: "a", name: "Alpha", tag: "AA" });
    const gb = svc.create({ accountId: "b", name: "Bravo", tag: "BB" });
    const gc = svc.create({ accountId: "c", name: "Charlie", tag: "CC" });
    svc.declareWar({ accountId: "a", targetGuildId: gb.id });
    clock.advance(6 * HOUR - 1);
    expectCode(() => svc.declareWar({ accountId: "a", targetGuildId: gc.id }), "WAR_COOLDOWN");
    clock.advance(1);
    expect(() => svc.declareWar({ accountId: "a", targetGuildId: gc.id })).not.toThrow();
  });

  // Until 2026-10-18 the second war was fought and paid 0; since then
  // the leader carries the war cooldown into the new guild and it is not fought
  // at all (guild-war-cooldown-person.test.ts).
  it("a leader who founds a new guild right after a paid war: refused, and 0 is paid", () => {
    const { svc, add, strengthen, clock, gold } = farmSetup();
    for (const id of ["lead", "x", "y"]) add(id, id.toUpperCase());
    strengthen("lead", 60);
    for (const id of ["x", "y"]) strengthen(id, 1);
    svc.create({ accountId: "lead", name: "First", tag: "F1" });
    const gx = svc.create({ accountId: "x", name: "Xray", tag: "XX" });
    const gy = svc.create({ accountId: "y", name: "Yankee", tag: "YY" });
    expect(svc.declareWar({ accountId: "lead", targetGuildId: gx.id }).reward).toBe(warReward.gold);
    svc.leave({ accountId: "lead" });
    clock.advance(60_000);
    svc.create({ accountId: "lead", name: "Second", tag: "F2" });
    const before = gold("lead");
    expectCode(() => svc.declareWar({ accountId: "lead", targetGuildId: gy.id }), "WAR_COOLDOWN");
    expect(gold("lead")).toBe(before);
  });

  it("a player who hops to another guild gets no reward until their own 6 h have passed", () => {
    const { svc, add, strengthen, clock, gold, accounts } = farmSetup();
    for (const id of ["hop", "w1", "w2", "x", "y", "z"]) add(id, id.toUpperCase());
    for (const id of ["hop", "w1", "w2"]) strengthen(id, 60);
    for (const id of ["x", "y", "z"]) strengthen(id, 1);
    const g1 = svc.create({ accountId: "w1", name: "Winners1", tag: "W1" });
    svc.join({ accountId: "hop", guildId: g1.id });
    const gx = svc.create({ accountId: "x", name: "Xray", tag: "XX" });
    const gy = svc.create({ accountId: "y", name: "Yankee", tag: "YY" });
    const gz = svc.create({ accountId: "z", name: "Zulu", tag: "ZZ" });

    svc.declareWar({ accountId: "w1", targetGuildId: gx.id }); // hop is paid here
    const hopPaid = gold("hop");

    svc.leave({ accountId: "hop" });
    clock.advance(60_000);
    const g2 = svc.create({ accountId: "w2", name: "Winners2", tag: "W2" });
    svc.join({ accountId: "hop", guildId: g2.id });
    const w2Before = gold("w2");
    const report = svc.declareWar({ accountId: "w2", targetGuildId: gy.id });
    expect(report.outcome).toBe("win");
    expect(gold("w2"), "a member whose cooldown is clear is paid").toBe(w2Before + warReward.gold);
    expect(gold("hop"), "the hopper is not").toBe(hopPaid);

    clock.advance(6 * HOUR);
    svc.declareWar({ accountId: "w2", targetGuildId: gz.id });
    expect(gold("hop"), "paid again once 6 h have passed since the last reward").toBe(hopPaid + warReward.gold);
  });
});

// every member's team was built inside the war loop, and
// buildPlayerTeam throws for an empty team - so one member without heroes (a
// fresh guest can join any guild) made every war with that guild fail. A guild
// could make itself immune to wars, or be locked out of them by a stranger.
describe("a member without a team cannot stop a war", () => {
  function emptySetup() {
    const base = setup();
    const strengthen = (id: string, level: number) => {
      const a = base.accounts.get(id)!;
      for (const h of a.heroes) h.level = level;
      a.activeTeam = a.heroes.map((h) => h.instanceId);
      a.guildDefenseTeam = a.heroes.map((h) => h.instanceId);
      base.accounts.save(a);
    };
    const emptyHanded = (id: string) => {
      const a = base.accounts.get(id)!;
      a.heroes = [];
      a.activeTeam = [];
      a.guildDefenseTeam = [];
      base.accounts.save(a);
    };
    return { ...base, strengthen, emptyHanded };
  }

  it("a defender without heroes forfeits their round, and the war is fought", () => {
    const { svc, add, strengthen, emptyHanded } = emptySetup();
    for (const id of ["a1", "b1", "guest"]) add(id, id.toUpperCase());
    strengthen("a1", 10);
    strengthen("b1", 10);
    svc.create({ accountId: "a1", name: "Attackers", tag: "ATK" });
    const gb = svc.create({ accountId: "b1", name: "Defenders", tag: "DEF" });
    svc.join({ accountId: "guest", guildId: gb.id });
    emptyHanded("guest");

    const report = svc.declareWar({ accountId: "a1", targetGuildId: gb.id });
    expect(report.battles).toHaveLength(2);
    const guestRound = report.battles.find((b) => b.defender === "GUEST")!;
    expect(guestRound.outcome).toBe("win"); // the attacker takes it
  });

  it("an attacker without heroes forfeits their round the other way", () => {
    const { svc, add, strengthen, emptyHanded } = emptySetup();
    for (const id of ["a1", "guest", "b1"]) add(id, id.toUpperCase());
    strengthen("a1", 10);
    strengthen("b1", 10);
    const ga = svc.create({ accountId: "a1", name: "Attackers", tag: "ATK" });
    svc.join({ accountId: "guest", guildId: ga.id });
    emptyHanded("guest");
    const gb = svc.create({ accountId: "b1", name: "Defenders", tag: "DEF" });

    const report = svc.declareWar({ accountId: "a1", targetGuildId: gb.id });
    const guestRound = report.battles.find((b) => b.attacker === "GUEST")!;
    expect(guestRound.outcome).toBe("lose");
  });
});

// The guild war and the offline Arena each have their own defense team. Each
// test makes the two lists disagree so only one of them can produce the
// outcome: one list is a strong level-60 team, the other names a hero the
// account does not own (that member forfeits). A war that read the Arena's
// `defenseTeam` would flip both outcomes.
describe("the war fields the GUILD defense team, never the Arena one", () => {
  function splitSetup(defender: { guild: "strong" | "unowned"; arena: "strong" | "unowned" }) {
    const base = setup();
    for (const id of ["a1", "b1"]) base.add(id, id.toUpperCase());
    const a = base.accounts.get("a1")!;
    for (const h of a.heroes) h.level = 1;
    a.activeTeam = a.heroes.map((h) => h.instanceId);
    a.guildDefenseTeam = a.heroes.map((h) => h.instanceId);
    base.accounts.save(a);
    const b = base.accounts.get("b1")!;
    for (const h of b.heroes) h.level = 60;
    const strong = b.heroes.map((h) => h.instanceId);
    b.activeTeam = strong;
    b.guildDefenseTeam = defender.guild === "strong" ? strong : ["not-owned-hero"];
    b.defenseTeam = defender.arena === "strong" ? strong : ["not-owned-hero"];
    base.accounts.save(b);
    base.svc.create({ accountId: "a1", name: "Attackers", tag: "ATK" });
    const gb = base.svc.create({ accountId: "b1", name: "Defenders", tag: "DEF" });
    return base.svc.declareWar({ accountId: "a1", targetGuildId: gb.id });
  }

  it("a strong Arena team does not defend a guild whose guild team is unusable", () => {
    const report = splitSetup({ guild: "unowned", arena: "strong" });
    expect(report.battles).toEqual([{ attacker: "A1", defender: "B1", outcome: "win" }]);
  });

  it("a strong guild team defends even when the Arena team is unusable", () => {
    const report = splitSetup({ guild: "strong", arena: "unowned" });
    expect(report.battles).toEqual([{ attacker: "A1", defender: "B1", outcome: "lose" }]);
  });
});

// a leader could not remove anyone. With open joining, a
// guild filled by strangers stayed filled.
describe("a leader can kick a member, and the kick cannot be sidestepped", () => {
  const HOUR = 60 * 60 * 1000;
  const codeOf = (fn: () => unknown) => {
    try {
      fn();
      return "ok";
    } catch (err) {
      return (err as RunError).code;
    }
  };

  function kickSetup() {
    const base = setup();
    for (const id of ["lead", "m1", "m2", "outsider"]) base.add(id, id.toUpperCase());
    const g = base.svc.create({ accountId: "lead", name: "Home", tag: "HOME" });
    base.svc.join({ accountId: "m1", guildId: g.id });
    base.svc.join({ accountId: "m2", guildId: g.id });
    return { ...base, g };
  }

  it("the leader kicks a member: out of the roster, guild cleared on the account", () => {
    const { svc, accounts, guilds, g } = kickSetup();
    svc.kick({ accountId: "lead", memberId: "m1" });
    expect(guilds.get(g.id)!.memberIds).not.toContain("m1");
    expect(accounts.get("m1")!.guildId).toBeUndefined();
  });

  it("only the leader, never themselves, and only a member of their own guild", () => {
    const { svc, g, guilds } = kickSetup();
    expect(codeOf(() => svc.kick({ accountId: "m1", memberId: "m2" }))).toBe("GUILD_NO_RIGHT");
    expect(codeOf(() => svc.kick({ accountId: "lead", memberId: "lead" }))).toBe("GUILD_KICK_SELF");
    expect(codeOf(() => svc.kick({ accountId: "lead", memberId: "outsider" }))).toBe("GUILD_NOT_MEMBER");
    expect(codeOf(() => svc.kick({ accountId: "outsider", memberId: "m1" }))).toBe("NOT_IN_GUILD");
    expect(guilds.get(g.id)!.memberIds).toHaveLength(3);
  });

  it("a kicked player cannot walk straight back in for 24 h, then can", () => {
    const { svc, clock, g } = kickSetup();
    svc.kick({ accountId: "lead", memberId: "m1" });
    clock.advance(24 * HOUR - 1);
    expect(codeOf(() => svc.join({ accountId: "m1", guildId: g.id }))).toBe("GUILD_KICKED");
    clock.advance(1);
    expect(codeOf(() => svc.join({ accountId: "m1", guildId: g.id }))).toBe("ok");
  });

  it("a kick does not reset the member's war reward cooldown", () => {
    const { svc, add, accounts, clock } = kickSetup();
    const strengthen = (id: string, level: number) => {
      const a = accounts.get(id)!;
      for (const h of a.heroes) h.level = level;
      a.activeTeam = a.heroes.map((h) => h.instanceId);
      a.guildDefenseTeam = a.heroes.map((h) => h.instanceId);
      accounts.save(a);
    };
    for (const id of ["lead", "m1", "m2"]) strengthen(id, 60);
    for (const id of ["x", "w2", "y"]) add(id, id.toUpperCase());
    strengthen("x", 1);
    strengthen("y", 1);
    strengthen("w2", 60);
    const gx = svc.create({ accountId: "x", name: "Xray", tag: "XX" });
    const gy = svc.create({ accountId: "y", name: "Yankee", tag: "YY" });
    svc.declareWar({ accountId: "lead", targetGuildId: gx.id }); // m1 is paid here
    const paid = accounts.get("m1")!.gold;

    svc.kick({ accountId: "lead", memberId: "m1" });
    clock.advance(60_000);
    const g2 = svc.create({ accountId: "w2", name: "Second", tag: "SEC" });
    svc.join({ accountId: "m1", guildId: g2.id });
    expect(svc.declareWar({ accountId: "w2", targetGuildId: gy.id }).outcome).toBe("win");
    expect(accounts.get("m1")!.gold, "still inside the 6 h reward cooldown").toBe(paid);
  });
});
