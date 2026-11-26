/**
 * The village's social windows on the PC layout (the developer, 2026-10-17):
 * Quests, Guild, a guild's own window, Friends, Ranking, Event, a player's
 * Profile and Settings are drawn as windows beside the village HUD, as the
 * Shop is (ui/Stage.svelte `area`), and their house draws no Esc cap - Esc
 * still closes them (hotkeys.ts). Their
 * confirms stand in the same area, over the window. Off the PC layout every
 * one of them is drawn as it always was. Quests puts the finished ones first,
 * on the PC layout only.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The guild window's painted backdrop needs a real 2D canvas; not under test.
vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Quests from "../quests/Quests.svelte";
import Guild from "./Guild.svelte";
import GuildDetail from "./GuildDetail.svelte";
import Friends from "./Friends.svelte";
import Ranking from "./Ranking.svelte";
import Event from "./Event.svelte";
import Profile from "./Profile.svelte";
import Settings from "./Settings.svelte";
import Confirm from "../ui/Confirm.svelte";
import { installPcLayout, pcHudBeside, PC_QUERY, PC_HUD, PC_WINDOW_INSETS } from "../pcLayout";
import type { AccountView, AllQuestsView, GuildView, QuestView } from "../api";

// Profile fits its name with measureText, so that one call gets a real width.
const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : k === "measureText" ? () => ({ width: 10 }) : anything),
  apply: () => anything,
});
let realGetContext: typeof HTMLCanvasElement.prototype.getContext;
// Settings sizes itself through bind:clientWidth (a ResizeObserver), which jsdom has not.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
beforeAll(() => {
  realGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
});
afterAll(() => { HTMLCanvasElement.prototype.getContext = realGetContext; });

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => pc(false));

const account = { id: "me", name: "Me", heroes: [], activeTeam: [], defenseTeam: [], guildDefenseTeam: [], gear: [] } as unknown as AccountView;
const guild = {
  id: "g1", name: "Knights", tag: "KN", level: 1, elo: 1000, memberCount: 1, memberCap: 30,
  leaderId: "me", leaderName: "Me", createdAt: 0, joinPolicy: "open",
  members: [{ id: "me", name: "Me", level: 1, isLeader: true }],
} as unknown as GuildView;
const quest = (id: string, over: Partial<QuestView> = {}): QuestView =>
  ({ id, period: "daily", description: `Quest ${id}`, target: 3, progress: 1, complete: false, claimed: false, reward: { gold: 5 }, ...over }) as QuestView;
// The server's order: running, claimed, running, waiting, waiting.
const quests = {
  daily: [
    quest("a"), quest("b", { complete: true, claimed: true, progress: 3 }), quest("c"),
    quest("d", { complete: true, progress: 3 }), quest("e", { complete: true, progress: 3 }),
  ],
  weekly: [], monthly: [],
} as unknown as AllQuestsView;

const WINDOWS: [string, () => ReturnType<typeof render>][] = [
  ["Quests", () => render(Quests, { quests, onClaim: () => {}, onClaimAll: () => {} })],
  ["Guild", () => render(Guild, { account, myGuild: null, guildConfig: null, pendingRequests: [], invites: [], guilds: [] } as never)],
  ["a guild's window", () => render(GuildDetail, { guild, isMine: true, myAccountId: "me", account, onBack: () => {} } as never)],
  ["Friends", () => render(Friends, { friends: null, myName: "Me" } as never)],
  ["Ranking", () => render(Ranking, { players: [], guilds: [], selfId: "me" } as never)],
  ["Event", () => render(Event, {})],
  ["Profile", () => render(Profile, { account } as never)],
  ["Settings", () => render(Settings, { account } as never)],
];
/** Settings sizes itself to its content (Modal autoSize), which jsdom never measures: no frame, no house to look at. */
const SELF_SIZED = new Set(["Settings"]);

