/**
 * "This Run" on the result screen, on fake clocks (2026-10-18). It read 0.4-2 s after a whole fight on auto: the
 * time was taken when the SERVER's state turned finished, and auto asks for the next turn without waiting for the
 * replay, so that state lands while the screen is still seconds behind. The run is timed to the moment the fight
 * has played on screen (`resultReady`), and the panel then stays, with that time, until the player continues.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import type { BattleState } from "./api";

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


beforeEach(() => {
  calls.length = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
});
afterEach(() => { vi.useRealTimers(); });

const STEP = 5;
async function advanceUntil(done: () => boolean, limit: number): Promise<void> {
  const from = performance.now();
  while (!done()) {
    if (performance.now() - from > limit) throw new Error(`not within ${limit} ms of fake time`);
    await vi.advanceTimersByTimeAsync(STEP);
  }
}

/** "mm:ss.mmm" -> ms */
const parseRun = (t: string) => { const m = /^(\d+):(\d+)\.(\d+)$/.exec(t.trim()); return m ? (+m[1]! * 60 + +m[2]!) * 1000 + +m[3]! : NaN; };
const thisRun = (c: HTMLElement) => [...c.querySelectorAll(".crow")].find((r) => /This Run/.test(r.textContent ?? ""))?.querySelector(".cval")?.textContent ?? "";

describe("This Run on the result screen", () => {
  it("is the time until the fight has PLAYED, not until the server said it was over, and stays until Continue", async () => {
    const allies = [unit("ally-0", "Longbo", "ally")];
    const enemies = [unit("enemy-0", "Zombie", "enemy")];
    const awaiting = {
      status: "awaiting", turn: 1, actorId: "ally-0",
      availableSkills: [{ id: "longbo.longshot", name: "Longshot", cooldown: 0, targetType: "enemy-single" }],
      allies, enemies, log: [{ type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) }],
    } as unknown as BattleState;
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
    let exits = 0;
    // a best time written before the fix (timed to the server's finish) is not a record to beat
    localStorage.setItem("hc_best:run-clock-test", "400");
    localStorage.removeItem("hc_best2:run-clock-test");
    const props = { speed: 1, startHeld: false, bestKey: "run-clock-test", onSubmit: () => {}, onExit: () => { exits++; } };
    const t0 = Date.now();
    const r = render(Battle, { props: { ...props, battle: awaiting } });
    await vi.advanceTimersByTimeAsync(10_000);
    // the server's state is over here; the screen has the whole killing turn still to play
    const overOnServer = Date.now() - t0;
    await r.rerender({ ...props, battle: finished });
    await advanceUntil(() => r.container.querySelector(".chestreward") !== null, 30_000);
    const played = Date.now() - t0;
    expect(played - overOnServer, "the replay takes its time after the server's state").toBeGreaterThan(1000);
    // the panel comes in by itself (no WebGL chest here: its safety timer)
    await advanceUntil(() => thisRun(r.container) !== "", 15_000);
    const shown = parseRun(thisRun(r.container));
    const msg = `This Run ${thisRun(r.container)}; server over at ${overOnServer} ms, played at ${played} ms`;
    expect(shown, msg).toBeGreaterThan(played - STEP - 1);
    expect(shown, msg).toBeLessThanOrEqual(played);
    const best = [...r.container.querySelectorAll(".crow")].find((x) => /Your Best/.test(x.textContent ?? ""))?.querySelector(".cval")?.textContent ?? "";
    expect(parseRun(best), "the old 0.4 s record is not the best").toBe(shown);
    // and it stays on screen, unchanged, until the player continues - two minutes on, it is still there
    await vi.advanceTimersByTimeAsync(120_000);
    expect(parseRun(thisRun(r.container)), "still shown, the same time").toBe(shown);
    expect(exits, "nothing continued for the player").toBe(0);
    await fireEvent.click(r.container.querySelector(".pbtn.cont")!);
    expect(exits).toBe(1);
  }, 60000);
});
