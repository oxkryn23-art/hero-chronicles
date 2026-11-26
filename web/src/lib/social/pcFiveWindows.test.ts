/**
 * Quests, Friends, Ranking, Profile and Settings on the PC layout (2026-10-31,
 * the UI proposals' round 4): what used to stand behind tabs stands side by
 * side, and every press still goes where it went. Off the PC layout the tabs
 * are still there (pcVillageWindows.test.ts and each window's own test).
 */
import { render, screen, fireEvent, within } from "@testing-library/svelte";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Quests from "../quests/Quests.svelte";
import Friends from "./Friends.svelte";
import Ranking from "./Ranking.svelte";
import Profile from "./Profile.svelte";
import Settings from "./Settings.svelte";
import { installPcLayout, PC_QUERY } from "../pcLayout";
import { FRAME_FILL_INSET } from "../equipment/shared.js";
import { ASK } from "./socialConfirm";
import { PC_FRIENDS, pcRequestsHeight } from "./friendsLayout";
import { PC_RANKING, pcRowY, TOP_N } from "./rankingLayout";
import { PC_PROFILE, WINDOW_NO_ACHIEVEMENTS, CARDS } from "./profileLayout";
import { ACHIEVEMENTS_VISIBLE } from "../featureFlags";
import type { AccountView, AllQuestsView, PublicProfile, QuestView } from "../api";
import { PC_FULL_WINDOW } from "../ui/pcKit";

const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : k === "measureText" ? () => ({ width: 10 }) : anything),
  apply: () => anything,
});
let realGetContext: typeof HTMLCanvasElement.prototype.getContext;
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

const quest = (id: string, over: Partial<QuestView> = {}): QuestView =>
  ({ id, period: "daily", description: `Quest ${id}`, target: 3, progress: 1, complete: false, claimed: false, reward: { gold: 5 }, ...over }) as QuestView;
const done = { complete: true, progress: 3 };
const H = 3_600_000;

