/**
 * Friends presses the server would refuse for a reason the window can see are
 * LOCKED with that reason (2026-10-19, lib/ui/lockHint.ts) instead of ending
 * in the red error toast. The order and the caps are the server's own
 * (src/game/friend.ts sendRequest, config.friends); the window reads the caps
 * from the server's config, not from a copy.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Friends from "./Friends.svelte";
import { sendRequestLock, friendListFull } from "./friendLocks";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import type { FriendsView } from "../api";

const LIMITS = { maxFriends: 3, maxPendingOut: 2 };
const row = (name: string) => ({ id: `id-${name}`, name, level: 1, waitingMs: 0 });
const view = (friends: string[], incoming: string[] = [], outgoing: string[] = []): FriendsView =>
  ({ maxIncoming: 10, friends: friends.map(row), incoming: incoming.map(row), outgoing: outgoing.map(row) }) as FriendsView;

describe("sendRequestLock", () => {
  it("in the server's order: self, already friends, already asked, own queue full, list full", () => {
    expect(sendRequestLock(" me ", "Me", view([]), LIMITS)).toBe("That is your own name");
    expect(sendRequestLock("borin", "Me", view(["Borin"]), LIMITS)).toBe("You are already friends with Borin");
    expect(sendRequestLock("Wrenna", "Me", view([], [], ["Wrenna"]), LIMITS)).toBe("You already sent Wrenna a request");
    expect(sendRequestLock("Nova", "Me", view([], [], ["A", "B"]), LIMITS)).toBe("You can have 2 requests waiting - cancel one first");
    expect(sendRequestLock("Nova", "Me", view(["A", "B", "C"]), LIMITS)).toBe("Your friend list is full (3)");
    expect(sendRequestLock("Nova", "Me", view(["A"], [], ["X"]), LIMITS)).toBeNull();
  });

  it("someone who asked first is accepted by sending - only a full list stops that", () => {
    expect(sendRequestLock("Isolde", "Me", view([], ["Isolde"], ["A", "B"]), LIMITS)).toBeNull();
    expect(sendRequestLock("Isolde", "Me", view(["A", "B", "C"], ["Isolde"]), LIMITS)).toBe("Your friend list is full (3)");
  });

  it("nothing typed, or nothing loaded yet, is not a lock", () => {
    expect(sendRequestLock("  ", "Me", view([]), LIMITS)).toBeNull();
    expect(sendRequestLock("Nova", "Me", null, LIMITS)).toBeNull();
    expect(friendListFull(view(["A", "B"]), LIMITS)).toBeNull();
  });
});

describe("the Friends window", () => {
  const full = view(Array.from({ length: DEFAULT_CONFIG.friends.maxFriends }, (_, i) => `F${i}`), ["Isolde"]);

  it("SEND REQUEST to a friend is locked, and Enter in the field sends nothing either", async () => {
    const onAdd = vi.fn();
    render(Friends, { props: { friends: view(["Borin"]), myName: "Me", onAdd } });
    const field = screen.getByLabelText("Find a player by name");
    await fireEvent.input(field, { target: { value: "Borin" } });
    const send = screen.getByRole("button", { name: "Send request" }) as HTMLElement;
    expect(send.dataset.lockReason).toBe("You are already friends with Borin");
    await fireEvent.click(send);
    await fireEvent.keyDown(field, { key: "Enter" });
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("SEND REQUEST to a stranger still goes", async () => {
    const onAdd = vi.fn();
    render(Friends, { props: { friends: view(["Borin"]), myName: "Me", onAdd } });
    await fireEvent.input(screen.getByLabelText("Find a player by name"), { target: { value: "Nova" } });
    await fireEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(onAdd).toHaveBeenCalledWith("Nova");
  });

  it("ACCEPT with a full friend list is locked", async () => {
    const onAccept = vi.fn();
    render(Friends, { props: { friends: full, myName: "Me", onAccept } });
    await fireEvent.click(screen.getByRole("button", { name: /REQUESTS/ }));
    const accept = screen.getByRole("button", { name: "Accept Isolde" }) as HTMLElement;
    expect(accept.dataset.lockReason).toBe(`Your friend list is full (${DEFAULT_CONFIG.friends.maxFriends})`);
    await fireEvent.click(accept);
    expect(screen.queryByRole("button", { name: "YES" })).toBeNull();
    expect(onAccept).not.toHaveBeenCalled();
  });
});
