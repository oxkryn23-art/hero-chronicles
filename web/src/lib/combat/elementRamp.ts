/**
 * The colour ramps that turn a character's sheets into an ELEMENTAL VARIANT,
 * and the rule for who gets one.
 *
 * A variant plays its base's animations (`HeroSheets.sheetsFrom`), so the only
 * thing that can distinguish it on screen is colour. It is applied in a
 * fragment shader at DRAW time (`rampPipeline.js`), never baked into files:
 *   - baked sheets would be +72.9 MB per variant of mohan alone, and the whole
 *     grid is ~3.5 GB against a repo already at 3.6 GB;
 *   - a recoloured texture cached at load would be +58 to +288 MB of VRAM per
 *     variant, on top of 355 MB that eight idling characters already cost.
 * Drawn from the shared texture it costs zero bytes of either.
 *
 * NOT A TINT. Phaser's `setTint` MULTIPLIES, which only registers on pale
 * sprites (measured: mohan 0.540 mean luminance, most of the roster 0.19-0.39)
 * and turns a white character into a flat wash. These ramps map the pixel's own
 * LUMINANCE through four stops, so the character's lights and shadows survive:
 * measured rank correlation against the original is 0.9999.
 */

import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { VARIANT_BY_ID } from "../../../../src/game/variants";

/**
 * Four stops per element: deep shadow, body, light, hot highlight.
 *
 * The HUE DRIFTS along each ramp, which is what stops a variant reading as one
 * flat colour: fire runs maroon -> red -> orange -> pale yellow, the way a real
 * flame's value scale runs. Three shades of one red does not do that.
 *
 * Taken from the brighter in-game palette (`Sprite.svelte`'s elemColor), NOT
 * from `ELEMENT_GLOW`: the glow colours were chosen to read as an AURA and are
 * deliberately muted, which made every variant come out about half as bright as
 * the original (mean luminance 0.104 against 0.233).
 *
 * `water` is navy and `ice` is turquoise on purpose — with `lightning` they were
 * three similar blues until they were pulled apart. `light` and `lightning`
 * are still the developer's open colour calls.
 */
