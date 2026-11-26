/**
 * The elemental recolour on a plain 2D image, as a one-quad WebGL pass.
 *
 * THE THIRD BINDING OF ONE SHADER. `rampPipeline.js` binds `RAMP_GLSL` for
 * Phaser and `threeRamp.ts` binds it for Three.js; this binds it for an image
 * that is not in a scene at all - a hero's head avatar, painted into a canvas
 * by `heroAvatarAura.ts`. The maths is still only in `elementRamp.ts`, which is
 * the point: three renderers cannot disagree about what a variant looks like.
 *
 * WHY NOT DO IT ON THE CPU. A TypeScript port of `applyElementRamp` would be a
 * second implementation of the one thing this repo is careful to keep single,
 * and it would drift the first time a stop, a window or the lift changes. The
 * cost of not porting it is a WebGL context per painted avatar, which is paid
 * once: `heroAvatar.ts` caches the finished canvas by hero, size and frame.
 *
 * STRAIGHT ALPHA, NOT PREMULTIPLIED, and that is the one difference from the
 * Phaser binding. Phaser hands its shader premultiplied colour and divides by
 * alpha to get back to straight; an `<img>` uploaded with
 * UNPACK_PREMULTIPLY_ALPHA_WEBGL off is already straight, so dividing here
 * would brighten every semi-transparent edge pixel.
 *
 * NULL IS A REAL ANSWER. No WebGL, no mask, a context that will not compile -
 * the caller draws the head exactly as it did before this file existed. An
 * avatar in the wrong colour is a character that looks like its base; one that
 * throws is an empty tile.
 */

import { RAMP_GLSL, type RampData } from "./elementRamp";

