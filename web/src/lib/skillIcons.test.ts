/**
 * Every spell of every monster that fights has its icon on disk
 * (skillIcons.ts), and nothing else claims one.
 */
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { skillIconUrl, SKILL_ICON_IDS, HERO_SPELL_ICONS, SKILL_ICON_VERSION } from "./skillIcons";

const PUBLIC = resolve(__dirname, "..", "..", "public");
/** The file a URL names, without its `?v=`. */
const fileOf = (url: string) => join(PUBLIC, url.split("?")[0]!);

/** Every hero id a dungeon or the tower puts on the field. */
function fieldedMonsters(): Set<string> {
  const ids = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (k === "heroId" && typeof x === "string") ids.add(x);
        else walk(x);
      }
    }
  };
  walk(DEFAULT_CONFIG.dungeons);
  walk((DEFAULT_CONFIG as unknown as { tower?: unknown }).tower);
  return ids;
}

describe("spell icons", () => {
  it("cover every spell of every monster that fights, and nothing else", () => {
    const monsters = [...fieldedMonsters()].filter((id) => DEFAULT_CONFIG.heroes[id]);
    expect(monsters.length).toBeGreaterThanOrEqual(9);
    const want = monsters.flatMap((id) => DEFAULT_CONFIG.heroes[id]!.skills.map((s) => s.id)).sort();
    expect([...SKILL_ICON_IDS].sort()).toEqual(want);
  });

  it("are files on disk", () => {
    for (const id of SKILL_ICON_IDS) {
      const url = skillIconUrl(id)!;
      expect(existsSync(fileOf(url)), url).toBe(true);
    }
    for (const s of HERO_SPELL_ICONS) {
      const url = skillIconUrl(`flena.${s}`)!;
      expect(url).toBe(`/skills/hero/${s}.png?v=${SKILL_ICON_VERSION}`);
      expect(existsSync(fileOf(url)), url).toBe(true);
    }
    expect(skillIconUrl("nobody.no-art")).toBeNull();
    expect(skillIconUrl(undefined)).toBeNull();
  });

  it("give a hero's spell one icon for the base and every elemental variant", () => {
    // every template but the monsters (whose spells are all kit icons)
    const monster = new Set<string>(SKILL_ICON_IDS);
    const heroes = Object.entries(DEFAULT_CONFIG.heroes).filter(([, t]) => !t.skills.some((s) => monster.has(s.id)));
    // a base and its variants share the suffix: Longbo's and Emberbo's longshot
    expect(skillIconUrl("longbo.longshot")).toBe(skillIconUrl("emberbo.longshot"));
    // every suffix the list names is a real spell of a hero
    const suffixes = new Set(heroes.flatMap(([, t]) => t.skills.map((s) => s.id.split(".")[1] ?? "")));
    for (const s of HERO_SPELL_ICONS) expect(suffixes.has(s), s).toBe(true);
    // and every hero spell has one (the last six came with the 2026-10-28 pack)
    const missing = [...suffixes].filter((s) => !(HERO_SPELL_ICONS as readonly string[]).includes(s)).sort();
    expect(missing).toEqual([]);
  });
});

