/**
 * What landed on fighters reaches the scene from the battle itself
 * (2026-10-06): the real Battle.svelte, with the same stand-in Phaser as
 * spellVfxInBattle.test.ts, plays a heal and a battle cry, and the scene is
 * asked for a heal on every fighter healed and a buff per stat raised.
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

const state = (allies: object[], enemies: object[], log: object[]) =>
  ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies, wave: 1, lastWave: true, log }) as unknown as BattleState;
const effectsAsked = () => calls.filter((c) => c.method === "spellEffects").flatMap((c) => c.args[0] as { kind: string; id: string; stat?: string }[]);

describe("what landed on fighters reaches the scene", () => {
  it("a heal on every fighter healed, a buff per stat raised, a debuff on each fighter it lands on, a tick with its tick", async () => {
    const allies = [unit("ally-0", "Lena", "ally"), unit("ally-1", "Feekin", "ally")];
    const enemies = [unit("enemy-0", "Witch", "enemy")];
    const opening = [
      { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
      { type: "turn-start", unitId: "ally-0" },
    ];
    const { rerender } = render(Battle, {
      props: { battle: state(allies, enemies, opening), onSubmit: () => {}, onExit: () => {}, devTools: false },
    });
    await waitFor(() => expect(calls.some((c) => c.method === "setSpellVfx")).toBe(true), { timeout: 10000 });
    await rerender({
      battle: state(allies, enemies, [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", targetIds: ["ally-0", "ally-1"], skillId: "lena.healing-light" },
        { type: "heal", sourceId: "ally-0", targetId: "ally-0", amount: 20, remainingHp: 100 },
        { type: "heal", sourceId: "ally-0", targetId: "ally-1", amount: 25, remainingHp: 100 },
        { type: "turn-start", unitId: "ally-1" },
        { type: "skill-used", sourceId: "ally-1", targetIds: ["ally-0", "ally-1"], skillId: "feekin.war-cry" },
        { type: "effect-applied", sourceId: "ally-1", targetId: "ally-0", effect: "atk-up", duration: 2, value: 0.3 },
        { type: "effect-applied", sourceId: "ally-1", targetId: "ally-0", effect: "spd-up", duration: 2, value: 0.3 },
        { type: "effect-applied", sourceId: "ally-1", targetId: "ally-1", effect: "atk-up", duration: 2, value: 0.3 },
        { type: "turn-start", unitId: "enemy-0" },
        { type: "skill-used", sourceId: "enemy-0", targetIds: ["ally-0", "ally-1"], skillId: "witch.dark-curse" },
        { type: "effect-applied", sourceId: "enemy-0", targetId: "ally-0", effect: "def-down", duration: 2, value: 0.3 },
        { type: "effect-applied", sourceId: "enemy-0", targetId: "ally-1", effect: "def-down", duration: 2, value: 0.3 },
        { type: "turn-start", unitId: "ally-1" },
        { type: "effect-tick", targetId: "ally-1", effect: "dot-poison", amount: 6, remainingHp: 94 },
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await waitFor(() => expect(effectsAsked().length).toBeGreaterThanOrEqual(8), { timeout: 20000 });
    expect(effectsAsked()).toEqual([
      // round 5: a heal carries who healed (Lena's heal is the holy one)
      { kind: "heal", id: "ally-0", from: "ally-0" }, { kind: "heal", id: "ally-1", from: "ally-0" },
      // round 3: a buff carries who gave it (its symbols are the giver's)
      { kind: "buff", id: "ally-0", stat: "atk", from: "ally-1" }, { kind: "buff", id: "ally-0", stat: "spd", from: "ally-1" }, { kind: "buff", id: "ally-1", stat: "atk", from: "ally-1" },
      { kind: "debuff", id: "ally-0", stat: "def" }, { kind: "debuff", id: "ally-1", stat: "def" },
      { kind: "tick", id: "ally-1", tick: "poison" },
    ]);
  }, 40000);
});

describe("a stun reaches the scene as long as it is shown", () => {
  it("the stunned fighter's entry says stunned while the stun pill is up, and not after", async () => {
    calls.length = 0;
    const allies = [unit("ally-0", "Mesna", "ally")];
    const enemies = [unit("enemy-0", "Witch", "enemy")];
    const opening = [
      { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
      { type: "turn-start", unitId: "ally-0" },
    ];
    const { rerender } = render(Battle, {
      props: { battle: state(allies, enemies, opening), onSubmit: () => {}, onExit: () => {}, devTools: false },
    });
    const stunnedSeen = () => calls.filter((c) => c.method === "syncUnits")
      .map((c) => (c.args[0] as { id: string; stunned?: boolean }[]).find((u) => u.id === "enemy-0")?.stunned);
    await waitFor(() => expect(stunnedSeen().length).toBeGreaterThan(0), { timeout: 10000 });
    expect(stunnedSeen().some(Boolean), "not before the stun").toBe(false);
    const stunned = [...opening,
      { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.axe-swing" },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 10, crit: false, remainingHp: 90 },
      { type: "effect-applied", sourceId: "ally-0", targetId: "enemy-0", effect: "stun", duration: 1, value: 0 },
      { type: "turn-start", unitId: "ally-0" },
    ];
    await rerender({ battle: state(allies, [{ ...enemies[0], effects: ["stun"] }], stunned) });
    await waitFor(() => expect(stunnedSeen().at(-1)).toBe(true), { timeout: 20000 });
    await rerender({ battle: state(allies, enemies, [...stunned,
      { type: "turn-start", unitId: "enemy-0" },
      { type: "effect-expired", targetId: "enemy-0", effect: "stun" },
      { type: "turn-skipped", unitId: "enemy-0", reason: "stunned" },
      { type: "turn-start", unitId: "ally-0" },
    ]) });
    await waitFor(() => expect(stunnedSeen().at(-1)).toBe(false), { timeout: 20000 });
  }, 60000);
});

describe("a crit reaches the scene", () => {
  it("the blow's request names the fighter it critted", async () => {
    calls.length = 0;
    const allies = [unit("ally-0", "Mesna", "ally")];
    const enemies = [unit("enemy-0", "Witch", "enemy"), unit("enemy-1", "Witch", "enemy")];
    const opening = [
      { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
      { type: "turn-start", unitId: "ally-0" },
    ];
    const { rerender } = render(Battle, {
      props: { battle: state(allies, enemies, opening), onSubmit: () => {}, onExit: () => {}, devTools: false },
    });
    await waitFor(() => expect(calls.some((c) => c.method === "setSpellVfx")).toBe(true), { timeout: 10000 });
    await rerender({ battle: state(allies, enemies, [...opening,
      { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.axe-swing" },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: true, remainingHp: 70 },
      { type: "turn-start", unitId: "ally-0" },
      { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-1"], skillId: "mesna.axe-swing" },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-1", hitIndex: 0, amount: 20, crit: false, remainingHp: 80 },
      { type: "turn-start", unitId: "ally-0" },
    ]) });
    const strikes = () => calls.filter((c) => c.method === "spellStrike").map((c) => [c.args[0], c.args[1]]);
    await waitFor(() => expect(strikes().length).toBeGreaterThanOrEqual(2), { timeout: 20000 });
    expect(strikes()).toEqual([[["enemy-0"], ["enemy-0"]], [["enemy-1"], []]]);
  }, 60000);
});
