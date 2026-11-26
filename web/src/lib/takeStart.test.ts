/**
 * A cast's hits are timed from its take's own START (2026-10-09). The developer
 * saw "a monster hits a hero with no animation at all, at once": a monster's
 * first cast of a spell asked for a sheet still loading, the take started late
 * (or never), and the hits landed on the clock of the attacker's arrival.
 * Recorded on auto in the official dungeons: a skeleton's and a gargoyle's
 * first spell2 started 7-26 ms before its number. The real Battle.svelte, with
 * the stand-in Phaser of dotTickReaction.test.ts: its scene never starts a take
 * on its own, so the test decides when the take starts (playSwing's onStart). Fake clocks (2026-10-17, as
 * victoryDelay.test.ts): the 3.6 s still-loading wait and the never-started take's TAKE_WAIT_MS were the real
 * clock's, the machine's load in them; every clock the battle reads is now the fake one (test/fakeClock.ts).
 */
import { render } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import type { BattleState } from "./api";
import { TAKE_WAIT_MS } from "./combat/swingClip";
import { useFakeClocks, advanceUntil } from "./test/fakeClock";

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
vi.mock("./combat/BattleSpriteScene.js", () => ({ BattleSpriteScene: class {} }));

beforeAll(() => {
  // WebGL answers, so the wrapper goes on to boot its game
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
/** Every number ever shown on `id`, in order - a number floats away within a second and a half. */
function numbersSeen(c: HTMLElement, id: string): string[] {
  const seen: string[] = [];
  const known = new WeakSet<Element>();
  const look = () => {
    for (const f of c.querySelectorAll(`.fighter[data-unit-id="${id}"] .floater`)) {
      if (!known.has(f)) { known.add(f); seen.push(f.textContent ?? ""); }
    }
  };
  new MutationObserver(look).observe(c, { childList: true, subtree: true });
  look();
  return seen;
}
/** The zombie's take, as the battle asked the scene for it. */
const zombieTake = () => calls.find((c) => c.method === "playSwing" && c.args[0] === "enemy-0" && c.args[1] !== "hit");
const sleep = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A zombie walks up to the knight and claws him, at 3x. */
async function claw() {
  const allies = [unit("ally-0", "Hanca", "ally")];
  const enemies = [unit("enemy-0", "Zombie", "enemy")];
  const opening = [
    { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
    { type: "turn-start", unitId: "ally-0" },
  ];
  const r = render(Battle, { props: { battle: state(allies, enemies, opening), speed: 3, onSubmit: () => {}, onExit: () => {} } });
  await settled(r.container);
  calls.length = 0;
  await r.rerender({
    battle: state([unit("ally-0", "Hanca", "ally", 970)], enemies, [
      ...opening,
      { type: "turn-start", unitId: "enemy-0" },
      { type: "skill-used", sourceId: "enemy-0", skillId: "zombie.rotten-claw", targetIds: ["ally-0"] },
      { type: "damage", sourceId: "enemy-0", targetId: "ally-0", hitIndex: 0, amount: 30, crit: false, remainingHp: 970 },
      { type: "turn-start", unitId: "ally-0" },
    ]),
  });
  const seen = numbersSeen(r.container, "ally-0");
  await advanceUntil(() => !!zombieTake(), 10000, "the zombie's take was asked for");
  return { c: r.container, seen };
}

beforeEach(() => { calls.length = 0; useFakeClocks(); });
afterEach(() => { vi.useRealTimers(); });

describe("a cast's hits wait for its take to start", () => {
  it("no number while the take has not started; the number at the take's own impact once it does", async () => {
    const { c, seen } = await claw();
    // at 3x the claw lands well inside a second of the arrival - the take is still "loading", and for
    // longer than the sequence watchdog's paced cap (3.3 s at 3x): the beat is waiting, not stuck
    await sleep(3600);
    expect(seen, "the blow landed with no take playing").toEqual([]);
    expect(c.querySelector(".battle.seqlock"), "the watchdog gave up on a beat waiting for its take").not.toBeNull();
    const onStart = zombieTake()!.args[6] as (() => void) | undefined;
    expect(typeof onStart, "the scene is told whom to tell when the take starts").toBe("function");
    onStart!();
    await advanceUntil(() => seen.length > 0, 3000, "the number");
    expect(seen).toEqual(["-30"]);
    await settled(c);
  }, 40000);

  it("a take that never starts does not hold the battle: its hits land after TAKE_WAIT_MS", async () => {
    const { c, seen } = await claw();
    const asked = performance.now();
    await advanceUntil(() => seen.length > 0, TAKE_WAIT_MS + 4000, "the number");
    expect(seen).toEqual(["-30"]);
    expect(performance.now() - asked).toBeGreaterThan(TAKE_WAIT_MS - 1000);
    await settled(c);
  }, 40000);
});
