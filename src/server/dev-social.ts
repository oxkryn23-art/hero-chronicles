/**
 * Social TEST DATA for the caller's own account - DEV_TOOLS only
 * (POST /api/dev/social-fixtures, the designer's ask of 2026-10-11: "send my
 * account test friend requests, a guild invitation, and a test redeem code").
 *
 * Everything goes through the real services, as a player's own actions would:
 * fake players (bots, `bot:fx-*`) send real friend requests, found real
 * guilds, join or ask to join the caller's guild; the code is a real
 * operator-defined redeem code. So what the caller then presses - ACCEPT,
 * DECLINE, JOIN, KICK, REDEEM - runs the same paths it does for anyone.
 *
 * The guild side depends on where the caller stands:
 *   - the caller LEADS a guild: two fake players are let into it (someone to
 *     kick), three ask to join (requests to accept or turn down) - asking
 *     needs a request-only guild, so on an open one all five simply join -
 *     the caller's guild invites Wrenna (an invitation to CANCEL), and Rowan
 *     is left guildless for the caller to invite by name;
 *   - the caller is in NO guild: the leaders of Night Ravens (request only)
 *     and Ember Phoenix invite them - real invitations to ACCEPT or DECLINE
 *     in the Guild window - and Silver Lions is open to JOIN;
 *   - the caller is a plain member somewhere: nothing guild-side happens (an
 *     invitation cannot be accepted from inside a guild), and the result says
 *     so: leave and run it again.
 *
 * Private messages: Elowen and Torvald become the caller's friends and each
 * writes once, so the chat panel's message tab has two conversations to
 * switch between, both unread.
 *
 * Idempotent: a second run adds only what is missing, and every step that the
 * services refuse (a request already sent, a full inbox) is reported, never
 * thrown. Nothing here is reachable without DEV_TOOLS (the route is mounted
 * only then), and the fake players are bots: off nothing, on the ladder like
 * the seeded four.
 */
import type { DmService } from "../game/dm";
import type { FriendService } from "../game/friend";
import type { GuildService } from "../game/guild";
import type { RedeemService } from "../game/redeem";
import type { AccountRepository } from "../game/repository";
import type { GuildJoinPolicy } from "../game/types";

export interface DevSocialDeps {
  accounts: AccountRepository;
  guilds: GuildService;
  friends: FriendService;
  dm: DmService;
  redeem: RedeemService;
  /** Creates a bot (world.ts's seedBot: a named, levelled, playable account). */
  seedBot: (id: string, name: string, level: number, rating: number) => void;
}

/** The fake players, by role. Names from the client's placeholder roster. */
const FAKES = {
  // friend requests to the caller
  isolde: { name: "Isolde", level: 11, rating: 230 },
  wrenna: { name: "Wrenna", level: 9, rating: 180 },
  kestrel: { name: "Kestrel", level: 14, rating: 290 },
  // the test guilds' own members
  brannor: { name: "Brannor", level: 21, rating: 410 },
  corwin: { name: "Corwin", level: 8, rating: 170 },
  draven: { name: "Draven", level: 18, rating: 350 },
  nyssa: { name: "Nyssa", level: 13, rating: 260 },
  sylvane: { name: "Sylvane", level: 16, rating: 330 },
  osric: { name: "Osric", level: 19, rating: 380 },
  merida: { name: "Merida", level: 10, rating: 200 },
  // for the caller's own guild
  aldric: { name: "Aldric", level: 12, rating: 240 },
  thessaly: { name: "Thessaly", level: 15, rating: 300 },
  faelan: { name: "Faelan", level: 7, rating: 150 },
  baldric: { name: "Baldric", level: 17, rating: 340 },
  yseult: { name: "Yseult", level: 6, rating: 140 },
  // in no guild: someone the caller can invite by name
  rowan: { name: "Rowan", level: 12, rating: 250 },
  // friends who have written to the caller
  elowen: { name: "Elowen", level: 14, rating: 280 },
  torvald: { name: "Torvald", level: 20, rating: 400 },
} as const;
type Fake = keyof typeof FAKES;
const fakeId = (k: Fake) => `bot:fx-${k}`;

/** The test guilds: an open one to join, a request-only one to ask. */
const TEST_GUILDS: { name: string; tag: string; leader: Fake; members: Fake[]; policy: GuildJoinPolicy }[] = [
  { name: "Silver Lions", tag: "LION", leader: "brannor", members: ["corwin"], policy: "open" },
  { name: "Night Ravens", tag: "RAVN", leader: "draven", members: ["nyssa"], policy: "request" },
  { name: "Ember Phoenix", tag: "EMBR", leader: "sylvane", members: ["osric", "merida"], policy: "open" },
];

/** Who writes to the caller, and what. One message each: a sender's own rate limit spaces them. */
const DM_FIXTURES: Array<[Fake, string]> = [
  ["elowen", "Hey! Want to run Nelychbo together later?"],
  ["torvald", "Thanks for the add. Good luck with your summons."],
];

export const TEST_REDEEM_CODE = "SOCIALTEST";
export const TEST_REDEEM_REWARD = { gold: 5000, scrolls: 5 } as const;

export interface DevSocialResult {
  accountId: string;
  friendRequests: string[];
  messages: string[];
  guild: string[];
  redeemCode: string;
  skipped: string[];
}

