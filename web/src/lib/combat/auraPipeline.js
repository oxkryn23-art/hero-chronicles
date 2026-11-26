/**
 * The elemental aura, as a Phaser fragment shader.
 *
 * The battle runs on Phaser and Sprite Lab runs on Three, so there are two
 * shaders — but one copy of the maths: both paste `AURA_GLSL` from
 * auraQuad.ts, and both build their uniforms from `auraUniforms()`. This is
 * the same arrangement `rampPipeline.js` has with `RAMP_GLSL`, for the same
 * reason: "the lab shows a different aura than the fight" is a bug nobody
 * thinks to look for in a shader.
 *
 * WHAT THE QUAD IS. The aura is not a texture — the shader draws it from the
 * fragment's own place in the quad — so the Game Object exists only to give it
 * a rectangle to run over. That is a 1x1 white Image, stretched: the cheapest
 * quad Phaser will draw, one pixel of VRAM shared by every aura on screen.
 *
 * THREE THINGS COPIED FROM rampPipeline.js BECAUSE THEY ARE NOT OPTIONAL:
 *
 * 1. SinglePipeline, not MultiPipeline — Multi declares `uMainSampler` as an
 *    array and a one-sampler shader fails to link against it.
 * 2. flush() before writing uniforms in onBind, or the previous quad in the
 *    batch is drawn with this one's values. Auras batch harder than sprites
 *    do: they all share one texture, so without this every figure on screen
 *    would draw with whichever seed bound last.
 * 3. Failure is not fatal. No custom pipelines exist on the Canvas renderer;
 *    a fighter with no aura is a missing effect, a throw is a blank battle.
 *
 * THE Y FLIP. `auraPixel` wants uv with Y running UP, because that is where
 * the feet are and the whole shader thinks in "0 = feet, 1 = head". Phaser's
 * `outTexCoord.y` runs down the quad. One flip at the call site below, and the
 * shared maths needs to know nothing about which renderer it is in.
 */

import Phaser from "phaser";
import {
  AURA_FRAG_PHASER, AURA, auraUniforms, auraColors, auraBoxUniforms, BODY_ASPECT,
} from "./auraQuad";

export const AURA_PIPELINE = "ElementAura";
/** The 1x1 white texture every aura quad is stretched from. */
export const AURA_QUAD_TEXTURE = "__aura_quad";

/** Texture unit the aura shape binds to. 0 is the quad's own 1x1 white, which
 *  SinglePipeline forces there, so 1 is the first one nothing else claims —
 *  the same arrangement the recolour uses for the skin mask. */
const SHAPE_UNIT = 1;


export class ElementAuraPipeline extends Phaser.Renderer.WebGL.Pipelines.SinglePipeline {
  constructor(game) {
    super({ game, fragShader: AURA_FRAG_PHASER });
    /** Set once per frame by the scene; every aura reads the same clock. */
    this.auraTime = 0;
  }

