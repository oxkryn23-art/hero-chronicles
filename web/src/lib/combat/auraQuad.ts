/**
 * The ELEMENTAL AURA: vertical streaks around a figure and across it.
 *
 * Two additive quads per figure — one behind the sprite, one in front — sharing
 * one procedural shader. The streaks are generated in the fragment shader from
 * a hash of the quad's own world position, so every figure gets its own line
 * pattern out of ONE material and ONE draw call per pass. Nothing is drawn per
 * line on the CPU.
 *
 * WHY NOT THE PROTOTYPE'S APPROACH. The prototype this was tuned on drew each
 * line as its own canvas rect and clipped the result with the silhouette
 * fattened sideways. Both parts had to go:
 *
 *   - per-line CPU drawing cost 0.32 ms per figure. Sixteen figures stand in
 *     the Variants tab, which is 5 ms of a 16.7 ms frame spent on decoration.
 *   - clipping to the silhouette made the aura END exactly on the character's
 *     outline, and a hard edge tracing a body reads as a hitbox, not as light.
 *
 * So the aura here knows NOTHING about the figure's shape. It is a column
 * whose lines each die at their own distance from the centre and dissolve
 * rather than stop (`uReachLo`/`uReachHi` below). Roughly half of them fall
 * short of the body's own width and the rest overhang it, so the outer edge is
 * ragged and moves — there is no line for the eye to trace.
 *
 * THE COLOUR IS NOT CHOSEN HERE. It is stops 1 and 2 of that element's ramp in
 * `ELEMENT_RAMPS`, the same table the recolour reads. An aura with its own
 * palette would drift from the character standing inside it the first time a
 * ramp is retuned — and the ramps have been retuned four times already.
 */

import * as THREE from "three";
import { ELEMENT_RAMPS } from "./elementRamp";

/**
 * The look, as the developer settled it on the Variants tab's own sliders.
 *
 * These are HIS numbers, the line that tab printed back:
 *
 *   count 255 · reach 1 · width 2.40 · height 0.15 · speed 0.70
 *   front 1.00 · spread 0.22 · vreach 0.00 · vspread 1.00 · drift 0.45
 *
 * Seven are dimensionless and are used verbatim. Three were read on that
 * page's own scale and are written here as the division that produces them, so
 * the slider value stays legible in the source rather than being replaced by a
 * decimal nobody can check:
 *
 *   reach 1 px   -> 1 / 125 px of body width      = 0.008 of the body width
 *   width 2.40   -> half-widths on a 1.243 px cell pitch = 1.9301 cells
 *   speed 0.70   -> cycles against a now/3200 clock       = 0.2187 per second
 *
 * THE FIRST TUNING HE ACTUALLY SAW. The round before this one was settled
 * against numbers the tab was not drawing — a stored blob was overriding them,
 * silently (see devSettings.ts). These were chosen against what was on screen.
 *
 * Two of them are at the end of their range and say something about the shape
 * the look ended up in. `vreach 0` means the aura stops at the feet and the
 * crown instead of overhanging: the quad is exactly the figure's own height.
 * `vspread 1` then scatters the lines' ends over the widest span there is, so
 * nothing survives of a shared top or bottom edge — those two together are a
 * figure-shaped haze rather than a column standing around one. `front 1.00`
 * runs the front pass at the same strength as the back, which is only
 * survivable because the lines are short, and because the head cut is
 * unconditional.
 */
export interface AuraSettings {
  /** Lines across the column. */
  count: number;
  /** How far past the body the column reaches, as a fraction of body width. */
  reach: number;
  /** Line half-width, in cell widths. */
  width: number;
  /** Segment length, as a fraction of the figure's standing height. */
  height: number;
  /** Cycles per second. The prototype ran its clock at now/3200. */
  speed: number;
  /** How much of the aura crosses the figure. 1.0 would fog it out. */
  front: number;
  /**
   * How far the aura reaches ABOVE the head and BELOW the feet, as a fraction
   * of the figure's own height. The vertical twin of `reach`.
   */
  vreach: number;
  /**
   * How much the lines' own top and bottom ends differ, 0..1.
   *
   * The vertical twin of `spread`, and the reason the aura stopped looking
   * like a box: every line used to travel the whole quad and be cut by one
   * fade shared by all of them, so they began at one height and ended at
   * another and the two showed as a rectangle's edges. Each line now gets its
   * own bottom and its own top, drawn independently, and dissolves into both.
   */
  vspread: number;
  /**
   * How far a line sways SIDEWAYS as it travels, in cell widths.
   *
   * Vertical motion alone reads as a curtain being pulled; a little sideways
   * drift, at a rate of the line's own, is what makes the same streaks read as
   * floating. 0 is the old straight rise.
   */
  drift: number;
  /**
   * How ragged the column's outer edge is: how much shorter the SHORTEST
   * lines are than the longest, 0..1.
   *
   * 0 makes every line reach the same distance, which draws the straight edge
   * the whole design exists to avoid. 1 lets some lines barely leave the body.
   * The pair it feeds is `uReachLo..uReachHi`, and only the low end moves —
   * `reach` is the control for the far end, so the two knobs stay orthogonal.
   */
  spread: number;
}

