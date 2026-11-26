/**
 * The GUILD window for a player browsing, on the PC layout (the developer's
 * round of 2026-10-31): the form that founds a guild or the viewer's own guild
 * on the left, the browse table on the right - and every invitation, request
 * and search row it had before. LEAVE stands out in red.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import PcGuild from "./PcGuild.svelte";
import { BROWSE, GUILD_SIDE, HALL, TABLE, colLeft, colRight } from "./pcGuildHall";
import { PC_FULL_WINDOW } from "../ui/pcKit";
import { ASK } from "./socialConfirm";
import type { AccountView, GuildConfigView, GuildListItem, GuildView } from "../api";

const account = { id: "me", heroes: [], gold: 500 } as unknown as AccountView;
const guild = (id: string, name: string, over: Partial<GuildListItem> = {}): GuildListItem => ({
  id, name, tag: name.slice(0, 3).toUpperCase(), leaderName: `${name}Lead`, memberCount: 3, memberCap: 20, level: 4, elo: 1200, joinPolicy: "open", ...over,
});
const mine = {
  id: "g1", name: "Knights", tag: "KN", level: 5, elo: 1000, memberCount: 2, memberCap: 20, leaderId: "x", leaderName: "Aldric",
  joinPolicy: "request", description: "We raid at dusk.", createdAt: 0, myRole: "member",
} as unknown as GuildView;

describe("the left column", () => {
  it("without a guild founds one: the fields, the price and CREATE, which asks first", async () => {
    const onCreate = vi.fn();
    const guildConfig = { createCostGold: 400 } as unknown as GuildConfigView;
    render(PcGuild, { props: { account, guilds: [], guildConfig, onCreate } });
    expect(screen.getByText("Costs 400 gold")).toBeTruthy();
    await fireEvent.input(screen.getByLabelText("Guild name"), { target: { value: "Ravens" } });
    await fireEvent.input(screen.getByLabelText("Guild tag"), { target: { value: "RV" } });
    await fireEvent.click(screen.getByRole("button", { name: "Create the guild" }));
    expect(onCreate).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onCreate).toHaveBeenCalledWith("Ravens", "RV");
  });

  it("offers no emblem to pick: a guild has none of its own", () => {
    const { container } = render(PcGuild, { props: { account, guilds: [] } });
    expect(container.querySelector('img[src*="/social/emblems/"]')).toBeNull();
    expect(screen.getByText(/found the first one on the left/)).toBeTruthy();
  });

  it("with a guild shows it, opens it with MY GUILD, and LEAVE asks first", async () => {
    const onLeave = vi.fn();
    const onShowDetail = vi.fn();
    render(PcGuild, { props: { account, myGuild: mine, onLeave, onShowDetail } });
    expect(screen.getByText("We raid at dusk.")).toBeTruthy();
    expect(screen.queryByLabelText("Guild name")).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "Open my guild" }));
    expect(onShowDetail).toHaveBeenCalledWith(mine, true);
    await fireEvent.click(screen.getByRole("button", { name: "Leave the guild" }));
    expect(onLeave).not.toHaveBeenCalled();
    expect(screen.getByText(ASK.leaveGuild("Knights", false))).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onLeave).toHaveBeenCalledOnce();
  });

  it("draws LEAVE's frame in its red, on the kit's line", () => {
    render(PcGuild, { props: { account, myGuild: mine } });
    const line = (name: string) => screen.getByRole("button", { name }).querySelector(".ui-kit-btn") as HTMLElement;
    expect(line("Leave the guild").style.getPropertyValue("--kit-line")).toBe("#c8403a");
    expect(line("Open my guild").style.getPropertyValue("--kit-line")).not.toBe("#c8403a");
    expect(readFileSync(resolve(__dirname, "PcGuild.svelte"), "utf8")).toMatch(/LEAVE_TEXT = "#f0776a"/);
  });

  it("its Confirm takes the kit's look over the kit's window", async () => {
    render(PcGuild, { props: { account, myGuild: mine } });
    await fireEvent.click(screen.getByRole("button", { name: "Leave the guild" }));
    expect(screen.getByRole("button", { name: "YES" }).querySelector(".ui-kit-btn")).not.toBeNull();
    // The panel is see-through: without the veil the rows under it read through its words.
    expect(document.querySelector(".pc-win .pc-confirm-veil")).not.toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "NO" }));
    expect(document.querySelector(".pc-confirm-veil")).toBeNull();
  });
});

describe("the browse table keeps every row it had", () => {
  it("an invitation: ACCEPT and DECLINE ask first, SHOW looks", async () => {
    const onAcceptInvite = vi.fn();
    const onDeclineInvite = vi.fn();
    const onShowDetail = vi.fn();
    const g = guild("g2", "Ravens");
    render(PcGuild, {
      props: { account, guilds: [g], invites: [{ guildId: "g2", guildName: "Ravens", tag: "RV", leaderName: "Corvus", memberCount: 3, memberCap: 20, level: 4, elo: 1200, joinPolicy: "request", invitedAt: 0 }], onAcceptInvite, onDeclineInvite, onShowDetail },
    });
    await fireEvent.click(screen.getByRole("button", { name: "Accept the invitation to Ravens" }));
    expect(onAcceptInvite).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onAcceptInvite).toHaveBeenCalledWith("g2");
    await fireEvent.click(screen.getByRole("button", { name: "Decline the invitation to Ravens" }));
    await fireEvent.click(screen.getByRole("button", { name: "YES" }));
    expect(onDeclineInvite).toHaveBeenCalledWith("g2");
    await fireEvent.click(screen.getByRole("button", { name: "Show Ravens" }));
    expect(onShowDetail).toHaveBeenCalled();
  });

  it("JOIN, REQUEST and CANCEL each ask first and go to their own handler", async () => {
    const onJoin = vi.fn();
    const onAskToJoin = vi.fn();
    const onCancelJoinRequest = vi.fn();
    render(PcGuild, {
      props: {
        account, onJoin, onAskToJoin, onCancelJoinRequest,
        guilds: [guild("a", "Alpha"), guild("b", "Bravo", { joinPolicy: "request" }), guild("c", "Charlie", { joinPolicy: "request" })],
        pendingRequests: [{ guildId: "c", requestedAt: 0 }],
      },
    });
    for (const [name, spy, id] of [["JOIN Alpha", onJoin, "a"], ["REQUEST Bravo", onAskToJoin, "b"], ["CANCEL Charlie", onCancelJoinRequest, "c"]] as const) {
      await fireEvent.click(screen.getByRole("button", { name }));
      expect(spy).not.toHaveBeenCalled();
      await fireEvent.click(screen.getByRole("button", { name: "YES" }));
      expect(spy).toHaveBeenCalledWith(id);
    }
  });

  it("the search opens what it finds and says when it finds nothing", async () => {
    const onShowDetail = vi.fn();
    const g = guild("a", "Alpha");
    render(PcGuild, { props: { account, guilds: [g], onShowDetail } });
    const field = screen.getByLabelText("Search guilds by name or tag");
    await fireEvent.input(field, { target: { value: "zzz" } });
    await fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByText('No guild found matching "zzz"')).toBeTruthy();
    expect(onShowDetail).not.toHaveBeenCalled();
    await fireEvent.input(field, { target: { value: "alpha" } });
    await fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(onShowDetail).toHaveBeenCalledWith(g, false);
  });
});

describe("the two columns' geometry", () => {
  it("stands inside the window, on the hall's top and bottom", () => {
    expect(GUILD_SIDE.x + GUILD_SIDE.w).toBeLessThan(BROWSE.main.x);
    expect(BROWSE.main.x + BROWSE.main.w).toBe(HALL.chat.x + HALL.chat.w);
    expect(BROWSE.y).toBe(HALL.y);
    expect(BROWSE.y + BROWSE.h).toBeLessThan(PC_FULL_WINDOW.h);
  });

  it("no column runs into the next, and none into the buttons", () => {
    const spans = Object.values(BROWSE.cols).map((c) => [colLeft(c), colRight(c)] as const).sort((a, b) => a[0] - b[0]);
    spans.forEach(([, right], i) => expect(right).toBeLessThanOrEqual(spans[i + 1]?.[0] ?? BROWSE.slots.accept));
  });

  it("the row's buttons stand side by side inside the row and hold their longest word", () => {
    const { slots, slotW } = BROWSE;
    expect(slots.accept + slotW.accept + TABLE.btnGap).toBe(slots.primary);
    expect(slots.primary + slotW.primary + TABLE.btnGap).toBe(slots.show);
    expect(slots.show + slotW.show).toBeLessThan(BROWSE.rowW);
    for (const [word, w] of [["ACCEPT", slotW.accept], ["REQUEST", slotW.primary], ["DECLINE", slotW.primary], ["SHOW", slotW.show]] as const) {
      expect(word.length * 12 + 16, word).toBeLessThanOrEqual(w);
    }
    expect(BROWSE.btnText).toBeGreaterThanOrEqual(16);
  });
});