  onBind(gameObject) {
    super.onBind(gameObject);
    const d = gameObject && gameObject.pipelineData;
    if (!d || !d.colors) return;

    // See note 2 in the header.
    this.flush();

    this.set1f("uTime", this.auraTime);
    // The figure's own seed, so eight fighters get eight line patterns out of
    // one shader. Three derives this from the mesh's world position; here it
    // is handed over per object, because a Phaser quad has no model matrix to
    // read it out of.
    this.set2f("uSeed", d.seed[0], d.seed[1]);
    this.set3f("uLo", d.colors[0][0], d.colors[0][1], d.colors[0][2]);
    this.set3f("uHi", d.colors[1][0], d.colors[1][1], d.colors[1][2]);
    for (const [name, v] of Object.entries(auraUniforms(AURA, !!d.front))) {
      this.set1f(name, v);
    }
    // THE AURA SHAPE. `d.field` is the sidecar sheet for the frame this
    // figure is showing and `d.rect` is that frame's cell in it, both written
    // by the scene every frame (see BattleSpriteScene's _syncAuras) because
    // both change with the animation.
    //
    // The quad uniforms come from auraBoxUniforms, which is the LAB'S OWN
    // arithmetic — one copy, two renderers, the same arrangement AURA_GLSL
    // has. A second transcription is how the lab and the fight start
    // disagreeing about where a figure's aura ends, which is not a thing
    // anyone would think to look for in a shader.
    const shape = d.field && this.game.textures.exists(d.field)
      ? this.game.textures.get(d.field).source[0].glTexture : null;
    if (shape && d.box) {
      this.bindTexture(shape, SHAPE_UNIT);
      this.set1i("uAlphaField", SHAPE_UNIT);
      this.set4f("uAlphaFieldRect", d.rect[0], d.rect[1], d.rect[2], d.rect[3]);
      for (const [name, v] of Object.entries(
        auraBoxUniforms(d.box, d.bodyH, d.aspect ?? BODY_ASPECT, AURA))) {
        this.set1f(name, v);
      }
    } else {
      // NO SHAPE SHEET YET, so no aura — not a differently-shaped one. There
      // is no second shape to fall back to any more: the width curve that used
      // to stand in here was deleted once every packed sheet had a baked
      // shape, and a figure glowing in the old shape beside one glowing in the
      // new was the outcome that decision existed to avoid. uAlphaFieldMix 0
      // multiplies the streaks away; the white texel keeps the sampler bound
      // to something known rather than to whatever unit 1 was last holding.
      const white = this.game.textures.exists(AURA_QUAD_TEXTURE)
        ? this.game.textures.get(AURA_QUAD_TEXTURE).source[0].glTexture : null;
      if (white) {
        this.bindTexture(white, SHAPE_UNIT);
        this.set1i("uAlphaField", SHAPE_UNIT);
      }
      this.set4f("uAlphaFieldRect", 0, 0, 1, 1);
      this.set1f("uAlphaFieldMix", 0);
    }
    // ...then this figure's own reaction over the top. Written after the
    // resting values on purpose: the settings say what an aura looks like, the
    // fx say what it is doing right now, and the second must win.
    const fx = d.fx;
    if (fx) {
      this.set1f("uPulse", fx.pulse);
      this.set1f("uFlash", fx.flash);
      // Its OWN clock, not the scene's. A reacting aura runs its streaks
      // faster, and multiplying a shared clock would make every line jump the
      // moment the rate changed; a per-figure time that advances at its own
      // rate stays continuous through the change.
      this.set1f("uTime", fx.t);
    }
  }
}

/**
 * Register the pipeline and its quad texture on a scene, once.
 *
 * Returns false on the Canvas renderer — callers must treat that as "this
 * fighter has no aura", not as an error. See note 3 in the header.
 */
export function installAuraPipeline(scene) {
  const r = scene.renderer;
  if (!r || r.type !== Phaser.WEBGL || !r.pipelines) return false;
  if (!scene.textures.exists(AURA_QUAD_TEXTURE)) {
    // 1x1 white. The shader ignores the sample entirely; this exists so Phaser
    // has something to build a quad and a texture coordinate from.
    const c = scene.textures.createCanvas(AURA_QUAD_TEXTURE, 1, 1);
    c.context.fillStyle = "#ffffff";
    c.context.fillRect(0, 0, 1, 1);
    c.refresh();
  }
  if (!r.pipelines.has(AURA_PIPELINE)) {
    r.pipelines.add(AURA_PIPELINE, new ElementAuraPipeline(scene.game));
  }
  return true;
}

// The aura's blend is separateAddBlend() from ../phaserBlend.js — an aura is a
// big mostly-empty additive quad over a transparent canvas, exactly the draw
// Phaser's raw ADD cuts a rectangle with. It lived here until the chest and
// the village needed it too.

/**
 * Build one fighter's two aura quads: behind the sprite and across it.
 *
 * `bodyH` is the character's STANDING height in screen pixels — not the
 * sprite's frame height, which is mostly empty padding. The caller works it
 * out from `charFracOf`, the same number `planeMetrics` uses in the lab, so
 * both renderers size an aura against the same body.
 *
 * Nothing is positioned here: the caller owns that, every frame, off the
 * sprite it belongs to, and so is the reaction — see the note on setPipeline
 * below.
 */
export function makeAuraQuads(scene, element, seed, blendMode) {
  const [lo, hi] = auraColors(element);
  const colors = [
    [lo.r, lo.g, lo.b],
    [hi.r, hi.g, hi.b],
  ];
  return [false, true].map((front) => {
    const q = scene.add.image(0, 0, AURA_QUAD_TEXTURE);
    // No size here either: the quad IS the sheet's own box and the sheet
    // changes with the clip, so the caller sets it every frame off the sprite.
    q.setBlendMode(blendMode);
    // No `fx` here on purpose. setPipeline COPIES the data it is given — the
    // object that comes back out of pipelineData is not the one that went in,
    // so a reaction object handed over at creation would be a dead copy and
    // nothing the scene later wrote to it would ever reach the shader. That
    // exact mistake drew a perfectly still aura through a whole spell. The
    // caller writes `pipelineData.fx` itself, every frame.
    q.setPipeline(AURA_PIPELINE, { colors, seed, front }, true);
    q.auraFront = front;
    return q;
  });
}

