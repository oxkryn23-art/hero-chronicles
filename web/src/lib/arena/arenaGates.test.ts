/**
 * The Arena's gates (arenaGates.ts): what each says and when it is locked,
 * from the account, the queue and the event's view - the same facts the
 * server checks, read in its order (a team first, then the energy).
 */
import { describe, expect, it } from "vitest";
import type { TrialView } from "../api";
import { ARENA_ISLE, ARENA_PLAQUE, GATES, NO_TEAM, arenaMapCard, gateState, rankedQueued, type GateFacts } from "./arenaGates";
import { blockedReason } from "../social/trialEvent";
// @ts-expect-error -- plain JS, no declarations (as worldRegions.test.ts imports it)
import { PLAQUES, MAP_NATIVE_H } from "../world/worldRegions.js";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const account = { pvpRating: 1240, pvpWins: 38, pvpLosses: 21, energy: 40, activeTeam: ["h-a"], arena: { points: 1340 } };
const trial = (over: Partial<TrialView> = {}, me: Partial<TrialView["me"]> = {}): TrialView => ({
  phase: "running", name: "Champion's Trial", startsAt: NOW - DAY, endsAt: NOW + 2 * DAY + 14 * 3_600_000, serverNow: NOW,
  ladder: [], prizes: [], participation: { minMatches: 5, gold: 100 },
  points: { pvpWin: 30, agentWin: { apprentice: 10, veteran: 20, champion: 30 }, loss: 5, streakStep: 5, streakMax: 25 },
  agents: [],
  me: { rank: 14, points: 120, wins: 4, losses: 1, streak: 2, bestStreak: 3, matches: 5, rewardedToday: 3, dailyLimit: 12, excluded: false, final: null, ...me },
  ...over,
});
const facts = (over: Partial<GateFacts> = {}): GateFacts => ({
  account, queue: null, energyCost: 6, trial: trial(), now: NOW, pvpOpen: true, ...over,
});

describe("the gates", () => {
  it("stand where the island's plaque is named - the map's own table, not a copy that drifted", () => {
    expect(ARENA_PLAQUE.cx).toBe(PLAQUES.arena.cx);
    expect(ARENA_PLAQUE.cy).toBe(PLAQUES.arena.cy);
    expect(ARENA_PLAQUE.fontFrac).toBe(PLAQUES.arena.fontPx / MAP_NATIVE_H);
    expect(new Set(GATES.map((g) => g.id)).size).toBe(5);
  });

  it("stand in an even ring round the colosseum - no side left empty where the sixth gate was", () => {
    const mid = ARENA_ISLE.focusX;
    const left = GATES.filter((g) => g.x < mid - 0.02);
    const right = GATES.filter((g) => g.x > mid + 0.02);
    // two either side, the royal gate in the middle
    expect(left.map((g) => g.id).sort()).toEqual(["board", "shop"]);
    expect(right.map((g) => g.id).sort()).toEqual(["casual", "trial"]);
    expect(GATES.filter((g) => Math.abs(g.x - mid) <= 0.02).map((g) => g.id)).toEqual(["ranked"]);
    // each side's gate mirrors the other's about the island's middle: same height, same distance out
    const pairs = [["board", "casual"], ["shop", "trial"]] as const;
    const at = (id: string) => GATES.find((g) => g.id === id)!;
    for (const [l, r] of pairs) {
      expect(Math.abs(at(l).y - at(r).y), `${l}/${r}`).toBeLessThan(0.005);
      expect(Math.abs((mid - at(l).x) - (at(r).x - mid)), `${l}/${r}`).toBeLessThan(0.006);
    }
    // nothing on the island's middle any more, and every gate on the island's land
    for (const g of GATES) {
      expect(Math.hypot(g.x - mid, g.y - ARENA_ISLE.focusY), g.id).toBeGreaterThan(0.05);
      expect(Math.abs(g.x - mid), g.id).toBeLessThan(ARENA_ISLE.w / 2);
      expect(Math.abs(g.y - ARENA_ISLE.focusY), g.id).toBeLessThan(ARENA_ISLE.h / 2);
    }
  });

  it("say how each mode stands without a press", () => {
    const f = facts();
    expect(gateState("ranked", f).status).toBe("Elo 1240 · 38 - 21");
    expect(gateState("casual", f).status).toBe("6 energy · Gold + XP");
    expect(gateState("shop", f).status).toBe("1,340 Arena Points");
    expect(gateState("trial", f).status).toBe("ends in 2d 14h · 9 left today");
    for (const g of GATES) expect(gateState(g.id, f).lock, g.id).toBeNull();
  });

  it("lock what needs a team, with the old notice's reason; the shop and the board stay open", () => {
    const f = facts({ account: { ...account, activeTeam: [] } });
    for (const id of ["ranked", "casual"] as const) expect(gateState(id, f).lock).toBe(NO_TEAM);
    expect(gateState("shop", f).lock).toBeNull();
    expect(gateState("board", f).lock).toBeNull();
  });

  it("lock Casual short of its energy - after the team, as the server asks", () => {
    expect(gateState("casual", facts({ account: { ...account, energy: 5 } })).lock).toMatch(/energy/);
    expect(gateState("casual", facts({ account: { ...account, energy: 6 } })).lock).toBeNull();
    expect(gateState("casual", facts({ account: { ...account, energy: 0, activeTeam: [] } })).lock).toBe(NO_TEAM);
  });

  it("show ranked's own search live, and never the event's search on Ranked", () => {
    const q = { status: "queued" as const, waitedMs: 14_200, range: 500 };
    expect(gateState("ranked", facts({ queue: q }))).toEqual({ status: "Searching... 14s", lock: null, live: true });
    const tq = { ...q, mode: "trial" as const };
    expect(rankedQueued(tq)).toBe(false);
    expect(gateState("ranked", facts({ queue: tq })).live).toBe(false);
    expect(gateState("trial", facts({ queue: tq })).live).toBe(true);
  });

  it("lock the Trial when no event runs, with the Event window's own reason", () => {
    for (const phase of ["none", "paused", "ended"] as const) {
      const v = trial({ phase });
      expect(gateState("trial", facts({ trial: v })).lock).toBe(blockedReason(v, true));
    }
    const up = gateState("trial", facts({ trial: trial({ phase: "upcoming", startsAt: NOW + 3 * DAY + 6 * 3_600_000 }) }));
    expect(up.status).toBe("starts in 3d 6h");
    expect(up.lock).toMatch(/starts in 3d 6h/);
    expect(gateState("trial", facts({ trial: trial({}, { excluded: true }) })).lock).toMatch(/not taking part/);
  });

  it("let the Trial through to the Event window when its view could not be read", () => {
    expect(gateState("trial", facts({ trial: null, trialFailed: true })).lock).toBeNull();
    expect(gateState("trial", facts({ trial: null, trialFailed: true, pvpOpen: false })).lock).toMatch(/tutorial/);
  });

  it("the world map's card names the Arena, and says why while it is shut", () => {
    expect(arenaMapCard(account, true, "x").line).toBe("Elo 1240 · 38 - 21");
    expect(arenaMapCard(account, false, "Opens later")).toMatchObject({ locked: true, line: "Opens later" });
  });
});

