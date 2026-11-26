/**
 * The spell effects are part of every battle (2026-10-06) - they used to be
 * drawn only for an account with devTools, so no player ever saw them.
 *
 * The real Battle.svelte, as a player gets it (devTools false), mounted with
 * a stand-in Phaser: WebGL answers, the game boots at once, and the scene it
 * hands back records what the battle asks of it. The effect layer is on when
 * the scene is told setSpellVfx(true) and never told false.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll } from "vitest";
import type { BattleState } from "../api";

const calls: { method: string; args: unknown[] }[] = [];

/** A scene that answers every method with nothing and writes the call down. */
function fakeScene(): unknown {
  const target = { sprites: new Map(), lastUnits: [] as unknown[] };
  return new Proxy(target, {
    get(t, key) {
      if (key in t) return (t as Record<string | symbol, unknown>)[key];
      if (typeof key !== "string") return undefined;
      return (...args: unknown[]) => { calls.push({ method: key, args }); };
    },
  });
}

vi.mock("phaser", () => {
  const scenes = new Map<string, unknown>();
  class Game {
    isBooted = true;
    events = { once: () => {}, on: () => {}, off: () => {} };
    scale = { resize: () => {}, on: () => {} };
    canvas = document.createElement("canvas");
    scene = {
      add: (key: string) => { scenes.set(key, fakeScene()); },
      getScene: (key: string) => scenes.get(key) ?? null,
    };
    destroy() {}
  }
  const Phaser = { Game, AUTO: 0, WEBGL: 2, Scale: { RESIZE: 3, NO_CENTER: 0, CENTER_BOTH: 1, FIT: 3 } };
  return { default: Phaser, ...Phaser };
});
vi.mock("./BattleSpriteScene.js", () => ({ BattleSpriteScene: class {} }));

beforeAll(() => {
  // WebGL answers, so the wrapper goes on to boot its game
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    if (type === "webgl" || type === "experimental-webgl") return { getExtension: () => ({ loseContext: () => {} }) } as never;
    return (real as (...a: unknown[]) => unknown).call(this, type, ...rest) as never;
  } as typeof HTMLCanvasElement.prototype.getContext;
});

const { default: Battle } = await import("../Battle.svelte");

const unit = (id: string, name: string, side: "ally" | "enemy") =>
  ({ id, name, side, hp: 100, maxHp: 100, atb: 0, alive: true, effects: [], element: null });

describe("spell effects in a player's battle", () => {
  it("the effect layer is switched on for an account without devTools", async () => {
    const log = [
      { type: "battle-start", units: [{ id: "ally-0", name: "Mesna" }, { id: "enemy-0", name: "Goblin" }] },
      { type: "turn-start", unitId: "ally-0" },
    ];
    render(Battle, {
      props: {
        battle: { status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies: [unit("ally-0", "Mesna", "ally")],
          enemies: [unit("enemy-0", "Goblin", "enemy")], wave: 1, lastWave: true, log } as unknown as BattleState,
        onSubmit: () => {}, onExit: () => {}, devTools: false,
      },
    });
    await waitFor(() => expect(calls.some((c) => c.method === "setSpellVfx")).toBe(true), { timeout: 10000 });
    const gate = calls.filter((c) => c.method === "setSpellVfx").map((c) => c.args[0]);
    expect(gate).toContain(true);
    expect(gate, "never switched off").not.toContain(false);
  }, 20000);
});
