// ===========================================================================
//  phaserBlend.js — the ONE additive blend every Phaser scene uses.
//
//  Never `Phaser.BlendModes.ADD`, `blendMode: "ADD"` or a scene's own
//  `renderer.addBlendMode(...)`: phaserRendering.test.ts fails on any of them
//  outside this file and says why. This file
//  deliberately imports no Phaser, so a scene that loads Phaser lazily does not
//  pull it in early by importing this.
// ===========================================================================

/** `Phaser.BlendModes.ADD`. Only returned on the Canvas renderer, where the
 *  separate-alpha problem below does not exist and there is no addBlendMode. */
const CANVAS_ADD = 1;

/**
 * The additive blend that does NOT eat destination alpha, registered once per
 * game run and cached on the game registry.
 *
 * Phaser's own `BlendModes.ADD` is `blendFunc(gl.ONE, gl.DST_ALPHA)` for BOTH
 * colour and alpha. On a canvas with `transparent: true` — every game canvas in
 * this client — `dst.a < 1` wherever nothing opaque has been drawn yet, and
 * under that formula every ADD draw multiplies whatever sits beneath its WHOLE
 * QUAD by `dst.a`, not just where it painted something; alpha squares down each
 * time two soft layers overlap. The quad's edge is where the dimming stops,
 * which shows as a visible rectangle. Measured: under a second soft glow's quad,
 * where that glow itself draws nothing, a pixel of the first glow fell from
 * alpha 88 to 30; just outside the quad it stayed 101.
 *
 * `[ONE, ONE, ONE, ONE_MINUS_SRC_ALPHA]` sums RGB unconditionally and lets alpha
 * accumulate the ordinary Porter-Duff way instead. On an opaque destination the
 * two formulas coincide, which is why the bug hides wherever an opaque
 * background is drawn first.
 *
 * Found in the summon ritual, where the fix was first
 * written inline; the battle aura then got its own copy. Both now call this.
 */
export function separateAddBlend(scene) {
  const reg = scene.game.registry;
  if (reg.has("BLEND_ADD_SEPARATE")) return reg.get("BLEND_ADD_SEPARATE");
  const gl = scene.renderer && scene.renderer.gl;
  if (!gl) return CANVAS_ADD;
  const mode = scene.renderer.addBlendMode(
    [gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA],
    gl.FUNC_ADD,
  );
  // Once per GAME, not per scene boot: re-registering on every restart grows
  // the renderer's own blend table without bound.
  reg.set("BLEND_ADD_SEPARATE", mode);
  return mode;
}
