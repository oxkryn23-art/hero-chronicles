/**
 * The release build's dev-screen check (web/devOnlyModules.ts).
 *
 * The real proof is the build itself - `npm run build:release` fails while a
 * dev screen is in the bundle. These pin the parts a build cannot show: that
 * every listed path still exists (a renamed screen would silently drop out of
 * the check), and that the plugin refuses only in release mode.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEV_ONLY_MODULES, RELEASE_MODE, debugHandlesIn, devOnlyModulesIn, refuseDevOnlyModules } from "../../devOnlyModules";

const WEB = resolve(__dirname, "..", "..");

/** Runs the plugin over a fake bundle holding `ids`; returns the error, if any. */
function run(mode: string, modules: Record<string, number>, code = ""): string | null {
  const plugin = refuseDevOnlyModules();
  plugin.configResolved({ mode });
  const bundle = {
    "assets/index.js": {
      type: "chunk",
      code,
      modules: Object.fromEntries(Object.entries(modules).map(([id, renderedLength]) => [id, { renderedLength }])),
    },
  };
  try {
    plugin.generateBundle.call({ error: (m: string): never => { throw new Error(m); } }, {}, bundle);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

describe("dev-only modules", () => {
  it("every listed module exists", () => {
    for (const m of DEV_ONLY_MODULES) expect(existsSync(resolve(WEB, m)), m).toBe(true);
  });

  it("matches Rollup ids on either slash", () => {
    expect(devOnlyModulesIn(["C:\\x\\web\\src\\lib\\SpriteLab.svelte", "/srv/hc/web/src/lib/Battle.svelte"])).toEqual([
      "src/lib/SpriteLab.svelte",
    ]);
    expect(devOnlyModulesIn(["/a/web/src/lib/FlipTest.svelte?svelte&type=style&lang.css"])).toEqual(["src/lib/FlipTest.svelte"]);
  });

  it("a release build carrying one is refused, naming it", () => {
    const err = run(RELEASE_MODE, { "/r/web/src/main.ts": 100, "/r/web/src/lib/SpriteLab.svelte": 5000 });
    expect(err).toMatch(/src\/lib\/SpriteLab\.svelte/);
  });

  it("a module Rollup listed but rendered nothing of does not count", () => {
    expect(run(RELEASE_MODE, { "/r/web/src/lib/SpriteLab.svelte": 0 })).toBeNull();
  });

  it("any other mode is left alone", () => {
    expect(run("production", { "/r/web/src/lib/SpriteLab.svelte": 5000 })).toBeNull();
  });
});

describe("debug handles", () => {
  it("finds every window.__name assignment, minified or not, and no delete or comparison", () => {
    const code = 'window.__battleSprites={game:a},x=1;window.__chest = g;delete window.__worldmap;if(window.__app==null)y();window.__x$1=2';
    expect(debugHandlesIn(code)).toEqual(["__battleSprites", "__chest", "__x$1"]);
  });

  it("leaves the libraries' own version marks alone", () => {
    expect(debugHandlesIn('window.__THREE__="160";window.__svelte??={};(window.__svelte.v??=new Set).add("5")')).toEqual([]);
    expect(debugHandlesIn('window.__THREE__="160";window.__three=1')).toEqual(["__three"]);
  });

  it("a release build carrying one is refused, naming it", () => {
    expect(run(RELEASE_MODE, { "/r/web/src/main.ts": 100 }, "window.__village=e;")).toMatch(/window\.__village/);
    expect(run(RELEASE_MODE, { "/r/web/src/main.ts": 100 }, "typeof window<\"u\"&&delete window.__summonScene")).toBeNull();
    expect(run("production", { "/r/web/src/main.ts": 100 }, "window.__village=e;")).toBeNull();
  });
});
