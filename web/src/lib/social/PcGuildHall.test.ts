/**
 * The guild windows on the PC layout (the developer, 2026-10-18: the "Guild
 * Hall" mockup, variant A): a member search, a SORT by rank, level, Elo and
 * name, every column on its header's edge, and a member's actions IN that
 * member's row - only the ones the viewer's rank allows, a kick and a
 * hand-over asking first. No filter chips, no strip under a row.
 *
 * The expected buttons are written out by hand from the developer's rules
 * (leader > deputy > officer > member, only downwards), not read back from
 * guildRoles.ts, so a change there that the window copies cannot pass here.
 */
import { render, screen, fireEvent, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import PcGuildHall from "./PcGuildHall.svelte";
import PcGuild from "./PcGuild.svelte";
import { ASK } from "./socialConfirm";
import {
  MEMBER_COLS, MEMBER_COLS_WIDE, PLAYER_COLS, ROW_W, TABLE, HALL, GUILD_SIDE, BROWSE, PC_CONTENT,
  colLeft, colRight, slotXs, slotBox, SLOT_W, actionsLeft, browseSlotXs, BROWSE_SLOT_W, aboutHeight, sideButtonWidths, inviteWord,
  sortMembers, searchMembers, nextSort, rowSlots, type Column,
} from "./pcGuildHall";
import type { AccountView, GuildRole, GuildView, GuildListItem } from "../api";
import { PC_WINDOW_INSETS, PC_HUD } from "../pcLayout";
import { PC_FULL_WINDOW } from "../ui/pcKit";

const MEMBERS: { id: string; name: string; role: GuildRole; level: number; elo: number }[] = [
  { id: "mem", name: "draven", role: "member", level: 40, elo: 900 },
  { id: "off", name: "Caius", role: "officer", level: 12, elo: 1500 },
  { id: "lead", name: "Aldric", role: "leader", level: 30, elo: 1100 },
  { id: "dep", name: "Brannor", role: "deputy", level: 25, elo: 1300 },
];
const meOf: Record<GuildRole, string> = { leader: "lead", deputy: "dep", officer: "off", member: "mem" };

function guildAs(myRole: GuildRole | null): GuildView {
  return {
    id: "g1", name: "Knights", tag: "KN", level: 5, elo: 1000, memberCount: 4, memberCap: 20,
    leaderId: "lead", leaderName: "Aldric", joinPolicy: "request", description: "We raid at dusk.", createdAt: 0,
    ...(myRole ? { myRole } : {}),
    members: MEMBERS.map((m) => ({ ...m, isLeader: m.role === "leader", avatarUrl: null })),
    ...(myRole && myRole !== "member" ? { joinRequests: [{ accountId: "ask", name: "Elowen", level: 2, avatarUrl: null, at: 0 }] } : {}),
  } as GuildView;
}

function open(myRole: GuildRole, props: Record<string, unknown> = {}) {
  const spies = { onKick: vi.fn(), onSetRole: vi.fn(), onTransfer: vi.fn(), onOpenPlayer: vi.fn(), onDisband: vi.fn() };
  const r = render(PcGuildHall, {
    props: { guild: guildAs(myRole), isMine: true, myAccountId: meOf[myRole], initialTab: "members", ...spies, ...props },
  });
  return { ...spies, ...r };
}

/** The buttons in one member's row, by what they read out. */
const rowButtons = (c: HTMLElement, id: string) =>
  [...c.querySelectorAll(`[data-member="${id}"] [role="button"]`)].map((b) => b.getAttribute("aria-label"));
/** The member rows, top to bottom, by name. */
const order = (c: HTMLElement) =>
  [...c.querySelectorAll("[data-member]")].map((r) => MEMBERS.find((m) => m.id === r.getAttribute("data-member"))!.name);

describe("a member row's actions, in the row, as the viewer's rank allows", () => {
  const EXPECTED: Record<GuildRole, Record<string, string[]>> = {
    leader: {
      lead: ["Show Aldric"],
      dep: ["Demote Brannor to Officer", "Hand the leadership to Brannor", "Kick Brannor", "Show Brannor"],
      off: ["Make Caius Deputy", "Demote Caius to Member", "Hand the leadership to Caius", "Kick Caius", "Show Caius"],
      mem: ["Make draven Officer", "Hand the leadership to draven", "Kick draven", "Show draven"],
    },
    deputy: {
      lead: ["Show Aldric"],
      dep: ["Show Brannor"],
      off: ["Demote Caius to Member", "Kick Caius", "Show Caius"],
      mem: ["Make draven Officer", "Kick draven", "Show draven"],
    },
    officer: { lead: ["Show Aldric"], dep: ["Show Brannor"], off: ["Show Caius"], mem: ["Show draven"] },
    member: { lead: ["Show Aldric"], dep: ["Show Brannor"], off: ["Show Caius"], mem: ["Show draven"] },
  };

  for (const role of ["leader", "deputy", "officer", "member"] as const) {
    it(`a ${role} sees exactly what they may do, in each member's own row`, () => {
      const { container, unmount } = open(role);
      for (const m of MEMBERS) expect(rowButtons(container, m.id), `${role} on ${m.name}`).toEqual(EXPECTED[role][m.id]);
      unmount();
    });
  }

  it("has no MANAGE and no strip: every button stands inside its row's height", () => {
    const { container } = open("leader");
    expect(screen.queryByRole("button", { name: /^Manage/ })).toBeNull();
    for (const row of container.querySelectorAll("[data-member]")) {
      const frame = row.querySelector(".ui-box") as HTMLElement;
      const top = parseFloat(frame.style.top);
      for (const b of row.querySelectorAll('[role="button"]')) {
        const bt = parseFloat((b as HTMLElement).style.top);
        const bh = parseFloat((b as HTMLElement).style.height);
        expect(bt).toBeGreaterThan(top);
        expect(bt + bh).toBeLessThan(top + HALL.rowH);
      }
    }
  });

  it("a kick and a hand-over ask first; a promotion goes at once", async () => {
    const { onKick, onTransfer, onSetRole } = open("leader");
    await fireEvent.click(screen.getByRole("button", { name: "Kick Caius" }));
    expect(onKick).not.toHaveBeenCalled();
    expect(screen.getByText(ASK.kick("Caius"))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onKick).toHaveBeenCalledWith("off");

    await fireEvent.click(screen.getByRole("button", { name: "Hand the leadership to Brannor" }));
    expect(onTransfer).not.toHaveBeenCalled();
    expect(screen.getByText(ASK.transferLeadership("Brannor"))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "NO" }));
    expect(onTransfer).not.toHaveBeenCalled();

    await fireEvent.click(screen.getByRole("button", { name: "Make draven Officer" }));
    expect(onSetRole).toHaveBeenCalledWith("mem", "officer");
    await fireEvent.click(screen.getByRole("button", { name: "Demote Caius to Member" }));
    expect(onSetRole).toHaveBeenCalledWith("off", "member");
  });

  it("someone else's guild offers PROFILE only", () => {
    const { container } = render(PcGuildHall, { props: { guild: guildAs(null), isMine: false, myAccountId: "x", initialTab: "members" } });
    for (const m of MEMBERS) expect(rowButtons(container, m.id)).toEqual([`Show ${m.name}`]);
  });
});

