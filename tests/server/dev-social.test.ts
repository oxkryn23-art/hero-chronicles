/**
 * The dev social fixtures (src/server/dev-social.ts): test data for the
 * caller's own account, made through the real services. What each test pins
 * is something the developer will press: the requests are in HIS inbox, his
 * guild has someone to kick and someone to let in, and the code pays once.
 */
import { describe, it, expect } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";
import { GuildService } from "../../src/game/guild";
import { FriendService } from "../../src/game/friend";
import { DmService, DmStore } from "../../src/game/dm";
import { ChatStore } from "../../src/game/chat";
import { RedeemService, RedeemCodeStore } from "../../src/game/redeem";
import { InMemoryAccountRepository, InMemoryBanStore, InMemoryGuildStore } from "../../src/game/repository";
import { NotificationStore } from "../../src/game/notify";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { seedSocialFixtures, TEST_REDEEM_CODE, TEST_REDEEM_REWARD } from "../../src/server/dev-social";

const NOW = 1_000_000;

function setup() {
  const accounts = new InMemoryAccountRepository();
  const clock = { now: () => NOW };
  const notify = new NotificationStore(50);
  const config = DEFAULT_CONFIG;
  const guilds = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds: new InMemoryGuildStore(), clock, config, notify });
  const friends = new FriendService({ presence: NO_PRESENCE, accounts, clock, config, notify });
  const dm = new DmService({
    accounts, bans: new InMemoryBanStore(), store: new DmStore(config.dm.maxPerConversation),
    chatMutes: new ChatStore(config.chat.max), clock, config,
  });
  const redeem = new RedeemService({ accounts, store: new RedeemCodeStore(), clock, config });
  const seedBot = (id: string, name: string, level: number) => {
    const a = createAccount(id, NOW, config, referenceTeam(), name);
    a.kind = "bot";
    a.nameSet = true;
    a.playerLevel = level;
    a.runCounter = level;
    a.gold = config.guild.createCostGold;
    accounts.save(a);
  };
  const add = (id: string) => {
    const a = createAccount(id, NOW, config, [], "Developer");
    a.runCounter = config.account.minRunsForSocial;
    a.gold = config.guild.createCostGold;
    accounts.save(a);
  };
  const run = (id: string) => seedSocialFixtures({ accounts, guilds, friends, dm, redeem, seedBot }, id);
  return { accounts, guilds, friends, dm, redeem, notify, add, run };
}

describe("dev social fixtures", () => {
  it("puts three friend requests in the CALLER's inbox, from fake players", () => {
    const s = setup();
    s.add("op");
    const r = s.run("op");
    expect(r.friendRequests).toEqual(["Isolde", "Wrenna", "Kestrel"]);
    const view = s.friends.list("op");
    expect(view.incoming.map((f) => f.name).sort()).toEqual(["Isolde", "Kestrel", "Wrenna"]);
    expect(view.incoming.every((f) => f.id.startsWith("bot:fx-"))).toBe(true);
  });

  it("gives the caller two friends who have written, unread, to switch between", () => {
    const s = setup();
    s.add("op");
    const r = s.run("op");
    expect(r.messages).toEqual(["Elowen wrote to you", "Torvald wrote to you"]);
    const view = s.dm.list("op");
    expect(view.conversations.map((c) => c.name).sort()).toEqual(["Elowen", "Torvald"]);
    expect(view.unread).toBe(2);
    // The real reply works: they are friends, not just rows. Answering reads
    // that conversation; the other one stays unread.
    s.dm.send("op", view.conversations[0]!.id, "hi back");
    expect(s.dm.list("op").unread).toBe(1);
  });

  it("gives a guild leader members to kick and requests to answer", () => {
    const s = setup();
    s.add("op");
    s.guilds.create({ accountId: "op", name: "Testers", tag: "TEST" });
    s.guilds.setJoinPolicy({ accountId: "op", policy: "request" });
    s.run("op");
    const mine = s.guilds.mine("op")!;
    expect(mine.members.map((m) => m.name)).toEqual(expect.arrayContaining(["Aldric", "Yseult"]));
    expect((mine.joinRequests ?? []).map((r) => r.name).sort()).toEqual(["Baldric", "Faelan", "Thessaly"]);
  });

  it("a leader gets an invitation out to cancel, and a guildless player to invite", () => {
    const s = setup();
    s.add("op");
    s.guilds.create({ accountId: "op", name: "Testers", tag: "TEST" });
    s.run("op");
    expect((s.guilds.mine("op")!.invites ?? []).map((r) => r.name)).toEqual(["Wrenna"]);
    s.guilds.invite({ accountId: "op", name: "Rowan" }); // the real INVITE works
    expect((s.guilds.mine("op")!.invites ?? []).map((r) => r.name)).toEqual(["Wrenna", "Rowan"]);
  });

  it("invites a player with no guild into two test guilds, one of them request-only", () => {
    const s = setup();
    s.add("op");
    s.run("op");
    expect(s.guilds.myInvites("op").map((i) => i.guildName).sort()).toEqual(["Ember Phoenix", "Night Ravens"]);
    const ravens = s.guilds.myInvites("op").find((i) => i.guildName === "Night Ravens")!;
    expect(ravens.joinPolicy).toBe("request");
    s.guilds.acceptInvite({ accountId: "op", guildId: ravens.guildId }); // the real ACCEPT works
    expect(s.guilds.mine("op")!.name).toBe("Night Ravens");
  });

  it("the test guilds exist, and the open one can be joined", () => {
    const s = setup();
    s.add("op");
    s.run("op");
    const names = s.guilds.list().map((g) => g.name);
    expect(names).toEqual(expect.arrayContaining(["Silver Lions", "Night Ravens", "Ember Phoenix"]));
    const lions = s.guilds.list().find((g) => g.name === "Silver Lions")!;
    expect(lions.joinPolicy).toBe("open");
    s.guilds.join({ accountId: "op", guildId: lions.id }); // the real JOIN works
    expect(s.guilds.mine("op")!.name).toBe("Silver Lions");
  });

  it("is a code that pays once per account", () => {
    const s = setup();
    s.add("op");
    s.run("op");
    const before = s.accounts.get("op")!.gold;
    expect(s.redeem.redeem({ accountId: "op", code: TEST_REDEEM_CODE.toLowerCase() }).reward).toEqual(TEST_REDEEM_REWARD);
    expect(s.accounts.get("op")!.gold).toBe(before + TEST_REDEEM_REWARD.gold);
    expect(() => s.redeem.redeem({ accountId: "op", code: TEST_REDEEM_CODE })).toThrow();
  });

  it("run twice, adds nothing twice and throws nothing", () => {
    const s = setup();
    s.add("op");
    s.run("op");
    const guildCount = s.guilds.list().length;
    const again = s.run("op");
    expect(s.guilds.list().length).toBe(guildCount);
    expect(s.friends.list("op").incoming).toHaveLength(3);
    expect(s.guilds.myInvites("op")).toHaveLength(2);
    expect(again.friendRequests).toEqual([]);
    expect(again.messages).toEqual([]);
    expect(s.dm.list("op").unread).toBe(2);
    expect(again.skipped.length).toBeGreaterThan(0); // said, not thrown
  });
});
