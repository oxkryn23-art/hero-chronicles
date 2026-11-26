/**
 * A deleted account's name cannot be registered again at once
 * - through the real routes: a guest names itself, deletes itself, and a new
 * guest asks for the same name. Proves the wiring (world.ts hands the
 * released-name store to the purge; the name route reads it), which the unit
 * tests of the store cannot.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;
let app: (typeof import("../../src/server/index"))["app"];
let world: typeof import("../../src/server/world");

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "deletedname-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  world = await import("../../src/server/world");
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

async function guest(): Promise<{ token: string; accountId: string }> {
  const res = await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
  return (await res.json()) as { token: string; accountId: string };
}

const post = (token: string, path: string, body: unknown) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-session": token },
    body: JSON.stringify(body),
  });

describe("POST /api/account/name after a deletion", () => {
  it("refuses the deleted account's name to a new account", async () => {
    const first = await guest();
    expect((await post(first.token, "/api/account/name", { name: "Valkyrie" })).status).toBe(200);
    const del = await post(first.token, "/api/account/delete", { confirm: "Valkyrie" });
    expect(del.status).toBe(200);
    expect(world.releasedNames.isHeld("valkyrie")).toBe(true);

    const second = await guest();
    const res = await post(second.token, "/api/account/name", { name: "valkyrie" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code?: string }).code).toBe("NAME_TAKEN");
    expect((await post(second.token, "/api/account/name", { name: "Valkyrie Two" })).status).toBe(200);
  });

  it("refuses a reserved name with its own code", async () => {
    const g = await guest();
    const res = await post(g.token, "/api/account/name", { name: "Adm1n" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code?: string }).code).toBe("NAME_RESERVED");
  });
});
