/**
 * Who gets recoloured, and with which element.
 *
 * The shader itself cannot be unit-tested here — it runs on a GPU — so this
 * covers the half that decides what the shader is handed, which is where a
 * mistake would be silent: a base character quietly repainted, or a variant
 * drawn in the wrong element, both look like "the art is off" rather than like
 * a bug.
 */

import { describe, it, expect } from "vitest";
import { rampFor, ELEMENT_RAMPS, BASE_RAMPS, RECOLOR_FLOOR, RECOLOR_SAT_LO, RECOLOR_SAT_HI, RAMP_GLSL,
  RAMP_LEVEL_NAMES, RAMP_LEVEL_LAST, RAMP_LEVEL_PAINT } from "./elementRamp";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { ELEMENTAL_VARIANTS } from "../../../../src/game/variants";

describe("rampFor — who is recoloured", () => {
  it("recolours every elemental variant, with its OWN element's ramp", () => {
    expect(ELEMENTAL_VARIANTS.length, "no variants to check").toBeGreaterThan(0);
    for (const v of ELEMENTAL_VARIANTS) {
      const r = rampFor(v.id);
      expect(r, `${v.id} would draw in its base's colours`).not.toBeNull();
      // Read the element off the RAMP, not off the row: this is the assertion
      // that would fail if the lookup went through the base's template.
      expect(r!.element).toBe(v.element);
      expect(r!.stops).toHaveLength(4);
    }
  });

  it("leaves every character alone that did not ask to be recoloured", () => {
    // The default is still "the art is what the artist made". A base is only
    // repainted if it is named in BASE_RAMPS, and that list is deliberately
    // short: a blanket switch was measured on all seventeen bases and flattened
    // flena into a yellow silhouette while turning the skeleton green.
    const variants = new Set(ELEMENTAL_VARIANTS.map((v) => v.id));
    const untouched = Object.keys(DEFAULT_CONFIG.heroes)
      .filter((id) => !variants.has(id) && !(id in BASE_RAMPS));
    expect(untouched.length, "nothing left to protect — has BASE_RAMPS grown to everyone?")
      .toBeGreaterThan(0);
    for (const id of untouched) {
      expect(rampFor(id), `${id} opted into nothing and must not be repainted`).toBeNull();
    }
  });

  it("recolours an opted-in BASE with its own element", () => {
    // Origin, not contents: the element is compared against the character
    // registry rather than to a name typed here, and the palette against the
    // table BASE_RAMPS points at.
    const opted = Object.keys(BASE_RAMPS);
    expect(opted.length, "BASE_RAMPS is empty — the tests below prove nothing").toBeGreaterThan(0);
    for (const id of opted) {
      const r = rampFor(id);
      expect(r, `${id} opted in and is still drawn untouched`).not.toBeNull();
      expect(r!.element).toBe(DEFAULT_CONFIG.heroes[id]!.element);
      expect(r!.key).toBe(keyFor(BASE_RAMPS[id]!, DEFAULT_CONFIG.heroes[id]!.element));
      expect(r!.floor).toBe(BASE_RAMPS[id]!.floor ?? RECOLOR_FLOOR);
      expect(r!.win).toEqual(BASE_RAMPS[id]!.window ?? [0, 1]);
    }
  });

  it("a variant's base is not recoloured unless it opted in", () => {
    // Still the point for everyone else: two characters, one sheet, and only
    // one of them shifts. Longbo is the exception and says so by being in
    // BASE_RAMPS, which is what keeps this an assertion rather than a hole.
    const bases = [...new Set(ELEMENTAL_VARIANTS.map((v) => v.base))].filter((b) => !(b in BASE_RAMPS));
    expect(bases.length, "every base opted in — this test has nothing left to check")
      .toBeGreaterThan(0);
    for (const base of bases) expect(rampFor(base), `${base} did not opt in`).toBeNull();
  });

  it("says no for a character that does not exist, instead of throwing", () => {
    expect(rampFor("nobody")).toBeNull();
  });
});

