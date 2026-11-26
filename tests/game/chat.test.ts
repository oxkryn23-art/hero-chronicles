/**
 * Village chat: profanity is censored, posts are rate-limited, chat-muted or
 * banned accounts are rejected, and the message ring buffer round-trips.
 */

import { describe, it, expect } from "vitest";
import { ChatService, ChatStore, censor, VILLAGE_CHANNEL } from "../../src/game/chat";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { RunError } from "../../src/game/types";

const expectCode = (fn: () => unknown, code: string) => {
  try {
    fn();
  } catch (err) {
    expect((err as RunError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}`);
};

describe("censor", () => {
  it("masks whole-word profanity and leaves clean text", () => {
    expect(censor("you are a shit player")).toBe("you are a **** player");
    expect(censor("good game everyone")).toBe("good game everyone");
  });
});

describe("ChatService", () => {
  function setup() {
    const accounts = new InMemoryAccountRepository();
    const bans = new InMemoryBanStore();
    const store = new ChatStore(DEFAULT_CONFIG.chat.max);
    let t = 1_000_000;
    const svc = new ChatService({ accounts, bans, store, clock: { now: () => t }, config: DEFAULT_CONFIG });
    const alice = createAccount("a", 0, DEFAULT_CONFIG, undefined, "Alice");
    // Chat is gated on having played (AccountConfig.minRunsForSocial); these
    // tests are about censoring/rate-limiting, not about the gate.
    alice.runCounter = 1;
    accounts.save(alice);
    return { accounts, bans, store, svc, tick: (ms: number) => (t += ms) };
  }

  it("posts a censored message", () => {
    const { svc } = setup();
    const m = svc.post("a", "hello shit");
    expect(m.text).toBe("hello ****");
    expect(m.name).toBe("Alice");
    expect(svc.list()).toHaveLength(1);
  });

  it("rate-limits rapid posts", () => {
    const { svc, tick } = setup();
    svc.post("a", "one");
    expectCode(() => svc.post("a", "two"), "CHAT_RATE_LIMITED"); // too soon
    tick(DEFAULT_CONFIG.chat.minIntervalMs);
    expect(() => svc.post("a", "later")).not.toThrow();
  });

  it("rejects a chat-muted or banned account, and empty text", () => {
    const { svc, store, bans } = setup();
    expectCode(() => svc.post("a", "   "), "CHAT_EMPTY");
    store.mute("a", true);
    expectCode(() => svc.post("a", "hi"), "CHAT_BANNED");
    store.mute("a", false);
    bans.banAccount("a");
    expectCode(() => svc.post("a", "hi"), "CHAT_BANNED");
  });

  it("keeps the village and a guild channel separate", () => {
    const { svc, tick } = setup();
    svc.post("a", "hello village"); // default = village
    tick(DEFAULT_CONFIG.chat.minIntervalMs);
    svc.post("a", "guild only", "guild:g1");
    expect(svc.list().map((m) => m.text)).toEqual(["hello village"]);
    expect(svc.list("guild:g1").map((m) => m.text)).toEqual(["guild only"]);
  });
});

describe("ChatStore", () => {
  it("caps the buffer and round-trips through serialize/hydrate", () => {
    const store = new ChatStore(2);
    store.add(VILLAGE_CHANNEL, "a", "A", "one", 1);
    store.add(VILLAGE_CHANNEL, "a", "A", "two", 2);
    store.add(VILLAGE_CHANNEL, "a", "A", "three", 3);
    store.add("guild:g1", "a", "A", "guildmsg", 4);
    expect(store.list(VILLAGE_CHANNEL).map((m) => m.text)).toEqual(["two", "three"]); // "one" evicted

    const restored = new ChatStore(2);
    restored.hydrate(JSON.parse(JSON.stringify(store.serialize())));
    expect(restored.list(VILLAGE_CHANNEL).map((m) => m.text)).toEqual(["two", "three"]);
    expect(restored.list("guild:g1").map((m) => m.text)).toEqual(["guildmsg"]);
    expect(restored.isMuted("x")).toBe(false);
  });

  it("finds a message by id across channels, and leaves it there", () => {
    // `find` exists so a report about a chat message can be built from the
    // SERVER's copy of it — the author and the text both come from here, never
    // from the client. No channel argument on purpose: `seq` is store-wide, so
    // an id is unique across channels, and a reporter has the id but not the
    // channel it was said in.
    const store = new ChatStore(10);
    const village = store.add(VILLAGE_CHANNEL, "a", "A", "in the village", 1);
    const guild = store.add("guild:g1", "b", "B", "in the guild", 2);

    expect(store.find(village.id)).toEqual({ channel: VILLAGE_CHANNEL, message: village });
    expect(store.find(guild.id)).toEqual({ channel: "guild:g1", message: guild });
    expect(store.find("c-nope")).toBeNull();

    // The whole difference from `remove`: after finding it, it is still there
    // for everyone else. A report must not delete what it reports.
    expect(store.list(VILLAGE_CHANNEL)).toHaveLength(1);
    expect(store.list("guild:g1")).toHaveLength(1);
  });

  it("stops finding a message the buffer has evicted", () => {
    // Why a report SNAPSHOTS the text instead of storing the id: the buffer is
    // 80 messages per channel, so by review time this is the normal case.
    const store = new ChatStore(2);
    const first = store.add(VILLAGE_CHANNEL, "a", "A", "one", 1);
    store.add(VILLAGE_CHANNEL, "a", "A", "two", 2);
    store.add(VILLAGE_CHANNEL, "a", "A", "three", 3);
    expect(store.find(first.id)).toBeNull();
  });
});

describe("the social gate (AccountConfig.minRunsForSocial)", () => {
  // A time delay would be waited out by anything scripted; a completed dungeon
  // run is a cost that scales with the number of accounts. runCounter is bumped
  // only by a real run — never by summoning — so it cannot be farmed cheaply.
  function fresh() {
    const accounts = new InMemoryAccountRepository();
    const bans = new InMemoryBanStore();
    const store = new ChatStore(DEFAULT_CONFIG.chat.max);
    const svc = new ChatService({
      accounts,
      bans,
      store,
      clock: { now: () => 1_000_000 },
      config: DEFAULT_CONFIG,
    });
    accounts.save(createAccount("new", 0, DEFAULT_CONFIG, undefined, "Newbie"));
    return { accounts, bans, svc };
  }

  it("refuses a post from an account that has never finished a run", () => {
    const { svc } = fresh();
    try {
      svc.post("new", "hi");
      throw new Error("expected SOCIAL_LOCKED");
    } catch (e) {
      expect((e as RunError).code).toBe("SOCIAL_LOCKED");
      // The message has to say WHY, or it reads as a bug to the player.
      expect((e as RunError).message).toMatch(/dungeon run/);
    }
    expect(svc.list()).toHaveLength(0);
  });

  it("allows the post once a run is on the account", () => {
    const { accounts, svc } = fresh();
    const a = accounts.get("new")!;
    a.runCounter = DEFAULT_CONFIG.account.minRunsForSocial;
    accounts.save(a);
    expect(svc.post("new", "hi").text).toBe("hi");
  });

  it("is checked AFTER the ban — a banned account is told it is banned", () => {
    // Order matters for what the player sees: SOCIAL_LOCKED would be a
    // misleading reason to hand someone who is actually banned.
    const { bans, svc } = fresh();
    bans.banAccount("new");
    try {
      svc.post("new", "hi");
      throw new Error("expected CHAT_BANNED");
    } catch (e) {
      expect((e as RunError).code).toBe("CHAT_BANNED");
    }
  });
});
