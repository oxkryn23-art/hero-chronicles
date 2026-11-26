/**
 * Redeem codes cannot be guessed at speed.
 *
 * POST /api/redeem had no limit of its own, and "that code doesn't exist" is a
 * different answer from "expired" or "already used". A script could try codes
 * as fast as the account-wide ceiling allowed - more with free guest accounts -
 * and use up a giveaway's maxUses before its players got to it.
 *
 * Wrong guesses (REDEEM_NOT_FOUND) are now counted per account and per client
 * address; past the limit every attempt, right or wrong, answers 429 before the
 * code is looked at, so the limit itself says nothing about any code.
 * Under app.request() there is no socket, so every request shares one address
 * key - which is what lets the per-address limit be tested here.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

const ADMIN = "redeem-guessing-admin";
let app: (typeof import("../../src/server/index"))["app"];
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "redeem-guessing-"));
  process.env.DATA_DIR = dataDir;
  process.env.ADMIN_SECRET = ADMIN;
  delete process.env.DEV_TOOLS;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  const add = await app.request("/api/admin/redeem-codes", {
    method: "POST",
    headers: { "content-type": "application/json", "x-admin-secret": ADMIN },
    body: JSON.stringify({ code: "REALGIFT", reward: { gold: 10 } }),
  });
  expect(add.status, await add.text()).toBe(200);
});

afterAll(() => {
  delete process.env.DATA_DIR;
  delete process.env.ADMIN_SECRET;
  rmSync(dataDir, { recursive: true, force: true });
});

const guest = async () =>
  ((await (await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })).json()) as { token: string }).token;
const tryCode = (token: string, code: string) =>
  app.request("/api/redeem", {
    method: "POST",
    headers: { "content-type": "application/json", "x-session": token },
    body: JSON.stringify({ code }),
  });

describe("guessing redeem codes", () => {
  it("an account gets 10 wrong guesses; the 11th attempt - even the right code - answers 429", async () => {
    const token = await guest();
    for (let i = 0; i < 10; i++) {
      const res = await tryCode(token, `WRONG${i}`);
      expect(res.status, `guess ${i}`).toBe(400);
    }
    const blocked = await tryCode(token, "REALGIFT");
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: "REDEEM_RATE_LIMITED" });
  });

  it("new guest accounts from the same address do not reset it: 30 wrong guesses per address", async () => {
    // The previous test already spent 10 from this shared address key.
    const tokens = [await guest(), await guest()];
    let wrong = 0;
    for (const token of tokens) {
      for (let i = 0; i < 10; i++) {
        const res = await tryCode(token, `MISS${wrong}`);
        expect(res.status, `address guess ${wrong + 10}`).toBe(400);
        wrong += 1;
      }
    }
    const fresh = await guest();
    const res = await tryCode(fresh, "REALGIFT");
    expect(res.status, "a brand-new guest, same address, 31st attempt").toBe(429);
  });
});