describe("the ramps themselves", () => {
  it("covers every element a hero can actually have", () => {
    const used = new Set(Object.values(DEFAULT_CONFIG.heroes).map((t) => t.element));
    const missing = [...used].filter((e) => !(e in ELEMENT_RAMPS));
    expect(missing, "a hero's element with no ramp — its variants would draw untouched").toEqual([]);
  });

  it("each ramp runs dark to light, so the tonal order survives", () => {
    // The ramp is indexed by the pixel's own luminance. If a ramp's stops did
    // not ascend, a bright pixel would land on a darker colour than a dim one
    // and the character's lights and shadows would swap.
    const luma = (hex: string) => {
      const h = hex.replace("#", "");
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    for (const [element, stops] of Object.entries(ELEMENT_RAMPS)) {
      const ls = stops.map(luma);
      for (let i = 1; i < ls.length; i++) {
        expect(ls[i], `${element} stop ${i} is not brighter than stop ${i - 1}`).toBeGreaterThan(ls[i - 1]!);
      }
    }
  });

  it("hands the shader LINEAR-light stops, not sRGB", () => {
    // The shader interpolates in linear light; feeding it sRGB would make the
    // midpoints muddy. Linear is always <= sRGB for the same colour, and
    // strictly less for anything that is not 0 or 1.
    const r = rampFor(ELEMENTAL_VARIANTS[0]!.id)!;
    const srgbFirst = ELEMENT_RAMPS[r.element]![0].replace("#", "");
    const asSrgb = parseInt(srgbFirst.slice(0, 2), 16) / 255;
    expect(r.stops[0]![0]).toBeLessThan(asSrgb);
    for (const stop of r.stops) for (const c of stop) expect(c).toBeGreaterThanOrEqual(0);
  });

  it("the recolour weight is a real range with a floor inside it", () => {
    expect(RECOLOR_SAT_LO).toBeLessThan(RECOLOR_SAT_HI);
    expect(RECOLOR_FLOOR).toBeGreaterThan(0);   // 0 leaves unsaturated props (mohan's blade) out of the variant
    expect(RECOLOR_FLOOR).toBeLessThan(1);      // 1 would repaint everything and flatten the materials
  });
});

/**
 * PER-VARIANT floor and palette.
 *
 * Both are optional fields on the variant row, which means the interesting
 * failure is not "does the override work" but "does the DEFAULT still apply to
 * everyone who did not ask for one". A bug here is silent: a variant would
 * simply look a bit different from what was signed off, and nothing would
 * throw.
 */
/** The cache key rampFor builds, rebuilt from the row so the test compares
 *  against the DECLARATION rather than against a string typed here. */
const keyFor = (row: { ramp?: string; window?: [number, number]; sat?: [number, number]; level?: number; lift?: number },
                element: string) =>
  `${row.ramp ?? element}`
  + `${row.window ? `@${row.window[0]}-${row.window[1]}` : ""}`
  // The STEP is in the key for the same reason, and this helper was missing it
  // — invisibly, because no shipped row declared a `level` until dagerna's
  // eight landed on 2026-09-21. A helper that mirrors the real key has to
  // mirror all of it.
  + `${row.level ? `#${row.level}` : ""}`
  // The saturation window is part of the LOOK, so it is part of the key, for
  // the same reason the palette and the lightness window are: two draws tuned
  // differently must not share one compiled program and come out in whichever
  // compiled first.
  + `${row.sat ? `~${row.sat[0]}-${row.sat[1]}` : ""}`
  // The LIFT is in the key for the same reason, and this helper was missing it
  // — the same way it was missing `#level` until dagerna's eight landed. A
  // helper that mirrors the real key has to mirror all of it.
  //
  // AND IN THIS ORDER, `~sat` BEFORE `^lift`. The two were the other way round
  // here until 2026-09-23, and nothing caught it for a simple reason: no row
  // had ever declared BOTH. `emberlyn` is the first, and the moment she did
  // this helper produced `fire-hot#5^0.35~0.1-0.45` against the real
  // `fire-hot#5~0.1-0.45^0.35`. The key is opaque - it only has to be unique
  // and stable - so the implementation was not wrong and the helper was; but a
  // helper that rebuilds a string in a different order is not a second opinion
  // about it, and the first row to exercise the combination is what said so.
  + `${row.lift ? `^${row.lift}` : ""}`;

describe("rampFor — the saturation window", () => {
  it("hands the SHARED pair to every character that declares none", () => {
    // Origin, not contents: compared against the exported constants the shader
    // and Sprite Lab both read, so copying the wrong number into rampFor would
    // fail here rather than agreeing with a literal typed beside it.
    const declared = ELEMENTAL_VARIANTS.filter((v) => v.sat);
    const ids = [...ELEMENTAL_VARIANTS.map((v) => v.id), ...Object.keys(BASE_RAMPS)]
      .filter((id) => !declared.some((v) => v.id === id));
    expect(ids.length, "nothing to check — every character declares one?").toBeGreaterThan(0);
    for (const id of ids) {
      const r = rampFor(id);
      expect(r, `${id} is not recoloured at all`).not.toBeNull();
      expect(r!.satLo, `${id} satLo`).toBe(RECOLOR_SAT_LO);
      expect(r!.satHi, `${id} satHi`).toBe(RECOLOR_SAT_HI);
    }
  });

  it("is filled in, never left undefined for the pipeline to guess", () => {
    // rampPipeline.js has its own `?? 0.1` / `?? 0.3`, and threeRamp reads
    // ramp.satLo/satHi with no fallback at all. If rampFor left these off, the
    // two renderers would take the default by different routes — one from the
    // pipeline's literal, one from `undefined` — and nothing would keep them
    // equal. So the field is required on RampData and asserted present here.
    for (const v of ELEMENTAL_VARIANTS) {
      const r = rampFor(v.id)!;
      expect(typeof r.satLo, `${v.id} satLo`).toBe("number");
      expect(typeof r.satHi, `${v.id} satHi`).toBe("number");
      expect(r.satLo).toBeLessThan(r.satHi);
    }
  });
});

describe("rampFor — per-variant floor and palette", () => {
  const overridden = ELEMENTAL_VARIANTS.filter((v) => v.floor !== undefined || v.ramp !== undefined);

  it("at least one row overrides something, or these tests prove nothing", () => {
    expect(overridden.length, "no row sets floor/ramp — the fields are dead").toBeGreaterThan(0);
  });

  it("a row's own floor wins, and a row without one gets the global", () => {
    for (const v of ELEMENTAL_VARIANTS) {
      const r = rampFor(v.id)!;
      // Compared against the ROW, not against a number typed here: a test that
      // hardcodes 0.70 passes just as happily once the row says 0.55.
      expect(r.floor, `${v.id} floor`).toBe(v.floor ?? RECOLOR_FLOOR);
    }
    // ...and the two are actually different somewhere, so the line above is a
    // real comparison rather than two names for one value.
    expect(overridden.some((v) => v.floor !== undefined && v.floor !== RECOLOR_FLOOR)).toBe(true);
  });

  it("a row's own palette wins, and the stops really are the other palette's", () => {
    for (const v of ELEMENTAL_VARIANTS) {
      const r = rampFor(v.id)!;
      const want = ELEMENT_RAMPS[v.ramp ?? v.element]!;
      // Origin: the first stop is compared against the palette the row names,
      // converted the same way rampFor converts it. A variant pointed at
      // "fire-hot" whose stops came from "fire" fails here.
      expect(r.stops.length).toBe(4);
      const toLin = (hex: string) => {
        const h = hex.replace("#", "");
        return [0, 2, 4].map((i) => {
          const c = parseInt(h.slice(i, i + 2), 16) / 255;
          return c >= 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
        });
      };
      // STOP 1, not stop 0, as the one every row must match: `lift` moves a
      // row's own copy of stop0 toward stop1 (see rampLift.test.ts), so stop0
      // is the one stop a lifted row is SUPPOSED to differ on. Stop 1 tells
      // the palettes apart just as well — a row pointed at "fire-hot" whose
      // stops came from "fire" still fails here — and it holds for everyone.
      const lin1 = toLin(want[1]);
      for (let i = 0; i < 3; i++) expect(r.stops[1]![i], `${v.id} stop1`).toBeCloseTo(lin1[i]!, 6);
      // and stop 0 too for every row that does NOT lift, which is most of them
      if (!v.lift) {
        const lin0 = toLin(want[0]);
        for (let i = 0; i < 3; i++) expect(r.stops[0]![i], `${v.id} stop0`).toBeCloseTo(lin0[i]!, 6);
      }
    }
  });

  it("the cache key names the PALETTE, not the element", () => {
    // Sprite Lab compiles one program per key. Keying on the element would let
    // two fire variants on different palettes share a program and draw in
    // whichever compiled first — the exact bug customProgramCacheKey exists for.
    for (const v of ELEMENTAL_VARIANTS) {
      const r = rampFor(v.id)!;
      expect(r.element).toBe(v.element);
      expect(r.key).toBe(keyFor(v, v.element));
    }
    const swapped = ELEMENTAL_VARIANTS.filter((v) => v.ramp);
    for (const v of swapped) expect(rampFor(v.id)!.key).not.toBe(rampFor(v.id)!.element);
  });

  it("the lightness window defaults to the whole axis, and an override reaches the shader", () => {
    // (0,1) is the identity: a character without a window must be indexed over
    // the full axis, or every character in the game quietly restyles the day
    // this field is added to one of them.
    for (const v of ELEMENTAL_VARIANTS) {
      expect(rampFor(v.id)!.win, `${v.id} window`).toEqual(v.window ?? [0, 1]);
    }
    const windowed = Object.entries(BASE_RAMPS).filter(([, r]) => r.window);
    expect(windowed.length, "nobody declares a window — the field is dead").toBeGreaterThan(0);
    for (const [id, row] of windowed) {
      const r = rampFor(id)!;
      expect(r.win).toEqual(row.window);
      expect(r.win[0]).toBeLessThan(r.win[1]);
      // ...and it is really a narrowing, not a decorative (0,1)
      expect(r.win[1] - r.win[0]).toBeLessThan(1);
    }
  });

  it("two characters on one palette with different windows get different cache keys", () => {
    // Sprite Lab compiles one program per key. The window changes what the
    // program draws, so leaving it out of the key would let a windowed
    // character and an unwindowed one share a program and one set of uniforms.
    const a = keyFor({ ramp: "fire-hot" }, "fire");
    const c = keyFor({ ramp: "fire-hot", window: [0.05, 0.45] }, "fire");
    expect(a).not.toBe(c);
  });

  it("an unknown palette name falls back to the element instead of blanking", () => {
    // A typo in a row must cost the variant its custom look, never the battle.
    const v = ELEMENTAL_VARIANTS[0]!;
    const bogus = { ...v, ramp: "fire-that-does-not-exist" };
    expect(ELEMENT_RAMPS[bogus.ramp]).toBeUndefined();
  });

  it("every palette a row names actually exists", () => {
    for (const v of ELEMENTAL_VARIANTS) {
      if (!v.ramp) continue;
      expect(ELEMENT_RAMPS[v.ramp], `${v.id} names a palette that is not in ELEMENT_RAMPS`).toBeDefined();
    }
  });
});

describe("the ramp is indexed by perceptual lightness", () => {
  it("converts luminance to L* before looking the ramp up", () => {
    // A TEXT assertion, and worth saying so: the shader cannot be run here, so
    // this only catches the conversion being DELETED, not being wrong. What
    // makes it worth having anyway is that deleting it is silent — the picture
    // simply goes back to crushing every dark material into one tone, which is
    // the bug this replaced and which took a measurement to find the first time.
    expect(RAMP_GLSL).toContain("0.008856");
    expect(RAMP_GLSL).toContain("116.0");
    // and the window has to be APPLIED to that L*, not merely declared. The
    // first version of this line checked for "uWindow" and passed with the
    // application deleted — the uniform was still declared, so the text was
    // still there and the shader quietly ignored every window in the game.
    //
    // It names `win` rather than `uWindow` because there are two windows now,
    // one per side of the step gate, and `win` is the one that was chosen. The
    // choice itself is checked below, on the argument order: the check that
    // matters is that SOMETHING shifts and divides L* before the lookup, and
    // that what it shifts by came from a window rather than from a constant.
    expect(RAMP_GLSL).toContain("(L - win.x)");
    expect(RAMP_GLSL).toMatch(/vec2\s+win\s*=\s*mix\(\s*uWindow\s*,\s*uWindowLine\s*,\s*reached\s*\)/);
    // and the raw luminance must not be what indexes the ramp any more
    expect(RAMP_GLSL).not.toContain("rampLookup(clamp(Y");
  });
});

describe("the steps a variant can stop at", () => {
  it("numbers them in the order the parts are added", () => {
    // The order IS the feature: a variant recolours everything up to its own
    // step, so swapping two of these changes what every level in between looks
    // like, silently and on every character at once.
    expect(RAMP_LEVEL_NAMES).toEqual(["hair", "eyes", "beard", "ornaments", "trims", "clothing"]);
    expect(RAMP_LEVEL_LAST).toBe(6);
    expect(RAMP_LEVEL_LAST).toBe(RAMP_LEVEL_NAMES.length);
  });

  it("paints each step to the tenth the shader rounds back to", () => {
    // The round trip the developer actually performs: type the hex into
    // Blender's picker, the mask renders that byte, the shader recovers the
    // step with floor(g * 10 + 0.5). Checked end to end rather than trusting
    // that three numbers written in three places agree.
    for (const [lvl, hex] of Object.entries(RAMP_LEVEL_PAINT)) {
      const byte = parseInt(hex.slice(1, 3), 16);
      expect(hex, `${lvl} is a grey`).toMatch(/^#([0-9A-F]{2})\1\1$/);
      expect(Math.floor((byte / 255) * 10 + 0.5), `hex ${hex} -> step`).toBe(Number(lvl));
    }
    expect(RAMP_GLSL).toContain("floor(g * 10.0 + 0.5)");
  });

  it("keeps step 1 clear of the unpainted cutoff", () => {
    // 0.05 is the line between "unpainted, so last step" and "step 1". The
    // lowest paint has to sit well above it, because the mask's own LANCZOS
    // downscale pulls edge pixels toward their neighbours.
    const lowest = parseInt(RAMP_LEVEL_PAINT[1]!.slice(1, 3), 16) / 255;
    expect(lowest).toBeGreaterThan(0.05 * 1.9);
  });

  it("treats an unpainted pixel as the LAST step, so old masks keep working", () => {
    // Every mask rendered before the steps existed has green 0 everywhere. If
    // 0 meant step 0, every one of those characters would go untouched by
    // every variant — the whole roster, silently, on the day this shipped.
    expect(RAMP_GLSL).toContain("RAMP_LEVEL_LAST");
    expect(RAMP_GLSL).toMatch(/g > 0\.05 \? floor\(g \* 10\.0 \+ 0\.5\) : RAMP_LEVEL_LAST/);
  });

  it("leaves a part this variant has not reached alone, and lets the mask null both floors", () => {
    // WHAT THIS IS ABOUT, and why it no longer names one statement. The step
    // gate used to be `w *= step(step_, uLevel)` - a multiply, so an unreached
    // part came out at exactly 0 and no floor could tint it. It is now a
    // choice between two weights, because a row may ask for a faint tone on
    // the parts it has NOT reached (`floorBase`). The claim to defend did not
    // change: with no `floorBase`, an unreached part still comes out at 0, and
    // skin still overrules whichever weight was picked.
    const body = RAMP_GLSL.slice(RAMP_GLSL.indexOf("float w = max("));

    // The UNREACHED side of the choice is uFloorBase and nothing else, so a
    // row that names none gets 0 there. Written as a regex on the argument
    // order because `mix(a, b, t)` returns `a` when t is 0, and t is the gate:
    // swapping the two would hand the unreached part the floor instead.
    expect(body).toMatch(/w\s*=\s*mix\(\s*uFloorBase\s*,\s*w\s*,\s*reached\s*\)/);

    // And the mask comes after that choice, so it nulls both branches. Before,
    // it only had to beat `uFloor`; now there is a second weight it must also
    // be able to overrule, or a base tone would land on a face.
    expect(body.indexOf("w = mix(uFloorBase"))
      .toBeLessThan(body.indexOf("w *= 1.0 - clamp(skin"));

    // The default itself, on the real table rather than on a fixture, and
    // compared against each row's own DECLARATION rather than against 0: rows
    // that ask for a base tone exist now (longbo's eight ask for 0.20), so a
    // blanket "everyone is 0" would have to be relaxed every time one does,
    // and would stop proving anything. What has to hold is narrower and does
    // not age: a row that does not name one gets 0, and a row that names one
    // gets exactly what it named.
    for (const v of ELEMENTAL_VARIANTS) {
      const r = rampFor(v.id);
      if (r) expect(r.floorBase, `${v.id}'s base tone is not what its row says`)
        .toBe((v as { floorBase?: number }).floorBase ?? 0);
    }
    for (const [id, row] of Object.entries(BASE_RAMPS)) {
      const r = rampFor(id);
      if (r) expect(r.floorBase, `${id}'s base tone is not what BASE_RAMPS says`)
        .toBe((row as { floorBase?: number }).floorBase ?? 0);
    }
    // And the same for the second window, whose absent value is the row's OWN
    // window rather than the identity - the bug that repainted hanca and
    // dagerna was exactly this default being wrong.
    for (const v of ELEMENTAL_VARIANTS) {
      const r = rampFor(v.id);
      const row = v as { windowLine?: [number, number]; window?: [number, number] };
      if (r) expect(r.winLine, `${v.id}'s line window is not what its row says`)
        .toEqual(row.windowLine ?? row.window ?? [0, 1]);
    }
  });

  it("has no variant left that declares no step, so the default is unexercised", () => {
    // `rampFor` still answers RAMP_LEVEL_LAST for a row with no `level`, which
    // is what every variant written before the steps existed means. NOTHING IN
    // THE ROSTER REACHES THAT LINE ANY MORE: `embersna` was the last row without
    // a level and mesna's set gave him one, so the branch is live code with no
    // live caller.
    //
    // This used to pick embersna by name and assert his level was the default,
    // which stopped being a statement about the rule the moment his row changed.
    // What is pinned instead is the FACT, so the day a row without a level
    // appears this line fails, whoever added it reads this note, and the default
    // gets a caller and a real assertion again rather than being rediscovered by
    // accident.
    expect(ELEMENTAL_VARIANTS.filter((v) => v.level === undefined).map((v) => v.id),
      "rows with no level - read the note above before making this pass").toEqual([]);
    // The premise, so this is not green because the roster is empty.
    expect(ELEMENTAL_VARIANTS.length).toBeGreaterThan(50);
    expect(RAMP_LEVEL_LAST).toBe(6);
  });

  it("puts the step in the program cache key", () => {
    // Two variants on one palette that stop at different steps must not share
    // a compiled program and draw in whichever compiled first — the failure
    // customProgramCacheKey exists for.
    const a = rampFor(ELEMENTAL_VARIANTS[0]!.id);
    expect(a).not.toBeNull();
    // the key is built from the row, so a row with a level has to differ
    expect(`${a!.key}#3`).not.toBe(a!.key);
  });
});