export function seedSocialFixtures(deps: DevSocialDeps, callerId: string): DevSocialResult {
  const { accounts, guilds, friends, dm, redeem, seedBot } = deps;
  const caller = accounts.get(callerId);
  if (!caller) throw new Error(`unknown account ${callerId}`);
  const skipped: string[] = [];
  const attempt = (what: string, run: () => void): boolean => {
    try {
      run();
      return true;
    } catch (e) {
      skipped.push(`${what}: ${(e as Error).message}`);
      return false;
    }
  };

  for (const k of Object.keys(FAKES) as Fake[]) {
    if (!accounts.get(fakeId(k))) seedBot(fakeId(k), FAKES[k].name, FAKES[k].level, FAKES[k].rating);
  }

  // Test guilds, each founded and filled by its own fake players.
  for (const g of TEST_GUILDS) {
    if (guilds.list().some((x) => x.name === g.name)) continue;
    const leaderId = fakeId(g.leader);
    if (!attempt(`found ${g.name}`, () => guilds.create({ accountId: leaderId, name: g.name, tag: g.tag }))) continue;
    const id = guilds.mine(leaderId)!.id;
    for (const m of g.members) attempt(`${FAKES[m].name} joins ${g.name}`, () => guilds.join({ accountId: fakeId(m), guildId: id }));
    if (g.policy !== "open") guilds.setJoinPolicy({ accountId: leaderId, policy: g.policy });
  }

  // Friend requests to the caller.
  const friendRequests: string[] = [];
  for (const k of ["isolde", "wrenna", "kestrel"] as const) {
    if (attempt(`${FAKES[k].name}'s friend request`, () => friends.sendRequest({ accountId: fakeId(k), toId: callerId }))) {
      friendRequests.push(FAKES[k].name);
    }
  }

  // Friends who have written to the caller.
  const messages: string[] = [];
  for (const [k, text] of DM_FIXTURES) {
    const id = fakeId(k);
    const name = FAKES[k].name;
    if (!accounts.get(callerId)?.friends.includes(id)) {
      const ok = attempt(`${name} becomes your friend`, () => {
        friends.sendRequest({ accountId: id, toId: callerId });
        friends.accept({ accountId: callerId, fromId: id });
      });
      if (!ok) continue;
    }
    if (dm.conversation(callerId, id, 0).messages.length > 0) continue;
    if (attempt(`${name}'s message`, () => dm.send(id, callerId, text))) messages.push(`${name} wrote to you`);
  }

  // The guild side - see this file's header.
  const guild: string[] = [];
  const mine = guilds.mine(callerId);
  if (mine && mine.leaderId === callerId) {
    const askers: Fake[] = ["thessaly", "faelan", "baldric"];
    const joiners: Fake[] = ["aldric", "yseult"];
    for (const k of joiners) {
      const id = fakeId(k);
      if (mine.members.some((m) => m.id === id)) continue;
      const ok = mine.joinPolicy === "open"
        ? attempt(`${FAKES[k].name} joins`, () => guilds.join({ accountId: id, guildId: mine.id }))
        : attempt(`${FAKES[k].name} is let in`, () => {
          guilds.requestJoin({ accountId: id, guildId: mine.id });
          guilds.acceptJoinRequest({ accountId: callerId, memberId: id });
        });
      if (ok) guild.push(`${FAKES[k].name} is a member of ${mine.name} (to kick)`);
    }
    for (const k of askers) {
      const id = fakeId(k);
      const ok = mine.joinPolicy === "open"
        ? attempt(`${FAKES[k].name} joins`, () => guilds.join({ accountId: id, guildId: mine.id }))
        : attempt(`${FAKES[k].name} asks to join`, () => { guilds.requestJoin({ accountId: id, guildId: mine.id }); });
      if (ok) guild.push(mine.joinPolicy === "open" ? `${FAKES[k].name} joined ${mine.name}` : `${FAKES[k].name} asked to join ${mine.name}`);
    }
    const sent = guilds.mine(callerId)?.invites ?? [];
    if (sent.some((r) => r.accountId === fakeId("wrenna"))
      || attempt("invite Wrenna", () => { guilds.invite({ accountId: callerId, name: FAKES.wrenna.name }); })) {
      guild.push(`${mine.name} invited Wrenna (CANCEL it in INVITES)`);
    }
    guild.push(`Rowan is in no guild - invite him by name in INVITES`);
  } else if (!mine) {
    const open = new Set(guilds.myInvites(callerId).map((i) => i.guildName));
    for (const leader of ["draven", "sylvane"] as const) {
      const from = TEST_GUILDS.find((g) => g.leader === leader)!;
      if (open.has(from.name)
        || attempt(`${from.name} invites you`, () => { guilds.invite({ accountId: fakeId(leader), name: caller.name }); })) {
        guild.push(`${from.name} invited you (ACCEPT or DECLINE in the Guild window)`);
      }
    }
    guild.push("Silver Lions is open - JOIN it from the Guild window");
  } else {
    skipped.push(`guild: you are a member of ${mine.name}, not its leader - leave it and run this again for invitations`);
  }

  if (!redeem.list().some((c) => c.code === TEST_REDEEM_CODE)) {
    redeem.addCode(TEST_REDEEM_CODE, { ...TEST_REDEEM_REWARD });
  }

  return { accountId: callerId, friendRequests, messages, guild, redeemCode: TEST_REDEEM_CODE, skipped };
}
