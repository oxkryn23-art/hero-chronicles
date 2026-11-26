import { describe, it, expect } from "vitest";
import { wantsPcLayout, installPcLayout, pcLayoutActive, pcHudBeside, pcHudMenu, PC_QUERY, PC_HUD, PC_ADVENTURE_INSETS } from "./pcLayout";

/** A matchMedia that answers `matches` for the PC layout's own query only, and can flip it. */
function media(on: boolean) {
  const listeners: Array<() => void> = [];
  const mq = {
    get matches() { return on; },
    media: PC_QUERY,
    addEventListener: (_: string, f: () => void) => listeners.push(f),
    removeEventListener: () => {},
  };
  return {
    win: { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false, addEventListener() {}, removeEventListener() {} }) } as unknown as Window,
    flip(v: boolean) { on = v; listeners.forEach((f) => f()); },
  };
}

describe("who gets the PC layout", () => {
  it("is a mouse with room for it, and never the phone's landscape stage", () => {
    expect(wantsPcLayout(media(true).win, false)).toBe(true);
    expect(wantsPcLayout(media(false).win, false)).toBe(false);
    // The stage plays the desktop's old screen scaled down - it never gets the PC layout,
    // whatever the media query says (a tablet with a trackpad reports a fine pointer).
    expect(wantsPcLayout(media(true).win, true)).toBe(false);
  });

  it("asks for hover, a fine pointer and the minimum window in one query", () => {
    expect(PC_QUERY).toContain("(hover: hover)");
    expect(PC_QUERY).toContain("(pointer: fine)");
    expect(PC_QUERY).toMatch(/min-width: \d+px/);
    expect(PC_QUERY).toMatch(/min-height: \d+px/);
  });
});

describe("html.pc follows the window", () => {
  it("is set while the query matches and taken off when the window shrinks below it", () => {
    const m = media(true);
    const stop = installPcLayout(document, m.win);
    expect(document.documentElement.classList.contains("pc")).toBe(true);
    expect(pcLayoutActive()).toBe(true);
    m.flip(false);
    expect(document.documentElement.classList.contains("pc")).toBe(false);
    expect(pcLayoutActive()).toBe(false);
    m.flip(true);
    expect(document.documentElement.classList.contains("pc")).toBe(true);
    stop();
    m.flip(false);
    document.documentElement.classList.remove("pc");
  });
});

describe("which screens keep the PC HUD (pcHudBeside, App's pcHudShown)", () => {
  const s = { heroesWindow: true, adventureLoading: false };
  it("keeps it over every view of Adventure once the map is up - the developer's 2026-10-18 call", () => {
    expect(pcHudBeside("dungeons", s)).toBe(true);
    // not over its loading cover: the HUD comes with the map, as with the village
    expect(pcHudBeside("dungeons", { ...s, adventureLoading: true })).toBe(false);
  });
  it("keeps it in the village and beside a window, and gives way to every other screen", () => {
    expect(pcHudBeside(null, s)).toBe(true);
    expect(pcHudBeside("shop", s)).toBe(true);
    expect(pcHudBeside("character", s)).toBe(true);
    expect(pcHudBeside("character", { ...s, heroesWindow: false })).toBe(false);
    expect(pcHudBeside("a-screen-that-is-no-window", s)).toBe(false);
  });
  it("draws its side menu everywhere but over Adventure, which keeps the top bar alone (the developer, 2026-10-19)", () => {
    expect(pcHudMenu("dungeons")).toBe(false);
    for (const t of [null, "shop", "character", "quests", "summon"]) expect(pcHudMenu(t), String(t)).toBe(true);
    // Adventure's windows keep clear of the bar only
    expect(PC_ADVENTURE_INSETS.top).toBeGreaterThan(PC_HUD.top);
    expect(PC_ADVENTURE_INSETS.left).toBeLessThan(PC_HUD.left);
  });
});
