/**
 * Chat polls send only what is new — and the whole point of these tests is the
 * cases where they must NOT.
 *
 * WHY IT EXISTS. `GET /api/chat` returned the whole 80-message buffer on every
 * poll, and the web client polls every 4s. Measured under load: 11,635 bytes a
 * poll, 873 KB/s across 300 players, for a channel that mostly does not change.
 *
 * WHAT MAKES IT SAFE, and what these tests hold down. A delta can say what
 * arrived; it cannot say what left, and it cannot say "you missed some". So the
 * server answers with the WHOLE buffer whenever it cannot prove the caller's
 * position is still covered, and the asymmetry is deliberate: a needless full
 * costs 11.6KB, a wrong delta means a player never sees a message at all.
 *
 * Every negative below is one of those proofs failing. They are the tests that
 * matter — the happy path is one line and would pass against an implementation
 * that simply always sent everything.
 */
import { describe, it, expect } from "vitest";
import { ChatStore, VILLAGE_CHANNEL } from "../../src/game/chat";

const MAX = 80;
const GUILD = "guild:g1";

/** Post `n` messages to a channel and hand back the store. */
function seeded(n: number, channel = VILLAGE_CHANNEL, store = new ChatStore(MAX)) {
  for (let i = 0; i < n; i++) store.add(channel, "a1", "Alice", `msg ${i}`, 1000 + i);
  return store;
}

/** What a client would hold after a full load: its cursor and revision. */
function caughtUp(store: ChatStore, channel = VILLAGE_CHANNEL) {
  const d = store.delta(channel, 0, -1);
  expect(d.full, "a client with no revision always starts from a full buffer").toBe(true);
  return { since: d.cursor, rev: d.rev, messages: d.messages };
}

describe("the ordinary case: only what is new", () => {
  it("nothing happened -> an EMPTY delta, not a full buffer", () => {
    // The entire saving lives in this one answer, so it is asserted on its own:
    // a correct-but-lazy implementation that always sent `full` would pass
    // every other test in this file.
    const store = seeded(80);
    const c = caughtUp(store);
    const d = store.delta(VILLAGE_CHANNEL, c.since, c.rev);
    expect(d.full).toBe(false);
    expect(d.messages).toEqual([]);
    expect(d.cursor).toBe(c.since);
  });

  it("one new message -> that message alone", () => {
    const store = seeded(80);
    const c = caughtUp(store);
    store.add(VILLAGE_CHANNEL, "a2", "Bob", "hello", 9999);

    const d = store.delta(VILLAGE_CHANNEL, c.since, c.rev);
    expect(d.full).toBe(false);
    expect(d.messages.map((m) => m.text)).toEqual(["hello"]);
    expect(d.cursor).toBeGreaterThan(c.since);
  });

  it("a client sitting on the oldest message still held gets the rest as a delta", () => {
    // The coverage rule from the safe side: `since` is one past a message that
    // is still in the window, which is the furthest back a delta can reach.
    const store = seeded(80);
    const oldest = Number(store.list(VILLAGE_CHANNEL)[0]!.id.slice(2));
    const d = store.delta(VILLAGE_CHANNEL, oldest + 1, 0);
    expect(d.full).toBe(false);
    expect(d.messages).toHaveLength(79);
  });

  it("a cursor that is not a boundary at all is not honoured", () => {
    // A number in the right range but pointing at nothing this channel holds.
    // Only the boundary test rejects it; a range check would wave it through.
    const store = seeded(80);
    const newest = Number(store.list(VILLAGE_CHANNEL)[79]!.id.slice(2));
    expect(store.delta(VILLAGE_CHANNEL, newest + 5, 0).full).toBe(true);
  });
});

