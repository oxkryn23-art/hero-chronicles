/**
 * Sprite Lab's Try Spells sandbox (trySpells.ts): a cast is a real engine turn
 * for the fighter and target the developer picked, and the page gets the
 * engine's own log in the shape the server sends.
 */
import { heroesMatching, heroLabel } from "./trySpells";
import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG } from "../../../src/game/config";
import type { SceneReader } from "../../../src/game/scene-dungeon";
import { buildEnemyTeam } from "../../../src/game/heroes";
import {
  NO_SCENES, cast, createSandbox, defaultTarget, hasCritTake, fightAt, locationsOf, regionList, revive, setImmortal, targetsFor, unitOf, viewOf, wavesOf,
  type Sandbox,
} from "./trySpells";

// Nelychbo's third row, "East", runs nelychbo-2
const sandbox = (over: Partial<Parameters<typeof createSandbox>[0]> = {}, scenes: SceneReader = NO_SCENES): Sandbox =>
  createSandbox({ island: "nightfallen", location: 3, wave: 0, team: ["mesna", "lena", "flena", "feekin"], level: 20, seed: "try-1", ...over }, scenes);
/** The wave's own enemies - not the earlier waves' fallen it carries (Sandbox.fallenIds). */
const names = (sb: Sandbox) => viewOf(sb, null).enemies.filter((u) => !sb.fallenIds.has(u.id)).map((u) => u.name);
const heroName = (id: string) => DEFAULT_CONFIG.heroes[id]!.name;
const after = (sb: Sandbox, from: number) => sb.state.log.slice(from);

describe("the sandbox's fight", () => {
  it("is the dungeon's own wave against the picked team, with a battle-start to replay from", () => {
    const sb = sandbox();
    const view = viewOf(sb, "ally-0");
    expect(view.allies.map((u) => u.name)).toEqual(["Mesna", "Lena", "Flena", "Feekin"]);
    expect(view.enemies.map((u) => u.name)).toEqual(DEFAULT_CONFIG.dungeons["nelychbo-2"]!.enemies.map((e) => heroName(e.heroId)));
    expect(view.log[0]!.type).toBe("battle-start");
    expect(view.status).toBe("awaiting");
  });

  it("knows a location's waves, the last of them the boss wave - Lord's Grave's is the lich (the boss since 2026-10-09)", () => {
    const w = wavesOf(fightAt("nightfallen", 8, NO_SCENES));
    expect(w.length).toBe(3);
    expect(w.at(-1)!.boss).toBe(true);
    expect(w.at(-1)!.enemies.map((e) => e.heroId)).toEqual(["lich"]);
    const boss = sandbox({ location: 8, wave: 2 });
    expect(viewOf(boss, null).lastWave, "shown as the battle shows its boss wave").toBe(true);
    expect(boss.fight.id).toBe("nelychbo-boss");
  });

  it("takes an elemental variant into the team", () => {
    expect(viewOf(sandbox({ team: ["nightveil", "fanca", "mesna", "lena"] }), null).allies.map((u) => u.name).slice(0, 2))
      .toEqual([DEFAULT_CONFIG.heroes.nightveil!.name, DEFAULT_CONFIG.heroes.fanca!.name]);
  });
});