export const PROTO = { bodyPx: 125, clockS: 3.2, cellPx: (125 + 2 * 9) / 115 };

export const AURA: AuraSettings = {
  count: 255,
  reach: 1 / PROTO.bodyPx,
  width: 2.4 / PROTO.cellPx,
  height: 0.15,
  speed: 0.7 / PROTO.clockS,
  front: 1,
  spread: 0.22,
  vreach: 0,
  vspread: 1,
  drift: 0.45,
};

/**
 * The prototype page's own units, which is how the developer reads these.
 *
 * He tuned on a canvas where the figure was 125 px wide and the clock ran at
 * `now/3200`, and the numbers he sends are in those units. Converting in ONE
 * place, both ways, is what lets the sliders show `reach 9` while the shader
 * gets 0.072 — and what stops the two drifting into disagreement the next time
 * a value is copied out of the tab and into `AURA` above.
 *
 * The cell pitch is frozen at the prototype's own (125 + 2*9) / 115 = 1.243 px
 * rather than recomputed from the live values: if it moved with `reach`, then
 * dragging reach would silently change what `width` means.
 */

/** The six the prototype had, plus the one that was a shader constant. */
export interface ProtoSettings {
  count: number; reach: number; width: number; height: number;
  speed: number; front: number; spread: number;
  // The vertical three and the drift have no prototype equivalent — they were
  // shader constants, or did not exist — so they pass through unconverted.
  vreach: number; vspread: number; drift: number;
}

export function fromProto(p: ProtoSettings): AuraSettings {
  return {
    count: p.count,
    reach: p.reach / PROTO.bodyPx,
    width: p.width / PROTO.cellPx,
    height: p.height,
    speed: p.speed / PROTO.clockS,
    front: p.front,
    spread: p.spread,
    vreach: p.vreach,
    vspread: p.vspread,
    drift: p.drift,
  };
}

export function toProto(a: AuraSettings): ProtoSettings {
  return {
    count: a.count,
    reach: a.reach * PROTO.bodyPx,
    width: a.width * PROTO.cellPx,
    height: a.height,
    speed: a.speed * PROTO.clockS,
    front: a.front,
    spread: a.spread,
    vreach: a.vreach,
    vspread: a.vspread,
    drift: a.drift,
  };
}

/**
 * How wide a character is, as a fraction of its own standing height — the
 * FALLBACK, for anyone the packer has not measured.
 *
 * It used to be the only answer, declared once off three characters (hanca
 * 0.38, longbo 0.37, grayet 0.29). Measured against the whole roster that was
 * badly wrong for half of it: the gargoyle is 0.91, mohan 0.65, mesna 0.61 —
 * and 45% of the gargoyle's pixels sat outside its own glow. `bodyAspect` in
 * the manifest is the real number now, per character, and this is what a
 * character with no packed idle gets.
 */
export const BODY_ASPECT = 0.36;

/**
 * The quad's default span in column widths, for a caller that has not yet
 * replaced it with a sheet's own box.
 *
 * It used to be a real constant: the quad WAS this much wider than the reach
 * column, so the longest lines had somewhere to finish fading. That was the
 * bug behind the developer's "it overhangs too much" — lines reach out to
 * uReachHi = 1.20 of the column half-width and the quad stopped at 1.00, so
 * the outermost were still at a third of their brightness when the geometry
 * ended and every figure had a straight vertical seam at that distance. It is
 * a starting value now, overwritten by boxUniforms on the first write.
 */
const EDGE_ROOM = 1.25;
const REACH_HI = 1.2;
/** The front pass fades to nothing over the top of the figure — the developer's
 *  standing rule that the aura never crosses a face. Figure heights. */
const HEAD_FADE = 0.22;

