/**
 * The pre-battle sprite prefetch. The behaviour that matters here is the
 * FAILURE behaviour: this runs on the one screen a player cannot leave, so a
 * hung/404/offline asset must degrade to "start the fight anyway", never to a
 * stuck loading screen. Everything below is about proving that boundary.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { idleSheetUrls, prefetchSprites, unitsFromState, PREFETCH_TIMEOUT_MS, MIN_LOADING_MS } from "./spritePreload";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
});

/** A fetch that resolves after `ms` with an ok, blob-bearing response. */
function slowFetch(ms: number) {
  return vi.fn(
    () =>
      new Promise((r) =>
        setTimeout(() => r({ ok: true, blob: () => Promise.resolve(new Blob(["x"])) } as unknown as Response), ms),
      ),
  );
}
const instantFetch = () =>
  vi.fn(() => Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(["x"])) } as unknown as Response));

describe("idleSheetUrls", () => {
  // mesna, not a monster: monsters have a front view only, and an ally monster
  // is now drawn (and prefetched) from the front — see defaultViewFor.
  it("resolves an ally to the back view and an enemy to the front view", () => {
    const [ally] = idleSheetUrls([{ char: "mesna", side: "ally" }]);
    const [enemy] = idleSheetUrls([{ char: "mesna", side: "enemy" }]);
    expect(ally).toContain("_back_idle");
    expect(enemy).toContain("_front_idle");
    expect(ally).not.toBe(enemy);
  });

  it("a front-only monster on the player's side is prefetched from the front, the sheet that exists", () => {
    expect(idleSheetUrls([{ char: "skeleton", side: "ally" }])[0]).toContain("skeleton_front_idle");
  });

  it("uses the diagonal views for a 4-directional character", () => {
    expect(idleSheetUrls([{ char: "flena", side: "ally" }])[0]).toContain("_ne_idle");
    expect(idleSheetUrls([{ char: "flena", side: "enemy" }])[0]).toContain("_se_idle");
  });

  it("de-duplicates the same char+side appearing twice (a dungeon fielding two of one monster)", () => {
    const urls = idleSheetUrls([
      { char: "skeleton", side: "enemy" },
      { char: "skeleton", side: "enemy" },
    ]);
    expect(urls).toHaveLength(1);
  });

  it("counts the same char on BOTH sides as two sheets (a mirror match needs both views)", () => {
    expect(
      idleSheetUrls([
        { char: "mesna", side: "ally" },
        { char: "mesna", side: "enemy" },
      ]),
    ).toHaveLength(2);
  });

  it("silently skips a char with no spritesheet at all", () => {
    expect(idleSheetUrls([{ char: "definitely-not-a-hero", side: "enemy" }])).toEqual([]);
  });
});

