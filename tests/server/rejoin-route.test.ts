/**
 * Back into a running fight after a reload, on the REAL app (2026-11-10).
 *
 * A player in a ranked match pressed F5 and the game only said "you're
 * already in a ranked match": the page had forgotten the match, the server
 * had not, and nothing asked it. GET /api/resume asks; one window plays a
 * fight (tabClaims.ts) - the window that rejoins takes it, the other is sent
 * back with BATTLE_OTHER_TAB and moves nothing.
 *
 * The tab ids are this file's own, and every claim it asserts on is one only
 * the route that took it could have made: a window id the test never sent
 * anywhere else.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
let server: typeof import("../../src/server/index");
let world: typeof import("../../src/server/world");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "rejoin-route-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  server = await import("../../src/server/index");
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

const TAB_A = "tab-aaaaaaaa-1";
const TAB_B = "tab-bbbbbbbb-2";

function player(opts: { tutorialDone?: boolean } = {}): { id: string; token: string } {
  const { token, account } = world.auth.createGuest();
  const a = world.accountsRepo.get(account.id)!;
  a.runCounter = 5;
  a.tutorialDone = opts.tutorialDone ?? true;
  a.energy = 500;
  if (a.activeTeam.length === 0) {
    a.heroes.push({ instanceId: `${a.id}-h1`, heroId: "mesna", level: 10, xp: 0, unlockedSpells: 3 });
    a.activeTeam = [`${a.id}-h1`];
  }
  world.accountsRepo.save(a);
  return { id: a.id, token };
}

const headers = (token: string, tab?: string) => ({
  "x-session": token,
  "content-type": "application/json",
  ...(tab ? { "x-tab": tab } : {}),
});
const req = (token: string, path: string, init: { method?: string; tab?: string; body?: unknown } = {}) =>
  Promise.resolve(server.app.request(path, {
    method: init.method ?? "GET",
    headers: headers(token, init.tab),
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  }));

/** A PvE battle through the real route - no window id: the start names no fight, so it claims none. */
async function startPve(token: string): Promise<string> {
  const res = await req(token, "/api/battles", { method: "POST", body: { dungeonId: "nelychbo-1" } });
  if (!res.ok) throw new Error(`start failed: ${await res.text()}`);
  return ((await res.json()) as { battleId: string }).battleId;
}

type Resume = { kind: string | null; match?: { matchId: string; state: { status: string } }; battleId?: string; state?: { status: string } };

describe("GET /api/resume", () => {
  it("offers a casual match still being fought, as the server has it, and nothing once it has settled", async () => {
    const p = player();
    const before = world.accountsRepo.get(p.id)!.energy;
    const started = world.casualPvp.start(p.id, "easy");
    expect(world.accountsRepo.get(p.id)!.energy).toBeLessThan(before);

    const energyBefore = world.accountsRepo.get(p.id)!.energy;
    const res = await req(p.token, "/api/resume", { tab: TAB_A });
    expect(res.status).toBe(200);
    const r = (await res.json()) as Resume;
    expect(r.kind).toBe("casual");
    expect(r.match!.matchId).toBe(started.matchId);
    // The same board the server holds - nothing made up on the way.
    expect(r.match!.state).toEqual(world.casualPvp.state(started.matchId, p.id).state);
    expect(world.accountsRepo.get(p.id)!.energy, "a rejoin costs no energy").toBe(energyBefore);

    const quit = await req(p.token, `/api/pvp/casual/${started.matchId}/forfeit`, { method: "POST", tab: TAB_A });
    expect(quit.status).toBe(200);
    const gold = world.accountsRepo.get(p.id)!.gold;
    const after = (await (await req(p.token, "/api/resume", { tab: TAB_A })).json()) as Resume;
    expect(after.kind, "a settled fight is not one to come back to").toBeNull();
    expect(world.accountsRepo.get(p.id)!.gold, "asking again pays nothing").toBe(gold);
  });

  it("offers a PvE battle after the tutorial, and the tutorial's own fight never", async () => {
    const p = player();
    const battleId = await startPve(p.token);
    const r = (await (await req(p.token, "/api/resume", { tab: TAB_A })).json()) as Resume;
    expect(r.kind).toBe("pve");
    expect(r.battleId).toBe(battleId);
    expect(r.state!.status).toBe("awaiting");

    const t = player({ tutorialDone: false });
    await startPve(t.token);
    const rt = (await (await req(t.token, "/api/resume", { tab: TAB_A })).json()) as Resume;
    expect(rt.kind, "the tutorial fights it again from its start instead").toBeNull();
  });
});

