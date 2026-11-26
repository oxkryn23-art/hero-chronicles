/**
 * A take of several hits draws each of them (2026-10-07): Dagerna's twin
 * fangs is two blows, and only the first used to be drawn - the cast was
 * used up by it. The real Battle.svelte, with the stand-in Phaser of
 * dotTickReaction.test.ts: the cast is told how many hits its take lands,
 * and each hit reaches the scene as its own strike.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll } from "vitest";
import type { BattleState } from "./api";

const calls: { method: string; args: unknown[] }[] = [];

/** A scene that answers every method with nothing and writes the call down. */
function fakeScene(): unknown {
  const target = { sprites: new Map(), lastUnits: [] as unknown[] };
  return new Proxy(target, {
    get(t, key) {
      if (key in t) return (t as Record<string | symbol, unknown>)[key];
      if (typeof key !== "string") return undefined;
      // a take on a ready sheet starts at once: playSwing tells its caller (onStart, its 7th argument)
      if (key === "playSwing") return (...args: unknown[]) => { calls.push({ method: key, args }); (args[6] as (() => void) | undefined)?.(); };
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
vi.mock("./combat/BattleSpriteScene.js", () => ({ BattleSpriteScene: class {} }));
vi.mock("./audio", async (orig) => ({
  ...(await orig<typeof import("./audio")>()),
  play: () => ({ duration: 30, stop: () => {}, fadeOut: () => {} }),
}));

beforeAll(() => {
  // WebGL answers, so the wrapper goes on to boot its game
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    if (type === "webgl" || type === "experimental-webgl") return { getExtension: () => ({ loseContext: () => {} }) } as never;
    return (real as (...a: unknown[]) => unknown).call(this, type, ...rest) as never;
  } as typeof HTMLCanvasElement.prototype.getContext;
});

const { default: Battle } = await import("./Battle.svelte");

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 100) =>
  ({ id, name, side, hp, maxHp: 100, atb: 0, alive: true, effects: [], element: null });
const state = (allies: object[], enemies: object[], log: object[]) =>
  ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies, wave: 1, lastWave: false, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => waitFor(() => expect(c.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });

/** Dagerna strikes the zombie with `skillId`, landing one damage event per hit. */
async function strike(skillId: string, hits: number) {
  const allies = [unit("ally-0", "Dagerna", "ally")];
  const enemies = [unit("enemy-0", "Zombie", "enemy")];
  const opening = [
    { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
    { type: "turn-start", unitId: "ally-0" },
  ];
  const { container, rerender } = render(Battle, { props: { battle: state(allies, enemies, opening), onSubmit: () => {}, onExit: () => {} } });
  await settled(container);
  calls.length = 0;
  const blows = Array.from({ length: hits }, (_, k) =>
    ({ type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: k, amount: 10, crit: false, remainingHp: 100 - 10 * (k + 1) }));
  await rerender({
    battle: state(allies, enemies.map((e) => ({ ...e, hp: 100 - 10 * hits })), [
      ...opening,
      { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId },
      ...blows,
      { type: "turn-start", unitId: "ally-0" },
    ]),
  });
  await settled(container);
}

describe("a take of several hits", () => {
  it("Dagerna's twin fangs: the cast knows its two hits, and each lands as its own strike", async () => {
    await strike("dagerna.twin-fangs", 2);
    const cast = calls.filter((c) => c.method === "spellCast");
    expect(cast.map((c) => c.args[3]), "two hits").toEqual([2]);
    expect(calls.filter((c) => c.method === "spellStrike").map((c) => c.args[0]), "one strike per hit").toEqual([["enemy-0"], ["enemy-0"]]);
  }, 40000);

  it("a single blow: one hit", async () => {
    await strike("dagerna.elbow-smash", 1);
    expect(calls.filter((c) => c.method === "spellCast").map((c) => c.args[3])).toEqual([1]);
  }, 40000);
});