describe("search and sort", () => {
  it("search keeps the names that hold the query, any case, and says when none do", async () => {
    const { container } = open("member");
    const field = screen.getByLabelText("Search a member");
    await fireEvent.input(field, { target: { value: "DRA" } });
    expect(order(container)).toEqual(["draven"]);
    await fireEvent.input(field, { target: { value: "cai" } });
    expect(order(container)).toEqual(["Caius"]);
    await fireEvent.input(field, { target: { value: "zzz" } });
    expect(order(container)).toEqual([]);
    expect(screen.getByText('No member matches "zzz".')).toBeTruthy();
    await fireEvent.input(field, { target: { value: "" } });
    expect(order(container)).toHaveLength(4);
  });

  it("opens by rank; SORT steps through level, Elo and name", async () => {
    const { container } = open("member");
    expect(order(container)).toEqual(["Aldric", "Brannor", "Caius", "draven"]);
    const sortBtn = () => screen.getByRole("button", { name: /^SORT:/ });
    await fireEvent.click(sortBtn());
    expect(order(container)).toEqual(["draven", "Aldric", "Brannor", "Caius"]);
    await fireEvent.click(sortBtn());
    expect(order(container)).toEqual(["Caius", "Brannor", "Aldric", "draven"]);
    await fireEvent.click(sortBtn());
    expect(order(container)).toEqual(["Aldric", "Brannor", "Caius", "draven"]);
    await fireEvent.click(sortBtn());
    expect(within(container).getByRole("button", { name: "SORT: RANK" })).toBeTruthy();
  });

  it("a column's header sorts by that column", async () => {
    const { container } = open("member");
    await fireEvent.click(screen.getByRole("button", { name: "Sort by elo" }));
    expect(order(container)).toEqual(["Caius", "Brannor", "Aldric", "draven"]);
    await fireEvent.click(screen.getByRole("button", { name: "Sort by level" }));
    expect(order(container)).toEqual(["draven", "Aldric", "Brannor", "Caius"]);
  });

  it("sorts and searches as pure rules too: ties by rank then name, no Elo last", () => {
    const people = [
      { name: "b", role: "member" as const, level: 5, elo: 1000 },
      { name: "a", role: "member" as const, level: 5, elo: undefined },
      { name: "c", role: "officer" as const, level: 5, elo: 1000 },
    ];
    expect(sortMembers(people, "level").map((p) => p.name)).toEqual(["c", "a", "b"]);
    expect(sortMembers(people, "elo").map((p) => p.name)).toEqual(["c", "b", "a"]);
    expect(sortMembers(people, "name").map((p) => p.name)).toEqual(["a", "b", "c"]);
    expect(searchMembers(people, "  B ").map((p) => p.name)).toEqual(["b"]);
    expect(nextSort("name")).toBe("rank");
  });
});