const VERT = `
varying vec2 vUv;
varying vec2 vSeed;
void main() {
  vUv = uv;
  // The figure's own place in the world is its seed, so sixteen figures get
  // sixteen different line patterns out of one shared material.
  vSeed = vec2(modelMatrix[3][0], modelMatrix[3][1]);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * THE AURA MATHS, in one copy.
 *
 * Pasted by BOTH renderers — Sprite Lab's Three.js material below, and the
 * battle's Phaser pipeline in `auraPipeline.js` — exactly as `RAMP_GLSL` is.
 * Two shaders and one copy of the maths, so the lab and the fight cannot
 * disagree about what an aura looks like.
 *
 * `auraPixel` takes the quad's own uv with Y RUNNING UP (0 at the bottom edge,
 * where the feet are) and the figure's seed, and returns the colour to add and
 * how much of it. Phaser's texture coordinates run the other way, so that
 * caller flips one axis — see the note there. Everything else is uniforms, and
 * both callers set the same set from `auraUniforms()`.
 */
export const AURA_GLSL = `
uniform vec3 uLo;
uniform vec3 uHi;
uniform float uTime;
uniform float uCount;
uniform float uWidth;
uniform float uHeight;
uniform float uSpeed;
uniform float uStrength;
uniform float uHeadCut;
uniform float uReachLo;
uniform float uReachHi;
uniform float uVReach;
uniform float uVSpread;
uniform float uDrift;
// WHERE THE FIGURE IS INSIDE THE QUAD, in the quad's own uv. Four numbers
// rather than the two constants this used to bake in, because the quad stopped
// being a box built around the figure and became the frame's own box, which
// the figure does not sit in the middle of: originX puts its standing column
// off centre and feetOf puts its feet near the bottom.
//   uSpanX  — the quad's width in REACH COLUMN widths.
//   uSpanY  — the quad's height in FIGURE heights.
//   uCentreU/uFootV — the column's centre and the feet, in quad uv.
// The point of all four is that nothing else in here changes: the column and
// the lines keep the size they were tuned at however big the quad gets.
uniform float uSpanX;
uniform float uSpanY;
uniform float uCentreU;
uniform float uFootV;
// THE AURA SHAPE, baked from this frame's own alpha by repack_sheets.py's
// --pack-aura-shape: how far past the silhouette the streaks may reach, one
// soft field per frame, dilated and blurred and stored at a quarter pitch.
//
// NOT the skin mask, which is a different sheet doing a different job in the
// recolour shader - that one is mask everywhere and this one is the aura
// shape everywhere, and they never share a word.
//
// uAlphaFieldRect is this frame's cell in the shape sheet (xy corner, zw
// size, in uv). uAlphaFieldMix survives the deletion of the width curve it
// used to be weighed against: a figure whose shape sheet has not loaded yet
// draws nothing rather than a differently-shaped aura beside one that has.
uniform sampler2D uAlphaField;
uniform vec4 uAlphaFieldRect;
uniform float uAlphaFieldMix;
// THE REACTION, both at rest for anyone who does not drive them. The battle
// writes these per figure; the lab leaves them alone.
//   uPulse — brightness, 1 at rest. Scales the COLOUR, not the alpha, so the
//            additive contribution rises linearly instead of squaring and
//            then clipping against the alpha the framebuffer can hold.
//   uFlash — 0 at rest, 1 pushes every line to the element's hot stop.
uniform float uPulse;
uniform float uFlash;

// The quad's own span used to be two constants baked in here. They are uSpanX
// and uSpanY now, which is what let the quad become the sheet's own box
// without a slider moving.
const float HEAD_FADE = ${HEAD_FADE.toFixed(5)};
const float PI = 3.14159265;

vec4 hash4(vec2 p) {
  vec4 q = vec4(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)),
                dot(p, vec2(419.2, 371.9)), dot(p, vec2(53.7, 97.3)));
  return fract(sin(q) * 43758.5453);
}

