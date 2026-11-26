/**
 * The alert badge in every place it stands (the developer, 2026-11-09): one
 * component (ui/AlertBadge.svelte), never a number, shown where something
 * waits for the player and nowhere else - the menu (PC and phone), a
 * window's tabs, columns and rows, the chat. Each place is rendered with the
 * thing to do and without it.
 */
import { render, screen } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("./ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import AlertBadge from "./ui/AlertBadge.svelte";
import PcHud from "./PcHud.svelte";
import QuestTracker from "./QuestTracker.svelte";
import Quests from "./quests/Quests.svelte";
import Friends from "./social/Friends.svelte";
import GuildDetail from "./social/GuildDetail.svelte";
import PcGuild from "./social/PcGuild.svelte";
import Guild from "./social/Guild.svelte";
import DmTab from "./chat/DmTab.svelte";
import TabRow from "./ui/TabRow.svelte";
import Stage from "./ui/Stage.svelte";
import { createRawSnippet } from "svelte";
import { installPcLayout, PC_QUERY } from "./pcLayout";
import { markEventSeen, resetAlertsForTest } from "./alerts";
import type { AccountView, AllQuestsView, GuildRole, GuildView, QuestView } from "./api";
import type { InviteFacts } from "./social/guildBrowse";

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
afterEach(() => { pc(false); resetAlertsForTest(); });

const BADGE = "[data-alert-badge]";
const badgesIn = (el: Element) => [...el.querySelectorAll(BADGE)];

describe("the badge itself", () => {
  it("is a picture with a name and no text: a disc and a gold mark, sharp at any size", () => {
    const { container } = render(AlertBadge, { props: { size: 24, label: "A quest is ready" } });
    const b = container.querySelector(BADGE) as HTMLElement;
    expect(b.getAttribute("role")).toBe("img");
    expect(b.getAttribute("aria-label")).toBe("A quest is ready");
    expect(b.textContent!.trim()).toBe("");
    expect(b.style.width).toBe("max(24px, calc(12px / var(--stage-scale, 1)))");
    expect(b.querySelector("svg circle")).not.toBeNull();
    expect(b.querySelector("svg")!.getAttribute("viewBox")).toBe("0 0 32 32");
  });

  it("gives every badge its own gradients, so hiding one never blanks another", () => {
    const { container } = render(AlertBadge);
    render(AlertBadge);
    const ids = [...document.querySelectorAll(`${BADGE} radialGradient`)].map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    // its fill points at its own gradient
    const own = container.querySelector("radialGradient")!.id;
    expect(container.querySelector("circle")!.getAttribute("fill")).toBe(`url(#${own})`);
  });

  it("takes no press, pops once, never loops, and only fades under reduced motion", () => {
    const src = readFileSync(resolve(__dirname, "ui/AlertBadge.svelte"), "utf8");
    const style = src.slice(src.indexOf("<style>"));
    expect(style).toMatch(/\.alert-badge\s*\{[^}]*pointer-events:\s*none/);
    expect(style).toMatch(/animation:\s*alert-badge-pop\s+\d+ms[^;]*both;/);
    expect(style).not.toMatch(/infinite/);
    expect(style).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.alert-badge\s*\{\s*animation:\s*alert-badge-fade/);
    // no text, no emoji: the mark is drawn
    expect(src).not.toMatch(/[\u{1F300}-\u{1FAFF}❗❕]/u);
  });

  it("is the only notification badge in the client: no number badge and no old painted disc are left", () => {
    for (const f of ["PcHud.svelte", "World.svelte", "chat/DmTab.svelte", "ui/Badge.svelte", "ui/PcTabs.svelte", "QuestTracker.svelte"]) {
      const src = readFileSync(resolve(__dirname, f), "utf8");
      expect(src, f).not.toContain("notify-badge.png");
      expect(src, f).not.toContain("notifyBadge");
      expect(src, f).not.toMatch(/"99\+"/);
    }
  });
});

const baseAccount = (over: Partial<AccountView> = {}) => ({
  id: "me", name: "Player", gold: 10, energy: 60, energyCap: 120, playerLevel: 7, guild: null,
  playerXp: 0, playerXpPerLevel: 200, playerMaxLevel: 50, unlockedRegions: [], freeRollReady: false,
  notifications: { unread: 0, items: [] }, badges: { quests: 0, friends: 0, guild: 0, event: null }, event: null, ...over,
} as unknown as AccountView);

describe("the PC side menu", () => {
  const rowsWithBadge = (c: Element) =>
    [...c.querySelectorAll(".pcnav .item")].filter((r) => r.querySelector(BADGE)).map((r) => r.querySelector("span")!.textContent);

  it("badges exactly the entries with something to do", () => {
    pc(true);
    const none = render(PcHud, { props: { account: baseAccount(), onNav: () => {}, onClose: () => {} } });
    expect(rowsWithBadge(none.container)).toEqual([]);
    none.unmount();
    const all = render(PcHud, { props: {
      account: baseAccount({ freeRollReady: true, badges: { quests: 1, friends: 1, guild: 1, event: "t:running" }, event: { name: "Trial", endsAt: 1 } }),
      onNav: () => {}, onClose: () => {},
    } });
    expect(rowsWithBadge(all.container)).toEqual(["Summon", "Quests", "Guild", "Friends", "Event"]);
    // LIVE stays beside the Event's badge
    expect(all.container.querySelector(".pcnav .live")!.textContent).toBe("LIVE");
  });

  it("takes the Event's badge away once the window was opened, LIVE staying", async () => {
    pc(true);
    const { container } = render(PcHud, { props: {
      account: baseAccount({ badges: { quests: 0, friends: 0, guild: 0, event: "t:running" }, event: { name: "Trial", endsAt: 1 } }),
      onNav: () => {}, onClose: () => {},
    } });
    expect(rowsWithBadge(container)).toEqual(["Event"]);
    markEventSeen("t:running", () => Promise.resolve());
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(rowsWithBadge(container)).toEqual([]);
    expect(container.querySelector(".pcnav .live")).not.toBeNull();
  });
});

const quest = (id: string, over: Partial<QuestView> = {}): QuestView =>
  ({ id, period: "daily", description: `Quest ${id}`, target: 3, progress: 1, complete: false, claimed: false, reward: { gold: 5 }, ...over }) as QuestView;
const ready = { complete: true, progress: 3 };
const claimed = { complete: true, progress: 3, claimed: true };

describe("the quest tracker", () => {
  it("shows the badge, not a count, while a quest is ready, and none once it is claimed", () => {
    pc(true);
    const a = render(QuestTracker, { props: { quests: [quest("a", ready), quest("b", ready), quest("c")], onOpen: () => {} } });
    expect(badgesIn(a.container).length).toBe(1);
    expect(a.container.textContent).not.toMatch(/to claim/);
    a.unmount();
    const b = render(QuestTracker, { props: { quests: [quest("a", claimed), quest("c")], onOpen: () => {} } });
    expect(badgesIn(b.container).length).toBe(0);
  });
});

describe("the Quests window", () => {
  const quests = {
    daily: [quest("d1"), quest("d2", ready), quest("d3", claimed)],
    weekly: [quest("w1", claimed)],
    monthly: [quest("m1", ready), quest("m2", ready)],
  } as unknown as AllQuestsView;

  it("on the PC: a badge on each column with something to claim, and on each CLAIM that can be pressed", () => {
    pc(true);
    const { container } = render(Quests, { props: { quests, onClaim: () => {}, onClaimAll: () => {} } });
    const heads = [...container.querySelectorAll(".qs-pc-title")];
    expect(heads.map((h) => !!h.querySelector(BADGE))).toEqual([true, false, true]);
    // every row badge in the window, claimed and running rows included: only the ready ones carry one
    const rowBadges = [...container.querySelectorAll(".qs-row " + BADGE)].map((b) => b.getAttribute("aria-label"));
    expect(rowBadges.sort()).toEqual(["Ready to claim: Quest d2", "Ready to claim: Quest m1", "Ready to claim: Quest m2"]);
    // ...and each sits on its row's CLAIM
    for (const b of container.querySelectorAll(".qs-row " + BADGE)) expect(b.closest('[aria-label^="Claim: "]')).not.toBeNull();
  });

  it("on the phone: the tabs with something to claim, and the rows", () => {
    const { container } = render(Quests, { props: { quests, onClaim: () => {}, onClaimAll: () => {} } });
    // daily is open: one ready row of three
    const rowBadges = [...container.querySelectorAll(".qs-row " + BADGE)].map((b) => b.getAttribute("aria-label"));
    expect(rowBadges).toEqual(["Ready to claim: Quest d2"]);
    // DAILY and MONTHLY carry the badge, WEEKLY (all claimed) does not: three tabs, two badges
    expect(container.querySelectorAll(".ui-badge").length).toBe(2);
  });
});

describe("a TabRow tab (the phone's windows)", () => {
  it("carries the badge above zero and nothing at zero, never the count", () => {
    const { container } = render(TabRow, { props: {
      x: 0, y: 0, tabW: 100, tabH: 40, activeKey: "a", onSelect: () => {},
      tabs: [{ key: "a", label: "A", badge: 0 }, { key: "b", label: "B", badge: 5 }],
    } });
    expect(container.querySelectorAll(BADGE).length).toBe(1);
    expect(container.querySelector(BADGE)!.textContent).toBe("");
  });
});

describe("Friends on the PC", () => {
  const row = (id: string, name: string) => ({ id, name, level: 3, waitingMs: 1000 });
  const friends = (incoming: ReturnType<typeof row>[]) => ({ maxIncoming: 10, friends: [row("f1", "Borin")], incoming, outgoing: [row("o", "Wrenna")] });

  it("badges REQUESTS while a request waits, without its number in the title", () => {
    pc(true);
    const a = render(Friends, { props: { friends: friends([row("in", "Isolde")]), myName: "Me" } });
    expect(a.container.querySelector(".fr-alert")).not.toBeNull();
    expect(screen.getByText("Requests")).toBeTruthy();
    a.unmount();
    // only one sent by this player: nothing to do
    const b = render(Friends, { props: { friends: friends([]), myName: "Me" } });
    expect(b.container.querySelector(".fr-alert")).toBeNull();
  });
});

const MEMBERS: { id: string; name: string; role: GuildRole }[] = [
  { id: "lead", name: "Aldric", role: "leader" }, { id: "off", name: "Caius", role: "officer" }, { id: "mem", name: "Draven", role: "member" },
];
const guildAs = (myRole: GuildRole, extra: Partial<GuildView> = {}): GuildView => ({
  id: "g1", name: "Knights", tag: "KN", level: 5, elo: 1000, memberCount: 3, memberCap: 20,
  leaderId: "lead", leaderName: "Aldric", joinPolicy: "request", description: "", myRole,
  members: MEMBERS.map((m) => ({ ...m, level: 3, isLeader: m.role === "leader", avatarUrl: null })),
  ...extra,
} as GuildView);
const asking = { joinRequests: [{ accountId: "ask", name: "Elowen", level: 2, avatarUrl: null, at: 0 }] };

describe("the guild window on the phone", () => {
  const requestsTab = () => screen.queryByRole("button", { name: "REQUESTS" });

  it("badges REQUESTS while someone asks to join, without the count", () => {
    render(GuildDetail, { props: { guild: guildAs("officer", asking), isMine: true, myAccountId: "off" } });
    expect(requestsTab()!.querySelector(BADGE)).not.toBeNull();
  });

  it("no badge once the queue is empty (answered, by anyone)", () => {
    render(GuildDetail, { props: { guild: guildAs("leader", { joinRequests: [] }), isMine: true, myAccountId: "lead" } });
    expect(requestsTab()!.querySelector(BADGE)).toBeNull();
  });
});

const invite = (guildId: string, guildName: string): InviteFacts => ({
  guildId, guildName, tag: guildName.slice(0, 2).toUpperCase(), leaderName: "Lead", memberCount: 3, memberCap: 20, level: 4, elo: 1000,
  joinPolicy: "request", invitedAt: Date.now() - 60_000,
});

describe("an invitation in the guild browse", () => {
  it("on the PC: the badge on the invitation's ACCEPT, and on no other row", () => {
    pc(true);
    const account = { id: "me", heroes: [], gold: 500 } as unknown as AccountView;
    const guilds = [{ id: "g2", name: "Ravens", tag: "RV", leaderName: "Lead", memberCount: 3, memberCap: 20, level: 4, elo: 1000, joinPolicy: "open" }];
    const a = render(PcGuild, { props: { account, guilds: guilds as never, invites: [invite("g1", "Knights")] } });
    expect(badgesIn(a.container).map((b) => b.getAttribute("aria-label"))).toEqual(["An invitation is waiting"]);
    a.unmount();
    const b = render(PcGuild, { props: { account, guilds: guilds as never, invites: [] } });
    expect(badgesIn(b.container)).toEqual([]);
  });

  it("on the phone: the badge on ACCEPT", () => {
    const account = { id: "me", heroes: [], gold: 500, runCounter: 9 } as unknown as AccountView;
    const a = render(Guild, { props: { account, guilds: [], invites: [invite("g1", "Knights")] } });
    const accept = screen.getByRole("button", { name: "Accept the invitation to Knights" });
    expect(accept.querySelector(BADGE)).not.toBeNull();
    a.unmount();
    const b = render(Guild, { props: { account, guilds: [], invites: [] } });
    expect(badgesIn(b.container)).toEqual([]);
  });
});

describe("the chat's private messages tab", () => {
  it("badges the tab while messages wait unread, never their number", () => {
    const a = render(DmTab, { props: { name: "Borin", unread: 12 } });
    const b = a.container.querySelector(".dmbadge")!;
    expect(b.querySelector(BADGE)).not.toBeNull();
    expect(b.textContent).toBe("");
    a.unmount();
    const c = render(DmTab, { props: { name: "Borin", unread: 0 } });
    expect(c.container.querySelector(BADGE)).toBeNull();
  });
});

/** The edge a badge asks for, before the real-px floor: "max(18px, calc(...))" -> 18. */
const edgeOf = (b: Element) => {
  const m = /^max\((\d+(?:\.\d+)?)px, calc\(12px \/ var\(--stage-scale, 1\)\)\)$/.exec((b as HTMLElement).style.width);
  return m ? Number(m[1]) : NaN;
};

describe("its size (a quarter smaller, the developer, 2026-11-09)", () => {
  it("is three quarters of the first badges in every numbered place", () => {
    pc(true);
    const hud = render(PcHud, { props: {
      account: baseAccount({ freeRollReady: true, badges: { quests: 1, friends: 1, guild: 1, event: "t:running" }, event: { name: "Trial", endsAt: 1 } }),
      onNav: () => {}, onClose: () => {},
    } });
    // the menu's were 24
    expect(badgesIn(hud.container).map(edgeOf)).toEqual([18, 18, 18, 18, 18]);
    hud.unmount();
    // the tracker's 20
    const tr = render(QuestTracker, { props: { quests: [quest("a", ready)], onOpen: () => {} } });
    expect(badgesIn(tr.container).map(edgeOf)).toEqual([15]);
    tr.unmount();
    // a column's and a CLAIM's 22
    const q = render(Quests, { props: { quests: { daily: [quest("d", ready)], weekly: [], monthly: [] } as unknown as AllQuestsView, onClaim: () => {}, onClaimAll: () => {} } });
    expect(badgesIn(q.container).map(edgeOf)).toEqual([16, 16]);
  });

  it("a TabRow tab's is 16 and is still centred where the old 22 was", () => {
    const { container } = render(TabRow, { props: {
      x: 0, y: 0, tabW: 100, tabH: 40, activeKey: "a", onSelect: () => {},
      tabs: [{ key: "a", label: "A", badge: 1 }],
    } });
    const b = container.querySelector(BADGE) as HTMLElement;
    expect(edgeOf(b)).toBe(16);
    // placed by its centre (Badge.svelte RADIUS): the tab's top right corner, 8 in and 2 up
    expect([parseFloat(b.style.left) + 8, parseFloat(b.style.top) + 8]).toEqual([92, -2]);
  });

  it("a window's Stage hands its own scale down, so the floor inside it is 12 px on screen", () => {
    const children = createRawSnippet(() => ({ render: () => "<i></i>" }));
    const { container } = render(Stage, { props: { children } });
    const stage = container.querySelector(".ui-stage") as HTMLElement;
    const scale = stage.style.getPropertyValue("--stage-scale");
    // the very number the transform scales by, not a copy of the formula
    expect(Number(scale)).toBeGreaterThan(0);
    expect(stage.style.transform).toContain(`scale(${scale})`);
  });

  it("never draws under 12 real px: the floor is divided by the window's stage scale", () => {
    const { container } = render(AlertBadge, { props: { size: 8 } });
    const b = container.querySelector(BADGE) as HTMLElement;
    expect(b.style.width).toBe("max(8px, calc(12px / var(--stage-scale, 1)))");
    expect(b.style.height).toBe(b.style.width);
  });
});
