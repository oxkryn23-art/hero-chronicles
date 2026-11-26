/**
 * tools/dungeon_walk/expected.ts - what a location SHOULD field, read from the
 * config by the walker's own rule. It died before the walk played anything
 * once a row stopped naming its enemies (`DungeonRowFight.enemies` is optional)
 * and nothing ran it, so this runs it as the walker does, without scenes.
 */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { DEFAULT_CONFIG as config } from "../../src/game/config";

const REPO = path.resolve(__dirname, "..", "..");
type Row = { island: string; row: number; dungeonId: string; waves: { source: string; enemies: string[] }[] };
const rows = JSON.parse(execFileSync(process.execPath,
  [path.join(REPO, "node_modules", "tsx", "dist", "cli.mjs"), path.join("tools", "dungeon_walk", "expected.ts")],
  { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })) as Row[];
const at = (row: number) => rows.find((r) => r.island === "nightfallen" && r.row === row)!;
const heroIds = (wave: { heroId: string }[]) => wave.map((e) => e.heroId);

describe("dungeon walk: what a location should field", () => {
  it("a row that names no enemies keeps every wave of its dungeon", () => {
    const d = config.dungeons["nelychbo-2"]!;
    expect(d.rows?.[3]?.enemies).toBeUndefined();
    expect(d.stages?.length).toBeGreaterThan(0);
    expect(at(3).dungeonId).toBe("nelychbo-2");
    expect(at(3).waves.map((w) => w.enemies)).toEqual([d.enemies, ...d.stages!].map(heroIds));
  });

  it("a row that names its enemies fields those, and only the waves it lists", () => {
    const d = config.dungeons[at(1).dungeonId]!;
    const fight = d.rows![1]!;
    expect(heroIds(fight.enemies!)).not.toEqual(heroIds(d.enemies));
    expect(at(1).waves.map((w) => w.enemies)).toEqual([fight.enemies!, ...(fight.stages ?? [])].map(heroIds));
  });

  it("no scenes, no scene waves", () => {
    expect(rows.flatMap((r) => r.waves).every((w) => w.source === "config")).toBe(true);
  });
});
