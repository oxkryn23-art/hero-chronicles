/**
 * The Arena minigame's two request-level holes (fixed 2026-10-18), on the
 * REAL app:
 *
 * N2 - the latency echo. `?echo=` was any number <= now: a client sending
 *   `echo = now - 500` on its polls was credited a 500 ms latency, the whole
 *   cap, which the server then took off its measure of every answer.
 * N3 - the held GET. `GET .../minigame/:n` is held until the reveal, and one
 *   account could keep any number of them open.
 *
 * Nothing here waits on the machine (a test never measures the machine):
 * the round trip is timed on a stopped `Date.now`,
 * and the held GETs are counted once every one of them has reached the
 * counter (`entered`), not after a guessed 350 ms - under a loaded machine
 * five in-process requests took longer than that to arrive (2026-10-19).
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
let server: typeof import("../../src/server/index");
let world: typeof import("../../src/server/world");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "minigame-held-echo-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  server = await import("../../src/server/index");
  world = await import("../../src/server/world");
});

afterEach(() => vi.restoreAllMocks());

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

function player(): { id: string; token: string } {
  const { token, account } = world.auth.createGuest();
  const a = world.accountsRepo.get(account.id)!;
  a.runCounter = 5;
  a.tutorialDone = true;
  a.energy = 500;
  if (a.activeTeam.length === 0) {
    a.heroes.push({ instanceId: `${a.id}-h1`, heroId: "mesna", level: 10, xp: 0, unlockedSpells: 3 });
    a.activeTeam = [`${a.id}-h1`];
  }
  world.accountsRepo.save(a);
  return { id: a.id, token };
}

const get = (token: string, path: string) =>
  Promise.resolve(server.app.request(path, { headers: { "x-session": token } }));

/** The casual service's tracker - private, read here only to see what it counted. */
const tracker = () =>
  (world.casualPvp as unknown as { latency: { rttOf(id: string): number | null; samples: Map<string, number[]> } }).latency;

describe("N2: an echo counts only if the server handed it out", () => {
  it("a made-up echo on every poll gives no latency; the real serverNow does, once", async () => {
    const p = player();
    const { matchId } = world.casualPvp.start(p.id, "easy");
    // The server's clock (systemClock reads Date.now) stands still between
    // the steps below and moves only when the test moves it.
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);

    for (let i = 0; i < 10; i++) {
      now += 10;
      const res = await get(p.token, `/api/pvp/casual/${matchId}?echo=${now - 500}&held=0`);
      expect(res.status).toBe(200);
    }
    expect(tracker().rttOf(p.id), "ten forged 500 ms trips").toBeNull();

    // Every request is a moment of its own, as on a real clock: a serverNow
    // handed out twice would be two times the client may echo.
    now += 10;
    const view = (await (await get(p.token, `/api/pvp/casual/${matchId}`)).json()) as { serverNow: number };
    expect(view.serverNow).toBe(now);
    now += 137; // the trip back, held 25 ms by the client
    await get(p.token, `/api/pvp/casual/${matchId}?echo=${view.serverNow}&held=25`);
    // exactly the trip the server timed: 137 out and back, less the 25 held
    expect(tracker().rttOf(p.id)).toBe(112);

    // the same serverNow again is not a second sample
    now += 10;
    await get(p.token, `/api/pvp/casual/${matchId}?echo=${view.serverNow}&held=0`);
    expect(tracker().samples.get(p.id)).toHaveLength(1);
  });
});

describe("N3: held minigame GETs are capped", () => {
  /** The service says "not yet" until `open` is set: every GET is held. */
  function holdAll() {
    const gate = { open: false };
    vi.spyOn(world.casualPvp, "minigameChallenge").mockImplementation(() =>
      gate.open ? { challenge: null, serverNow: Date.now() } : { waitMs: 200 },
    );
    return gate;
  }
  /**
   * Resolves once `n` GETs have reached the held counter (`enter`, admitted
   * or refused) - from then on every count is settled, whatever the machine.
   */
  function entered() {
    const real = server.heldMinigames.enter.bind(server.heldMinigames);
    let calls = 0;
    const waiting: { n: number; go: () => void }[] = [];
    vi.spyOn(server.heldMinigames, "enter").mockImplementation((key, address) => {
      const held = real(key, address);
      calls += 1;
      for (const w of waiting.filter((x) => calls >= x.n)) w.go();
      return held;
    });
    return (n: number) => new Promise<void>((go) => (calls >= n ? go() : waiting.push({ n, go })));
  }
  /** Lets every request already answered finish its trip through the app. */
  const drain = () => new Promise((r) => setTimeout(r, 0));

  it("a third GET of the same match lets the oldest go; never more than 2 are held", async () => {
    const p = player();
    const gate = holdAll();
    const allIn = entered();
    const key = `${p.id}|casual|m-held`;
    const answered: number[] = [];
    let threeAnswered: () => void = () => {};
    const three = new Promise<void>((go) => (threeAnswered = go));
    const reqs = [0, 1, 2, 3, 4].map((i) =>
      get(p.token, "/api/pvp/casual/m-held/minigame/1").then(async (r) => {
        answered.push(i);
        if (answered.length === 3) threeAnswered();
        return r;
      }),
    );
    await allIn(5);
    expect(server.heldMinigames.count(key)).toBe(2);
    // three were let go at once (answered "no challenge"); two wait
    await three;
    await drain();
    expect(answered).toHaveLength(3);
    gate.open = true;
    const all = await Promise.all(reqs);
    for (const r of all) expect(r.status).toBe(200);
    expect(server.heldMinigames.count(key)).toBe(0);
  });

  it("over every account of one address, the 65th held GET is refused with 429 and nothing is left held", async () => {
    const gate = holdAll();
    const allIn = entered();
    const players = Array.from({ length: 33 }, () => player());
    // two per account: 66 asked, 64 fit
    const reqs = players.flatMap((p) => [0, 1].map(() => get(p.token, "/api/pvp/casual/m-addr/minigame/1")));
    await allIn(66);
    let held = 0;
    for (const p of players) held += server.heldMinigames.count(`${p.id}|casual|m-addr`);
    expect(held).toBe(64);
    gate.open = true;
    const statuses = (await Promise.all(reqs)).map((r) => r.status);
    expect(statuses.filter((s) => s === 429)).toHaveLength(2);
    expect(statuses.filter((s) => s === 200)).toHaveLength(64);
    held = 0;
    for (const p of players) held += server.heldMinigames.count(`${p.id}|casual|m-addr`);
    expect(held).toBe(0);
  });

  it("a GET for a match the caller does not play is refused before it is held", async () => {
    const p = player();
    const res = await get(p.token, "/api/pvp/casual/no-such-match/minigame/1");
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe("PVP_MATCH_NOT_FOUND");
    expect(server.heldMinigames.count(`${p.id}|casual|no-such-match`)).toBe(0);
  });
});
