/**
 * Every rarity colour lives in `rarityGlow.ts` — RARITY_COLOR for labels and
 * tints, RARITY_GLOW for the item slot. Two copies had already drifted from
 * the table (an old window's own tint map, the summon ritual's card colour)
 * before this scan existed; a copy anywhere else fails here.
 *
 * The values scanned for are read FROM the table, so a changed colour is
 * searched for at its new value.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { RARITY_COLOR, RARITY_GLOW } from "./rarityGlow";

const SRC = resolve(process.cwd(), "src");
const TABLE = "lib/rarityGlow.ts";

/** The same hex, meaning something that is not a rarity. Each with its reason. */
const NOT_RARITY: Record<string, string[]> = {
  "lib/arena/MinigameCard.svelte": ["#e23b3b"], // the minigame's "failed" red
  "lib/ReportDialog.svelte": ["#e8913a"], // the dialog's error note
};

function sources(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|js|svelte|css)$/.test(name) && !/\.test\.ts$/.test(name)) {
        out.push({ path: relative(SRC, p).replace(/\\/g, "/"), text: readFileSync(p, "utf8") });
      }
    }
  };
  walk(SRC);
  return out;
}

const TABLE_HEX = [
  ...new Set(
    [
      ...Object.values(RARITY_COLOR),
      ...Object.values(RARITY_GLOW).flatMap((g) => [g.centre, g.edge]),
    ].map((h) => h.toLowerCase()),
  ),
];

describe("rarity colours — one table", () => {
  const files = sources();

  it("scans the real source tree", () => {
    expect(files.some((f) => f.path === TABLE)).toBe(true);
    expect(files.length).toBeGreaterThan(100);
  });

  it("no file but the table spells a rarity colour", () => {
    const hits: string[] = [];
    for (const f of files) {
      if (f.path === TABLE) continue;
      const text = f.text.toLowerCase();
      for (const hex of TABLE_HEX) {
        if (!new RegExp(`(#|0x)${hex.slice(1)}(?![0-9a-f])`).test(text)) continue;
        if ((NOT_RARITY[f.path] ?? []).includes(hex)) continue;
        hits.push(`${f.path}: ${hex}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("no file but the table keys a colour by rarity name", () => {
    const keyed = /^\s*["']?(common|rare|epic|legendary|mythical)["']?\s*:\s*(["']#[0-9a-f]{3,8}\b|0x[0-9a-f]{6}\b)/gim;
    const hits = files
      .filter((f) => f.path !== TABLE)
      .flatMap((f) => [...f.text.matchAll(keyed)].map((m) => `${f.path}: ${m[0].trim()}`));
    expect(hits).toEqual([]);
  });

  it("every allowed exception still exists", () => {
    for (const [path, hexes] of Object.entries(NOT_RARITY)) {
      const f = files.find((x) => x.path === path);
      expect(f, path).toBeDefined();
      for (const hex of hexes) expect(f!.text.toLowerCase(), `${path} ${hex}`).toContain(hex);
    }
  });
});