vec4 auraPixel(vec2 uv, vec2 vSeed) {
  // Everything horizontal is measured in REACH COLUMN units, not in the quad's:
  // 1.0 is the column edge and the quad runs out past it by uSpanX, which is
  // the room the longest lines fade in. Keeping the cells in column units is
  // what lets uCount go on meaning "lines across the column" no matter how
  // much room the quad is given — and it is what let the quad grow from a box
  // around the figure to the frame's own box without a slider moving.
  float cu = (uv.x - uCentreU) * uSpanX + 0.5;
  float cellW = 1.0 / uCount;
  float base = floor(cu * uCount);
  // How far out this fragment is: 0 on the centre line, 1 at the column edge.
  // Every line's own cut-off is measured against this.
  float far = abs(cu - 0.5) * 2.0;

  // Vertically everything is in FIGURE heights: 0 is the feet, 1 the top of
  // the head, wherever in the quad those two happen to land. Working in the
  // figure's units rather than the quad's is what lets the vertical reach be a
  // slider — the quad grows around a figure that does not.
  float y = (uv.y - uFootV) * uSpanY;
  float sum = 0.0;

  // A line is at most about four cells wide, so five cells either side of the
  // fragment is every line that can possibly reach it.
  for (int k = -2; k <= 2; k++) {
    float id = base + float(k);
    vec4 h = hash4(vec2(id, 17.0) + vSeed * 3.137);
    vec4 g = hash4(vec2(id, 91.0) + vSeed * 1.771);

    // A little sideways sway, each line at its own rate and phase. Rising
    // alone reads as a curtain; this is what makes it read as floating.
    float dph = fract(h.x + g.y);
    float drift = uDrift * (g.y - 0.5) * sin(uTime * (0.7 + 1.1 * dph) + dph * 6.2831);
    float lx = (id + 0.5 + (h.x - 0.5) * 1.4 + drift) * cellW;
    float halfW = uWidth * (0.7 + 1.1 * h.y) * cellW;
    float d = (cu - lx) / halfW;
    float across = exp(-3.0 * d * d);
    if (across < 0.004) continue;

    // EACH LINE HAS ITS OWN BAND, bottom and top drawn separately. Before
    // this, every line travelled the whole quad and was cut by one fade shared
    // by all of them: they began at one height, ended at another, and the two
    // read as the edges of a rectangle. Now there is no height they all start
    // at and none they all stop at.
    // The scatter runs INWARD from the far end, not between two nearly equal
    // heights. Measured: scattering vHi over 1.06..1.15 left the profile
    // sitting flat at full strength up to the head and dropping to nothing
    // within a tenth of a figure — still a shared edge, just a slightly soft
    // one. Ends spread over half a figure make the density taper instead, and
    // a taper has no edge to see.
    float scatter = uVReach + uVSpread * 0.45;
    float vLo = -uVReach + scatter * g.z;
    float vHi = 1.0 + uVReach - scatter * g.w;
    float seg = uHeight * (0.55 + 0.9 * h.z);
    // ...and its own pace, so they drift apart instead of moving as a sheet.
    float rate = uSpeed * (0.6 + 0.8 * fract(g.x + h.y));
    float top = uSpeed > 0.0
      ? vLo - seg + fract(h.w + uTime * rate) * (vHi - vLo + seg)
      : vLo + h.w * max(vHi - vLo - seg, 0.0);
    float v = (y - top) / seg;
    if (v < 0.0 || v > 1.0) continue;
    float along = pow(sin(PI * v), 0.7);

    // ...and it dissolves into its own two ends rather than stopping at them.
    float fade = max(0.10, uVReach);
    float ends = smoothstep(vLo, vLo + fade, y) * (1.0 - smoothstep(vHi - fade, vHi, y));

    // EACH LINE DIES AT ITS OWN DISTANCE, and dissolves over the last 45% of
    // it. This is what stops the aura ending on the figure's outline: about
    // half of these fall short of the body and the rest overhang it, so the
    // column's edge is ragged and never traces anything.
    float reach = uReachLo + (uReachHi - uReachLo) * g.x;
    float edge = 1.0 - smoothstep(reach * 0.55, reach, far);

    sum += (0.2 + 0.8 * pow(g.y, 1.6)) * across * along * edge * ends;
  }

  float a = clamp(sum, 0.0, 1.0) * uStrength;
  // The front pass only: nothing crosses the face.
  a *= mix(1.0, 1.0 - smoothstep(1.0 - HEAD_FADE, 1.0, y), uHeadCut);
  // ...and the frame's own alpha decides how far out any of it survives. One
  // sample, in QUAD uv, because the quad IS the padded frame: no clamping is
  // needed and nothing can reach into the neighbouring cell. Measured, this
  // read is free — the shader is bound by the line maths above, not by memory.
  a *= mix(1.0, texture2D(uAlphaField, uAlphaFieldRect.xy + uv * uAlphaFieldRect.zw).r,
           uAlphaFieldMix);

  // A single line reads as the element's own colour; it only burns towards the
  // hot stop where several overlap — or wherever uFlash says to. Alpha comes
  // back separately rather than premultiplied: one caller blends additively
  // through Three and the other through a Phaser blend mode, and they want it
  // in different shapes.
  vec3 col = mix(uLo, uHi, clamp(smoothstep(0.55, 1.3, sum) + uFlash, 0.0, 1.0));
  return vec4(col * uPulse, a);
}
`;

/** Sprite Lab's half: the varyings its vertex shader supplies, and the call. */
const FRAG = `
precision highp float;
varying vec2 vUv;
varying vec2 vSeed;

