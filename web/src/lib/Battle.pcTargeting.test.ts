/**
 * The PC layout's order of a cast, over every skill of every hero in the
 * game's own registry (variants included), as the developer set it on
 * 2026-10-18: a one-target skill is picked first - its key, or a press on its
 * button - and then its target, a press on it or Tab and Space; an area spell,
 * a group buff and a self buff cast on their key or button, at once; with
 * nothing picked a press on an enemy is the basic attack. What may be aimed at
 * is the SERVER's rule, `validTargetsFor` (src/engine/manual.ts), asked on the
 * real battle the engine starts for that hero: every unit it accepts takes the
 * cast, every other unit takes nothing, and an instant cast lands on a unit
 * it accepts.
 */
import { render, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, afterEach } from "vitest";
import type { BattleState } from "./api";
import { resolveManual, validTargetsFor, type ManualAwaiting } from "../../../src/engine/manual";
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { buildHeroConfig } from "../../../src/game/heroes";
import { KNIGHT, ORC, OGRE } from "../../../src/fixtures/heroes";

vi.mock("./combat/BattleSpriteScene.svelte", async () => ({
  default: (await import("./combat/testStubs/HitBoxSceneStub.svelte")).default,
}));
const Battle = (await import("./Battle.svelte")).default;

const box = (left: number) => ({ left, top: 100, width: 60, height: 160, feet: 260, clip: "polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)" });
afterEach(() => { delete (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes; });

/** Every playable hero, its three spells unlocked, acting first beside a second ally against two enemies. */
const HEROES = Object.values(DEFAULT_CONFIG.heroes).filter((t) => !!t.class);
function fightFor(id: string): ManualAwaiting {
  const t = DEFAULT_CONFIG.heroes[id]!;
  const hero = buildHeroConfig(t, 10, 3, (s) => ({ ...s, spd: 999 }), DEFAULT_CONFIG.leveling);
  const out = resolveManual({ allies: [hero, KNIGHT], enemies: [ORC, OGRE], seed: `pc-targeting-${id}` }, []);
  if (out.status !== "awaiting") throw new Error(`${id}: the fight did not wait for a decision`);
  return out;
}

describe("the PC HUD: a one-target skill is picked, then aimed; the rest cast at once - always on a target the server accepts", () => {
  it("covers every target type the heroes have", () => {
    const types = new Set(HEROES.flatMap((t) => t.skills.map((s) => s.targetType)));
    expect([...types].sort()).toEqual(["all-allies", "all-enemies", "enemy-single", "self"]);
  });

  it.each(HEROES.map((t) => [t.id, t.name]))("%s (%s)", { timeout: 30000 }, async (id) => {
    const fight = fightFor(id);
    expect(fight.allies[0]!.id).toBe(fight.actorId);
    const units = [...fight.allies, ...fight.enemies];
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = Object.fromEntries(units.map((u, i) => [u.id, box(80 + 120 * i)]));
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, {
      props: { battle: fight as unknown as BattleState, pcHud: true, onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} },
    });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const hit = (uid: string) => container.querySelector(`.hit[data-hit-id="${uid}"]`)!;
    // a unit's own bar, or the boss bar standing in for the boss's
    const shaded = () => [...new Set([...container.querySelectorAll(".hpshade")].map((el) => el.closest<HTMLElement>(".fighter")?.dataset.unitId ?? el.closest<HTMLElement>(".bossbar")?.dataset.bossId))].sort();

    // the panel's order, which the keys follow: by cooldown, the basic attack first
    const panel = [...fight.actorSkills].sort((a, b) => a.cooldown - b.cooldown);
    expect(panel.map((sk) => sk.remaining)).toEqual([0, 0, 0]);
    // nothing picked: a press on an enemy is the basic attack - the panel's first skill - and on an ally nothing
    const basic = fight.availableSkills.find((sk) => sk.id === panel[0]!.id)!;
    for (const u of units) {
      calls.length = 0;
      await fireEvent.click(hit(u.id));
      if (u.side === "enemy") {
        expect(calls).toEqual([[basic.id, u.id]]);
        expect(validTargetsFor(fight, basic)).toContain(u.id);
      } else expect(calls).toEqual([]);
    }

    for (const [i, shown] of panel.entries()) {
      const skill = fight.availableSkills.find((sk) => sk.id === shown.id)!;
      const valid = validTargetsFor(fight, skill);
      const key = String(i + 1);
      const button = () => container.querySelector<HTMLElement>(`.pcb .sk[aria-label="${skill.name}"]`);

      if (skill.targetType !== "enemy-single" && skill.targetType !== "ally-single") {
        // an area spell, a group buff, a self buff: its key casts it at once, on a unit the server accepts, and picks nothing
        calls.length = 0;
        await fireEvent.keyDown(window, { key });
        expect(calls).toHaveLength(1);
        expect(calls[0]![0]).toBe(skill.id);
        expect(valid).toContain(calls[0]![1]);
        expect(button()?.classList.contains("sel")).toBe(false);
        // and so does a press on its button
        await fireEvent.click(button()!);
        expect(calls).toHaveLength(2);
        expect(calls[1]![0]).toBe(skill.id);
        expect(valid).toContain(calls[1]![1]);
        expect(container.querySelector(".pcb .sk.sel")).toBeNull();
        continue;
      }

      // a one-target skill: the key picks it and casts nothing
      calls.length = 0;
      await fireEvent.keyDown(window, { key });
      await waitFor(() => expect(button()?.classList.contains("sel")).toBe(true));
      expect(calls).toEqual([]);

      // a unit the server would refuse takes nothing: no cast, no shadow
      for (const u of units.filter((u) => !valid.includes(u.id))) {
        await fireEvent.pointerEnter(hit(u.id));
        expect(shaded()).toEqual([]);
        await fireEvent.click(hit(u.id));
        await fireEvent.keyDown(window, { key: " " });
        await fireEvent.pointerLeave(hit(u.id));
      }
      expect(calls).toEqual([]);

      // the shadow over each unit it would take: every unit the server's preview says the cast hits, nothing for a heal or a buff
      for (const uid of valid) {
        await fireEvent.pointerEnter(hit(uid));
        const hits = Object.keys(fight.damagePreview[skill.id]?.[uid] ?? {}).sort();
        await waitFor(() => expect(shaded()).toEqual(hits));
        await fireEvent.pointerLeave(hit(uid));
      }

      // a press on every unit the server accepts casts there - the skill picked again each time
      for (const uid of valid) {
        if (!button()?.classList.contains("sel")) await fireEvent.keyDown(window, { key });
        await fireEvent.click(hit(uid));
        expect(calls.pop()).toEqual([skill.id, uid]);
      }
      expect(button()?.classList.contains("sel")).toBe(false);

      // Tab and Space: one of the accepted units, and Tab cycles through them all
      await fireEvent.keyDown(window, { key });
      const tabbed = new Set<string>();
      for (let n = 0; n < valid.length; n++) {
        await fireEvent.keyDown(window, { key: "Tab" });
        const name = container.querySelector(".pcb .tgt")?.textContent;
        tabbed.add(units.find((u) => u.name === name && valid.includes(u.id))?.id ?? `not accepted: ${name}`);
      }
      expect([...tabbed].sort()).toEqual([...valid].sort());
      await fireEvent.keyDown(window, { key: " " });
      expect(calls).toHaveLength(1);
      expect(calls[0]![0]).toBe(skill.id);
      expect(valid).toContain(calls[0]![1]);
    }
  });
});
