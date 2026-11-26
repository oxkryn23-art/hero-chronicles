/**
 * Chat spam (chat.ts): a cap per minute, the same message twice, and a
 * temporary mute that starts after enough refused posts and ends by itself.
 * The other side matters as much: a fast real conversation is never refused.
 */
import { describe, it, expect } from "vitest";
import { ChatService, ChatStore } from "../../src/game/chat";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { RunError } from "../../src/game/types";

const cfg = DEFAULT_CONFIG.chat;

function setup() {
  const accounts = new InMemoryAccountRepository();
  const store = new ChatStore(cfg.max);
  let t = 1_000_000;
  const muted: string[] = [];
  const svc = new ChatService({
    accounts, bans: new InMemoryBanStore(), store, clock: { now: () => t }, config: DEFAULT_CONFIG,
    onTempMute: (id) => muted.push(id),
  });
  for (const id of ["a", "b"]) {
    const acc = createAccount(id, 0, DEFAULT_CONFIG, undefined, id);
    acc.runCounter = 1;
    accounts.save(acc);
  }
  return { svc, store, muted, tick: (ms: number) => (t += ms) };
}

const codeOf = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (err) {
    return (err as RunError).code;
  }
};

describe("chat spam", () => {
  it("a lively conversation - a different message every 6 s for 10 minutes - is never refused", () => {
    const s = setup();
    for (let i = 0; i < 100; i++) {
      expect(codeOf(() => s.svc.post("a", `message number ${i}`)), `post ${i}`).toBeNull();
      s.tick(6_000);
    }
    expect(s.muted).toEqual([]);
  });

  it(`refuses the ${cfg.maxPerMinute + 1}th post inside a minute, even when spaced past the minimum interval`, () => {
    const s = setup();
    for (let i = 0; i < cfg.maxPerMinute; i++) {
      expect(codeOf(() => s.svc.post("a", `m${i}`))).toBeNull();
      s.tick(cfg.minIntervalMs);
    }
    expect(codeOf(() => s.svc.post("a", "one too many"))).toBe("CHAT_RATE_LIMITED");
    // Another account is not affected.
    expect(codeOf(() => s.svc.post("b", "hi"))).toBeNull();
  });

  it("refuses the same message twice within the window, ignoring case and spacing; later it is fine", () => {
    const s = setup();
    s.svc.post("a", "buy gold at example");
    s.tick(5_000);
    expect(codeOf(() => s.svc.post("a", "BUY  gold at   example"))).toBe("CHAT_REPEAT");
    s.tick(cfg.repeatWindowMs);
    expect(codeOf(() => s.svc.post("a", "buy gold at example"))).toBeNull();
  });

  it(`${cfg.strikesToMute} refused posts start a ${cfg.muteMs / 60_000}-minute mute that ends by itself, and tell the review once`, () => {
    const s = setup();
    s.svc.post("a", "spam");
    const codes: Array<string | null> = [];
    for (let i = 0; i < cfg.strikesToMute; i++) codes.push(codeOf(() => s.svc.post("a", "spam")));
    expect(codes.slice(0, -1).every((c) => c === "CHAT_RATE_LIMITED")).toBe(true);
    expect(codes.at(-1)).toBe("CHAT_MUTED");
    expect(s.muted).toEqual(["a"]);
    s.tick(cfg.muteMs - 1_000);
    expect(codeOf(() => s.svc.post("a", "can I talk"))).toBe("CHAT_MUTED");
    s.tick(2_000);
    expect(codeOf(() => s.svc.post("a", "can I talk"))).toBeNull();
    expect(s.muted).toEqual(["a"]);
  });

  it("a refused post is not stored", () => {
    const s = setup();
    s.svc.post("a", "first");
    codeOf(() => s.svc.post("a", "second, too fast"));
    expect(s.svc.list().map((m) => m.text)).toEqual(["first"]);
  });
});
