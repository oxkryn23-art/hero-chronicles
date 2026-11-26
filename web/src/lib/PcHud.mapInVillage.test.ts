/**
 * The PC village HUD with the world map in the village's place: the whole HUD
 * stays, ADVENTURE's tapestry slides away, and VILLAGE is the way back - also the
 * tutorial's, which the corner button is on the map's other views.
 */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import PcHud from "./PcHud.svelte";
import { clearTargets, probeTarget } from "./tutorial/targets";
import type { AccountView, QuestView } from "./api";

const account = {
  id: "demo", name: "Player", gold: 0, energy: 60, energyCap: 120, playerLevel: 1, heroes: [],
  notifications: { unread: 0, items: [] }, badges: { quests: 0, friends: 0, guild: 0 }, unlockedRegions: [],
} as unknown as AccountView;
const quests = [{ id: "q", period: "daily", description: "Win", target: 1, progress: 0, complete: false, claimed: false, reward: {} }] as unknown as QuestView[];
const base = { account, onNav: () => {}, onClose: () => {}, quests };

afterEach(() => clearTargets());

describe("over the map", () => {
  const onMap = { ...base, activeTab: "dungeons", over: true, mapView: true };

  it("keeps the top bar, the side menu and the tracker; no tapestry", () => {
    const { container } = render(PcHud, { props: onMap });
    expect(container.querySelector(".pctop")).toBeTruthy();
    expect(container.querySelector(".pcnav")).toBeTruthy();
    expect(container.querySelector(".trackat")).toBeTruthy();
    expect(container.querySelector(".pcscenery")).toBeNull();
  });

  it("the tapestry stays mounted and slides away: it leaves on the camera's curve, pressed by nobody", () => {
    const { container } = render(PcHud, { props: onMap });
    const adv = container.querySelector(".pcadv") as HTMLElement & { inert: boolean };
    expect(adv.classList.contains("away")).toBe(true);
    expect(adv.hasAttribute("inert") || adv.inert).toBe(true);
  });

  it("marks no row (Adventure has none), not the village, and VILLAGE goes home by its own press", async () => {
    const onVillage = vi.fn(), onClose = vi.fn();
    const { container } = render(PcHud, { props: { ...onMap, onVillage, onClose } });
    const items = [...container.querySelectorAll(".pcnav .item")] as HTMLElement[];
    const row = (t: string) => items.find((b) => b.textContent!.trim().startsWith(t))!;
    expect(row("Adventure")).toBeUndefined();
    expect(row("Village").classList.contains("active")).toBe(false);
    await fireEvent.click(row("Village"));
    expect(onVillage).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("VILLAGE is the tutorial's way out here, and only here", () => {
    const rect = { left: 0, top: 0, right: 100, bottom: 50, width: 100, height: 50, x: 0, y: 0, toJSON() {} };
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
    const onTop = (el: Element) => () => el;
    const a = render(PcHud, { props: onMap });
    const vill = screen.getByText("Village").closest("button")!;
    expect(probeTarget("screen-close", onTop(vill))).toBeTruthy();
    a.unmount();
    const b = render(PcHud, { props: { ...base, activeTab: null } });
    const vill2 = screen.getByText("Village").closest("button")!;
    expect(probeTarget("screen-close", onTop(vill2)), "in the village it closes nothing").toBeNull();
    b.unmount();
    spy.mockRestore();
  });
});

describe("beside a region's screen in the map's rectangle", () => {
  const beside = { ...base, activeTab: "dungeons", over: true, regionView: true };

  it("the top bar and the side menu stay, the village's own pieces do not", () => {
    const { container } = render(PcHud, { props: beside });
    expect(container.querySelector(".pctop")).toBeTruthy();
    expect(container.querySelector(".pcnav")).toBeTruthy();
    expect(container.querySelector(".trackat")).toBeNull();
    expect(container.querySelector(".tapestry")).toBeNull();
  });

  it("VILLAGE is the way back, the tutorial's too: the corner button is gone there", () => {
    const rect = { left: 0, top: 0, right: 100, bottom: 50, width: 100, height: 50, x: 0, y: 0, toJSON() {} };
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect);
    const { unmount } = render(PcHud, { props: beside });
    const vill = screen.getByText("Village").closest("button")!;
    expect(probeTarget("screen-close", () => vill)).toBeTruthy();
    unmount();
    spy.mockRestore();
  });
});

describe("Adventure's other views", () => {
  it("the top bar alone, as before", () => {
    const { container } = render(PcHud, { props: { ...base, activeTab: "dungeons", over: true, mapView: false } });
    expect(container.querySelector(".pcnav")).toBeNull();
    expect(container.querySelector(".trackat")).toBeNull();
  });
});

describe("a window opened from the map", () => {
  it("no tapestry in the scenery: the village is not what stands behind it", () => {
    const { container } = render(PcHud, { props: { ...base, activeTab: "shop", mapBehind: true } });
    expect(container.querySelector(".pcnav")).toBeTruthy();
    expect(container.querySelector(".pcscenery .trackat")).toBeTruthy();
    expect(container.querySelector(".tapestry")).toBeNull();
  });
  it("from the village the scenery keeps it", () => {
    const { container } = render(PcHud, { props: { ...base, activeTab: "shop" } });
    expect(container.querySelector(".pcscenery .tapestry")).toBeTruthy();
  });
});

describe("in the village", () => {
  it("as it was: the tapestry opens Adventure, VILLAGE falls back to onClose", async () => {
    const onNav = vi.fn(), onClose = vi.fn();
    const { container } = render(PcHud, { props: { ...base, activeTab: null, onNav, onClose } });
    await fireEvent.click(container.querySelector(".tapestry")!);
    expect(onNav).toHaveBeenCalledWith("dungeons");
    await fireEvent.click(screen.getByText("Village").closest("button")!);
    expect(onClose).toHaveBeenCalled();
    expect(container.querySelector(".trackat.slim")).toBeNull();
  });
});
