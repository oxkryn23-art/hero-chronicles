/**
 * A character's FIRST cast of a battle lands on its take's own frame, as the same cast repeated does (2026-10-11).
 * Recorded in Try Spells: every first cast loosed its shot 200-300 ms past its frame -
 * Hanca's ball at f43 for f29, Longbo's arrow at f57 for f48 - and the repeat was on time. One of the three causes
 * lived here: the take's start reached Battle only after the spell's first cast had built its textures
 * (BattleSpriteScene.svelte), and Battle times the hits from the moment it hears it. The real Battle.svelte and
 * the real scene wrapper over the stand-in Phaser of takeStart.test.ts, whose scene takes 400 ms over its first
 * spellCast; and the game's clock settings (battleClock.ts) as the wrapper hands them to Phaser. Fake clocks
 * (2026-10-17, as victoryDelay.test.ts): the scene's 400 ms was a busy loop on the real clock and the number's
 * lateness the real clock's, the machine's load in both. Every clock the battle reads is now the fake one
 * (test/fakeClock.ts), and the 400 ms is a long frame on it (longFrame): the clocks jump on with nothing else
 * running, then what fell due runs - the same thread held up, measured on time no machine stretches.
 */
import { render } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import type { BattleState } from "./api";
import { BATTLE_FPS } from "./combat/battleClock";
import { useFakeClocks, advanceUntil, longFrame } from "./test/fakeClock";

const calls: { method: string; args: unknown[] }[] = [];
const games: { config: Record<string, unknown> }[] = [];
/** How long the stand-in scene takes over a spell's first cast (it builds the effects' textures). */
const FIRST_CAST_MS = 400;

function fakeScene(): unknown {
  const target = { sprites: new Map(), lastUnits: [] as unknown[] };
  return new Proxy(target, {
    get(t, key) {
      if (key in t) return (t as Record<string | symbol, unknown>)[key];
      if (typeof key !== "string") return undefined;
      return (...args: unknown[]) => {
        calls.push({ method: key, args });
        if (key === "spellCast") longFrame(FIRST_CAST_MS); // building: the thread is held up FIRST_CAST_MS
        // the shot lands the moment it leaves: this test is about when it LEAVES (shotLanding.test.ts holds the flight)
        if (key === "fireProjectile") (args[6] as (() => void) | null)?.();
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
    constructor(config: Record<string, unknown>) { games.push({ config }); }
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
function numbersSeen(c: HTMLElement, id: string): { text: string; t: number }[] {
  const seen: { text: string; t: number }[] = [];
  const known = new WeakSet<Element>();
  const look = () => {
    for (const f of c.querySelectorAll(`.fighter[data-unit-id="${id}"] .floater`)) {
      if (!known.has(f)) { known.add(f); seen.push({ text: f.textContent ?? "", t: performance.now() }); }
    }
  };
  new MutationObserver(look).observe(c, { childList: true, subtree: true });
  look();
  return seen;
}
const hancaTake = () => calls.find((c) => c.method === "playSwing" && c.args[0] === "ally-0" && c.args[1] !== "hit");

beforeEach(() => { calls.length = 0; useFakeClocks(); });
afterEach(() => { vi.useRealTimers(); });

describe("a first cast lands on its take's own frame", () => {
  it("Hanca's Cannon Shot: its number at f29 of her take from the take's start, however long the spell's first cast takes", async () => {
    const allies = [unit("ally-0", "Hanca", "ally")];
    const enemies = [unit("enemy-0", "Zombie", "enemy")];
    const opening = [
      { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
      { type: "turn-start", unitId: "ally-0" },
    ];
    const r = render(Battle, { props: { battle: state(allies, enemies, opening), speed: 1, onSubmit: () => {}, onExit: () => {} } });
    await settled(r.container);
    calls.length = 0;
    await r.rerender({
      battle: state(allies, [unit("enemy-0", "Zombie", "enemy", 970)], [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", skillId: "hanca.cannon-shot", targetIds: ["enemy-0"] },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: false, remainingHp: 970 },
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    const seen = numbersSeen(r.container, "enemy-0");
    await advanceUntil(() => !!hancaTake(), 10000, "her take was asked for");
    // the take starts now: the scene calls back - and spends FIRST_CAST_MS on the spell's first cast in that call
    const started = performance.now();
    (hancaTake()!.args[6] as () => void)();
    expect(calls.some((c) => c.method === "spellCast"), "the spell was cast on the take's start").toBe(true);
    await advanceUntil(() => seen.length > 0, 5000, "her number");
    expect(seen.map((s) => s.text)).toEqual(["-30"]);
    // f29 of her 60-frame, 1.3 s take (hitTiming.ts) - not FIRST_CAST_MS later
    const due = (29 / 60) * 1300, late = seen[0]!.t - started;
    expect(late, `her number ${Math.round(late)} ms after the take started; due at ${Math.round(due)}`).toBeLessThan(due + FIRST_CAST_MS / 2);
    expect(late).toBeGreaterThan(due - 120);
    await settled(r.container);
  }, 40000);

  it("the battle's game runs on raw deltas: the wrapper hands Phaser BATTLE_FPS", () => {
    expect(games.length, "a game was booted").toBeGreaterThan(0);
    expect(games.at(-1)!.config.fps).toEqual(BATTLE_FPS);
    expect(BATTLE_FPS.smoothStep).toBe(false);
  });
});
