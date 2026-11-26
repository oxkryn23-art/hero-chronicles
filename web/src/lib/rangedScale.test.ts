/**
 * A caster that does not walk keeps its own size (2026-10-08, the developer:
 * "find why the witch grows as she casts and fix it"). Only a fighter that
 * walks up to its target stands at the target's scale there; a ranged or
 * in-place cast's "arrival" is instant, and it jumped to its target's depth
 * scale for the whole take - the witch, at the back, to the size of the
 * allies in front. The real Battle.svelte, the stand-in Phaser of
 * ownSideCasts.test.ts.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import type { BattleState } from "./api";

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

/** `enemy` (enemy-0, against Mesna and Lena) casts `skillId` on `targets`, landing `landed`. */
async function cast(enemy: string, skillId: string, targets: string[], landed: object[]) {
  const allies = [unit("ally-0", "Mesna", "ally", 80), unit("ally-1", "Lena", "ally", 80)];
  const enemies = [unit("enemy-0", enemy, "enemy")];
  const opening = [
    { type: "battle-start", units: [...allies, ...enemies].map(({ id, name: n }) => ({ id, name: n })) },
    { type: "turn-start", unitId: "enemy-0" },
  ];
  const { container, rerender } = render(Battle, { props: { battle: state(allies, enemies, opening), onSubmit: () => {}, onExit: () => {} } });
  await settled(container);
  calls.length = 0;
  await rerender({ battle: state(allies, enemies, [...opening, { type: "skill-used", sourceId: "enemy-0", targetIds: targets, skillId }, ...landed, { type: "turn-start", unitId: "ally-0" }]) });
  await settled(container);
}

const dmg = (targetId: string) => ({ type: "damage", sourceId: "enemy-0", targetId, amount: 5, crit: false, hitIndex: 0 });
/** The scale enemy-0 is drawn at, every time the scene is told (a full sync or the fast path). */
const scalesOf = () => [
  ...of("syncUnits").flatMap((c) => (c.args[0] as { id: string; scale: number }[]).filter((u) => u.id === "enemy-0").map((u) => u.scale)),
  ...of("updateOverridePosition").filter((c) => c.args[0] === "enemy-0").map((c) => c.args[3] as number),
];

describe("a caster that does not walk keeps its size", () => {
  beforeEach(() => { calls.length = 0; });

  it("the witch casts on the allies at her own size", async () => {
    await cast("Witch", "witch.hex-bolt", ["ally-0", "ally-1"], [dmg("ally-0"), dmg("ally-1")]);
    const scales = scalesOf();
    expect(scales.length, "she was drawn through her cast").toBeGreaterThan(1);
    expect(Math.max(...scales) / Math.min(...scales), "never bigger or smaller").toBeCloseTo(1, 6);
  }, 60000);

  it("a zombie that walks up still takes its target's scale there", async () => {
    await cast("Zombie", "zombie.rotten-claw", ["ally-0"], [dmg("ally-0")]);
    const scales = scalesOf();
    expect(Math.max(...scales) / Math.min(...scales), "it grows towards the ally in front").toBeGreaterThan(1.02);
  }, 60000);
});
