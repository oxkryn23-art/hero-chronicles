/**
 * What an account IS, replacing three sites that guessed from the shape of its
 * id.
 *
 * The old test was `id.startsWith("guest:")`, which records how an account was
 * CREATED, not what it is. The kind is now recorded on the account.
 */
import { describe, expect, it } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";
import {
  isRegisteredPlayer,
  kindOf,
  legacyKindFromId,
  onLadder,
} from "../../src/game/accountKind";
import { GuildService } from "../../src/game/guild";
import { LeaderboardService } from "../../src/game/leaderboard";
import { createAccount, DEFAULT_CONFIG, referenceTeam } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryGuildStore } from "../../src/game/repository";
import type { Account, AccountKind } from "../../src/game/types";

const NOW = 1_700_000_000_000;

function acct(id: string, opts: { kind?: AccountKind; name?: string } = {}): Account {
  const a = createAccount(id, NOW, DEFAULT_CONFIG, referenceTeam(), opts.name ?? id);
  a.runCounter = 1; // past the social gate — see AccountConfig.minRunsForSocial
  if (opts.kind) a.kind = opts.kind;
  return a;
}

describe("the questions the prefix used to answer", () => {
  it("the ladder: players and bots in, infra out", () => {
    expect(onLadder(acct("bot:aria", { kind: "bot" }))).toBe(true);
    expect(onLadder(acct("demo", { kind: "infra" }))).toBe(false);
    expect(onLadder(acct("dev", { kind: "infra" }))).toBe(false);
    expect(onLadder(acct("guest:1"))).toBe(true);
  });

  it("registered players: every human account", () => {
    expect(isRegisteredPlayer(acct("guest:1"))).toBe(true);
    expect(isRegisteredPlayer(acct("user:42"))).toBe(true);
    expect(isRegisteredPlayer(acct("bot:aria", { kind: "bot" }))).toBe(false);
    expect(isRegisteredPlayer(acct("demo", { kind: "infra" }))).toBe(false);
  });

  it("an account with no kind reads as a player", () => {
    const a = acct("guest:1");
    delete a.kind;
    expect(kindOf(a)).toBe("player");
  });
});

describe("the legacy migration", () => {
  it("classifies a pre-`kind` snapshot from its id — the last allowed use", () => {
    expect(legacyKindFromId("bot:aria")).toBe("bot");
    expect(legacyKindFromId("demo")).toBe("infra");
    expect(legacyKindFromId("dev")).toBe("infra");
    expect(legacyKindFromId("guest:abc")).toBe("player");
    expect(legacyKindFromId("user:abc")).toBe("player");
    expect(legacyKindFromId("user:42")).toBe("player");
  });

  it("backfills on hydrate, so the ladder does not break the other way", () => {
    const repo = new InMemoryAccountRepository();
    const legacy = [acct("bot:aria"), acct("demo"), acct("guest:1"), acct("user:9")].map(
      (a) => {
        const copy = { ...a } as Record<string, unknown>;
        delete copy.kind; // exactly what the 33 accounts on disk look like
        return copy;
      },
    );
    repo.hydrate(legacy);

    expect(repo.get("bot:aria")!.kind).toBe("bot");
    expect(repo.get("demo")!.kind).toBe("infra");
    expect(repo.get("guest:1")!.kind).toBe("player");
    expect(repo.get("user:9")!.kind).toBe("player");
  });

  it("a new account is a player without anyone saying so", () => {
    expect(createAccount("guest:new", NOW, DEFAULT_CONFIG, referenceTeam()).kind).toBe("player");
  });
});

describe("the ladder end to end", () => {
  it("shows players and bots, hides infra", () => {
    const accounts = new InMemoryAccountRepository();
    const guildStore = new InMemoryGuildStore();
    const add = (id: string, name: string, elo: number, kind?: AccountKind) => {
      const a = acct(id, { name, ...(kind ? { kind } : {}) });
      a.pvpRating = elo;
      accounts.save(a);
    };
    add("bot:aria", "Aria", 320, "bot");
    add("demo", "Player", 900, "infra"); // highest Elo, still hidden
    add("dev", "Dev", 800, "infra");
    add("guest:one", "One", 400);
    add("guest:two", "Two", 500);

    const lb = new LeaderboardService({ accounts, guilds: guildStore, config: DEFAULT_CONFIG });
    expect(lb.players("elo").map((r) => r.name)).toEqual(["Two", "One", "Aria"]);
  });
});

describe("guild war rewards", () => {
  function warSetup() {
    const accounts = new InMemoryAccountRepository();
    const guilds = new InMemoryGuildStore();
    const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false,
      accounts,
      guilds,
      clock: { now: () => NOW },
      config: DEFAULT_CONFIG,
    });
    const add = (id: string, heroLevel = 20) => {
      const a = acct(id);
      a.playerLevel = 20;
      for (const h of a.heroes) h.level = heroLevel;
      a.defenseTeam = [a.heroes[0]!.instanceId];
      a.gold = DEFAULT_CONFIG.guild.createCostGold; // founding costs gold
      accounts.save(a);
    };
    add("leader");
    add("member");
    add("enemy", 1); // a level-1 defense: the war is decided by levels, not by the seed
    const mine = svc.create({ accountId: "leader", name: "Mine", tag: "MIN" });
    svc.join({ accountId: "member", guildId: mine.id });
    const theirs = svc.create({ accountId: "enemy", name: "Theirs", tag: "THR" });
    return { accounts, svc, targetGuildId: theirs.id };
  }

  it("pays Gold to every member of the winning guild", () => {
    const { accounts, svc, targetGuildId } = warSetup();
    const before = (id: string) => accounts.get(id)!.gold;
    const leaderBefore = before("leader");
    const memberBefore = before("member");
    const enemyBefore = before("enemy");
    const report = svc.declareWar({ accountId: "leader", targetGuildId });
    // Asserted, not skipped: my guild's level-20 teams meet a level-1 defense
    // in every round, so the outcome does not hang on the seed.
    expect(report.outcome).toBe("win");

    const { gold } = DEFAULT_CONFIG.guild.warReward;
    expect(report.reward).toBe(gold);
    expect(accounts.get("leader")!.gold).toBe(leaderBefore + gold);
    expect(accounts.get("member")!.gold).toBe(memberBefore + gold);
    expect(accounts.get("enemy")!.gold).toBe(enemyBefore);
  });
});
