/**
 * Every element has its medallion, from one place: the 256 px one and the
 * 64 px one on disk at their sizes, for every element the game's data can
 * give a hero or an enemy (light and dark included since 2026-11-12, when
 * they got their icons and every element the developer's new frame), and in
 * every list a screen draws them from.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { ELEMENTS_USED, ELEMENT_ICON_V, elementIcon, elementIconSmall, equipmentStaticSources } from "./equipmentAssets";
import { COLLECTION_FILTER } from "./heroesLayout";
import { ELEMENT_GLOW } from "../elementGlow";
import { sourceFiles } from "../test/sourceFiles";
import { DEFAULT_CONFIG } from "../../../../src/game/config";

const PUBLIC = resolve(__dirname, "..", "..", "..", "public");
const V = `?v=${ELEMENT_ICON_V}`;
/** The file on disk behind an icon url. */
const onDisk = (url: string) => join(PUBLIC, url.slice(1).split("?")[0]!);

/** A PNG's width and height, from its IHDR. */
function pngSize(file: string): [number, number] {
  const b = readFileSync(file);
  expect(b.subarray(1, 4).toString("latin1"), file).toBe("PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

/** Every `element` string anywhere in the server's config: heroes, enemies, variants. */
function elementsInData(): Set<string> {
  const found = new Set<string>();
  const seen = new Set<unknown>();
  const walk = (v: unknown): void => {
    if (!v || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) return v.forEach(walk);
    for (const [k, x] of Object.entries(v)) {
      if (k === "element" && typeof x === "string") found.add(x);
      else walk(x);
    }
  };
  walk(DEFAULT_CONFIG);
  return found;
}

describe("element icons", () => {
  it("every element of the Element type has an icon (ELEMENT_GLOW is keyed by all of them)", () => {
    expect([...ELEMENTS_USED].sort()).toEqual(Object.keys(ELEMENT_GLOW).sort());
    expect(ELEMENTS_USED.length).toBe(8);
  });

  it("every element a hero or an enemy has in the data has both icons", () => {
    const inData = elementsInData();
    // the data really has them: a walk that found nothing would pass anything
    expect(inData.has("light")).toBe(true);
    expect(inData.has("dark")).toBe(true);
    for (const el of inData) {
      expect(elementIcon(el), `${el}: 256`).toBe(`/elements/${el}.png${V}`);
      expect(elementIconSmall(el), `${el}: 64`).toBe(`/elements/small/${el}.png${V}`);
    }
  });

  it("each icon is on disk at its size: 256 and 64", () => {
    for (const el of ELEMENTS_USED) {
      const big = onDisk(elementIcon(el)!);
      const small = onDisk(elementIconSmall(el)!);
      expect(existsSync(big), big).toBe(true);
      expect(existsSync(small), small).toBe(true);
      expect(pngSize(big), el).toEqual([256, 256]);
      expect(pngSize(small), el).toEqual([64, 64]);
    }
  });

  it("the version is past the old files' (they were overwritten at the same paths)", () => {
    expect(ELEMENT_ICON_V).toBeGreaterThanOrEqual(2);
  });

  it("no icon for a name that is no element", () => {
    expect(elementIconSmall("plasma")).toBeNull();
    expect(elementIcon("plasma")).toBeNull();
    expect(elementIconSmall(null)).toBeNull();
    expect(elementIcon(undefined)).toBeNull();
  });

  it("the Phaser scenes load both sizes of every element, and Collection has a page for each", () => {
    const sources = equipmentStaticSources();
    for (const el of ELEMENTS_USED) {
      expect(sources[`element_${el}`], el).toBe(`/elements/${el}.png${V}`);
      expect(sources[`element_sm_${el}`], el).toBe(`/elements/small/${el}.png${V}`);
    }
    expect([...COLLECTION_FILTER.order].sort()).toEqual([...ELEMENTS_USED].sort());
  });

  it("is the only place a chip builds that url", () => {
    const hits = sourceFiles(resolve(__dirname, ".."))
      .filter((f) => !/\.test\.ts$/.test(f.name) && /\/elements\/(small\/)?\$\{/.test(f.text))
      .map((f) => f.path.split(sep).join("/").split("/lib/")[1]!);
    expect(hits).toEqual(["equipment/equipmentAssets.ts"]);
  });
});