/** The window's layer: its own left edge is past the PC HUD only when it is drawn in an area. */
const layerLeft = (c: HTMLElement) => (c.querySelector(".ui-layer") as HTMLElement | null)?.style.left;
const house = (c: HTMLElement) => c.querySelector('[aria-label="Back to the village"], .pc-win-close');

describe("the village's social windows on the PC layout", () => {
  for (const [name, open] of WINDOWS) {
    it(`${name} is drawn beside the village HUD, its house without an Esc cap`, () => {
      pc(true);
      const { container } = open();
      expect(layerLeft(container)).toBe(`${Math.min(PC_WINDOW_INSETS.left, PC_HUD.left)}px`);
      if (SELF_SIZED.has(name)) return;
      expect(house(container)).not.toBeNull();
      expect(house(container)!.querySelector("kbd")).toBeNull();
    });

    it(`${name} is drawn as before off the PC layout`, () => {
      pc(false);
      const { container } = open();
      expect(layerLeft(container)).toBe("");
      expect(container.querySelector("kbd")).toBeNull();
    });
  }

  it("App keeps the village HUD beside every one of them", () => {
    const app = readFileSync(resolve(process.cwd(), "src/App.svelte"), "utf8");
    expect(app, "App asks pcLayout.ts whether the HUD stays").toMatch(/pcHudBeside\(activeScreen,/);
    for (const tab of ["quests", "guild", "friends", "ranking", "event", "profile", "settings"]) {
      expect(pcHudBeside(tab, { heroesWindow: true, adventureLoading: false }), tab).toBe(true);
    }
  });
});

describe("a confirm over a PC window", () => {
  it("Settings' DELETE ACCOUNT stands in the window's area on the PC layout, over the whole box off it", async () => {
    for (const on of [true, false]) {
      pc(on);
      const r = render(Settings, { account, onDeleteAccount: () => Promise.resolve({ confirmPhrase: "DELETE" }) } as never);
      await fireEvent.click(r.getByText("Delete account"));
      const layer = [...r.container.querySelectorAll(".st-deletelayer .ui-layer")][0] as HTMLElement | undefined;
      expect(layer, `delete dialog, pc ${on}`).toBeTruthy();
      expect(layer!.style.left).toBe(on ? `${PC_HUD.left}px` : "");
      r.unmount();
    }
  });

  it("stands in the window's area when it is given one, over the whole box when not", () => {
    const a = render(Confirm, { confirmLabel: "YES", onConfirm: () => {}, area: PC_WINDOW_INSETS });
    expect(layerLeft(a.container)).toBe(`${PC_HUD.left}px`);
    a.unmount();
    const b = render(Confirm, { confirmLabel: "YES", onConfirm: () => {} });
    expect(layerLeft(b.container)).toBe("");
  });

  it("is given the area by every social window that opens one", () => {
    for (const f of ["Guild", "GuildDetail", "Friends"]) {
      const src = readFileSync(resolve(process.cwd(), `src/lib/social/${f}.svelte`), "utf8");
      const confirm = src.match(/<Confirm[\s\S]*?\/>/)?.[0] ?? "";
      expect(confirm, f).toMatch(/area=\{\$pcLayout \? PC_WINDOW_INSETS : null\}/);
    }
  });
});

describe("the Quests window's order", () => {
  const names = (c: HTMLElement) => [...c.querySelectorAll(".qs-row")].map((r) => r.textContent?.match(/Quest (\w)/)?.[1]);

  it("puts every finished quest first on the PC layout", () => {
    pc(true);
    const { container } = render(Quests, { quests, onClaim: () => {}, onClaimAll: () => {} });
    expect(names(container)).toEqual(["d", "e", "b", "a", "c"]);
  });

  it("keeps the server's order off the PC layout", () => {
    pc(false);
    const { container } = render(Quests, { quests, onClaim: () => {}, onClaimAll: () => {} });
    expect(names(container)).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("the house without its cap", () => {
  it("still closes the window", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const { container } = render(Event, { onNavigate });
    await fireEvent.click(house(container)!);
    expect(onNavigate).toHaveBeenCalledWith("village");
  });
});
