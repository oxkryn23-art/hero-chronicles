import { describe, it, expect } from "vitest";
import { hotkeyAction, keyName, NAV_KEYS, type HotkeyContext } from "./hotkeys";

const VILLAGE: HotkeyContext = { pc: true, phase: "home", screen: null, tutorial: false, dialog: false };
const key = (k: string, more: Partial<Parameters<typeof hotkeyAction>[0]> = {}) =>
  ({ key: k, ctrlKey: false, altKey: false, metaKey: false, repeat: false, defaultPrevented: false, target: document.body, ...more });

describe("what a key does", () => {
  it("opens Heroes, Shop and Adventure from the village, either case", () => {
    expect(hotkeyAction(key("h"), VILLAGE)).toEqual({ kind: "nav", tab: "character" });
    expect(hotkeyAction(key("S"), VILLAGE)).toEqual({ kind: "nav", tab: "shop" });
    expect(hotkeyAction(key("m"), VILLAGE)).toEqual({ kind: "nav", tab: "dungeons" });
    expect(hotkeyAction(key("x"), VILLAGE)).toBeNull();
  });

  it("switches from one open screen to another, and does nothing for the one already open", () => {
    expect(hotkeyAction(key("s"), { ...VILLAGE, screen: "character" })).toEqual({ kind: "nav", tab: "shop" });
    expect(hotkeyAction(key("s"), { ...VILLAGE, screen: "shop" })).toBeNull();
  });

  it("closes the open screen on Esc, and does nothing on Esc in the village", () => {
    expect(hotkeyAction(key("Escape"), { ...VILLAGE, screen: "shop" })).toEqual({ kind: "close" });
    expect(hotkeyAction(key("Escape"), VILLAGE)).toBeNull();
  });
});

describe("when a key does nothing", () => {
  it("off the PC layout - the phone and a small window keep the old page", () => {
    expect(hotkeyAction(key("h"), { ...VILLAGE, pc: false })).toBeNull();
    expect(hotkeyAction(key("Escape"), { ...VILLAGE, pc: false, screen: "shop" })).toBeNull();
  });

  it("during a tutorial step, whose pointer leads one press at a time", () => {
    expect(hotkeyAction(key("h"), { ...VILLAGE, tutorial: true })).toBeNull();
    expect(hotkeyAction(key("Escape"), { ...VILLAGE, tutorial: true, screen: "shop" })).toBeNull();
  });

  it("outside the village (a battle, the landing page)", () => {
    expect(hotkeyAction(key("h"), { ...VILLAGE, phase: "battle" })).toBeNull();
    expect(hotkeyAction(key("Escape"), { ...VILLAGE, phase: "battle", screen: "shop" })).toBeNull();
  });

  it("while the player types - the chat's h is a letter", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    expect(hotkeyAction(key("h", { target: input }), VILLAGE)).toBeNull();
    const area = document.createElement("textarea");
    document.body.appendChild(area);
    expect(hotkeyAction(key("Escape", { target: area }), { ...VILLAGE, screen: "shop" })).toBeNull();
    input.remove(); area.remove();
  });

  it("when a layer took the key first (the item panel's Esc), or with a modifier, or held down", () => {
    expect(hotkeyAction(key("Escape", { defaultPrevented: true }), { ...VILLAGE, screen: "shop" })).toBeNull();
    expect(hotkeyAction(key("s", { ctrlKey: true }), VILLAGE)).toBeNull();
    expect(hotkeyAction(key("h", { repeat: true }), VILLAGE)).toBeNull();
  });

  it("while a dialog sits over the screen - Esc must not close the window under a confirm", () => {
    expect(hotkeyAction(key("Escape"), { ...VILLAGE, screen: "character", dialog: true })).toBeNull();
    expect(hotkeyAction(key("s"), { ...VILLAGE, screen: "character", dialog: true })).toBeNull();
  });
});

describe("the village's own keys", () => {
  it("B does nothing: BATTLE AGAIN left the village with its dock (2026-10-29)", () => {
    expect(hotkeyAction(key("b"), VILLAGE)).toBeNull();
  });

  it("Tab and Enter belong to the open chat, in the village only", () => {
    expect(hotkeyAction(key("Tab"), { ...VILLAGE, chatOpen: true })).toEqual({ kind: "chat-next" });
    expect(hotkeyAction(key("Enter"), { ...VILLAGE, chatOpen: true })).toEqual({ kind: "chat-focus" });
    expect(hotkeyAction(key("Tab"), VILLAGE)).toBeNull();
    expect(hotkeyAction(key("Enter"), { ...VILLAGE, chatOpen: true, screen: "shop" })).toBeNull();
    // already typing: Enter sends the message, it does not refocus
    const input = document.createElement("input");
    document.body.appendChild(input);
    expect(hotkeyAction(key("Enter", { target: input }), { ...VILLAGE, chatOpen: true })).toBeNull();
    input.remove();
  });
});

describe("the labels", () => {
  it("name the key the way the caps draw it", () => {
    expect(keyName("h")).toBe("H");
    expect(keyName("Escape")).toBe("Esc");
    expect(keyName(" ")).toBe("Space");
    // a label drawn from NAV_KEYS is pressed by the event whose keyName it equals
    for (const k of Object.values(NAV_KEYS)) expect(keyName(k.toLowerCase())).toBe(k);
  });
});
