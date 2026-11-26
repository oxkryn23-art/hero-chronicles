/**
 * The elemental-variant recolour for Sprite Lab's THREE.js renderer.
 *
 * The battle runs on Phaser (`rampPipeline.js`) and the lab runs on Three, so
 * there are two shaders — but only one copy of the maths: both paste
 * `RAMP_GLSL` from elementRamp.ts. A second transcription would drift, and
 * "the lab shows a different colour than the fight" is the kind of bug nobody
 * thinks to look for in a shader.
 *
 * Patched into a plain `MeshBasicMaterial` with `onBeforeCompile` rather than
 * replacing it with a ShaderMaterial: the lab's sprite planes already rely on
 * that material's own transparency, side and texture handling, and a
 * ShaderMaterial would mean reimplementing all of it to change one line of
 * colour.
 *
 * THE SKIN MASK, AND WHY IT NEEDS NO BOOKKEEPING HERE.
 *
 * GLSL cannot ask a sampler what mask belongs to it, so the mask is a second
 * sampler — that part is unavoidable. What IS avoidable is anyone having to
 * keep that sampler in step with the animation, and two things do it:
 *
 *   - the mask is sampled with `vMapUv`, the very varying Three computes for
 *     `map`. That varying already carries the repeat/offset the animation
 *     stepper writes to pick the current FRAME out of the sheet, so whatever
 *     frame the map is showing, the mask shows the same one. No second offset
 *     to advance, nothing to forget.
 *
 *   - which mask, is read off `material.map` on every draw (`onBeforeRender`),
 *     not written once when the material was made. The lab swaps `map` when
 *     the animation changes and again during a crossfade, and a value captured
 *     at creation would be the idle mask over a spell frame. This is the same
 *     rule the battle follows in `rampPipeline.js`'s onBind, for the same
 *     reason: derive it from what is actually being drawn.
 *
 * The link from a sheet to its mask is derived from the texture's own image
 * URL, so nothing in SpriteLab.svelte has to pass it, and no future sheet
 * loader can forget to.
 */

import * as THREE from "three";
import { rampFor, RAMP_GLSL } from "./elementRamp";
import { maskUrlForSheet } from "../heroAnims";

/**
 * Mask textures, one per URL, for the lifetime of the page.
 *
 * Module-level rather than per scene because a mask is READ-ONLY here — unlike
 * a sheet texture, whose `offset` the animation stepper writes every frame and
 * which therefore cannot be shared (see SpriteLab's own sheetTexCache note).
 * Nothing writes to these, so every figure of every element can sample one
 * upload.
 */
const maskTextures = new Map<string, THREE.Texture>();
/**
 * Masks whose image has ARRIVED. A texture three has not decoded yet samples
 * as all zero - every part at the last step - so a variant drawn before its
 * mask lands is its base in the base's colours. Such a material is hidden
 * until the mask is in (2026-10-02): a loading state, never the base.
 */
const maskLoaded = new WeakSet<THREE.Texture>();
const waiting = new Map<THREE.Texture, Set<any>>();

/** The packed sheet key a loaded texture came from, or null. */
function sheetKeyOf(tex: any): string | null {
  const src: string | undefined = tex?.image?.currentSrc || tex?.image?.src;
  if (!src) return null;
  const file = src.split("?")[0]!.split("/").pop();
  if (!file || !file.toLowerCase().endsWith(".png")) return null;
  return file.slice(0, -4);
}

/**
 * The mask texture for a sheet texture, loaded on first use, or null when the
 * character has none — which is most of the roster.
 *
 * NoColorSpace, not sRGB: the mask is a weight, not a colour. Decoding it as
 * sRGB would bend the value on its way into the shader, and a half-covered
 * edge pixel would stop meaning half.
 */
function maskTextureFor(map: any): THREE.Texture | null {
  const key = sheetKeyOf(map);
  if (!key) return null;
  const url = maskUrlForSheet(key);
  if (!url) return null;
  let tex = maskTextures.get(url);
  if (!tex) {
    tex = new THREE.TextureLoader().load(url, (t: THREE.Texture) => {
      maskLoaded.add(t);
      for (const m of waiting.get(t) ?? []) { m.visible = true; m.needsUpdate = true; }
      waiting.delete(t);
    }, undefined, () => console.error(`threeRamp: recolour mask ${url} did not load - kept hidden rather than drawn in its base's colours`));
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    maskTextures.set(url, tex);
  }
  return tex;
}

