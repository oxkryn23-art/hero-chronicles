/**
 * A window opened from an Arena gate closes back to the Arena (arenaReturn.ts),
 * and App wires it where every close passes: closeScreen. The wiring is read
 * from App's source (App mounts nowhere in a test), as sceneMusicTiming.test.ts
 * reads it.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { arenaReturn } from "./arenaReturn";

const app = readFileSync(resolve(process.cwd(), "src", "App.svelte"), "utf8");
const world = readFileSync(resolve(process.cwd(), "src", "lib", "WorldMapScene.svelte"), "utf8");

describe("back to the Arena", () => {
  it("the window a gate opened closes to the Arena, once", () => {
    const r = arenaReturn();
    r.opened("shop");
    expect(r.closing("shop")).toBe(true);
    expect(r.closing("shop")).toBe(false); // the next Shop, opened from the village, closes to the village
  });

  it("another screen, or any other way somewhere, closes to the village", () => {
    const r = arenaReturn();
    r.opened("ranking");
    expect(r.closing("profile")).toBe(false); // a player's profile opened from Ranking
    r.opened("event");
    r.forget(); // the HUD's menu, a hotkey
    expect(r.closing("event")).toBe(false);
    expect(arenaReturn().closing("shop")).toBe(false);
  });

  it("App: the three gates open through fromArena, closeScreen asks and reopens the Arena, onNav forgets", () => {
    for (const gate of [`onArenaShop={() => void fromArena("shop"`, `onLeaderboard={() => void fromArena("ranking")}`, `onTrial={() => void fromArena("event")}`]) {
      expect(app).toContain(gate);
    }
    const close = app.slice(app.indexOf("function closeScreen()"), app.indexOf("function closeScreen()") + 1000);
    // asked before the screen is cleared: it is the open screen it asks about
    expect(close.indexOf("const backToArena = arenaBack.closing(activeScreen);")).toBeGreaterThan(-1);
    expect(close.indexOf("const backToArena = arenaBack.closing(activeScreen);")).toBeLessThan(close.indexOf("activeScreen = null;"));
    expect(close).toContain(`if (backToArena) void onNav("dungeons", { adventureView: "arenamodes" });`);
    const nav = app.slice(app.indexOf("async function onNav("), app.indexOf("async function onNav(") + 800);
    expect(nav).toContain("arenaBack.forget();");
  });

  it("WorldMapScene hands the scene the islands to light: those with a card, and Nelychbo", () => {
    expect(world).toContain("new Set([...Object.keys(hoverInfo), ...HOVER_LIT])");
    expect(world).toContain("scene.lightOnHover = lit();");
  });
});