describe("a cursor older than the buffer", () => {
  it("gets the whole buffer, because what fell off cannot be reconstructed", () => {
    const store = seeded(80);
    const c = caughtUp(store);
    // 40 more messages: the 40 oldest are evicted, and a client sitting at the
    // old cursor has no way to be told about the ones it never saw.
    for (let i = 0; i < 40; i++) store.add(VILLAGE_CHANNEL, "a2", "Bob", `later ${i}`, 5000 + i);

    const stale = store.delta(VILLAGE_CHANNEL, Number(c.messages[0]!.id.slice(2)), c.rev);
    expect(stale.full).toBe(true);
    expect(stale.messages).toHaveLength(80);
    // …and it really is the current window, not the old one.
    expect(stale.messages[stale.messages.length - 1]!.text).toBe("later 39");
  });

  it("a client that never polled at all gets everything, marked FULL", () => {
    // Marked full rather than handed over as a delta on purpose: a delta is an
    // instruction to append, and appending a whole window to a list that
    // already had something in it would double every message on the screen.
    const store = seeded(12);
    const d = store.delta(VILLAGE_CHANNEL, 0, 0);
    expect(d.full).toBe(true);
    expect(d.messages).toHaveLength(12);
  });
});

describe("a cursor AHEAD of the server — the world was reset", () => {
  it("resetAllAccounts puts the id counter back to 0, and that must not read as 'nothing new'", () => {
    // hydrate(undefined) is exactly what resetAllAccounts does to every store.
    // The id counter goes back to 0, so a client holding c-41 is asking about
    // messages that will never exist. Its cursor matches no boundary in the new
    // world, which is what stops it sitting there being told "nothing new"
    // for ever.
    const store = seeded(40);
    const c = caughtUp(store);
    expect(c.since).toBeGreaterThan(0);

    store.hydrate(undefined);
    const after = store.delta(VILLAGE_CHANNEL, c.since, c.rev);
    expect(after.full, "an ahead cursor must force a reload, not an empty delta").toBe(true);
    expect(after.messages).toEqual([]);
    expect(after.cursor).toBe(0);

    // And the client, having taken the full, is in step with the new world: the
    // next message reaches it. It arrives as a `full` of one, because a channel
    // that was empty has no boundary to resume from — which is the cheap end of
    // erring towards bytes.
    store.add(VILLAGE_CHANNEL, "a1", "Alice", "after the reset", 1);
    const next = store.delta(VILLAGE_CHANNEL, after.cursor, after.rev);
    expect(next.messages.map((m) => m.text)).toEqual(["after the reset"]);
    // …and from there it is deltas again.
    store.add(VILLAGE_CHANNEL, "a1", "Alice", "and another", 2);
    const then = store.delta(VILLAGE_CHANNEL, next.cursor, next.rev);
    expect(then.full).toBe(false);
    expect(then.messages.map((m) => m.text)).toEqual(["and another"]);
  });
});

describe("a deleted message reaches somebody who already had it", () => {
  it("the revision moves, so the next poll is a full buffer without it", () => {
    // The hard half of the problem: a delta carries what arrived, never what
    // left. Only the revision can say a message is gone.
    const store = seeded(10);
    const c = caughtUp(store);
    const victim = c.messages[4]!;
    expect(store.remove(victim.id)).not.toBeNull();

    const d = store.delta(VILLAGE_CHANNEL, c.since, c.rev);
    expect(d.full, "a removal must not be answerable with a delta").toBe(true);
    expect(d.messages.map((m) => m.id)).not.toContain(victim.id);
    expect(d.rev).not.toBe(c.rev);

    // Taking the full puts the client back on a delta footing.
    const after = store.delta(VILLAGE_CHANNEL, d.cursor, d.rev);
    expect(after.full).toBe(false);
    expect(after.messages).toEqual([]);
  });

  it("anonymising an author does the same, but only on channels they posted in", () => {
    const store = seeded(5);
    seeded(5, GUILD, store);
    const village = caughtUp(store);
    const guild = caughtUp(store, GUILD);
    store.add(VILLAGE_CHANNEL, "gone", "Departing", "bye", 4000);
    const withNewMessage = store.delta(VILLAGE_CHANNEL, village.since, village.rev);

    expect(store.anonymizeAuthor("gone")).toBe(1);

    expect(store.delta(VILLAGE_CHANNEL, withNewMessage.cursor, withNewMessage.rev).full).toBe(true);
    // The guild channel never held one of their messages, so nothing there is
    // stale and making it reload would be a full buffer for nothing.
    expect(store.delta(GUILD, guild.since, guild.rev).full).toBe(false);
  });

  it("a revision from another channel does not satisfy this one", () => {
    const store = seeded(5);
    seeded(5, GUILD, store);
    const guild = caughtUp(store, GUILD);
    store.remove(store.list(VILLAGE_CHANNEL)[0]!.id);
    // The village revision moved; the guild's did not, and the guild client
    // must still be served a delta.
    expect(store.delta(GUILD, guild.since, guild.rev).full).toBe(false);
  });

  it("a snapshot restore does not undo a deletion for a client holding the old revision", () => {
    // Revisions are persisted for this reason. If they reset on boot, a client
    // still holding rev 1 would match the restored 0 and go on displaying a
    // message the operator deleted.
    const store = seeded(6);
    const c = caughtUp(store);
    store.remove(c.messages[2]!.id);
    const afterRemoval = store.delta(VILLAGE_CHANNEL, c.since, c.rev);
    expect(afterRemoval.full).toBe(true);

    const restored = new ChatStore(MAX);
    restored.hydrate(store.serialize());
    expect(restored.revisionOf(VILLAGE_CHANNEL)).toBe(afterRemoval.rev);
    // A client that had NOT yet taken the full still gets one after the restart.
    expect(restored.delta(VILLAGE_CHANNEL, c.since, c.rev).full).toBe(true);
  });
});