// The same shape heroAvatarAura.ts uses, so a head can be handed straight over.
// CanvasImageSource is wider than TexImageSource by SVGImageElement, which a
// head avatar is never - the cast at the upload is where that is asserted.
type ImageLike = CanvasImageSource & { width: number; height: number };

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG = `
precision mediump float;
uniform sampler2D uHead;
uniform sampler2D uMaskSampler;
//: How far down its own ramp step 2 - the eyes - is pulled. 1.0 is the
//: identity and today's picture; below 1.0 the iris lands on a darker stop of
//: the SAME palette. See EYE_DARK below for why it lives here and not in
//: RAMP_GLSL, and why it scales the input rather than the output.
uniform float uEyeDark;
//: GLASSES FRAMES - mask #00B300, see FRAME_MASK below. 0 is off and today's
//: picture: the branch is never entered. 1 draws a frame pixel through its own
//: four stops (uFrame0..3, linear), 2 through the character's element ramp.
uniform float uFrameMode;
uniform vec3 uFrame0;
uniform vec3 uFrame1;
uniform vec3 uFrame2;
uniform vec3 uFrame3;
//: One OUTPUT pixel, in uv. The frame flag is looked for across the pixel's
//: footprint, not at its centre, because a frame is a thin line: at 220 px out
//: of 512 a 1-2 px line is missed by half the pixels a single sample takes.
uniform float uPix;
//: 1 = draw the frames ONLY, every other pixel transparent - a layer to lay
//: over a head drawn some other way (a base hero's, which is not recoloured).
uniform float uFrameOnly;
//: THE AVATAR'S OWN LOOK - four switches, each off at 0 and each documented at
//: AvatarLook below. They are in this binding and not in RAMP_GLSL for the
//: reason uEyeDark is: the battle and the lab share that chunk, and none of
//: this is theirs.
uniform float uEyesFull;
uniform vec4 uEyeBox;
uniform float uEyeSoft;
//: THE EYES' OWN LIGHTNESS WINDOW (AvatarLook.eyes.window). Off at uEyeWinOn 0,
//: where the iris goes through the row's window like every reached pixel.
uniform float uEyeWinOn;
uniform vec2 uEyeWin;
//: Per-eye light balance (AvatarLook.eyes.gain): the left eye of the box (uv x
//: below its middle) is scaled by .x, the right by .y, in linear light. (1, 1)
//: is the identity and every hero without an entry.
uniform vec2 uEyeGain;
uniform float uHairEven;
uniform float uHairRef;
uniform vec2 uOmbre;
uniform vec3 uOmb0;
uniform vec3 uOmb1;
uniform vec3 uOmb2;
uniform vec3 uOmb3;
//: One MASK texel, in uv: the neighbourhoods below are measured in mask texels.
uniform float uMaskPx;
varying vec2 vUv;

${RAMP_GLSL}

// A frame pixel: step 7 (green 0.7) with red and blue both ~0. Steps 7-9 also
// turn up where a white or yellow protected prop's edge fades out, but those
// carry red as well (white is r = g = b, yellow r = g), so they never match.
float frameAt(vec2 uv) {
  vec4 q = texture2D(uMaskSampler, uv);
  return step(abs(rampStepOf(q.g) - 7.0), 0.5) * step(q.r, 0.05) * step(q.b, 0.05) * step(0.5, q.a);
}

vec3 frameLookup(float t) {
  vec3 a = mix(uFrame0, uFrame1, clamp(t / 0.3333, 0.0, 1.0));
  vec3 b = mix(uFrame1, uFrame2, clamp((t - 0.3333) / 0.3333, 0.0, 1.0));
  vec3 c = mix(uFrame2, uFrame3, clamp((t - 0.6666) / 0.3334, 0.0, 1.0));
  return t < 0.3333 ? a : (t < 0.6666 ? b : c);
}

float lumaOf(vec3 srgb) {
  return dot(rampToLinear(srgb), vec3(0.2126, 0.7152, 0.0722));
}

// L* / 100 of a colour, as the element ramp indexes it.
float lightnessOf(vec3 srgb) {
  float Y = lumaOf(srgb);
  float f = Y > 0.008856 ? pow(Y, 1.0 / 3.0) : 7.787 * Y + 16.0 / 116.0;
  return clamp((116.0 * f - 16.0) / 100.0, 0.0, 1.0);
}

// 1.0 where the mask says EYE (step 2) / HAIR (step 1, not skin).
float eyeAt(vec2 uv) {
  float s = rampStepOf(texture2D(uMaskSampler, uv).g);
  return step(1.5, s) * step(s, 2.5);
}
float hairAt(vec2 uv) {
  vec4 q = texture2D(uMaskSampler, uv);
  float s = rampStepOf(q.g);
  return step(0.5, s) * step(s, 1.5) * step(q.r, 0.5) * step(0.5, q.a);
}

vec3 ombreLookup(float t) {
  vec3 a = mix(uOmb0, uOmb1, clamp(t / 0.3333, 0.0, 1.0));
  vec3 b = mix(uOmb1, uOmb2, clamp((t - 0.3333) / 0.3333, 0.0, 1.0));
  vec3 c = mix(uOmb2, uOmb3, clamp((t - 0.6666) / 0.3334, 0.0, 1.0));
  return t < 0.3333 ? a : (t < 0.6666 ? b : c);
}

void main() {
  vec4 src = texture2D(uHead, vUv);
  // Invisible pixels keep their own colour: a luminance ramp maps 0 to its
  // shadow stop, and a dark ring around the head is what bilinear sampling
  // would then spread over the aura behind it.
  if (src.a <= 0.0) { gl_FragColor = src; return; }
  if (uFrameMode > 0.5) {
    // The centre and four points 0.375 of an output pixel out: any of them on
    // a frame texel makes this a frame pixel.
    float d = 0.375 * uPix;
    float fr = max(frameAt(vUv), max(max(frameAt(vUv + vec2(-d, -d)), frameAt(vUv + vec2(d, -d))),
                                     max(frameAt(vUv + vec2(-d, d)), frameAt(vUv + vec2(d, d)))));
    if (fr > 0.5) {
      if (uFrameMode < 1.5) {
        // The frame's own lightness, perceptual as the element ramp indexes
        // it, onto the frame's own four stops: the metal keeps its shading.
        float Y = dot(rampToLinear(src.rgb), vec3(0.2126, 0.7152, 0.0722));
        float f = Y > 0.008856 ? pow(Y, 1.0 / 3.0) : 7.787 * Y + 16.0 / 116.0;
        float L = clamp((116.0 * f - 16.0) / 100.0, 0.0, 1.0);
        gl_FragColor = vec4(rampToSrgb(frameLookup(L)), src.a);
      } else {
        // Step 0 is reached by every variant, and skin 0: the frame takes the
        // element whatever the row's level and whatever the red channel said.
        gl_FragColor = vec4(applyElementRamp(src.rgb, 0.0, 0.0), src.a);
      }
      return;
    }
    if (uFrameOnly > 0.5) { gl_FragColor = vec4(0.0); return; }
  }
  vec4 m = texture2D(uMaskSampler, vUv);
  float step_ = rampStepOf(m.g);

  // THE EYES, PULLED DOWN THEIR OWN RAMP. The ramp is indexed by the pixel's
  // own lightness, and an iris and a lock of hair that happen to sit at the
  // same lightness come out the same colour - which is why the water iris read
  // as a pale chip of the hair rather than as an eye. Scaling the colour handed
  // to the ramp lowers that index, so the iris lands on a DARKER STOP OF THE
  // SAME PALETTE rather than on grey: the hue is the element's, only the stop
  // moves.
  //
  // THE INPUT, NOT THE OUTPUT. Multiplying the finished colour would darken it
  // towards black and take the saturation with it. Multiplying the input leaves
  // the saturation weight alone as well - \`sat\` is (max - min) / max, which is
  // invariant under a uniform scale - so only the stop changes and nothing else
  // in the maths notices.
  //
  // NOT IN RAMP_GLSL, on purpose. That chunk is shared by three renderers
  // (rampPipeline.js for Phaser, threeRamp.ts for Three, this one), and a
  // uniform added there is one every binding has to write or the shader reads
  // whatever the GPU had lying about. This is an AVATAR question - a face is
  // the only place an iris is bigger than a pixel - so it stays in the avatar's
  // own binding.
  float eye = step(1.5, step_) * step(step_, 2.5);   // 1.0 exactly on step 2
  vec3 lit = src.rgb * mix(1.0, uEyeDark, eye);
  float hair = step(0.5, step_) * step(step_, 1.5) * step(m.r, 0.5);

  // HAIR EVEN. A hair pixel lighter than the hair around it is pulled down to
  // it before the ramp, the way uEyeDark scales the eyes: the ramp is indexed
  // by lightness, so a pale tip lands on a lighter stop than the lock it hangs
  // from and reads as a strand of another colour. "Around" is the mean of the
  // hair found on three rings (12, 28 and 48 mask texels, 8 taps each). HOW
  // MUCH is allowed depends on where the pixel sits: deep in the hair (most
  // taps are hair) it may be 1.6x its surroundings, so a broad highlight keeps
  // its sheen; a thin tip over the face (few taps are hair) is held to
  // uHairEven x the hero's typical hair, uHairRef - its own neighbours are
  // other tips, which is why the local mean alone did not move it.
  if (uHairEven > 0.0 && hair > 0.5) {
    float hs = 0.0;
    float hn = 0.0;
    for (int i = 0; i < 24; i++) {
      float ha = float(i) * 0.7854 + (i < 8 ? 0.0 : (i < 16 ? 0.3927 : 0.1963));
      vec2 ho = vec2(cos(ha), sin(ha)) * (i < 8 ? 12.0 : (i < 16 ? 28.0 : 48.0)) * uMaskPx;
      float isH = hairAt(vUv + ho);
      hs += isH * lumaOf(texture2D(uHead, vUv + ho).rgb);
      hn += isH;
    }
    float around = hn > 2.5 ? hs / hn : uHairRef;
    float hY = lumaOf(lit);
    float hcap = mix(min(around, uHairRef) * uHairEven, around * 1.6, smoothstep(0.45, 0.9, hn / 24.0));
    if (hY > hcap) lit = rampToSrgb(rampToLinear(lit) * ((hcap + (hY - hcap) * 0.08) / hY));
  }

  // EYES FULL. An avatar's eyes are recoloured whatever the row's level: the
  // eye is handed to the ramp as step 0, which every row reaches (the frame
  // above uses the same trick). A row's level cannot do this - the sprite
  // masks have no eyes, their step 2 is the anti-aliased seam of the trims, and
  // level 2 draws those seams in battle.
  //
  // THE EYES ARE A PLACE, NOT JUST STEP 2. A mask's step 2 is also the
  // anti-aliased seam between two other steps, all over a costume, and on some
  // heroes a painted part of its own - neither rule below is about those, and
  // no test on the mask alone tells a thick seam from an iris (eight taps three
  // texels out were tried: grayet's trims passed). So the hero says where its
  // eyes are: uEyeBox, a rectangle in uv, and nothing outside it is an eye.
  float iris = eye * uEyesFull * step(uEyeBox.x, vUv.x) * step(vUv.x, uEyeBox.z)
             * step(uEyeBox.y, vUv.y) * step(vUv.y, uEyeBox.w)
             * step(m.r, 0.5);   // an eye still painted as skin keeps its own colour, exactly

  // THE EYES' OWN WINDOW. A row's window is chosen for its hair and trims, and
  // a narrow one stretches an iris's own contrast with it: feeklite's [0, 0.36]
  // drew one iris flat white and left the other a blotch (2026-10-02). With a
  // window of its own the iris lands on the palette where THAT window puts it:
  // its lightness is moved to the spot the row's line window maps to the same
  // place, and the colour scaled to it uniformly, which keeps its saturation
  // (the reason uEyeDark scales the input, above).
  // EYE BALANCE. A render lights the two eyes differently - feekin's right one
  // sits in shadow, its iris 7 L* darker than the left on the head itself - and
  // the ramp, indexed by lightness, carries that difference into the colour.
  // Each iris is scaled to the pair's mean first, uniformly, so its saturation
  // is untouched (the reason uEyeDark scales the input, above).
  if (iris > 0.5) {
    float eg = vUv.x < (uEyeBox.x + uEyeBox.z) * 0.5 ? uEyeGain.x : uEyeGain.y;
    if (eg != 1.0) lit = rampToSrgb(rampToLinear(lit) * eg);
  }
  if (uEyeWinOn > 0.5 && iris > 0.5) {
    float eL = lightnessOf(lit);
    float et = clamp((eL - uEyeWin.x) / max(uEyeWin.y - uEyeWin.x, 0.0001), 0.0, 1.0);
    float wL = uWindowLine.x + (uWindowLine.y - uWindowLine.x) * et;
    float fy = (wL * 100.0 + 16.0) / 116.0;
    float wY = fy * fy * fy > 0.008856 ? fy * fy * fy : (fy - 16.0 / 116.0) / 7.787;
    float eY = lumaOf(lit);
    if (eY > 0.0) lit = rampToSrgb(rampToLinear(lit) * (wY / eY));
  }
  vec3 col = applyElementRamp(lit, m.r, mix(step_, 0.0, iris));

  // IRIS EDGE. The mask is sampled texel-exact, so a recoloured iris ends on a
  // staircase against the unrecoloured lid and sclera and reads as cut out. An
  // eye pixel is mixed back towards its own colour by how little of its
  // neighbourhood (itself + 8 taps at uEyeSoft mask texels) is eye. Inward
  // only: a pixel that is not eye is never touched.
  if (uEyeSoft > 0.0 && iris > 0.5) {
    float r = uEyeSoft * uMaskPx;
    float cov = 1.0 + eyeAt(vUv + vec2(r, 0.0)) + eyeAt(vUv + vec2(-r, 0.0))
              + eyeAt(vUv + vec2(0.0, r)) + eyeAt(vUv + vec2(0.0, -r))
              + eyeAt(vUv + vec2(r, r) * 0.7071) + eyeAt(vUv + vec2(-r, r) * 0.7071)
              + eyeAt(vUv + vec2(r, -r) * 0.7071) + eyeAt(vUv + vec2(-r, -r) * 0.7071);
    col = mix(src.rgb, col, smoothstep(0.15, 1.0, cov / 9.0));
  }

  // OMBRE. Hair blends from the row's own palette (roots) to a second palette
  // (tips, uOmb0..3) down the PICTURE: uOmbre is where it starts and where it
  // is complete, 0..1 from the top. It follows the picture's height, not each
  // strand. (0, 0) is off.
  if (uOmbre.y > uOmbre.x && hair > 0.5) {
    col = mix(col, rampToSrgb(ombreLookup(lightnessOf(lit))), smoothstep(uOmbre.x, uOmbre.y, vUv.y));
  }
  gl_FragColor = vec4(col, src.a);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn("rampCanvas: shader did not compile -", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/** Upload an image. NEAREST for the mask: its channels are FLAGS, and smoothing
 *  them invents steps between the painted ones. */
function texture(gl: WebGLRenderingContext, img: ImageLike, smooth: boolean): WebGLTexture | null {
  const t = gl.createTexture();
  if (!t) return null;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img as TexImageSource);
  const f = smooth ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/**
 * `head` recoloured by `ramp`, with `mask` carrying skin in red and the step in
 * green, as a canvas of `size` square. Null when it cannot be done.
 */
/**
 * The identity. `src.rgb * 1.0` is exact in floating point, so a call that
 * leaves `eyeDark` out draws the pixel it drew before this existed - which is
 * the claim, and it is checked by rendering both ways rather than asserted.
 */
export const EYE_DARK_OFF = 1.0;

/**
 * GLASSES FRAMES: the mask colour a hand-drawn overlay marks them with -
 * `#00B300`, step 7 in green, nothing in red or blue. Chosen on 2026-09-29
 * because it is the one value NO mask held: steps 1-5 and the default 6 are
 * the parts, red is skin, blue is the packer's snap flag and white/yellow are
 * protected props, and a scan of the ten avatar masks and all 600 packed sprite
 * masks found no pixel at step 7 with red and blue both at 0.
 */
