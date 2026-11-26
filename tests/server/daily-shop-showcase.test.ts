/**
 * The Daily Shop's showcase odds on a dev server (the designer, 2026-10-12).
 *
 * It rolled SHOWCASE_RARITY_WEIGHTS whenever DEV_TOOLS was on, so no dev
 * server ever showed the odds a player gets. Now a dev server rolls the
 * production odds unless DAILY_SHOP_SHOWCASE=1 asks for the showcase, and
 * that switch does nothing without the dev tools.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { resolveShopShowcase } from "../../src/server/devTools";

vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

describe("resolveShopShowcase", () => {
  it("is off on a dev server unless asked", () => {
    expect(resolveShopShowcase(true, {})).toBe(false);
    expect(resolveShopShowcase(true, { DAILY_SHOP_SHOWCASE: "" })).toBe(false);
    expect(resolveShopShowcase(true, { DAILY_SHOP_SHOWCASE: "0" })).toBe(false);
  });

  it("is on with the explicit switch on a dev server", () => {
    expect(resolveShopShowcase(true, { DAILY_SHOP_SHOWCASE: "1" })).toBe(true);
    expect(resolveShopShowcase(true, { DAILY_SHOP_SHOWCASE: "true" })).toBe(true);
  });

  it("never without the dev tools, whatever the switch says", () => {
    expect(resolveShopShowcase(false, { DAILY_SHOP_SHOWCASE: "1" })).toBe(false);
  });
});

describe("the server's Daily Shop", () => {
  let dataDir: string;
  beforeAll(() => {
    dataDir = mkdtempSync(join(tmpdir(), "daily-shop-showcase-"));
    process.env.DATA_DIR = dataDir;
  });
  afterAll(() => {
    delete process.env.DATA_DIR;
    delete process.env.DEV_TOOLS;
    delete process.env.DAILY_SHOP_SHOWCASE;
    rmSync(dataDir, { recursive: true, force: true });
  });

  const showcaseOf = async () => {
    vi.resetModules();
    const { dailyShop } = await import("../../src/server/world");
    return (dailyShop as unknown as { deps: { showcase: boolean } }).deps.showcase;
  };

  it("rolls the production odds with DEV_TOOLS alone", async () => {
    process.env.DEV_TOOLS = "1";
    delete process.env.DAILY_SHOP_SHOWCASE;
    expect(await showcaseOf()).toBe(false);
  });

  it("rolls the showcase with DEV_TOOLS and DAILY_SHOP_SHOWCASE=1", async () => {
    process.env.DEV_TOOLS = "1";
    process.env.DAILY_SHOP_SHOWCASE = "1";
    expect(await showcaseOf()).toBe(true);
  });
});
