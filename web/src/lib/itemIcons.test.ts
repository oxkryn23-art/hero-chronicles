/**
 * Every material the Upgrade building spends has its own picture on disk, and
 * a material the table does not know keeps the stand-in.
 */
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { MATERIAL_ICON_PLACEHOLDER, MATERIAL_ICONS, materialIconUrl } from "./itemIcons";

const PUBLIC = resolve(__dirname, "..", "..", "public");

describe("material icons", () => {
  it("cover exactly the Upgrade building's materials, each a file of its own", () => {
    // the ids come from the server's config, not from the table under test
    const ids = Object.values(DEFAULT_CONFIG.gear.upgrade.materials).sort();
    expect(Object.keys(MATERIAL_ICONS).sort()).toEqual(ids);
    const urls = ids.map(materialIconUrl);
    for (const url of urls) {
      expect(url).not.toBe(MATERIAL_ICON_PLACEHOLDER);
      expect(existsSync(join(PUBLIC, url)), url).toBe(true);
    }
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("give a material without art the stand-in", () => {
    expect(materialIconUrl("no-such-material")).toBe(MATERIAL_ICON_PLACEHOLDER);
    expect(existsSync(join(PUBLIC, MATERIAL_ICON_PLACEHOLDER))).toBe(true);
  });
});
