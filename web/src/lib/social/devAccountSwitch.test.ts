/**
 * Settings' DEV row: the switch to the `dev` account and back.
 *
 * The row must not exist without DEV_TOOLS (account.devTools false), and the
 * switch must never lose the account it switched away from — a guest has no
 * other way back in than the token it parks.
 */
import { render, screen } from "@testing-library/svelte";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Settings from "./Settings.svelte";
import type { AccountView } from "../api";
import { switchToDev, backToPrevious, previousSession, PREVIOUS_SESSION_KEY } from "./devAccountSwitch";

function memoryStore() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const account = (over: Partial<AccountView>) =>
  ({ id: "guest:abc", name: "sdaggsdas", devTools: false,
     publicCode: "X1", ...over }) as AccountView;

describe("Settings DEV row", () => {
  // jsdom has no ResizeObserver; the window's Modal observes its own size.
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is absent without DEV_TOOLS", () => {
    render(Settings, { props: { account: account({ devTools: false }), hasPreviousAccount: true } });
    expect(screen.queryByText("DEV")).toBeNull();
    expect(screen.queryByRole("button", { name: /LOG IN AS DEV/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Back to previous account/ })).toBeNull();
  });

  it("offers the dev login with DEV_TOOLS", () => {
    render(Settings, { props: { account: account({ devTools: true }) } });
    expect(screen.getByRole("button", { name: /LOG IN AS DEV/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Back to previous account/ })).toBeNull();
  });

  it("on the dev account offers only the way back", () => {
    render(Settings, { props: { account: account({ id: "dev", devTools: true }), hasPreviousAccount: true } });
    expect(screen.queryByRole("button", { name: /LOG IN AS DEV/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Back to previous account/ })).toBeTruthy();
  });
});

describe("switchToDev / backToPrevious", () => {
  it("parks the guest's token and brings it back", async () => {
    const storage = memoryStore();
    let live: string | null = "guest-token";
    const setSession = (t: string) => { live = t; };
    await switchToDev({ storage, current: live, currentAccountId: "guest:abc",
      login: async () => ({ token: "dev-token" }), setSession });
    expect(live).toBe("dev-token");
    expect(previousSession(storage)).toBe("guest-token");

    expect(backToPrevious(storage, setSession)).toBe(true);
    expect(live).toBe("guest-token");
    expect(storage.getItem(PREVIOUS_SESSION_KEY)).toBeNull();
  });

  it("switching again from dev keeps the real account parked", async () => {
    const storage = memoryStore();
    storage.setItem(PREVIOUS_SESSION_KEY, "guest-token");
    await switchToDev({ storage, current: "dev-token", currentAccountId: "dev",
      login: async () => ({ token: "dev-token-2" }), setSession: () => {} });
    expect(previousSession(storage)).toBe("guest-token");
  });

  it("a failed login parks nothing and keeps the session", async () => {
    const storage = memoryStore();
    let live = "guest-token";
    await expect(switchToDev({ storage, current: live, currentAccountId: "guest:abc",
      login: async () => { throw new Error("HTTP 404"); }, setSession: (t) => { live = t; } })).rejects.toThrow();
    expect(live).toBe("guest-token");
    expect(previousSession(storage)).toBeNull();
  });

  it("nothing parked: going back does nothing", () => {
    let called = false;
    expect(backToPrevious(memoryStore(), () => { called = true; })).toBe(false);
    expect(called).toBe(false);
  });
});