${AURA_GLSL}

void main() {
  vec4 c = auraPixel(vUv, vSeed);
  // Cheaper than letting a fully transparent fragment through the blender, and
  // it is most of the quad.
  if (c.a <= 0.002) discard;
  gl_FragColor = c;
}
`;

/**
 * The battle's whole fragment shader, assembled here rather than in
 * auraPipeline.js.
 *
 * ALL the GLSL in one module, which is the point of the arrangement: the Three
 * material above and the Phaser pipeline both come out of this file, so
 * "one copy of the maths" is something you can see by reading one screen
 * rather than something you have to trust. It also keeps `phaser` out of the
 * import graph of anything that only wants the shader — a test can read this
 * without Phaser's module-load side effects needing a stubbed canvas.
 *
 * `uSeed` is the ONLY uniform declared here. Every other one is inside
 * AURA_GLSL, and declaring one of them twice is a GLSL compile error — which
 * in a Phaser pipeline is a battle with no aura and nothing in the console.
 * That mistake was made with uTime, and there is a test for it now.
 *
 * The Y flip is the one real difference between the two renderers: Phaser's
 * texture coordinates run DOWN the quad and `auraPixel` thinks in "0 is the
 * feet". Flipping at the call site keeps the maths itself renderer-agnostic.
 */
export const AURA_FRAG_PHASER = `
#define SHADER_NAME ELEMENT_AURA_FS
precision mediump float;

uniform sampler2D uMainSampler;
// uSeed only: every other uniform is declared inside AURA_GLSL, and declaring
// one of them again here is a compile error, not a harmless repeat. Caught by
// linking this shader against a real GL context before wiring anything up.
uniform vec2 uSeed;
varying vec2 outTexCoord;
varying vec4 outTint;

${AURA_GLSL}

