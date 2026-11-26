/**
 * Every request names this page's window (`x-tab`), and a refusal because
 * another window plays the fight (BATTLE_OTHER_TAB) reaches App's listener
 * even from a call whose caller swallows its error - the ranked poll does.
 * The id is made per page load and never stored (a duplicated tab copies
 * sessionStorage).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

async function apiWith(answer: (url: string, init: RequestInit) => Response) {
  const calls: Array<{ url: string; headers: Headers }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, headers: new Headers(init.headers) });
    return answer(url, init);
  }));
  vi.resetModules();
  const mod = await import("./api");
  return { mod, calls };
}

describe("x-tab", () => {
  it("rides on every request, the same id all through one page load", async () => {
    const { mod, calls } = await apiWith(() => new Response(JSON.stringify({ kind: null }), { status: 200 }));
    await mod.api.resume();
    await mod.api.rankedPoll().catch(() => null);
    expect(calls).toHaveLength(2);
    const ids = calls.map((c) => c.headers.get("x-tab"));
    expect(ids[0]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[0]).toBe(mod.TAB_ID);
    expect(sessionStorage.length + Object.keys(localStorage).filter((k) => localStorage.getItem(k) === mod.TAB_ID).length).toBe(0);
  });

  it("a new page load is a new window", async () => {
    const a = (await apiWith(() => new Response("{}", { status: 200 }))).mod.TAB_ID;
    const b = (await apiWith(() => new Response("{}", { status: 200 }))).mod.TAB_ID;
    expect(a).not.toBe(b);
  });
});

describe("BATTLE_OTHER_TAB", () => {
  it("tells the listener, with the server's words, and still fails the call", async () => {
    const { mod } = await apiWith(() => new Response(JSON.stringify({ error: "This fight is being played in another window.", code: "BATTLE_OTHER_TAB" }), { status: 409 }));
    const heard: string[] = [];
    mod.onBattleElsewhere((m) => heard.push(m));
    await expect(mod.api.rankedPoll()).rejects.toMatchObject({ code: "BATTLE_OTHER_TAB", status: 409 });
    expect(heard).toEqual(["This fight is being played in another window."]);
  });

  it("another refusal is not that", async () => {
    const { mod } = await apiWith(() => new Response(JSON.stringify({ error: "slow down", code: "RATE_LIMITED" }), { status: 429 }));
    const heard: string[] = [];
    mod.onBattleElsewhere((m) => heard.push(m));
    await expect(mod.api.rankedPoll()).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(heard).toEqual([]);
  });
});
