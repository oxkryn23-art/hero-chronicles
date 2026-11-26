/**
 * The elemental-variant recolour, as a Phaser fragment shader.
 *
 * Registered once per Phaser.Game; a sprite opts in with
 * `setPipeline(RAMP_PIPELINE, rampFor(char), true)` and its ramp travels in
 * `gameObject.pipelineData`. Drawn from the SHARED base texture, so a variant
 * costs no download and no extra VRAM — see elementRamp.ts for the numbers that
 * ruled out both baking the sheets and caching a recoloured texture.
 *
 * THREE THINGS HERE ARE NOT OPTIONAL, each learned from a failure:
 *
 * 1. SinglePipeline, not MultiPipeline. Multi declares `uMainSampler` as an
 *    ARRAY (it batches up to 16 textures per draw), so a shader that wants one
 *    sampler fails with "glUniform1iv: Only array uniforms may have count > 1"
 *    and the canvas renders nothing.
 *
 * 2. flush() BEFORE writing the uniforms in onBind. Sprites batch, so without
 *    it the previous sprite's quad is drawn with THIS sprite's ramp — two
 *    variants on screen would swap colours depending on draw order.
 *
 * 3. Alpha is passed through untouched, and a fully transparent pixel keeps its
 *    original RGB. A luminance ramp maps luminance 0 to its shadow colour, so
 *    skipping that check paints the invisible background dark red — which
 *    bilinear filtering then samples at the sprite's edge, haloing the whole
 *    character.
 *
 * 4. The skin mask binds to texture unit 1, which is free only because
 *    SinglePipeline sets `forceZero` — the sprite's own texture always lands on
 *    unit 0. On MultiPipeline the batch owns every unit and this would fight it
 *    for one.
 *
 * 5. Unit 0 active again once the mask is bound (2026-10-07). bindTexture
 *    leaves unit 1 active, and SinglePipeline's flush (Phaser 3.88) binds the
 *    next sheet into whatever unit is active - it calls activeTexture(TEXTURE0)
 *    only when its cache is empty. So the next sprite with ANOTHER sheet was
 *    bound over this mask, and drawn from unit 0, still the last sprite's
 *    sheet: its frame cut out of the wrong picture. Unseen while every masked
 *    sprite in a fight drew one sheet (three Mohans); a team of two bases'
 *    variants, or one of them swinging, drew the others as torn strips of it.
 *
 * THE MASK. A sheet's mask is a second texture named after it (heroAnims.ts's
 * maskTextureKey), whose frames sit in the same grid as the sheet's, so ONE
 * texture coordinate addresses both — see tools/repack_sheets.py's --pack-mask, which reproduces
 * the colour pack's geometry and refuses to write a sheet if the reproduction
 * does not match what shipped. White there means "this pixel is skin, leave its
 * colour alone". Without a mask the shader behaves exactly as it did before one
 * existed: uHasMask is 0 and every pixel is recolourable.
 *
 * The recolour maths itself is NOT here — it is `RAMP_GLSL` in elementRamp.ts,
 * shared with Sprite Lab's Three.js renderer. Two shaders, one copy of the
 * maths, so the lab and the battle cannot disagree about what a variant
 * looks like.
 */

import Phaser from "phaser";
import { RAMP_GLSL } from "./elementRamp";
import { maskTextureKey } from "../heroAnims";

export const RAMP_PIPELINE = "ElementRamp";

/** Texture unit the mask binds to. 0 is the sprite's own texture, always —
 *  SinglePipeline forces it there — so 1 is the first one nothing else claims. */
const MASK_UNIT = 1;

