/**
 * The map's closed regions are the server's switch, read - not a copy
 * (config.progression.comingSoonRegions, the developer 2026-11-12): Fenrirs is
 * shown, dark and tagged COMING SOON, and nothing on the map opens it.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { COMING_SOON, open, openRegions, taggedSoon } from "./comingSoon";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
// @ts-expect-error -- plain JS with no declarations, as MapLayer.svelte imports its neighbours
import { REGIONS, PLAQUES } from "./worldRegions.js";

describe("coming soon on the map", () => {
  it("is the server config's list itself", () => {
    expect(COMING_SOON).toBe(DEFAULT_CONFIG.progression.comingSoonRegions);
    expect([...COMING_SOON].sort()).toEqual(["hellvorge", "verdanthia", "windhaven"]);
  });

  it("the COMING SOON tag goes only on a plaque with a real name - Fenrirs; Windhaven's and Verdanthia's already read coming soon", () => {
    expect(COMING_SOON.filter(taggedSoon)).toEqual(["hellvorge"]);
    expect(taggedSoon("nelychbo"), "an open region gets no tag").toBe(false);
    const scene = readFileSync(resolve(__dirname, "../WorldMapScene.svelte"), "utf8");
    expect(scene).toContain("COMING_SOON.filter(taggedSoon)");
  });

  it("is still on the map, with a plaque for its tag", () => {
    for (const id of COMING_SOON) {
      expect(REGIONS.some((r: { id: string }) => r.id === id), id).toBe(true);
      expect((PLAQUES as Record<string, unknown>)[id], id).toBeTruthy();
    }
  });

  it("an old save's unlock of it is dropped; every other region kept", () => {
    expect(open("hellvorge")).toBe(false);
    expect(open("nelychbo")).toBe(true);
    expect(openRegions(["nelychbo", "hellvorge", "arena", "windhaven", "verdanthia"])).toEqual(["nelychbo", "arena"]);
  });

  it("the map wires it: the scene keeps it locked, the host opens nothing on it, the tag has no icon", () => {
    const scene = readFileSync(resolve(__dirname, "../WorldMapScene.svelte"), "utf8");
    expect(scene).toContain("openRegions(progress.unlocked ?? [])");
    // both places the scene's fly-in list is set: the live effect and the boot
    expect(scene).toContain("const ids = flyInto.filter(notComingSoon);");
    expect(scene).toContain("scene.flyInto = new Set(flyInto.filter(notComingSoon));");
    expect(scene).toMatch(/class="wmsoon"[^>]*>COMING SOON<\/div>/);
    const host = readFileSync(resolve(__dirname, "../Adventure.svelte"), "utf8");
    expect(host).toMatch(/function openIsland\(worldId: string\) \{[\s\S]{0,400}if \(!openRegion\(worldId\)\)/);
  });
});
