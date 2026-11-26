/**
 * Private messages between friends (src/game/dm.ts).
 *
 * Three things matter and each has its own block: ONLY friends reach each
 * other (and a stranger cannot tell a real id from a made-up one), the
 * anti-spam limits are the SENDER's and hold where they should, and what the
 * chat panel reads - unread counts, the conversation list, the delta poll -
 * says what really happened.
 */

import { describe, it, expect } from "vitest";
import { DmService, DmStore } from "../../src/game/dm";
import { ChatStore } from "../../src/game/chat";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { RunError, type GameConfig } from "../../src/game/types";

const START = 1_000_000;

function setup(config: GameConfig = DEFAULT_CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const bans = new InMemoryBanStore();
  const chat = new ChatStore(config.chat.max);
  const store = new DmStore(config.dm.maxPerConversation);
  let t = START;
  const svc = new DmService({ accounts, bans, store, chatMutes: chat, clock: { now: () => t }, config });
  const add = (id: string, name: string, runs = 1) => {
    const a = createAccount(id, START, config, undefined, name);
    a.runCounter = runs;
    accounts.save(a);
  };
  /** Friends on both lists, as FriendService.linkFriends leaves them. */
  const befriend = (x: string, y: string) => {
    for (const [a, b] of [[x, y], [y, x]] as const) {
      const acc = accounts.get(a)!;
      acc.friends.push(b);
      accounts.save(acc);
    }
  };
  const unfriend = (x: string, y: string) => {
    for (const [a, b] of [[x, y], [y, x]] as const) {
      const acc = accounts.get(a)!;
      acc.friends = acc.friends.filter((f) => f !== b);
      accounts.save(acc);
    }
  };
  add("a", "Alice");
  add("b", "Bob");
  add("c", "Cleo");
  befriend("a", "b");
  return { accounts, bans, chat, store, svc, add, befriend, unfriend, tick: (ms: number) => (t += ms) };
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(RunError);
    return (e as RunError).code;
  }
  return "NONE";
}

/** A gap that clears the per-message interval and nothing else. */
const GAP = DEFAULT_CONFIG.dm.minIntervalMs;

describe("only friends", () => {
  it("delivers between friends, censored, with the sender's name", () => {
    const { svc } = setup();
    const m = svc.send("a", "b", "  hello shit  ");
    expect(m).toMatchObject({ accountId: "a", name: "Alice", text: "hello ****" });
    expect(svc.conversation("b", "a", 0).messages.map((x) => x.text)).toEqual(["hello ****"]);
  });

  it("refuses a stranger and a made-up id with the SAME answer", () => {
    const { svc } = setup();
    // Cleo exists and is nobody's friend; "nobody" does not exist at all. If
    // the two answers differed, the route would be an account-id oracle.
    for (const to of ["c", "nobody"]) {
      expect(codeOf(() => svc.send("a", to, "hi")), to).toBe("NOT_FRIENDS");
      expect(codeOf(() => svc.conversation("a", to, 0)), to).toBe("NOT_FRIENDS");
      expect(codeOf(() => svc.read("a", to)), to).toBe("NOT_FRIENDS");
    }
  });

  it("needs the friendship on BOTH lists, not just the sender's", () => {
    const { svc, accounts, store } = setup();
    const c = accounts.get("a")!;
    c.friends.push("c"); // a one-sided row: Cleo never accepted
    accounts.save(c);
    expect(codeOf(() => svc.send("a", "c", "hi"))).toBe("NOT_FRIENDS");
    // Nor is a conversation listed across a one-sided row. Cleo once wrote,
    // while they were friends; Alice's row is all that is left of it.
    store.add("c", "a", "Cleo", "old news", START);
    expect(svc.list("a").conversations).toEqual([]);
  });

  it("closes the conversation for both on unfriending, and brings it back on re-friending", () => {
    const { svc, unfriend, befriend } = setup();
    svc.send("a", "b", "first");
    unfriend("a", "b");
    expect(codeOf(() => svc.send("b", "a", "still there?"))).toBe("NOT_FRIENDS");
    expect(codeOf(() => svc.conversation("a", "b", 0))).toBe("NOT_FRIENDS");
    expect(svc.list("a").conversations).toEqual([]);
    expect(svc.list("b").conversations).toEqual([]);
    befriend("a", "b");
    expect(svc.conversation("b", "a", 0).messages.map((m) => m.text)).toEqual(["first"]);
  });
});

