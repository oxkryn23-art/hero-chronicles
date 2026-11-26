/**
 * A DoT tick shakes the fighter it ticks on (2026-10-06): besides its number,
 * its effect and its sound, the fighter plays its hit take and its hit voice
 * - one take and one voice for all of its DoTs in a turn (burn and poison are
 * still two numbers and two sounds); a stunned fighter too, its stars staying;
 * a tick that kills plays the death take and the death cry instead. The real
 * Battle.svelte, with the stand-in Phaser of spellFxInBattle.test.ts.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import type { BattleState } from "./api";

const calls: { method: string; args: unknown[] }[] = [];
const plays: { cue: string; opts: { speed?: number; fixedPitch?: boolean } }[] = [];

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
vi.mock("./audio", async (orig) => ({
  ...(await orig<typeof import("./audio")>()),
  play: (cue: string, opts = {}) => {
    plays.push({ cue, opts });
    return { duration: 30, stop: () => {}, fadeOut: () => {} };
  },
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

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 100, effects: string[] = []) =>
  ({ id, name, side, hp, maxHp: 100, atb: 0, alive: hp > 0, effects, element: null });
const state = (allies: object[], enemies: object[], log: object[]) =>
  ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies, wave: 1, lastWave: false, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => waitFor(() => expect(c.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
const takes = (anim: string) => calls.filter((c) => c.method === "playSwing" && c.args[1] === anim).map((c) => c.args[0]);
const deaths = () => calls.filter((c) => c.method === "playDeath").map((c) => c.args[0]);
const voices = () => plays.map((p) => p.cue).filter((c) => c.startsWith("voice."));

/** The zombie is burning (and maybe poisoned, maybe stunned); its turn starts and its DoTs tick. */
async function ticks(zombie: { hp: number; effects: string[] }, events: object[], speed = 1) {
  const allies = [unit("ally-0", "Hanca", "ally")];
  const before = [unit("enemy-0", "Zombie", "enemy", 100, zombie.effects)];
  const opening = [
    { type: "battle-start", units: [...allies, ...before].map(({ id, name }) => ({ id, name })) },
    ...zombie.effects.map((effect) => ({ type: "effect-applied", sourceId: "ally-0", targetId: "enemy-0", effect, duration: 3, value: 7 })),
    { type: "turn-start", unitId: "ally-0" },
  ];
  const { container, rerender } = render(Battle, { props: { battle: state(allies, before, opening), speed, onSubmit: () => {}, onExit: () => {} } });
  await settled(container);
  calls.length = 0;
  plays.length = 0;
  const after = [unit("enemy-0", "Zombie", "enemy", zombie.hp, zombie.hp > 0 ? zombie.effects : [])];
  await rerender({ battle: state(allies, after, [...opening, { type: "turn-start", unitId: "enemy-0" }, ...events, { type: "turn-start", unitId: "ally-0" }]) });
  await settled(container);
  return container;
}
const tick = (effect: string, amount: number, remainingHp: number) => ({ type: "effect-tick", targetId: "enemy-0", effect, amount, remainingHp });

beforeEach(() => { calls.length = 0; plays.length = 0; });

describe("a DoT tick shakes its fighter", () => {
  it("a burn tick: the hit take, the hit voice, the tick's own sound and number", async () => {
    const c = await ticks({ hp: 93, effects: ["dot-burn"] }, [tick("dot-burn", 7, 93)]);
    expect(takes("hit")).toEqual(["enemy-0"]);
    expect(voices()).toEqual(["voice.zombie.hit.a"]);
    expect(plays.map((p) => p.cue)).toContain("spell.tick.burn");
    expect([...c.querySelectorAll('.fighter[data-unit-id="enemy-0"] .floater')].map((f) => f.textContent)).toEqual(["-7"]);
  }, 40000);

  it("burn and poison in one turn: ONE hit take and ONE voice, still two numbers and two tick sounds", async () => {
    const c = await ticks({ hp: 88, effects: ["dot-burn", "dot-poison"] }, [tick("dot-burn", 7, 93), tick("dot-poison", 5, 88)]);
    expect(takes("hit")).toEqual(["enemy-0"]);
    expect(voices()).toEqual(["voice.zombie.hit.a"]);
    expect(plays.map((p) => p.cue).filter((c) => c.startsWith("spell.tick."))).toEqual(["spell.tick.burn", "spell.tick.poison"]);
    expect([...c.querySelectorAll('.fighter[data-unit-id="enemy-0"] .floater')].map((f) => f.textContent).sort()).toEqual(["-5", "-7"]);
  }, 40000);

  it("a stunned fighter shakes too, and keeps its stars", async () => {
    await ticks({ hp: 93, effects: ["dot-burn", "stun"] }, [tick("dot-burn", 7, 93), { type: "turn-skipped", unitId: "enemy-0", reason: "stun" }]);
    expect(takes("hit")).toEqual(["enemy-0"]);
    expect(voices()).toEqual(["voice.zombie.hit.a"]);
    const units = calls.filter((c) => c.method === "syncUnits").at(-1)?.args[0] as { id: string; stunned?: boolean }[] | undefined;
    expect(units?.find((u) => u.id === "enemy-0")?.stunned, "the stars stay").toBe(true);
  }, 40000);

  it("a tick that kills: the death take and the death cry, not the hit take and the grunt", async () => {
    await ticks({ hp: 0, effects: ["dot-burn"] }, [tick("dot-burn", 100, 0), { type: "unit-defeated", unitId: "enemy-0" }]);
    expect(deaths()).toEqual(["enemy-0"]);
    expect(takes("hit")).toEqual([]);
    expect(voices()).toEqual(["voice.zombie.death"]);
  }, 40000);

  it("at 3x the take runs at the battle's speed and the voice is not sped up", async () => {
    await ticks({ hp: 93, effects: ["dot-burn"] }, [tick("dot-burn", 7, 93)], 3);
    const take = calls.find((c) => c.method === "playSwing" && c.args[1] === "hit")!;
    expect(take.args[2]).toBe(3);
    const v = plays.find((p) => p.cue === "voice.zombie.hit.a")!;
    expect(v.opts.speed).toBe(3);
    expect(v.opts.fixedPitch).toBe(true);
  }, 40000);
});