describe("a cast", () => {
  it("is the picked fighter's turn, with the picked spell, on the picked target", () => {
    const sb = sandbox();
    const n = sb.state.log.length;
    expect(cast(sb, "ally-0", "mesna.axe-swing", "enemy-1")).toBe(true);
    const evs = after(sb, n);
    expect(evs[0]).toMatchObject({ type: "turn-start", unitId: "ally-0" });
    expect(evs.find((e) => e.type === "skill-used")).toMatchObject({ sourceId: "ally-0", skillId: "mesna.axe-swing", targetIds: ["enemy-1"] });
    expect(evs.filter((e) => e.type === "damage").every((e) => (e as { targetId: string }).targetId === "enemy-1")).toBe(true);
    expect(unitOf(sb, "enemy-1")!.hp).toBeLessThan(unitOf(sb, "enemy-1")!.maxHp);
  });

  it("a monster can be the caster too, on the team", () => {
    const sb = sandbox();
    const n = sb.state.log.length;
    const skill = unitOf(sb, "enemy-0")!.skills[0]!.id;
    expect(cast(sb, "enemy-0", skill, "ally-2")).toBe(true);
    expect(after(sb, n).find((e) => e.type === "skill-used")).toMatchObject({ sourceId: "enemy-0", targetIds: ["ally-2"] });
  });

  // round 6, the developer: the TEAM offers all three spells whatever its level; since 2026-10-09 the
  // location's monsters have the spells the battle gives them at their level (realLocation.test.ts)
  it("the team has all its template's spells at level 1; the monsters of 1-1 only what their level unlocks, as in the battle", () => {
    const monsters = ["skeleton", "gargoyle", "witch", "zombie", "deathknight", "gravedigger"];
    const team = ["zombie", "gravedigger", "lena", "deathknight"];
    const low = sandbox({ location: 1, level: 1, team });
    const spellsOf = (id: string) => unitOf(low, id)!.skills.map((s) => s.id);
    expect(low.waveDef.enemies.every((e) => e.level < 5), "1-1's monsters are below the second spell's level").toBe(true);
    for (const u of low.state.units) {
      if (u.side === "ally") {
        const heroId = team[Number(u.id.split("-")[1])]!;
        expect(spellsOf(u.id), `${u.id} (${heroId})`).toEqual(DEFAULT_CONFIG.heroes[heroId]!.skills.map((s) => s.id));
      } else {
        const e = low.waveDef.enemies[Number(u.id.split("-")[1])]!;
        expect(spellsOf(u.id), `${u.id} (${e.heroId})`).toEqual(buildEnemyTeam([e], DEFAULT_CONFIG)[0]!.skills.map((s) => s.id));
        expect(spellsOf(u.id).length, "a level 2 monster has its first spell only").toBe(1);
      }
    }
    // all six monsters on the team: every spell
    for (const m of monsters) {
      const sb = sandbox({ level: 1, team: [m, "lena", "flena", "feekin"] });
      expect(unitOf(sb, "ally-0")!.skills.map((s) => s.id), m).toEqual(DEFAULT_CONFIG.heroes[m]!.skills.map((s) => s.id));
    }
  });

  it("a heal aims at the caster's own side, an attack at the other; an AoE takes the whole side", () => {
    const sb = sandbox();
    expect(targetsFor(sb, "ally-1", "lena.healing-light")).toMatchObject({ mode: "side", ids: ["ally-0", "ally-1", "ally-2", "ally-3"] });
    expect(targetsFor(sb, "ally-0", "mesna.axe-swing").ids.every((id) => id.startsWith("enemy"))).toBe(true);
    expect(cast(sb, "ally-0", "mesna.axe-swing", "ally-1"), "an attack cannot be aimed at a friend").toBe(false);
    const n = sb.state.log.length;
    expect(cast(sb, "ally-2", "flena.split-arrow", "enemy-0")).toBe(true);
    const hit = new Set(after(sb, n).filter((e) => e.type === "damage").map((e) => (e as { targetId: string }).targetId));
    expect([...hit].sort()).toEqual(targetsFor(sb, "ally-2", "flena.split-arrow").ids.sort());
  });

  it("with no target picked, takes the weakest it can reach", () => {
    const sb = sandbox();
    cast(sb, "ally-0", "mesna.axe-swing", "enemy-1");
    expect(defaultTarget(sb, "ally-0", "mesna.axe-swing")).toBe("enemy-1");
    const n = sb.state.log.length;
    expect(cast(sb, "ally-0", "mesna.axe-swing", null)).toBe(true);
    expect(after(sb, n).find((e) => e.type === "skill-used")).toMatchObject({ targetIds: ["enemy-1"] });
  });

  it("any spell, again and again - the bench clears the caster's cooldowns", () => {
    const sb = sandbox();
    const big = unitOf(sb, "ally-0")!.skills[2]!.id; // Mesna 3 has a cooldown
    for (let i = 0; i < 2; i++) {
      const n = sb.state.log.length;
      cast(sb, "ally-0", big, "enemy-0");
      expect(after(sb, n).find((e) => e.type === "skill-used")).toMatchObject({ skillId: big });
    }
  });

  it("a stunned caster still casts", () => {
    const sb = sandbox();
    unitOf(sb, "ally-0")!.effects.push({ type: "stun", turnsLeft: 2, sourceId: "enemy-0" } as never);
    const n = sb.state.log.length;
    cast(sb, "ally-0", "mesna.axe-swing", "enemy-0");
    expect(after(sb, n).some((e) => e.type === "turn-skipped")).toBe(false);
    expect(after(sb, n).some((e) => e.type === "skill-used")).toBe(true);
  });

  it("the page gets the whole log so far, with the picked fighter as the actor", () => {
    const sb = sandbox();
    cast(sb, "ally-0", "mesna.axe-swing", "enemy-0");
    const v = viewOf(sb, "ally-1");
    expect(v.log).toEqual(sb.state.log);
    expect(v.actorId).toBe("ally-1");
    expect(v.availableSkills.map((s) => s.id)).toEqual(unitOf(sb, "ally-1")!.skills.map((s) => s.id));
  });
});

