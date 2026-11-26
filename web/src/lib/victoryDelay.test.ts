/**
 * The victory screen after the last kill (2026-10-12, the developer: "it comes with a delay; shorten it a little,
 * not to nothing - the death plays out"). It waited the death take, the corpse's 400 ms fade and a 900 ms hold;
 * now the death take whole and the killing blow's hold, the music's own 600 ms fade-out. Recorded (record.cjs
 * --timing, nelychbo-1@1): 3.9 s from the last death take to the screen before, ~3.2 s after. The real
 * Battle.svelte and scene wrapper over a stand-in Phaser (as turnAfterKill.test.ts); the killcam's slowed clock
 * (killcamDebtMs) comes on top of the take, as it does in a fight. Fake clocks (2026-10-17): on the real one a
 * loaded machine stretched the wait past its limit (3374 ms against 3368), so the test measured the machine, not
 * the delay; every clock the battle reads is now the fake one and only the timers move it.
 */
import { render } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import type { BattleState } from "./api";
import { framesOf, fpsOf, defaultViewFor } from "./heroAnims";
import { idOfDisplayName } from "./combat/contentOffset";
import { killcamDebtMs, killcamPace } from "./combat/killcam";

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

/** The zombie's death take at 1x, as the battle reads it: its `dead` frames over its fps. */
function zombieDeathMs(): number {
  const char = idOfDisplayName("Zombie");
  const view = defaultViewFor(char, "enemy");
  const frames = framesOf(char, "dead", view) ?? framesOf(char, "dead", null);
  return (frames! / fpsOf(char, "dead", view)) * 1000;
}

beforeEach(() => {
  calls.length = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
});
afterEach(() => { vi.useRealTimers(); });

/** Moves the fake clocks on in STEP ms steps until `done`, at most `limit` ms; the fake time it took. */
const STEP = 5;
async function advanceUntil(done: () => boolean, limit: number): Promise<number> {
  const from = performance.now();
  while (!done()) {
    if (performance.now() - from > limit) throw new Error(`not within ${limit} ms of fake time`);
    await vi.advanceTimersByTimeAsync(STEP);
  }
  return performance.now() - from;
}

describe("the victory screen after the last kill", () => {
  it("comes once the death take has played and the killing blow's short hold - no fade, no long pause", async () => {
    const allies = [unit("ally-0", "Longbo", "ally")];
    const enemies = [unit("enemy-0", "Zombie", "enemy")];
    const log = [
      { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
      { type: "turn-start", unitId: "ally-0" },
      { type: "skill-used", sourceId: "ally-0", skillId: "longbo.longshot", targetIds: ["enemy-0"] },
      { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 1000, crit: false, remainingHp: 0 },
      { type: "unit-defeated", unitId: "enemy-0" },
      { type: "battle-end", outcome: "win" },
    ];
    const finished = {
      status: "finished",
      result: { outcome: "win", turns: 1, log, finalState: [{ ...allies[0], alive: true }, { ...enemies[0], hp: 0, alive: false }], survivors: { allies: ["ally-0"], enemies: [] } },
    } as unknown as BattleState;
    const r = render(Battle, { props: { battle: finished, speed: 1, onSubmit: () => {}, onExit: () => {} } });
    await advanceUntil(() => calls.some((c) => c.method === "playDeath" && c.args[0] === "enemy-0"), 20000);
    const death = calls.find((c) => c.method === "playDeath")!.t;
    await advanceUntil(() => r.container.querySelector(".chestreward") !== null, 20000);
    // the screen shows up within one step of the clock, so it may be up to STEP ms early
    const waited = performance.now() - death;
    const clip = zombieDeathMs() + killcamDebtMs() / killcamPace(1);
    const msg = `the victory screen ${Math.round(waited)} ms after the death take (${Math.round(clip)} ms long, the killcam's slowing in)`;
    // the death plays out first...
    expect(waited, msg).toBeGreaterThan(clip + 500);
    // ...and then a short hold, 600 ms and the battle-end beat's 90 (clip + ~0.7 s); the corpse's 400 ms fade and a
    // 900 ms hold were the old one (clip + ~1.0-1.1 s here, each of the two alone)
    expect(waited, msg).toBeLessThan(clip + 860);
  }, 60000);
});
