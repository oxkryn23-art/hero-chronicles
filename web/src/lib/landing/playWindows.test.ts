/** The name window's way back (playWindows.ts): the browser's Back closes it. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { backCloses } from "./playWindows";

/** A history with Back that fires popstate later, as a browser does. */
function fakeWindow() {
  const entries: unknown[] = [null];
  let at = 0;
  const listeners = new Set<() => void>();
  const pending: (() => void)[] = [];
  const win = {
    history: {
      get state() { return entries[at]; },
      get length() { return entries.length; },
      pushState(data: unknown) { entries.splice(at + 1); entries.push(data); at++; },
      back() { pending.push(() => { if (at > 0) { at--; for (const l of [...listeners]) l(); } }); },
    },
    addEventListener: (_: "popstate", fn: () => void) => listeners.add(fn),
    removeEventListener: (_: "popstate", fn: () => void) => listeners.delete(fn),
    /** the browser's own Back button */
    pressBack() { win.history.back(); win.flush(); },
    flush() { while (pending.length) pending.shift()!(); },
    get at() { return at; },
  };
  return win;
}

describe("backCloses", () => {
  it("Back closes the open window and stays on the page", () => {
    const win = fakeWindow();
    let closed = 0;
    const b = backCloses(win, () => closed++);
    b.set(true);
    expect(win.at).toBe(1);
    win.pressBack();
    expect(closed).toBe(1);
    expect(win.at).toBe(0);
    b.set(false); // the app then says the window is gone: nothing more is taken off
    win.flush();
    expect(win.at).toBe(0);
  });

  it("a window closed any other way takes its entry back off, and that Back is not a second close", () => {
    const win = fakeWindow();
    let closed = 0;
    const b = backCloses(win, () => closed++);
    b.set(true);
    b.set(false);
    win.flush();
    expect(win.at).toBe(0);
    expect(closed).toBe(0);
  });

  it("a window said open twice keeps one entry, and Back then closes it", () => {
    const win = fakeWindow();
    let closed = 0;
    const b = backCloses(win, () => closed++);
    b.set(true);
    b.set(true);
    expect(win.at).toBe(1);
    win.pressBack();
    expect(closed).toBe(1);
  });

  it("a Back of someone else's entry (no window open) closes nothing", () => {
    const win = fakeWindow();
    let closed = 0;
    backCloses(win, () => closed++);
    win.history.pushState({ other: true });
    win.pressBack();
    expect(closed).toBe(0);
  });
});

describe("App wires it", () => {
  const app = readFileSync(resolve(process.cwd(), "src", "App.svelte"), "utf8");
  it("the name window gets its way back, and Back is ours exactly while it is open", () => {
    expect(app).toMatch(/<NameEntry [^>]*onClose=\{closeNameWindow\}/);
    expect(app).toMatch(/playBack\.set\(phase === "name"\)/);
  });
});
