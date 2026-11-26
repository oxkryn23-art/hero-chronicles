/**
 * The developer, 2026-10-12: accepting a friend request, asking to join a
 * guild, cancelling a guild or friend request and inviting a player by name
 * ask "Are you sure?" first, like leave/kick/decline already did. Each press
 * must open the question and call NOTHING; only YES sends it.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Friends from "./Friends.svelte";
import Guild from "./Guild.svelte";
import GuildDetail from "./GuildDetail.svelte";
import { ASK } from "./socialConfirm";
import type { AccountView, GuildView } from "../api";

/** The press opened `body` and called nothing; YES then calls `spy` once with `args`. */
async function confirmsThenCalls(press: string, body: string, spy: ReturnType<typeof vi.fn>, ...args: unknown[]) {
  await fireEvent.click(screen.getByRole("button", { name: press }));
  expect(spy).not.toHaveBeenCalled();
  expect(screen.getByText(body)).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "YES" }));
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy).toHaveBeenCalledWith(...args);
}

const friendsView = {
  maxIncoming: 10,
  friends: [],
  incoming: [{ id: "f-in", name: "Isolde", level: 3, waitingMs: 1000 }],
  outgoing: [{ id: "f-out", name: "Wrenna", level: 5, waitingMs: 1000 }],
};

describe("Friends asks first", () => {
  it("before accepting a friend request", async () => {
    const onAccept = vi.fn();
    render(Friends, { props: { friends: friendsView, myName: "Me", onAccept } });
    await fireEvent.click(screen.getByRole("button", { name: /REQUESTS/ }));
    await confirmsThenCalls("Accept Isolde", ASK.acceptFriend("Isolde"), onAccept, "f-in");
  });

  it("before cancelling a friend request you sent", async () => {
    const onCancel = vi.fn();
    render(Friends, { props: { friends: friendsView, myName: "Me", onCancel } });
    await fireEvent.click(screen.getByRole("button", { name: /REQUESTS/ }));
    await confirmsThenCalls("Cancel request to Wrenna", ASK.cancelFriendRequest("Wrenna"), onCancel, "f-out");
  });
});

const listed = (id: string, name: string) => ({
  id, name, tag: name.slice(0, 2).toUpperCase(), leaderName: "Lead", memberCount: 3, memberCap: 30,
  level: 1, elo: 1000, joinPolicy: "request" as const,
});
const account = { id: "me", heroes: [], gold: 0 } as unknown as AccountView;

describe("Guild asks first", () => {
  it("before asking to join a request-only guild", async () => {
    const onAskToJoin = vi.fn();
    render(Guild, { props: { account, guilds: [listed("g1", "Knights")], onAskToJoin } });
    await confirmsThenCalls("REQUEST Knights", ASK.askToJoin("Knights"), onAskToJoin, "g1");
  });

  it("before cancelling a join request", async () => {
    const onCancelJoinRequest = vi.fn();
    render(Guild, {
      props: {
        account, guilds: [listed("g2", "Wolves")], pendingRequests: [{ guildId: "g2", requestedAt: 0 }],
        onCancelJoinRequest,
      },
    });
    await confirmsThenCalls("CANCEL Wolves", ASK.cancelJoinRequest("Wolves"), onCancelJoinRequest, "g2");
  });
});

describe("Guild Detail asks first", () => {
  it("before inviting a player by name", async () => {
    const guild = {
      id: "g1", name: "Knights", tag: "KN", level: 1, elo: 1000, memberCount: 1, memberCap: 30,
      leaderId: "me", leaderName: "Me", createdAt: 0, joinPolicy: "open", invites: [], myRole: "leader",
      members: [{ id: "me", name: "Me", level: 1, isLeader: true, role: "leader" }],
    } as unknown as GuildView;
    const onInvite = vi.fn(() => Promise.resolve(null));
    render(GuildDetail, { props: { guild, isMine: true, myAccountId: "me", account, onInvite } });
    await fireEvent.click(screen.getByRole("button", { name: /INVITE/ }));
    await fireEvent.input(screen.getByLabelText("Name of the player to invite"), { target: { value: "Kestrel" } });
    await confirmsThenCalls("Invite", ASK.invite("Kestrel"), onInvite, "Kestrel");
  });
});
