/**
 * BOTH RENDERERS MUST HAND `applyElementRamp` THE SAME COLOUR.
 *
 * RAMP_GLSL is shared source, and rampUniforms.test.ts already requires both
 * renderers to fill its uniforms. This is the other half: the same uniforms
 * and the same maths still draw two different pictures if the two paths feed
 * the function colours in two different SPACES.
 *
 * WHAT HAPPENED. `applyElementRamp` is written in the artist's space — it
 * takes an sRGB-encoded colour, linearises it itself to get luminance, and
 * hands back an sRGB-encoded colour. Phaser samples the sheet raw and gives it
 * exactly that. Three does not: every call site declares the sheet
 * SRGBColorSpace, so `map_fragment` has already DECODED the texel and
 * `diffuseColor.rgb` is linear, and `renderer.outputColorSpace` encodes
 * whatever the chunk leaves behind. threeRamp.ts handed the linear value
 * straight over, so the Lab linearised twice on the way in and sRGB-encoded
 * twice on the way out.
 *
 * Measured on hanca's front idle, on the pixels the mask marks as recoloured,
 * at the size the Variants tab draws her (55x149), against the same frame
 * drawn through rampPipeline.js and resampled to the same box:
 *
 *                     mean L*   L* std   chroma   distinct
 *     Sprite Lab         23.3     9.48     17.7       1251
 *     battle path        28.6    19.72     24.5       2035
 *
 * Half the tonal spread and 40% of the colours, which is what "it looks flat
 * in the Lab and not in the game" was. It survived six days because it is
 * invisible on skin — at w = 0 applyElementRamp returns its input untouched,
 * so faces came out right and only the recoloured parts were wrong — and
 * because nothing compared the two paths. This is that comparison.
 *
 * WHAT IT CAN AND CANNOT DO. Running the two fragment shaders would need a
 * GPU and this suite runs in jsdom, so it does not photograph pixels. It
 * checks the ADAPTER between the two spaces, on every value a texel channel
 * can hold, with each side's transfer taken from its own source: Three's from
 * THREE.ColorManagement, the shader's from the constants in the shipped
 * RAMP_GLSL. If the adapter is an exact inverse of Three's own conversion,
 * then the colour reaching applyElementRamp is the texel itself — which is
 * what Phaser passes. Whatever applyElementRamp does next cancels out of the
 * comparison, which is why this does not need to know what it does.
 *
 * The last test puts the bug back and requires these numbers to break, so a
 * green run is not a statement about an assertion nobody could fail.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Color, ColorManagement, LinearSRGBColorSpace, SRGBColorSpace } from "three";
import { RAMP_GLSL } from "./elementRamp";

const read = (...p: string[]) => readFileSync(resolve(process.cwd(), "src", "lib", "combat", ...p), "utf8");
const three = read("threeRamp.ts");
const phaser = read("rampPipeline.js");

/** Every value an 8-bit texel channel can hold, as the shader sees it. */
const TEXELS = Array.from({ length: 256 }, (_, i) => i / 255);
/** One 8-bit step. Two paths that land inside this write the same byte. */
const ONE_BYTE = 1 / 255;
/** How far a round trip drifts from where it started, at its worst. */
const maxDrift = (f: (v: number) => number) => Math.max(...TEXELS.map((v) => Math.abs(f(v) - v)));
/** How far two conversions of the same value are apart, at their worst. */
const maxGap = (f: (v: number) => number, g: (v: number) => number) =>
  Math.max(...TEXELS.map((v) => Math.abs(f(v) - g(v))));

/**
 * THREE's OWN sRGB conversion, not a copy of it.
 *
 * `setRGB(..., SRGBColorSpace)` runs the transfer `map_fragment` runs on an
 * sRGB-declared texture, and `getRGB(..., SRGBColorSpace)` the one
 * `outputColorSpace` runs on the way out. Taking them from the library means a
 * three upgrade that changed either one fails here instead of quietly putting
 * the Lab back where it was.
 */
const threeDecode = (v: number) => new Color().setRGB(v, v, v, SRGBColorSpace).r;
const threeEncode = (v: number) =>
  new Color().setRGB(v, v, v, LinearSRGBColorSpace).getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace).r;

/** One function of RAMP_GLSL, whitespace flattened. */
function glslBody(fn: string): string {
  const m = new RegExp(`vec3 ${fn}\\(vec3 c\\)[\\s\\S]*?\\n\\}`).exec(RAMP_GLSL);
  if (!m) throw new Error(`RAMP_GLSL no longer defines ${fn} — the injected chunk calls it by name`);
  return m[0].replace(/\s+/g, " ");
}

/**
 * One constant, found by the ROLE it plays in the expression rather than by
 * counting numbers along the line: `vec3(1.0 / 2.4)` drops a 1.0 into the
 * middle of the list, and an index that walked past it would still be a number
 * and would still make a curve — just not the shader's.
 */
function constant(body: string, pattern: RegExp, what: string): number {
  const m = pattern.exec(body);
  if (!m) throw new Error(`RAMP_GLSL's ${what} is gone — this test no longer describes the shader`);
  return Number(m[1]);
}