export const FRAME_MASK = [0, 179, 0] as const;

/** Four stops, sRGB 0-255, dark to light. */
export type FrameStops = readonly [readonly number[], readonly number[], readonly number[], readonly number[]];

/**
 * How a frame pixel is drawn. `null` - the default - is today: the frame goes
 * down the normal path (step 7 is a step no row reaches, so it keeps its own
 * colour, or takes the row's floorBase tone). `stops` puts it on four fixed
 * stops, `element` on the character's own ramp.
 */
export type FrameStyle = { kind: "stops"; stops: FrameStops } | { kind: "element" };

/**
 * THE AVATAR'S OWN LOOK: what a head avatar draws differently from the battle.
 *
 * All of it lives in this binding and none of it in RAMP_GLSL, so the battle
 * (rampPipeline.js) and the lab (threeRamp.ts) cannot see it - a face is the
 * only place an iris or a single strand is bigger than a pixel.
 *
 * `AVATAR_LOOK_OFF` is the identity: every switch at the value that runs no
 * code, which is the picture this function drew before the type existed. That
 * is a claim about pixels and it was checked as one - 180 squares and the
 * battle's 200 rendered before and after.
 */
export interface AvatarLook {
  /**
   * The eyes: mask step 2 INSIDE `box` (x0, y0, x1, y1 in uv, 0..1 from the
   * top left) is recoloured whatever the row's `level`, and its edge feathered
   * over `soft` mask texels (0 for a hard edge). Step 2 outside the box is a
   * seam or a costume part and is left to the row. Null is off.
   */
  eyes: {
    box: readonly [number, number, number, number]; soft: number;
    /** The iris's own lightness window, in place of the row's. Absent: the row's. */
    window?: readonly [number, number];
    /** Linear-light scale of the left and the right iris, to light them alike. Absent: (1, 1). */
    gain?: readonly [number, number];
  } | null;
  /**
   * Pull hair lighter than the hair around it down to it: `ratio` is how far
   * above the hero's typical hair a tip may stay, `ref` that typical hair as
   * linear luminance (the median over the mask's hair). Null is off.
   */
  hairEven: { ratio: number; ref: number } | null;
  /**
   * Blend the hair from the row's palette to `stops` down the picture, from
   * `from` to `to` (0..1 from the top). Null is off.
   */
  ombre: { from: number; to: number; stops: FrameStops } | null;
}

