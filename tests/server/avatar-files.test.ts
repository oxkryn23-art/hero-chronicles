/**
 * Uploaded avatars.
 *
 * Replacing or removing a profile photo left the old file on disk for ever,
 * so any account - a free guest included - could fill the server's disk six
 * uploads a minute at a time. And the files were served without
 * `x-content-type-options: nosniff`, so a browser was free to second-guess
 * the image type of a file whose bytes a player chose.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let app: (typeof import("../../src/server/index"))["app"];
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "avatar-files-"));
  process.env.DATA_DIR = dataDir;
  delete process.env.DEV_TOOLS;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

/** The smallest bytes avatar.ts accepts: a PNG signature and a 256x256 IHDR. */
function pngDataUrl(): string {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(256, 16);
  bytes.writeUInt32BE(256, 20);
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

const avatarFiles = () => (existsSync(join(dataDir, "avatars")) ? readdirSync(join(dataDir, "avatars")) : []);

describe("avatar files", () => {
  it("replacing a photo removes the old file, and removing it removes the last one", async () => {
    const { token } = (await (await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })).json()) as { token: string };
    const upload = (dataUrl: string) =>
      app.request("/api/account/avatar", {
        method: "POST",
        headers: { "content-type": "application/json", "x-session": token },
        body: JSON.stringify({ dataUrl }),
      });

    for (let i = 0; i < 3; i++) expect((await upload(pngDataUrl())).status).toBe(200);
    expect(avatarFiles(), "three uploads, one file").toHaveLength(1);

    expect((await upload("")).status).toBe(200);
    expect(avatarFiles(), "photo removed, file gone").toHaveLength(0);
  });

  it("serves an avatar with nosniff", async () => {
    const { token } = (await (await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })).json()) as { token: string };
    const res = await app.request("/api/account/avatar", {
      method: "POST",
      headers: { "content-type": "application/json", "x-session": token },
      body: JSON.stringify({ dataUrl: pngDataUrl() }),
    });
    const { avatarUrl } = (await res.json()) as { avatarUrl: string };
    const served = await app.request(avatarUrl);
    expect(served.status).toBe(200);
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
