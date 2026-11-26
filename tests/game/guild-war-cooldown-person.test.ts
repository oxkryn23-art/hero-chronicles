/**
 * The war cooldown is the people's, not only the guild's. A guild's `lastWarAt` went with the guild, so a leader could
 * declare, disband, found a new guild and declare again at once.
 */
import { describe, it, expect } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";
import { GuildService } from "../../src/game/guild";
import { InMemoryAccountRepository, InMemoryGuildStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { RunError } from "../../src/game/types";

const NOW = 1_000_000;
const COOLDOWN = DEFAULT_CONFIG.guild.warCooldownMs;

function setup() {
  const accounts = new InMemoryAccountRepository();
  const guilds = new InMemoryGuildStore();
  const clock = fixedClock(NOW);
  const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds, clock, config: DEFAULT_CONFIG });
  const add = (...ids: string[]) => {
    for (const id of ids) {
      const a = createAccount(id, NOW, DEFAULT_CONFIG, referenceTeam(), id.toUpperCase());
      a.runCounter = 1;
      a.gold = 100_000;
      accounts.save(a);
    }
  };
  return { accounts, svc, add, clock };
}

function code(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    expect(err).toBeInstanceOf(RunError);
    return (err as RunError).code;
  }
}

describe("disbanding and founding again does not reset the war cooldown", () => {
  it("the leader: declare, disband, found anew, declare on ANOTHER guild - refused until the cooldown is over", () => {
    const { svc, add, clock } = setup();
    add("lead", "b", "c");
    svc.create({ accountId: "lead", name: "First", tag: "FI" });
    const gb = svc.create({ accountId: "b", name: "Bravo", tag: "BB" });
    const gc = svc.create({ accountId: "c", name: "Charlie", tag: "CC" });
    svc.declareWar({ accountId: "lead", targetGuildId: gb.id });

    svc.disband({ accountId: "lead" });
    clock.advance(60_000);
    svc.create({ accountId: "lead", name: "Second", tag: "SE" }); // no lastWarAt of its own
    expect(code(() => svc.declareWar({ accountId: "lead", targetGuildId: gc.id }))).toBe("WAR_COOLDOWN");

    clock.advance(COOLDOWN - 60_000 - 1);
    expect(code(() => svc.declareWar({ accountId: "lead", targetGuildId: gc.id }))).toBe("WAR_COOLDOWN");
    clock.advance(1);
    expect(code(() => svc.declareWar({ accountId: "lead", targetGuildId: gc.id }))).toBeNull();
  });

  it("a deputy declared: the leader carries it too, and so does the deputy in a guild of their own", () => {
    const { svc, add, clock } = setup();
    add("lead", "dep", "b", "c", "d");
    const g = svc.create({ accountId: "lead", name: "First", tag: "FI" });
    svc.join({ accountId: "dep", guildId: g.id });
    svc.setRole({ accountId: "lead", memberId: "dep", role: "deputy" });
    const gb = svc.create({ accountId: "b", name: "Bravo", tag: "BB" });
    const gc = svc.create({ accountId: "c", name: "Charlie", tag: "CC" });
    const gd = svc.create({ accountId: "d", name: "Delta", tag: "DD" });
    svc.declareWar({ accountId: "dep", targetGuildId: gb.id });

    svc.leave({ accountId: "dep" });
    svc.disband({ accountId: "lead" });
    clock.advance(60_000);
    svc.create({ accountId: "lead", name: "Second", tag: "SE" });
    svc.create({ accountId: "dep", name: "Third", tag: "TH" });
    expect(code(() => svc.declareWar({ accountId: "lead", targetGuildId: gc.id }))).toBe("WAR_COOLDOWN");
    expect(code(() => svc.declareWar({ accountId: "dep", targetGuildId: gd.id }))).toBe("WAR_COOLDOWN");
  });

  it("a member who neither declared nor led is not held back in a guild of their own", () => {
    const { svc, add, clock } = setup();
    add("lead", "mem", "b", "c");
    const g = svc.create({ accountId: "lead", name: "First", tag: "FI" });
    svc.join({ accountId: "mem", guildId: g.id });
    const gb = svc.create({ accountId: "b", name: "Bravo", tag: "BB" });
    const gc = svc.create({ accountId: "c", name: "Charlie", tag: "CC" });
    svc.declareWar({ accountId: "lead", targetGuildId: gb.id });
    svc.leave({ accountId: "mem" });
    clock.advance(60_000);
    svc.create({ accountId: "mem", name: "Own", tag: "OW" });
    expect(code(() => svc.declareWar({ accountId: "mem", targetGuildId: gc.id }))).toBeNull();
  });
});
