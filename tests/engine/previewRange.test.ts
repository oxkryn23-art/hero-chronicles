/**
 * The PC battle's HP-bar shadow and its combat log, held on the server side:
 *
 *   - the damage range (src/engine/preview.ts damagePreview) brackets the
 *     damage every real cast then lands, over many seeds, real kits (multi-hit,
 *     crit splits, area spells, elements) and the effects in play - crits
 *     included, and both ends reached;
 *   - the range never depends on the seed: it never touches the RNG, so it
 *     can never narrow to the roll the seed will produce;
 *   - the skill names (usedSkillNames) name exactly the casts already in the
 *     log, enemies' included, over real kits and many turns, and nothing still
 *     to come.
 *
 * Every number is held to the battle the engine then plays, never to a copy of
 * the formula.
 */
import { describe, it, expect } from "vitest";
import { resolveManual } from "../../src/engine/manual";
import { damagePreview } from "../../src/engine/preview";
import { Rng } from "../../src/engine/rng";
import { initState } from "../../src/engine/state";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { buildHeroConfig } from "../../src/game/heroes";
import type { HeroTemplate } from "../../src/game/types";
import type { Action, BattleInput } from "../../src/types/io";
import type { HeroConfig } from "../../src/types/entities";
import type { BattleEvent } from "../../src/types/events";

const TEMPLATES = Object.values(DEFAULT_CONFIG.heroes) as HeroTemplate[];
const PLAYABLE = TEMPLATES.filter((t) => t.class);
const MONSTERS = TEMPLATES.filter((t) => !t.class);
const hero = (t: HeroTemplate, level: number): HeroConfig => buildHeroConfig(t, level, 3, undefined, DEFAULT_CONFIG.leveling);

/** Teams of three over the whole registry: every playable hero against every monster, in turn. */
function matchups(level: number, enemyLevel: number): Array<Pick<BattleInput, "allies" | "enemies">> {
  const out: Array<Pick<BattleInput, "allies" | "enemies">> = [];
  const n = Math.max(Math.ceil(PLAYABLE.length / 3), Math.ceil(MONSTERS.length / 3));
  for (let i = 0; i < n; i++) {
    const pick = (list: HeroTemplate[], lvl: number) =>
      [0, 1, 2].map((k) => hero(list[(i * 3 + k) % list.length]!, lvl));
    out.push({ allies: pick(PLAYABLE, level), enemies: pick(MONSTERS, enemyLevel) });
  }
  return out;
}

type Awaiting = Extract<ReturnType<typeof resolveManual>, { status: "awaiting" }>;
const logOf = (o: ReturnType<typeof resolveManual>) => (o.status === "awaiting" ? o.log : o.result.log);

/** The events of the cast that the decision just made started: its skill-used up to the next turn or cast. */
function castEvents(log: readonly BattleEvent[], from: number, sourceId: string): BattleEvent[] {
  const rest = log.slice(from);
  const used = rest.findIndex((e) => e.type === "skill-used" && e.sourceId === sourceId);
  if (used < 0) return [];
  const end = rest.findIndex((e, i) => i > used && (e.type === "skill-used" || e.type === "turn-start" || e.type === "wave-start"));
  return rest.slice(used, end < 0 ? undefined : end);
}

