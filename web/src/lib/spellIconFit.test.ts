/**
 * A spell's art fills its tile (the developer, 2026-11-01): the table is what the
 * files themselves say, every icon a screen can ask for has a row, and the box
 * puts each file's lit square exactly on the tile.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { SPELL_ICON_FIT, spellIconBox } from "./spellIconFit";
import { HERO_SPELL_ICONS, SKILL_ICON_IDS, skillIconUrl } from "./skillIcons";

const { measureAll } = createRequire(import.meta.url)(resolve(__dirname, "../../../tools/spell_icon_fit/measure.cjs"));

let files: Record<string, [number, number, number]>;
beforeAll(() => {
  files = measureAll(resolve(__dirname, "../../public/skills"));
}, 60_000);

describe("the spell icons' lit squares", () => {
  it("are what the files say, for every file and no other", () => {
    expect(SPELL_ICON_FIT).toEqual(files);
  });

  it("cover every icon a screen can ask for, by its real url", () => {
    const ids = [...SKILL_ICON_IDS, ...HERO_SPELL_ICONS.map((s) => `longbo.${s}`)];
    for (const id of ids) {
      const url = skillIconUrl(id)!;
      const key = url.match(/\/skills\/([^?]+)\.png/)?.[1];
      expect(SPELL_ICON_FIT[key!], id).toBeDefined();
    }
  });

  it("are never the whole file: without this table there is a rim on every icon", () => {
    for (const [k, v] of Object.entries(files)) expect(v[2], k).toBeLessThan(95);
  });
});

describe("spellIconBox", () => {
  it("puts the lit square's corners on the tile's, whatever the url's version", () => {
    for (const [key, [cx, cy, side]] of Object.entries(SPELL_ICON_FIT)) {
      const b = spellIconBox(`/skills/${key}.png?v=2`);
      const at = (share: number, start: number) => start + (share / 100) * b.size;
      expect(at(cx - side / 2, b.left), key).toBeCloseTo(0, 6);
      expect(at(cx + side / 2, b.left), key).toBeCloseTo(100, 6);
      expect(at(cy - side / 2, b.top), key).toBeCloseTo(0, 6);
      expect(at(cy + side / 2, b.top), key).toBeCloseTo(100, 6);
    }
  });

  it("draws a file it does not know whole, centred", () => {
    const b = spellIconBox("/skills/new/thing.png");
    expect(b.left).toBeCloseTo(50 - b.size / 2, 6);
    expect(b.top).toBeCloseTo(50 - b.size / 2, 6);
    expect(b.size).toBeGreaterThan(100);
  });
});