export const ELEMENT_RAMPS: Record<string, readonly [string, string, string, string]> = {
  fire: ["#2E0803", "#A81E10", "#FF6B2A", "#FFD98A"],
  // A hotter fire, selectable per variant (ElementalVariant.ramp). Not a
  // replacement for `fire`: mohan was signed off on that one and a global swap
  // would move him too. Its stops sit further apart in a*b*, which is why it
  // gives MORE material separation at the same floor rather than less —
  // measured on longbo at floor 0.70: 95% material identity against 83%.
  //
  // Every `-hot` palette below is the same idea and was built the same way: a
  // WIDER HUE ARC along the ramp, not merely a more saturated version of the
  // same colour. That is what the measurements kept saying — earth's shipped
  // palette runs dark brown to pale olive, a tiny arc, and lands at chroma
  // 18.5 with 51% of the material differences left; widening it to
  // brown -> moss -> yellow-green gives 30.0 at 73%. On longbo at floor 0.70,
  // base vs hot: water 27.5/73% -> 44.5/101%, wind 27.1/62% -> 41.4/90%,
  // earth 18.5/51% -> 30.0/73%, ice 20.0/43% -> 31.0/71%,
  // dark 40.7/97% -> 56.0/120%.
  "fire-hot": ["#2A0602", "#C41505", "#FF5A00", "#FFC24A"],
  water: ["#02091C", "#0B2E6B", "#2C63C4", "#9FC4F5"],
  "water-hot": ["#01061A", "#0B39B8", "#25A8F0", "#BFEAFF"],
  wind: ["#062018", "#1E7A55", "#5FE0A0", "#DDFBE9"],
  // GRASS, not emerald. The stops ran 154-129 degrees of hue, which is a sea
  // green; rotated 25 degrees toward yellow they run 129-105 and read as the
  // fresh grass the developer asked for. Luminance is untouched - the rotation
  // is in HSV at constant value - so every measurement that depends on the
  // ramp's luminance profile still holds.
  //
  // SHARED by galebo (longbo), swisgerna (dagerna) and wianca (hanca). On
  // hanca's hair, where it was measured, it is a free win: identity 86/127% ->
  // 96/128% and chroma 59/68 -> 68/78 at the same window.
  "wind-hot": ["#031806", "#0E8F0F", "#66E846", "#E2FFD8"],
  earth: ["#140F06", "#4A4218", "#8C8A45", "#CFCC96"],
  // EARTH, not olive. The stops sat at 67-74 degrees - yellow-green, which is
  // moss rather than soil. Rotated 55 degrees toward orange they run 15-20 and
  // read as earth; the top two stops also lose 15% saturation, or brown turns
  // into terracotta.
  //
  // SHARED by terrabo (longbo), grestona (dagerna) and bianca (hanca), and it
  // is NOT a free win everywhere: on hanca's GINGER hair it costs colour -
  // chroma 48/54 -> 31/36, identity 64/107% -> 49/88% - because brown is close
  // to what her hair already is. The developer looked at the whole figure and
  // chose it anyway; the number is here so that is a trade rather than a
  // surprise.
  "earth-hot": ["#0F0907", "#582F1C", "#B05C39", "#E8C1AE"],
  ice: ["#04211F", "#0F6E70", "#4FD8D0", "#DFFFFB"],
  // Built and measured for longbo (chroma 31.0 at 71% identity, against the
  // shipped ice's 20.0 at 43%) before his own element turned out to BE ice, so
  // no row uses it yet. Kept rather than deleted: every other element now has
  // a hot palette, and a hole means the next ice variant re-derives one.
  "ice-hot": ["#01141F", "#0355A8", "#1FC8F2", "#CFF6FF"],
  // LIGHTNING was blue with a yellow highlight and read as blue light rather
  // than a discharge — the developer's call. Yellow now, climbing to white.
  lightning: ["#22200A", "#C4BE00", "#FBF35E", "#FFFFFF"],
  // LIGHT stays the near-neutral white it always was. A gold version was built
  // and measured and the developer turned it down after looking at both, which
  // is the right way round: the number that argued for changing it — light
  // landing 1.0 from mohan's ORIGINAL colours in a*b* — is a*b* only, and a*b*
  // deliberately ignores lightness because that is what makes it a measure of
  // MATERIAL difference. What this ramp actually does is move lightness: on
  // longbo it takes mean L* from 33.6 to 59.0, a pale figure that reads as a
  // variant at a glance while barely moving in chroma. The metric was blind to
  // the thing this palette is for.
  //
  // On mohan it is close to a no-op, and that is not a defect either: his own
  // element IS light, so the ramp is painting him his own colour.
  light: ["#3A3A38", "#B9B6AC", "#FFF6DC", "#FFFFFF"],
  // Light without colour, for a character the shipped `light` bleaches. It
  // takes longbo up 9 L* where the shipped one takes him up 27, which is the
  // difference between a pale figure and a figure with no drawing left in it.
  // Cool on purpose: the warm gold that would otherwise be the obvious answer
  // was built, measured and turned down for `light` already.
  "light-steel": ["#17191C", "#5E6670", "#B4BECB", "#EDF3FA"],
  dark: ["#12061F", "#4A1E7A", "#9B6BFF", "#E3D2FF"],
  "dark-hot": ["#10041C", "#5A18A8", "#A855FF", "#E8D6FF"],

  // ---------------------------------------------------------------------
  // THE DEEP SET. Five palettes for characters whose art is DARK. Who may draw
  // them is `DEEP_BASES` below, and variants.test.ts refuses any row outside it.
  //
  // NAMED FOR WHAT THEY ARE, NOT FOR WHO ASKED FIRST. They were built for flena
  // and carried her name until mesna measured the same way and came out on the
  // same hexes - same curve, same hues, the same four colours - so a
  // `fire-mesna` beside a `fire-flen` would have been one palette under two
  // names, which is the duplication this table exists to prevent. `-deep` says
  // the one thing a second character needs to know before reaching for them.
  //
  // WHY THEY WERE NEEDED. Her level-5 gate recolours painted lines on
  // leather, not a costume, and a line reads as SCRIBBLE rather than as dyed
  // material when it comes out lighter than the leather it lies on. Measured
  // over her step-5 plateau against the unpainted material beside it, mean
  // L* of the line minus mean L* of the material: earth +2.0/+2.3, dark
  // +3.4/+4.3 and water +5.9/+6.5 read as dyed; fire +10.0/+12.7, ice
  // +10.4/+11.4, wind +19.2/+21.7, light +34.0/+38.4 and lightning
  // +34.2/+38.7 read as scribble. The split is clean and the gap between 6.5
  // and 10.0 is empty. CHROMA IS NOT WHAT DIVIDES THEM — dark sits at +51.9
  // and is kept, earth at +14.7 and is the model.
  //
  // NO PER-ROW KNOB REACHES IT. floor, lift, window, windowLine and sat were
  // searched exhaustively, ~13500 combinations per element, with the dark
  // share `--trim` measures held under its own 5% bar: fire, wind and ice can
  // be brought to the target, lightning bottoms out at +7.4 and light gets
  // there only by losing its colour entirely (line chroma 2.2, below the
  // material's own). What is missing is in the palettes, not in the rows —
  // `lightning` carries C* 77.7 at L* 75.2 on its second stop where earth-hot
  // carries C* 26.2 at L* 24.3.
  //
  // BUILT ON EARTH-HOT'S CURVE: L* 2.8 / 24.3 / 48.5 / 80.9 and C* 2.0 / 26.2
  // / 46.9 / 18.5, stop for stop, with only the hue chosen. That is what makes
  // earth read as material — its chroma PEAKS at 46.9, about half of fire-hot's
  // 92.5 and wind-hot's 91.1. Two palettes on one L*/C* curve come out
  // statistically identical and differ only in hue, which is the whole idea:
  // measured on the figure, these land within 0.5 chroma, 0.03 L* std and 0.3%
  // dark share of earth's own numbers.
  //
  // THREE PLACES THE CURVE WAS NOT FOLLOWED, each for a reason, each measured:
  //   ice-deep  stop 1 and 2 CANNOT hold earth's chroma — sRGB has no such
  //             blue. Hues 215 through 260 were walked at L* 48.5 and the most
  //             any of them holds is C* 41.3 at h 260, which reads violet; at
  //             h 250 the ceiling is 36.4 and that is what this takes. On the
  //             finished line it costs two units of chroma, 17.0/17.6 against
  //             earth's 19.5/20.5.
  //   light-deep  (removed 2026-10-02) was built at a quarter of earth's
  //             chroma, pearl and warm silver. It held the line under the
  //             leather and the HAIR with it: flena's and mesna's light rows
  //             came out with grey-olive and black hair. Both moved to the
  //             light palettes (src/game/variants.ts, sanflen and sansna).
  //   lightning-deep  stops 2 and 3 LIFTED above the curve, to L* 60 and 85,
  //             because a dark yellow is olive. The hue that reads as gold
  //             rather than olive was found by building the wrong one on
  //             purpose: at h 95, everything else identical, the rendered line
  //             comes out at h 94.5 and goes green. h 88 (line h 88.1) is the
  //             last one that still reads as mustard. Raising stop 1 as well
  //             was tried and turned down — it lifts the line to +7.3/+8.0,
  //             which is the scribble this whole table exists to avoid.
  // ---------------------------------------------------------------------
  "fire-deep": ["#0F0908", "#5E2A2A", "#BA5350", "#EDBEB7"],
  "wind-deep": ["#070B08", "#144226", "#118450", "#B0D1B7"],
  "ice-deep": ["#060B0E", "#003F5B", "#007CAF", "#A3CFE6"],
  "lightning-deep": ["#0D0A05", "#463810", "#AD8D28", "#E3D3B2"],

  // ---------------------------------------------------------------------
  // THE RICH SET (2026-09-30). Six palettes for a character whose recoloured
  // part is GREY and dark - feekin's beard and tufts, chroma 7.5. On the -hot
  // palettes they came out washed and see-through: lit hair landed at L* 40-62
  // where his earth row, the one that read right, sits at 31. The -deep set
  // fixed the lightness and lost the elements - built at a quarter to a half of
  // these chromas, all eight came out brown and could not be told apart.
  //
  // SAME LIGHTNESS CURVE AS earth-hot (L* 2.8 / 24.3 / 48.5 / 80.9), chroma
  // 3 / 45 / 72 / 28 clipped to what sRGB holds at each hue - so blue and green
  // carry less than red and violet, which is the gamut and not a choice.
  // lightning keeps lightning-deep's lifted stops (L* 60 / 85) for its reason:
  // a dark yellow is olive. There is no earth-rich: earth-hot is the model.
  // ---------------------------------------------------------------------
  "fire-rich": ["#110806", "#701917", "#D53835", "#FDB8AE"],
  "water-rich": ["#090A10", "#003877", "#0070E2", "#BBC7FB"],
  "wind-rich": ["#050C06", "#01441F", "#028543", "#A2D5AE"],
  "ice-rich": ["#040B10", "#023F55", "#017CA5", "#8DD2F8"],
  "lightning-rich": ["#0E0A03", "#473800", "#B08D01", "#EAD2A0"],
  "dark-rich": ["#0C090F", "#482B6E", "#8C58D2", "#D8BFF1"],

  // ---------------------------------------------------------------------
  // THE SOFT SET (2026-09-30). For PALE hair - grayet's white, lena's blond,
  // mohan's cream, the lit half of hanca's. A ramp is indexed by lightness, so
  // pale hair lands on a palette's top stops, and on the -hot palettes those
  // are pastel (water, ice, light) or neon (wind, lightning). Pulling the hair
  // down the palette with a wide window was tried first and rejected by the
  // developer as flat and comic-book: it takes the shading with it.
  //
  // So the row is left alone and the PALETTE gives way: the -hot palette's own
  // hue and lightness curve with the chroma turned down - `-soft` - and once
  // more with the top stops lowered - `-softer`. Three are built rather than
  // derived, each for something the developer asked for by name:
  //   water  a deeper royal blue (hue 282), so it stands apart from ice;
  //   ice    a lighter, colder turquoise (hue 205), for the same reason;
  //   lightning  yellow-gold that stops at L* 90, short of white, no blow-out;
  //   light  pearl - warm, top stop L* 94 - instead of pure white.
  //
  // THE ROOTS SET (2026-09-30) is below the soft one: eight dark palettes, one
  // per element, that NO ROW NAMES. They are the root shade of ryass's ombre on
  // his head avatar (heroAvatarLook.ts: AVATAR_ROW names the roots, AVATAR_OMBRE
  // holds the tips they blend into). Alone, without the tips, they are too dark
  // and too close to each other to tell eight elements apart at battle size,
  // which is why they stay out of src/game/variants.ts.
  //
  // grayet's and lena's ROWS name these. hanca and mohan take them on their
  // head avatars only (heroAvatarLook.ts, AVATAR_ROW): their battle sprites
  // keep the -hot palettes and the floors their rows were measured for.
  // ---------------------------------------------------------------------
  "fire-soft": ["#270805", "#B82E18", "#F26625", "#FAC360"],
  "water-soft": ["#01071A", "#024281", "#5285DF", "#BECBF8"],
  "water-softer": ["#01071A", "#013971", "#3876D1", "#ACBAEA"],
  "wind-soft": ["#08170A", "#408B34", "#7ED662", "#DAEFD2"],
  "wind-softer": ["#0B160C", "#457E3A", "#7FC368", "#CADAC4"],
  "ice-soft": ["#051617", "#006E75", "#4BD0D9", "#CCF6F9"],
  "ice-softer": ["#051617", "#036469", "#06BDC8", "#BBEBEF"],
  "lightning-soft": ["#1C1705", "#8B7D00", "#D6C248", "#F3E2A2"],
  "light-soft": ["#363533", "#9A958F", "#D8D1C6", "#F3EDE4"],
  "dark-soft": ["#0F051B", "#5A209E", "#A65BF2", "#E7D7FC"],
  "fire-roots": ["#200502", "#620014", "#A7012A", "#E96F70"],
  "water-roots": ["#040A1F", "#002756", "#324D88", "#8996CC"],
  "wind-roots": ["#011209", "#00321F", "#015E3E", "#08B379"],
  "earth-roots": ["#180B05", "#481907", "#81341B", "#CE7B5E"],
  "ice-roots": ["#01151E", "#01374B", "#1D6886", "#97ABB8"],
  // Lightning, light and dark re-picked 2026-10-02. The roots cover most of
  // his hair on the avatar and the body, and these three read as another
  // element there: lightning as brown (hue 35), light as dark taupe (L* 38-47),
  // dark as navy - water's blue. Now gold, pale and violet, each the hue of
  // the tips it blends into.
  "lightning-roots": ["#1F1800", "#5A4700", "#A88A00", "#E8CB4A"],
  "light-roots": ["#4A4640", "#8E867B", "#C7BEB0", "#EEE8DE"],
  "dark-roots": ["#12071F", "#35106A", "#6230B4", "#B497EE"],
};

