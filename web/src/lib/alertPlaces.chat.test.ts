/**
 * The alert badge on the chat's folded button and on the Summon window's free
 * roll (the developer, 2026-11-09) - apart from alertPlaces.test.ts, whose
 * canvas stand-in these two screens must not run under (they boot Phaser).
 */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import World from "./World.svelte";
import Summon from "./Summon.svelte";
import type { AccountView } from "./api";

const BADGE = "[data-alert-badge]";
const baseAccount = (over: Partial<AccountView> = {}) => ({
  id: "me", name: "Player", gold: 10, energy: 60, energyCap: 120, playerLevel: 7, guild: null,
  playerXp: 0, playerXpPerLevel: 200, playerMaxLevel: 50, unlockedRegions: [], freeRollReady: false,
  notifications: { unread: 0, items: [] }, badges: { quests: 0, friends: 0, guild: 0, event: null }, event: null, ...over,
} as unknown as AccountView);

describe("the chat's folded button", () => {
  const msg = (i: number) => ({ id: `m${i}`, accountId: "x", name: "Borin", text: `hello ${i}`, at: i });

  it("badges the button when messages came while it was folded, never with their number, and not before", async () => {
    const view = render(World, { props: { account: baseAccount(), onNav: () => {}, chat: [msg(1)] as never } });
    await fireEvent.click(screen.getByRole("button", { name: "Minimize chat" }));
    const button = () => screen.getByRole("button", { name: "Open chat" });
    expect(button().querySelector(BADGE)).toBeNull();
    await view.rerender({ account: baseAccount(), onNav: () => {}, chat: [msg(1), msg(2), msg(3)] as never });
    expect(button().querySelector(".cbadge " + BADGE)).not.toBeNull();
    expect(button().querySelector(".cbadge")!.textContent).toBe("");
    // opened and folded again: read, so no badge
    await fireEvent.click(button());
    await fireEvent.click(screen.getByRole("button", { name: "Minimize chat" }));
    expect(button().querySelector(BADGE)).toBeNull();
  });
});

describe("the Summon window's free roll", () => {
  const noop = () => {};
  it("badges the free roll while it is ready, and not on cooldown", () => {
    const acct = (freeRollReady: boolean) => ({ ...baseAccount({ freeRollReady }), scrolls: 0, premiumScrolls: 0, pity: 0, pityThreshold: 30, freeRollInMs: freeRollReady ? 0 : 1000, spellTiers: [], heroes: [] }) as AccountView;
    const a = render(Summon, { props: { account: acct(true), lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop } });
    expect(a.container.querySelector(".freehint " + BADGE)).not.toBeNull();
    a.unmount();
    const b = render(Summon, { props: { account: acct(false), lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop } });
    expect(b.container.querySelector(BADGE)).toBeNull();
  });
});