// 2026-10-06: the place is picked as the world map picks it. Picking "1-1"
// used to mean picking nelychbo-1, and the fight was nelychbo-1's first wave -
// not the four half-HP monsters 1-1 really fields.
// 2026-10-08, the developer: "buttons for a forced crit, so I can try the crit at once"
describe("a forced crit", () => {
  const hits = (sb: Sandbox, from: number) => after(sb, from).filter((e) => e.type === "damage") as { crit: boolean; amount: number }[];

  it("crits through the engine: the crit's own hits (Mesna 1: one hit, two on a crit), every one a crit", () => {
    // a seed whose own roll does not crit, so the crit can only be the forced one
    let seed = 0, plain: Sandbox;
    for (;; seed++) {
      plain = sandbox({ seed: `crit-${seed}` });
      const n = plain.state.log.length;
      cast(plain, "ally-0", "mesna.axe-swing", "enemy-1");
      if (!hits(plain, n).some((h) => h.crit)) break;
    }
    expect(hits(plain, 1)).toHaveLength(1);
    const forced = sandbox({ seed: `crit-${seed}` });
    const n = forced.state.log.length;
    expect(cast(forced, "ally-0", "mesna.axe-swing", "enemy-1", { crit: true })).toBe(true);
    const got = hits(forced, n);
    expect(got.map((h) => h.crit)).toEqual([true, true]);
  });

  it("draws no dice: the fight's next cast rolls as it would have", () => {
    const a = sandbox({ seed: "dice" }), b = sandbox({ seed: "dice" });
    cast(a, "ally-0", "mesna.axe-swing", "enemy-1");
    cast(b, "ally-0", "mesna.axe-swing", "enemy-1", { crit: true });
    const na = a.state.log.length, nb = b.state.log.length;
    cast(a, "ally-3", "feekin.iron-fist", "enemy-2");
    cast(b, "ally-3", "feekin.iron-fist", "enemy-2");
    expect(hits(b, nb).map((h) => h.crit)).toEqual(hits(a, na).map((h) => h.crit));
  });

  it("is offered for the spells with a crit take: Mesna 1 and 3, Mohan 1, Feekin 1 and 3 - and a variant's as its base's", () => {
    const takes = (char: string) => DEFAULT_CONFIG.heroes[char]!.skills.map((s) => hasCritTake(char, s.id));
    expect(takes("mesna")).toEqual([true, false, true]);
    expect(takes("mohan")).toEqual([true, false, false]);
    expect(takes("feekin")).toEqual([true, false, true]);
    expect(takes("lena")).toEqual([false, false, false]);
    expect(takes("embersna")).toEqual([true, false, true]);
  });
});