/**
 * The BASES allowed to draw a `-deep` palette, and the only list of them.
 *
 * It lives here rather than in the test so the test can prove ORIGIN instead of
 * restating a copy: `tests/game/variants.test.ts` reads this set and refuses any
 * row whose base is not in it. Adding a character means adding it here, beside
 * the palettes, where the reason for the set is written down.
 *
 * WHAT EARNS A PLACE. The character's own art has to be dark enough that a
 * shipped palette draws a line LIGHTER than the material it lies on - measured
 * as mean L* of the step-5 plateau minus mean L* of the unpainted material
 * beside it - and the per-row knobs have to have been shown not to close that
 * gap. The bar is read off the element that already works on THAT character rather than copied from
 * another one.
 */
export const DEEP_BASES: ReadonlySet<string> = new Set(["flena", "mesna"]);

/**
 * How much of the element a pixel takes is its OWN saturation — a near-grey
 * pixel keeps its colour, a saturated one goes fully to the ramp.
 *
 * This is what stops the result being a flat repaint: hair, cloth and metal
 * carry different saturations, so the differences between them survive instead
 * of collapsing onto one hue. It is the developer's own pick out of the three
 * maskless rules that were measured.
 *
 * IT DOES NOT SPARE SKIN — it is the least-saturated material that survives,
 * and skin is never that. On mohan this is invisible (his skin is the same
 * cream as his coat); on dagerna his face is the FIRST thing recoloured. A
 * painted skin mask is the answer, not a different threshold.
 */