export const AVATAR_LOOK_OFF: AvatarLook = { eyes: null, hairEven: null, ombre: null };

const srgbToLinear = (c: number): number => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/**
 * ONE WebGL context and one linked program for every recolour on the page.
 *
 * It used to be a new canvas, a new context and a fresh compile per call -
 * per avatar, per full body - and a 70-hero roster made 140 contexts in one
 * go (Chrome keeps 16 alive and loses the rest), with ~30 ms an avatar spent
 * creating and compiling. Measured 2026-10-01. The canvas is resized for each
 * call, which clears it, and every caller draws the result into its own
 * canvas straight away (heroAvatarAura.ts, bake/paintArt.ts), so the next
 * call reusing it takes nothing from anybody. A lost context is rebuilt.
 */
let shared: { canvas: HTMLCanvasElement; gl: WebGLRenderingContext; prog: WebGLProgram } | null = null;

function sharedGl(): typeof shared {
  if (shared && !shared.gl.isContextLost()) return shared;
  shared = null;
  const canvas = document.createElement("canvas");
  const gl = (canvas.getContext("webgl", { premultipliedAlpha: false, alpha: true })
    || canvas.getContext("experimental-webgl", { premultipliedAlpha: false, alpha: true })
  ) as WebGLRenderingContext | null;
  if (!gl) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const prog = vs && fs ? gl.createProgram() : null;
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn("rampCanvas: program did not link -", gl.getProgramInfoLog(prog));
    return null;
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  shared = { canvas, gl, prog };
  return shared;
}

