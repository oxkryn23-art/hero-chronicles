/**
 * The Arena is shut for a player in the middle of the tutorial, over the
 * real routes (2026-10-17: a tester reached a PvP fight during the tutorial).
 *
 * Every way into a PvP fight the server offers is asked here with a guest who
 * is still in the tutorial, and must answer PVP_LOCKED before anything is
 * spent or queued; the same requests with the tutorial finished must get past
 * the gate, so a test that passes because the routes are simply broken fails.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { referenceTeam } from "../../src/game/config";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));

let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let accountsRepo: (typeof import("../../src/server/world"))["accountsRepo"];

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "hc-arena-lock-"));
  process.env.DATA_DIR = dataDir;
  ({ app } = await import("../../src/server/index"));
  ({ accountsRepo } = await import("../../src/server/world"));
});
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

const auth = (token: string) => ({ "x-session": token, "content-type": "application/json" });

/**
 * A guest standing on the tutorial's first step, with a team fielded. The
 * heroes are put on the account directly: the gate is about the tutorial,
 * and summoning them through the routes made each test take seconds.
 */
async function midTutorialGuest(): Promise<{ token: string; id: string }> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  const { token, accountId } = (await res.json()) as { token: string; accountId: string };
  const a = accountsRepo.get(accountId)!;
  a.heroes = referenceTeam(1);
  a.activeTeam = a.heroes.map((h) => h.instanceId);
  accountsRepo.save(a);
  return { token, id: accountId };
}

/** Every route that starts or joins a PvP fight. */
const WAYS_IN: Array<[string, unknown]> = [
  ["/api/pvp/casual/start", { difficulty: "easy" }],
  ["/api/pvp/ranked/queue", {}],
];

async function code(token: string, path: string, body: unknown): Promise<string | undefined> {
  const res = await app.request(path, { method: "POST", headers: auth(token), body: JSON.stringify(body) });
  return ((await res.json()) as { code?: string }).code;
}

describe("the Arena during the tutorial", () => {
  it("refuses every way into a PvP fight", async () => {
    const { token, id } = await midTutorialGuest();
    expect(accountsRepo.get(id)!.tutorialDone).toBe(false);
    for (const [path, body] of WAYS_IN) expect(await code(token, path, body), path).toBe("PVP_LOCKED");
    // nothing was spent or queued on the way
    const poll = await app.request("/api/pvp/ranked/poll", { headers: auth(token) });
    expect(((await poll.json()) as { status: string }).status).toBe("idle");
  });

  it("lets the same requests through once the tutorial is finished", async () => {
    const { token, id } = await midTutorialGuest();
    const a = accountsRepo.get(id)!;
    a.tutorialDone = true;
    accountsRepo.save(a);
    for (const [path, body] of WAYS_IN) expect(await code(token, path, body), path).not.toBe("PVP_LOCKED");
    await app.request("/api/pvp/ranked/leave", { method: "POST", headers: auth(token), body: "{}" });
  });

  it("tells the client the fact its own gate reads", async () => {
    const { token } = await midTutorialGuest();
    const view = (await (await app.request("/api/account", { headers: auth(token) })).json()) as { tutorialDone: boolean };
    expect(view.tutorialDone).toBe(false);
  });
});