const LIN = glslBody("rampToLinear");
const SRG = glslBody("rampToSrgb");

const L_DIV = constant(LIN, /c \/ (\d+\.\d+)/, "rampToLinear slope");
const L_ADD = constant(LIN, /\(c \+ (\d+\.\d+)\)/, "rampToLinear offset");
const L_DEN = constant(LIN, /\) \/ (\d+\.\d+)/, "rampToLinear scale");
const L_EXP = constant(LIN, /vec3\((\d+\.\d+)\)/, "rampToLinear exponent");
const L_CUT = constant(LIN, /step\((\d+\.\d+), c\)/, "rampToLinear knee");

const S_MUL = constant(SRG, /c \* (\d+\.\d+)/, "rampToSrgb slope");
const S_SCALE = constant(SRG, /(\d+\.\d+) \* pow\(c/, "rampToSrgb scale");
const S_EXP = constant(SRG, /vec3\(1\.0 \/ (\d+\.\d+)\)/, "rampToSrgb exponent");
const S_SUB = constant(SRG, /\) - (\d+\.\d+)/, "rampToSrgb offset");
const S_CUT = constant(SRG, /step\((\d+\.\d+), c\)/, "rampToSrgb knee");

const shaderToLinear = (v: number) => (v < L_CUT ? v / L_DIV : Math.pow((v + L_ADD) / L_DEN, L_EXP));
const shaderToSrgb = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return c < S_CUT ? c * S_MUL : S_SCALE * Math.pow(c, 1 / S_EXP) - S_SUB;
};

type Convert = (v: number) => number;
const NAMED: Record<string, Convert> = { rampToSrgb: shaderToSrgb, rampToLinear: shaderToLinear };
const IDENTITY: Convert = (v) => v;

/**
 * The conversions threeRamp.ts ACTUALLY WRITES around its call, read off the
 * source and turned back into functions.
 *
 * Read rather than assumed, because the numbers below are meant to be a
 * statement about the shipped chunk. Hard-coding "it encodes on the way in"
 * would make the comparison a comparison of this test against itself, and the
 * day someone takes the wrapper out the arithmetic would still be immaculate.
 *
 * Both assignments have to agree: the sprite and the mapless ghost that
 * crossfades with it cannot be in two spaces.
 */
