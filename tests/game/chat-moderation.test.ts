/**
 * Moderating chat: deleting a message, and getting from a message to its
 * author.
 *
 * The only lever before this was muting the author — which leaves what they
 * said on every player's screen. And nothing displayed the author's account
 * id, so a report about something said in chat could not be turned into an
 * account to act on at all.
 */
import { describe, expect, it } from "vitest";
import { ChatService, ChatStore, VILLAGE_CHANNEL } from "../../src/game/chat";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";

function setup() {
  const accounts = new InMemoryAccountRepository();
  const bans = new InMemoryBanStore();
  const store = new ChatStore(50);
  let now = 1_700_000_000_000;
  const clock = { now: () => now };
  for (const [id, name] of [["guest:1", "Griefer"], ["guest:2", "Someone"]] as const) {
    const a = createAccount(id, now, DEFAULT_CONFIG, undefined, name);
    a.runCounter = 1; // past the social gate — see AccountConfig.minRunsForSocial
    accounts.save(a);
  }
  const chat = new ChatService({ accounts, bans, store, clock, config: DEFAULT_CONFIG });
  // The rate limiter is per-account and real, so post as different people or
  // walk the clock — otherwise the fixture fails on the second message.
  const post = (id: string, text: string, channel = VILLAGE_CHANNEL) => {
    now += DEFAULT_CONFIG.chat.minIntervalMs + 1;
    return chat.post(id, text, channel);
  };
  return { chat, store, post };
}

describe("deleting a message", () => {
  it("removes it from the channel everyone reads", () => {
    const { chat, post } = setup();
    const keep = post("guest:2", "hello");
    const bad = post("guest:1", "something vile");
    expect(chat.list(VILLAGE_CHANNEL)).toHaveLength(2);

    const removed = chat.remove(bad.id)!;
    expect(removed.channel).toBe(VILLAGE_CHANNEL);
    expect(chat.list(VILLAGE_CHANNEL).map((m) => m.id)).toEqual([keep.id]);
  });

  it("returns what was deleted — the audit cannot recover it afterwards", () => {
    const { chat, post } = setup();
    const bad = post("guest:1", "something vile");
    const removed = chat.remove(bad.id)!;
    expect(removed.message.accountId).toBe("guest:1");
    expect(removed.message.name).toBe("Griefer");
    expect(removed.message.text).toBe("something vile");
  });

  it("finds a message in a guild channel without being told which one", () => {
    // An operator reading a report has the id, not the channel.
    const { chat, post } = setup();
    const inGuild = post("guest:1", "in a guild", "guild:g-1");
    expect(chat.remove(inGuild.id)!.channel).toBe("guild:g-1");
    expect(chat.list("guild:g-1")).toHaveLength(0);
  });

  it("is null for an unknown id, and deletes nothing", () => {
    const { chat, post } = setup();
    post("guest:1", "hello");
    expect(chat.remove("c-999")).toBeNull();
    expect(chat.list(VILLAGE_CHANNEL)).toHaveLength(1);
  });

  it("does not silence the author — that is still a separate action", () => {
    const { chat, post } = setup();
    const bad = post("guest:1", "something vile");
    chat.remove(bad.id);
    // Deleting is not muting; the CLI says so where the operator can act on it.
    expect(() => post("guest:1", "again")).not.toThrow();
  });
});

describe("getting from a message to an account", () => {
  it("lists every channel, newest first, with the author id", () => {
    const { chat, post } = setup();
    post("guest:2", "first");
    post("guest:1", "second");
    post("guest:1", "in a guild", "guild:g-1");

    const recent = chat.recent();
    expect(recent.map((m) => m.text)).toEqual(["in a guild", "second", "first"]);
    expect(recent.map((m) => m.accountId)).toEqual(["guest:1", "guest:1", "guest:2"]);
    expect(recent.map((m) => m.channel)).toEqual(["guild:g-1", VILLAGE_CHANNEL, VILLAGE_CHANNEL]);
  });

  it("honours the limit — newest kept, not oldest", () => {
    const { chat, post } = setup();
    for (let i = 0; i < 10; i++) post("guest:1", `m${i}`);
    const recent = chat.recent(3);
    expect(recent.map((m) => m.text)).toEqual(["m9", "m8", "m7"]);
  });
});