/**
 * THE STEPS a variant can stop at, in the order they are added.
 *
 * A variant recolours every part whose step is <= its own `level`, so the eight
 * lots the developer asked for are one number per row rather than eight masks.
 *
 * The LAST step is what an UNPAINTED pixel is. That is the whole reason the
 * numbering runs this way round: a character only has to be painted where a
 * part stops EARLIER than the costume as a whole, so "recolour everything" —
 * the look that shipped first and the one every existing variant wants — needs
 * no new paint at all, and the five early steps are the only work.
 */
export const RAMP_LEVEL_NAMES = ["hair", "eyes", "beard", "ornaments", "trims", "clothing"] as const;
export const RAMP_LEVEL_LAST = RAMP_LEVEL_NAMES.length; // 6, and what 0 means

/**
 * What the developer PAINTS for each step — as a hex, because that is the one
 * field in Blender's colour picker whose number survives the round trip.
 *
 * The picker's hex is sRGB and the mask renders through the Standard view
 * transform, so a hex put in comes back out as the same hex: pick #1A1A1A and
 * the mask pixel is 0x1A. Typing 0.1 into the picker's VALUE slider would not
 * work — that field is scene-linear, and 0.1 linear leaves as 0.35 sRGB, three
 * steps off. The greys below sit on the tenths the shader rounds to
 * (0x1A/255 = 0.102 -> step 1), a tenth apart so nothing lands between two.
 */
export const RAMP_LEVEL_PAINT: Record<number, string> = {
  1: "#1A1A1A", 2: "#333333", 3: "#4D4D4D", 4: "#666666", 5: "#808080", 6: "#999999",
};

export const RECOLOR_SAT_LO = 0.10;
export const RECOLOR_SAT_HI = 0.30;

/**
 * A floor under that weight, so completely unsaturated things still take a
 * hint of the element. Without it mohan's sword stays silver while the rest of
 * him burns, and the blade reads as belonging to a different character.
 *
 * 0.25 is the developer's pick from a 0 / 0.25 / 0.40 comparison: at 0.40 the
 * coat loses its white and the whole figure flattens into one colour, which is
 * the look this whole approach exists to avoid.
 */
export const RECOLOR_FLOOR = 0.25;

/**
 * The recolour itself, as GLSL, shared by BOTH renderers.
 *
 * The battle runs on Phaser and Sprite Lab runs on Three.js, so there are two
 * shaders. There is only one copy of the MATHS: a second transcription would
 * drift, and "it looks different in the lab than in the fight" is exactly the
 * bug nobody would think to look for in a shader.
 *
 * Takes and returns STRAIGHT (non-premultiplied) colour — each renderer deals
 * with its own alpha convention, which is the one thing they genuinely differ
 * on. Declares its own uniforms so a host only has to paste this in and set
 * them.
 */
