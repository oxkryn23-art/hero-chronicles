/**
 * A shot's hit lands when the shot does (2026-10-12, the developer: "the hit take and the hit sound only when the
 * projectile really lands, not at the shot"; "the death take, the death sound and the bars gone only after the
 * last blow lands"). Recorded before with tools/battle_positions --timing (nelychbo-1): every number, hit take and
 * death take came 360-430 ms ahead of the arrow that caused it. The real Battle.svelte and the real scene wrapper
 * over a stand-in Phaser (as firstCastTiming.test.ts): the scene is asked to fly the shot, and only its `onLand`
 * call lets the hit through - the number, the hit take, a death and its bars. Fake clocks (2026-10-17, as
 * victoryDelay.test.ts): the hit's 100 ms after the landing and the late landing's 1-2 s were the real clock's,
 * the machine's load in them; every clock the battle reads is now the fake one (test/fakeClock.ts).
 */
import { render } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import type { BattleState } from "./api";
import { useFakeClocks, advanceUntil } from "./test/fakeClock";

const calls: { method: string; args: unknown[]; t: number }[] = [];

function fakeScene(): unknown {
  const target = { sprites: new Map(), lastUnits: [] as unknown[] };
  return new Proxy(target, {
    get(t, key) {
      if (key in t) return (t as Record<string | symbol, unknown>)[key];
      if (typeof key !== "string") return undefined;
      return (...args: unknown[]) => { calls.push({ method: key, args, t: performance.now() }); };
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
const settled = (c: HTMLElement) => advanceUntil(() => c.querySelector(".battle.seqlock") === null, 20000, "the battle's sequence");
const take = () => calls.find((c) => c.method === "playSwing" && c.args[0] === "ally-0" && c.args[1] !== "hit");
const shotCall = () => calls.find((c) => c.method === "fireProjectile");
const number = (c: HTMLElement) => c.querySelector('.fighter[data-unit-id="enemy-0"] .floater');
const sleep = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Longbo looses a Longshot at a zombie; `hp` is the zombie's HP after it (0: it dies). */
async function shoot(hp: number) {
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
    battle: state(allies, [unit("enemy-0", "Zombie", "enemy", hp), enemies[1]!], [
      ...opening,
      { type: "skill-used", sourceId: "ally-0", skillId: "longbo.longshot", targetIds: ["enemy-0"] },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 1000 - hp, crit: false, remainingHp: hp },
      ...(hp === 0 ? [{ type: "unit-defeated", unitId: "enemy-0" }] : []),
      { type: "turn-start", unitId: "ally-0" },
    ]),
  });
  await advanceUntil(() => !!take(), 10000, "his take was asked for");
  (take()!.args[6] as () => void)(); // the take starts
  await advanceUntil(() => !!shotCall(), 5000, "the shot was loosed");
  return r;
}

beforeEach(() => { calls.length = 0; useFakeClocks(); });
afterEach(() => { vi.useRealTimers(); });

describe("a shot's hit lands when the shot does", () => {
  it("the number and the hit take wait for the scene to say the arrow has landed", async () => {
    const r = await shoot(700);
    await sleep(500); // longer than any flight: nothing may show before the landing is told
    expect(number(r.container), "a number before the arrow landed").toBeNull();
    expect(calls.some((c) => c.method === "playSwing" && c.args[0] === "enemy-0"), "a hit take before the arrow landed").toBe(false);
    const landedAt = performance.now();
    (shotCall()!.args[6] as () => void)(); // the scene: the arrow is on the zombie
    await advanceUntil(() => number(r.container) !== null, 2000, "the number");
    expect(number(r.container)?.textContent).toBe("-300");
    const hit = calls.find((c) => c.method === "playSwing" && c.args[0] === "enemy-0" && c.args[1] === "hit");
    expect(hit, "the zombie's hit take").toBeTruthy();
    expect(hit!.t - landedAt).toBeLessThan(100);
    await settled(r.container);
  }, 40000);

  it("a death - its take and its bars - waits for the shot that kills", async () => {
    const r = await shoot(0);
    await sleep(500);
    const fighter = () => r.container.querySelector('.fighter[data-unit-id="enemy-0"]');
    expect(fighter()?.classList.contains("dead"), "shown dead before the arrow landed").toBe(false);
    expect(calls.some((c) => c.method === "playDeath"), "a death take before the arrow landed").toBe(false);
    (shotCall()!.args[6] as () => void)();
    await advanceUntil(() => calls.some((c) => c.method === "playDeath" && c.args[0] === "enemy-0"), 2000, "the death take");
    await advanceUntil(() => !!fighter()?.classList.contains("dead"), 2000, "shown dead");
    await settled(r.container);
  }, 40000);

  it("a landing the scene never tells still lands, SHOT_LAND_WAIT_MS after the shot", async () => {
    const r = await shoot(700);
    const loosed = shotCall()!.t;
    await advanceUntil(() => number(r.container) !== null, 5000, "the number");
    // the number shows up within one step of the clock, so `late` may be up to STEP ms late
    const late = performance.now() - loosed;
    expect(late).toBeGreaterThan(1000);
    expect(late).toBeLessThan(2000);
    await settled(r.container);
  }, 40000);
});