describe("the place, as the world map has it", () => {
  it("is a region and its locations - Nelychbo's eight rows, each with the dungeon it runs", () => {
    expect(regionList().map((r) => r.name)).toContain("Nelychbo");
    expect(locationsOf("nightfallen").map((l) => `${l.name}:${l.dungeonId}`)).toEqual([
      "Outskirts:nelychbo-1", "South:nelychbo-1", "East:nelychbo-2", "Paths:nelychbo-2", "Left Wing:nelychbo-2",
      "Right Wing:nelychbo-2", "Square:nelychbo-2", "Lord's Grave:nelychbo-boss",
    ]);
  });

  it("1-1 fields its own fight - two grave diggers and two witches at a quarter of the HP - not nelychbo-1's first wave", () => {
    const outskirts = sandbox({ location: 1 });
    expect(names(outskirts)).toEqual(["Grave Digger", "Witch", "Witch", "Grave Digger"]);
    expect(names(outskirts)).not.toEqual(DEFAULT_CONFIG.dungeons["nelychbo-1"]!.enemies.map((e) => heroName(e.heroId)));
    expect(outskirts.fight.hpScale, "1-1's own fight is at a quarter of the HP").toBe(0.25);
    expect(sandbox({ location: 2 }).fight.hpScale, "South, the same dungeon, is not: its own row's").toBe(DEFAULT_CONFIG.dungeons["nelychbo-1"]!.rows![2]!.hpScale);
    expect(sandbox({ location: 2 }).fight.hpScale).not.toBe(0.25);
  });

  it("a wave the location's published scene covers fields the scene's monsters, as the server does", () => {
    const published: SceneReader = { get: (key) => (key === "nelychbo-3-1" ? { enemies: [{ id: "zombie", slot: 0 }, { id: "zombie", slot: 1 }] } : undefined) };
    expect(names(sandbox({ location: 3 }, published))).toEqual(["Zombie", "Zombie"]);
    expect(names(sandbox({ location: 3, wave: 1 }, published)), "a wave it does not cover is the dungeon's own")
      .toEqual(DEFAULT_CONFIG.dungeons["nelychbo-2"]!.stages![0]!.map((e) => heroName(e.heroId)));
    expect(names(sandbox({ location: 4 }, published)), "another location's scene is not this one's")
      .toEqual(DEFAULT_CONFIG.dungeons["nelychbo-2"]!.enemies.map((e) => heroName(e.heroId)));
  });

  it("a later wave opens as the engine opens it: the team at the battle's start, the wave's enemies at its own", () => {
    const sb = sandbox({ location: 8, wave: 2 });
    const [start, wave] = sb.state.log as { type: string; wave?: number; units?: { side: string; name: string }[] }[];
    expect(start!.type).toBe("battle-start");
    expect(start!.units!.every((u) => u.side === "ally")).toBe(true);
    expect(wave).toMatchObject({ type: "wave-start", wave: 3 });
    expect(wave!.units!.map((u) => u.name)).toEqual(["Lich"]);
    expect(viewOf(sb, null).wave).toBe(3);
  });

  it("a later wave carries the earlier waves' enemies dead, as the engine has them by then - and the lich's raising leaves them down", () => {
    const sb = sandbox({ location: 8, wave: 2 });
    const fallen = sb.state.units.filter((u) => sb.fallenIds.has(u.id));
    const earlier = wavesOf(fightAt("nightfallen", 8, NO_SCENES)).slice(0, 2).flatMap((w) => w.enemies.map((e) => heroName(e.heroId)));
    expect(fallen.map((u) => u.name)).toEqual(earlier);
    expect(fallen.every((u) => !u.alive && u.hp === 0)).toBe(true);
    const lich = sb.state.units.find((u) => u.name === "Lich")!;
    const n = sb.state.log.length;
    // alone in his wave he has nobody to raise (ENGINE_VERSION 15): the bench refuses the cast, as the engine does
    expect(cast(sb, lich.id, "lich.raise-the-fallen", lich.id)).toBe(false);
    expect(after(sb, n)).toEqual([]);
    expect(fallen.every((u) => !u.alive)).toBe(true);
    // the bench's Revive leaves the earlier waves' fallen down
    revive(sb);
    expect(fallen.every((u) => !u.alive)).toBe(true);
  });
});

// 2026-10-06: two bench switches, so a spell can be tried again and again.
describe("Immortal and Revive", () => {
  /** Hit `id` with Mesna's heavy cleave until something stops it, at most `n` times; the damage numbers dealt. */
  const pound = (sb: Sandbox, id: string, n = 12) => {
    const dealt: number[] = [];
    for (let i = 0; i < n && unitOf(sb, id)!.alive; i++) {
      const from = sb.state.log.length;
      cast(sb, "ally-0", "mesna.rending-cleave", id);
      dealt.push(...sb.state.log.slice(from).filter((e) => e.type === "damage" && (e as { targetId: string }).targetId === id).map((e) => (e as { amount: number }).amount));
    }
    return dealt;
  };

  it("Immortal: the blows keep coming with their numbers, the HP stops at 1, nobody dies", () => {
    const sb = sandbox({ location: 1 }); // 1-1, half-HP monsters
    setImmortal(sb, true);
    const dealt = pound(sb, "enemy-0");
    expect(dealt.length, "every blow still lands").toBeGreaterThan(4);
    expect(dealt.every((n) => n > 0), "and shows its whole number").toBe(true);
    const u = unitOf(sb, "enemy-0")!;
    expect(u.alive).toBe(true);
    expect(u.hp).toBe(1);
    expect(sb.state.log.some((e) => e.type === "unit-defeated"), "nobody died").toBe(false);
    const last = sb.state.log.filter((e) => e.type === "damage").at(-1) as { remainingHp: number };
    expect(last.remainingHp, "what the battle draws: 1 HP").toBe(1);
  });

  it("Immortal holds against a DoT too; off again, the next blow kills", () => {
    const sb = sandbox({ location: 1 });
    setImmortal(sb, true);
    pound(sb, "enemy-0");
    const u = unitOf(sb, "enemy-0")!;
    u.effects.push({ type: "dot-burn", turnsLeft: 3, value: 50, sourceId: "ally-0" } as never);
    const skill = u.skills[0]!.id;
    cast(sb, "enemy-0", skill, "ally-1"); // its turn starts: the burn ticks first
    expect(sb.state.log.some((e) => e.type === "effect-tick" && (e as { targetId: string }).targetId === "enemy-0")).toBe(true);
    expect(u.alive).toBe(true);
    expect(u.hp).toBe(1);
    setImmortal(sb, false);
    cast(sb, "ally-0", "mesna.axe-swing", "enemy-0");
    expect(u.alive).toBe(false);
  });

  it("Revive: the dead stand up at full HP with no effects, the living keep theirs, and the fight opens again", () => {
    const sb = sandbox({ location: 1 });
    pound(sb, "enemy-0");
    expect(unitOf(sb, "enemy-0")!.alive).toBe(false);
    unitOf(sb, "enemy-0")!.effects.push({ type: "def-down", turnsLeft: 2, value: 0.3, sourceId: "ally-0" } as never);
    cast(sb, "enemy-1", unitOf(sb, "enemy-1")!.skills[0]!.id, "ally-1"); // a witch hurts Lena
    const hurt = unitOf(sb, "ally-1")!.hp;
    expect(hurt).toBeLessThan(unitOf(sb, "ally-1")!.maxHp);
    unitOf(sb, "ally-1")!.effects.push({ type: "atk-down", turnsLeft: 2, value: 0.3, sourceId: "enemy-1" } as never);
    expect(revive(sb)).toBe(1);
    const back = unitOf(sb, "enemy-0")!;
    expect([back.alive, back.hp, back.effects.length]).toEqual([true, back.maxHp, 0]);
    expect(unitOf(sb, "ally-1")!.hp, "the living keep their HP").toBe(hurt);
    expect(unitOf(sb, "ally-1")!.effects.map((e) => e.type), "and their effects").toContain("atk-down");
    expect(sb.state.log.map((e) => e.type), "the battle replays a fresh opening").toEqual(["battle-start"]);
    const view = viewOf(sb, null);
    expect(view.enemies.find((u) => u.id === "enemy-0")).toMatchObject({ alive: true, hp: back.maxHp });
  });
});

