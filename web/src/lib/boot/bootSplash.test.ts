/**
 * index.html's boot splash at work: public/boot-splash.js on the page's own markup, and the app's side of it
 * (bootSplash.ts) - the line follows the load, the end fades it away, the landing takes the mist over as it does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { FINISH } from "../loadingRing";
import { holdForSplash, takeMist, dropMist } from "../landing/mistKeeper";
import type { Mist } from "../landing/mist";

const SPLASH_JS = readFileSync("public/boot-splash.js", "utf8");
const FADE_MS = Number(SPLASH_JS.match(/FADE_MS = (\d+)/)![1]);
type Boot = { set(f: number | null, c: number | null, t?: string): void; shown(): number; finish(b?: boolean | (() => boolean)): void; onFade(cb: () => void): void };
const boot = () => (window as unknown as { __boot?: Boot }).__boot;

/** The page as index.html has it, before any script. */
function page() {
  const body = readFileSync("index.html", "utf8").match(/<!-- boot-splash -->([\s\S]*?)<!-- \/boot-splash -->/)![1]!;
  document.body.innerHTML = body.replace(/<script[\s\S]*?<\/script>/g, "") + '<div id="app"></div>';
}
const runSplashJs = () => new Function(SPLASH_JS)();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  delete (window as unknown as { __boot?: Boot }).__boot;
  page();
});
afterEach(() => {
  vi.useRealTimers();
  dropMist();
  document.body.innerHTML = "";
  delete (window as unknown as { __boot?: Boot }).__boot;
  vi.resetModules();
});

describe("boot-splash.js", () => {
  it("before the app says anything the line creeps toward the script's stage and no further; then it follows the app", () => {
    runSplashJs();
    const el = document.getElementById("boot-splash")!;
    vi.advanceTimersByTime(60_000);
    const p = Number(el.style.getPropertyValue("--p"));
    expect(p).toBeGreaterThan(0.3);
    expect(p).toBeLessThanOrEqual(0.5 * 0.85 + 1e-9); // CREEP_SHARE of the script's stage, never its end
    expect(el.querySelector(".bl-pct")!.textContent).toBe(`${Math.round(boot()!.shown() * 100)}%`);
    boot()!.set(0.5, 0.9, "Summoning heroes…");
    vi.advanceTimersByTime(2000);
    expect(Number(el.style.getPropertyValue("--p"))).toBeGreaterThan(0.5);
    expect(el.querySelector(".bl-msg")!.textContent).toBe("Summoning heroes…");
    // never backwards: a later, smaller number is ignored
    const before = boot()!.shown();
    boot()!.set(0.1, 0.2);
    vi.advanceTimersByTime(500);
    expect(boot()!.shown()).toBeGreaterThanOrEqual(before);
  });

  it("finish: 100 %, a hold, the fade (the screen under it told as it starts), then gone - and pressable from the start", () => {
    runSplashJs();
    const el = document.getElementById("boot-splash")!;
    const faded = vi.fn();
    boot()!.onFade(faded);
    boot()!.finish();
    expect(el.classList.contains("bl-free")).toBe(true);
    vi.advanceTimersByTime(FINISH.FILL_MS + FINISH.HOLD_MS - 1);
    expect(faded).not.toHaveBeenCalled();
    expect(el.classList.contains("bl-out")).toBe(false);
    vi.advanceTimersByTime(1);
    expect(faded).toHaveBeenCalledTimes(1);
    expect(el.classList.contains("bl-out")).toBe(true);
    expect(el.classList.contains("bl-bare")).toBe(false);
    expect(document.getElementById("boot-splash")).not.toBeNull();
    vi.advanceTimersByTime(FADE_MS);
    expect(document.getElementById("boot-splash")).toBeNull();
    expect(el.querySelector(".bl-pct")!.textContent).toBe("100%");
  });

  it("bare: the screen under it draws the same picture and mist - only the shade and the words fade", () => {
    runSplashJs();
    const el = document.getElementById("boot-splash")!;
    boot()!.finish(() => true);
    vi.advanceTimersByTime(FINISH.FILL_MS + FINISH.HOLD_MS);
    expect(el.classList.contains("bl-bare")).toBe(true);
  });
});

describe("bootSplash.ts", () => {
  it("calls made before boot-splash.js has run wait for it, then reach it in order", async () => {
    const { splashStage, finishSplash } = await import("./bootSplash");
    splashStage(0.5, 0.9, "Summoning heroes…");
    finishSplash();
    expect(boot()).toBeUndefined();
    runSplashJs();
    vi.advanceTimersByTime(40);
    expect(document.querySelector(".bl-msg")!.textContent).toBe("Summoning heroes…");
    vi.advanceTimersByTime(FINISH.FILL_MS + FINISH.HOLD_MS + FADE_MS + 50);
    expect(document.getElementById("boot-splash")).toBeNull();
  });

  it("without boot-splash.js at all the splash still goes, rather than cover the game for good", async () => {
    const { finishSplash, NO_SCRIPT_MS } = await import("./bootSplash");
    finishSplash();
    vi.advanceTimersByTime(NO_SCRIPT_MS - 100);
    expect(document.getElementById("boot-splash")).not.toBeNull();
    vi.advanceTimersByTime(200);
    expect(document.getElementById("boot-splash")).toBeNull();
  });

  it("goes bare only when its WebGL mist is all in - and frees that mist for the landing as it fades", async () => {
    const { finishSplash } = await import("./bootSplash");
    runSplashJs();
    const canvas = document.createElement("canvas");
    document.querySelector(".bl-scene")!.appendChild(canvas);
    const mist = { element: canvas, loaded: true, fade: 0.4, stop: vi.fn(), start: vi.fn(), destroy: vi.fn() } as unknown as Mist;
    holdForSplash(mist);
    expect(takeMist()).toBeNull(); // the splash shows it: nobody takes it yet
    finishSplash();
    vi.advanceTimersByTime(FINISH.FILL_MS + FINISH.HOLD_MS);
    expect(document.getElementById("boot-splash")!.classList.contains("bl-bare")).toBe(false); // 0.4 in: the whole splash fades
    expect(takeMist()).toBe(mist); // free now
  });

  it("all in: bare", async () => {
    const { finishSplash } = await import("./bootSplash");
    runSplashJs();
    const canvas = document.createElement("canvas");
    document.querySelector(".bl-scene")!.appendChild(canvas);
    holdForSplash({ element: canvas, loaded: true, fade: 1, stop() {}, start() {}, destroy() {} } as unknown as Mist);
    finishSplash();
    vi.advanceTimersByTime(FINISH.FILL_MS + FINISH.HOLD_MS);
    expect(document.getElementById("boot-splash")!.classList.contains("bl-bare")).toBe(true);
  });
});