describe("one window plays a fight", () => {
  it("the first window claims it; another is refused and moves nothing; a rejoin takes it over", async () => {
    const p = player();
    const { matchId } = world.casualPvp.start(p.id, "easy");
    const state0 = world.casualPvp.state(matchId, p.id).state;
    if (state0.status !== "awaiting") throw new Error("expected awaiting");
    const move = { skillId: state0.availableSkills[0]!.id, targetId: state0.enemies.find((u) => u.alive)!.id };

    // A reads first: A plays it.
    expect((await req(p.token, `/api/pvp/casual/${matchId}`, { tab: TAB_A })).status).toBe(200);

    // B (a second tab) is refused, with the code the client sends home on, and the board does not move.
    const b = await req(p.token, `/api/pvp/casual/${matchId}/act`, { method: "POST", tab: TAB_B, body: move });
    expect(b.status).toBe(409);
    expect(((await b.json()) as { code: string }).code).toBe("BATTLE_OTHER_TAB");
    expect(world.casualPvp.state(matchId, p.id).state).toEqual(state0);
    // Leaving the header off does not get round it.
    expect((await req(p.token, `/api/pvp/casual/${matchId}/act`, { method: "POST", body: move })).status).toBe(409);

    // B comes back through resume (a reload): B plays it now, and A is the one refused.
    const r = (await (await req(p.token, "/api/resume", { tab: TAB_B })).json()) as Resume;
    expect(r.match!.matchId).toBe(matchId);
    expect((await req(p.token, `/api/pvp/casual/${matchId}`, { tab: TAB_A })).status).toBe(409);
    expect((await req(p.token, `/api/pvp/casual/${matchId}/act`, { method: "POST", tab: TAB_B, body: move })).status).toBe(200);
  });

  it("holds a PvE battle the same way", async () => {
    const p = player();
    const battleId = await startPve(p.token);
    expect((await req(p.token, `/api/battles/${battleId}`, { tab: TAB_A })).status).toBe(200);
    const other = await req(p.token, `/api/battles/${battleId}/forfeit`, { method: "POST", tab: TAB_B });
    expect(other.status).toBe(409);
    // Still being fought: the refused forfeit settled nothing.
    const r = (await (await req(p.token, "/api/resume", { tab: TAB_A })).json()) as Resume;
    expect(r.kind).toBe("pve");
    expect(r.state!.status).toBe("awaiting");
  });

  it("holds the ranked poll: the account's own match, refused to the window not playing it", async () => {
    const a = player();
    const b = player();
    expect((await req(a.token, "/api/pvp/ranked/queue", { method: "POST", tab: TAB_A })).status).toBe(200);
    const paired = (await (await req(b.token, "/api/pvp/ranked/queue", { method: "POST", tab: TAB_B })).json()) as { status: string; match?: { matchId: string } };
    expect(paired.status).toBe("matched");
    // A's own window polls: it plays it.
    expect((await req(a.token, "/api/pvp/ranked/poll", { tab: TAB_A })).status).toBe(200);
    // A second window of A's is refused.
    expect((await req(a.token, "/api/pvp/ranked/poll", { tab: "tab-cccccccc-3" })).status).toBe(409);
    // Pressing ranked again from that window is a rejoin, not "already in a match" - and it takes the match over.
    const again = await req(a.token, "/api/pvp/ranked/queue", { method: "POST", tab: "tab-cccccccc-3" });
    expect(again.status).toBe(200);
    expect(((await again.json()) as { status: string; match?: { matchId: string } }).match!.matchId).toBe(paired.match!.matchId);
    expect((await req(a.token, "/api/pvp/ranked/poll", { tab: "tab-cccccccc-3" })).status).toBe(200);
    expect((await req(a.token, "/api/pvp/ranked/poll", { tab: TAB_A })).status).toBe(409);
    // Tidy: the match ends, nothing else polls it.
    await req(a.token, `/api/pvp/ranked/${paired.match!.matchId}/forfeit`, { method: "POST", tab: "tab-cccccccc-3" });
  });
});

describe("the tutorial's fight left by a reload", () => {
  it("is dropped with its energy back when the tutorial goes back to fight it again", async () => {
    const { DEFAULT_CONFIG } = await import("../../src/game/config");
    const steps = DEFAULT_CONFIG.tutorial.steps;
    const from = steps.findIndex((s) => s.id === DEFAULT_CONFIG.tutorial.battleFrom);
    const battleStep = steps.findIndex((s, i) => i > from && s.battle);
    expect(from).toBeGreaterThanOrEqual(0);
    expect(battleStep).toBeGreaterThan(from);

    const t = player({ tutorialDone: false });
    const a = world.accountsRepo.get(t.id)!;
    a.tutorialStep = battleStep;
    a.energy = 20; // under the cap: a refund never lifts a bar past it (open-battles.ts)
    world.accountsRepo.save(a);
    const before = world.accountsRepo.get(t.id)!.energy;
    const battleId = await startPve(t.token);
    expect(world.accountsRepo.get(t.id)!.energy).toBeLessThan(before);

    const lost = await req(t.token, "/api/tutorial/battle-lost", { method: "POST", body: { stepId: steps[battleStep]!.id } });
    expect(lost.status).toBe(200);
    expect(((await lost.json()) as { step: number }).step).toBe(from);
    expect(world.accountsRepo.get(t.id)!.energy, "the fight it left cost nothing").toBe(before);
    expect((await req(t.token, `/api/battles/${battleId}`)).status, "and can never pay").toBe(404);
  });
});
