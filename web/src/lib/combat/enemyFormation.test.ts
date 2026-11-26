/**
 * The boss and the enemies' order on screen (enemyFormation.ts) - held to the published scenes the
 * server fields (content/officialScenes.json through src/game/scene-dungeon.ts, the server's own
 * resolver), so a scene's slot i is drawn at the monster the developer put in slot i.
 *
 * Until 2026-11-11 the client moved the wave's tankiest unit to the middle on a scene too: on
 * nelychbo-8-3 a bone golem took the lich's spot and size.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { enemyFormation } from "./enemyFormation";
import { idOfDisplayName } from "./contentOffset";
import { HERO_SHEETS } from "../heroAnims";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { sceneDungeon } from "../../../../src/game/scene-dungeon";

const doc = JSON.parse(readFileSync(resolve(__dirname, "../../../../content/officialScenes.json"), "utf8"));
const ALL: Record<string, { enemies: { id: string; slot: number }[] }> = doc.officialScenes ?? doc;
const reader = { get: (k: string) => ALL[k] };
const rowDungeon = (row: number) => (row <= 2 ? "nelychbo-1" : row <= 7 ? "nelychbo-2" : "nelychbo-boss");

type U = { id: string; name: string; maxHp: number; boss?: boolean };
/** A wave as the server sends it: the scene's monsters in slot order, the config's boss marked - and every
 *  OTHER unit given more HP than the boss, so a max-HP guess would pick the wrong one. */
function serverWave(key: string): { units: U[]; waves: number } {
  const [, row, part] = /^nelychbo-(\d+)-(\d+)$/.exec(key)!.map(Number) as [number, number, number];
  const d = sceneDungeon(DEFAULT_CONFIG.dungeons[rowDungeon(row)]!, row, DEFAULT_CONFIG, reader)!;
  const waves = [d.enemies, ...(d.stages ?? [])];
  const wave = waves[part - 1]!;
  return {
    waves: waves.length,
    units: wave.map((e, i) => ({ id: `enemy-${i}`, name: DEFAULT_CONFIG.heroes[e.heroId]!.name, maxHp: e.boss ? 100 : 1000 + i, ...(e.boss ? { boss: true } : {}) })),
  };
}

const KEYS = Object.keys(ALL).filter((k) => /^nelychbo-\d+-\d+$/.test(k));

describe("a published dungeon scene: slot i is drawn at the monster placed in slot i", () => {
  it("covers every published Nelychbo scene", () => expect(KEYS.length).toBeGreaterThanOrEqual(22));
  for (const key of KEYS) {
    it(key, () => {
      const { units } = serverWave(key);
      const slots = [...ALL[key]!.enemies].sort((a, b) => a.slot - b.slot);
      // worst case: every wave laid out as a last wave (the boss layout)
      const { ordered } = enemyFormation(units, { lastWave: true, scenePlaced: true });
      ordered.forEach((u, i) => {
        const fig = slots.find((f) => f.slot === i);
        if (fig) expect(idOfDisplayName(u.name), `${key} slot ${i}`).toBe(fig.id);
        expect(HERO_SHEETS[idOfDisplayName(u.name)], `${key}: ${u.name} has a sprite`).toBeDefined();
      });
    });
  }
});

describe("the boss stage, nelychbo-8-3: the lich is the boss, in the scene's centre spot", () => {
  it("the server's mark wins over HP, and the lich keeps slot 0 (the developer's centre, at 2x)", () => {
    const { units, waves } = serverWave("nelychbo-8-3");
    expect(waves).toBe(3);
    const { ordered, boss } = enemyFormation(units, { lastWave: true, scenePlaced: true });
    expect(boss?.name).toBe("Lich");
    expect(idOfDisplayName(boss!.name)).toBe("lich");
    expect(HERO_SHEETS.lich).toBeDefined();
    expect(ordered[0]).toBe(boss);
    expect(ordered.slice(1).map((u) => idOfDisplayName(u.name))).toEqual(["bonegolem", "bonegolem"]);
    expect(ALL["nelychbo-8-3"]!.enemies.find((f) => f.slot === 0)!.id).toBe("lich");
  });
  it("a bone golem is never the boss there, whatever its HP", () => {
    const { units } = serverWave("nelychbo-8-3");
    const { boss } = enemyFormation(units.map((u) => ({ ...u, maxHp: u.boss ? 1 : 99_999 })), { lastWave: true, scenePlaced: true });
    expect(idOfDisplayName(boss!.name)).toBe("lich");
  });
});

describe("without a scene, and without a mark: as before", () => {
  const u = (name: string, maxHp: number, boss?: boolean): U => ({ id: name, name, maxHp, ...(boss ? { boss } : {}) });
  it("not the last wave: no boss, the server's order", () => {
    const list = [u("a", 1), u("b", 9), u("c", 2)];
    expect(enemyFormation(list, { lastWave: false, scenePlaced: false })).toEqual({ ordered: list, boss: null });
  });
  it("no scene: the boss to the middle of the arc", () => {
    const list = [u("c", 3, true), u("a", 1), u("b", 2), u("d", 9)];
    const { ordered, boss } = enemyFormation(list, { lastWave: true, scenePlaced: false });
    expect(boss?.name).toBe("c");
    expect(ordered.map((x) => x.name)).toEqual(["a", "b", "c", "d"]);
  });
  it("nobody marked: the most HP, the first of equals", () => {
    const list = [u("a", 5), u("b", 9), u("c", 9)];
    expect(enemyFormation(list, { lastWave: true, scenePlaced: true }).boss?.name).toBe("b");
    expect(enemyFormation([u("solo", 1)], { lastWave: true, scenePlaced: false })).toEqual({ ordered: [u("solo", 1)], boss: u("solo", 1) });
    expect(enemyFormation([], { lastWave: true, scenePlaced: false })).toEqual({ ordered: [], boss: null });
  });
});
