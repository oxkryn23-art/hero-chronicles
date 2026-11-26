/**
 * What a player sees when the server no longer has their battle.
 *
 * Battles live in memory, so a restart loses every one in progress. What that
 * used to produce was `battle 3f9a1c77-0d5e-4d1a-9c2b-1a2b3c4d5e6f not found`
 * printed verbatim onto a board that could no longer be played — an unreadable
 * message, a uuid on screen, and no way out but to walk away.
 *
 * These assertions are about the wire, because that is the contract the client
 * acts on: a code it can branch on, and a message a person can read.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../../src/game/config";

// Importing the server module calls serve() at the top level.
vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));

let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "hc-battle-lost-"));
  process.env.DATA_DIR = dataDir;
  ({ app } = await import("../../src/server/index"));
});
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

/**
 * A guest who has walked the tutorial far enough to fight.
 *
 * A fresh account owns NOTHING: no heroes, and since 2026-09-27 no scrolls
 * either — the tutorial's Shop step is what hands the scrolls over
 * (`grant.scrolls`). So signing up is no longer enough to fight. This walks the
 * REAL tutorial route step by step until the step that grants them, then opens
 * them through the REAL x10, which keeps these tests on the same path a person
 * takes. Reading the steps from the config rather than naming them means
 * reordering the script moves this with it.
 */
async function guest(): Promise<string> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  const token = ((await res.json()) as { token: string }).token;
  for (const step of DEFAULT_CONFIG.tutorial.steps) {
    const adv = await app.request("/api/tutorial/advance", {
      method: "POST", headers: auth(token), body: JSON.stringify({ stepId: step.id }),
    });
    if (!adv.ok) throw new Error(`tutorial step ${step.id} failed: ${await adv.text()}`);
    if (step.grant?.scrolls) break;
  }
  const opened = await app.request("/api/summon/x10", { method: "POST", headers: auth(token), body: "{}" });
  if (!opened.ok) throw new Error(`tutorial x10 failed: ${await opened.text()}`);
  return token;
}

const auth = (token: string) => ({ "x-session": token, "content-type": "application/json" });

/** A battle id that never existed — which is what every id becomes after a restart. */
const GONE = "3f9a1c77-0d5e-4d1a-9c2b-1a2b3c4d5e6f";

describe("a battle the server does not have", () => {
  it("answers BATTLE_LOST, and the id is not in the message", async () => {
    const token = await guest();
    const res = await app.request(`/api/battles/${GONE}/actions`, {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ skillId: "basic", targetId: "e0" }),
    });
    const body = (await res.json()) as { error: string; code: string };

    expect(res.status).toBe(404);
    expect(body.code, "the client branches on this, not on the text").toBe("BATTLE_LOST");
    expect(body.error, "no raw id on a player's screen").not.toContain(GONE);
    expect(body.error).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/);
    // It has to actually say something, or "leave the battle" happens with no
    // explanation for why.
    expect(body.error.length).toBeGreaterThan(20);
    expect(body.error.toLowerCase()).toContain("energy");
  });

  it("every battle route says the same thing, not just the one", async () => {
    // Six places caught SubmitError separately and each formatted its own
    // response. A player hitting the auto-step loop must not get a different
    // shape from a player hitting submit.
    const token = await guest();
    const routes: Array<[string, RequestInit]> = [
      [`/api/battles/${GONE}`, { headers: auth(token) }],
      [`/api/battles/${GONE}/auto-step`, { method: "POST", headers: auth(token) }],
      [
        `/api/battles/${GONE}/actions`,
        { method: "POST", headers: auth(token), body: JSON.stringify({ skillId: "b", targetId: "e0" }) },
      ],
    ];
    for (const [path, init] of routes) {
      const res = await app.request(path, init);
      const body = (await res.json()) as { error?: string; code?: string };
      expect(body.code, path).toBe("BATTLE_LOST");
      expect(body.error, path).not.toContain(GONE);
    }
  });

  it("a battle that DOES exist is unaffected", async () => {
    // The negative that stops this from being "always say BATTLE_LOST".
    const token = await guest();
    const started = await app.request("/api/battles", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ dungeonId: "nelychbo-1" }),
    });
    const { battleId } = (await started.json()) as { battleId: string };
    const res = await app.request(`/api/battles/${battleId}`, { headers: auth(token) });
    expect(res.status).toBe(200);
  });
});

describe("starting a battle leaves a refund claim on the account", () => {
  it("the claim is there while the battle is unfinished", async () => {
    // The server-side half of the promise the message makes: "the energy it
    // cost has been returned" is only true if something recorded the amount.
    const token = await guest();
    const before = (await (await app.request("/api/account", { headers: auth(token) })).json()) as {
      id: string;
      energy: number;
    };
    const started = await app.request("/api/battles", {
      method: "POST",
      headers: auth(token),
      body: JSON.stringify({ dungeonId: "nelychbo-1" }),
    });
    expect(started.status).toBe(200);

    const { accountsRepo } = await import("../../src/server/world");
    const account = accountsRepo.get(before.id)!;
    expect(account.openBattles).toHaveLength(1);
    expect(account.openBattles![0]!.energySpent).toBeGreaterThan(0);
    expect(account.energy).toBe(before.energy - account.openBattles![0]!.energySpent);
  });
});
