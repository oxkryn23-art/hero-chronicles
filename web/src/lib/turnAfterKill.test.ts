/**
 * The next turn after a kill waits for the death take, counted from the blow - not the walk back and the
 * corpse's fade on top (2026-10-12, the developer: "the switch to the next turn after the heroes is sometimes slow,
 * though every animation has finished; the monsters' is fine"). Recorded (record.cjs --timing, nelychbo-2@3):
 * after a hero's kill the stage stood still 3.5 s before the next turn. The real Battle.svelte and scene wrapper
 * over a stand-in Phaser (as shotLanding.test.ts): Longbo kills one of two zombies, the other zombie's turn follows.
 * Fake clocks (2026-10-17, as victoryDelay.test.ts): the wait was the real clock's, the machine's load in it; every
 * clock the battle reads is now the fake one (test/fakeClock.ts) and only the test moves it.
 */
import { render } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import type { BattleState } from "./api";
import { framesOf, fpsOf, defaultViewFor } from "./heroAnims";
import { idOfDisplayName } from "./combat/contentOffset";
import { DEATH_FADE_MS } from "./combat/deathTiming";
import { APPROACH_MS } from "./approachEngine";
import { useFakeClocks, advanceUntil } from "./test/fakeClock";

const calls: { method: string; args: unknown[]; t: number }[] = [];

function fakeScene(): unknown {
  const target = { sprites: new Map(), lastUnits: [] as unknown[] };
  return new Proxy(target, {
    get(t, key) {
      if (key in t) return (t as Record<string | symbol, unknown>)[key];
      if (typeof key !== "string") return undefined;
      return (...args: unknown[]) => {
        calls.push({ method: key, args, t: performance.now() });
        if (key === "fireProjectile") (args[6] as (() => void) | null)?.(); // the shot lands at once
        if (key === "playSwing") (args[6] as (() => void) | undefined)?.(); // every take starts at once
      };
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

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 1000) =>
  ({ id, name, side, hp, maxHp: 1000, atb: 0, alive: hp > 0, effects: [], element: null });
const state = (allies: object[], enemies: object[], log: object[]) =>
  ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies, wave: 1, lastWave: false, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => advanceUntil(() => c.querySelector(".battle.seqlock") === null, 30000, "the battle's sequence");

/** The zombie's death take at 1x, as the battle reads it: its `dead` frames over its fps. */
function zombieDeathMs(): number {
  const char = idOfDisplayName("Zombie");
  const view = defaultViewFor(char, "enemy");
  const frames = framesOf(char, "dead", view) ?? framesOf(char, "dead", null);
  return (frames! / fpsOf(char, "dead", view)) * 1000;
}

beforeEach(() => { calls.length = 0; useFakeClocks(); });
afterEach(() => { vi.useRealTimers(); });

describe("the next turn after a kill", () => {
  it("starts as the death take ends, counted from the blow - no fade on top mid-wave", async () => {
    const allies = [unit("ally-0", "Longbo", "ally")];
    const enemies = [unit("enemy-0", "Zombie", "enemy"), unit("enemy-1", "Zombie", "enemy")];
    const opening = [
      { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
      { type: "turn-start", unitId: "ally-0" },
    ];
    const r = render(Battle, { props: { battle: state(allies, enemies, opening), speed: 1, onSubmit: () => {}, onExit: () => {} } });
    await settled(r.container);
    calls.length = 0;
    await r.rerender({
      battle: state([unit("ally-0", "Longbo", "ally", 900)], [unit("enemy-0", "Zombie", "enemy", 0), enemies[1]!], [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", skillId: "longbo.longshot", targetIds: ["enemy-0"] },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 1000, crit: false, remainingHp: 0 },
        { type: "unit-defeated", unitId: "enemy-0" },
        { type: "turn-start", unitId: "enemy-1" },
        { type: "skill-used", sourceId: "enemy-1", skillId: "zombie.rotten-claw", targetIds: ["ally-0"] },
        { type: "damage", sourceId: "enemy-1", targetId: "ally-0", hitIndex: 0, amount: 100, crit: false, remainingHp: 900 },
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await advanceUntil(() => calls.some((c) => c.method === "playSwing" && c.args[0] === "enemy-1" && c.args[1] !== "hit"), 20000, "the next take");
    const death = calls.find((c) => c.method === "playDeath" && c.args[0] === "enemy-0")!;
    const next = calls.find((c) => c.method === "playSwing" && c.args[0] === "enemy-1" && c.args[1] !== "hit")!;
    const clip = zombieDeathMs();
    const waited = next.t - death.t;
    // the zombie's walk-up comes first (APPROACH_MS) - its take is asked for on arrival - and the turn-start's
    // breath (BEAT_GAP, 90 ms). Counted from the walk back and with the fade on top, it was at least DEATH_FADE_MS
    // and the rest of Longbo's take more.
    const msg = `the next take ${Math.round(waited)} ms after the death take (${Math.round(clip)} ms long)`;
    expect(waited, msg).toBeGreaterThan(clip + APPROACH_MS);
    expect(waited, msg).toBeLessThan(clip + APPROACH_MS + DEATH_FADE_MS - 100);
    await settled(r.container);
  }, 60000);
});