export const RAMP_GLSL = `
uniform vec3 uStop0;
uniform vec3 uStop1;
uniform vec3 uStop2;
uniform vec3 uStop3;
uniform float uFloor;
uniform float uSatLo;
uniform float uSatHi;
uniform vec2 uWindow;
uniform float uLevel;
uniform float uFloorBase;
uniform vec2 uWindowLine;

// The last step, and what an UNPAINTED pixel counts as. Kept in step with
// RAMP_LEVEL_LAST in this same file.
#define RAMP_LEVEL_LAST 6.0

/**
 * Which step a pixel belongs to, out of the mask's GREEN channel.
 *
 * Green, not red: red is the skin mask and it is read as a CONTINUOUS blend,
 * which is what gives skin its soft edge. Putting a step number in it would
 * turn every edge into a hard one and quantise the thing that is deliberately
 * smooth.
 *
 * The packed value is the step over ten, so the steps sit 0.1 apart and the
 * nearest-tenth rounding below survives both the mask's LANCZOS downscale and
 * 8-bit storage. Anything at or below 0.05 is unpainted, which is the LAST
 * step: paint marks where a part stops EARLY, never where it carries on.
 */
float rampStepOf(float g) {
  return g > 0.05 ? floor(g * 10.0 + 0.5) : RAMP_LEVEL_LAST;
}

vec3 rampToLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
vec3 rampToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 rampLookup(float t) {
  vec3 a = mix(uStop0, uStop1, clamp(t / 0.3333, 0.0, 1.0));
  vec3 b = mix(uStop1, uStop2, clamp((t - 0.3333) / 0.3333, 0.0, 1.0));
  vec3 c = mix(uStop2, uStop3, clamp((t - 0.6666) / 0.3334, 0.0, 1.0));
  return t < 0.3333 ? a : (t < 0.6666 ? b : c);
}

/**
 * Straight colour in, straight colour out.
 *
 * \`skin\` is 0 where the pixel may be recoloured and 1 where it must keep its
 * own colour - the painted mask rendered in Blender, sampled by the caller.
 * Pass 0.0 where no mask exists; that is the behaviour every variant had
 * before masks, not a degraded mode.
 */
vec3 applyElementRamp(vec3 straight, float skin, float step_) {
  float Y = dot(rampToLinear(straight), vec3(0.2126, 0.7152, 0.0722));

  // The ramp is indexed by PERCEPTUAL lightness (CIE L*), not by linear
  // luminance. Linear luminance crushes everything dark into the first sliver
  // of the first segment: measured on longbo, 64% of the figure sits below
  // t = 0.08, and his boots — which carry a real 29 units of L* between fold
  // and highlight — span 0.097 of the ramp's whole axis and come out one flat
  // tone. The material had the range; the axis threw it away.
  //
  // NOT the same as the 0.35 divide that was tried and reverted. That rescaled
  // by a constant, moved the top end, and washed out a character whose
  // luminance already reached 1.0. L* is a fixed monotone reparameterisation of
  // the same axis: 0 stays 0, 1 stays 1, only the middle moves. Measured cost
  // to the character already signed off: mohan's own shading is unchanged
  // (boots 17.3 -> 16.6, trousers 17.1 -> 16.1 in output L* spread) while
  // longbo's boots go from chroma 32 to 57.
  float f = Y > 0.008856 ? pow(Y, 1.0 / 3.0) : 7.787 * Y + 16.0 / 116.0;
  float L = clamp((116.0 * f - 16.0) / 100.0, 0.0, 1.0);

  // The WINDOW: which slice of the lightness axis this character actually
  // occupies. Default (0,1) is the identity and is what everyone gets.
  //
  // A ramp can only spread a figure along its own axis, and some characters do
  // not travel it. Measured on hanca: her whole figure lives between L* 5 and
  // 40, and 0.2% of her pixels reach the ramp's top third against longbo's
  // 11.6% — she is black leather in dim light, with no bright material at all,
  // so she only ever saw the first two stops and came out one shade of red.
  // Windowing her to 0.05..0.45 takes her output lightness range from 30.0 to
  // 61.2, her chroma from 53.8 to 57.8 and her hue spread from 2.9 to 10.1
  // degrees, all at once.
  //
  // NOT the 0.35 divide that was tried and reverted, though it is the same
  // shape. That was a CONSTANT applied to everyone, and it destroyed a
  // character whose luminance already reached the top. This is declared per
  // character, for one whose art was measured not to reach it; anyone who does
  // reach it keeps (0,1) and is untouched. Declared rather than derived on
  // purpose: an automatic auto-level would silently restyle a character the
  // day their sheets are re-rendered a shade darker.
  // TWO WINDOWS, one per side of the step gate. uWindow is the character's, as
  // it always was, and it is what an UNREACHED part is drawn through.
  // uWindowLine is the painted lines' own, and it exists because a line drawn
  // through the figure's whole lightness range keeps the figure's own shading
  // inside it - dark leather stays dark under the colour, which reads as the
  // colour being see-through. Narrowing the window for the reached pixels
  // alone pulls them into the palette's middle stops; a very narrow one puts
  // them all on the same stop, which is a flat line and nothing else.
  //
  // A ROW THAT NAMES NO windowLine GETS ITS OWN window IN THIS UNIFORM, filled
  // in by rampFor - so the mix is a no-op and both sides go through the same
  // window, exactly as they did before this existed. Do NOT make (0, 1) the
  // "absent" sentinel: (0, 1) is a real window, the one every character
  // without one uses, and treating it as absent hands hanca's and dagerna's
  // painted parts the identity instead of the [0.15, 0.35] and [0.03, 0.54]
  // their rows declare - measured at up to 165 and 121 |dRGB| over two thirds
  // of their bodies.
  float reached = step(step_, uLevel);
  vec2 win = mix(uWindow, uWindowLine, reached);
  L = clamp((L - win.x) / max(win.y - win.x, 0.0001), 0.0, 1.0);

  vec3 ramped = rampToSrgb(rampLookup(L));

  // How much of the element a pixel takes is its OWN saturation, with a floor
  // so unsaturated things still read as part of the variant. This is what
  // keeps hair, cloth and metal distinct instead of flattening them onto one
  // hue. It CANNOT find skin on its own — four separate colour-space attempts
  // were measured and every one of them failed. That is
  // what the mask below is for, and why it had to be painted by hand.
  float mx = max(straight.r, max(straight.g, straight.b));
  float mn = min(straight.r, min(straight.g, straight.b));
  float sat = mx > 0.0 ? (mx - mn) / mx : 0.0;
  float w = max(clamp((sat - uSatLo) / max(uSatHi - uSatLo, 0.0001), 0.0, 1.0), uFloor);

  // The STEP gate, before the mask now rather than after: a part that
  // this variant has not reached yet keeps its own colour outright, and the
  // floor must not be able to tint it anyway. step(a, b) is 1 when b >= a, so
  // this is "recolour every part whose step this variant has reached".
  //
  // uFloorBase is what the parts it has NOT reached take instead of nothing: a
  // flat weight, not their own saturation, because the point is a tone on
  // cloth the paint does not describe rather than a second recolour competing
  // with the first. uFloorBase 0 is exactly the old behaviour - the gate
  // closes and an unreached part keeps its own colour - so a row that does not
  // name one draws the pixel it drew before.
  w = mix(uFloorBase, w, reached);

  // The mask is the LAST word, applied after both floors rather than folded
  // into either. A floor exists so unsaturated cloth and metal still read as
  // part of the variant; skin has to be exempt from that, and a floor the mask
  // could not overrule would repaint a face by exactly uFloor - or, now, by
  // uFloorBase, which is the same mistake one step further out.
  w *= 1.0 - clamp(skin, 0.0, 1.0);

  return mix(straight, ramped, w);
}

/** A mask with no step channel: every part is at the last step. */
vec3 applyElementRamp(vec3 straight, float skin) {
  return applyElementRamp(straight, skin, RAMP_LEVEL_LAST);
}

/** No mask: every pixel is recolourable. */
vec3 applyElementRamp(vec3 straight) {
  return applyElementRamp(straight, 0.0, RAMP_LEVEL_LAST);
}
`;

/** sRGB hex -> LINEAR-light rgb in 0..1, which is where the ramp interpolates.
 *  Blending stops in sRGB space makes the midpoints go muddy. */
