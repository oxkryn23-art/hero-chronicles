/**
 * A cast on the caster's own side plays its take (round 5, the developer: "the
 * battle cry plays no animation, the fighter stands in idle"). Lena's heal and
 * blessing, Hanca's, Mesna's and Feekin's battle cries have nobody to walk to;
 * they used to reach the screen with no swing at all. The real Battle.svelte,
 * with the stand-in Phaser of dotTickReaction.test.ts.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import type { BattleState } from "./api";
import { swingClipFor } from "./combat/swingClip";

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
const of = (method: string) => calls.filter((c) => c.method === method);

/** `name` (ally-0, beside an ally-1 Lena) casts `skillId` on `targets`, landing `landed`. */
async function cast(name: string, skillId: string, targets: string[], landed: object[]) {
  const allies = [unit("ally-0", name, "ally", 80), unit("ally-1", "Lena", "ally", 80)];
  const enemies = [unit("enemy-0", "Zombie", "enemy")];
  const opening = [
    { type: "battle-start", units: [...allies, ...enemies].map(({ id, name: n }) => ({ id, name: n })) },
    { type: "turn-start", unitId: "ally-0" },
  ];
  const { container, rerender } = render(Battle, { props: { battle: state(allies, enemies, opening), onSubmit: () => {}, onExit: () => {} } });
  await settled(container);
  calls.length = 0;
  await rerender({ battle: state(allies, enemies, [...opening, { type: "skill-used", sourceId: "ally-0", targetIds: targets, skillId }, ...landed, { type: "turn-start", unitId: "enemy-0" }]) });
  await settled(container);
}
const buff = (targetId: string) => ({ type: "effect-applied", sourceId: "ally-0", targetId, effect: "atk-up", duration: 2, value: 30 });
const heal = (targetId: string) => ({ type: "heal", sourceId: "ally-0", targetId, amount: 15, remainingHp: 95 });

beforeEach(() => { calls.length = 0; });

describe("a battle cry leaves the caster's aura at rest", () => {
  // round 5, the developer: away with the yellow column - the aura's cast breath - on a battle cry
  it("Mesna's, Hanca's and Feekin's cries swing with the aura's cue off; Lena's blessing keeps it", async () => {
    for (const [name, skillId, targets] of [["Mesna", "mesna.war-roar", ["ally-0"]], ["Hanca", "hanca.rally-cry", ["ally-0", "ally-1"]], ["Feekin", "feekin.war-cry", ["ally-0", "ally-1"]]] as const) {
      await cast(name, skillId, [...targets], targets.map(buff));
      expect(of("playSwing").filter((c) => c.args[0] === "ally-0").map((c) => c.args[5]), name).toEqual([false]);
    }
    await cast("Lena", "lena.blessing", ["ally-0", "ally-1"], [buff("ally-0"), buff("ally-1")]);
    expect(of("playSwing").filter((c) => c.args[0] === "ally-0").map((c) => c.args[5]), "Lena's blessing").toEqual([true]);
  }, 120000);
});

describe("a cast on the caster's own side plays its take", () => {
  const casts: [string, string, string, string[], object[]][] = [
    ["Mesna's War Roar", "Mesna", "mesna.war-roar", ["ally-0"], [buff("ally-0")]],
    ["Hanca's Rally Cry", "Hanca", "hanca.rally-cry", ["ally-0", "ally-1"], [buff("ally-0"), buff("ally-1")]],
    ["Feekin's War Cry", "Feekin", "feekin.war-cry", ["ally-0", "ally-1"], [buff("ally-0"), buff("ally-1")]],
    ["Lena's Healing Light", "Lena", "lena.healing-light", ["ally-0", "ally-1"], [heal("ally-0"), heal("ally-1")]],
    ["Lena's Blessing", "Lena", "lena.blessing", ["ally-0", "ally-1"], [buff("ally-0"), buff("ally-1")]],
  ];
  for (const [label, name, skillId, targets, landed] of casts) {
    it(`${label}: the caster plays its own take, once, in place; the effect layer hears the cast once; what landed is drawn; no shot`, async () => {
      await cast(name, skillId, targets, landed);
      const take = swingClipFor(name.toLowerCase(), skillId, false);
      expect(take, "the skill has a take").not.toBeNull();
      expect(of("playSwing").filter((c) => c.args[0] === "ally-0").map((c) => c.args[1]), "its take").toEqual([take]);
      expect(of("spellCast").filter((c) => c.args[0] === "ally-0"), "one cast for the effect layer").toHaveLength(1);
      expect(of("spellEffects").length, "what landed is drawn").toBeGreaterThan(0);
      expect(of("fireProjectile"), "nothing shot at its own side").toHaveLength(0);
    }, 40000);
  }
});
