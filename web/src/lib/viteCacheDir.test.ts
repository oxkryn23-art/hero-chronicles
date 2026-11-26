// @vitest-environment node
/**
 * Where the dev server keeps its pre-bundled deps (web/viteCacheDir.ts).
 *
 * Every worktree links web/node_modules to the main checkout's, so Vite's
 * default (`web/node_modules/.vite`) was one folder for every dev server on
 * the machine, and one server's rebuild pulled `deps/phaser.js` out from under
 * the others' pages. These pin that the folder belongs to the checkout, that a
 * caller's VITE_CACHE_DIR wins, and that vite.config.ts really takes it from
 * there (in Node: vite.config.ts loads esbuild, which refuses jsdom).
 */
import { resolve, sep } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viteCacheDir } from "../../viteCacheDir";

const WEB = resolve(__dirname, "..", "..");

describe("the dev server's deps folder", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("vite");
    vi.doUnmock("@sveltejs/vite-plugin-svelte");
    vi.doUnmock("../../devOnlyModules");
    vi.resetModules();
  });

  it("is this checkout's own web/.vite by default, not one behind node_modules", () => {
    const dir = viteCacheDir({});
    expect(dir).toBe(resolve(WEB, ".vite"));
    expect(dir.split(sep)).not.toContain("node_modules");
  });

  it("is the caller's VITE_CACHE_DIR when one is given", () => {
    expect(viteCacheDir({ VITE_CACHE_DIR: "C:\\walk-stack-1234\\vite" })).toBe("C:\\walk-stack-1234\\vite");
    expect(viteCacheDir({ VITE_CACHE_DIR: "" })).toBe(resolve(WEB, ".vite"));
  });

  it("is what vite.config.ts hands Vite", async () => {
    // Only the config's own module is real here. Vite itself, the Svelte
    // plugin and the release guard stand in: loading them cost 1.7 s on an
    // idle machine and past the 5 s test timeout under a full parallel run
    // (2026-10-12), and none of them is what decides `cacheDir`.
    vi.doMock("vite", () => ({ defineConfig: (c: unknown) => c }));
    vi.doMock("@sveltejs/vite-plugin-svelte", () => ({ svelte: () => ({ name: "svelte" }) }));
    vi.doMock("../../devOnlyModules", () => ({ refuseDevOnlyModules: () => ({ name: "refuse-dev-only" }) }));
    const mine = resolve(WEB, ".vite-test-" + process.pid);
    vi.stubEnv("VITE_CACHE_DIR", mine);
    const config = (await import("../../vite.config")).default as { cacheDir?: string };
    expect(config.cacheDir).toBe(mine);
  });
});
