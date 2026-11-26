/**
 * The static map's plaque table is a hand copy of Start.js's PLAQUE_POS (Start.js
 * cannot be imported without Phaser). Read the scene's own table out of its
 * source and hold the copy to it, so the fallback's labels can never again sit
 * somewhere the scene's do not.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PLAQUES, REGIONS } from "./worldRegions.js";

const start = readFileSync(resolve(process.cwd(), "src/lib/world/Start.js"), "utf8");

function scenePlaques(): Record<string, Record<string, number>> {
  const table = start.match(/const PLAQUE_POS = \{([\s\S]*?)\n\};/);
  expect(table, "Start.js's PLAQUE_POS").not.toBeNull();
  const out: Record<string, Record<string, number>> = {};
  for (const m of table![1]!.matchAll(/(\w+):\s*\{([^}]*)\}/g)) {
    out[m[1]!] = Object.fromEntries([...m[2]!.matchAll(/(\w+):\s*([\d.]+)/g)].map((f) => [f[1], Number(f[2])]));
  }
  return out;
}

describe("the static map's plaques", () => {
  it("are the scene's own, region for region", () => {
    const scene = scenePlaques();
    expect(Object.keys(scene).length).toBe(10);
    expect(PLAQUES).toEqual(scene);
  });

  it("cover every region the map lists", () => {
    for (const r of REGIONS) expect(PLAQUES[r.id as keyof typeof PLAQUES], r.id).toBeTruthy();
  });
});
