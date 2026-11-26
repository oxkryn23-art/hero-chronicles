/**
 * A request the static files do not answer gets a real 404 when it asked for a
 * file or the API, and index.html only when it could be a page.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fallbackFor, isDotPath } from "../../src/server/staticFallback";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));

describe("fallbackFor", () => {
  const roots = new Set(["assets", "sprites", "heroes"]);
  it("a path with a file extension is a missing file", () => {
    expect(fallbackFor("/sprites/packed/skeleton_back_idle.png", roots)).toBe("file-404");
    expect(fallbackFor("/favicon.ico", roots)).toBe("file-404");
    expect(fallbackFor("/somewhere/else/data.json", roots)).toBe("file-404");
  });
  it("anything under a directory the build ships is a file, extension or not", () => {
    expect(fallbackFor("/heroes/avatars/nobody", roots)).toBe("file-404");
    // the bare directory name asks for nothing inside it
    expect(fallbackFor("/heroes", roots)).toBe("index");
  });
  it("the API never falls back to the page", () => {
    expect(fallbackFor("/api/no-such-route", roots)).toBe("api-404");
    expect(fallbackFor("/api", roots)).toBe("api-404");
  });
  it("a page-like path still gets index.html", () => {
    expect(fallbackFor("/", roots)).toBe("index");
    expect(fallbackFor("/village", roots)).toBe("index");
    // a directory name the build does NOT ship is not a file
    expect(fallbackFor("/heroes-of-the-week", roots)).toBe("index");
  });
  it("a dot path is never the page", () => {
    expect(fallbackFor("/.git/config", roots)).toBe("file-404");
    expect(fallbackFor("/.git/HEAD", roots)).toBe("file-404");
    expect(fallbackFor("/.ssh", roots)).toBe("file-404");
  });
});

describe("isDotPath", () => {
  it("any segment starting with a dot, raw or percent-encoded", () => {
    expect(isDotPath("/.git/config")).toBe(true);
    expect(isDotPath("/.env")).toBe(true);
    expect(isDotPath("/heroes/characters/.gitkeep")).toBe(true);
    expect(isDotPath("/%2egit/config")).toBe(true);
    expect(isDotPath("/%2Edata/state.json")).toBe(true);
    expect(isDotPath("/a/..%5c.env")).toBe(true);
  });
  it("a dot inside a name is not a dot path", () => {
    expect(isDotPath("/")).toBe(false);
    expect(isDotPath("/village")).toBe(false);
    expect(isDotPath("/assets/index-BJMKJOcc.css")).toBe(false);
    expect(isDotPath("/bg/official/navrh_mapy_10.jpg")).toBe(false);
    expect(isDotPath("/%E0%A4%A")).toBe(false); // malformed escape: judged raw
  });
});

describe("the production server's fallback", () => {
  let dataDir: string;
  let app: (typeof import("../../src/server/index"))["app"];
  beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), "staticfallback-"));
    process.env.DATA_DIR = dataDir;
    vi.resetModules();
    ({ app } = await import("../../src/server/index"));
  }, 30_000);
  afterAll(() => {
    delete process.env.DATA_DIR;
    rmSync(dataDir, { recursive: true, force: true });
  });

  it("a missing image is a 404, not a 200 page", async () => {
    const res = await app.request("/sprites/packed/no_such_sheet_back_idle.png");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type") ?? "").not.toContain("text/html");
  });
  it("a dot path is a plain 404, never index.html", async () => {
    for (const p of ["/.git/config", "/.git/HEAD", "/%2egit/config", "/.env", "/.data/state.json", "/heroes/characters/.gitkeep"]) {
      const res = await app.request(p);
      expect(res.status, p).toBe(404);
      expect(res.headers.get("content-type") ?? "", p).not.toContain("text/html");
    }
  });
  it("an unknown API route is a JSON 404", async () => {
    // Signed in: without a session every non-public /api path is refused first.
    const { token } = (await (await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })).json()) as { token: string };
    const res = await app.request("/api/no-such-route-anywhere", { headers: { "x-session": token } });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: "NOT_FOUND" });
  });
});
