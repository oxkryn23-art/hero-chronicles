import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The developer, 2026-10-12: a scene's music starts once its loading screen has
// GONE - the battle, the Adventure map and the village - not under it. App's
// one music effect decides; the loading screens say when they have gone
// (Loading's `done` -> `onFinished`). Read from the source because the effect
// is App's and App is not mountable in a unit test.
const app = readFileSync(resolve(process.cwd(), "src", "App.svelte"), "utf8");
const adventure = readFileSync(resolve(process.cwd(), "src", "lib", "Adventure.svelte"), "utf8");
const effect = (() => {
  const from = app.indexOf("$effect(() => {\r\n    if (phase === \"battle\")") >= 0
    ? app.indexOf("$effect(() => {\r\n    if (phase === \"battle\")")
    : app.indexOf("$effect(() => {\n    if (phase === \"battle\")");
  return app.slice(from, app.indexOf("});", from));
})();

describe("a scene's music waits for its loading screen to go", () => {
  it("has the music effect to read", () => {
    expect(effect.length).toBeGreaterThan(100);
  });

  it("the combat track starts only once the battle's cover is gone, unless it is already playing", () => {
    expect(effect).toMatch(/if \(!battleWarming\) playMusic\("music\.combat"\)/);
    expect(effect).toMatch(/else if \(currentMusic\(\) !== "music\.combat"\) stopMusic\(\)/);
    // the cover goes only through the screen's own end
    expect(app).toMatch(/function warmFinished\(\)[\s\S]*?battleWarming = false/);
  });

  it("the world map's track waits for the map's cover to have gone", () => {
    // ...and for the camera's move onto it, on the map in the village (never true anywhere else)
    expect(effect).toMatch(/else if \(advMapShown && !\$mapFlying\) playMusic\("music\.worldmap"\)/);
    expect(app).toContain('advMapShown = !l && activeScreen === "dungeons"');
    // the map's cover reports itself gone at its end, not when the scene is up
    expect(adventure).toContain("done={mapReady}");
    expect(adventure).toContain("onFinished={() => (mapLoading = false)}");
    expect(adventure).toContain("onReady={() => (mapReady = true)}");
    expect(adventure).not.toContain("onReady={() => (mapLoading = false)}");
  });

  it("an unlock reveal on the map waits for the cover too - it is meant to be seen", () => {
    expect(adventure).toContain("if (!worldApi || mapLoading || (sharedMap && get(mapFlying))) return;");
  });

  it("the village's track waits for the village to be drawn and its cover to be gone", () => {
    expect(effect).toMatch(/if \(villageDrawn && !villageWarming\) playMusic\("music\.village"\)/);
    expect(app).toContain("onVillageReady={villageReady}");
    expect(app).toContain("onFinished={villageWarmFinished}");
    expect(app).toMatch(/function villageWarmFinished\(\)[\s\S]*?villageWarming = false/);
    expect(app).toMatch(/\$effect\(\(\) => \{ if \(phase !== "home" && !portPhase\) villageDrawn = false; \}\)/);
  });
});