describe("the hall's other tabs", () => {
  it("REQUESTS: ACCEPT and DECLINE in the row, both asking first; an officer has no policy button", async () => {
    const onAcceptRequest = vi.fn();
    render(PcGuildHall, { props: { guild: guildAs("officer"), isMine: true, myAccountId: "off", onAcceptRequest } });
    await fireEvent.click(screen.getByRole("tab", { name: /^REQUESTS/ }));
    expect(screen.queryByRole("button", { name: "OPEN TO ALL" })).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Accept Elowen" }));
    expect(onAcceptRequest).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onAcceptRequest).toHaveBeenCalledWith("ask");
  });

  it("the description is in the guild's column for everyone; EDIT TEXT is the leader's and a deputy's", async () => {
    for (const r of ["officer", "member"] as const) {
      const { unmount } = render(PcGuildHall, { props: { guild: guildAs(r), isMine: true, myAccountId: meOf[r], onSetDescription: vi.fn() } });
      expect(screen.getByText("We raid at dusk.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Edit the description" })).toBeNull();
      unmount();
    }
    const onSetDescription = vi.fn(() => Promise.resolve(null));
    render(PcGuildHall, { props: { guild: guildAs("deputy"), isMine: true, myAccountId: "dep", onSetDescription } });
    await fireEvent.click(screen.getByRole("button", { name: "Edit the description" }));
    await fireEvent.input(screen.getByLabelText("Guild description"), { target: { value: "New words." } });
    await fireEvent.click(screen.getByRole("button", { name: "Save the description" }));
    expect(onSetDescription).toHaveBeenCalledWith("New words.");
  });

  it("DISBAND is the leader's alone, and asks first", async () => {
    const { unmount } = render(PcGuildHall, { props: { guild: guildAs("deputy"), isMine: true, myAccountId: "dep", onDisband: vi.fn() } });
    expect(screen.queryByRole("button", { name: "Disband the guild" })).toBeNull();
    unmount();
    const onDisband = vi.fn();
    render(PcGuildHall, { props: { guild: guildAs("leader"), isMine: true, myAccountId: "lead", onDisband } });
    await fireEvent.click(screen.getByRole("button", { name: "Disband the guild" }));
    expect(onDisband).not.toHaveBeenCalled();
    expect(screen.getByText(ASK.disband("Knights"))).toBeTruthy();
  });
});