describe("who may send at all", () => {
  it("a chat mute is a DM mute, and so is an account ban", () => {
    const { svc, chat, bans, tick } = setup();
    chat.mute("a", true);
    expect(codeOf(() => svc.send("a", "b", "hi"))).toBe("CHAT_BANNED");
    chat.mute("a", false);
    expect(codeOf(() => svc.send("a", "b", "hi"))).toBe("NONE");
    tick(GAP);
    bans.banAccount("a");
    expect(codeOf(() => svc.send("a", "b", "hi"))).toBe("CHAT_BANNED");
  });

  it("the social gate chat has: an account that never played cannot write", () => {
    const { svc, add, befriend } = setup();
    add("fresh", "Fresh", 0);
    befriend("fresh", "b");
    expect(codeOf(() => svc.send("fresh", "b", "hi"))).toBe("SOCIAL_LOCKED");
  });

  it("refuses empty and over-long text", () => {
    const { svc } = setup();
    expect(codeOf(() => svc.send("a", "b", "   "))).toBe("DM_EMPTY");
    expect(codeOf(() => svc.send("a", "b", "x".repeat(DEFAULT_CONFIG.dm.maxLen + 1)))).toBe("DM_TOO_LONG");
    expect(codeOf(() => svc.send("a", "b", "x".repeat(DEFAULT_CONFIG.dm.maxLen)))).toBe("NONE");
  });
});

describe("anti-spam, per sender", () => {
  it("spaces two messages by minIntervalMs", () => {
    const { svc, tick } = setup();
    svc.send("a", "b", "one");
    tick(GAP - 1);
    expect(codeOf(() => svc.send("a", "b", "two"))).toBe("DM_RATE_LIMITED");
    tick(1);
    expect(codeOf(() => svc.send("a", "b", "two"))).toBe("NONE");
  });

  it("caps a rolling minute across EVERY friend, not per conversation", () => {
    const { svc, befriend, tick } = setup();
    befriend("a", "c");
    const max = DEFAULT_CONFIG.dm.maxPerMinute;
    // Alternating keeps each conversation under maxUnanswered, so the only
    // limit that can fire is the minute.
    for (let i = 0; i < max; i++) {
      expect(codeOf(() => svc.send("a", i % 2 ? "b" : "c", `m${i}`)), `message ${i}`).toBe("NONE");
      tick(GAP);
    }
    expect(codeOf(() => svc.send("a", "b", "one too many"))).toBe("DM_RATE_LIMITED");
    tick(60_000 - GAP * max + GAP); // the first message leaves the window
    expect(codeOf(() => svc.send("a", "b", "room again"))).toBe("NONE");
  });

  it("stops a run of messages nobody answers, until they answer", () => {
    const { svc, tick } = setup();
    const max = DEFAULT_CONFIG.dm.maxUnanswered;
    for (let i = 0; i < max; i++) {
      svc.send("a", "b", `ping ${i}`);
      tick(60_000); // never the minute's limit
    }
    expect(codeOf(() => svc.send("a", "b", "hello??"))).toBe("DM_UNANSWERED");
    svc.send("b", "a", "sorry, here");
    expect(codeOf(() => svc.send("a", "b", "hello!"))).toBe("NONE");
  });

  it("one sender's limit never silences the other", () => {
    const { svc } = setup();
    svc.send("a", "b", "one");
    // Same moment: Alice is inside her interval, Bob has sent nothing.
    expect(codeOf(() => svc.send("b", "a", "reply"))).toBe("NONE");
  });
});

