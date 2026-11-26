/**
 * The single summon result's spell slots show each spell's own socket
 * (spellIconCanvas.ts), not the old generic summon art: the hero's spell ids
 * travel from Summon to the scene, each is looked up through skillIcons.ts and
 * painted, and the scene draws what was painted. The phone battle's slots paint
 * theirs the same way.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

describe("the summon result's spell slots", () => {
  it("are fed the hero's own spell ids, painted, and drawn", () => {
    expect(read("Summon.svelte")).toMatch(/skillIds: \(summoned\?\.skills \?\? \[\]\)\.map/);
    const host = read("SummonResultScene.svelte");
    expect(host).toMatch(/skillIconUrl\(id\)/);
    expect(host).toMatch(/images\[`spell_icon_\$\{i\}`\] = painted/);
    expect(read("summon/SummonResultScene.js")).toMatch(/this\.textures\.exists\(`spell_icon_\$\{i\}`\)/);
  });

  it("are what the phone battle's host paints and hands its scene", () => {
    const host = read("combat/CombatHudScene.svelte");
    expect(host).toMatch(/paintSpellIcon\(img, 256\)/);
    expect(host).toMatch(/iconKey: key, iconCanvas: painted\[key\]/);
    expect(host).toMatch(/sk = paintedSkills/);
  });
});
