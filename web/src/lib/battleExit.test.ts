/**
 * Leaving a fight while its replay is playing (2026-10-06). QUIT DUNGEON sets
 * App's `battle` to null and the {#if} unmounts the battle after; the replay
 * still running read the battle's own values in between and threw
 * "Cannot read properties of null (reading 'status')" on every such exit.
 * Leaving must stop the replay cleanly: no error, no beat played, no sound
 * started after it, and what was sounding faded.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { BattleState } from "./api";

const plays: { cue: string; t: number }[] = [];
const faded: string[] = [];
vi.mock("./audio", async (orig) => ({
  ...(await orig<typeof import("./audio")>()),
  play: (cue: string) => {
    plays.push({ cue, t: performance.now() });
    return { duration: 30, stop: () => { faded.push(cue); }, fadeOut: () => { faded.push(cue); } };
  },
}));
const { default: BattleHost } = await import("./testing/BattleHost.svelte");

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 100) =>
  ({ id, name, side, hp, maxHp: 100, atb: 0, alive: true, effects: [], element: null });
const state = (allies: object[], enemies: object[], log: object[]) =>
  ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies, wave: 1, lastWave: false, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => waitFor(() => expect(c.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const errors: unknown[] = [];
const onRejection = (e: PromiseRejectionEvent) => { errors.push(e.reason); e.preventDefault(); };
const onError = (e: ErrorEvent) => { errors.push(e.error ?? e.message); };
const onNodeRejection = (reason: unknown) => { errors.push(reason); };
beforeEach(() => {
  plays.length = 0; faded.length = 0; errors.length = 0;
  window.addEventListener("unhandledrejection", onRejection);
  window.addEventListener("error", onError);
  process.on("unhandledRejection", onNodeRejection);
});
afterEach(() => {
  window.removeEventListener("unhandledrejection", onRejection);
  window.removeEventListener("error", onError);
  process.off("unhandledRejection", onNodeRejection);
});

describe("leaving a fight mid-replay", () => {
  for (const speed of [1, 3]) {
    it(`at ${speed}x: no error, nothing played after it, the sounds faded`, async () => {
      const allies = [unit("ally-0", "Mesna", "ally")];
      const enemies = [unit("enemy-0", "Skeleton", "enemy"), unit("enemy-1", "Zombie", "enemy")];
      const opening = [
        { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
        { type: "turn-start", unitId: "ally-0" },
      ];
      const { container, rerender } = render(BattleHost, { props: { battle: state(allies, enemies, opening), speed } });
      await settled(container);
      // a long answer: Mesna's two-hit crit, then two monsters' turns
      await rerender({
        battle: state(allies.map((a) => ({ ...a, hp: 60 })), enemies.map((e) => ({ ...e, hp: 40 })), [
          ...opening,
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.axe-swing" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: true, remainingHp: 70 },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 1, amount: 30, crit: true, remainingHp: 40 },
          { type: "turn-start", unitId: "enemy-0" },
          { type: "skill-used", sourceId: "enemy-0", targetIds: ["ally-0"], skillId: "skeleton.bone-fist" },
          { type: "damage", sourceId: "enemy-0", targetId: "ally-0", hitIndex: 0, amount: 20, crit: false, remainingHp: 80 },
          { type: "turn-start", unitId: "enemy-1" },
          { type: "skill-used", sourceId: "enemy-1", targetIds: ["ally-0"], skillId: "zombie.rotten-claw" },
          { type: "damage", sourceId: "enemy-1", targetId: "ally-0", hitIndex: 0, amount: 20, crit: false, remainingHp: 60 },
          { type: "turn-start", unitId: "ally-0" },
        ]),
      });
      await waitFor(() => expect(plays.some((p) => p.cue === "spell.axe.swing")).toBe(true), { timeout: 10000 });
      // QUIT DUNGEON: App sets battle to null; its {#if} unmounts the battle
      await rerender({ battle: null });
      const left = performance.now();
      await sleep(4000);
      expect(errors.map(String), "no error on the way out").toEqual([]);
      expect(plays.filter((p) => p.t > left + 5).map((p) => p.cue), "no sound started after leaving").toEqual([]);
      expect(faded, "what was sounding is faded").toContain("spell.axe.swing");
      expect(container.querySelector(".battle"), "the battle is gone").toBeNull();
    }, 40000);
  }
});
