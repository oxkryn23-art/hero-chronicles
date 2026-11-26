/**
 * The chapter table (config.progression.chapters) — the one place the game's
 * ceilings are written down.
 *
 * A chapter says which region it is, which dungeon ends it, how far heroes may
 * level while it is the furthest one reached, and the band its gear drops in.
 * These are claims other code acts on, so the shape has to hold: a boss that
 * does not exist, or sits in another region, would be a chapter nobody can
 * finish.
 *
 * Chapter 2 (Fenrirs, the `hellvorge` region) is deliberately absent — that
 * region has no monsters of its own and no balance pass yet.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_CONFIG as C, createAccount, referenceTeam } from "../../src/game/config";
import { settleRun } from "../../src/game/run";
import type { DungeonDef, GameConfig } from "../../src/game/types";

const CHAPTERS = C.progression.chapters;

/**
 * How far the chapter's boss wave may stand above the chapter's drop band.
 *
 * Every wave of a chapter's dungeons sits inside the chapter's drop band, or
 * its drops would be bounded by numbers that do not describe it — with ONE
 * narrow exception: the LAST wave of the chapter's own boss dungeon may stand
 * up to this many levels above the band's top. The T11 balance (the
 * designer's call, 2026-10-05) put nelychbo-boss's deathknight at 22 against
 * Nelychbo's 1-20 band: the lv16 stretch needed it, and no global setting
 * could get there without breaking nelychbo-2. Its drops stay at the band's
 * top (requiredLevel 20 — wearable under the hero cap), which the test below
 * proves through a real settlement.
 */
const BOSS_WAVE_ABOVE_BAND = 2;

/** Every wave of a chapter's dungeons that stands above what it may. */
function bandBreaches(config: GameConfig): string[] {
  const out: string[] = [];
  for (const ch of config.progression.chapters) {
    for (const d of Object.values(config.dungeons).filter((x) => x.region === ch.regionId)) {
      const waves = [d.enemies, ...(d.stages ?? [])];
      waves.forEach((wave, i) => {
        const bossWave = d.id === ch.bossDungeonId && i === waves.length - 1;
        const max = ch.dropLevels.max + (bossWave ? BOSS_WAVE_ABOVE_BAND : 0);
        for (const e of wave) {
          if (e.level > max) out.push(`${d.id} wave ${i + 1}: ${e.heroId} lv${e.level} > ${max}`);
        }
      });
    }
  }
  return out;
}

/** A copy of the shipped config with one dungeon's wave `wave` (0 = first) at `level`. */
function withWaveLevel(dungeonId: string, wave: number, level: number): GameConfig {
  const d = C.dungeons[dungeonId]!;
  const waves = [d.enemies, ...(d.stages ?? [])].map((w, i) => (i === wave ? w.map((e) => ({ ...e, level })) : w));
  const moved: DungeonDef = { ...d, enemies: waves[0]!, ...(d.stages ? { stages: waves.slice(1) } : {}) };
  return { ...C, dungeons: { ...C.dungeons, [dungeonId]: moved } };
}

