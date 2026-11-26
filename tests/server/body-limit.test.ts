/**
 * Request bodies have a size limit.
 *
 * No route limited how much it would read: every JSON handler parsed whatever
 * arrived, whole, in memory - a request of hundreds of megabytes was read in
 * full before any validation could refuse it.
 *
 * Now /api/* bodies are capped at 64 KB, except the avatar upload (1 MB: a
 * 512 KB image as base64 is ~684 KB) and publishing an official scene (256 KB,
 * a DEV_TOOLS route). Over the cap: 413 PAYLOAD_TOO_LARGE, before a handler runs.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let app: (typeof import("../../src/server/index"))["app"];
let dataDir: string;
let token: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "body-limit-"));
  process.env.DATA_DIR = dataDir;
  delete process.env.DEV_TOOLS;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  ({ token } = (await (await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })).json()) as { token: string });
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

const post = (path: string, body: string) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-session": token, "content-length": String(Buffer.byteLength(body)) },
    body,
  });

/** A valid avatar data URL whose decoded bytes are `size` long (PNG header, 256x256, zero padding). */
function avatarBody(size: number): string {
  const bytes = Buffer.alloc(size);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(256, 16);
  bytes.writeUInt32BE(256, 20);
  return JSON.stringify({ dataUrl: `data:image/png;base64,${bytes.toString("base64")}` });
}

describe("request body limits", () => {
  it("an ordinary route refuses a body over 64 KB with 413", async () => {
    const res = await post("/api/chat", JSON.stringify({ text: "x".repeat(70_000) }));
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  });

  it("also without a Content-Length header - the bytes read are counted", async () => {
    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-session": token },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(JSON.stringify({ text: "x".repeat(70_000) })));
          controller.close();
        },
      }),
      duplex: "half",
    } as RequestInit);
    expect(res.status).toBe(413);
  });

  it("an ordinary body under the limit is untouched", async () => {
    const res = await post("/api/account/name", JSON.stringify({ name: "Sizecheck" }));
    expect(res.status).not.toBe(413);
  });

  it("the avatar upload takes a real 500 KB image, and refuses a body over 1 MB", async () => {
    const ok = await post("/api/account/avatar", avatarBody(500 * 1024));
    expect(ok.status, await ok.clone().text()).toBe(200);
    const big = await post("/api/account/avatar", avatarBody(900 * 1024));
    expect(big.status).toBe(413);
  });
});
