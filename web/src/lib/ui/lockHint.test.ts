/**
 * The locked-control standard (lockHint.ts): greyed, the press never reaches
 * the control's own handler, and the reason shows on hover, focus, a tap or a
 * long press - never as the red error toast.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { lockHint, firstLock, hideLockTip, LONG_PRESS_MS } from "./lockHint";

function mount(reason: string | null) {
  const host = document.createElement("div");
  host.id = "app";
  document.body.appendChild(host);
  const btn = document.createElement("button");
  host.appendChild(btn);
  const handler = vi.fn();
  // A listener on the ROOT, in the bubble phase - where Svelte 5 delegates
  // every `onclick`. The lock has to stop the press before it gets there.
  host.addEventListener("click", handler);
  const action = lockHint(btn, reason);
  return { host, btn, handler, action };
}

const tip = () => document.querySelector<HTMLElement>(".lock-tip");
const ptr = (type: string, pointerType: string) => {
  const e = new MouseEvent(type, { bubbles: true }) as MouseEvent & { pointerType: string };
  Object.defineProperty(e, "pointerType", { value: pointerType });
  return e;
};

afterEach(() => {
  hideLockTip();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("lockHint", () => {
  it("a locked control is greyed, aria-disabled, and its press reaches no handler", () => {
    const { btn, handler } = mount("Not enough gold");
    expect(btn.classList.contains("is-locked")).toBe(true);
    expect(btn.getAttribute("aria-disabled")).toBe("true");
    btn.click();
    expect(handler).not.toHaveBeenCalled();
  });

  it("an unlocked control presses as always", () => {
    const { btn, handler } = mount(null);
    expect(btn.classList.contains("is-locked")).toBe(false);
    expect(btn.hasAttribute("aria-disabled")).toBe(false);
    btn.click();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("leaves an aria-disabled it did not set alone (Box's plain disabled)", () => {
    const btn = document.createElement("button");
    btn.setAttribute("aria-disabled", "true");
    document.body.appendChild(btn);
    const a = lockHint(btn, null);
    expect(btn.getAttribute("aria-disabled")).toBe("true");
    a.update("Locked");
    a.update(null);
    expect(btn.getAttribute("aria-disabled")).toBe("true");
  });

  it("unlocks and locks again on update", () => {
    const { btn, handler, action } = mount("Locked");
    action.update(null);
    btn.click();
    expect(handler).toHaveBeenCalledTimes(1);
    action.update("Locked again");
    btn.click();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(btn.dataset.lockReason).toBe("Locked again");
  });

  it("a press on a locked control shows the reason as a tooltip", () => {
    const { btn } = mount("Needs 300 gold");
    btn.click();
    expect(tip()?.textContent).toBe("Needs 300 gold");
    expect(tip()?.hasAttribute("data-shown")).toBe(true);
    expect(tip()?.getAttribute("role")).toBe("tooltip");
    expect(btn.getAttribute("aria-describedby")).toBe(tip()?.id);
  });

  it("a mouse hover shows the reason and leaving hides it", () => {
    const { btn } = mount("Reach level 10");
    btn.dispatchEvent(ptr("pointerenter", "mouse"));
    expect(tip()?.hasAttribute("data-shown")).toBe(true);
    btn.dispatchEvent(ptr("pointerleave", "mouse"));
    expect(tip()?.hasAttribute("data-shown")).toBe(false);
  });

  it("a hover over an unlocked control shows nothing", () => {
    const { btn } = mount(null);
    btn.dispatchEvent(ptr("pointerenter", "mouse"));
    expect(tip()?.hasAttribute("data-shown") ?? false).toBe(false);
  });

  it("a long press on a touch screen shows the reason", () => {
    vi.useFakeTimers();
    const { btn } = mount("Sold out");
    btn.dispatchEvent(ptr("pointerdown", "touch"));
    expect(tip()?.hasAttribute("data-shown") ?? false).toBe(false);
    vi.advanceTimersByTime(LONG_PRESS_MS + 10);
    expect(tip()?.textContent).toBe("Sold out");
    expect(tip()?.hasAttribute("data-shown")).toBe(true);
  });

  it("a redirect keeps the full look, shows its reason on hover and sends the press elsewhere", () => {
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const btn = document.createElement("button");
    host.appendChild(btn);
    const handler = vi.fn();
    const redirect = vi.fn();
    host.addEventListener("click", handler);
    const action = lockHint(btn, { reason: "Needs 900 Gold", redirect });
    expect(btn.classList.contains("is-locked")).toBe(false);
    expect(btn.classList.contains("is-locked-soft")).toBe(false);
    expect(btn.hasAttribute("aria-disabled")).toBe(false);
    btn.dispatchEvent(ptr("pointerenter", "mouse"));
    expect(tip()?.textContent).toBe("Needs 900 Gold");
    btn.click();
    expect(redirect).toHaveBeenCalledTimes(1);
    expect(handler).not.toHaveBeenCalled();
    // The press went somewhere: no tooltip stays up over where it went.
    expect(tip()?.hasAttribute("data-shown")).toBe(false);
    // Affordable again: the control's own handler, no redirect.
    action.update({ reason: null, redirect });
    btn.click();
    expect(handler).toHaveBeenCalledTimes(1);
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it("a long press on a redirect is a question: its release does not redirect", () => {
    vi.useFakeTimers();
    const host = document.createElement("div");
    host.id = "app";
    document.body.appendChild(host);
    const btn = document.createElement("button");
    host.appendChild(btn);
    const redirect = vi.fn();
    lockHint(btn, { reason: "Needs 900 Gold", redirect });
    btn.dispatchEvent(ptr("pointerdown", "touch"));
    vi.advanceTimersByTime(LONG_PRESS_MS + 10);
    btn.dispatchEvent(ptr("pointerup", "touch"));
    btn.click();
    expect(redirect).not.toHaveBeenCalled();
    expect(tip()?.textContent).toBe("Needs 900 Gold");
    // A tap after it is a press again.
    btn.dispatchEvent(ptr("pointerdown", "touch"));
    btn.dispatchEvent(ptr("pointerup", "touch"));
    btn.click();
    expect(redirect).toHaveBeenCalledTimes(1);
  });

  it("firstLock picks the first reason that applies", () => {
    expect(firstLock(null, false, "b", "c")).toBe("b");
    expect(firstLock(null, undefined)).toBeNull();
  });
});