describe("every chapter is finishable", () => {
  it("names a real boss dungeon, in its own region", () => {
    expect(CHAPTERS.length).toBeGreaterThan(0);
    for (const ch of CHAPTERS) {
      const boss = C.dungeons[ch.bossDungeonId];
      expect(boss, `chapter ${ch.id} names dungeon ${ch.bossDungeonId}`).toBeDefined();
      // A boss outside its own region would be reached from another chapter's
      // map — the chapter could be finished without ever playing it.
      expect(boss!.region, `${ch.bossDungeonId} region`).toBe(ch.regionId);
    }
  });

  it("has a first chapter, and every other one waits for a chapter before it", () => {
    const first = CHAPTERS.filter((c) => !c.requires);
    expect(first.map((c) => c.id), "exactly one chapter opens the game").toHaveLength(1);
    const seen = new Set<string>();
    for (const ch of CHAPTERS) {
      if (ch.requires) {
        expect(seen, `${ch.id} requires ${ch.requires}, which must come earlier`).toContain(ch.requires);
      }
      seen.add(ch.id);
    }
  });

  it("raises its ceilings as it goes — a later chapter never caps lower", () => {
    for (let i = 1; i < CHAPTERS.length; i++) {
      const prev = CHAPTERS[i - 1]!;
      const ch = CHAPTERS[i]!;
      expect(ch.heroLevelCap).toBeGreaterThan(prev.heroLevelCap);
      // Drops pick up where the previous chapter left off, with no gap.
      expect(ch.dropLevels.min).toBeLessThanOrEqual(prev.dropLevels.max);
      expect(ch.dropLevels.max).toBeGreaterThan(prev.dropLevels.max);
    }
    for (const ch of CHAPTERS) {
      expect(ch.dropLevels.min).toBeGreaterThanOrEqual(1);
      expect(ch.dropLevels.max).toBeGreaterThanOrEqual(ch.dropLevels.min);
    }
  });

  it("the hero level ceiling IS the last chapter's cap, not a number beside it", () => {
    expect(C.heroLevel.maxLevel).toBe(Math.max(...CHAPTERS.map((c) => c.heroLevelCap)));
    expect(C.heroLevel.maxLevel).toBe(CHAPTERS[CHAPTERS.length - 1]!.heroLevelCap);

    // With ONE chapter a hand-typed 20 satisfies both lines above, so the
    // value alone cannot prove where it came from — read the config and check
    // it is computed. The day chapter 2 lands, the ceiling has to move by
    // itself; a literal here would silently hold heroes at 20.
    const src = readFileSync(resolve(process.cwd(), "src/game/config.ts"), "utf8");
    expect(src).toMatch(/maxLevel:\s*Math\.max\(\.\.\.CHAPTERS\.map\(/);
  });
});

describe("what a chapter covers", () => {
  it("covers whole regions, and only regions that have dungeons", () => {
    for (const ch of CHAPTERS) {
      const inRegion = Object.values(C.dungeons).filter((d) => d.region === ch.regionId);
      expect(inRegion.length, `chapter ${ch.id} has dungeons`).toBeGreaterThan(0);
    }
    // Every dungeon of the region has to fit the chapter's own drop band, but
    // for its boss wave (BOSS_WAVE_ABOVE_BAND above).
    expect(bandBreaches(C)).toEqual([]);
  });

  it("only the boss dungeon's last wave may stand above the band, and only by two", () => {
    const ch = CHAPTERS[0]!;
    const top = ch.dropLevels.max;
    const boss = C.dungeons[ch.bossDungeonId]!;
    const bossWave = boss.stages?.length ?? 0;
    // Any other dungeon of the chapter, above the band by one: caught.
    const regular = bandBreaches(withWaveLevel("nelychbo-2", 0, top + 1));
    expect(regular).toHaveLength(C.dungeons["nelychbo-2"]!.enemies.length);
    for (const breach of regular) expect(breach).toMatch(new RegExp(`^nelychbo-2 wave 1: .* lv${top + 1} > ${top}$`));
    // The boss dungeon's earlier waves get no allowance either.
    expect(bandBreaches(withWaveLevel(ch.bossDungeonId, 0, top + 1))).toHaveLength(boss.enemies.length);
    // Its boss wave: two above is allowed, three is not.
    expect(bandBreaches(withWaveLevel(ch.bossDungeonId, bossWave, top + 2))).toEqual([]);
    expect(bandBreaches(withWaveLevel(ch.bossDungeonId, bossWave, top + 3))).toHaveLength(boss.stages!.at(-1)!.length);
  });

  it("a boss above the band still drops at the band's top", () => {
    const ch = CHAPTERS[0]!;
    const top = ch.dropLevels.max;
    // The boss wave as far up as it may go, so its level alone would ask for
    // pieces above the band (the shipped one stands there too, since T11).
    const config = withWaveLevel(ch.bossDungeonId, C.dungeons[ch.bossDungeonId]!.stages!.length, top + BOSS_WAVE_ABOVE_BAND);
    const a = createAccount("p1", 1_000_000, config, referenceTeam(top));
    a.activeTeam = a.heroes.map((h) => h.instanceId);
    a.playerLevel = top;
    let seen = 0;
    for (let i = 0; i < 120; i++) {
      const settled = settleRun({
        account: a, dungeon: config.dungeons[ch.bossDungeonId]!, outcome: "win",
        participantIds: a.activeTeam, lootSeed: `boss-cap:${i}`, now: 1_000_000, config,
      });
      for (const g of settled.rewards.gear) {
        seen += 1;
        expect(g.requiredLevel, `${ch.bossDungeonId} drop`).toBe(top);
      }
    }
    expect(seen, "the boss dropped gear to check").toBeGreaterThan(0);
  });

  it("leaves the undecided regions alone rather than guessing", () => {
    // windhaven-1 (windhaven) and verdanthia-1 (verdanthia) sit between the two
    // chapters and nobody has decided which owns them; hellvorge waits for its
    // own content. They keep today's behaviour until then — this records that
    // as a decision, not an oversight.
    const covered = new Set(CHAPTERS.map((c) => c.regionId));
    expect(covered.has("windhaven")).toBe(false);
    expect(covered.has("verdanthia")).toBe(false);
    expect(C.dungeons["windhaven-1"]!.region).toBe("windhaven");
    expect(C.dungeons["verdanthia-1"]!.region).toBe("verdanthia");
    expect(C.dungeons["hellvorge-1"]!.region).toBe("hellvorge");
  });
});
