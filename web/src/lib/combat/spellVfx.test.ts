/**
 * The two things a spell effect gets WRONG SILENTLY.
 *
 * Neither failure has a symptom: an archetype that resolves to the wrong one
 * still draws something, and a cast whose target set comes out empty draws
 * nothing at all and reports success. Both were live in this file before these
 * tests existed — measured, not supposed.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { ELEMENTAL_VARIANTS, variantBaseOf } from "../../../../src/game/variants";
import { ATTACK_KIND_BY_ID } from "../attackKind";
import { IMPACT_KIND, impactKindOf, halfArcAt, HALF_ARC } from "./spellLooks";
import {
  SPELL_ARCHETYPE, archetypeFor, baseSkillId, elementOf, sideTargetsFor,
  recipeFor, assetFor, ROLES, LOOPING_ROLES, LOOP_SUFFIX, FEEL, TUNE, SpellVfx, SHEETS,
} from "./spellVfx";

type Skill = { id: string };
const skillsOf = (id: string): Skill[] => ((DEFAULT_CONFIG.heroes as Record<string, { skills?: Skill[] }>)[id]?.skills ?? []);
const kindOf = (id: string) => ATTACK_KIND_BY_ID[id] ?? "melee";

describe("an elemental variant casts its BASE's spell in its OWN colour", () => {
  // Not a list of variant ids: the relationship is declared once in
  // variants.ts, and a second copy here would pass on the day it went stale.
  const variants = ELEMENTAL_VARIANTS.filter((v) => (DEFAULT_CONFIG.heroes as Record<string, unknown>)[v.id]);

  it("there are variants to check, and every one has skills", () => {
    // A rule tested over an empty set is not tested. 16 rows today.
    expect(variants.length).toBeGreaterThan(0);
    for (const v of variants) expect(skillsOf(v.id).length, v.id).toBeGreaterThan(0);
  });

  it("every variant skill resolves to the archetype of the base skill it was rewritten from", () => {
    const wrong: string[] = [];
    for (const v of variants) {
      for (const s of skillsOf(v.id)) {
        // The expectation comes from the BASE's row in the table — the only
        // place that archetype is stated — never from a literal written here.
        const suffix = s.id.slice(s.id.indexOf(".") + 1);
        const expected = SPELL_ARCHETYPE[`${v.base}.${suffix}`];
        expect(expected, `${v.base}.${suffix} is missing from SPELL_ARCHETYPE`).toBeTruthy();
        const got = archetypeFor(s.id, kindOf(v.id));
        if (got !== expected) wrong.push(`${s.id}: got ${got}, base says ${expected}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("baseSkillId rewrites a variant id and leaves a base id alone", () => {
    const v = variants[0]!;
    const s = skillsOf(v.id)[0]!;
    const suffix = s.id.slice(s.id.indexOf(".") + 1);
    expect(baseSkillId(s.id)).toBe(`${v.base}.${suffix}`);
    expect(baseSkillId(`${v.base}.${suffix}`)).toBe(`${v.base}.${suffix}`);
    expect(baseSkillId(null)).toBeNull();
  });

  it("the colour is the VARIANT's element, not the base's", () => {
    // Proves the origin: it must equal the element on that variant's own row
    // in ELEMENTAL_VARIANTS, and at least one variant must actually differ
    // from its base — otherwise "takes the variant's element" and "takes the
    // base's element" are the same assertion.
    let differs = 0;
    for (const v of variants) {
      expect(elementOf(v.id), v.id).toBe(v.element);
      if (elementOf(v.id) !== elementOf(v.base)) differs += 1;
    }
    expect(differs, "no variant differs from its base — the check proves nothing").toBeGreaterThan(0);
  });

  it("nightveil is the worked example: mohan's kit, its own colour", () => {
    expect(variantBaseOf("nightveil")).toBe("mohan");
    expect(elementOf("nightveil")).toBe("dark");
    expect(elementOf("mohan")).toBe("light");
    // mohan.eclipse is an AoE spell cast in place. Without baseSkillId this
    // resolves to "impact" from the melee fallback, and the eclipse drew a
    // sword slash on one enemy.
    expect(archetypeFor("nightveil.eclipse", "melee")).toBe(SPELL_ARCHETYPE["mohan.eclipse"]);
    expect(archetypeFor("nightveil.eclipse", "melee")).toBe("column");
  });
});

describe("a cast with no damage still has targets", () => {
  // The render list the scene holds: the fighters standing on the field.
  const field = [
    { id: "ally-0", side: "ally", dead: false },
    { id: "ally-1", side: "ally", dead: false },
    { id: "ally-2", side: "ally", dead: true },
    { id: "enemy-0", side: "enemy", dead: false },
    { id: "enemy-1", side: "enemy", dead: false },
    { id: "enemy-2", side: "enemy", dead: false },
    { id: "enemy-3", side: "enemy", dead: true },
  ];

  it("bless lands on every LIVING ally, including the caster", () => {
    expect(sideTargetsFor("bless", "ally-0", field)).toEqual(["ally-0", "ally-1"]);
  });

  it("column lands on every LIVING enemy — the far side, all of them", () => {
    expect(sideTargetsFor("column", "ally-0", field)).toEqual(["enemy-0", "enemy-1", "enemy-2"]);
  });

  it("selfcast lands on the caster and on nobody else", () => {
    expect(sideTargetsFor("selfcast", "ally-1", field)).toEqual(["ally-1"]);
  });

  it("an ENEMY caster's sides are the other way round", () => {
    expect(sideTargetsFor("bless", "enemy-0", field)).toEqual(["enemy-0", "enemy-1", "enemy-2"]);
    expect(sideTargetsFor("column", "enemy-0", field)).toEqual(["ally-0", "ally-1"]);
  });

  it("an archetype whose targets come from the battle's own requests gets none from here", () => {
    // null, not [] — "ask somewhere else" and "nobody" are different answers,
    // and the scene branches on it.
    for (const arch of ["impact", "shockwave", "projectile", "projectile_aoe"]) {
      expect(sideTargetsFor(arch, "ally-0", field), arch).toBeNull();
    }
  });

  it("every side-wide archetype in the table is one this function answers", () => {
    // Pins the two together: a new bless-like archetype added to
    // SPELL_ARCHETYPE without a rule here would draw nothing, silently.
    const sideWide = new Set(["bless", "column", "selfcast"]);
    const used = new Set(Object.values(SPELL_ARCHETYPE));
    for (const arch of sideWide) {
      expect(used.has(arch), `${arch} is not used by any skill`).toBe(true);
      expect(sideTargetsFor(arch, "ally-0", field), arch).not.toBeNull();
    }
  });
});

describe("the default recipe is today's behaviour, to the sheet", () => {
  // The whole point of the recipe refactor: until somebody overrides
  // something, every cast must resolve to the exact archetype and the exact
  // sheets the hardcoded version drew. These expectations are the keys that
  // were written in the code before it, recorded here once.
  const HARDCODED: Record<string, string | { key: string; frame: number }> = {
    cast: "cast_circle_b",
    trail: { key: "spark", frame: 0 },
    impact: "impact_burst_b",
    ring: "ring_b",
    sparks: { key: "spark", frame: 2 },
    slash: "slash",
    column: "column",
    wave: "ring_a",
  };

  it("every fixed role still names the sheet the old code named", () => {
    const r = recipeFor("memfis.blade-strike", "melee");
    for (const [role, want] of Object.entries(HARDCODED)) {
      expect(assetFor(r, role, "fire"), role).toEqual(
        typeof want === "string" ? { key: want, frame: 0 } : want,
      );
    }
  });

  it("core and flame still follow FEEL, for all eight elements", () => {
    // The old code read FEEL[element].core and picked the flame by the sign of
    // that element's own `rise`. Both are `null` in DEFAULT_ASSETS precisely so
    // that stays true — a literal key there would change what some elements draw.
    const r = recipeFor("ryass.frost-spark", "ranged");
    const elements = Object.keys(FEEL);
    expect(elements.length).toBe(8);
    for (const el of elements) {
      const feel = (FEEL as Record<string, { core: string; rise: number }>)[el]!;
      expect(assetFor(r, "core", el), `${el} core`).toEqual({ key: feel.core, frame: 0 });
      expect(assetFor(r, "flame", el), `${el} flame`).toEqual({
        key: feel.rise < 0 ? "flame_burst_a" : "flame_burst_b", frame: 0,
      });
    }
  });

  it("every skill, base and variant, keeps the archetype it had", () => {
    const wrong: string[] = [];
    for (const [id, h] of Object.entries(DEFAULT_CONFIG.heroes as Record<string, { skills?: { id: string }[] }>)) {
      if (!ATTACK_KIND_BY_ID[id]) continue;
      for (const s of h.skills ?? []) {
        const viaRecipe = recipeFor(s.id, kindOf(id)).archetype;
        const viaTable = archetypeFor(s.id, kindOf(id));
        if (viaRecipe !== viaTable) wrong.push(`${s.id}: recipe ${viaRecipe} vs table ${viaTable}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("the recipe's numbers are TUNE until something overrides them", () => {
    expect(recipeFor("memfis.blade-strike", "melee").tune).toEqual(TUNE);
  });
});

describe("looping is a property of the ROLE, not of the sheet", () => {
  // Before Sprite Lab could swap assets, the two sets never overlapped and a
  // set of sheet names was enough. Now the same sheet can be a looping core in
  // one recipe and a one-shot burst in another.
  const animKey = (role: string, key: string) => (LOOPING_ROLES.has(role) ? `${key}${LOOP_SUFFIX}` : key);

  it("a core loops even when its sheet is a burst, and a burst does not even when its sheet is a core", () => {
    const swapped = recipeFor("ryass.frost-spark", "ranged", {
      assets: { core: "impact_burst_b", impact: "proj_core" },
    });
    const core = assetFor(swapped, "core", "fire")!;
    const impact = assetFor(swapped, "impact", "fire")!;
    expect(core).toEqual({ key: "impact_burst_b", frame: 0 });
    expect(impact).toEqual({ key: "proj_core", frame: 0 });
    expect(animKey("core", core.key)).toBe(`impact_burst_b${LOOP_SUFFIX}`);
    expect(animKey("impact", impact.key)).toBe("proj_core");
  });

  it("only the core loops", () => {
    for (const role of ROLES) expect(LOOPING_ROLES.has(role), role).toBe(role === "core");
  });
});

describe("the battle cannot reach Sprite Lab's overrides", () => {
  // Structural, not behavioural: the battle has no EXPRESSION that could put
  // an override anywhere. recipeFor's third argument is the only door, and the
  // scene's setSpellOverrides is only reachable through the component
  // instance, which Battle.svelte never binds.
  const read = (p: string) => readFileSync(resolve(process.cwd(), "src", p), "utf8");

  it("Battle.svelte never binds the sprite scene and never names the override hooks", () => {
    const battle = read("lib/Battle.svelte");
    expect(battle).toContain("<BattleSpriteScene");
    expect(battle).not.toMatch(/<BattleSpriteScene[^>]*bind:this/);
    expect(battle).not.toContain("setSpellOverrides");
    expect(battle).not.toContain("recipeFor");
  });

  it("the scene holds the overrides itself, written in exactly one place", () => {
    const scene = read("lib/combat/BattleSpriteScene.js");
    expect(scene).toContain("this._spellOverrides");
    expect(scene).toContain("setSpellOverrides(map)");
    expect(scene.match(/_spellOverrides\s*=/g)?.length).toBe(2); // the field, and the setter
  });

  it("Sprite Lab's Spells tab is the only caller of setSpellOverrides", () => {
    expect(read("lib/SpellLab.svelte")).toContain("setSpellOverrides");
    expect(read("lib/SpriteLab.svelte")).not.toContain("setSpellOverrides");
  });
});

describe("the Spells tab talks to no server, and shares the battle's own helpers", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), "src", p), "utf8");
  const lab = read("lib/SpellLab.svelte");

  it("makes no request of any kind", () => {
    for (const forbidden of ["fetch(", "XMLHttpRequest", "/api/", "EventSource", "sendBeacon"]) {
      expect(lab.includes(forbidden), forbidden).toBe(false);
    }
  });

  it("imports the placement and timing helpers rather than copying them", () => {
    expect(lab).toMatch(/import \{[^}]*\boffsetOf\b[^}]*\} from "\.\/combat\/contentOffset"/);
    expect(lab).toMatch(/import \{[^}]*\bswingDurationMs\b[^}]*\} from "\.\/combat\/swingClip"/);
    expect(lab).toMatch(/import \{[^}]*\breleaseFracFor\b[^}]*\} from "\.\/combat\/releaseFrac"/);
    expect(lab).toMatch(/import \{[^}]*\bslotGeom\b[^}]*\} from "\.\/battleFloor"/);
    expect(lab).not.toMatch(/function\s+(offsetOf|swingDurationMs|releaseFracFor|slotGeom)\b/);
    expect(lab).not.toMatch(/const\s+(offsetOf|swingDurationMs|releaseFracFor|slotGeom)\s*=/);
  });

  it("and the battle imports the same four — one module each, two importers", () => {
    const battle = read("lib/Battle.svelte");
    expect(battle).toMatch(/import \{[^}]*\boffsetOf\b[^}]*\} from "\.\/combat\/contentOffset"/);
    expect(battle).toMatch(/import \{[^}]*\bswingDurationMs\b[^}]*\} from "\.\/combat\/swingClip"/);
    expect(battle).toMatch(/import \{[^}]*\breleaseFracFor\b[^}]*\} from "\.\/combat\/releaseFrac"/);
    expect(battle).not.toMatch(/function\s+(offsetOf|swingDurationMs|manifestOffsetFor)\b/);
    expect(battle).not.toMatch(/const\s+(offsetOf|releaseFracFor)\s*=/);
  });
});

describe("the bench aims by the OVERRIDDEN archetype, not by the skill's targetType", () => {
  // targetsOf() lives in SpellLab.svelte's instance scope, so the rule is read
  // out of the file. The alternative is exporting a one-purpose helper from a
  // .svelte file, or not testing it at all — and the rule is the whole point:
  // mesna.war-roar is `targetType: self`, and overriding it to projectile_aoe has
  // to shoot at every enemy standing there, or an override cannot be tried.
  const lab = readFileSync(resolve(process.cwd(), "src", "lib/SpellLab.svelte"), "utf8");
  const rule = lab.slice(lab.indexOf("function targetsOf("), lab.indexOf("let problem ="));

  it("there is a rule to read", () => {
    expect(rule.length).toBeGreaterThan(200);
  });

  it("the archetype only decides once an archetype override exists", () => {
    expect(lab).toContain("const overridden = !!overrides[skillId]?.archetype;");
    expect(rule).toContain("if (!overridden) {");
    // the un-overridden half still reads the game's own targetType
    expect(rule).toContain('tt === "self"');
    expect(rule).toContain('tt === "all-enemies"');
  });

  it("selfcast aims at the caster, bless at the living allies, single at the picked enemy", () => {
    expect(rule).toContain('if (arch === "selfcast") return { ids: [casterUnitId], friendly: true');
    expect(rule).toContain('if (arch === "bless") return { ids: friends, friendly: true');
    expect(rule).toContain('if (arch === "projectile" || arch === "impact")');
    expect(rule).toContain("return { ids: picked ? [picked] : []");
  });

  it("and everything else — projectile_aoe, shockwave, column — falls through to every living enemy", () => {
    const tail = rule.slice(rule.lastIndexOf("return {"));
    expect(tail).toContain("ids: foes");
    expect(tail).toContain("friendly: false");
    for (const arch of ["projectile_aoe", "shockwave", "column"]) {
      // none of the three is singled out earlier, so each reaches the tail
      expect(rule.includes(`arch === "${arch}"`), arch).toBe(false);
    }
  });

  it("an empty target set stops the cast and says why in the panel", () => {
    expect(lab).toContain("problem = aim.problem;");
    expect(lab).toContain("if (aim.problem) return;");
    expect(lab).toContain('{#if problem}<span class="warn">{problem}</span>{/if}');
  });

  it("mesna.war-roar is the worked example: self by the game, every enemy once overridden", () => {
    const mesna = (DEFAULT_CONFIG.heroes as Record<string, { skills?: { id: string; targetType: string }[] }>)["mesna"];
    expect(mesna?.skills?.find((s) => s.id === "mesna.war-roar")?.targetType).toBe("self");
    expect(recipeFor("mesna.war-roar", "melee").archetype).toBe("selfcast");
    expect(recipeFor("mesna.war-roar", "melee", { archetype: "projectile_aoe" }).archetype).toBe("projectile_aoe");
  });
});

// round 4: Mohan's slashes are the whole cut, centred, cut to HALF of the circle down the middle - a D for spell 1
describe("a slash drawn as half of the circle", () => {
  let lastMade: { tint: number; sx: number | null }[] = [];
  function draw(fromLeft: boolean, upperOnly: boolean) {
    const made: { y: number; flip: boolean | null; crop: number[] | null; sx: number | null; sy: number | null; tint: number }[] = [];
    lastMade = made;
    const self = {
      t: { critScale: 1.35 },
      _role: () => ({ key: "vfx_slash", anim: "vfx_slash" }),
      _once: (_r: unknown, _x: number, y: number, _sc: number, _d: number, _t: number, tweak: (s: unknown) => void) => {
        const s = {
          flip: null as boolean | null, crop: null as number[] | null, sx: null as number | null, sy: null as number | null,
          setFlipX(v: boolean) { s.flip = v; }, setCrop(...a: number[]) { s.crop = a; }, setScale(x: number, y: number) { s.sx = x; s.sy = y; }, setAlpha() {},
        };
        tweak(s);
        made.push({ y, flip: s.flip, crop: s.crop, sx: s.sx, sy: s.sy, tint: _t });
      },
    };
    SpellVfx.prototype.slashAt.call(self, { x: 500, gx: 500, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 }, fromLeft, 0xff7a2a, false, upperOnly);
    return made[0]!;
  }

  it("the right half: the cut's '(' half mirrored by its scale to ')' - the arc right, the straight side through the target", () => {
    const right = draw(false, true);
    expect(right.flip, "never flipX: Phaser crops a flipped sprite on the wrong side").toBe(false);
    expect(right.crop, "the whole height, the bulge half of the frame").toEqual([0, 0, SHEETS.slash.w / 2, SHEETS.slash.h]);
    expect(right.sx, "mirrored").toBeLessThan(0);
    expect(right.sy).toBeGreaterThan(0);
    // round 6: laid through the body (spellLooks.ts halfArcAt), its arc centred on the body's height
    expect(right.y).toBeCloseTo(halfArcAt({ x: 500, bodyY: 525, bodyH: 150 }, false).y, 6);
  });

  it("the left half: the cut '(' as it is, its bulge half", () => {
    const left = draw(true, true);
    expect([left.flip, left.crop]).toEqual([false, [0, 0, SHEETS.slash.w / 2, SHEETS.slash.h]]);
    expect(left.sx, "not mirrored").toBeGreaterThan(0);
  });

  // 2026-10-08, the developer: Mohan's half circles "more pronounced"
  it("a half is drawn bolder: bigger than a whole cut, and again in white over the element, mirrored the same", () => {
    draw(false, true);
    expect(lastMade.map((m) => m.tint)).toEqual([0xff7a2a, 0xffffff]);
    expect(lastMade.every((m) => (m.sx ?? 0) < 0), "both mirrored").toBe(true);
    // round 6: sized by the struck body (HALF_ARC.heightOfBody of it), the white copy 0.92 of it
    expect(Math.abs(lastMade[0]!.sx!)).toBeCloseTo((150 * HALF_ARC.heightOfBody) / HALF_ARC.heightPx, 6);
    expect(Math.abs(lastMade[1]!.sx!) / Math.abs(lastMade[0]!.sx!)).toBeCloseTo(0.92, 6);
    draw(true, false);
    expect(lastMade, "a whole cut: once").toHaveLength(1);
  });

  // round 6, the developer: "the half circles are too far outside the monster - the arc must pass through the target's
  // body, for every element and every size of monster (small, middle, the boss)"
  it("the arc passes through the body: its bulge inside the body, as tall as the body, its ends just beyond it - any size", () => {
    for (const bodyH of [60, 100, 150, 240]) for (const fromLeft of [true, false]) for (const crit of [false, true]) {
      const slot = { x: 500, bodyY: 400, bodyH };
      const a = halfArcAt(slot, fromLeft, crit);
      const half = bodyH * 0.22; // the body's half width on screen, about
      expect(Math.abs(a.apexX - slot.x), `${bodyH} ${fromLeft}: the bulge inside the body`).toBeLessThan(half);
      expect(Math.sign(a.apexX - slot.x), "on its own side").toBe(fromLeft ? -1 : 1);
      expect(Math.sign(a.chordX - slot.x), "its ends on the other").toBe(fromLeft ? 1 : -1);
      expect(Math.abs(a.chordX - slot.x), "just beyond the body, not far out").toBeLessThan(bodyH * 0.35);
      expect(a.ry * 2, "about the body's height").toBeCloseTo(bodyH * HALF_ARC.heightOfBody * (crit ? HALF_ARC.crit : 1), 6);
    }
  });

  it("a whole cut is not cropped", () => {
    expect(draw(true, false).crop).toBeNull();
    expect(draw(true, false).y).toBe(525);
  });
});

describe("every spell lands the way what struck it lands (spellLooks.ts IMPACT_KIND)", () => {
  it("has a row for every skill in the archetype table, and no other", () => {
    expect(Object.keys(IMPACT_KIND).sort()).toEqual(Object.keys(SPELL_ARCHETYPE).filter((id) => {
      // a skill that strikes nobody has no landing: a battle cry, a heal, a blessing
      const arch = SPELL_ARCHETYPE[id as keyof typeof SPELL_ARCHETYPE];
      return arch !== "bless" && arch !== "selfcast";
    }).sort());
  });

  it("arrows pierce, fists and shovels thump, blades cut, casters' spells are magic", () => {
    expect(["longbo.longshot", "flena.split-arrow"].map((id) => IMPACT_KIND[id])).toEqual(["pierce", "pierce"]);
    expect(["feekin.iron-fist", "gravedigger.grave-slam", "skeleton.skull-bash", "hanca.cannon-shot"].map((id) => IMPACT_KIND[id]))
      .toEqual(["blunt", "blunt", "blunt", "blunt"]);
    expect(["deathknight.doom-blade", "memfis.blade-strike"].map((id) => IMPACT_KIND[id])).toEqual(["slash", "slash"]);
    expect(["mesna.axe-swing", "mesna.rending-cleave"].map((id) => IMPACT_KIND[id]), "Mesna's axe cuts on a slant (round 3)").toEqual(["cut", "cut"]);
    expect(["dagerna.twin-fangs", "dagerna.shadow-rend"].map((id) => IMPACT_KIND[id]), "Dagerna's knives cut across").toEqual(["cut", "cut"]);
    expect(["grayet.arcane-bolt", "witch.hex-bolt", "lena.smite"].map((id) => IMPACT_KIND[id])).toEqual(["magic", "magic", "magic"]);
  });

  it("the zombie hits with its fists, all three spells", () => {
    expect(["zombie.rotten-claw", "zombie.rotting-bite", "zombie.feral-lunge"].map((id) => IMPACT_KIND[id])).toEqual(["blunt", "blunt", "blunt"]);
  });

  it("a variant lands as its base, and a skill with no row as its attack kind", () => {
    expect(impactKindOf(baseSkillId("nightveil.moon-slash"), "melee")).toBe("slash");
    expect(impactKindOf("nobody.new-skill", "ranged")).toBe("magic");
    expect(impactKindOf("nobody.new-skill", "melee")).toBe("blunt");
  });
});
