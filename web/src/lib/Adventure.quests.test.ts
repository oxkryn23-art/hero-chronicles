/**
 * Adventure's quest panel on the PC layout (the developer, 2026-10-19): under
 * VILLAGE, the village tracker's own panel alone - the same quests, progress
 * and Claim - folding to its header with "-" and back with "+", the choice
 * kept in this browser (unfolded by default and when storage fails). Only
 * over the world map; never on the phone; a press on it never reaches the
 * map's Phaser input, which listens on the window.
 */
import { render, fireEvent, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// The PC screen these tests are about is the one behind featureFlags' switch (the
// map in the village has Adventure.mapInVillage.test.ts): one line brings it back.
vi.mock("./featureFlags", async (importOriginal) => ({ ...(await importOriginal<typeof import("./featureFlags")>()), ADVENTURE_IN_VILLAGE: false }));
import Adventure from "./Adventure.svelte";
import type { AccountView, DungeonView, QuestView } from "./api";
import { installPcLayout, PC_QUERY } from "./pcLayout";
import { ADVENTURE_QUESTS_KEY, readFolded, writeFolded } from "./questPanel";

const account = {
  playerLevel: 5, dungeonWins: {}, quickPlayUnlockWins: 5, notifications: { unread: 0, items: [] },
  tower: { floor: 0, next: 1 }, activeTeam: [], heroes: [], unlockedRegions: ["nelychbo"],
} as unknown as AccountView;
const enemy = { heroId: "goblin", level: 3, name: "Goblin", element: "wind", stats: { hp: 8000, atk: 650, def: 450, spd: 99 }, skills: [] };
const dungeons = [{ id: "nelychbo-1", name: "Forest I", energyCost: 6, hardEnergyCost: 8, enemies: [enemy] }] as unknown as DungeonView[];
const quest = (id: string, description: string, progress: number, target: number, claimed = false): QuestView =>
  ({ id, period: "daily", description, target, progress, complete: progress >= target, claimed, reward: {} }) as QuestView;
// the server's own words, so a panel showing anything else fails here
const QUESTS = [quest("q1", "Clear Nelychbo I 5 times", 2, 5), quest("q2", "Win 3 battles", 3, 3), quest("q3", "Visit the shop", 1, 1, true)];
const noop = () => {};

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
const props = (over: Record<string, unknown> = {}) => ({
  account, dungeons, onStartBattle: noop, onQuickPlay: noop, dungeonCleared: () => false, onClimb: noop, onToggleTeam: noop,
  onUnlockRegion: noop, onClose: noop, onCasualStart: noop, onRankedQueue: noop, onRankedLeave: noop,
  onDevResetRegions: noop, onDevResetTutorial: noop, quests: QUESTS, onClaimQuest: noop, onOpenQuests: noop, ...over,
});
/** The map is up and its loading cover gone (no WebGL in jsdom: the fallback map; the cover runs its line out on timers). */
async function mapUp() {
  const plaque = await screen.findByRole("button", { name: "NELYCHBO" });
  await vi.waitFor(() => { if (document.querySelector(".maploading")) throw new Error("still loading"); }, { timeout: 8000 });
  return plaque;
}

beforeEach(() => localStorage.clear());
afterEach(() => pc(false));

describe("Adventure's quest panel on PC", () => {
  it("shows today's quests under VILLAGE, claims and opens the Quests window with the village's calls", async () => {
    pc(true);
    const onClaimQuest = vi.fn();
    const onOpenQuests = vi.fn();
    const { container } = render(Adventure, { props: props({ onClaimQuest, onOpenQuests }) });
    await mapUp();
    const panel = container.querySelector(".advquests .pctrack")!;
    expect(panel).not.toBeNull();
    expect(panel.textContent).toContain("Clear Nelychbo I 5 times");
    expect(panel.textContent).toContain("2/5");
    // the claimed one is not listed; done counts it
    expect(panel.textContent).not.toContain("Visit the shop");
    expect(panel.querySelector(".th")!.textContent).toContain("2 / 3");
    // the alert badge, not "1 to claim" (2026-11-09)
    expect(panel.querySelector(".th .ready[data-alert-badge]")).not.toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Claim" }));
    expect(onClaimQuest).toHaveBeenCalledWith("q2");
    await fireEvent.click(panel.querySelector(".th")!);
    expect(onOpenQuests).toHaveBeenCalledTimes(1);
  });

  it("folds to its header with -, unfolds with +, and keeps the choice", async () => {
    pc(true);
    const first = render(Adventure, { props: props() });
    await mapUp();
    const section = () => document.querySelector(".advquests .pctrack")!;
    expect(section().classList.contains("folded"), "unfolded by default").toBe(false);
    await fireEvent.click(screen.getByRole("button", { name: "Fold the quests" }));
    expect(section().classList.contains("folded")).toBe(true);
    expect(screen.getByRole("button", { name: "Show the quests" }).getAttribute("aria-expanded")).toBe("false");
    // the header keeps the name, the progress and the alert badge
    expect(section().querySelector(".th")!.textContent!.replace(/\s+/g, " ").trim()).toBe("Quests 2 / 3");
    expect(section().querySelector(".th [data-alert-badge]"), "the alert badge stays on the folded header").not.toBeNull();
    // the rows are out of reach while folded (Svelte sets the property; jsdom reflects no attribute)
    expect((section().querySelector(".body") as HTMLElement & { inert?: boolean }).inert).toBe(true);
    expect(localStorage.getItem(ADVENTURE_QUESTS_KEY)).toBe("1");
    first.unmount();

    render(Adventure, { props: props() });
    await mapUp();
    expect(section().classList.contains("folded"), "remembered").toBe(true);
    await fireEvent.click(screen.getByRole("button", { name: "Show the quests" }));
    expect(section().classList.contains("folded")).toBe(false);
    expect(localStorage.getItem(ADVENTURE_QUESTS_KEY)).toBeNull();
  });

  it("lets no press on it through to the window, where the map's input listens", async () => {
    pc(true);
    const { container } = render(Adventure, { props: props() });
    await mapUp();
    const seen: string[] = [];
    const listen = (e: Event) => seen.push(e.type);
    const types = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"];
    for (const t of types) window.addEventListener(t, listen);
    try {
      const row = container.querySelector(".advquests .q")!;
      for (const t of types) row.dispatchEvent(new Event(t, { bubbles: true }));
      expect(seen).toEqual([]);
    } finally {
      for (const t of types) window.removeEventListener(t, listen);
    }
  });

  it("is only over the world map: not over the region's pins, not without quests, never on the phone", async () => {
    pc(true);
    const a = render(Adventure, { props: props() });
    await fireEvent.click(await mapUp());
    expect(document.querySelector(".regionmenu")).not.toBeNull();
    expect(document.querySelector(".advquests")).toBeNull();
    a.unmount();
    const b = render(Adventure, { props: props({ quests: null }) });
    await mapUp();
    expect(document.querySelector(".advquests")).toBeNull();
    b.unmount();
    pc(false);
    render(Adventure, { props: props() });
    await mapUp();
    expect(document.querySelector(".advquests")).toBeNull();
    expect(document.querySelector(".pctrack")).toBeNull();
  });
});

describe("the folded state's storage (questPanel.ts)", () => {
  it("reads unfolded when nothing is kept, or when storage throws", () => {
    expect(readFolded("k", { getItem: () => null })).toBe(false);
    expect(readFolded("k", { getItem: () => { throw new Error("blocked"); } })).toBe(false);
    expect(readFolded("k", null)).toBe(false);
    expect(readFolded("k", { getItem: () => "1" })).toBe(true);
  });
  it("writes without throwing when storage throws", () => {
    const boom = { setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("blocked"); } };
    expect(() => writeFolded("k", true, boom)).not.toThrow();
    expect(() => writeFolded("k", false, boom)).not.toThrow();
  });
});