/**
 * Recolour this material as `char`'s element, if `char` is an elemental
 * variant. Returns true when the material was patched.
 *
 * A no-op for everyone else, so a caller can hand it every sprite it makes
 * without asking who the character is — the "should this be recoloured"
 * decision stays in one place (`rampFor`) rather than being re-answered here.
 */
export function applyRampToMaterial(material: any, char: string, floorOverride?: number): boolean {
  const ramp = rampFor(char);
  if (!ramp || !material) return false;
  // A VIEWER may ask for a different floor than the character declares — the
  // Variants tab does, to show what the recolour looks like once an aura is
  // carrying the element. Only the strength changes; who is recoloured, with
  // which palette and through which window, is still `rampFor`'s answer, so a
  // viewer cannot invent a variant or repaint a base that never opted in.
  const floor = floorOverride ?? ramp.floor;

  // Held OUTSIDE onBeforeCompile so the same objects survive a recompile.
  // Three recompiles these materials routinely — a transparent DoubleSide
  // material is drawn twice per frame with `needsUpdate` set between the two
  // passes, and the lab sets it again on every `map` swap. Uniform objects
  // created inside the callback would be replaced each time, and
  // onBeforeRender below would go on writing to an orphan.
  const uMask = { value: null as THREE.Texture | null };
  const uHasMask = { value: 0 };

  material.onBeforeCompile = (shader: any) => {
    shader.uniforms.uStop0 = { value: ramp.stops[0] };
    shader.uniforms.uStop1 = { value: ramp.stops[1] };
    shader.uniforms.uStop2 = { value: ramp.stops[2] };
    shader.uniforms.uStop3 = { value: ramp.stops[3] };
    shader.uniforms.uFloor = { value: floor };
    shader.uniforms.uFloorBase = { value: ramp.floorBase };
    // From the ramp, not from the constants: a row may name its own saturation
    // window now, and Sprite Lab drawing the shared pair while the battle draws
    // the row's would be the two renderers disagreeing about what a variant
    // looks like — the one thing RAMP_GLSL is shared to prevent.
    shader.uniforms.uSatLo = { value: ramp.satLo };
    shader.uniforms.uSatHi = { value: ramp.satHi };
    shader.uniforms.uWindow = { value: new THREE.Vector2(ramp.win[0], ramp.win[1]) };
    shader.uniforms.uWindowLine = { value: new THREE.Vector2(ramp.winLine[0], ramp.winLine[1]) };
    // HOW FAR DOWN THE COSTUME the recolour reaches. RAMP_GLSL has declared
    // `uniform float uLevel` all along and this file never set it, so the lab
    // drew every variant at the last step whatever its row said: a `level: 1`
    // row showed a fully recoloured costume here and only the hair in a
    // battle, and the two renderers disagreed about what a variant looks like
    // — which is the one thing sharing RAMP_GLSL exists to prevent. Unblocked
    // by dagerna's mask, the first with real step paint: before it, no lab
    // render could have changed and the fix could only have been read.
    shader.uniforms.uLevel = { value: ramp.level };
    shader.uniforms.uMask = uMask;
    shader.uniforms.uHasMask = uHasMask;
    // The compiled shader, kept where it can be read back. Everything above is
    // written once per PROGRAM, not per material, and nothing else on the
    // material records what it ended up with - so "does the value rampFor
    // returns actually reach the GPU?" was a question that could only be
    // answered by reading this file. Now it can be measured.
    material.userData.shader = shader;

    shader.fragmentShader =
      "uniform sampler2D uMask;\nuniform float uHasMask;\n" + RAMP_GLSL + "\n" + shader.fragmentShader;

    // COLOUR SPACE: the one place this differs from the Phaser side, and the
    // reason for the two conversions wrapped around the call below.
    //
    // RAMP_GLSL is written in the ARTIST'S space: `applyElementRamp` takes an
    // sRGB-encoded colour, linearises it itself to get luminance, and hands
    // back an sRGB-encoded colour. Phaser samples the sheet raw and feeds it
    // exactly that. Three does not: the sheet is declared SRGBColorSpace by
    // every call site, so `map_fragment` has already DECODED it and
    // `diffuseColor.rgb` here is LINEAR — and `renderer.outputColorSpace` will
    // encode whatever this leaves behind on the way out.
    //
    // Handing the linear value straight to applyElementRamp linearises it a
    // second time and sRGB-encodes the result twice. Measured on hanca's front
    // idle at the size the Lab draws her, that cost the recoloured pixels half
    // their tonal spread (L* std 9.5 against the battle's 19.7), 7 units of
    // chroma and 40% of their distinct colours — a figure that reads as one
    // flat tone where the fight shows shading. It shipped because it is
    // invisible on skin: at w = 0 applyElementRamp returns its input
    // unchanged, so faces came out right and only the recoloured parts were
    // wrong.
    //
    // `rampToSrgb` in, `rampToLinear` out is therefore not a correction bolted
    // on top — it is the adapter between three's working space and the
    // shader's, and the two are exact inverses, so the untouched pixels
    // (w = 0) come back bit for bit.
    //
    // Injected AFTER `map_fragment` so the texture has actually been sampled;
    // injecting before it would recolour the material's flat base colour and
    // the sprite would come out a single block of the element.
    //
    // The USE_MAP guard is not defensive tidiness: the crossfade GHOST
    // material is created with no map at all and is given one later, so it
    // compiles once without `vMapUv` even existing. Referencing it
    // unconditionally would fail to compile and the ghost would draw black.
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
  #ifdef USE_MAP
    // Sampled ONCE: red is the skin blend, green is the step. Same two reads
    // rampPipeline.js makes, in the same order, through the same shared
    // rampStepOf — so a character cannot come out one way here and another in
    // a fight.
    vec4 elemMask = texture2D(uMask, vMapUv);
    float elemStep = uHasMask > 0.5 ? rampStepOf(elemMask.g) : RAMP_LEVEL_LAST;
    diffuseColor.rgb = rampToLinear(
      applyElementRamp(rampToSrgb(diffuseColor.rgb), elemMask.r * uHasMask, elemStep));
  #else
    // NO MAP, so no step channel to read and nothing to gate on: the ghost
    // crossfade material compiles down this branch before it is given a map.
    // Left alone deliberately — the one-argument overload is already
    // RAMP_LEVEL_LAST, which is what "every part" means.
    diffuseColor.rgb = rampToLinear(applyElementRamp(rampToSrgb(diffuseColor.rgb)));
  #endif`,
    );
  };

  // Which mask, decided per draw from the map that is actually on the
  // material right now. See this file's header for why it is not decided once.
  material.onBeforeRender = () => {
    // The sheet is sRGB, and this says so rather than hoping the caller did.
    // The injected chunk converts OUT of three's working space on the way into
    // applyElementRamp, which is only the right conversion if three decoded the
    // texture on the way in — a call site that forgot `colorSpace` would send
    // the shader an already-sRGB value to be sRGB-encoded again, and the figure
    // would wash out instead of darkening. Every call site does set it today;
    // this is here so the shader's assumption is enforced where it is used
    // rather than recorded in a comment three files away.
    if (material.map && material.map.colorSpace !== THREE.SRGBColorSpace) {
      material.map.colorSpace = THREE.SRGBColorSpace;
      material.map.needsUpdate = true;
      material.needsUpdate = true;
    }
    const mask = maskTextureFor(material.map);
    if (mask && !maskLoaded.has(mask)) {
      material.visible = false;
      (waiting.get(mask) ?? waiting.set(mask, new Set()).get(mask)!).add(material);
    }
    uMask.value = mask;
    uHasMask.value = mask ? 1 : 0;
  };

  // Three caches compiled programs by a key that does not know about an
  // onBeforeCompile closure, so two variants of the same base could otherwise
  // share one program and one set of uniforms — both would draw in whichever
  // element compiled first. Keyed on the PALETTE (RampData.key), not the
  // element: a row can now pick a different palette for the same element.
  // The FLOOR is in the key for the same reason the palette is. Uniforms are
  // set inside onBeforeCompile, which runs once per compiled program, so two
  // materials that share a program share those values — and with an override
  // in play, two characters can now be on one palette at two floors.
  material.customProgramCacheKey = () => `elementRamp:${ramp.key}@${floor}`;
  material.needsUpdate = true;
  return true;
}