describe("the GUILD window on the PC layout", () => {
  const account = { id: "me", heroes: [], gold: 0 } as unknown as AccountView;
  const other: GuildListItem = {
    id: "g2", name: "Ravens", tag: "RV", leaderName: "Corvus", memberCount: 3, memberCap: 20, level: 4, elo: 1200, joinPolicy: "request",
  };

  it("browses as a table, the row's buttons in the row; asking to join asks first", async () => {
    const onAskToJoin = vi.fn();
    render(PcGuild, { props: { account, guilds: [other], onAskToJoin } });
    expect(screen.getByText("Corvus")).toBeTruthy();
    expect(screen.getByText("Request only")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "REQUEST Ravens" }));
    expect(onAskToJoin).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onAskToJoin).toHaveBeenCalledWith("g2");
  });

  it("a leader with others is told to hand over first, and YES opens the member list", async () => {
    const onLeave = vi.fn();
    const onShowDetail = vi.fn();
    const myGuild = guildAs("leader");
    render(PcGuild, { props: { account, myGuild, onLeave, onShowDetail } });
    expect(screen.getByText("We raid at dusk.")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Leave the guild" }));
    expect(screen.getByText(ASK.leaderLeave("Knights"))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onLeave).not.toHaveBeenCalled();
    expect(onShowDetail).toHaveBeenCalledWith(myGuild, true, "members");
  });
});

describe("the geometry lines up", () => {
  const disjoint = (cols: Column[], end: number) => {
    const spans = cols.map((c) => [colLeft(c), colRight(c)] as const).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < spans.length; i++) {
      expect(spans[i]![0]).toBeGreaterThan(0);
      expect(spans[i]![1]).toBeLessThanOrEqual(i + 1 < spans.length ? spans[i + 1]![0] : end);
    }
  };

  it("no column runs into the next, and none into the actions", () => {
    disjoint(Object.values(MEMBER_COLS), actionsLeft(HALL.rowW));
    disjoint(Object.values(MEMBER_COLS_WIDE), actionsLeft(HALL.rowWideW));
    disjoint(Object.values(PLAYER_COLS), browseSlotXs().primary - TABLE.btnGap);
    disjoint(Object.values(BROWSE.cols), BROWSE.slots.accept - TABLE.btnGap);
  });

  it("the action slots stand in two tiers inside the row, SHOW outermost", () => {
    const xs = slotXs();
    expect(xs.demote).toBe(xs.promote);
    expect(xs.kick).toBe(xs.transfer);
    expect(xs.transfer).toBe(xs.promote + SLOT_W.promote + TABLE.btnGap);
    expect(xs.visit).toBe(xs.transfer + SLOT_W.transfer + TABLE.btnGap);
    expect(xs.visit + SLOT_W.visit).toBeLessThan(HALL.rowW);
    expect(slotBox("promote").y + slotBox("promote").h).toBeLessThanOrEqual(slotBox("demote").y);
    expect(slotBox("transfer").y).toBe(slotBox("promote").y);
    expect(slotBox("kick").y).toBe(slotBox("demote").y);
    for (const k of ["promote", "demote", "transfer", "kick", "visit"] as const) {
      expect(slotBox(k).y).toBeGreaterThan(0);
      expect(slotBox(k).y + slotBox(k).h).toBeLessThan(HALL.rowH);
    }
    const b = browseSlotXs();
    expect(b.show + BROWSE_SLOT_W.show).toBe(ROW_W - TABLE.cellPad);
  });

  it("a row's slot holds its longest label at the kit's 16 px", () => {
    const slot = rowSlots({ promote: "officer", demote: "member", kick: true, transfer: true }, "X", { isMine: true, visitable: true });
    // 16px bold capitals run under 12px a letter; 8px of air each side.
    for (const s of slot) expect(s.text.length * 12 + 16, s.text).toBeLessThanOrEqual(SLOT_W[s.key]);
  });

  it("the guild column's floor holds its buttons and their words", () => {
    for (const keys of [["invite", "leave", "disband"], ["invite", "leave"], ["leave"], ["guild", "leave"]]) {
      const w = sideButtonWidths(keys);
      expect(w.reduce((a, b) => a + b, 0) + GUILD_SIDE.btnGap * (keys.length - 1), keys.join()).toBe(GUILD_SIDE.w);
      keys.forEach((k, i) => {
        const word = k === "invite" ? inviteWord(w[i]!) : k.toUpperCase();
        expect(word.length * 12 + 16, word).toBeLessThanOrEqual(w[i]!);
      });
    }
    expect(inviteWord(sideButtonWidths(["invite", "leave"])[0]!)).toBe("INVITE PLAYER");
    expect(GUILD_SIDE.aboutY + aboutHeight(true) + GUILD_SIDE.gap + GUILD_SIDE.btnH).toBe(GUILD_SIDE.h);
  });
});