function toLinear(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const out: number[] = [];
  for (let i = 0; i < 3; i++) {
    const c = parseInt(h.slice(i * 2, i * 2 + 2), 16) / 255;
    out.push(c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  }
  return [out[0]!, out[1]!, out[2]!];
}

/** LINEAR-light rgb 0..1 -> the sRGB byte it would be written as. The inverse
 *  of `toLinear`, used only by `liftStop0` below. */
function toByte(v: number): number {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
}

/**
 * Raise a palette's DARKEST stop toward its second one, for a character whose
 * own art is near-black where the ramp is too.
 *
 * WHY THIS IS A ROW'S FIELD AND NOT A NEW PALETTE. dagerna's hair and leather
 * sit at L* 1-10, and the window maps that onto the very bottom of the ramp,
 * so she came out with patches as dark as the black she started from —
 * measured on her fire variant, 8.3% of her recoloured pixels land below
 * L* 15, and on water 11.4%. Every fix for that either moves the whole figure
 * (the window) or moves the palette — and ELEMENT_RAMPS is shared: longbo,
 * flena, mohan and the rest draw from the same four hexes, so lifting
 * `fire-hot` for her would repaint them too. This lifts the stop for the ROW,
 * leaving the table untouched.
 *
 * MIXED IN LINEAR LIGHT, then rounded through an sRGB byte and back. The
 * linear half is what decides the colour, and it is the same reason
 * `toLinear` exists at all — blending stops in sRGB makes midpoints muddy.
 * Swap it for an sRGB mix and the approved stop is no longer reproduced;
 * rampLift.test.ts fails on exactly that.
 *
 * THE 8-BIT ROUND TRIP IS REPRESENTATIONAL, NOT ARITHMETIC, and it earns its
 * line for one reason only: a lifted stop is a COLOUR, every other colour in
 * this file is an 8-bit hex somebody can read and paste, and this keeps the
 * derived one expressible the same way. It is also what the strip the developer
 * chose from did, since that derived its stops as hexes. What it does NOT do
 * is change the picture: removing it leaves every shipped stop on the same
 * byte, and the test goes on passing — checked by removing it, not assumed.
 * So it is kept for what it says, not for what it computes.
 */
function liftStop0(stops: [number, number, number][], t: number): [number, number, number][] {
  const [a, b] = [stops[0]!, stops[1]!];
  const lifted = a.map((v, i) => {
    const mixed = v * (1 - t) + b[i]! * t;
    const byte = toByte(mixed) / 255;
    return byte <= 0.04045 ? byte / 12.92 : Math.pow((byte + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return [lifted, ...stops.slice(1)] as [number, number, number][];
}

export interface RampData {
  /** The four stops, linear-light, ready to hand to the shader. */
  stops: [number, number, number][];
  floor: number;
  /**
   * The weight the parts this variant has NOT reached take, 0..1.
   *
   * `floor` is how much of the element a reached part takes; this is how much
   * an UNREACHED one takes instead of nothing. 0 - the default and every row
   * written before it existed - is the step gate as it always was.
   */
  floorBase: number;
  /**
   * The slice of the lightness axis the REACHED parts are stretched over.
   * (0, 1) - the default - means they go through `win` like everything else.
   */
  winLine: [number, number];
  /** The character's element. Says WHO this is, not what it looks like. */
  element: string;
  /**
   * The slice of the lightness axis the ramp is stretched over, [lo, hi].
   * (0, 1) — the default — leaves the axis alone.
   */
  win: [number, number];
  /** The last step this variant recolours; RAMP_LEVEL_LAST is "all of it". */
  level: number;
  /**
   * The saturation window, [lo, hi] — how much of the element a pixel takes,
   * from its own saturation. Defaults to RECOLOR_SAT_LO / RECOLOR_SAT_HI.
   *
   * Always filled, never optional, although `rampPipeline.js` has its own
   * `?? 0.1` / `?? 0.3` fallback: that fallback is what a caller gets when it
   * hands the pipeline something that is not a RampData at all, and leaving
   * the field off here would make the default arrive by two different routes
   * with nothing keeping them equal.
   */
  satLo: number;
  satHi: number;
  /**
   * Which PALETTE is in `stops` — the element's own name, or the row's `ramp`
   * override. Kept apart from `element` because it is the program cache key in
   * Sprite Lab, and keying on the element would let two fire variants on
   * different palettes share one compiled program and draw in whichever
   * compiled first. That exact failure is why customProgramCacheKey exists at
   * all; naming the palette is what keeps it true now that a palette is a
   * per-variant choice.
   */
  key: string;
}

/**
 * BASE characters that opt IN to being recoloured by their own element.
 *
 * A base character's art is what the artist made, so the default is still to
 * leave it alone — but a base with an element and no colour of it looks
 * inconsistent standing next to seven variants that do. This is per character
 * and OPT-IN because a blanket switch was measured on all seventeen bases and
 * is not survivable: at the shared floor 0.25 every one of them moves (a*b* 1
 * to 38), flena flattens into a yellow silhouette with her drawing gone
 * (+22.0 L*, a*b* 38.3), lena and mohan bleach (+27.4 and +15.1 L*), and every
 * monster gets repainted — a green skeleton nobody asked for, in art the
 * dungeons were composed around.
 *
 * WHY HERE AND NOT ON HeroTemplate. The template is engine data: the server
 * builds battles out of it and cares about element, stats and skills. How a
 * character is COLOURED on a client is none of that, and putting a shader knob
 * on the combat template would be the first cosmetic field in it. The variant
 * rows keep their own `floor`/`ramp` because a variant is a whole character
 * that exists only to look different; a base already exists.
 */
export const BASE_RAMPS: Record<string,
  { ramp?: string; floor?: number; window?: [number, number]; level?: number;
    lift?: number }> = {
  // LONGBO WAS HERE AND IS NOT ANY MORE, 2026-09-24, on the developer's call:
  // base characters are not going live as playable colours, so a base drawn in
  // its own element was colouring a figure nobody is going to see that way.
  //
  // What it drew: `{ ramp: "ice-hot", floor: 0.70, level: 5 }`. The floor and
  // the palette came in with 57ebca3, the row the table was built for, and the
  // `level: 5` was added by df8d842; the chroma the row recorded for itself was
  // 4.1 -> 28.2, because he is the least colourful original on the roster.
  //
  // His eight VARIANTS are untouched by this. They carry their own rows and
  // draw exactly as they did; the only figure that changes is the base, and it
  // changes to the art as it was painted.
  // Her own element is fire, so this is the palette and floor the developer
  // judged from: chroma 5.3 -> 55.5 at 114% material identity, which lands her
  // where Emberbo lands (55.6 / 120%). The plain `fire` ramp reaches 45.7 at
  // the same floor; the wider hue arc buys colour AND separation, as it does
  // everywhere else.
  // THE WINDOW IS NARROWER THAN HER OWN RANGE, on purpose, since 2026-09-23.
  // It was 0.05..0.45, her measured L* p2..p98 of 3..44 rounded outward so a
  // re-render could not clip her. That is the safe choice and it spends the
  // ramp on tones she barely has: her HAIR, which runs L* 32 at the root to
  // 19 at the tip - a real, monotonic gradient already in the art - crossed
  // only 34% of the ramp and came out reading as one colour.
  //
  // At 0.15..0.35 the hair crosses 68% and the root-to-tip difference doubles
  // (measured on the output: fire dE 36/25 -> 53/45, water 46/46 -> 61/62).
  // The price is clipping: 28.5% of her pixels are crushed onto stop0 and 7.4%
  // onto stop3, where they keep no shading at all. Looked at, the dark end
  // lands in coat folds that had little drawing anyway and the light end on
  // skin highlights and metal trim, which is the half that shows.
  //
  // 0.18..0.34 was measured too and refused: 85% of the ramp for another 2-3
  // dE, against 40.3% of the figure clipped.
  //
  // THE SAME NUMBER IS ON ALL EIGHT OF HER VARIANTS. A base drawn through a
  // different window from its own set would be the one figure of nine that
  // disagrees, and tests/game/variants.test.ts asserts they match.
  // LEVEL 5, and it is the weapon that decides it. Her weapon left
  // `mask_protect` for `mask_snap` so its painted ornament could survive the
  // pack, and those two contradict each other by design — so it stopped being
  // flat-protected. At level 6 this row would take the WHOLE weapon: measured
  // on the shipped sheets, all 331 of its front pixels and all 318 of its
  // back. At 5 only the ornament does, 128 and 77, and the rest of it reads as
  // step 6 and keeps its own colour.
  //
  // It also puts her base where her variants are. The developer settled the
  // whole set of eight on level 5, and without this the BASE would be the only
  // one of the nine colouring the rest of her clothing as well — a difference
  // nobody chose, arrived at by a prop changing how it is masked.
  // THE WINDOW WIDENED 2026-09-27, [0.15, 0.35] -> [0.05, 0.60], and her eight
  // variant rows move with it: tests/game/variants.test.ts holds the two in
  // lockstep on purpose, because the eight were judged on top of what this row
  // draws. Her hair is 52128 of the pixels a variant recolours on her head
  // avatar and the narrow window clamped nearly all of it onto the ramp's top
  // stop - mean L* 69.3 on fire and 75.3 on water, against flena's 44.0/54.9
  // and mesna's 26.2/30.0 measured the same way. It read as fluorescent.
  //
  // THE 2026-09-23 FINDING STILL HOLDS AND THIS DOES NOT CONTRADICT IT. That
  // note says the narrow window is what lets her hair's root-to-tip gradient
  // cross the ramp, and that "the wide one was safe and read as one flat
  // colour". [0.05, 0.60] is not the wide one: measured over those same hair
  // pixels, the gradient's spread goes from std 14.6 to 12.6 on fire and 19.5
  // to 18.0 on water, and its p2..p98 span from 49.0 to 44.8 and 66.8 to 63.5.
  // It keeps about 91% of the gradient and loses 13-18 L* of brightness, which
  // is the trade that was wanted. The knobs were swept first - floor moves her
  // hair by 0.1 L*, `sat` by 3, dropping `lift` by 2 - and only the window did
  // anything.
  hanca: { ramp: "fire-hot", floor: 0.70, window: [0.05, 0.60], level: 5 },

  // ── THE DUNGEON'S MONSTERS ──────────────────────────────────────────────
  //
  // Six rows, on the developer's call of 2026-09-25: the dungeon is a
  // graveyard, so its monsters are drawn as one place rather than as six
  // unrelated pieces of stock art. This is the LOOK only — which element each
  // one FIGHTS as is a separate decision and a separate commit, because it
  // moves the difficulty curve and the palette does not.
  //
  // THEY HAVE NO MASK, and that changes what these rows mean. Every hero sheet
  // is packed with one (`manifest[key].mask`); none of the six is. The shader
  // says so itself — "without a mask the shader behaves exactly as it did
  // before one" (rampPipeline.js) — and in practice that means:
  //   - nothing is protected. There is no `mask_protect` white material, so a
  //     monster is recoloured everywhere, props and all. That is what the
  //     developer judged in the previews and it is what the graveyard wants.
  //   - `level` is meaningless here and none of these rows carries one. The
  //     step lives in the mask's GREEN channel; with no mask there are no
  //     steps to stop at.
  // `floor`, `window` and `lift` are mask-independent and do all the work.
  //
  // FIVE ARE `dark` AT floor 0.70 (six with the witch, since 2026-10-09,
  // below) — the shipped palette, not a new one, and
  // not one of the `-deep` sets (see DEEP_BASES: those are flena's and
  // mesna's, and rule 129 exists to keep them there). 0.70 was chosen off the
  // previews against 0.50 and 0.60 on the same palette and against `dark-hot`
  // at 0.30/0.40/0.50; the hot palette read as a purple scribble on figures
  // that are mostly bone and cloth, and the lower floors left them looking
  // merely dim rather than of the graveyard.
  gargoyle: { ramp: "dark", floor: 0.70 },
  gravedigger: { ramp: "dark", floor: 0.70 },
  skeleton: { ramp: "dark", floor: 0.70 },
  zombie: { ramp: "dark", floor: 0.70 },
  // Banshee (2026-10-08) is dark like the graveyard and takes its look.
  banshee: { ramp: "dark", floor: 0.70 },
  // The bone golem (2026-10-08) fights as EARTH (the developer's call) and is
  // drawn in it like the graveyard is drawn in dark - repainted at the same
  // 0.70 - on `earth-hot`, the brown, never the default khaki `earth`
  // (earth is brown).
  bonegolem: { ramp: "earth-hot", floor: 0.70 },

  // THE WITCH WAS THE EXCEPTION until 2026-10-09: water in combat, and drawn
  // in her own `water` palette at floor 0.40, tinted rather than repainted -
  // the developer's pick of three looks (dark like the rest, untouched, and
  // that one). On 2026-10-09 he made her DARK (config.ts), and her palette
  // follows her element as it did then, so colour and matchup still agree:
  // she takes the graveyard's own row, "dark like the rest", the look he had
  // already seen on her. A choice to confirm by eye; the water tint is the
  // row above in git if the dark one reads wrong on her.
  witch: { ramp: "dark", floor: 0.70 },

  // THE DEATHKNIGHT WAS THE BOSS until 2026-10-09 (an elite now, the lich took
  // his place) and his row stays as it was chosen: the two knobs are about
  // HIS ART, not about the crown. Same palette and floor as the other four,
  // plus two knobs that are HIS ALONE:
  //   window [0.03, 0.38] — his art's own dark end is where his shape is, and
  //     spending the ramp there is what separates plate from cloak instead of
  //     flattening both into one dark mass, the same argument hanca's window
  //     makes above.
  //   lift 0.35 — raises stop 0 for this row only (liftStop0 copies the parsed
  //     stops, so the shared `dark` palette the other four draw from is not
  //     touched), which stops the deepest third going to near-black and losing
  //     him against the arena.
  // Provisional: the developer chose this as "for now" among four variants.
  //
  // HIS SIZE IS NOT HERE, and that is not an omission. The layout already
  // draws whichever unit is the wave's boss at BOSS_SCALE = 1.2
  // (battleFloor.ts), which is the enlargement that was asked for; a second
  // per-character multiplier would multiply with it, not replace it.
  deathknight: { ramp: "dark", floor: 0.70, window: [0.03, 0.38], lift: 0.35 },
  // The lich (2026-10-09), the boss now: dark like the graveyard, its look.
  // Bone and gold on dark cloth, no plate to separate, so no window or lift.
  lich: { ramp: "dark", floor: 0.70 },
};

/**
 * The ramp a character should be drawn with, or null to draw it untouched.
 *
 * Two ways in: an ELEMENTAL VARIANT, which exists to be recoloured, or a base
 * that opted in above. Everyone else draws exactly as the artist made them.
 * The variant side is read straight off `VARIANT_BY_ID`, the same single
 * declaration everything else about a variant comes from, so a character
 * cannot be recoloured here and be a normal character everywhere else — and so
 * the row's own `floor`/`ramp` need no second home.
 */
/**
 * Characters that must NOT be given an aura. Empty today.
 *
 * The opt-OUT, and its own set rather than a field on a BASE_RAMPS row,
 * because a row in that table is what makes `rampFor` recolour a character:
 * writing `{ aura: false }` there to take an aura away would repaint the
 * character instead, which is the opposite of a quiet exception.
 */
export const NO_AURA = new Set<string>();

/**
 * Which ELEMENT to draw this character's aura in, or null for no aura.
 *
 * ON BY DEFAULT for everyone with an element, with `NO_AURA` as the exception.
 * It started opt-in, one character at a time, while the look was being settled;
 * now that it is, the two failure modes are not symmetrical:
 *
 *   - opt-in fails SILENTLY. Every character added from here on ships with no
 *     aura, nobody notices, and it is found months later by someone wondering
 *     why one fighter looks flat. That is the same shape as the stored-setting
 *     trap in devSettings.ts, and it is the one this project keeps paying for.
 *   - opt-out fails LOUDLY. A character who should not glow, glows, on the
 *     first screen anybody looks at, and one line fixes it.
 *
 * The recolour stays opt-in and that is not an inconsistency: a recolour
 * REPAINTS the art an artist made and can ruin it, so silence is the safer
 * default there. An aura is drawn beside the character and takes nothing away.
 *
 * SEPARATE from `rampFor`: an aura says "this fighter is buffed and it is
 * fire", which is a different question from "repaint this art". A character
 * with no recolour at all still gets one — and that is now most of them.
 */
export function auraFor(char: string): { element: string } | null {
  if (NO_AURA.has(char)) return null;
  const element = DEFAULT_CONFIG.heroes[char]?.element;
  return element ? { element } : null;
}

/**
 * What a caller may lay over a character's row before it is resolved. ONLY the
 * head avatars pass one (heroAvatarLook.ts, AVATAR_ROW): a face is lit
 * differently from a sprite, and two sets needed a floor, a window or a softer
 * palette there that their battle sprites must not take. The battle and the
 * lab call `rampFor(char)` and get the row as it is written.
 */
export interface RampRowOver { ramp?: string; floor?: number; window?: [number, number]; lift?: number }

export function rampFor(char: string, over?: RampRowOver): RampData | null {
  const row:
    | { ramp?: string; floor?: number; floorBase?: number; window?: [number, number];
        windowLine?: [number, number]; level?: number; sat?: [number, number]; lift?: number }
    | undefined = VARIANT_BY_ID[char] ?? BASE_RAMPS[char];
  if (!row) return null;
  const variant = over ? { ...row, ...over } : row;
  const element = DEFAULT_CONFIG.heroes[char]?.element;
  if (!element) return null;
  // A row may name a different palette and a different floor; both fall back to
  // the element's own. An unknown palette name falls back rather than throwing:
  // a typo should make a variant look like its element, not blank the battle.
  const stops = (variant.ramp ? ELEMENT_RAMPS[variant.ramp] : undefined) ?? ELEMENT_RAMPS[element];
  if (!stops) return null; // an element with no ramp draws untouched, never black
  return {
    // The lift is applied to the PARSED stops, so the palette table is read
    // exactly as it is and only this row's copy moves.
    stops: variant.lift ? liftStop0(stops.map(toLinear), variant.lift) : stops.map(toLinear),
    floor: variant.floor ?? RECOLOR_FLOOR,
    // Absent is 0, which closes the step gate exactly as it closed before this
    // field existed - so no shipped row changes by one byte.
    floorBase: variant.floorBase ?? 0,
    win: variant.window ?? [0, 1],
    // Absent is the character's OWN window, not the identity - see RAMP_GLSL.
    winLine: variant.windowLine ?? variant.window ?? [0, 1],
    // No `level` is the whole costume, which is what every variant written
    // before the steps existed means and what it already looked like.
    level: variant.level ?? RAMP_LEVEL_LAST,
    // The saturation window, which decides how much of a pixel the ramp takes
    // at all. Absent is the shared pair, which is what every character drew
    // with before a row could name its own.
    satLo: variant.sat?.[0] ?? RECOLOR_SAT_LO,
    satHi: variant.sat?.[1] ?? RECOLOR_SAT_HI,
    element,
    // The window is part of the LOOK, so it belongs in the program cache key
    // beside the palette: two characters on one palette with different windows
    // must not share a compiled program in Sprite Lab.
    // The step belongs in the key for the same reason the window does: two
    // variants on one palette that stop at different steps must not share a
    // compiled program and draw in whichever compiled first.
    // And so does the saturation window, for that same reason a third time.
    // Appended only when a row declares one, so every key that exists today
    // keeps the exact string it has — a character that names nothing must not
    // even change which program it compiles into.
    key: `${variant.ramp ?? element}`
      + `${variant.window ? `@${variant.window[0]}-${variant.window[1]}` : ""}`
      + `${variant.level ? `#${variant.level}` : ""}`
      + `${variant.sat ? `~${variant.sat[0]}-${variant.sat[1]}` : ""}`
      // The lift changes the STOPS, which onBeforeCompile writes once per
      // compiled program — so two rows on one palette at different lifts must
      // not share one, for the same reason the window and the step are here.
      + `${variant.lift ? `^${variant.lift}` : ""}`
      // Not a program difference - uFloorBase is a plain uniform, like uFloor,
      // which is not in the key either. Listed here only so the two floors are
      // read the same way by anyone changing this string later.
      ,
  };
}
