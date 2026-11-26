/**
 * A region fight waits for the published scenes before it reads one
 * (2026-10-19). They are fetched on the way into Adventure and were never
 * awaited: a fight started before the 2 MB answer landed - or with no visit to
 * Adventure in the session - was drawn on Sprite Lab's default map, the
 * cathedral 1-1 stood on until 2a031ea7, while the server fought the published
 * roster. App's startBattle is a closure over the whole app, so this reads it.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const app = readFileSync(resolve(__dirname, "../App.svelte"), "utf8");
const body = (() => {
  const at = app.indexOf("async function startBattle(");
  return app.slice(at, app.indexOf("async function climbTower(", at));
})();

describe("a region fight's scene", () => {
  it("is read only after the published scenes have arrived, or a bounded wait", () => {
    const wait = body.indexOf("if (official) await Promise.race([warmOfficialScenes(), delay(SCENES_WAIT_MS)]);");
    const read = body.indexOf("readOfficialScene(`${official.region}-${official.location}-1`)");
    expect(wait).toBeGreaterThan(0);
    expect(read).toBeGreaterThan(wait);
  });

  it("waits a bounded time, with the loading screen up", () => {
    expect(Number(/const SCENES_WAIT_MS = (\d+);/.exec(app)?.[1])).toBeGreaterThan(0);
    expect(body.indexOf('phase = "loading";')).toBeLessThan(body.indexOf("warmOfficialScenes()"));
  });
});
