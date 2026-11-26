/**
 * The killcam in the real Battle.svelte (2026-10-09, look "B - hit-stop"):
 * the scene is asked for it ONCE, on the kill that ends the battle (or a
 * wave), with that kill's victim - never on an ordinary kill. The stand-in Phaser of dotTickReaction.test.ts; its
 * playSwing starts every take at once (a ready sheet).
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import type { BattleState } from "./api";
import { _resetSettingsCacheForTests } from "./settingsStore";

const calls: { method: string; args: unknown[] }[] = [];

function fakeScene(): unknown {
  const target = { sprites: new Map(), lastUnits: [] as unknown[] };
  return new Proxy(target, {
    get(t, key) {
      if (key in t) return (t as Record<string | symbol, unknown>)[key];
      if (typeof key !== "string") return undefined;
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

beforeAll(() => {
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    if (type === "webgl" || type === "experimental-webgl") return { getExtension: () => ({ loseContext: () => {} }) } as never;
    return (real as (...a: unknown[]) => unknown).call(this, type, ...rest) as never;
  } as typeof HTMLCanvasElement.prototype.getContext;
});

const { default: Battle } = await import("./Battle.svelte");

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 100) =>
  ({ id, name, side, hp, maxHp: 100, atb: 0, alive: hp > 0, effects: [], element: null });
const settled = (c: HTMLElement) => waitFor(() => expect(c.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
const killcams = () => calls.filter((c) => c.method === "killcam").map((c) => (c.args[0] as { victimIds: string[] }).victimIds);

/** Hanca kills the Goblin; then either the fight goes on (the Orc's turn) or it is over. */
async function kill(endsTheBattle: boolean) {
  const allies = [unit("ally-0", "Hanca", "ally")];
  const enemies = [unit("enemy-0", "Goblin", "enemy"), unit("enemy-1", "Orc", "enemy")];
  const opening = [
    { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
    { type: "turn-start", unitId: "ally-0" },
  ];
  const awaiting = (es: object[], log: object[]) =>
    ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies: es, wave: 1, lastWave: true, log }) as unknown as BattleState;
  const { container, rerender } = render(Battle, { props: { battle: awaiting(enemies, opening), speed: 3, onSubmit: () => {}, onExit: () => {} } });
  await settled(container);
  calls.length = 0;
  const blow = [
    { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "hanca.cannon-shot" },
    { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
    { type: "unit-defeated", unitId: "enemy-0" },
  ];
  const after = endsTheBattle ? [{ type: "battle-end", outcome: "win" }] : [{ type: "turn-start", unitId: "enemy-1" }];
  await rerender({ battle: awaiting([unit("enemy-0", "Goblin", "enemy", 0), endsTheBattle ? unit("enemy-1", "Orc", "enemy", 0) : enemies[1]!], [...opening, ...blow, ...after]) });
  await waitFor(() => expect(calls.some((c) => c.method === "playDeath")).toBe(true), { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 300));
}

beforeEach(() => {
  calls.length = 0;
  localStorage.clear();
  _resetSettingsCacheForTests();
});

describe("the killcam in a battle", () => {
  it("the kill that ends the fight asks the scene for it once, with its victim", async () => {
    await kill(true);
    expect(killcams()).toEqual([["enemy-0"]]);
  }, 40000);

  it("an ordinary kill does not", async () => {
    await kill(false);
    expect(killcams()).toEqual([]);
  }, 40000);
});