describe("the three columns (the developer's pick F, 2026-10-31)", () => {
  it("the guild, its members and its chat stand side by side, the outer two of one width, the margins equal", () => {
    expect(GUILD_SIDE.x + GUILD_SIDE.w).toBeLessThanOrEqual(HALL.main.x);
    expect(HALL.main.x + HALL.main.w).toBeLessThanOrEqual(HALL.chat.x);
    expect(HALL.chat.w).toBe(GUILD_SIDE.w);
    expect(HALL.main.x - (GUILD_SIDE.x + GUILD_SIDE.w)).toBe(HALL.chat.x - (HALL.main.x + HALL.main.w));
    expect(GUILD_SIDE.x).toBe(26);
    expect(PC_FULL_WINDOW.w - (HALL.chat.x + HALL.chat.w)).toBe(GUILD_SIDE.x);
    expect(PC_CONTENT.y).toBe(96);
    expect(PC_CONTENT.y + PC_CONTENT.h).toBe(917);
  });
  it("a member sees the chat; someone else's guild does not offer it", () => {
    const mine = open("member");
    expect(screen.getByRole("log", { name: "Guild chat" })).toBeTruthy();
    mine.unmount();
    render(PcGuildHall, { props: { guild: guildAs(null), isMine: false, myAccountId: "x" } });
    expect(screen.queryByRole("log", { name: "Guild chat" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "BROWSE" })).toBeNull();
  });
  it("a member's row says SHOW, and it shows that player", async () => {
    const { onOpenPlayer } = open("member");
    expect(screen.queryByText("VISIT")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Show Aldric" }));
    expect(onOpenPlayer).toHaveBeenCalledWith("lead");
  });
  it("LEAVE asks first; a leader with others is sent to hand over instead", async () => {
    const onLeave = vi.fn();
    const a = open("member", { onLeave });
    await fireEvent.click(screen.getByRole("button", { name: "Leave the guild" }));
    expect(onLeave).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onLeave).toHaveBeenCalledOnce();
    a.unmount();
    const onLeave2 = vi.fn();
    open("leader", { onLeave: onLeave2 });
    await fireEvent.click(screen.getByRole("button", { name: "Leave the guild" }));
    expect(screen.getByText(ASK.leaderLeave("Knights"))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onLeave2).not.toHaveBeenCalled();
  });
});

