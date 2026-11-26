/**
 * Where the alert badge stands (alerts.ts): each source on its own, the
 * Event's seen mark, and when an open window asks for its list again
 * (the developer, 2026-11-09).
 */
import { get } from "svelte/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eventNews, eventSeenHere, listIsStale, markEventSeen, menuAlerts, resetAlertsForTest } from "./alerts";
import type { AccountView } from "./api";

afterEach(() => resetAlertsForTest());

type Badges = NonNullable<AccountView["badges"]>;
const acct = (badges: Partial<Badges> = {}, freeRollReady = false) =>
  ({ badges: { quests: 0, friends: 0, guild: 0, event: null, ...badges }, freeRollReady }) as Pick<AccountView, "badges" | "freeRollReady">;
const on = (a: ReturnType<typeof acct>, seen: string | null = null) =>
  Object.entries(menuAlerts(a, seen)).filter(([, v]) => v).map(([k]) => k);

describe("the menu's alert badges", () => {
  it("light nothing when nothing waits", () => {
    expect(on(acct())).toEqual([]);
    expect(on(null as never)).toEqual([]);
    // an old server's answer, with no badges at all
    expect(on({ freeRollReady: false } as never)).toEqual([]);
  });

  it("light each entry from its own source, and only that entry", () => {
    expect(on(acct({ quests: 1 }))).toEqual(["quests"]);
    expect(on(acct({ friends: 3 }))).toEqual(["friends"]);
    expect(on(acct({ guild: 1 }))).toEqual(["guild"]);
    expect(on(acct({ event: "t1:running" }))).toEqual(["event"]);
    expect(on(acct({}, true))).toEqual(["summon"]);
    expect(on(acct({ quests: 2, friends: 1, guild: 7, event: "t1:upcoming" }, true))).toEqual(["quests", "guild", "friends", "event", "summon"]);
  });
});

describe("the Event's news", () => {
  it("is the server's unseen key, until this client has sent that key", () => {
    expect(eventNews(acct({ event: "t1:upcoming" }), null)).toBe("t1:upcoming");
    expect(eventNews(acct({ event: "t1:upcoming" }), "t1:upcoming")).toBeNull();
    // the start is news again although the announcement was seen here
    expect(eventNews(acct({ event: "t1:running" }), "t1:upcoming")).toBe("t1:running");
    expect(eventNews(acct({ event: null }), null)).toBeNull();
  });

  it("goes at once when the window opens, and the server is told the key", async () => {
    const send = vi.fn(() => Promise.resolve());
    markEventSeen("t1:running", send);
    expect(send).toHaveBeenCalledWith("t1:running");
    expect(get(eventSeenHere)).toBe("t1:running");
    // the poll that left before the press still says the old news: hidden all the same
    expect(menuAlerts(acct({ event: "t1:running" }), get(eventSeenHere)).event).toBe(false);
  });

  it("comes back if the server never heard of it", async () => {
    let fail!: (e: Error) => void;
    markEventSeen("t1:running", () => new Promise((_, no) => (fail = no)));
    expect(get(eventSeenHere)).toBe("t1:running");
    fail(new Error("offline"));
    await Promise.resolve();
    await Promise.resolve();
    expect(get(eventSeenHere)).toBeNull();
  });
});

describe("an open window's list", () => {
  it("is asked for again when the server's count moved and the list disagrees", () => {
    expect(listIsStale(0, 1, 0)).toBe(true); // a friend request arrived
    expect(listIsStale(1, 0, 1)).toBe(true); // another officer answered the request
  });

  it("is left alone while the count stands, after the window's own claim, or before a first count", () => {
    expect(listIsStale(1, 1, 0)).toBe(false); // nothing moved: no request every 4 s
    expect(listIsStale(2, 1, 1)).toBe(false); // the window claimed and reloaded itself
    expect(listIsStale(undefined, 1, 0)).toBe(false); // the first poll after the open
    expect(listIsStale(1, undefined, 0)).toBe(false);
    expect(listIsStale(0, 1, null)).toBe(false); // nothing in hand yet: the open will load it
  });
});
