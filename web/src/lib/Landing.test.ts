/** Landing page (v2, the developer's reference of 2026-11-03): real stats, one PLAY, and nothing that points off the game. */

import { render, screen, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import Landing from "./Landing.svelte";

// The page's music, as a fake that counts the first press.
const music = vi.hoisted(() => ({ firstGesture: 0, on: true }));
vi.mock("./audio/landingMusic", () => ({
  landingMusic: () => ({
    get on() { return music.on; },
    arm() {}, leave() {}, toggle() { return music.on; },
    firstGesture() { music.firstGesture++; },
  }),
}));

const stats = { total: 24031, live: 1180 };
const noop = { onPlay: () => {} };

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => { localStorage.clear(); music.firstGesture = 0; music.on = true; });

describe("Landing page", () => {
  it("shows the title and the server's formatted counts", () => {
    render(Landing, { props: { stats, ...noop } });
    expect(screen.getByRole("heading", { level: 1, name: "Hero Chronicles" })).toBeTruthy();
    expect(screen.getByText(/24,031/).closest(".stat")?.textContent).toMatch(/24,031\s*TOTAL HEROES/);
    expect(screen.getByText(/1,180/).closest(".stat")?.textContent).toMatch(/1,180\s*LIVE PLAYERS/);
  });

  it("shows no counts at all until the server's arrive - never a stand-in number", () => {
    const { container } = render(Landing, { props: { stats: null, ...noop } });
    expect(container.querySelector(".stats")).toBeNull();
    expect(screen.queryByText(/LIVE PLAYERS|TOTAL HEROES/)).toBeNull();
  });

  it("every picture has its alt: the painting described, the title by name, the cut-out foreground empty", () => {
    const { container } = render(Landing, { props: { stats, ...noop } });
    const alts = [...container.querySelectorAll("img")].map((i) => [i.className, i.getAttribute("alt")]);
    expect(alts.every(([, a]) => a !== null)).toBe(true);
    expect(container.querySelector("img.plate")!.getAttribute("alt")).toMatch(/wanderer.*cathedral/);
    expect(container.querySelector("img.fore")!.getAttribute("alt")).toBe("");
  });

  it("a hidden tab pauses the page's animations, and a visible one runs them again", async () => {
    let state: DocumentVisibilityState = "visible";
    const spy = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
    const { container } = render(Landing, { props: { stats, ...noop } });
    const root = container.querySelector(".landing")!;
    expect(root.classList.contains("paused")).toBe(false);
    state = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    await tick();
    expect(root.classList.contains("paused")).toBe(true);
    state = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    await tick();
    expect(root.classList.contains("paused")).toBe(false);
    spy.mockRestore();
  });

  it("has one PLAY, as a guest, that fires its callback", async () => {
    let plays = 0;
    const { container } = render(Landing, { props: { stats: null, onPlay: () => plays++ } });
    const buttons = [...container.querySelectorAll("button.play")];
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent).toMatch(/PLAY\s*AS A GUEST/);
    await fireEvent.click(screen.getByRole("button", { name: /PLAY/ }));
    expect(plays).toBe(1);
    expect(container.querySelector("img.ph")).toBeNull();
  });

  it("PLAY waits while a game start is under way", async () => {
    let calls = 0;
    render(Landing, { props: { stats, busy: true, onPlay: () => calls++ } });
    const play = screen.getByRole("button", { name: /PLAY/ }) as HTMLButtonElement;
    expect(play.disabled).toBe(true);
    await fireEvent.click(play);
    expect(calls).toBe(0);
  });

  it("the top menu is the sound switch alone: no links, no footer", () => {
    for (const s of [stats, null]) {
      const { container, unmount } = render(Landing, { props: { stats: s, ...noop } });
      expect(container.querySelectorAll(".top nav > *")).toHaveLength(1);
      expect(screen.getByRole("button", { name: "Music" })).toBeTruthy();
      expect(container.querySelectorAll("a")).toHaveLength(0);
      unmount();
    }
  });
});

describe("the first press", () => {
  it("has no age window, and the music waits for the first press", async () => {
    render(Landing, { props: { stats, ...noop } });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(music.firstGesture).toBe(0);
    await fireEvent.pointerDown(document.querySelector(".scene")!);
    expect(music.firstGesture).toBe(1);
  });

  it("where there is no WebGL the mist is the CSS strips, never nothing", async () => {
    const { container } = render(Landing, { props: { stats, ...noop } });
    await tick();
    expect(container.querySelector("canvas.mist")).toBeNull();
    expect(container.querySelectorAll(".fogs .fog")).toHaveLength(3);
  });
});
