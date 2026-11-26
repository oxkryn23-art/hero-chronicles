/**
 * QUIT in a PvE fight (the developer, 2026-10-18): the pause window's QUIT
 * DUNGEON gives the fight up through `onQuitFight` - App asks the server to
 * settle it as a loss - and the state that comes back shows the same DEFEAT
 * screen a lost fight does. The Arena keeps its own FORFEIT (`onForfeit`),
 * and a screen with neither (Try Spells, Sprite Lab) still just leaves.
 */
import { render, fireEvent, screen, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, afterEach } from "vitest";
import type { BattleState } from "./api";

vi.mock("./combat/CombatHudScene.svelte", async () => ({
  default: (await import("./combat/testStubs/QuitHudStub.svelte")).default,
}));
const Battle = (await import("./Battle.svelte")).default;

function awaiting(): Extract<BattleState, { status: "awaiting" }> {
  return {
    status: "awaiting", turn: 4, actorId: "ally-0",
    availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: [{ id: "enemy-0", name: "Goblin", side: "enemy", hp: 60, maxHp: 100, atb: 0, alive: true, effects: [] }],
    wave: 1, lastWave: true,
    log: [
      { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Goblin" }] } as never,
      { type: "turn-start", turn: 4, unitId: "ally-0" } as never,
    ],
  } as unknown as Extract<BattleState, { status: "awaiting" }>;
}
/** What the server answers a forfeit with: the log the player saw, then the end; everyone as they stood; a loss's share. */
function forfeited(): BattleState {
  const a = awaiting();
  return {
    status: "finished",
    result: {
      outcome: "lose", turns: 4,
      log: [...a.log, { type: "battle-end", turn: 4, outcome: "lose" } as never],
      finalState: [
        { id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, alive: true },
        { id: "enemy-0", name: "Goblin", side: "enemy", hp: 60, maxHp: 100, alive: true },
      ],
      survivors: { allies: ["ally-0"], enemies: ["enemy-0"] },
    },
    rewards: {
      outcome: "lose", rewards: { gold: 37, xp: 11, scrolls: 0, items: {}, gear: [] },
      dropLog: [{ kind: "gold", amount: 37 }], playerLevelUps: [], heroLevelUps: [], heroXp: [], energySpent: 6,
    },
  } as BattleState;
}

// the result window paints its frames on a canvas; jsdom has none (Battle.test.ts's stub)
const anything: unknown = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : anything), apply: () => anything });
const realGetContext = HTMLCanvasElement.prototype.getContext;
afterEach(() => { HTMLCanvasElement.prototype.getContext = realGetContext; });

describe("QUIT in a PvE fight", () => {
  it("gives the fight up through onQuitFight, never by leaving", async () => {
    const calls = { quit: 0, exit: 0 };
    render(Battle, { props: { battle: awaiting(), onSubmit: () => {}, onExit: () => calls.exit++, onQuitFight: () => calls.quit++ } });
    const quit = await screen.findByRole("button", { name: "QUIT" });
    expect(quit.dataset.kind).toBe("dungeon");
    await fireEvent.click(quit);
    expect(calls).toEqual({ quit: 1, exit: 0 });
  });

  it("shows the forfeit's state as the DEFEAT screen a lost fight gets", async () => {
    HTMLCanvasElement.prototype.getContext = (() => anything) as never;
    const props = { battle: awaiting() as BattleState, onSubmit: () => {}, onExit: () => {}, onQuitFight: () => {} };
    const { container, rerender } = render(Battle, { props });
    await fireEvent.click(await screen.findByRole("button", { name: "QUIT" }));
    expect(container.querySelector(".chestreward")).toBeNull();
    // no WebGL for the chest from here: its fallback button is the tap
    HTMLCanvasElement.prototype.getContext = (() => null) as never;
    await rerender({ ...props, battle: forfeited() });
    await waitFor(() => expect(container.querySelector(".splash h1")?.textContent).toBe("DEFEAT"));
    await waitFor(() => expect(container.querySelector(".chestwrap .opennow")).not.toBeNull());
    await fireEvent.click(container.querySelector(".splash .opennow")!);
    await waitFor(() => expect(container.querySelector(".ptitle")?.textContent).toBe("DEFEAT"));
    // the HUD is gone with the fight
    expect(screen.queryByRole("button", { name: "QUIT" })).toBeNull();
  });

  it("leaves the Arena's FORFEIT as it was: onForfeit, not onQuitFight", async () => {
    const calls = { quit: 0, forfeit: 0 };
    render(Battle, { props: { battle: awaiting(), onSubmit: () => {}, onExit: () => {}, onForfeit: () => calls.forfeit++, onQuitFight: () => calls.quit++ } });
    const quit = await screen.findByRole("button", { name: "QUIT" });
    expect(quit.dataset.kind).toBe("forfeit");
    await fireEvent.click(quit);
    expect(calls).toEqual({ quit: 0, forfeit: 1 });
  });

  it("just leaves where nothing settles a fight (Try Spells, Sprite Lab)", async () => {
    let exits = 0;
    render(Battle, { props: { battle: awaiting(), onSubmit: () => {}, onExit: () => exits++ } });
    await fireEvent.click(await screen.findByRole("button", { name: "QUIT" }));
    expect(exits).toBe(1);
  });
});