describe("prefetchSprites", () => {
  it("resolves immediately, with no fetch at all, for an empty list", async () => {
    const f = instantFetch();
    globalThis.fetch = f as unknown as typeof fetch;
    await expect(prefetchSprites([], { timeoutMs: 1000 })).resolves.toEqual({ total: 0, loaded: 0, timedOut: false });
    expect(f).not.toHaveBeenCalled();
  });

  it("reports every sheet loaded when all fetches succeed", async () => {
    globalThis.fetch = instantFetch() as unknown as typeof fetch;
    const seen: Array<[number, number]> = [];
    const res = await prefetchSprites(["/a.png", "/b.png"], { timeoutMs: 1000, onProgress: (d, t) => seen.push([d, t]) });
    expect(res).toEqual({ total: 2, loaded: 2, timedOut: false });
    expect(seen[0]).toEqual([0, 2]); // announces the total before anything lands
    expect(seen.at(-1)).toEqual([2, 2]);
  });

  // THE point of the timeout: an asset that never arrives must not hold the
  // player on the loading screen. It gives up waiting and says so.
  it("gives up waiting on a slow asset and reports timedOut", async () => {
    globalThis.fetch = slowFetch(5_000) as unknown as typeof fetch;
    const t0 = Date.now();
    const res = await prefetchSprites(["/slow.png"], { timeoutMs: 60 });
    expect(res.timedOut).toBe(true);
    expect(res.loaded).toBe(0);
    expect(Date.now() - t0).toBeLessThan(1_000); // nowhere near the 5s fetch
  });

  it("waits at most the timeout even with many slow assets (they run in parallel, not in series)", async () => {
    globalThis.fetch = slowFetch(5_000) as unknown as typeof fetch;
    const t0 = Date.now();
    await prefetchSprites(["/a.png", "/b.png", "/c.png", "/d.png"], { timeoutMs: 60 });
    expect(Date.now() - t0).toBeLessThan(1_000);
  });

  it("never rejects when a fetch throws outright (offline)", async () => {
    globalThis.fetch = vi.fn(() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    await expect(prefetchSprites(["/a.png"], { timeoutMs: 500 })).resolves.toMatchObject({ total: 1, loaded: 0 });
  });

  it("counts a 404 as not-loaded and still resolves cleanly", async () => {
    globalThis.fetch = vi.fn(() => Promise.resolve({ ok: false } as unknown as Response)) as unknown as typeof fetch;
    await expect(prefetchSprites(["/missing.png"], { timeoutMs: 500 })).resolves.toEqual({
      total: 1,
      loaded: 0,
      timedOut: false,
    });
  });

  it("still reports the sheets that DID arrive when one of them times out", async () => {
    let call = 0;
    globalThis.fetch = vi.fn(() => {
      const ok = { ok: true, blob: () => Promise.resolve(new Blob(["x"])) } as unknown as Response;
      return call++ === 0 ? Promise.resolve(ok) : new Promise<Response>(() => {}); // second never settles
    }) as unknown as typeof fetch;
    const res = await prefetchSprites(["/fast.png", "/never.png"], { timeoutMs: 60 });
    expect(res).toMatchObject({ total: 2, loaded: 1, timedOut: true });
  });

  it("stops reporting progress once it has given up (no bar movement behind a live fight)", async () => {
    globalThis.fetch = slowFetch(120) as unknown as typeof fetch;
    const seen: number[] = [];
    await prefetchSprites(["/a.png"], { timeoutMs: 30, onProgress: (d) => seen.push(d) });
    const afterGiveUp = seen.length;
    await new Promise((r) => setTimeout(r, 200)); // the fetch lands in here
    expect(seen.length).toBe(afterGiveUp);
  });
});

describe("unitsFromState", () => {
  const awaiting = (allies: string[], enemies: string[]) =>
    ({
      status: "awaiting",
      turn: 1,
      actorId: "a",
      availableSkills: [],
      allies: allies.map((name, i) => ({ id: `a${i}`, name })),
      enemies: enemies.map((name, i) => ({ id: `e${i}`, name })),
      wave: 1,
      lastWave: true,
      log: [],
    }) as never;

  it("maps unit display names to heroIds and tags each side", () => {
    expect(unitsFromState(awaiting(["Lena"], ["Skeleton"]))).toEqual([
      { char: "lena", side: "ally" },
      { char: "skeleton", side: "enemy" },
    ]);
  });

  it("drops a name that resolves to no spritesheet rather than guessing", () => {
    expect(unitsFromState(awaiting(["Nobody"], ["Skeleton"]))).toEqual([{ char: "skeleton", side: "enemy" }]);
  });

  it("returns nothing for a finished state (no roster to prefetch) or a missing one", () => {
    expect(unitsFromState({ status: "finished", result: {} } as never)).toEqual([]);
    expect(unitsFromState(null)).toEqual([]);
  });
});

describe("timing constants", () => {
  // A ranked match runs a real server-side turn timer while this screen is up,
  // so it must never be the most patient of the three.
  it("waits least in ranked, most in PvE", () => {
    expect(PREFETCH_TIMEOUT_MS.ranked).toBeLessThan(PREFETCH_TIMEOUT_MS.casual);
    expect(PREFETCH_TIMEOUT_MS.casual).toBeLessThan(PREFETCH_TIMEOUT_MS.pve);
  });

  it("keeps the anti-flash floor short enough to stay under its own timeout", () => {
    expect(MIN_LOADING_MS.casual).toBeLessThan(PREFETCH_TIMEOUT_MS.casual);
    expect(MIN_LOADING_MS.ranked).toBeLessThan(PREFETCH_TIMEOUT_MS.ranked);
  });
});