function threeWrappers(): { into: Convert; outOf: Convert; sites: number } {
  const flat = three.replace(/\s+/g, " ");
  const assigns = [...flat.matchAll(/diffuseColor\.rgb = ([^;]*);/g)].map((m) => m[1]!);
  const seen = new Set<string>();
  for (const a of assigns) {
    const outOf = /^(\w+)\( ?applyElementRamp\(/.exec(a)?.[1] ?? "";
    const into = /applyElementRamp\((\w+)\(diffuseColor\.rgb\)/.exec(a)?.[1] ?? "";
    seen.add(`${outOf}|${into}`);
  }
  if (seen.size !== 1) {
    throw new Error(`threeRamp.ts's injection sites disagree about colour space: ${[...seen].join(" vs ")}`);
  }
  const [outOf, into] = [...seen][0]!.split("|");
  return { into: NAMED[into!] ?? IDENTITY, outOf: NAMED[outOf!] ?? IDENTITY, sites: assigns.length };
}

/**
 * And the Phaser side's, the same way. `straight` is `src.rgb / src.a` and
 * goes in unconverted today; if that ever changes, this follows it instead of
 * quietly comparing the new pipeline against the old assumption.
 */
function phaserWrappers(): { into: Convert; outOf: Convert } {
  const call = /vec3 outc = (?:(\w+)\()?applyElementRamp\((?:(\w+)\()?straight/.exec(
    phaser.replace(/\s+/g, " "),
  );
  if (!call) throw new Error("rampPipeline.js no longer calls applyElementRamp(straight, ...)");
  return { into: NAMED[call[2]!] ?? IDENTITY, outOf: NAMED[call[1]!] ?? IDENTITY };
}

describe("the shader's own transfer pair", () => {
  it("is still in RAMP_GLSL, with the constants this test reads", () => {
    // The premise for everything below: constants that came back wrong would
    // make every comparison a comparison between two mistakes.
    expect(L_CUT, "rampToLinear's knee").toBe(0.04045);
    expect(S_CUT, "rampToSrgb's knee").toBe(0.0031308);
    expect(shaderToLinear(1), "white must stay white").toBeCloseTo(1, 6);
    expect(shaderToSrgb(0), "black must stay black").toBeCloseTo(0, 6);
    expect(shaderToSrgb(shaderToLinear(0.5)), "the pair must be each other's inverse").toBeCloseTo(0.5, 6);
  });

  it("is the same curve THREE converts with, so the adapter can cancel it", () => {
    // If these disagreed, wrapping the call would not give the texel back — it
    // would trade one wrong colour for another.
    //
    // The decode is exact. The encode is not, and the difference is three's:
    // its LinearToSRGB raises to 0.41666 where RAMP_GLSL writes 1.0 / 2.4 =
    // 0.416666..., which is 6.2e-6 at its worst — a 0.0016 of a byte, so the
    // two write the same colour and the tolerance says so in bytes rather than
    // pretending to a precision neither of them has.
    expect(maxGap(shaderToLinear, threeDecode), "rampToLinear is not three's decode").toBeLessThan(1e-6);
    expect(maxGap(shaderToSrgb, threeEncode), "rampToSrgb is not three's encode")
      .toBeLessThan(ONE_BYTE / 10);
  });
});

describe("what reaches applyElementRamp", () => {
  it("is the raw texel in the Phaser path", () => {
    // `straight = src.rgb / src.a` un-premultiplies and does nothing else: no
    // sampler colour space, no conversion around the call.
    expect(phaser).toMatch(/vec3 straight = src\.rgb \/ src\.a;/);
    expect(phaser).toMatch(/applyElementRamp\(straight,/);
    expect(phaser, "the Phaser path must not convert — its texel is already sRGB")
      .not.toMatch(/ramp(ToSrgb|ToLinear)\s*\(\s*straight/);
  });

  it("is the raw texel in the Three path too, through the adapter", () => {
    // Whitespace collapsed: the two injection sites are laid out differently
    // and the file is CRLF, neither of which is a fact about colour.
    const flat = three.replace(/\s+/g, " ");
    const assigns = [...flat.matchAll(/diffuseColor\.rgb = ([^;]*);/g)].map((m) => m[1]!);
    // BOTH sites, because the ghost crossfade material compiles down the
    // mapless one and would otherwise draw in a different space from the
    // sprite it is crossfading with.
    expect(assigns.length, "threeRamp.ts should assign diffuseColor twice: USE_MAP and the mapless ghost")
      .toBe(2);
    for (const a of assigns) {
      expect(a, `not decoded on the way out: ${a}`).toMatch(/^rampToLinear\( ?applyElementRamp\(/);
      expect(a, `not encoded on the way in: ${a}`).toMatch(/applyElementRamp\(rampToSrgb\(diffuseColor\.rgb\)/);
    }
  });

  it("is the SAME value on both paths, for every texel a sheet can hold", () => {
    // THE COMPARISON, on both paths as they are WRITTEN. Three's texel is
    // decoded by the renderer and then put through whatever the chunk wraps
    // around the call; Phaser's arrives as it is. The two have to land on the
    // same colour, to the byte, or one shader is drawing two pictures.
    const t = threeWrappers(), p = phaserWrappers();
    const threeSide = (v: number) => t.into(threeDecode(v));
    const phaserSide = (v: number) => p.into(v);
    const gap = maxGap(threeSide, phaserSide);
    expect(gap, `the two paths hand applyElementRamp colours up to ${(gap * 255).toFixed(1)} bytes apart`)
      .toBeLessThan(ONE_BYTE);
  });

  it("comes back out in the space each renderer expects", () => {
    // The return leg. applyElementRamp produces sRGB; Phaser writes that to
    // the framebuffer unchanged, so the Three path has to reach the same
    // framebuffer value through its own chunk and its own output encoding —
    // otherwise the fix would only have moved the error to the other end.
    const t = threeWrappers(), p = phaserWrappers();
    const threeOut = (v: number) => threeEncode(t.outOf(v));
    const phaserOut = (v: number) => p.outOf(v);
    const gap = maxGap(threeOut, phaserOut);
    expect(gap, `the two paths write pixels up to ${(gap * 255).toFixed(1)} bytes apart`)
      .toBeLessThan(ONE_BYTE);
  });

  it("rests on the sheet being declared sRGB, and threeRamp says so itself", () => {
    // The adapter is only the right conversion because three decoded on the
    // way in. That is a property of the TEXTURE, so the file that depends on
    // it is the file that sets it.
    expect(three, "threeRamp.ts no longer declares the map sRGB — the adapter's premise is gone")
      .toMatch(/material\.map\.colorSpace = THREE\.SRGBColorSpace/);
    expect(ColorManagement.enabled, "three's colour management is off — nothing decodes and nothing encodes")
      .toBe(true);
  });
});

describe("inverse verification", () => {
  it("fails the same comparison once the adapter is taken away", () => {
    // The bug, put back: hand applyElementRamp the linear value three left in
    // diffuseColor. The comparison above has to break, and by an amount a
    // person can see rather than a rounding one.
    const broken = maxDrift(threeDecode);
    expect(broken, "removing the adapter changes nothing — this test has no teeth")
      .toBeGreaterThan(ONE_BYTE);
    // What it cost a mid grey, in bytes.
    const mid = 128 / 255;
    expect(Math.abs(threeDecode(mid) - mid) * 255).toBeGreaterThan(70);
  });

  it("would fail if the two conversions were put on the wrong ends", () => {
    // Encoding on the way out and decoding on the way in is the same two
    // functions in the same places, and is wrong in the other direction — a
    // washed-out figure rather than a crushed one.
    expect(maxDrift((v) => shaderToLinear(threeDecode(v)))).toBeGreaterThan(ONE_BYTE);
  });
});