// 2026-10-07: the hero search of the Try Spells tab
describe("the hero search", () => {
  const ids = ["mesna", "lena", "flena", "ryass", "dagerna"];
  it("finds by name or id, ignoring case; an empty search finds all", () => {
    expect(heroesMatching(ids, "  LENA ")).toEqual(["lena", "flena"]);
    expect(heroesMatching(ids, "")).toEqual(ids);
  });
  it("finds by element", () => {
    const el = DEFAULT_CONFIG.heroes.dagerna!.element;
    const hit = heroesMatching(ids, el);
    expect(hit).toContain("dagerna");
    expect(hit.every((id) => DEFAULT_CONFIG.heroes[id]!.element === el || DEFAULT_CONFIG.heroes[id]!.name.toLowerCase().includes(el))).toBe(true);
    expect(hit.length, "not everyone").toBeLessThan(ids.length);
  });
});

// 2026-10-07 (round 3): a base's name finds its elemental variants too, each named with its element
describe("the hero search finds a base's variants", () => {
  const all = Object.keys(DEFAULT_CONFIG.heroes).sort();
  it("Ryass finds Ryass and every one of his elemental variants, Ryass first, his variants right after", () => {
    const mine = ELEMENTAL_VARIANTS.filter((v) => v.base === "ryass").map((v) => v.id);
    expect(mine.length, "he has variants").toBeGreaterThan(2);
    const found = heroesMatching(all, "Ryass");
    expect(found[0]).toBe("ryass");
    expect(new Set(found.slice(1, 1 + mine.length))).toEqual(new Set(mine));
  });
  it("an element still finds only that element - a base found by its element brings no variants", () => {
    const el = DEFAULT_CONFIG.heroes.ryass!.element;
    expect(heroesMatching(all, el).every((id) => DEFAULT_CONFIG.heroes[id]!.element === el || DEFAULT_CONFIG.heroes[id]!.name.toLowerCase().includes(el))).toBe(true);
  });

  it("Memfis and Hanca too", () => {
    for (const base of ["memfis", "hanca"]) {
      const found = heroesMatching(all, DEFAULT_CONFIG.heroes[base]!.name);
      for (const v of ELEMENTAL_VARIANTS.filter((x) => x.base === base)) expect(found, v.id).toContain(v.id);
    }
  });
  it("each reads with its name and its element, a variant with its base", () => {
    const v = ELEMENTAL_VARIANTS.find((x) => x.base === "ryass")!;
    expect(heroLabel("ryass")).toBe(`Ryass - ${DEFAULT_CONFIG.heroes.ryass!.element}`);
    expect(heroLabel(v.id)).toBe(`${DEFAULT_CONFIG.heroes[v.id]!.name} - ${v.element} (Ryass)`);
  });
});