describe("Quests on the PC layout", () => {
  const quests = {
    daily: [quest("d1"), quest("d2", done)],
    weekly: [quest("w1", done), quest("w2", done), quest("w3")],
    monthly: [quest("m1")],
    msToReset: { daily: 5 * H + 7 * 60_000, weekly: 50 * H, monthly: 130 * H },
  } as unknown as AllQuestsView;

  it("shows the three periods at once, each with its own countdown and no tabs", () => {
    pc(true);
    const { container } = render(Quests, { quests, onClaim: () => {}, onClaimAll: () => {} });
    expect(container.querySelectorAll(".qs-row").length).toBe(6);
    const text = container.textContent ?? "";
    for (const t of ["DAILY QUESTS", "WEEKLY QUESTS", "MONTHLY QUESTS"]) expect(text).toContain(t);
    // Numbers no period length could produce: the server's time left, per column.
    expect(text).toMatch(/05:0(7:00|6:59)/);
    expect(text).toMatch(/2d 0(2:00|1:59)/);
    expect(text).toMatch(/5d (10:00|09:59)/);
    expect(screen.queryByRole("button", { name: /^DAILY QUESTS/ })).toBeNull();
  });

  it("CLAIM ALL takes its own column's finished quests, no other's", async () => {
    pc(true);
    const onClaimAll = vi.fn();
    render(Quests, { quests, onClaim: () => {}, onClaimAll });
    await fireEvent.click(screen.getByRole("button", { name: "Claim every finished weekly quest" }));
    expect(onClaimAll).toHaveBeenCalledWith(["w1", "w2"]);
  });

  it("CLAIM on a card claims that quest; a running one cannot be pressed", async () => {
    pc(true);
    const onClaim = vi.fn();
    render(Quests, { quests, onClaim, onClaimAll: () => {} });
    await fireEvent.click(screen.getByRole("button", { name: "Claim: Quest d2" }));
    expect(onClaim).toHaveBeenCalledWith("d2");
    expect(screen.queryByRole("button", { name: "Claim: Quest m1" })).toBeNull();
  });

  it("stands in the kit's window, the full box, its X going to the village; off the PC layout in the old frame", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const on = render(Quests, { quests, onNavigate, onClaim: () => {}, onClaimAll: () => {} });
    const win = on.container.querySelector<HTMLElement>(".pc-win")!;
    expect(win).not.toBeNull();
    expect([win.style.width, win.style.height, win.style.left, win.style.top]).toEqual(["1672px", "941px", "0px", "0px"]);
    expect(on.container.querySelector('[aria-label="Back to the village"]')).toBeNull();
    await fireEvent.click(on.container.querySelector<HTMLElement>(".pc-win-close")!);
    expect(onNavigate).toHaveBeenCalledWith("village");
    on.unmount();
    pc(false);
    const { container } = render(Quests, { quests, onClaim: () => {}, onClaimAll: () => {} });
    expect(container.querySelector(".pc-win")).toBeNull();
    expect(container.querySelector('[aria-label="Back to the village"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: /^DAILY QUESTS/ })).toBeTruthy();
  });

  it("says so in the kit's empty line for a period with no quests, in that column alone", () => {
    pc(true);
    const { container } = render(Quests, { quests: { ...quests, monthly: [] }, onClaim: () => {}, onClaimAll: () => {} });
    const empty = container.querySelectorAll(".pc-empty");
    expect(empty.length).toBe(1);
    expect(empty[0]!.textContent).toContain("No quests right now.");
  });
});

describe("Friends on the PC layout", () => {
  const row = (id: string, name: string) => ({ id, name, level: 3, waitingMs: 1000 });
  const friends = {
    maxIncoming: 10,
    friends: [row("f1", "Borin"), row("f2", "Elowen")],
    incoming: [row("in", "Isolde")],
    outgoing: [row("out", "Wrenna")],
  };

  it("has the list, ADD A FRIEND and REQUESTS on screen at once, each press as it was", async () => {
    pc(true);
    const onAccept = vi.fn();
    const onCancel = vi.fn();
    const onAdd = vi.fn();
    const onMessage = vi.fn();
    render(Friends, { props: { friends, myName: "Me", onAccept, onCancel, onAdd, onMessage, onClearRequests: () => {} } });
    // No tab was pressed for any of these.
    await fireEvent.click(screen.getByRole("button", { name: "Message Borin" }));
    expect(onMessage).toHaveBeenCalledWith("f1", "Borin");
    await fireEvent.click(screen.getByRole("button", { name: "Accept Isolde" }));
    expect(onAccept).not.toHaveBeenCalled();
    expect(screen.getByText(ASK.acceptFriend("Isolde"))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onAccept).toHaveBeenCalledWith("in");
    await fireEvent.click(screen.getByRole("button", { name: "Cancel request to Wrenna" }));
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onCancel).toHaveBeenCalledWith("out");
    expect(screen.getByRole("button", { name: "Decline all" })).toBeTruthy();
    await fireEvent.input(screen.getByLabelText("Find a player by name"), { target: { value: "Nova" } });
    await fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(onAdd).toHaveBeenCalledWith("Nova");
  });

  it("the search narrows the friends and leaves the name of a request alone", async () => {
    pc(true);
    render(Friends, { props: { friends, myName: "Me" } });
    await fireEvent.input(screen.getByLabelText("Search friends"), { target: { value: "elo" } });
    expect(screen.queryByRole("button", { name: "Message Borin" })).toBeNull();
    expect(screen.getByRole("button", { name: "Message Elowen" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Accept Isolde" })).toBeTruthy();
  });

  it("its panels stay in the window, and the requests list is as tall as its rows", () => {
    const P = PC_FRIENDS;
    expect(P.list.x + P.list.w).toBeLessThan(P.add.x);
    expect(P.add.y + P.add.h).toBeLessThan(P.requests.y);
    // The content's margins: 26 left and right, down to y 917.
    expect(P.list.x).toBe(26);
    expect(P.requests.x + P.requests.w).toBe(PC_FULL_WINDOW.w - 26);
    expect(P.requests.y + P.requests.h).toBe(917);
    expect(P.list.y + P.list.h).toBe(917);
    expect(P.field.y + P.field.h).toBeLessThanOrEqual(P.add.h - FRAME_FILL_INSET);
    expect("SEND REQUEST".length * 12 + 16).toBeLessThanOrEqual(P.field.sendW);
    expect("DECLINE".length * 12 + 16).toBeLessThanOrEqual(P.reqBtn.w);
    expect("MESSAGE".length * 12 + 16).toBeLessThanOrEqual(P.btn.w);
    expect("DECLINE ALL".length * 12 + 16).toBeLessThanOrEqual(P.clear.w);
    expect(pcRequestsHeight(2, 0)).toBe(2 * P.reqRowH);
    expect(pcRequestsHeight(1, 1)).toBe(2 * P.reqRowH + P.sentH);
  });

  it("stands in the kit's full window on the PC, its X closes it; off the PC the old frame and house", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const a = render(Friends, { props: { friends, myName: "Me", onNavigate } });
    expect((a.container.querySelector(".pc-win") as HTMLElement).style.width).toBe(`${PC_FULL_WINDOW.w}px`);
    expect(a.container.querySelector('[aria-label="Back to the village"]')).toBeNull();
    expect(a.container.querySelector(".ui-kit-panel")).not.toBeNull();
    await fireEvent.click(a.container.querySelector(".pc-win-close")!);
    expect(onNavigate).toHaveBeenCalledWith("village");
    a.unmount();
    pc(false);
    const b = render(Friends, { props: { friends, myName: "Me" } });
    expect(b.container.querySelector(".pc-win")).toBeNull();
    expect(b.container.querySelector('[aria-label="Back to the village"]')).not.toBeNull();
    expect(b.container.querySelector(".ui-kit-panel")).toBeNull();
    expect(screen.getByRole("button", { name: /^FRIENDS/ })).toBeTruthy();
  });

  it("its Confirm takes the kit's look on the PC only", async () => {
    pc(true);
    const a = render(Friends, { props: { friends, myName: "Me" } });
    await fireEvent.click(screen.getByRole("button", { name: "Remove Borin" }));
    expect(screen.getByRole("button", { name: "YES" }).querySelector(".ui-kit-btn")).not.toBeNull();
    a.unmount();
    pc(false);
    render(Friends, { props: { friends, myName: "Me" } });
    await fireEvent.click(screen.getByRole("button", { name: "Remove Borin" }));
    expect(screen.getByRole("button", { name: "YES" }).querySelector(".ui-kit-btn")).toBeNull();
  });
});

describe("Ranking on the PC layout", () => {
  const player = (i: number) => ({ id: `p${i}`, name: `Player${i}`, level: 5, elo: 1000 - i, rank: i + 1, avatarUrl: null });
  const guild = (i: number) => ({ id: `g${i}`, name: `Guild${i}`, tag: `G${i}`, level: 2, elo: 500 - i, rank: i + 1 });
  const players = Array.from({ length: 12 }, (_, i) => player(i));
  const guilds = [guild(0), guild(1)];

  it("shows both boards at once, and a row opens its own", async () => {
    pc(true);
    const onOpenPlayer = vi.fn();
    const onOpenGuild = vi.fn();
    render(Ranking, { props: { players, guilds, selfId: "nobody", onOpenPlayer, onOpenGuild } as never });
    await fireEvent.click(screen.getByRole("button", { name: "Player3 profile" }));
    expect(onOpenPlayer).toHaveBeenCalledWith("p3");
    await fireEvent.click(screen.getByRole("button", { name: "Guild1 guild" }));
    expect(onOpenGuild).toHaveBeenCalledWith("g1");
    expect(screen.queryByRole("button", { name: "Player10 profile" }), "the top ten, as on the phone").toBeNull();
  });

  it("pins the player's own row under the board when they are below the ten", () => {
    pc(true);
    const { container } = render(Ranking, { props: { players, guilds, selfId: "p11" } as never });
    const pinned = [...container.querySelectorAll(".rank-pcname")].find((n) => n.textContent?.includes("Player11"));
    expect(pinned?.textContent).toContain("you");
    // Rank 12, Elo 989: only that row holds them.
    expect(pinned!.parentElement!.textContent).toMatch(/12\s+Player11\s+you\s+5\s+989/);
  });

  it("lights the row itself, once, when they are in the ten", () => {
    pc(true);
    const { container } = render(Ranking, { props: { players, guilds, selfId: "p2" } as never });
    const named = [...container.querySelectorAll(".rank-pcname")].filter((n) => n.textContent?.includes("Player2"));
    expect(named.length).toBe(1);
    expect(named[0]!.textContent).toContain("you");
    expect(container.querySelectorAll(".rank-mine").length).toBe(1);
  });

  it("says so when the player is on no ladder", () => {
    pc(true);
    const { container } = render(Ranking, { props: { players, guilds, selfId: "nobody" } as never });
    expect(container.textContent).toContain("You are not ranked yet");
  });

  it("fits the ten rows and the pinned one in the panel", () => {
    const P = PC_RANKING;
    expect(pcRowY(TOP_N - 1) + P.rowH).toBeLessThanOrEqual(P.boardY + P.leftH);
    expect(P.boardY + P.leftH).toBeLessThan(P.selfY);
    expect(P.selfY + P.rowH).toBe(P.h);
    expect(P.y + P.h).toBe(917);
    expect(P.leftX).toBe(26);
    expect(P.rightX + P.w).toBe(PC_FULL_WINDOW.w - 26);
    expect(P.cols.eloRight).toBeLessThanOrEqual(P.rowW);
  });

  it("stands in the kit's full window on the PC, its X closes it; off the PC the old frame and the tabs", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const a = render(Ranking, { props: { players, guilds, selfId: "nobody", onNavigate } as never });
    expect((a.container.querySelector(".pc-win") as HTMLElement).style.width).toBe(`${PC_FULL_WINDOW.w}px`);
    expect(a.container.querySelector('[aria-label="Back to the village"]')).toBeNull();
    await fireEvent.click(a.container.querySelector(".pc-win-close")!);
    expect(onNavigate).toHaveBeenCalledWith("village");
    a.unmount();
    pc(false);
    const b = render(Ranking, { props: { players, guilds, selfId: "nobody" } as never });
    expect(b.container.querySelector(".pc-win")).toBeNull();
    expect(b.container.querySelector('[aria-label="Back to the village"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "GUILDS" })).toBeTruthy();
  });
});

describe("Profile on the PC layout", () => {
  it("stands in the kit's full window, the old frame off the PC layout", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const on = render(Profile, { props: { account, onNavigate } });
    const win = on.container.querySelector(".pc-win") as HTMLElement;
    // without the achievements' grid it is the player's column alone (ACHIEVEMENTS_VISIBLE)
    expect(win.style.width).toBe(`${ACHIEVEMENTS_VISIBLE ? PC_PROFILE.width : PC_PROFILE.compact.w}px`);
    expect(win.style.height).toBe(`${PC_PROFILE.height}px`);
    expect(on.container.querySelector('[aria-label="Back to the village"]'), "no house").toBeNull();
    expect(win.querySelector(".pc-win-head [aria-label='Settings']"), "the gear in the title row").not.toBeNull();
    await fireEvent.click(on.container.querySelector('[aria-label="Close"]')!);
    expect(onNavigate).toHaveBeenCalledWith("village");
    on.unmount();
    pc(false);
    const off = render(Profile, { props: { account } });
    expect(off.container.querySelector(".pc-win")).toBeNull();
    expect(off.container.querySelector('[aria-label="Back to the village"]')).not.toBeNull();
    expect(off.container.querySelector('[aria-label="Settings"]')).not.toBeNull();
  });

  it("keeps the back arrow for a profile opened from another window", async () => {
    pc(true);
    const onBack = vi.fn();
    const { container } = render(Profile, { props: { account, viewing: other, onBack } });
    await fireEvent.click(container.querySelector('.pc-win-head [aria-label="Back"]')!);
    expect(onBack).toHaveBeenCalledOnce();
  });

  const account = {
    id: "me", name: "Me", playerLevel: 7, pvpRating: 321, guild: { id: "g", name: "Knights", tag: "KN" }, avatarUrl: null,
    playerXp: 650, playerXpPerLevel: 100, playerMaxLevel: 50,
  } as unknown as AccountView;
  const other = { accountId: "o", name: "Rival", playerLevel: 9, pvpRating: 654, guild: null, avatarUrl: null } as PublicProfile;

  it("your own: the real values, the photo button, the gear, the XP into this level", async () => {
    pc(true);
    const onNavigate = vi.fn();
    const { container } = render(Profile, { props: { account, onNavigate } });
    const text = container.textContent ?? "";
    for (const t of ["LEVEL 7", "321", "KNIGHTS"]) expect(text).toContain(t);
    expect((container.querySelector(".pf-xpfill") as HTMLElement).style.width).toBe("50%");
    expect(screen.getByRole("button", { name: "Change photo" })).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(onNavigate).toHaveBeenCalledWith("settings");
  });

  it("someone else's: their values, a report button, no gear and no XP bar", async () => {
    pc(true);
    const { container } = render(Profile, { props: { account, viewing: other } });
    const text = container.textContent ?? "";
    for (const t of ["RIVAL", "LEVEL 9", "654", "NO GUILD"]) expect(text).toContain(t);
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Change photo" })).toBeNull();
    expect(container.querySelector(".pf-xp")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Report player" }));
    expect(document.body.textContent).toContain("Rival");
  });

  it.runIf(ACHIEVEMENTS_VISIBLE)("draws every achievement locked and claims no count: there is no achievement system", () => {
    pc(true);
    const { container } = render(Profile, { props: { account } });
    expect(container.querySelectorAll(".ui-padlock").length).toBe(8);
    expect(container.textContent).not.toMatch(/\d\s*\/\s*8/);
  });

  it.runIf(!ACHIEVEMENTS_VISIBLE)("shows no achievements at all, PC or phone, and the windows shrink to what is left", () => {
    for (const on of [true, false]) {
      pc(on);
      const { container, unmount } = render(Profile, { props: { account } });
      expect(container.querySelectorAll(".ui-padlock").length, `pc=${on}`).toBe(0);
      expect(container.textContent?.toLowerCase(), `pc=${on}`).not.toContain("achievement");
      expect(container.querySelector('[aria-label="First Win"]'), `pc=${on}`).toBeNull();
      unmount();
    }
    const P = PC_PROFILE;
    // the PC window is the player's column with its margins, centred
    expect(P.compact.w).toBe(P.side.x * 2 + P.side.w);
    expect(P.compact.x * 2 + P.compact.w).toBe(PC_FULL_WINDOW.w);
    // the phone window ends where the cards end, plus their own 36 px margin
    expect(WINDOW_NO_ACHIEVEMENTS.height).toBe(CARDS.y + CARDS.h + CARDS.x);
  });

  it("fits the left column and the grid in the window", () => {
    const P = PC_PROFILE;
    expect(P.photo.y + P.photo.size).toBeLessThan(P.nameY);
    expect(P.action.y + P.action.h).toBeLessThanOrEqual(P.side.h - FRAME_FILL_INSET);
    expect(P.cards.y + P.cards.h).toBeLessThanOrEqual(P.height - FRAME_FILL_INSET);
    expect(P.grid.pad * 2 + P.grid.tileW * 4 + P.grid.tileGap * 3).toBeLessThanOrEqual(P.grid.w);
    expect(P.grid.headH + P.grid.pad * 2 + P.grid.tileH * 2 + P.grid.tileGap).toBeLessThanOrEqual(P.grid.h);
    // the content's rectangle, symmetric
    expect(P.side.x).toBe(26);
    expect(P.grid.x + P.grid.w).toBe(P.width - 26);
    expect(P.side.y).toBe(96);
    expect(P.cards.y + P.cards.h).toBe(917);
    expect(P.grid.y + P.grid.h).toBe(917);
    expect(P.cards.valueMin, "never under the kit's floor").toBeGreaterThanOrEqual(16);
  });
});

describe("Settings on the PC layout", () => {
  const account = { id: "me", name: "Me", publicCode: "AB12-CD34", devTools: false } as unknown as AccountView;

  it("frames its sections there and nowhere else, with every control still in them", () => {
    pc(true);
    const a = render(Settings, { props: { account, onDeleteAccount: () => Promise.resolve({}) } as never });
    expect(a.container.querySelector(".st-pc")).not.toBeNull();
    const view = within(a.container);
    for (const name of ["SIGN OUT", "Copy support ID", "Delete account"]) {
      expect(view.getByRole("button", { name }), name).toBeTruthy();
    }
    expect(view.getAllByRole("slider").length).toBe(2);
    a.unmount();
    pc(false);
    const b = render(Settings, { props: { account } as never });
    expect(b.container.querySelector(".st-pc")).toBeNull();
  });

  it("draws no empty DEV section on the PC layout, the buttons when there are any", () => {
    pc(true);
    const dev = { ...account, id: "dev", devTools: true } as AccountView;
    const a = render(Settings, { props: { account: dev } as never });
    expect(a.container.querySelector(".st-sec-dev")).toBeNull();
    a.unmount();
    const b = render(Settings, { props: { account: dev, hasPreviousAccount: true } as never });
    expect(within(b.container).getByRole("button", { name: "Back to previous account" })).toBeTruthy();
  });
});