const FRAG = `
#define SHADER_NAME ELEMENT_RAMP_FS
precision mediump float;

uniform sampler2D uMainSampler;
uniform sampler2D uMaskSampler;
uniform float uHasMask;
varying vec2 outTexCoord;
varying vec4 outTint;

${RAMP_GLSL}

void main() {
  vec4 src = texture2D(uMainSampler, outTexCoord);

  // Invisible pixels are left exactly as they are: no colour, no halo.
  if (src.a <= 0.0) { gl_FragColor = src; return; }

  // The mask shares the sheet's own texture coordinate — same grid, same frame
  // — so no second UV and no frame index have to be plumbed through. Sampled
  // unconditionally because a branch on a uniform is free while a branch that
  // skips a texture fetch is not; uHasMask then decides whether it counts.
  vec4 m = texture2D(uMaskSampler, outTexCoord);
  float skin = m.r * uHasMask;
  // Green carries WHICH STEP this part belongs to. Without a mask there is no
  // step channel either, so everything is at the last step — the behaviour
  // every variant had before the steps existed.
  float step_ = uHasMask > 0.5 ? rampStepOf(m.g) : RAMP_LEVEL_LAST;

  // Phaser hands us premultiplied alpha; the ramp works in straight colour.
  vec3 straight = src.rgb / src.a;
  vec3 outc = applyElementRamp(straight, skin, step_);
  gl_FragColor = vec4(outc * src.a, src.a) * outTint;
}
`;

export class ElementRampPipeline extends Phaser.Renderer.WebGL.Pipelines.SinglePipeline {
  constructor(game) {
    super({ game, fragShader: FRAG });
  }

  onBind(gameObject) {
    super.onBind(gameObject);
    const d = gameObject && gameObject.pipelineData;
    if (!d || !d.stops || d.stops.length < 4) return;

    // See note 2 in the header: without this the previous sprite in the batch
    // is drawn with this sprite's ramp.
    this.flush();

    this.set3fv("uStop0", d.stops[0]);
    this.set3fv("uStop1", d.stops[1]);
    this.set3fv("uStop2", d.stops[2]);
    this.set3fv("uStop3", d.stops[3]);
    this.set1f("uFloor", d.floor ?? 0);
    this.set1f("uFloorBase", d.floorBase ?? 0);
    this.set1f("uSatLo", d.satLo ?? 0.1);
    this.set1f("uSatHi", d.satHi ?? 0.3);
    // [lo, hi] of the lightness axis this character uses; (0,1) is the
    // identity and what almost everyone has. See RAMP_GLSL.
    this.set2f("uWindow", d.win ? d.win[0] : 0, d.win ? d.win[1] : 1);
    this.set2f("uWindowLine", d.winLine ? d.winLine[0] : 0, d.winLine ? d.winLine[1] : 1);
    // The last step this variant recolours. Absent means the whole costume,
    // which is what every variant written before the steps existed wants.
    this.set1f("uLevel", d.level ?? 6);

    // The mask, when this character has one AND it has finished loading. Both
    // halves matter: the texture is fetched asynchronously, and binding a
    // missing key would hand the sampler Phaser's __MISSING texture — a
    // magenta-and-black chequer, which as a mask means "half of this character
    // is skin".
    //
    // Derived from the object's CURRENT texture rather than carried in
    // pipelineData, which is written once when the sprite is created. A sprite
    // changes sheet every time it swings and returns to idle, and a mask key
    // frozen at creation would be the idle mask painted over a spell frame —
    // the one thing a mask must never be is off by an animation.
    const key = gameObject.texture && maskTextureKey(gameObject.texture.key);
    const tex = key && this.game.textures.exists(key)
      ? this.game.textures.get(key).source[0].glTexture
      : null;
    if (tex) {
      this.bindTexture(tex, MASK_UNIT);
      // See note 5 in the header: unit 0 active again, or the next sprite's
      // sheet is bound over this mask and unit 0 keeps the last one's.
      this.gl.activeTexture(this.gl.TEXTURE0);
      this.set1i("uMaskSampler", MASK_UNIT);
      this.set1f("uHasMask", 1);
    } else {
      this.set1f("uHasMask", 0);
    }
  }
}

/**
 * Register the pipeline on a scene's renderer, once.
 *
 * Returns false on the Canvas renderer, where custom pipelines do not exist —
 * callers must treat that as "draw the variant untouched" rather than as an
 * error. A variant that renders as its base is wrong-coloured; one that throws
 * is a blank battle.
 */
export function installRampPipeline(scene) {
  const r = scene.renderer;
  if (!r || r.type !== Phaser.WEBGL || !r.pipelines) return false;
  if (r.pipelines.has(RAMP_PIPELINE)) return true;
  r.pipelines.add(RAMP_PIPELINE, new ElementRampPipeline(scene.game));
  return true;
}
