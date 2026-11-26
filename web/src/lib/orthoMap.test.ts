/**
 * THE SAME AUTHORED SCENE HAS TO LAND ON THE SAME PIXELS IN BOTH SCREENS.
 *
 * Sprite Lab publishes a scene authored under a flat orthographic camera. Two
 * screens draw it: the battle, and the lab's own Spells bench, which exists
 * precisely so a spell can be judged against what the fight will look like.
 * They agreed on the geometry — both set the box from `projectMap()` — and
 * disagreed on the one thing that was only in CSS: the bench never took the
 * `positioned` class, so its image kept `object-fit: cover` and showed a
 * blown-up crop of the middle of the map while the battle showed the map.
 *
 * So the rule is now ONE rule, in the global sheet, and this asserts the thing
 * that actually went wrong: not that both files contain the same text, but
 * that neither of them contains its own copy of it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// From the working directory, not import.meta.url: vitest does not hand this
// file a file:// URL (the same note phaserRendering.test.ts carries).
const read = (...p: string[]) => readFileSync(resolve(process.cwd(), ...p), "utf8");
const css = read("src", "app.css");
const battle = read("src", "lib", "Battle.svelte");
const bench = read("src", "lib", "SpellLab.svelte");

/** A component's own <style> block, which is where a copy would hide. */
const styleOf = (src: string) => src.slice(src.lastIndexOf("<style>"));

describe("the rule lives in one place", () => {
  it("is in the global sheet, with both halves", () => {
    expect(css).toContain(".ortho-map {");
    expect(css).toContain(".ortho-map.positioned {");
    // the half that was missing from the bench: cover is the DEFAULT, fill is
    // what a positioned (authored-camera) map needs
    expect(css).toMatch(/\.ortho-map\s*\{[^}]*object-fit:\s*cover/);
    expect(css).toMatch(/\.ortho-map\.positioned\s*\{[^}]*object-fit:\s*fill/);
  });

  it("and neither screen keeps its own copy", () => {
    for (const [name, src] of [["Battle.svelte", battle], ["SpellLab.svelte", bench]] as const) {
      const style = styleOf(src);
      expect(style, `${name} re-declares object-fit for the map`).not.toMatch(/object-fit:\s*(cover|fill)/);
      expect(style, `${name} re-declares .positioned`).not.toMatch(/\.positioned\s*\{/);
    }
  });
});

describe("both screens take it", () => {
  it("the battle's backdrop and the bench's map are the same element", () => {
    for (const [name, src] of [["Battle.svelte", battle], ["SpellLab.svelte", bench]] as const) {
      expect(src, name).toContain('class="');
      expect(src.includes('ortho-map"') || src.includes('ortho-map '), name).toBe(true);
    }
  });

  // Since 2026-10-12 the picture is drawn in bgGeom - mapGeom grown to cover
  // the stage (officialScene.ts coverMapBox) - and the figures stay on mapGeom.
  // Since 2026-10-13 the battle's mapGeom is the FIELD's (combat/fieldZone.ts),
  // placed on the stage before it grows; the bench has no field, its box is its stage.
  it("both grow the picture's box the same way", () => {
    // through pictureBox: on the whole screen that is coverMapBox, in the fight's box too, kept to the picture's shape (battleDesign.test.ts)
    // placed from the picture's own field (battlePort.ts battleZones: the figures' everywhere but an Arena map in the box)
    // (battlePort.ts scenePictureBox = pictureBox(fieldBoxToStage(...)), held to it in battleDesign.test.ts)
    expect(battle, "Battle.svelte").toMatch(/const bgGeom = \$derived\(mapGeom \? scenePictureBox\(mapGeom, pictureZone, stageW, stageH, inPort\) : null\);/);
    expect(bench, "SpellLab.svelte").toMatch(/const bgGeom = \$derived\(mapGeom \? coverMapBox\(mapGeom\) : null\);/);
  });

  it("both flip `positioned` on the SAME condition", () => {
    // bgGeom is non-null exactly when a published scene is being replicated;
    // a screen that flipped on anything else would drift again.
    const count = (src: string) => (src.match(/class:positioned=\{!!bgGeom\}/g) ?? []).length;
    expect(count(battle), "Battle.svelte").toBe(1);
    expect(count(bench), "SpellLab.svelte").toBe(1);
  });

  it("and both set the box from the same projection, inline", () => {
    const inline = /style=\{bgGeom \? `left:\$\{bgGeom\.leftPct\}%; top:\$\{bgGeom\.topPct\}%; width:\$\{bgGeom\.widthPct\}%; height:\$\{bgGeom\.heightPct\}%;` : ""\}/;
    expect(battle).toMatch(inline);
    expect(bench).toMatch(inline);
  });
});
