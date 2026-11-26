/**
 * Security headers on every response.
 *
 * The server sent none: no content-type sniffing rule, no referrer rule, and
 * nothing saying which sites may frame the game or where its page may load
 * code from. The policy has to allow what the page really uses - Phaser's
 * blob workers and canvases. Fonts are the game's own files since 2026-10-28:
 * no font host is allowed, and index.html must load nothing from one.
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let app: (typeof import("../../src/server/index"))["app"];
let dataDir: string;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "security-headers-"));
  process.env.DATA_DIR = dataDir;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
});

afterAll(() => {
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

describe("security headers", () => {
  it("the page carries them", async () => {
    const res = await app.request("/");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    // Scripts from this origin only.
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/https?:\/\//);
    // No Google Fonts: the stylesheet and the files are this origin's.
    expect(csp).not.toMatch(/googleapis|gstatic/);
    expect(csp).toContain("font-src 'self' data:");
    expect(csp).toContain("blob:"); // Phaser workers / canvas
    // Framing: nobody else may embed the game.
    expect(csp).toContain("frame-ancestors 'self'");
  });

  // The policy allows no inline script at all, so index.html must not carry one:
  // it would simply not run.
  it("index.html has no inline script, and the policy allows none", async () => {
    const html = readFileSync(resolve(__dirname, "../../web/index.html"), "utf8");
    const inline = [...html.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!.trim()).filter(Boolean);
    expect(inline).toEqual([]);
    const res = await app.request("/");
    const scriptSrc = (res.headers.get("content-security-policy") ?? "").split(";").map((d) => d.trim())
      .find((d) => d.startsWith("script-src")) ?? "";
    expect(scriptSrc).toBe("script-src 'self'");
  });

  // The policy above is only true while the page asks no font host for
  // anything: every visitor's address went to Google with the old <link>s.
  it("index.html loads its fonts from this origin, and from no other site", () => {
    const html = readFileSync(resolve(__dirname, "../../web/index.html"), "utf8");
    expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
    expect(html).toContain('<link href="/fonts/fonts.css" rel="stylesheet" />');
    const css = readFileSync(resolve(__dirname, "../../web/public/fonts/fonts.css"), "utf8");
    const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]!);
    expect(urls.length).toBeGreaterThanOrEqual(2);
    for (const url of urls) {
      expect(url, "a file of the game's own").toMatch(/^\/fonts\/[a-z-]+\.woff2$/);
      const bytes = readFileSync(resolve(__dirname, "../../web/public", "." + url));
      expect(bytes.subarray(0, 4).toString("latin1"), `${url} is a woff2, not an LFS pointer`).toBe("wOF2");
    }
    for (const family of ["Cinzel", "Manrope"]) expect(css).toContain(`font-family: "${family}";`);
  });

  it("an API response carries them too", async () => {
    const res = await app.request("/api/health");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBeTruthy();
  });
});
