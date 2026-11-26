/**
 * My Guild's DEFENSE TEAM tab: the guild war's own team, picked from a smaller
 * copy of the Heroes screen's bar. It shows only in the player's OWN guild,
 * reads `guildDefenseTeam` (never the Arena's `defenseTeam`) and sends the
 * full new list through its own callback.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

// The panels' painted backdrop needs a 2D canvas, which jsdom does not have;
// the art is not what is under test here.
vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import GuildDetail from "./GuildDetail.svelte";
import type { AccountView, GuildView } from "../api";

const guild = {
  id: "g1", name: "Knights", tag: "KN", level: 1, elo: 1000, memberCount: 1, memberCap: 30,
  leaderId: "me", leaderName: "Me", createdAt: 0, joinPolicy: "open",
  members: [{ id: "me", name: "Me", level: 1, isLeader: true }],
} as unknown as GuildView;

const hero = (instanceId: string, name: string, level = 1) => ({
  instanceId, heroId: "flena", name, rarity: "common", element: "fire", level, maxLevel: 20,
});
// The two teams differ on purpose: a tab reading the Arena's list would show
// Arno and send a list built from it.
const account = {
  id: "me", heroes: [hero("h1", "Arno"), hero("h2", "Bera", 17), hero("h3", "Cyra")],
  activeTeam: ["h1"], defenseTeam: ["h1"], guildDefenseTeam: ["h2"], gear: [],
} as unknown as AccountView;

function open(props: Record<string, unknown> = {}) {
  const onSetGuildDefenseTeam = vi.fn(() => Promise.resolve());
  render(GuildDetail, {
    props: { guild, isMine: true, myAccountId: "me", account, onSetGuildDefenseTeam, ...props },
  });
  return { onSetGuildDefenseTeam };
}

describe("My Guild's DEFENSE TEAM tab", () => {
  it("sits under GUILD MEMBERS in the player's own guild", () => {
    open();
    const tabs = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());
    const members = tabs.indexOf("GUILD MEMBERS");
    expect(members).toBeGreaterThanOrEqual(0);
    expect(tabs[members + 1]).toBe("DEFENSE TEAM");
  });

  it("does not exist in a foreign guild", () => {
    open({ isMine: false });
    expect(screen.queryByRole("button", { name: "DEFENSE TEAM" })).toBeNull();
  });

  it("counts the guild team, and a press sends the whole new list", async () => {
    const { onSetGuildDefenseTeam } = open();
    await fireEvent.click(screen.getByRole("button", { name: "DEFENSE TEAM" }));
    expect(screen.getByText("1/4")).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Cyra" }));
    expect(onSetGuildDefenseTeam).toHaveBeenCalledWith(["h2", "h3"]);
  });

  it("shows the level on a hero in a defense slot", async () => {
    open();
    await fireEvent.click(screen.getByRole("button", { name: "DEFENSE TEAM" }));
    // Bera (17) is the only hero at that level: the badge can only be hers.
    const badges = [...document.querySelectorAll(".lvt-text")].map((b) => b.textContent);
    expect(badges.filter((t) => t === "LV17")).toHaveLength(2); // the slot and the bar
  });

  it("a press on a hero already on the guild team takes it off", async () => {
    const { onSetGuildDefenseTeam } = open();
    await fireEvent.click(screen.getByRole("button", { name: "DEFENSE TEAM" }));
    await fireEvent.click(screen.getByRole("button", { name: "Bera" }));
    expect(onSetGuildDefenseTeam).toHaveBeenCalledWith([]);
  });
});

describe("a hero in a guild defense slot", () => {
  it("is taken off the team by a press on the slot itself", async () => {
    const { onSetGuildDefenseTeam } = open();
    await fireEvent.click(screen.getByRole("button", { name: "DEFENSE TEAM" }));
    await fireEvent.click(screen.getByRole("button", { name: "Remove Bera from the defense team" }));
    expect(onSetGuildDefenseTeam).toHaveBeenCalledWith([]);
  });
});
