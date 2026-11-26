import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { render } from "@testing-library/svelte";
import { tick } from "svelte";
import Loading from "./Loading.svelte";
import { FINISH, finishFill, finishFillMs, finishTotalMs } from "./loadingRing";

// The loading screen is one design wherever the game loads (2026-10-11): a gold
// line across the middle. What it must keep saying is how far along the load
// is - and, when the caller does not know, that it does not.
describe("the loading line", () => {
  it("fills as far as the caller says, and prints it", () => {
    const { container } = render(Loading, { props: { message: "Entering battle…", progress: 0.37 } });
    const bar = container.querySelector<HTMLElement>('[role="progressbar"]')!;
    expect(bar.getAttribute("aria-valuenow")).toBe("37");
    expect(container.querySelector<HTMLElement>(".fill")!.style.width).toBe("37%");
    expect(container.querySelector(".pct")?.textContent).toBe("37%");
    expect(bar.classList.contains("indeterminate")).toBe(false);
  });

  it("claims no number when the caller has none", () => {
    const { container } = render(Loading, { props: { message: "Loading…" } });
    const bar = container.querySelector<HTMLElement>('[role="progressbar"]')!;
    expect(bar.hasAttribute("aria-valuenow")).toBe(false);
    expect(container.querySelector(".pct")).toBeNull();
    expect(bar.classList.contains("indeterminate")).toBe(true);
  });
});

// The developer, 2026-10-12: a window shows the same look inside its own panel,
// and the page is never blank before JS mounts.
// Files are read from the web package root, where vitest runs.
describe("the one loading look, everywhere", () => {
  it("draws inside a window's panel: the same line, no tips, no full-screen backdrop", () => {
    const { container } = render(Loading, { props: { message: "Loading market…", inline: true } });
    expect(container.querySelector(".loading")!.classList.contains("inline")).toBe(true);
    expect(container.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(container.querySelector(".tipbox")).toBeNull();
  });

  // The developer, 2026-11-05: the splash is the loading look itself and stays over the app until its first real
  // screen is drawn - main.ts no longer takes it down; App.svelte finishes it (lib/boot/bootSplash.ts). What it
  // inlines and how it moves: lib/boot/bootLook.test.ts and bootSplash.test.ts.
  it("main.ts moves the splash's line on and leaves it up; App.svelte ends it once a first screen is drawn", () => {
    const main = readFileSync("src/main.ts", "utf8");
    const app = readFileSync("src/App.svelte", "utf8");
    expect(main).not.toMatch(/getElementById\("boot-splash"\)\?\.remove\(\)/);
    expect(main).toMatch(/splashStage\(APP_STAGE\.floor, APP_STAGE\.ceiling, APP_STAGE\.text\)/);
    expect(app).toMatch(/onDrawn=\{\(\) => \(landingDrawn = true\)\}/);
    expect(app.match(/finishSplash\(\)/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it("the full screen has the landing's painting, title and mist; a window's panel does not", () => {
    const full = render(Loading, { props: { message: "Loading…" } }).container;
    const screen = full.querySelector<HTMLElement>(".loading")!;
    expect(screen.classList.contains("bl")).toBe(true);
    expect(full.querySelector("img.bl-plate")!.getAttribute("src")).toBe("/landing/v2/plate-1920.jpg");
    expect(full.querySelector(".bl-title svg text")!.textContent).toBe("HERO CHRONICLES");
    expect(full.querySelectorAll(".bl-mist .bl-fog").length).toBe(4);
    const panel = render(Loading, { props: { message: "Loading…", inline: true } }).container;
    expect(panel.querySelector(".bl-scene, img, .bl-mist")).toBeNull();
    expect(panel.querySelector(".loading")!.classList.contains("bl")).toBe(false);
  });
});

// The developer, 2026-10-12: a loading screen runs to 100% and goes, and only
// THEN does what it covered begin - a battle's location title and its sound, a
// scene's music. It used to vanish wherever the line was, with the title
// already coming up under it.
describe("how a loading screen ends", () => {
  afterEach(() => vi.useRealTimers());

  it("the run to 100% ends exactly at 1, from wherever the line is", () => {
    for (const from of [0, 0.3, 0.97, 1]) {
      expect(finishFill(from, finishFillMs(from))).toBe(1);
      expect(finishFill(from, 0)).toBeCloseTo(from, 9);
      expect(finishFill(from, finishFillMs(from) / 2)).toBeGreaterThanOrEqual(from);
    }
    expect(finishFillMs(0)).toBe(FINISH.FILL_MS);
    expect(finishFillMs(1)).toBe(FINISH.MIN_FILL_MS);
  });

  it("is not finished until it is told, however long it waits", async () => {
    vi.useFakeTimers();
    const onFinished = vi.fn();
    render(Loading, { props: { message: "Entering battle…", progress: 0.4, onFinished } });
    vi.advanceTimersByTime(60_000);
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("told it is done: shows 100%, fades, and only then hands over - once", async () => {
    vi.useFakeTimers();
    const onFinished = vi.fn();
    const { container, rerender } = render(Loading, { props: { message: "Entering battle…", progress: 0.4, onFinished } });
    await rerender({ message: "Entering battle…", progress: 0.4, onFinished, done: true });
    const root = container.querySelector(".loading")!;
    const total = finishTotalMs(0.4);

    vi.advanceTimersByTime(finishFillMs(0.4) + FINISH.HOLD_MS - 1);
    await tick();
    expect(root.classList.contains("fading"), "still at full, not fading yet").toBe(false);
    expect(onFinished).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await tick();
    expect(root.classList.contains("fading")).toBe(true);
    expect(onFinished).not.toHaveBeenCalled();

    vi.advanceTimersByTime(total - (finishFillMs(0.4) + FINISH.HOLD_MS));
    await tick();
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".pct")?.textContent).toBe("100%");

    vi.advanceTimersByTime(10_000);
    expect(onFinished).toHaveBeenCalledTimes(1);
  });

  it("a screen with no number still ends on a full line", async () => {
    vi.useFakeTimers();
    const onFinished = vi.fn();
    const { container } = render(Loading, { props: { message: "Loading adventure…", done: true, onFinished } });
    vi.advanceTimersByTime(finishTotalMs(0));
    await tick();
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".pct")?.textContent).toBe("100%");
  });
});
