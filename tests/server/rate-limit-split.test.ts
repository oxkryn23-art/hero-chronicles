/**
 * A rate limit answers one of two questions, and the answer to one is never
 * the answer to the other:
 *
 *   PER ACCOUNT — is this PLAYER asking for more than a player needs?
 *   PER ADDRESS — is this MACHINE producing more than a machine should?
 *
 * They used to be one limit keyed on the address, which answered the player
 * question with a machine's identity. Behind NAT that identity is shared, so a
 * phone network or an office got one player's budget between them: measured at
 * the old 1200/min ceiling, forty players sharing a connection had 4,920 of
 * 6,120 requests refused. The same measurement after the split: none.
 *
 * These tests are the guard against it being merged back, and against the
 * subtler version — the two numbers drifting until they contradict each other
 * again. The first test is the one that matters, and it derives its bar from
 * the real rules rather than from a number typed in here, so adding a
 * generous new endpoint rule fails it until the ceiling is raised to match.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));

let dataDir: string;
let mod: typeof import("../../src/server/index");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "hc-rl-split-"));
  process.env.DATA_DIR = dataDir;
  mod = await import("../../src/server/index");
});
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

describe("the player ceiling and the per-endpoint rules cannot contradict", () => {
  it("no player ceiling below what the endpoint rules already grant", () => {
    // Every rule is its own bucket, so a client may legitimately draw on all of
    // them at once. A ceiling under the sum would refuse what another rule just
    // granted — which is exactly the defect this split removed, one layer up.
    const granted = mod.WRITE_LIMITS.reduce((sum, r) => sum + r.perMinute, 0);
    expect(
      mod.PER_ACCOUNT_PER_MINUTE,
      `the endpoint rules grant ${granted}/min between them; the player ceiling must clear it`,
    ).toBeGreaterThanOrEqual(granted);
  });

  it("and it leaves room for reads, which have no rule of their own", () => {
    // Measured on a real playthrough: /api/account 15 + /api/chat 15 +
    // /api/pvp/ranked/poll 75 = 105/min. Reads are deliberately unlimited per
    // endpoint, so the player ceiling is the only thing that counts them.
    const granted = mod.WRITE_LIMITS.reduce((sum, r) => sum + r.perMinute, 0);
    expect(mod.PER_ACCOUNT_PER_MINUTE - granted).toBeGreaterThanOrEqual(105);
  });
});

describe("the machine ceiling is sized for a machine, not for a player", () => {
  it("holds many players at their full personal ceiling", () => {
    // The number that was wrong before: 1200/min was less than the 900/min one
    // account was granted for auto-step alone, so a single player could nearly
    // exhaust the whole address. Whatever the two are, the address must hold
    // several players who are each entirely within their rights.
    const playersAtFullTilt = mod.PER_ADDRESS_PER_MINUTE / mod.PER_ACCOUNT_PER_MINUTE;
    expect(playersAtFullTilt).toBeGreaterThanOrEqual(5);
  });

  it("holds forty players at a realistic evening rate", () => {
    // The case the split was made for. ~410/min each is a third idle, a third
    // in manual combat, a third on autoplay — measured rates, not guesses.
    expect(mod.PER_ADDRESS_PER_MINUTE).toBeGreaterThanOrEqual(40 * 410);
  });
});

describe("guest creation stays keyed on the address", () => {
  it("is far below the other two, because it is what makes an account cost anything", () => {
    // The load-bearing one. A per-account limit is only safe while accounts are
    // not free to mint, and this is the limit that makes them cost something.
    // It has no account to key on by definition — there is no account yet.
    expect(mod.GUEST_CREATE_PER_ADDRESS_PER_MINUTE).toBeLessThan(mod.PER_ACCOUNT_PER_MINUTE);
    expect(mod.GUEST_CREATE_PER_ADDRESS_PER_MINUTE).toBeLessThan(100);
  });
});

describe("what the two limits actually do to requests", () => {
  it("a player is refused by the PLAYER limit, not by their neighbours' traffic", async () => {
    // Two accounts on ONE address. One of them burns its own ceiling; the other
    // must be untouched. Under a single address-keyed limit it would not be.
    const guest = async (ip: string) => {
      const r = await mod.app.request("/api/auth/guest", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": ip },
      });
      return ((await r.json()) as { token: string }).token;
    };
    const shared = "198.51.100.200";
    const heavy = await guest(shared);
    const quiet = await guest(shared);

    let refusedHeavy = 0;
    for (let i = 0; i < mod.PER_ACCOUNT_PER_MINUTE + 50; i++) {
      const r = await mod.app.request("/api/account", {
        headers: { "x-session": heavy, "x-forwarded-for": shared },
      });
      if (r.status === 429) refusedHeavy += 1;
    }
    expect(refusedHeavy, "the heavy account does hit its own ceiling").toBeGreaterThan(0);

    const neighbour = await mod.app.request("/api/account", {
      headers: { "x-session": quiet, "x-forwarded-for": shared },
    });
    expect(neighbour.status, "the quiet account on the same address is unaffected").toBe(200);
  });
});