describe("what the chat panel reads", () => {
  it("counts unread per conversation, newest conversation first; reading clears it", () => {
    const { svc, befriend, tick } = setup();
    befriend("a", "c");
    svc.send("b", "a", "from bob 1");
    tick(GAP);
    svc.send("b", "a", "from bob 2");
    tick(GAP);
    svc.send("c", "a", "from cleo");
    const view = svc.list("a");
    expect(view.conversations.map((c) => [c.name, c.unread])).toEqual([["Cleo", 1], ["Bob", 2]]);
    expect(view.unread).toBe(3);
    svc.read("a", "b");
    expect(svc.list("a").conversations.map((c) => [c.name, c.unread])).toEqual([["Cleo", 1], ["Bob", 0]]);
    // The sender's own messages are never unread for them.
    expect(svc.list("b").unread).toBe(0);
  });

  it("answering reads the conversation", () => {
    const { svc, tick } = setup();
    svc.send("b", "a", "question");
    tick(GAP);
    svc.send("a", "b", "answer");
    expect(svc.list("a").unread).toBe(0);
    expect(svc.list("b").unread).toBe(1);
  });

  it("polls by cursor: only what is new, and the whole thing when the cursor is not provably covered", () => {
    const { svc, tick } = setup();
    expect(svc.conversation("a", "b", 0)).toEqual({ full: false, cursor: 0, messages: [] });
    svc.send("a", "b", "one");
    const first = svc.conversation("b", "a", 0);
    expect(first.full).toBe(true); // since 0 against a conversation that holds something
    tick(GAP);
    svc.send("b", "a", "two");
    const next = svc.conversation("a", "b", first.cursor);
    expect(next.full).toBe(false);
    expect(next.messages.map((m) => m.text)).toEqual(["two"]);
    // A cursor from nowhere (another conversation, a reset world) is answered in full.
    expect(svc.conversation("a", "b", 9_999).full).toBe(true);
  });

  it("keeps the newest maxPerConversation messages", () => {
    const config: GameConfig = { ...DEFAULT_CONFIG, dm: { ...DEFAULT_CONFIG.dm, maxPerConversation: 3 } };
    const { svc, tick } = setup(config);
    for (let i = 0; i < 5; i++) {
      svc.send(i % 2 ? "b" : "a", i % 2 ? "a" : "b", `m${i}`);
      tick(GAP);
    }
    expect(svc.conversation("a", "b", 0).messages.map((m) => m.text)).toEqual(["m2", "m3", "m4"]);
  });
});

describe("DmStore persistence and deletion", () => {
  it("round-trips: messages, read marks, the partner index and the id counter", () => {
    const { store } = setup();
    store.add("a", "b", "Alice", "hi", START);
    store.add("b", "a", "Bob", "hey", START + 1);
    store.add("c", "a", "Cleo", "yo", START + 2);
    const copy = new DmStore(DEFAULT_CONFIG.dm.maxPerConversation);
    copy.hydrate(JSON.parse(JSON.stringify(store.serialize())));
    expect(copy.messages("a", "b").map((m) => m.text)).toEqual(["hi", "hey"]);
    expect(copy.unread("a", "b")).toBe(1);
    expect(copy.unread("a", "c")).toBe(1);
    expect(copy.partnersOf("a").map((p) => p.other).sort()).toEqual(["b", "c"]);
    // Ids keep counting from where they were, never reused.
    expect(copy.add("a", "b", "Alice", "again", START + 3).id).toBe("d-3");
  });

  /**
   * The flush writes only stores that say they changed (TrackedStore), so a
   * mutation that forgets `touch()` is lost on the next restart - silently.
   */
  it("every change marks the store dirty: a message, a read mark, a deletion", () => {
    const { store } = setup();
    const changes: Array<[string, () => void]> = [
      ["add", () => store.add("b", "a", "Bob", "hi", START)],
      ["markRead", () => store.markRead("a", "b")],
      ["removeAccount", () => store.removeAccount("a")],
    ];
    for (const [what, change] of changes) {
      store.markClean();
      change();
      expect(store.isDirty(), what).toBe(true);
    }
    // And a read mark that changes nothing writes nothing.
    store.add("b", "c", "Bob", "hey", START);
    store.markRead("c", "b");
    store.markClean();
    store.markRead("c", "b");
    expect(store.isDirty()).toBe(false);
  });

  it("removeAccount deletes that account's conversations and no one else's", () => {
    const { store } = setup();
    store.add("a", "b", "Alice", "ab", START);
    store.add("a", "c", "Alice", "ac", START);
    store.add("b", "c", "Bob", "bc", START);
    expect(store.removeAccount("a")).toBe(2);
    expect(store.messages("a", "b")).toEqual([]);
    expect(store.partnersOf("b").map((p) => p.other)).toEqual(["c"]);
    expect(store.find("d-2")?.message.text).toBe("bc");
    expect(store.find("d-0")).toBeNull();
  });
});