void main() {
  // Y up, so "0 is the feet" means the same thing here as it does in the lab.
  vec4 c = auraPixel(vec2(outTexCoord.x, 1.0 - outTexCoord.y), uSeed);
  // Premultiplied, because that is what the blend mode below adds. outTint.a
  // carries the Game Object's own alpha, which is how a dying fighter's aura
  // is faded out without the shader knowing anything about death.
  gl_FragColor = vec4(c.rgb * c.a * outTint.a, c.a * outTint.a);
}
`;

/**
 * The two colours a given element's aura is drawn in: stops 1 and 2 of its own
 * ramp, sRGB as written in ELEMENT_RAMPS.
 *
 * sRGB and not linear on purpose. `rampFor` linearises its stops because the
 * ramp INTERPOLATES between them and sRGB midpoints go muddy; this shader does
 * not interpolate through a value scale, it mixes two neighbouring stops. And
 * a raw ShaderMaterial gets none of Three's output conversion, so what is
 * written here is what lands in the framebuffer — linear values would come out
 * washed and pale.
 *
 * Falls back to `fire` for an element with no ramp, the same way `rampFor`
 * falls back rather than throwing: a typo should make an aura the wrong
 * colour, not blank the tab.
 */
export function auraColors(element: string): [THREE.Color, THREE.Color] {
  const stops = ELEMENT_RAMPS[element] ?? ELEMENT_RAMPS.fire!;
  const raw = (hex: string) => {
    const c = new THREE.Color();
    c.setStyle(hex, THREE.NoColorSpace);
    return c;
  };
  return [raw(stops[1]), raw(stops[2])];
}

/**
 * Every uniform `AURA_GLSL` reads, from one place.
 *
 * Both renderers build their uniforms from this and nothing else, so a knob
 * cannot reach the lab and miss the battle. `front` picks which of the two
 * passes this is: the one crossing the figure is dimmed and has the head cut
 * out of it, the one behind is neither.
 */
export function auraUniforms(s: AuraSettings, front: boolean): Record<string, number> {
  return {
    uCount: s.count,
    uWidth: s.width,
    uHeight: s.height,
    uSpeed: s.speed,
    uStrength: front ? s.front : 1,
    uHeadCut: front ? 1 : 0,
    // The far end is fixed and `reach` moves the whole column; `spread` pulls
    // the near end in, which is what makes the outer edge ragged.
    uReachLo: REACH_HI * (1 - s.spread),
    uReachHi: REACH_HI,
    uVReach: s.vreach,
    uVSpread: s.vspread,
    uDrift: s.drift,
    // The figure-sized quad, which is what these settings build: as wide as
    // the reach column plus its fade room, as tall as the figure plus its
    // vertical reach, with the figure centred in both. A caller drawing into a
    // different quad — the frame's own box — overrides all four after this.
    uSpanX: EDGE_ROOM,
    uSpanY: spanY(s.vreach),
    uCentreU: 0.5,
    uFootV: 0.5 - 0.5 / spanY(s.vreach),
    // Off unless a caller hands over a baked shape sheet. A material with no
    // field bound still samples the 1x1 white stand-in, so the multiply is a
    // no-op rather than undefined.
    uAlphaFieldMix: 0,
    // The resting values of the two reaction knobs. A renderer that drives
    // them (the battle) overrides them per figure; one that does not (the lab)
    // gets exactly what it had before they existed.
    uPulse: 1,
    uFlash: 0,
  };
}

/** The reach column's own width — what `uSpanX` counts the quad in. */
const columnWidth = (bodyH: number, aspect: number, reach: number) =>
  bodyH * aspect * (1 + 2 * reach);

/**
 * A quad that is NOT the figure-sized one — the frame's own padded box.
 *
 * Sizes in the same world units the figure's `bodyH` is in, and `cx`/`cy` say
 * where the box's centre sits relative to the figure's standing column and its
 * feet. Both are needed because the figure is not in the middle of its frame:
 * `originX` puts the column off centre and `feetOf` puts the feet near the
 * bottom, and the aura's maths is measured from the FIGURE, not from the box.
 */
export interface AuraBox { w: number; h: number; cx: number; cy: number }

/**
 * Where the figure sits inside `box`, as the uniforms the shader wants.
 *
 * THE COLUMN IS THE BOX. The shape decides where the aura ends, and a column
 * narrower than the box would overrule it before it got a word in — an
 * outstretched arm sits outside the body's own width, and no amount of alpha
 * there can light a streak that was never drawn.
 *
 * So the column is the box, and `uCount` grows with it by exactly the same
 * factor. Lines are spaced and drawn in CELL widths, and a cell is
 * `column / count`: hold that ratio and every line keeps the width, spacing and
 * drift it was tuned at, and the only thing that changes is how far out they
 * go. Nothing is retuned by hand, and this costs no fragments at all — the
 * quad was already this big, the lines just reach across more of it.
 */
function boxUniforms(box: AuraBox, bodyH: number, aspect: number, s: AuraSettings) {
  const geom = box.w / columnWidth(bodyH, aspect, s.reach);
  const spanX = REACH_HI;
  return {
    uSpanX: spanX,
    uSpanY: box.h / bodyH,
    uCentreU: 0.5 - box.cx / box.w,
    uFootV: 0.5 - box.cy / box.h,
    uCount: s.count * geom / spanX,
  };
}

/**
 * The same, for a renderer that owns its own quads rather than these meshes —
 * the battle's Phaser pipeline. One arithmetic, two renderers, as with the
 * maths itself: a second copy is how the lab and the fight start disagreeing
 * about where a figure's aura ends.
 *
 * Returns everything a frame-shaped quad needs on top of `auraUniforms`.
 */
export function auraBoxUniforms(box: AuraBox, bodyH: number, aspect: number,
                                s: AuraSettings = AURA): Record<string, number> {
  return {
    ...boxUniforms(box, bodyH, aspect, s),
    uAlphaFieldMix: 1,
  };
}

/** One white texel, so a material with no baked shape still has something to
 *  sample. Sampling an unbound sampler is undefined, not zero. */
let whiteField: THREE.DataTexture | null = null;
function fieldFallback(): THREE.DataTexture {
  if (!whiteField) {
    whiteField = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    whiteField.needsUpdate = true;
  }
  return whiteField;
}

export interface AuraSet {
  /**
   * The two quads for one figure — behind it and across it — ready to add to
   * the scene. `bodyH` is the character's standing height in world units;
   * `footY` is where it stands.
   *
   * `box` and `figureKey` are both required, and that is the whole shape of
   * this now: the quad IS the sheet's own box, and the shape frame inside it
   * lives in the uniforms, so two figures cannot share a material.
   */
  quadsFor(o: {
    element: string; bodyH: number; x: number; footY: number; z: number;
    /** This character's measured width as a fraction of its standing height.
     *  Still load-bearing: it is what sets the line pitch. */
    aspect?: number;
    box: AuraBox;
    figureKey: string;
  }): THREE.Mesh[];
  /**
   * Retune every aura in this set, including ones already standing.
   *
   * Uniforms only — no geometry is rebuilt and no material is recompiled,
   * which is what makes a slider drag cheap enough to be live.
   */
  apply(s: AuraSettings): void;
  /**
   * Point one figure's quads at the SHEET it is now playing: its box, and the
   * baked shape to cut the streaks with.
   *
   * A corpse and a stance are different silhouettes and different boxes, so
   * this moves on every clip change. The FRAME inside that sheet moves far
   * more often and is written straight to `uAlphaFieldRect` by the caller —
   * four floats, no geometry, no recompile.
   *
   * Passing null hides nothing and draws nothing: `uAlphaFieldMix` goes to 0
   * and the streaks are multiplied away. A sheet whose shape has not arrived
   * yet shows no aura rather than a differently-shaped one, which is the
   * decision that let the old width curve be deleted.
   */
  setSheet(quads: THREE.Mesh[], o: {
    box: AuraBox; bodyH: number; aspect?: number;
    tex: THREE.Texture;
    rect: readonly [number, number, number, number];
  } | null): void;
  /** Advance every aura in this set. Seconds, monotonic. */
  step(seconds: number): void;
  dispose(): void;
}

/**
 * One set of auras, owned by whoever built the scene.
 *
 * Per SET rather than module-level, so closing the tab takes the materials
 * with it. Two materials per figure — one for each pass — because the sheet's
 * box and its shape frame live in the uniforms and two figures standing on the
 * same sheet are on different frames of it. Three still shares the compiled
 * program between them, so this costs uniform uploads and not a recompile.
 */
/** How tall the quad is in FIGURE heights — `uSpanY` before a box replaces it. */
const spanY = (vreach: number) => 1 + 2 * vreach;

export function createAuraSet(initial: AuraSettings = AURA): AuraSet {
  const mats = new Map<string, THREE.ShaderMaterial>();
  const geos: THREE.BufferGeometry[] = [];
  const meshes: THREE.Mesh[] = [];
  let cur: AuraSettings = { ...initial };

  /** The quad against the geometry it was BUILT at. `reach` and `vreach` move
   *  the column INSIDE the box — through uSpanX and uVReach — rather than the
   *  geometry, because stretching the geometry would drag the baked shape off
   *  the character it was baked from. */
  function applyScale(mesh: THREE.Mesh) {
    mesh.scale.set((mesh.userData.shapeW as number | undefined) ?? 1,
                   (mesh.userData.shapeH as number | undefined) ?? 1, 1);
  }

  /**
   * Write the settings over a material, then put its own overrides back on top.
   *
   * The overrides are what auraUniforms cannot know: which quad this figure is
   * drawing into and whether it is cut by a baked shape. Without this step
   * every slider drag would silently put all four span uniforms back to the
   * figure-sized quad's and the aura would jump off the character.
   */
  function writeUniforms(m: THREE.ShaderMaterial) {
    for (const [name, v] of Object.entries(auraUniforms(cur, !!m.userData.auraFront))) {
      m.uniforms[name]!.value = v;
    }
    const box = m.userData.box as AuraBox | undefined;
    if (box) {
      // Recomputed rather than remembered: `reach` and `count` both feed this,
      // so how many column widths a FIXED box spans changes every time either
      // slider moves. A stored uSpanX would go stale on the first drag.
      const over = boxUniforms(box, m.userData.bodyH as number,
                               m.userData.aspect as number, cur);
      for (const [name, v] of Object.entries(over)) m.uniforms[name]!.value = v;
    }
    for (const [name, v] of Object.entries(
      (m.userData.over ?? {}) as Record<string, number>)) {
      m.uniforms[name]!.value = v;
    }
  }

  function override(m: THREE.ShaderMaterial, over: Record<string, number>) {
    m.userData.over = { ...(m.userData.over ?? {}), ...over };
    writeUniforms(m);
  }

  /** Tell a material which quad it is drawing into. Everything derived from it
   *  is recomputed on every settings write, not stored. */
  function setBox(m: THREE.ShaderMaterial, box: AuraBox, bodyH: number, aspect: number) {
    m.userData.box = box;
    m.userData.bodyH = bodyH;
    m.userData.aspect = aspect;
    writeUniforms(m);
  }

  function material(element: string, front: boolean, figureKey: string) {
    // One per figure and pass. It used to carry a body-shape segment too, back
    // when the shape was eight numbers measured per sheet; the shape is the
    // frame's own alpha now, so a clip change is a new texture and a new box
    // on the SAME material rather than a swap to a different one.
    const key = `${element}:${front ? "front" : "back"}:${figureKey}`;
    let m = mats.get(key);
    if (!m) {
      const [lo, hi] = auraColors(element);
      m = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        // Built from the SAME function apply() writes through, so a knob can
        // never reach one and miss the other. A hand-written copy of this list
        // is what let `uShape` be applied to a material that had never
        // declared it.
        uniforms: {
          uLo: { value: lo },
          uHi: { value: hi },
          uTime: { value: 0 },
          ...Object.fromEntries(
            Object.entries(auraUniforms(cur, front)).map(([k, v]) => [k, { value: v }])),
          // Per FRAME, which is why a figure needs its own material.
          uAlphaField: { value: fieldFallback() },
          uAlphaFieldRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        // Additive glow must not write depth or it would punch a hole in
        // whatever is drawn after it; it still TESTS depth so a far-row aura
        // stays behind a near-row figure.
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
      });
      // Which pass this is, recorded rather than parsed back out of the cache
      // key. Parsing it with `endsWith(":front")` quietly stopped matching the
      // day the key gained another segment, and left every front pass at full
      // strength.
      m.userData.auraFront = front;
      mats.set(key, m);
    }
    return m;
  }

  return {
    quadsFor({ element, bodyH, x, footY, z, aspect, box, figureKey }) {
      const out: THREE.Mesh[] = [];
      for (const front of [false, true]) {
        const geo = new THREE.PlaneGeometry(box.w, box.h);
        geos.push(geo);
        const m = material(element, front, figureKey);
        const mesh = new THREE.Mesh(geo, m);
        // What the geometry was BUILT at, so a later sheet with a different
        // box is a scale rather than a new PlaneGeometry on every clip change.
        mesh.userData.baseW = box.w;
        mesh.userData.baseH = box.h;
        mesh.userData.boxCx = box.cx;
        mesh.userData.boxCy = box.cy;
        // The z nudge is what puts one pass behind the sprite and one in front
        // without touching the scene's own ordering. The quad is centred on
        // the BOX, which is not where the figure is — see AuraBox.
        mesh.position.set(x + box.cx, footY + box.cy, z + (front ? 0.02 : -0.02));
        setBox(m, box, bodyH, aspect ?? BODY_ASPECT);
        applyScale(mesh);
        meshes.push(mesh);
        out.push(mesh);
      }
      return out;
    },
    setSheet(quads, o) {
      for (const q of quads) {
        const m = q.material as THREE.ShaderMaterial;
        if (!o) {
          m.uniforms.uAlphaField!.value = fieldFallback();
          override(m, { uAlphaFieldMix: 0 });
          continue;
        }
        m.uniforms.uAlphaField!.value = o.tex;
        (m.uniforms.uAlphaFieldRect!.value as THREE.Vector4)
          .set(o.rect[0], o.rect[1], o.rect[2], o.rect[3]);
        setBox(m, o.box, o.bodyH, o.aspect ?? BODY_ASPECT);
        override(m, { uAlphaFieldMix: 1 });
        // The geometry stays the one it was built with and the new box is a
        // scale on top, so a clip change costs two numbers rather than a
        // PlaneGeometry. The position moves with it: the box's centre is a
        // fact about the SHEET, and a corpse's is not a stance's.
        q.position.setX(q.position.x - (q.userData.boxCx as number) + o.box.cx);
        q.position.setY(q.position.y - (q.userData.boxCy as number) + o.box.cy);
        q.userData.boxCx = o.box.cx;
        q.userData.boxCy = o.box.cy;
        q.userData.shapeW = o.box.w / (q.userData.baseW as number);
        q.userData.shapeH = o.box.h / (q.userData.baseH as number);
        applyScale(q);
      }
    },
    apply(next) {
      cur = { ...next };
      // Same builder the materials were made from, so a knob can never be
      // applied here and forgotten there. uSpanY in particular MUST agree with
      // the mesh scale below, or the shader reads a quad of one height while
      // the geometry is another and the figure floats out of its aura.
      for (const m of mats.values()) writeUniforms(m);
      for (const mesh of meshes) applyScale(mesh);
    },
    step(seconds) {
      for (const m of mats.values()) m.uniforms.uTime!.value = seconds;
    },
    dispose() {
      for (const m of mats.values()) m.dispose();
      for (const g of geos) g.dispose();
      mats.clear();
      geos.length = 0;
      meshes.length = 0;
    },
  };
}
