/**
 * The aura's BATTLE half — the parts that are not a GPU.
 *
 * Two of these exist because of failures that happened while writing it, and
 * both are silent: a uniform declared twice makes the shader fail to link,
 * which is a battle with no aura and nothing in the console; and a uniform the
 * shader reads but nobody writes is a black quad or a frozen one, equally
 * quiet. The rest guard the "one copy of the maths" arrangement itself.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
// auraQuad only, never auraPipeline: that module imports Phaser, whose own
// module-load side effects need a stubbed canvas under jsdom. All the GLSL
// lives here, so none of that is necessary to check it.
import { AURA_FRAG_PHASER as AURA_FRAG, AURA_GLSL, AURA, auraUniforms } from "./auraQuad";
import { auraFor, NO_AURA, BASE_RAMPS } from "./elementRamp";
import { ELEMENTAL_VARIANTS } from "../../../../src/game/variants";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { AURA_STRENGTH, AURA_STRENGTH_DEFAULT, auraStrengthFor } from "../elementGlow";

/** Every `uniform <type> <name>;` in a chunk of GLSL. */
const uniformsIn = (glsl: string) =>
  [...glsl.matchAll(/^\s*uniform\s+\w+\s+(\w+)\s*;/gm)].map((m) => m[1]!);

describe("the battle shader is the lab's maths, pasted", () => {
  it("pastes AURA_GLSL rather than restating it", () => {
    // The whole arrangement: two renderers, one copy. A second transcription
    // would drift, and "the lab shows a different aura than the fight" is not
    // a bug anyone goes looking for in a shader.
    expect(AURA_FRAG).toContain(AURA_GLSL);
    expect(AURA_FRAG).toContain("auraPixel(");
  });

  it("flips Y, because Phaser's texture coordinates run the other way", () => {
    // auraPixel thinks in "0 is the feet". Without this the aura is upside
    // down in the battle and right way up in the lab — and the head cut, which
    // is the rule about never crossing a face, lands on the boots.
    expect(AURA_FRAG).toMatch(/auraPixel\(vec2\(outTexCoord\.x,\s*1\.0\s*-\s*outTexCoord\.y\)/);
  });

  it("declares no uniform that AURA_GLSL already declares", () => {
    // GLSL redefinition is a compile error, and a Phaser pipeline whose shader
    // does not compile draws nothing and says nothing. This exact mistake was
    // made with uTime.
    const shared = new Set(uniformsIn(AURA_GLSL));
    const own = uniformsIn(AURA_FRAG.replace(AURA_GLSL, ""));
    const clash = own.filter((u) => shared.has(u));
    expect(clash, `declared twice: ${clash.join(", ")}`).toEqual([]);
    // ...and the wrapper really does declare its own, so this is not vacuous
    expect(own).toContain("uSeed");
  });

  it("something writes every uniform the maths reads", () => {
    // A uniform nobody sets is whatever the GPU had lying there — usually 0,
    // which for uCount is a division by zero and for uSpanY is a figure with
    // no height.
    //
    // The written set is READ OUT OF THE PIPELINE'S OWN SOURCE rather than
    // listed here. A hand-kept list is a copy, and a copy passes just as
    // happily once the shader gains a uniform the pipeline never learned about
    // — which is exactly what happened when the aura shape arrived: the list
    // said four names and the shader had grown two more. Reading the file
    // keeps the question "does the code set it", not "did someone remember".
    // From the repo, not from import.meta.url: vitest does not hand this file
    // a file:// URL, and a path that throws would have been mistaken for the
    // assertion failing.
    const src = readFileSync(resolve(process.cwd(), "src/lib/combat/auraPipeline.js"), "utf8");
    expect(src.length, "could not read the pipeline source").toBeGreaterThan(1000);
    const byHand = [...src.matchAll(/\.set\w+\(\s*"(\w+)"/g)].map((m) => m[1]!);
    // ...and the settings are written through auraUniforms in a loop, so the
    // names never appear as literals. Assert the loop is there before trusting
    // the keys, or this half is vacuous.
    expect(src).toContain("auraUniforms(AURA");
    const written = new Set([...Object.keys(auraUniforms(AURA, true)), ...byHand]);
    const unset = uniformsIn(AURA_GLSL).filter((u) => !written.has(u));
    expect(unset, `read but never written: ${unset.join(", ")}`).toEqual([]);
    // the regex really did find the per-object writes, not an empty list
    expect(byHand).toContain("uSeed");
  });
});

describe("auraFor — who gets an aura", () => {
  const roster = Object.keys(DEFAULT_CONFIG.heroes);

  it("gives one to every character with an element", () => {
    // On by DEFAULT now. The assertion is about the whole roster rather than a
    // list here, so a character added tomorrow is covered by this test on the
    // day they are added — which is the entire reason the default flipped.
    const elemental = roster.filter((id) => DEFAULT_CONFIG.heroes[id]!.element);
    expect(elemental.length, "no elemental characters to check").toBeGreaterThan(10);
    const missing = elemental.filter((id) => !NO_AURA.has(id) && !auraFor(id));
    expect(missing, `no aura: ${missing.join(", ")}`).toEqual([]);
  });

  it("gives every variant one too", () => {
    for (const v of ELEMENTAL_VARIANTS) {
      if (NO_AURA.has(v.id)) continue;
      expect(auraFor(v.id), `${v.id} has no aura`).not.toBeNull();
    }
  });

  it("gives it the character's OWN element, read off the roster", () => {
    for (const id of roster) {
      const a = auraFor(id);
      if (!a) continue;
      // Taken from the character template, not from a list here — a hand-kept
      // copy is how an aura ends up glowing water on a fire character.
      expect(a.element, id).toBe(DEFAULT_CONFIG.heroes[id]!.element);
    }
  });

  it("NO_AURA takes one away, and takes away nothing else", () => {
    // The exception has to work, and it has to be the ONLY thing that does.
    const victim = roster.find((id) => auraFor(id))!;
    NO_AURA.add(victim);
    try {
      expect(auraFor(victim)).toBeNull();
      const others = roster.filter((id) => id !== victim && DEFAULT_CONFIG.heroes[id]!.element);
      expect(others.every((id) => auraFor(id))).toBe(true);
    } finally {
      NO_AURA.delete(victim);
    }
    expect(auraFor(victim)).not.toBeNull();
  });

  it("has no aura for something that is not a character", () => {
    expect(auraFor("not-a-character")).toBeNull();
  });

  it("is a separate question from being recoloured", () => {
    // Far MORE characters have an aura than have a recolour now. If these two
    // ever come back into step, one has been folded into the other and a
    // character who wants only an aura can no longer say so.
    const recoloured = Object.keys(BASE_RAMPS).length + ELEMENTAL_VARIANTS.length;
    const auras = roster.filter((id) => auraFor(id)).length;
    expect(auras).toBeGreaterThan(recoloured);
  });
});

describe("how strongly the aura is drawn is the character's own row", () => {
  it("names only real characters", () => {
    // A typo'd id is the silent failure this guards: the row sits there, the
    // lookup never matches, and the character keeps the default aura while the
    // table says otherwise. Nothing on screen says which of the two happened.
    expect(Object.keys(AURA_STRENGTH).length,
      "nobody overrides the aura — the table is dead").toBeGreaterThan(0);
    for (const id of Object.keys(AURA_STRENGTH)) {
      expect(DEFAULT_CONFIG.heroes[id], `AURA_STRENGTH names "${id}", who is not a character`)
        .toBeDefined();
    }
  });

  it("leaves every character a player can field on the default", () => {
    // ORIGIN, not contents: who must keep 5px/cc is derived from
    // ELEMENTAL_VARIANTS — every variant id, plus every base one of them is
    // drawn from — so it cannot agree with a copy of itself. The heroes were
    // judged on the default and a monster's tuning may not move one of them.
    //
    // NOT SUMMON_POOL, which was the first thing tried here and is wrong: the
    // bases left SUMMONABLE on 2026-09-25, so giving `dagerna` a row passed a
    // pool-based check while she is still on plenty of accounts and still
    // fights. What a scroll may roll is a narrower question than who is
    // player-side, and this is the second one.
    const playable = new Set(ELEMENTAL_VARIANTS.flatMap((v) => [v.id, v.base]));
    expect(playable.size, "no variants — this asserts nothing").toBeGreaterThan(0);
    const moved = [...playable].filter((id) => auraStrengthFor(id) !== AURA_STRENGTH_DEFAULT);
    expect(moved, `player-side characters with a non-default aura: ${moved.join(", ")}`).toEqual([]);
  });

  it("gives an unknown id, and a missing one, the default", () => {
    // The fallback is the whole reason the roster does not move: every fighter
    // without a row goes through this branch on every frame that is drawn.
    expect(auraStrengthFor("not-a-character")).toBe(AURA_STRENGTH_DEFAULT);
    expect(auraStrengthFor(undefined)).toBe(AURA_STRENGTH_DEFAULT);
    expect(AURA_STRENGTH_DEFAULT).toEqual({ blurPx: 5, alpha: "cc" });
  });
});