describe("the damage range on the HP bar", () => {
  it("brackets the damage every real cast lands - crits included, both ends reached - over many seeds", () => {
    let checked = 0;
    let crits = 0;
    let plain = 0;
    let underEffects = 0;
    let multiHit = 0;
    let area = 0;
    for (const [m, teams] of matchups(20, 12).entries()) {
      for (let seed = 0; seed < 4; seed++) {
        const input: BattleInput = { ...teams, seed: `range-${m}-${seed}` };
        let actions: Action[] = [];
        let out = resolveManual(input, actions);
        for (let step = 0; step < 30 && out.status === "awaiting"; step++) {
          const now: Awaiting = out;
          // a damaging skill (rotated), aimed at a living enemy (rotated)
          const damaging = now.availableSkills.filter((s) => now.damagePreview[s.id]);
          const skill = damaging.length ? damaging[step % damaging.length]! : now.availableSkills[0]!;
          const living = now.enemies.filter((u) => u.alive);
          const aim = living[(step + seed) % living.length]!;
          const hits = now.damagePreview[skill.id]?.[aim.id];
          const before = now.log.length;
          actions = [...actions, { skillId: skill.id, targetId: aim.id }];
          out = resolveManual(input, actions);
          if (!hits) continue;
          const cast = castEvents(logOf(out), before, now.actorId);
          const damage = cast.filter((e): e is Extract<BattleEvent, { type: "damage" }> => e.type === "damage");
          // the estimate names exactly the units the cast hits
          expect(Object.keys(hits).sort()).toEqual([...new Set(damage.map((d) => d.targetId))].sort());
          for (const [id, est] of Object.entries(hits)) {
            const mine = damage.filter((d) => d.targetId === id);
            const unit = now.enemies.find((u) => u.id === id)!;
            const sum = mine.reduce((s, d) => s + d.amount, 0);
            const crit = mine[0]!.crit;
            expect(est.min).toBeLessThanOrEqual(sum);
            expect(sum).toBeLessThanOrEqual(est.max);
            // and it is the end the roll picked, exactly
            expect(sum).toBe(crit ? est.max : est.min);
            // what the bar loses lies inside the shadow: never more than the HP there is
            const taken = unit.hp - mine[mine.length - 1]!.remainingHp;
            expect(taken).toBeGreaterThanOrEqual(Math.min(unit.hp, est.min));
            expect(taken).toBeLessThanOrEqual(Math.min(unit.hp, est.max));
            expect(est.kills).toBe(est.min >= unit.hp);
            checked++;
            if (crit) crits++;
            else plain++;
            if (unit.effects.length || now.allies.find((u) => u.id === now.actorId)!.effects.length) underEffects++;
            if (mine.length > 1) multiHit++;
            if (Object.keys(hits).length > 1) area++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    // both ends of the range came up, and the kits' shapes were all there
    expect(crits).toBeGreaterThan(50);
    expect(plain).toBeGreaterThan(50);
    expect(underEffects).toBeGreaterThan(50);
    expect(multiHit).toBeGreaterThan(50);
    expect(area).toBeGreaterThan(50);
  }, 30_000);

  it("is one number when the roll cannot go both ways: critRate 0 never crits, 100 always does", () => {
    const [teams] = matchups(20, 12);
    const withRate = (rate: number): BattleInput => ({
      allies: teams!.allies.map((a) => ({ ...a, stats: { ...a.stats, critRate: rate, spd: a.stats.spd + 200 } })),
      enemies: teams!.enemies,
      seed: `rate-${rate}`,
    });
    for (const rate of [0, 100]) {
      const input = withRate(rate);
      const out = resolveManual(input, []);
      if (out.status !== "awaiting") throw new Error("not awaiting");
      const skill = out.availableSkills.find((s) => out.damagePreview[s.id])!;
      const aim = out.enemies[0]!;
      const est = out.damagePreview[skill.id]![aim.id]![aim.id]!;
      expect(est.min).toBe(est.max);
      const next = resolveManual(input, [{ skillId: skill.id, targetId: aim.id }]);
      const hits = castEvents(logOf(next), out.log.length, out.actorId).filter((e) => e.type === "damage" && e.targetId === aim.id) as Array<{ amount: number; crit: boolean }>;
      expect(hits.every((h) => h.crit === (rate === 100))).toBe(true);
      expect(hits.reduce((s, h) => s + h.amount, 0)).toBe(est.min);
    }
  });
});

describe("the range never depends on the seed", () => {
  it("never touches the RNG: an RNG that throws on any use changes nothing", () => {
    for (const teams of matchups(20, 12)) {
      const state = initState(teams.allies, teams.enemies, new Rng("any"), 150);
      const caster = state.units.find((u) => u.side === "ally")!;
      const honest = damagePreview(state, caster, caster.skills);
      const poisoned = new Proxy(state.rng, { get: () => { throw new Error("the preview read the RNG"); } });
      const blind = damagePreview({ ...state, rng: poisoned as Rng }, caster, caster.skills);
      expect(blind).toEqual(honest);
      expect(Object.keys(blind).length).toBeGreaterThan(0);
    }
  });

  it("hands out the same range on every seed while the cast it describes crits on some and not on others", () => {
    // the heroes far faster than the monsters: the first decision comes before anything is rolled
    const [teams] = matchups(30, 1);
    const allies = teams!.allies.map((a) => ({ ...a, stats: { ...a.stats, spd: a.stats.spd + 500 } }));
    const previews = new Set<string>();
    const sums = new Set<number>();
    for (let seed = 0; seed < 120; seed++) {
      const input: BattleInput = { allies, enemies: teams!.enemies, seed: `leak-${seed}` };
      const out = resolveManual(input, []);
      if (out.status !== "awaiting") throw new Error("not awaiting");
      previews.add(JSON.stringify(out.damagePreview));
      const skill = out.availableSkills.find((s) => out.damagePreview[s.id])!;
      const aim = out.enemies[0]!;
      const next = resolveManual(input, [{ skillId: skill.id, targetId: aim.id }]);
      const hits = castEvents(logOf(next), out.log.length, out.actorId).filter((e) => e.type === "damage" && e.targetId === aim.id) as Array<{ amount: number }>;
      sums.add(hits.reduce((s, h) => s + h.amount, 0));
    }
    expect(previews.size).toBe(1);
    // the seeds did differ in what they then rolled
    expect(sums.size).toBe(2);
  });
});

describe("the skill names for the combat log", () => {
  it("name every cast already in the log, enemies' too, from the caster's own kit - and nothing else", () => {
    const byName = new Map(TEMPLATES.map((t) => [t.name, t]));
    let enemyNamed = 0;
    let arrivedLater = 0;
    for (const [m, teams] of matchups(10, 10).entries()) {
      const input: BattleInput = { ...teams, seed: `names-${m}` };
      let actions: Action[] = [];
      let out = resolveManual(input, actions);
      for (let step = 0; step < 25 && out.status === "awaiting"; step++) {
        const now: Awaiting = out;
        const units = [...now.allies, ...now.enemies];
        const cast = now.log.filter((e): e is Extract<BattleEvent, { type: "skill-used" }> => e.type === "skill-used");
        // exactly the casts in the log: one key per cast skill, none more
        expect(Object.keys(now.skillNames).sort()).toEqual([...new Set(cast.map((e) => e.skillId))].sort());
        for (const e of cast) {
          const caster = units.find((u) => u.id === e.sourceId)!;
          const kitName = byName.get(caster.name)!.skills.find((s) => s.id === e.skillId)!.name;
          expect(now.skillNames[e.skillId]).toBe(kitName);
          if (caster.side === "enemy") enemyNamed++;
        }
        const target = now.enemies.find((u) => u.alive)!;
        actions = [...actions, { skillId: now.availableSkills[0]!.id, targetId: target.id }];
        out = resolveManual(input, actions);
        if (out.status !== "awaiting") break;
        // a skill first cast after this decision was not named before it
        for (const id of Object.keys(out.skillNames)) {
          if (!(id in now.skillNames)) {
            arrivedLater++;
            const first = out.log.findIndex((e) => e.type === "skill-used" && e.skillId === id);
            expect(first).toBeGreaterThanOrEqual(now.log.length);
          }
        }
      }
    }
    expect(enemyNamed).toBeGreaterThan(20);
    expect(arrivedLater).toBeGreaterThan(5);
  });
});