describe("beside the village HUD", () => {
  const layerLeft = (c: HTMLElement) => (c.querySelector(".ui-layer") as HTMLElement | null)?.style.left;
  const account = { id: "lead", heroes: [], gold: 0 } as unknown as AccountView;

  it("both windows stand in the PC area, in the kit's full window, with its X for a house, no key cap", () => {
    for (const r of [
      render(PcGuildHall, { props: { guild: guildAs("leader"), isMine: true, myAccountId: "lead" } }),
      render(PcGuild, { props: { account, myGuild: guildAs("leader") } }),
    ]) {
      expect(layerLeft(r.container)).toBe(`${Math.min(PC_WINDOW_INSETS.left, PC_HUD.left)}px`);
      const win = r.container.querySelector(".pc-win") as HTMLElement;
      expect(win.style.width).toBe(`${PC_FULL_WINDOW.w}px`);
      expect(win.style.height).toBe(`${PC_FULL_WINDOW.h}px`);
      expect(r.container.querySelector('[aria-label="Back to the village"]')).toBeNull();
      expect(r.container.querySelector(".pc-win-close")).not.toBeNull();
      expect(r.container.querySelector("kbd")).toBeNull();
      r.unmount();
    }
  });

  it("every window of this batch keeps the tutorial's screen-close, now on its X", () => {
    for (const f of ["PcGuildHall", "PcGuild", "Friends", "Ranking"]) {
      const src = readFileSync(resolve(__dirname, `${f}.svelte`), "utf8");
      expect(src, f).toMatch(/<PcWindow[^>]*closeTut="screen-close"/);
    }
  });

  it("the X goes to the village, BROWSE and the back arrow to the window before", async () => {
    const onNavigate = vi.fn();
    const onBack = vi.fn();
    const { container } = render(PcGuildHall, { props: { guild: guildAs("member"), isMine: true, myAccountId: "mem", onNavigate, onBack } });
    await fireEvent.click(container.querySelector(".pc-win-close")!);
    expect(onNavigate).toHaveBeenCalledWith("village");
    expect(onBack).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("tab", { name: "BROWSE" }));
    expect(onBack).toHaveBeenCalledOnce();
    await fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("the tabs stand in the title row, as the viewer's rank allows, and each opens its own", async () => {
    const { container } = render(PcGuildHall, {
      props: { guild: { ...guildAs("leader"), invites: [{ accountId: "inv", name: "Brann", level: 3, at: 0 }] }, isMine: true, myAccountId: "lead", account: { ...account, activeTeam: [], defenseTeam: [], guildDefenseTeam: [], gear: [] }, onSetGuildDefenseTeam: vi.fn(), onInvite: vi.fn() },
    });
    const head = container.querySelector(".pc-win-head") as HTMLElement;
    const names = [...head.querySelectorAll('[role="tab"]')].map((t) => t.textContent!.replace(/\s+/g, " ").trim());
    expect(names).toEqual(["GUILD", "DEFENSE TEAM", "REQUESTS", "INVITES", "BROWSE"]);
    // a request waits for the leader: the alert badge; the guild's own sent invitations wait on others: none (2026-11-09)
    const tab = (name: string) => within(head).getByRole("tab", { name: new RegExp(`^${name}`) });
    expect(tab("REQUESTS").querySelector("[data-alert-badge]")).not.toBeNull();
    expect(tab("INVITES").querySelector("[data-alert-badge]")).toBeNull();
    await fireEvent.click(within(head).getByRole("tab", { name: "INVITES" }));
    expect(screen.getByLabelText("Name of the player to invite")).toBeTruthy();
    await fireEvent.click(within(head).getByRole("tab", { name: "DEFENSE TEAM" }));
    expect(screen.queryByLabelText("Name of the player to invite")).toBeNull();
    await fireEvent.click(within(head).getByRole("tab", { name: "GUILD" }));
    expect(screen.getByRole("group", { name: "Guild members" })).toBeTruthy();
  });

  it("nothing in the four files' own CSS is under the text floor", () => {
    for (const f of ["PcGuildHall", "PcGuild", "PcGuildSide", "GuildChat"]) {
      const src = readFileSync(resolve(__dirname, `${f}.svelte`), "utf8");
      const css = src.slice(src.indexOf("<style>"));
      for (const m of css.matchAll(/font(?:-size)?:[^;]*?\b(\d+)px/g)) {
        expect(Number(m[1]), `${f}: ${m[0]}`).toBeGreaterThanOrEqual(16);
      }
    }
  });

  it("their confirms stand in the same area, over the window", async () => {
    const { container } = render(PcGuild, { props: { account, myGuild: guildAs("member") } });
    await fireEvent.click(screen.getByRole("button", { name: "Leave the guild" }));
    const layers = [...container.querySelectorAll(".ui-layer")] as HTMLElement[];
    expect(layers.length).toBeGreaterThan(0);
    for (const l of layers) expect(l.style.left).toBe(`${Math.min(PC_WINDOW_INSETS.left, PC_HUD.left)}px`);
  });
});

describe("App draws them on the PC layout only", () => {
  it("picks PcGuildHall and PcGuild when $pcLayout, the phone's windows otherwise", () => {
    const app = readFileSync(resolve(process.cwd(), "src/App.svelte"), "utf8");
    expect(app).toMatch(/GuildDetailWindow = \$pcLayout \? PcGuildHall : GuildDetail/);
    expect(app).toMatch(/GuildWindow = \$pcLayout \? PcGuild : Guild\b/);
    expect(app).toMatch(/<GuildDetailWindow\b/);
    expect(app).toMatch(/<GuildWindow\b/);
  });
});
