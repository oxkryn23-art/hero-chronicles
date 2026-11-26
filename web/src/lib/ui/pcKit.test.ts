/**
 * The PC kit (ui/pcKit.ts): inside a kit window the parts take its look, and
 * outside one - the phone, the fight, the team select - they draw what they drew.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
vi.mock("./backdrop", () => ({ backdropUrl: () => "data:,", seamSlice: () => null }));
import Fixture from "./pcKit.fixture.svelte";
import Modal from "./Modal.svelte";
import PcWindow from "./PcWindow.svelte";
import PcTabs from "./PcTabs.svelte";
import PcEmpty from "./PcEmpty.svelte";
import Confirm from "./Confirm.svelte";
import { GOLD } from "../equipment/shared.js";
import { kitFrameClass, kitLine, pcWindowBox, PC_TEXT_FLOOR, PC_FULL_WINDOW } from "./pcKit";

const labels = (c: HTMLElement) => new Map([...c.querySelectorAll<HTMLElement>(".ui-label")].map((l) => [l.textContent, l]));

describe("a Box", () => {
  it("in a kit window draws its frame as the kit's lines, the panel's fill with them", () => {
    const { container } = render(Fixture, { props: { kit: true } });
    expect(container.querySelector(".ui-frame.ui-kit-panel.ui-kit-fill")).not.toBeNull();
    expect(container.querySelector(".ui-frame.ui-kit-btn")).not.toBeNull();
    expect(container.querySelector(".ui-fill"), "no baked backdrop under the lines").toBeNull();
  });
  it("outside one has none of it, and keeps its baked backdrop", () => {
    const { container } = render(Fixture, { props: { kit: false } });
    expect(container.querySelector(".ui-kit-panel, .ui-kit-btn, .ui-kit-slot")).toBeNull();
    expect(container.querySelector(".ui-fill")).not.toBeNull();
  });
  it("recolours its line by its tint, and the kit's own gold leaves the kit's line", () => {
    const tinted = render(Fixture, { props: { kit: true, tint: 0xabcdef } }).container;
    expect(tinted.querySelector<HTMLElement>(".ui-kit-panel")!.style.getPropertyValue("--kit-line")).toBe("#abcdef");
    const plain = render(Fixture, { props: { kit: true, tint: GOLD } }).container;
    expect(plain.querySelector<HTMLElement>(".ui-kit-panel")!.style.getPropertyValue("--kit-line")).toBe("");
  });
});

describe("a Label", () => {
  it("keeps to the floor in a kit window, not outside one", () => {
    expect(labels(render(Fixture, { props: { kit: true } }).container).get("small")!.style.fontSize).toBe(`${PC_TEXT_FLOOR}px`);
    expect(labels(render(Fixture, { props: { kit: false } }).container).get("small")!.style.fontSize).toBe("13px");
  });
  it("turns a button's plain word gold, not a word with its own colour, nor one off a button", () => {
    const kit = labels(render(Fixture, { props: { kit: true } }).container);
    expect(kit.get("word")!.style.color).toBe("var(--obsidian-ink)");
    expect(kit.get("dim")!.style.color).not.toBe("var(--obsidian-ink)");
    expect(kit.get("plain")!.style.color).not.toBe("var(--obsidian-ink)");
    expect(labels(render(Fixture, { props: { kit: false } }).container).get("word")!.style.color).not.toBe("var(--obsidian-ink)");
  });
});

describe("the frames and the line", () => {
  it("draws only the three frames it knows", () => {
    expect(["frame_rect", "frame_button", "frame_slot", "frame_gear", null].map(kitFrameClass)).toEqual(["ui-kit-panel", "ui-kit-btn", "ui-kit-slot", null, null]);
  });
  it("names a tint as a full hex, with its leading zeros", () => {
    expect(kitLine(0x00ff00, GOLD)).toBe("#00ff00");
    expect(kitLine(null, GOLD)).toBeNull();
  });
});

describe("a full window's box", () => {
  it("is Stage's fit in the PC window's insets, at the sizes the game is played", () => {
    const at1920 = pcWindowBox(1920, 1080);
    expect(at1920.scale).toBeCloseTo(1660 / 1672);
    expect(at1920.left).toBe(236);
    expect(at1920.top).toBeCloseTo(92 + (964 - 941 * at1920.scale) / 2);
    const at1366 = pcWindowBox(1366, 768);
    expect(at1366.w).toBeCloseTo(1106);
    expect(at1366.h).toBeLessThanOrEqual(652);
    // height-bound: a short window
    const short = pcWindowBox(1280, 680);
    expect(short.h).toBeCloseTo(564);
    expect(short.left).toBeGreaterThan(236);
  });
});

describe("the window", () => {
  it("draws its title, four corners and an X that closes it, and takes the kit inside", async () => {
    const onClose = vi.fn();
    const { container } = render(PcWindow, { props: { title: "Heroes", onClose } });
    expect(container.querySelector(".pc-win-title")?.textContent).toBe("Heroes");
    expect(container.querySelectorAll(".pc-win-corner")).toHaveLength(4);
    const win = container.querySelector<HTMLElement>(".pc-win")!;
    expect([win.style.width, win.style.height]).toEqual([`${PC_FULL_WINDOW.w}px`, `${PC_FULL_WINDOW.h}px`]);
    await fireEvent.click(container.querySelector(".pc-win-close")!);
    expect(onClose).toHaveBeenCalledOnce();
  });
  it("has a back arrow only when opened from another window", () => {
    expect(render(PcWindow, { props: { title: "A", onClose: () => {} } }).container.querySelector('[aria-label="Back"]')).toBeNull();
    expect(render(PcWindow, { props: { title: "A", onClose: () => {}, onBack: () => {} } }).container.querySelector('[aria-label="Back"]')).not.toBeNull();
  });
  it("is what Modal draws when asked for the kit, and only then", () => {
    const props = { title: "Guild", width: 800, height: 600, onClose: () => {} };
    expect(render(Modal, { props: { ...props, kit: true } }).container.querySelector(".pc-win")).not.toBeNull();
    expect(render(Modal, { props }).container.querySelector(".pc-win")).toBeNull();
  });
});

describe("the tabs", () => {
  const tabs = [{ key: "a", label: "Alpha" }, { key: "b", label: "Beta", badge: 3 }, { key: "c", label: "Gamma", lock: "Not yet" }];
  it("light the active one, carry a badge and report a press", async () => {
    const onSelect = vi.fn();
    const { container } = render(PcTabs, { props: { tabs, active: "a", onSelect } });
    const t = [...container.querySelectorAll<HTMLElement>(".pc-tab")];
    expect(t.map((x) => x.classList.contains("on"))).toEqual([true, false, false]);
    // the alert badge, never the number (2026-11-09)
    expect(t[1]!.querySelector(".n[data-alert-badge]")).not.toBeNull();
    expect(t[1]!.textContent!.trim()).toBe("Beta");
    expect(t[0]!.querySelector("[data-alert-badge]")).toBeNull();
    await fireEvent.click(t[1]!);
    expect(onSelect).toHaveBeenCalledWith("b");
  });
  it("hold a locked tab's press back", async () => {
    const onSelect = vi.fn();
    const { container } = render(PcTabs, { props: { tabs, active: "a", onSelect } });
    await fireEvent.click(container.querySelectorAll(".pc-tab")[2]!);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("a Confirm", () => {
  const props = { body: "Sure?", confirmLabel: "YES", onConfirm() {}, onCancel() {} };
  it("over a kit window is solid and in the kit's look", () => {
    const { container } = render(Confirm, { props: { ...props, kit: true } });
    expect(container.querySelector(".pc-kit-solid > .ui-box > .ui-kit-panel.ui-kit-fill")).not.toBeNull();
  });
  it("anywhere else draws what it drew", () => {
    const { container } = render(Confirm, { props });
    expect(container.querySelector(".pc-kit-solid, .ui-kit-panel")).toBeNull();
  });
});

describe("an empty state", () => {
  it("says what it is given, centred in its box", () => {
    const { container } = render(PcEmpty, { props: { x: 10, y: 20, w: 300, h: 100, title: "No friends", text: "Add one." } });
    const e = container.querySelector<HTMLElement>(".pc-empty")!;
    expect(e.textContent).toContain("No friends");
    expect(e.style.left).toBe("10px");
  });
});

describe("the X", () => {
  // the developer, 2026-11-01: it stood far from the corner, and every window the same
  it("stands the kit's one gap from the window's edge, in PcWindow and in Summon, which is not in one", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8").replace(/\r\n/g, "\n");
    expect(read("./pcKit.css")).toMatch(/--pc-close-gap: 40px;/);
    expect(read("./PcWindow.svelte")).toMatch(/\.pc-win-head \{[^}]*padding: 0 calc\(var\(--pc-close-gap\) - 6px\) 0 58px;/);
    expect(read("../Summon.svelte")).toMatch(/\.pc \.shead \{[^}]*padding: 0 calc\(\(var\(--pc-close-gap\) - 6px\) \* var\(--u\)\) 0 calc\(58px \* var\(--u\)\);/);
  });
});
