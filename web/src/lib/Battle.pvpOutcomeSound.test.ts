/**
 * The Arena's outcome sound (the developer, 2026-10-19: "play the defeat sound
 * on the Arena's DEFEAT, the same one as a lost dungeon"). The killing blow
 * used to be the only place it played, and a PvP match often ends where no
 * killing blow plays - a forfeit, a turn timed out, a match settled off the
 * board - or plays it from the engine's ally side, which ranked's player B is
 * not. The sound follows the server's settlement for this player (pvpResult).
 */
import { render, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BattleState } from "./api";

const played: string[] = [];
vi.mock("./audio", async (orig) => {
  const real = await orig<typeof import("./audio")>();
  return { ...real, play: (id: string) => { played.push(id); } };
});
const { default: Battle } = await import("./Battle.svelte");

// The result window paints its frames on a canvas; jsdom has none (as Battle.test.ts).
const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : anything),
  apply: () => anything,
});
let realGetContext: typeof HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  played.length = 0;
  realGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
});
afterEach(() => { HTMLCanvasElement.prototype.getContext = realGetContext; });

const outcomeSounds = () => played.filter((id) => id === "battle.victory" || id === "battle.defeat");

function awaiting(): BattleState {
  return {
    status: "awaiting", turn: 1, actorId: "ally-0",
    availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: [{ id: "enemy-0", name: "Goblin", side: "enemy", hp: 60, maxHp: 100, atb: 0, alive: true, effects: [] }],
    wave: 1, lastWave: true,
    log: [{ type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Goblin" }] } as never],
  } as unknown as BattleState;
}
/** A finished fight whose log ends on the ENGINE's outcome - "win" for its ally side. */
function finished(engineOutcome: "win" | "lose"): BattleState {
  return {
    status: "finished",
    result: {
      outcome: engineOutcome, turns: 4,
      log: [{ type: "battle-end", outcome: engineOutcome } as never],
      finalState: [
        { id: "ally-0", name: "Knight", side: "ally", hp: 80, maxHp: 100, alive: true },
        { id: "enemy-0", name: "Goblin", side: "enemy", hp: 0, maxHp: 100, alive: false },
      ],
      survivors: { allies: ["ally-0"], enemies: [] },
    },
  } as BattleState;
}
const lose = { title: "DEFEAT", outcome: "lose" as const, rows: [{ label: "Elo", value: "179 → 163" }] };
const win = { title: "VICTORY", outcome: "win" as const, rows: [{ label: "Elo", value: "163 → 179" }] };

describe("the Arena's VICTORY / DEFEAT sound", () => {
  it("sounds DEFEAT once when a match is settled off the board (a forfeit, a timeout)", async () => {
    const props = { battle: awaiting(), onSubmit: () => {}, onExit: () => {}, onForfeit: () => {} };
    const { rerender, container } = render(Battle, { props });
    await waitFor(() => expect(container.querySelector(".combathudlayer")).not.toBeNull());
    expect(outcomeSounds()).toEqual([]);
    await rerender({ ...props, pvpResult: lose });
    await waitFor(() => expect(outcomeSounds()).toEqual(["battle.defeat"]));
    // a poll that hands the same result again does not sound it twice
    await rerender({ ...props, pvpResult: { ...lose } });
    await new Promise((r) => setTimeout(r, 50));
    expect(outcomeSounds()).toEqual(["battle.defeat"]);
  });

  it("sounds the player's own outcome, not the log's engine side (ranked's player B)", async () => {
    render(Battle, { props: { battle: finished("win"), pvpResult: lose, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(outcomeSounds()).toEqual(["battle.defeat"]));
  });

  it("sounds VICTORY for a won match", async () => {
    render(Battle, { props: { battle: finished("lose"), pvpResult: win, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(outcomeSounds()).toEqual(["battle.victory"]));
  });

  it("leaves a PvE fight to its killing blow: no result panel, no sound from here", async () => {
    render(Battle, { props: { battle: finished("lose"), onSubmit: () => {}, onExit: () => {} } });
    await new Promise((r) => setTimeout(r, 100));
    expect(outcomeSounds()).toEqual([]);
  });
});
