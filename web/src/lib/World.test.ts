/**
 * World home screen: renders the profile + live energy, and the nav buttons call
 * onNav with the right tab id.
 */

import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import World from "./World.svelte";
import type { AccountView, ChatMessage } from "./api";

function account(over: Partial<AccountView> = {}): AccountView {
  return {
    id: "demo", name: "Player", needsName: false, gold: 500, energy: 60, energyCap: 120, scrolls: 0,
    playerLevel: 7, guild: null, pvpRating: 1000, pvpWins: 0, pvpLosses: 0,
    playerXp: 0, playerXpPerLevel: 200, playerMaxLevel: 50,
    autoplayUnlocked: false, autoplayUnlockCost: 2000,
    pity: 0, pityThreshold: 30, freeRollReady: true, freeRollInMs: 0,
    spellTiers: [], activeTeam: [],
    dungeonWins: {}, quickPlayUnlockWins: 5, heroes: [],
    notifications: { unread: 0, items: [] },
    ...over,
  } as AccountView;
}

describe("World home screen", () => {
  it("shows the profile, live energy + level bar, and the rails", () => {
    render(World, { props: { account: account(), onNav: () => {} } });
    expect(screen.getByText("Player")).toBeTruthy();
    expect(screen.getByText(/LV 7/)).toBeTruthy(); // level badge on the avatar
    expect(screen.getByText("60/120")).toBeTruthy();
    // "Guild" also appears as the chat panel's channel tab, so disambiguate via
    // the rail button's own title attribute (the chat tab's title is always
    // "Guild chat"/"Join a guild first", never the bare label).
    expect(screen.getByTitle("Guild")).toBeTruthy(); // right rail (renamed from "Guilds")
    expect(screen.getByText("Quest")).toBeTruthy(); // left rail (renamed from "Quests")
    expect(screen.getByText("Adventure")).toBeTruthy(); // bottom rail
    // Summon is now the Phaser building (not a DOM button), so it's not asserted here.
  });

  // The side icons' alert badge (2026-11-09; a count until then): on the
  // icon whose server count is above zero, nothing on an icon with nothing
  // waiting, and never a number.
  it("puts the alert badge on each side icon that has something waiting, with no number", () => {
    render(World, { props: { account: account({ badges: { quests: 2, friends: 0, guild: 120, event: "trial-x:running" } }), onNav: () => {} } });
    const badge = (title: string) => screen.getByTitle(title).querySelector(".ndot [data-alert-badge]");
    expect(badge("Quest")).not.toBeNull();
    expect(badge("Friends")).toBeNull();
    expect(badge("Guild")).not.toBeNull();
    expect(badge("Event")).not.toBeNull();
    expect(badge("Ranking")).toBeNull();
    expect(screen.getByTitle("Guild").querySelector(".ndot")!.textContent).toBe("");
  });

  it("calls onNav with the tab id when a rail button is clicked", async () => {
    const calls: string[] = [];
    render(World, { props: { account: account(), onNav: (t: string) => calls.push(t) } });
    await fireEvent.click(screen.getByText("Shop")); // bottom rail
    await fireEvent.click(screen.getByText("Friends")); // right rail
    expect(calls).toEqual(["shop", "friends"]);
  });
  /**
   * Reporting is reached by tapping the AUTHOR'S NAME, and only on somebody
   * else's line. A per-message icon would cost horizontal room the chat panel
   * does not have -- on a phone it is min(240px, 42%) wide -- and tapping a
   * name to act on that player is the affordance the roster and guild rows
   * already use.
   *
   * Your own name must NOT be one: the server refuses a self-report
   * (REPORT_SELF), so offering the button would only ever produce an error.
   */
  const chat = [
    { id: "c-1", accountId: "demo", name: "Player", text: "mine", createdAt: 1 },
    { id: "c-2", accountId: "other", name: "Stranger", text: "theirs", createdAt: 2 },
  ] as unknown as ChatMessage[];

  it("makes another player's chat name a report button, and never your own", () => {
    const { container } = render(World, { props: { account: account(), onNav: () => {}, chat } });
    const buttons = [...container.querySelectorAll("button.cname.report")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Stranger:"]);
    // Your own name still renders -- as plain text, with nothing to press.
    expect(screen.getByText("Player:")).toBeTruthy();
  });

  it("tapping that name opens the report dialog for THAT message", async () => {
    const { container } = render(World, { props: { account: account(), onNav: () => {}, chat } });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    await fireEvent.click(container.querySelector("button.cname.report") as Element);

    const dlg = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(dlg).toBeTruthy();
    expect(dlg.textContent).toContain("Stranger");
    // The message is quoted back, so it is obvious WHICH line is being reported.
    expect(dlg.textContent).toContain("theirs");
  });
});
