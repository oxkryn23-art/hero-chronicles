/**
 * Guild presses the server would refuse are LOCKED with their reason
 * (2026-10-19, lib/ui/lockHint.ts) instead of ending in the red error toast:
 * CREATE without the Gold, REQUEST past the player's request allowance, and
 * ACCEPT (an invitation, or a leader taking a request) into a full guild.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Guild from "./Guild.svelte";
import GuildDetail from "./GuildDetail.svelte";
import { browseButton, fullGuildLock } from "./guildBrowse";
import { foundLock } from "./guildCost";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import type { AccountView, GuildView } from "../api";

const CAP = DEFAULT_CONFIG.guild.joinRequests.perAccount;
const btn = (name: string) => screen.getByRole("button", { name }) as HTMLElement;

describe("the lock rules", () => {
  const facts = { joinPolicy: "request" as const, memberCount: 3, memberCap: 20, guildId: "g9", inAGuild: false, requestCap: 3 };
  it("REQUEST locks once the player waits on as many guilds as allowed", () => {
    const pending = (n: number) => Array.from({ length: n }, (_, i) => ({ guildId: `p${i}`, requestedAt: 0 }));
    expect(browseButton({ ...facts, pending: pending(2) }).lock ?? null).toBeNull();
    expect(browseButton({ ...facts, pending: pending(3) }).lock).toBe("You can wait on 3 guilds at a time - cancel a request first");
    // an OPEN guild takes no request: JOIN is not counted against it
    expect(browseButton({ ...facts, joinPolicy: "open", pending: pending(3) }).lock ?? null).toBeNull();
  });
  it("a full guild, and the price of founding one", () => {
    expect(fullGuildLock({ memberCount: 29, memberCap: 30 })).toBeNull();
    expect(fullGuildLock({ memberCount: 30, memberCap: 30 })).toBe("The guild is full (30/30)");
    expect(foundLock(2000, 1999)).toBe("Founding a guild costs 2,000 gold (you have 1,999)");
    expect(foundLock(2000, 2000)).toBeNull();
  });
});

const listed = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, name, tag: name.slice(0, 2).toUpperCase(), leaderName: "Lead", memberCount: 3, memberCap: 30,
  level: 1, elo: 1000, joinPolicy: "request" as const, ...extra,
});
const account = (gold: number) => ({ id: "me", heroes: [], gold }) as unknown as AccountView;

describe("the Guild window", () => {
  it("CREATE without the Gold is locked with the price, and asks nothing", async () => {
    const onCreate = vi.fn();
    render(Guild, { props: { account: account(1234), guilds: [], guildConfig: { createCostGold: 5678 } as never, onCreate } });
    await fireEvent.input(screen.getByLabelText("Guild name"), { target: { value: "Knights" } });
    await fireEvent.input(screen.getByLabelText("Guild tag"), { target: { value: "KN" } });
    const create = btn("Create the guild");
    expect(create.dataset.lockReason).toBe("Founding a guild costs 5,678 gold (you have 1,234)");
    await fireEvent.click(create);
    expect(screen.queryByRole("button", { name: "YES" })).toBeNull();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("REQUEST past the allowance is locked; the guilds already asked can still be cancelled", async () => {
    const onAskToJoin = vi.fn();
    const pendingRequests = Array.from({ length: CAP }, (_, i) => ({ guildId: `p${i}`, requestedAt: 0 }));
    render(Guild, {
      props: { account: account(0), guilds: [listed("g1", "Knights"), listed("p0", "Wolves")], pendingRequests, onAskToJoin },
    });
    const request = btn("REQUEST Knights");
    expect(request.dataset.lockReason).toBe(`You can wait on ${CAP} guilds at a time - cancel a request first`);
    await fireEvent.click(request);
    expect(screen.queryByRole("button", { name: "YES" })).toBeNull();
    expect(onAskToJoin).not.toHaveBeenCalled();
    expect(btn("CANCEL Wolves").classList.contains("is-locked")).toBe(false);
  });

  it("ACCEPT on an invitation to a guild that has filled up is locked", async () => {
    const onAcceptInvite = vi.fn();
    const invite = {
      guildId: "g7", guildName: "Ravens", tag: "RV", leaderName: "Lead", memberCount: 25, memberCap: 25,
      level: 1, elo: 1000, joinPolicy: "request" as const, invitedAt: 0,
    };
    render(Guild, { props: { account: account(0), guilds: [], invites: [invite], onAcceptInvite } });
    const accept = btn("Accept the invitation to Ravens");
    expect(accept.dataset.lockReason).toBe("The guild is full (25/25)");
    await fireEvent.click(accept);
    expect(screen.queryByRole("button", { name: "YES" })).toBeNull();
    expect(onAcceptInvite).not.toHaveBeenCalled();
  });
});

describe("the guild's REQUESTS tab", () => {
  it("ACCEPT into a full guild is locked; DECLINE still works", async () => {
    const onAcceptRequest = vi.fn();
    const guild = {
      id: "g1", name: "Knights", tag: "KN", level: 5, elo: 1000, memberCount: 17, memberCap: 17,
      leaderId: "lead", leaderName: "Aldric", joinPolicy: "request", description: "", myRole: "leader",
      members: [{ id: "lead", name: "Aldric", role: "leader", level: 3, isLeader: true, avatarUrl: null }],
      joinRequests: [{ accountId: "ask", name: "Elowen", level: 2, avatarUrl: null, at: 0 }],
    } as unknown as GuildView;
    render(GuildDetail, { props: { guild, isMine: true, myAccountId: "lead", onAcceptRequest } });
    await fireEvent.click(screen.getByRole("button", { name: /REQUESTS/ }));
    const accept = btn("Accept Elowen");
    expect(accept.dataset.lockReason).toBe("The guild is full (17/17)");
    await fireEvent.click(accept);
    expect(screen.queryByRole("button", { name: "YES" })).toBeNull();
    expect(onAcceptRequest).not.toHaveBeenCalled();
    expect(btn("Decline Elowen").classList.contains("is-locked")).toBe(false);
  });
});