describe("switching channels", () => {
  it("a channel this client has never read gives the whole buffer", () => {
    const store = seeded(10);
    seeded(7, GUILD, store);
    const first = store.delta(GUILD, 0, -1);
    expect(first.full).toBe(true);
    expect(first.messages).toHaveLength(7);
  });

  it("coming back to a known channel gives only what arrived meanwhile", () => {
    const store = seeded(10);
    seeded(7, GUILD, store);
    const guild = caughtUp(store, GUILD);

    // Away in the village for a while; the guild channel keeps moving.
    for (let i = 0; i < 3; i++) store.add(GUILD, "a2", "Bob", `while away ${i}`, 7000 + i);

    const back = store.delta(GUILD, guild.since, guild.rev);
    expect(back.full).toBe(false);
    expect(back.messages.map((m) => m.text)).toEqual(["while away 0", "while away 1", "while away 2"]);
  });

  it("a cursor from one channel does not read as coverage of another", () => {
    // The ids come from one store-wide counter, so a village cursor is a real
    // number in the guild channel's space too. It must still not be honoured
    // as "caught up" there.
    const store = seeded(10);
    const village = caughtUp(store);
    seeded(5, GUILD, store); // guild ids are all HIGHER than the village cursor
    const d = store.delta(GUILD, village.since, 0);
    expect(d.full, "the village cursor predates every guild message").toBe(true);
    expect(d.messages).toHaveLength(5);
  });
});

describe("a message is never skipped", () => {
  it("polling repeatedly delivers every message exactly once, in order", () => {
    // The property the whole design exists to keep. Posts and polls
    // interleaved, with a deletion and an eviction thrown in, and the client's
    // reconstructed view has to match the server's own list at the end.
    const store = new ChatStore(MAX);
    let seen: { since: number; rev: number; messages: { id: string; text: string }[] } = {
      since: 0,
      rev: -1,
      messages: [],
    };
    const poll = () => {
      const d = store.delta(VILLAGE_CHANNEL, seen.since, seen.rev);
      const merged = d.full
        ? d.messages.map((m) => ({ id: m.id, text: m.text }))
        : seen.messages.concat(d.messages.map((m) => ({ id: m.id, text: m.text })));
      seen = {
        since: d.cursor,
        rev: d.rev,
        messages: merged.length > MAX ? merged.slice(merged.length - MAX) : merged,
      };
    };

    let posted = 0;
    for (let round = 0; round < 60; round++) {
      const n = round % 4; // 0..3 messages between polls, including none
      for (let i = 0; i < n; i++) store.add(VILLAGE_CHANNEL, "a1", "Alice", `m${posted++}`, round);
      if (round === 20) store.remove(store.list(VILLAGE_CHANNEL)[0]!.id);
      poll();
    }

    expect(posted).toBeGreaterThan(MAX); // the buffer really did wrap
    expect(seen.messages.map((m) => m.id)).toEqual(store.list(VILLAGE_CHANNEL).map((m) => m.id));
    expect(seen.messages.map((m) => m.text)).toEqual(store.list(VILLAGE_CHANNEL).map((m) => m.text));
  });
});