/**
 * The recoloured picture, on the SHARED canvas: draw it into your own before
 * the next call, which overwrites it.
 */
export function rampImageToCanvas(
  head: ImageLike, mask: ImageLike, ramp: RampData, size: number,
  eyeDark: number = EYE_DARK_OFF,
  frame: FrameStyle | null = null,
  frameOnly = false,
  look: AvatarLook = AVATAR_LOOK_OFF,
): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const ctx = sharedGl();
  if (!ctx) return null;
  const { canvas, gl, prog } = ctx;
  canvas.width = size;
  canvas.height = size;
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  const headTex = texture(gl, head, true);
  const maskTex = texture(gl, mask, false);
  if (!headTex || !maskTex) return null;
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, headTex);
  gl.uniform1i(gl.getUniformLocation(prog, "uHead"), 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, maskTex);
  gl.uniform1i(gl.getUniformLocation(prog, "uMaskSampler"), 1);

  // The same uniforms rampPipeline.js writes, in the same units. Anything this
  // forgets draws the character in somebody else's look, silently.
  const u = (n: string) => gl.getUniformLocation(prog, n);
  gl.uniform3fv(u("uStop0"), ramp.stops[0]!);
  gl.uniform3fv(u("uStop1"), ramp.stops[1]!);
  gl.uniform3fv(u("uStop2"), ramp.stops[2]!);
  gl.uniform3fv(u("uStop3"), ramp.stops[3]!);
  gl.uniform1f(u("uFloor"), ramp.floor);
  gl.uniform1f(u("uFloorBase"), ramp.floorBase);
  gl.uniform1f(u("uSatLo"), ramp.satLo);
  gl.uniform1f(u("uSatHi"), ramp.satHi);
  gl.uniform2f(u("uWindow"), ramp.win[0], ramp.win[1]);
  gl.uniform2f(u("uWindowLine"), ramp.winLine[0], ramp.winLine[1]);
  gl.uniform1f(u("uLevel"), ramp.level);
  gl.uniform1f(u("uEyeDark"), eyeDark);
  // Written on every call, off included: an unwritten uniform reads 0, which
  // happens to be "off" for the mode but not a defined value for the stops.
  const fs4 = frame?.kind === "stops" ? frame.stops : [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  gl.uniform1f(u("uFrameMode"), frame === null ? 0 : frame.kind === "stops" ? 1 : 2);
  gl.uniform3fv(u("uFrame0"), fs4[0]!.map(srgbToLinear));
  gl.uniform3fv(u("uFrame1"), fs4[1]!.map(srgbToLinear));
  gl.uniform3fv(u("uFrame2"), fs4[2]!.map(srgbToLinear));
  gl.uniform3fv(u("uFrame3"), fs4[3]!.map(srgbToLinear));
  gl.uniform1f(u("uPix"), 1 / size);
  gl.uniform1f(u("uFrameOnly"), frameOnly && frame !== null ? 1 : 0);
  // The look, every uniform written on every call for the same reason.
  const omb = look.ombre?.stops ?? [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const box = look.eyes?.box ?? [0, 0, 0, 0];
  gl.uniform1f(u("uEyesFull"), look.eyes ? 1 : 0);
  gl.uniform4f(u("uEyeBox"), box[0], box[1], box[2], box[3]);
  gl.uniform1f(u("uEyeSoft"), look.eyes?.soft ?? 0);
  const eyeWin = look.eyes?.window;
  gl.uniform1f(u("uEyeWinOn"), eyeWin ? 1 : 0);
  gl.uniform2f(u("uEyeWin"), eyeWin?.[0] ?? 0, eyeWin?.[1] ?? 1);
  gl.uniform2f(u("uEyeGain"), look.eyes?.gain?.[0] ?? 1, look.eyes?.gain?.[1] ?? 1);
  gl.uniform1f(u("uHairEven"), look.hairEven?.ratio ?? 0);
  gl.uniform1f(u("uHairRef"), look.hairEven?.ref ?? 0);
  gl.uniform2f(u("uOmbre"), look.ombre?.from ?? 0, look.ombre?.to ?? 0);
  gl.uniform3fv(u("uOmb0"), omb[0]!.map(srgbToLinear));
  gl.uniform3fv(u("uOmb1"), omb[1]!.map(srgbToLinear));
  gl.uniform3fv(u("uOmb2"), omb[2]!.map(srgbToLinear));
  gl.uniform3fv(u("uOmb3"), omb[3]!.map(srgbToLinear));
  gl.uniform1f(u("uMaskPx"), 1 / mask.width);

  gl.viewport(0, 0, size, size);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  gl.deleteTexture(headTex);
  gl.deleteTexture(maskTex);
  gl.deleteBuffer(buf);
  return canvas;
}
