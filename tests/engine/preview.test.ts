/**
 * The PC battle HUD's predictions (src/engine/preview.ts), held to what the
 * battle then actually does - never to a copy of the rules: the projected turn
 * order against the turns the engine plays, and the damage estimate against
 * the damage the cast lands.
 */
import { describe, it, expect } from "vitest";
import { resolveManual } from "../../src/engine/manual";
import { KNIGHT, CLERIC, ROGUE, ORC, OGRE, GOBLIN } from "../../src/fixtures/heroes";
import type { Action, BattleInput } from "../../src/types/io";
import type { BattleEvent } from "../../src/types/events";

const INPUT: BattleInput = { allies: [KNIGHT, CLERIC, ROGUE], enemies: [ORC, OGRE, GOBLIN], seed: "preview-seed" };

/** Play on, always the first skill on the first living enemy, until the battle ends or `turns` decisions. */
function play(input: BattleInput, turns: number) {
  let actions: Action[] = [];
  let out = resolveManual(input, actions);
  for (let i = 0; i < turns && out.status === "awaiting"; i++) {
    const target = out.enemies.find((u) => u.alive)!;
    actions = [...actions, { skillId: out.availableSkills[0]!.id, targetId: target.id }];
    out = resolveManual(input, actions);
  }
  return out;
}

const disturbs = (e: BattleEvent) =>
  e.type === "unit-defeated" || e.type === "wave-start" || e.type === "unit-revived" || e.type === "turn-skipped"
  || ((e.type === "effect-applied" || e.type === "effect-expired") && /^spd/.test(String((e as { effect?: string }).effect)));

describe("the projected turn order", () => {
  it("starts with the engine's own next actor", () => {
    const out = resolveManual(INPUT, []);
    if (out.status !== "awaiting") throw new Error("not awaiting");
    expect(out.turnOrder.length).toBeGreaterThan(3);
    expect(out.turnOrder[0]).toBe(out.nextActorId);
  });

  it("is the order the engine then plays, until something changes a speed or a roster", () => {
    const first = resolveManual(INPUT, []);
    if (first.status !== "awaiting") throw new Error("not awaiting");
    const later = play(INPUT, 40);
    const log = later.status === "awaiting" ? later.log : later.result.log;
    const actual: string[] = [];
    for (const e of log.slice(first.log.length)) {
      if (disturbs(e)) break;
      if (e.type === "turn-start") actual.push(e.unitId);
    }
    const n = Math.min(actual.length, first.turnOrder.length);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(first.turnOrder.slice(0, n)).toEqual(actual.slice(0, n));
  });

  it("leaves the battle as it was: the same state with or without asking", () => {
    const a = resolveManual(INPUT, []);
    const b = resolveManual(INPUT, []);
    expect(a).toEqual(b);
    if (a.status !== "awaiting") throw new Error("not awaiting");
    // the gauges handed out are the engine's, not the projection's copies
    expect(a.allies.map((u) => u.atb)).toEqual(b.status === "awaiting" ? b.allies.map((u) => u.atb) : []);
  });
});

describe("the damage estimate", () => {
  it.each([
    ["the plain battle", INPUT],
    // sudden death from the 2nd unit-turn (suddenDeath.ts): every cast after it lands harder each turn
    ["under sudden death", { ...INPUT, suddenDeath: { afterTurns: 1, damageStepPct: 10, healPct: 50 } }],
  ] as [string, BattleInput][])("is the damage the cast then lands: the no-crit sum, or the crit sum - %s", (_name, INPUT) => {
    let checked = 0;
    let actions: Action[] = [];
    let out = resolveManual(INPUT, actions);
    for (let step = 0; step < 30 && out.status === "awaiting"; step++) {
      const skill = out.availableSkills.find((s) => out.status === "awaiting" && out.damagePreview[s.id]) ?? out.availableSkills[0]!;
      const target = out.enemies.find((u) => u.alive)!;
      const est = out.damagePreview[skill.id]?.[target.id];
      const before = out.log.length;
      actions = [...actions, { skillId: skill.id, targetId: target.id }];
      out = resolveManual(INPUT, actions);
      const log = out.status === "awaiting" ? out.log : out.result.log;
      if (!est) continue;
      // the cast is the first skill-used after the decision; its damage events follow it
      const cast = log.slice(before);
      const used = cast.findIndex((e) => e.type === "skill-used");
      const next = cast.findIndex((e, i) => i > used && (e.type === "skill-used" || e.type === "turn-start"));
      const hits = cast.slice(used, next < 0 ? undefined : next).filter((e) => e.type === "damage" && !(e as { overkill?: true }).overkill);
      for (const [id, e] of Object.entries(est)) {
        const mine = hits.filter((h) => h.type === "damage" && h.targetId === id) as Array<{ amount: number; crit: boolean }>;
        if (!mine.length || mine.some((h) => (h as { amount: number }).amount <= 0)) continue;
        const sum = mine.reduce((s, h) => s + h.amount, 0);
        // a kill can cut the last hit's number short; compare only casts that did not kill
        const killed = cast.some((ev) => ev.type === "unit-defeated" && (ev as { unitId?: string }).unitId === id);
        if (killed) continue;
        expect(sum).toBe(mine[0]!.crit ? e.max : e.min);
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(3);
  });

  it("knows a killing blow, and leaves out what does no damage", () => {
    const out = resolveManual(INPUT, []);
    if (out.status !== "awaiting") throw new Error("not awaiting");
    for (const [skillId, byAim] of Object.entries(out.damagePreview)) {
      const skill = out.availableSkills.find((s) => s.id === skillId)!;
      expect(skill.damageMultiplier ?? 0).toBeGreaterThan(0);
      for (const hits of Object.values(byAim)) {
        for (const [id, e] of Object.entries(hits)) {
          const unit = out.enemies.find((u) => u.id === id)!;
          expect(e.max).toBeGreaterThanOrEqual(e.min);
          expect(e.kills).toBe(e.min >= unit.hp);
        }
      }
    }
  });
});

describe("the names of used skills", () => {
  it("names every skill the log has used, by its caster's own skill, and none not yet cast", () => {
    const out = play(INPUT, 6);
    if (out.status !== "awaiting") throw new Error("finished too early");
    const used = new Set(out.log.filter((e) => e.type === "skill-used").map((e) => (e as { skillId: string }).skillId));
    expect(new Set(Object.keys(out.skillNames))).toEqual(used);
    const all = [...INPUT.allies, ...INPUT.enemies].flatMap((h) => h.skills);
    for (const [id, name] of Object.entries(out.skillNames)) expect(all.find((s) => s.id === id)?.name).toBe(name);
    // an enemy spell nobody has cast is not handed out
    const enemySkills = INPUT.enemies.flatMap((h) => h.skills.map((s) => s.id));
    expect(enemySkills.some((id) => !used.has(id) && id in out.skillNames)).toBe(false);
  });
});

void GOBLIN;
