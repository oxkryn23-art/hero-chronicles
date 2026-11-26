/**
 * The PC layout's village HUD (PcHud.svelte, pcLayout.ts): the old HUD's
 * controls in a top bar and a side menu, with the same tutorial targets and
 * onNav; World leaves its own HUD out on the PC layout and keeps it off it.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import PcHud from "./PcHud.svelte";
import World from "./World.svelte";
import { installPcLayout, PC_QUERY } from "./pcLayout";
import type { AccountView, QuestView } from "./api";

function account(over: Partial<AccountView> = {}): AccountView {
  return {
    id: "demo", name: "Player", needsName: false, gold: 1234567, energy: 60, energyCap: 120, scrolls: 0,
    playerLevel: 7, guild: null, pvpRating: 1000, pvpWins: 0, pvpLosses: 0,
    playerXp: 0, playerXpPerLevel: 200, playerMaxLevel: 50,
    autoplayUnlocked: false, autoplayUnlockCost: 2000,
    pity: 0, pityThreshold: 30, freeRollReady: true, freeRollInMs: 0,
    spellTiers: [], activeTeam: [],
    dungeonWins: {}, quickPlayUnlockWins: 5, heroes: [],
    notifications: { unread: 0, items: [] },
    badges: { quests: 2, friends: 0, guild: 0 },
    ...over,
  } as AccountView;
}
const quest = (id: string, progress: number, target: number): QuestView =>
  ({ id, period: "daily", description: `Quest ${id}`, target, progress, complete: progress >= target, claimed: false, reward: {} });

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => pc(false));

describe("the PC village HUD", () => {
  it("opens each screen with the same onNav, and the menu buttons carry the old buttons' tutorial targets", async () => {
    pc(true);
    const onNav = vi.fn();
    const { container } = render(PcHud, { props: { account: account(), onNav, onClose: () => {} } });
    for (const [label, tab] of [["Heroes", "character"], ["Summon", "summon"], ["Shop", "shop"], ["Quests", "quests"], ["Guild", "guild"]] as const) {
      const btn = [...container.querySelectorAll(".pcnav .item")].find((b) => b.textContent?.includes(label)) as HTMLElement;
      await fireEvent.click(btn);
      expect(onNav).toHaveBeenLastCalledWith(tab);
    }
    // the way into Adventure is the tapestry alone (2026-10-31)
    expect(container.querySelector(".pcnav")!.textContent).not.toContain("Adventure");
    expect(screen.getByText("1,234,567")).toBeTruthy();
    // the alert badge, never the count (2026-11-09): on Quests (2 to claim) and Summon (the free roll), nowhere else
    const badged = [...container.querySelectorAll(".pcnav .item")].filter((b) => b.querySelector("[data-alert-badge]")).map((b) => b.textContent!.trim());
    expect(badged).toEqual(["Summon", "Quests"]);
    expect(container.querySelector(".pcnav .item [data-alert-badge]")!.textContent).toBe("");
  });

  it("tracks today's quests and claims with the Quests window's own call", async () => {
    pc(true);
    const onClaimQuest = vi.fn();
    render(PcHud, { props: { account: account(), onNav: () => {}, onClose: () => {}, quests: [quest("a", 1, 5), quest("b", 3, 3)], onClaimQuest } });
    expect(screen.getByText("Quest b")).toBeTruthy();
    await fireEvent.click(screen.getByText("Claim"));
    expect(onClaimQuest).toHaveBeenCalledWith("b");
  });

  it("opens Adventure from the tapestry, live only in the village, with no BATTLE AGAIN beside it (2026-10-29)", async () => {
    pc(true);
    const onNav = vi.fn();
    const a = render(PcHud, { props: { account: account(), onNav, onClose: () => {} } });
    const tap = a.container.querySelector<HTMLElement>(".pchud .tapestry")!;
    expect(tap).not.toBeNull();
    await fireEvent.click(tap);
    expect(onNav).toHaveBeenCalledWith("dungeons");
    expect(a.container.textContent).not.toMatch(/battle again/i);
    a.unmount();
    const c = render(PcHud, { props: { account: account(), activeTab: "shop", onNav: () => {}, onClose: () => {} } });
    expect(c.container.querySelector(".pchud .tapestry")).toBeNull();
    expect(c.container.querySelector(".pcnav")).not.toBeNull();
  });

  it("draws no key at all - no line of them (2026-10-19), no label on a button (2026-10-29)", () => {
    pc(true);
    const { container } = render(PcHud, { props: { account: account(), onNav: () => {}, onClose: () => {} } });
    expect(container.querySelector(".pckeys")).toBeNull();
    expect(container.textContent).not.toContain("Chat tab");
    expect(container.querySelector(".tapestry"), "the tapestry is drawn").not.toBeNull();
    expect([...container.querySelectorAll("kbd")].map((k) => k.textContent)).toEqual([]);
  });
});

describe("the village behind a screen (the developer, 2026-10-19)", () => {
  const props = (activeTab: string | null) => ({
    account: account(), activeTab, onNav: vi.fn(), onClose: () => {}, quests: [quest("a", 1, 5), quest("b", 3, 3)], onClaimQuest: vi.fn(),
  });

  it("keeps the tracker and ADVENTURE under a window as inert scenery, outside the HUD's own layer", () => {
    pc(true);
    const { container } = render(PcHud, { props: props("shop") });
    const scenery = container.querySelector(".pcscenery")!;
    expect(scenery).not.toBeNull();
    expect(scenery.hasAttribute("inert")).toBe(true);
    expect(scenery.getAttribute("aria-hidden")).toBe("true");
    // not inside .pchud, whose z-index would put them over the window
    expect(scenery.closest(".pchud")).toBeNull();
    expect(scenery.querySelector(".pctrack")?.textContent).toContain("Quest b");
    expect(scenery.querySelector(".tapestry")).not.toBeNull();
    // the live ones are not drawn twice
    expect(container.querySelectorAll(".pctrack")).toHaveLength(1);
  });

  it("has no scenery in the village itself, nor under Adventure, whose map covers the village", () => {
    pc(true);
    const home = render(PcHud, { props: props(null) });
    expect(home.container.querySelector(".pcscenery")).toBeNull();
    expect(home.container.querySelector(".pchud .pctrack")).not.toBeNull();
    home.unmount();
    const adv = render(PcHud, { props: props("dungeons") });
    expect(adv.container.querySelector(".pcscenery")).toBeNull();
    expect(adv.container.querySelector(".pctrack")).toBeNull();
  });

  it("World keeps its chat under a window, inert, under a veil - and none of it in the village", () => {
    for (const on of [true, false]) {
      pc(on);
      const open = render(World, { props: { account: account(), onNav: () => {}, inert: true } });
      const chat = open.container.querySelector(".chatbox, .chatreopen")!;
      expect(chat).not.toBeNull();
      // Svelte sets `inert` as the property (jsdom has no such attribute reflection)
      expect((chat.closest(".chatlayer") as HTMLElement & { inert?: boolean }).inert).toBe(true);
      expect(open.container.querySelector(".veil")).not.toBeNull();
      open.unmount();
      const village = render(World, { props: { account: account(), onNav: () => {} } });
      expect((village.container.querySelector(".chatbox, .chatreopen")!.closest(".chatlayer") as HTMLElement & { inert?: boolean }).inert).toBeFalsy();
      expect(village.container.querySelector(".veil")).toBeNull();
      village.unmount();
    }
  });

  it("over the Arena's pick World's chat goes above the pick's layer, and its own veil stays off the HUD", async () => {
    pc(true);
    const props = { account: account(), onNav: () => {}, inert: true, mapStage: false, regionLive: true, chatOver: true };
    const w = render(World, { props: { ...props, chatOverPick: true } });
    expect(w.container.querySelector(".world.chatoverpick"), "over the pick").not.toBeNull();
    expect(w.container.querySelector(".veil"), "this element is no stacking context now: its veil would stand over the HUD").toBeNull();
    await w.rerender({ ...props, chatOverPick: false });
    expect(w.container.querySelector(".world.chatoverpick")).toBeNull();
    expect(w.container.querySelector(".veil"), "with no pick, as a window has it").not.toBeNull();
  });

  it("World folds the chat to its live button beside a region's screen or a team select (App passes both as regionLive), gives it back after; the Arena has none", async () => {
    pc(true);
    const props = { account: account(), onNav: () => {}, inert: true, mapStage: true, adventureOpen: true };
    const beside = render(World, { props: { ...props, mapLive: true } });
    expect(beside.container.querySelector(".chatbox"), "open on the map").not.toBeNull();
    await beside.rerender({ ...props, mapLive: false, regionLive: true });
    expect(beside.container.querySelector(".chatbox"), "folded for the region").toBeNull();
    const chat = beside.container.querySelector(".chatreopen")!;
    expect(chat).not.toBeNull();
    expect((chat.closest(".chatlayer") as HTMLElement & { inert?: boolean }).inert).toBeFalsy();
    expect(beside.container.querySelector(".underhud.hide"), "the blurred strips stay under the bars").toBeNull();
    await beside.rerender({ ...props, mapLive: true, regionLive: false });
    expect(beside.container.querySelector(".chatbox"), "as it was, back on the map").not.toBeNull();
    beside.unmount();
    const prep = render(World, { props: { account: account(), onNav: () => {}, inert: true, mapStage: true, adventureOpen: true } });
    expect(prep.container.querySelector(".chatbox, .chatreopen")).toBeNull();
    expect(prep.container.querySelector(".underhud.hide")).not.toBeNull();
  });

  it("World draws no veil under a screen that covers the village", () => {
    pc(true);
    const { container } = render(World, { props: { account: account(), onNav: () => {}, inert: true, covered: true } });
    expect(container.querySelector(".veil")).toBeNull();
  });
});

describe("World on and off the PC layout", () => {
  it("shows energy as its count alone, with no bar under it (the developer, 2026-10-17)", () => {
    pc(true);
    const { container } = render(PcHud, { props: { account: account(), onNav: () => {}, onClose: () => {} } });
    const chip = container.querySelector(".chip.energy")!;
    expect(chip.textContent).toContain("60 / 120");
    expect(chip.querySelector(".bar")).toBeNull();
    expect(chip.querySelector("[style*='width']")).toBeNull();
  });

  it("draws its own HUD off the PC layout, and leaves it to PcHud on it", () => {
    pc(false);
    const off = render(World, { props: { account: account(), onNav: () => {} } });
    expect(off.container.querySelector(".hud")).not.toBeNull();
    expect(off.container.querySelector(".chatbox.pc")).toBeNull();
    off.unmount();
    pc(true);
    const on = render(World, { props: { account: account(), onNav: () => {} } });
    expect(on.container.querySelector(".hud")).toBeNull();
    expect(on.container.querySelector(".chatbox.pc")).not.toBeNull();
  });
});
