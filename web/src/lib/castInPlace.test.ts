/**
 * A skill on a whole side is cast where its caster stands (2026-10-07): Mohan
 * 3, Memfis 2, Grayet, Ryass and the witch used to walk up to the first enemy
 * and back. The caster's own figure is watched through the replay: its place
 * on the stage (left) never moves for an AoE, and does for a single blow.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import type { BattleState } from "./api";
import Battle from "./Battle.svelte";
import { isSideWide } from "./combat/swingClip";

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 100) =>
  ({ id, name, side, hp, maxHp: 100, atb: 0, alive: true, effects: [], element: null });
const state = (allies: object[], enemies: object[], log: object[]) =>
  ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies, wave: 1, lastWave: false, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => waitFor(() => expect(c.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });

/** Every place on the stage the caster's figure stood at while `skillId` played on `targets`. */
async function placesDuring(skillId: string, targets: string[]): Promise<Set<string>> {
  const allies = [unit("ally-0", "Memfis", "ally")];
  const enemies = [unit("enemy-0", "Skeleton", "enemy"), unit("enemy-1", "Zombie", "enemy")];
  const opening = [
    { type: "battle-start", units: [...allies, ...enemies].map(({ id, name }) => ({ id, name })) },
    { type: "turn-start", unitId: "ally-0" },
  ];
  const { container, rerender } = render(Battle, { props: { battle: state(allies, enemies, opening), onSubmit: () => {}, onExit: () => {} } });
  await settled(container);
  const me = () => container.querySelector<HTMLElement>('.fighter[data-unit-id="ally-0"]')!;
  const places = new Set<string>([me().style.left]);
  const mo = new MutationObserver(() => places.add(me().style.left));
  mo.observe(container, { attributes: true, subtree: true, attributeFilter: ["style"] });
  await rerender({
    battle: state(allies, enemies.map((e) => ({ ...e, hp: 70 })), [
      ...opening,
      { type: "skill-used", sourceId: "ally-0", targetIds: targets, skillId },
      ...targets.map((t) => ({ type: "damage", sourceId: "ally-0", targetId: t, hitIndex: 0, amount: 30, crit: false, remainingHp: 70 })),
      { type: "turn-start", unitId: "ally-0" },
    ]),
  });
  await settled(container);
  mo.disconnect();
  return places;
}

describe("a skill on a whole side is cast in place", () => {
  it("knows which skills are on a whole side - by the skill, a variant's too", () => {
    expect(isSideWide("memfis", "memfis.air-slash")).toBe(true);
    expect(isSideWide("mohan", "mohan.eclipse")).toBe(true);
    expect(isSideWide("lena", "lena.healing-light")).toBe(true);
    expect(isSideWide("memfis", "memfis.blade-strike")).toBe(false);
    expect(isSideWide("nightveil", "nightveil.eclipse"), "Dohan's own ids").toBe(true);
    expect(isSideWide("memfis", null)).toBe(false);
  });

  it("Memfis's air slash on the whole line: he never leaves his place", async () => {
    const places = await placesDuring("memfis.air-slash", ["enemy-0", "enemy-1"]);
    expect([...places], "one place, his own").toHaveLength(1);
  }, 40000);

  it("his blade strike on one: he walks up to it, as before", async () => {
    const places = await placesDuring("memfis.blade-strike", ["enemy-1"]);
    expect(places.size, "he moved").toBeGreaterThan(1);
  }, 40000);
});
