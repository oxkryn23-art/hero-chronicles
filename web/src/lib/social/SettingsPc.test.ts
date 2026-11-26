/**
 * Settings on the PC layout: the kit's small centred window (Modal `kit` +
 * autoSize), every control still pressing what it pressed, and the delete dialog
 * in the same frame. The phone's window stays as it was. Measuring is what makes
 * the window appear, so these tests give the content a size, which jsdom has not.
 */
import { render, fireEvent, within, waitFor } from "@testing-library/svelte";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Settings from "./Settings.svelte";
import { installPcLayout, PC_QUERY } from "../pcLayout";
import { DELETE_WIN, DELETE_WIN_PC, PAD, PC_CONTENT_W } from "./settingsLayout";
import { DESIGN_W } from "../ui/designSpace";
import type { AccountView } from "../api";

const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : k === "measureText" ? () => ({ width: 10 }) : anything),
  apply: () => anything,
});
let realGetContext: typeof HTMLCanvasElement.prototype.getContext;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
const realWidth = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth")!;
const realHeight = Object.getOwnPropertyDescriptor(Element.prototype, "clientHeight")!;
beforeAll(() => {
  realGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
  Object.defineProperty(Element.prototype, "clientWidth", { configurable: true, get: () => PC_CONTENT_W });
  Object.defineProperty(Element.prototype, "clientHeight", { configurable: true, get: () => 400 });
});
afterAll(() => {
  HTMLCanvasElement.prototype.getContext = realGetContext;
  Object.defineProperty(Element.prototype, "clientWidth", realWidth);
  Object.defineProperty(Element.prototype, "clientHeight", realHeight);
});

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => pc(false));

const account = { id: "me", name: "Me", publicCode: "AB12-CD34", devTools: false } as unknown as AccountView;

describe("Settings on the PC layout", () => {
  it("stands in the kit's window, small and centred, its controls in the kit's frames", async () => {
    pc(true);
    const { container } = render(Settings, { props: { account } as never });
    await waitFor(() => expect(container.querySelector(".pc-win")).not.toBeNull());
    const win = container.querySelector(".pc-win") as HTMLElement;
    const w = PC_CONTENT_W + PAD.side * 2;
    expect(win.style.width).toBe(`${w}px`);
    expect(win.style.left).toBe(`${Math.round((DESIGN_W - w) / 2)}px`);
    const signOut = within(container).getByRole("button", { name: "SIGN OUT" });
    expect(signOut.querySelector(".ui-kit-btn"), "a CSS line, not a 9-slice").not.toBeNull();
  });

  it("has no legal links", async () => {
    for (const on of [true, false]) {
      pc(on);
      const { container, unmount } = render(Settings, { props: { account } as never });
      expect(container.querySelector('a[href="/terms"], a[href="/privacy"]')).toBeNull();
      expect(container.textContent).not.toMatch(/Terms of Use|Privacy Policy/);
      unmount();
    }
  });

  it("closes by its X, and goes back to the Profile it came from", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const onBack = vi.fn();
    const { container } = render(Settings, { props: { account, onNavigate, onBack } as never });
    await waitFor(() => expect(container.querySelector(".pc-win")).not.toBeNull());
    expect(container.querySelector('[aria-label="Back to the village"]'), "no house").toBeNull();
    await fireEvent.click(container.querySelector('[aria-label="Close"]')!);
    expect(onNavigate).toHaveBeenCalledWith("village");
    await fireEvent.click(container.querySelector('.pc-win-head [aria-label="Back"]')!);
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("SIGN OUT asks first, and signs out only on the confirm", async () => {
    pc(true);
    const onSignOut = vi.fn();
    const { container } = render(Settings, { props: { account, onSignOut } as never });
    const view = within(container);
    expect(view.getByText(/You play as a guest/)).toBeTruthy();
    await fireEvent.click(view.getByRole("button", { name: "SIGN OUT" }));
    expect(onSignOut).not.toHaveBeenCalled();
    await fireEvent.click(within(document.body).getByRole("button", { name: "CANCEL" }));
    expect(onSignOut).not.toHaveBeenCalled();
    await fireEvent.click(view.getByRole("button", { name: "SIGN OUT" }));
    const signOuts = within(document.body).getAllByRole("button", { name: "SIGN OUT" });
    await fireEvent.click(signOuts[signOuts.length - 1]!);
    expect(onSignOut).toHaveBeenCalledOnce();
  });

  it("opens the delete dialog in the kit's frame, on no blur of its own, at its PC size", async () => {
    pc(true);
    const { container, getByText } = render(Settings, { props: { account, onDeleteAccount: () => Promise.resolve({ confirmPhrase: "DELETE" }) } as never });
    await fireEvent.click(getByText("Delete account"));
    const frame = container.querySelector(".st-deletelayer .pc-win-frame") as HTMLElement;
    expect(frame.style.height).toBe(`${DELETE_WIN_PC.h}px`);
    // pcKit.css blurs a layer whose stage's own child is a .pc-win: this dialog has no dim.
    expect(container.querySelector(".st-deletelayer .ui-stage > .pc-win")).toBeNull();
    expect(within(frame).getByRole("button", { name: "Cancel" }).querySelector(".ui-kit-btn")).not.toBeNull();
  });

  it("keeps its own text at the kit's floor", () => {
    const src = readFileSync(resolve(process.cwd(), "src/lib/social/Settings.svelte"), "utf8");
    const css = src.slice(src.indexOf("/* The PC layout: the kit's lines"), src.indexOf(".st-deletelayer {"));
    const sizes = [...css.matchAll(/font-size: (\d+)px|font: \d+ (\d+)px/g)].map((m) => Number(m[1] ?? m[2]));
    expect(sizes.length).toBeGreaterThan(5);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
  });
});

describe("Settings off the PC layout", () => {
  it("keeps the old frame and the house, its controls and its delete dialog unchanged", async () => {
    pc(false);
    const { container, getByText } = render(Settings, { props: { account, onDeleteAccount: () => Promise.resolve({ confirmPhrase: "DELETE" }) } as never });
    await waitFor(() => expect(container.querySelector('[aria-label="Back to the village"]')).not.toBeNull());
    expect(container.querySelector(".pc-win")).toBeNull();
    expect(container.querySelector(".st-pc")).toBeNull();
    expect(container.querySelector(".ui-kit-btn")).toBeNull();
    await fireEvent.click(getByText("Delete account"));
    expect(container.querySelector(".st-deletelayer .pc-win-frame")).toBeNull();
    const panel = [...container.querySelectorAll<HTMLElement>(".st-deletelayer .ui-box")].find((b) => b.style.width === `${DELETE_WIN.w}px`);
    expect(panel?.style.height).toBe(`${DELETE_WIN.h}px`);
  });
});
