/**
 * The aura's SETTINGS and its wiring — the half that is not a GPU.
 *
 * The shader cannot be run here, so what this covers is everything a mistake
 * would be silent in: a tuned number quietly drifting, the aura's colour
 * coming from somewhere other than the element's own ramp, and the front pass
 * losing the head cut that keeps it off a character's face. All three would
 * look like "the art is a bit off" rather than like a bug.
 */

import { describe, it, expect } from "vitest";
import * as THREE from "three";
import {
  AURA, PROTO, auraColors, auraUniforms, createAuraSet, fromProto, toProto,
} from "./auraQuad";
import { ELEMENT_RAMPS } from "./elementRamp";

/** The line the developer settled on in the Variants tab, verbatim. */
const APPROVED = { count: 255, reachPx: 1, widthPx: 2.4, height: 0.15, speed: 0.7,
                   front: 1, spread: 0.22, vreach: 0, vspread: 1, drift: 0.45 };
/** A full set in the tab's own units, for the round trip. */
const ANY_PROTO = { count: 90, reach: 21, width: 0.85, height: 0.6, speed: 2.1,
                    front: 0.45, spread: 0.2, vreach: 0.33, vspread: 0.8, drift: 0.6 };
/** The two the prototype measured in its own canvas pixels. */
const PROTO_BODY_PX = 125;
const PROTO_CLOCK_S = 3.2;

describe("AURA — the settings the developer approved", () => {
  it("carries his four dimensionless numbers unchanged", () => {
    // Not a restatement of the file: these come from the reading he sent,
    // so retuning the module without a decision fails here.
    expect(AURA.count).toBe(APPROVED.count);
    expect(AURA.height).toBe(APPROVED.height);
    expect(AURA.front).toBe(APPROVED.front);
    expect(AURA.spread).toBe(APPROVED.spread);
    expect(AURA.vreach).toBe(APPROVED.vreach);
    expect(AURA.vspread).toBe(APPROVED.vspread);
    expect(AURA.drift).toBe(APPROVED.drift);
  });

  it("re-expresses the three scale readings, and nothing more", () => {
    // reach was 9 px against a 125 px-wide figure...
    expect(AURA.reach).toBeCloseTo(APPROVED.reachPx / PROTO_BODY_PX, 4);
    // ...and speed was cycles against a now/3200 clock.
    expect(AURA.speed).toBeCloseTo(APPROVED.speed / PROTO_CLOCK_S, 6);
    // width became half-widths per cell: lines were 2 * 1.40 * (0.7..1.8) px
    // wide on a (125 + 2*9)/115 px cell pitch.
    // the pitch is the PROTOTYPE's, frozen — not recomputed from these values
    const cellPx = PROTO.cellPx;
    expect(AURA.width).toBeCloseTo(APPROVED.widthPx / cellPx, 6);
  });
});

describe("the prototype's units, which is what the sliders show", () => {
  it("the defaults read back as the exact line the developer sent", () => {
    // The tab shows `reach 9`, not 0.072. If this drifts, the number he reads
    // off the readout is not the number he tuned, and the next round of
    // tuning starts from a lie.
    const p = toProto(AURA);
    expect(p.count).toBe(APPROVED.count);
    expect(p.reach).toBeCloseTo(APPROVED.reachPx, 6);
    expect(p.width).toBeCloseTo(APPROVED.widthPx, 6);
    expect(p.height).toBeCloseTo(APPROVED.height, 6);
    expect(p.speed).toBeCloseTo(APPROVED.speed, 6);
    expect(p.front).toBeCloseTo(APPROVED.front, 6);
    // and the three that were never on that page read back as themselves
    expect(p.spread).toBeCloseTo(APPROVED.spread, 6);
    expect(p.vreach).toBeCloseTo(APPROVED.vreach, 6);
    expect(p.vspread).toBeCloseTo(APPROVED.vspread, 6);
    expect(p.drift).toBeCloseTo(APPROVED.drift, 6);
  });

  it("converts both ways without losing anything", () => {
    // The readout prints one direction and the paste-back goes the other; a
    // one-way-only conversion would quietly shift a value every round trip.
    const back = toProto(fromProto(ANY_PROTO));
    // Every field, walked off the object — a hand-written list would silently
    // stop covering the next knob somebody adds.
    for (const k of Object.keys(ANY_PROTO) as (keyof typeof ANY_PROTO)[]) {
      expect(back[k], k).toBeCloseTo(ANY_PROTO[k], 9);
    }
    expect(Object.keys(back).sort()).toEqual(Object.keys(ANY_PROTO).sort());
  });

  it("the cell pitch is the prototype's own, not something recomputed", () => {
    // Frozen at the page it came from — 115 lines over 125 + 2*9 px — and NOT
    // rebuilt from whatever is tuned today. If it moved with `reach`, dragging
    // reach would change what `width` means and neither slider would be
    // trustworthy. The current tuning is nowhere near those numbers, which is
    // what makes this assertion say something.
    expect(PROTO.cellPx).toBeCloseTo((125 + 2 * 9) / 115, 9);
    expect(PROTO.cellPx).not.toBeCloseTo((PROTO.bodyPx + 2 * APPROVED.reachPx) / APPROVED.count, 2);
  });
});

describe("auraColors — the element decides, not this file", () => {
  it("takes stops 1 and 2 of that element's own ramp", () => {
    for (const [element, stops] of Object.entries(ELEMENT_RAMPS)) {
      const [lo, hi] = auraColors(element);
      // Compared against a Color built the same way rather than against a hex
      // typed here: the assertion is that the value CAME from ELEMENT_RAMPS,
      // and a literal would still pass after someone copied it to a local
      // palette.
      const at = (i: number) => new THREE.Color().setStyle(stops[i]!, THREE.NoColorSpace);
      expect(lo.getHex(), `${element} low stop`).toBe(at(1).getHex());
      expect(hi.getHex(), `${element} hot stop`).toBe(at(2).getHex());
    }
  });

  it("gives different elements different auras", () => {
    // The reason the colour is read per element at all. If this ever passes
    // trivially, every element is glowing the same colour.
    const hexes = Object.keys(ELEMENT_RAMPS).map((e) => auraColors(e)[0].getHex());
    expect(new Set(hexes).size).toBeGreaterThan(4);
  });

  it("an unknown element falls back rather than drawing black", () => {
    const [lo] = auraColors("not-an-element");
    expect(lo.getHex()).toBe(auraColors("fire")[0].getHex());
  });
});

describe("createAuraSet — two passes per figure", () => {
  const set = createAuraSet();
  /** A sheet's own box: wider and taller than the figure, and NOT centred on
   *  it — which is the whole reason the four span uniforms exist. */
  const BOX = { w: 2.4, h: 1.6, cx: 0.1, cy: 0.55 };
  const fig = (n: string, o: Record<string, unknown> = {}) => set.quadsFor({
    element: "fire", bodyH: 1.15, x: 0.5, footY: 0, z: 0,
    box: BOX, figureKey: n, ...o,
  });
  const quads = fig("a");

  it("makes one quad behind the figure and one in front of it", () => {
    expect(quads).toHaveLength(2);
    const zs = quads.map((q) => q.position.z).sort((a, b) => a - b);
    expect(zs[0]).toBeLessThan(0);
    expect(zs[1]!).toBeGreaterThan(0);
  });

  it("only the FRONT pass cuts the head out, and only it is dimmed", () => {
    // The two rules the developer set on the aura, both live in these uniforms:
    // it goes behind AND in front, and it never crosses a face.
    const front = quads.find((q) => q.position.z > 0)!.material as any;
    const back = quads.find((q) => q.position.z < 0)!.material as any;
    expect(front.uniforms.uHeadCut.value).toBe(1);
    expect(back.uniforms.uHeadCut.value).toBe(0);
    expect(front.uniforms.uStrength.value).toBe(AURA.front);
    expect(back.uniforms.uStrength.value).toBe(1);
  });

  it("is additive and does not write depth", () => {
    // An additive glow that wrote depth would punch a hole in whatever the
    // scene draws after it — the figure standing behind it, for one.
    for (const q of quads) {
      const m = q.material as any;
      expect(m.blending).toBe(THREE.AdditiveBlending);
      expect(m.depthWrite).toBe(false);
      expect(m.depthTest).toBe(true);
    }
  });

  it("gives every figure its own materials, two of them", () => {
    // It used to share one per element and pass, with the per-figure
    // difference coming out of the vertex shader's seed. The sheet's box and
    // the frame of its baked shape live in the uniforms now, and two figures
    // on one sheet are on different frames of it, so sharing would have them
    // fighting over one set of values. Three still shares the compiled
    // program between them; this costs uploads, not a recompile.
    const more = [fig("b", { x: -2 }), fig("c", { bodyH: 1, footY: 1.2 })].flat();
    const mats = new Set([...quads, ...more].map((q) => q.material));
    expect(mats.size).toBe(6);
    const anyMat = quads[0]!.material as any;
    expect(anyMat.vertexShader).toContain("modelMatrix[3]");
    expect(anyMat.vertexShader).toContain("vSeed");
  });

  it("gives two elements their own materials", () => {
    const water = set.quadsFor({
      element: "water", bodyH: 1.15, x: 0, footY: 0, z: 0, box: BOX, figureKey: "w",
    });
    expect(water[0]!.material).not.toBe(quads[0]!.material);
  });

  it("setSheet moves a figure to another sheet's box without rebuilding it", () => {
    // How the aura follows a clip change: a new box, a new shape texture and
    // a new scale on the SAME geometry and the SAME material. Rebuilding a
    // PlaneGeometry on every animation change would allocate one per figure
    // per clip, for the whole fight.
    const q = fig("sheet")[0]!;
    const geo = q.geometry, mat = q.material;
    const before = { x: q.position.x, y: q.position.y };
    const tex = { isTexture: true } as any;
    set.setSheet([q], {
      box: { w: 1.2, h: 2.2, cx: -0.3, cy: 0.9 }, bodyH: 1.15,
      tex, rect: [0.25, 0.5, 0.25, -0.125],
    });
    expect(q.geometry, "geometry rebuilt").toBe(geo);
    expect(q.material, "material swapped").toBe(mat);
    expect(q.scale.x).toBeCloseTo(1.2 / 2.4, 9);
    expect(q.scale.y).toBeCloseTo(2.2 / 1.6, 9);
    // the box's centre is a fact about the SHEET, so the quad moves with it
    expect(q.position.x).toBeCloseTo(before.x - 0.1 + -0.3, 9);
    expect(q.position.y).toBeCloseTo(before.y - 0.55 + 0.9, 9);
    const u = (q.material as any).uniforms;
    expect(u.uAlphaField.value).toBe(tex);
    expect(u.uAlphaFieldMix.value).toBe(1);
    expect(u.uSpanY.value).toBeCloseTo(2.2 / 1.15, 9);
  });

  it("no sheet means no aura, not a differently shaped one", () => {
    // The decision that let the measured width curve be deleted. A figure
    // whose shape sheet has not arrived draws nothing; it does not fall back
    // to a second shape and stand next to one drawn the new way.
    const q = fig("none")[0]!;
    set.setSheet([q], null);
    expect((q.material as any).uniforms.uAlphaFieldMix.value).toBe(0);
  });

  it("step() advances every material it owns", () => {
    const before = (quads[0]!.material as any).uniforms.uTime.value;
    set.step(before + 4.5);
    for (const q of quads) expect((q.material as any).uniforms.uTime.value).toBe(before + 4.5);
  });

  it("spread moves the near end of the reach range and nothing else", () => {
    const m = quads[0]!.material as any;
    const hi = m.uniforms.uReachHi.value;
    set.apply({ ...AURA, spread: 0 });
    // spread 0 is every line reaching the same distance, which is the straight
    // edge the design exists to avoid — it must be reachable, and it must be
    // the ONLY thing that changed.
    expect(m.uniforms.uReachLo.value).toBeCloseTo(hi, 9);
    expect(m.uniforms.uReachHi.value).toBe(hi);
    set.apply({ ...AURA, spread: 1 });
    expect(m.uniforms.uReachLo.value).toBeCloseTo(0, 9);
    set.apply(AURA);
  });

  it("reach moves the COLUMN inside the box, never the box", () => {
    // It used to stretch the quad. The quad is the sheet's own box now — a
    // fact about the art — so stretching it would drag the baked shape off
    // the character it was measured from. `reach` widens the reach column
    // instead, which the shader reads as a different line count across the
    // same geometry.
    const q = quads[0]!;
    const geo = q.geometry;
    const at = (reach: number) => {
      set.apply({ ...AURA, reach });
      return { scale: q.scale.x, count: (q.material as any).uniforms.uCount.value };
    };
    const base = at(AURA.reach);
    expect(base.scale).toBeCloseTo(1, 9);
    // a wider column at a fixed box is FEWER cells across it
    expect(at(AURA.reach * 8).count).toBeLessThan(base.count);
    expect(at(0).count).toBeGreaterThan(base.count);
    // ...and the geometry never moves, which is what keeps a slider drag from
    // allocating sixteen planes a frame
    expect(q.scale.x).toBeCloseTo(1, 9);
    expect(q.geometry).toBe(geo);
    set.apply(AURA);
  });

  it("apply reaches figures that were already standing", () => {
    const m = quads[0]!.material as any;
    const before = m.uniforms.uCount.value;
    set.apply({ ...AURA, count: 200, front: 0.8, speed: 2 });
    expect(m.uniforms.uSpeed.value).toBe(2);
    // `count` is lines across the COLUMN and the shader is handed lines across
    // the BOX, so it arrives scaled rather than verbatim — but it must arrive,
    // and in proportion.
    expect(m.uniforms.uCount.value).toBeCloseTo(before * 200 / AURA.count, 6);
    const front = quads.find((q) => q.position.z > 0)!.material as any;
    const back = quads.find((q) => q.position.z < 0)!.material as any;
    expect(front.uniforms.uStrength.value).toBe(0.8);
    // the back pass is always full strength; `front` is only the front one
    expect(back.uniforms.uStrength.value).toBe(1);
    set.apply(AURA);
  });

  it("the vertical knobs reach the shader, and the box does not move", () => {
    const q = quads[0]!;
    const m = q.material as any;
    set.apply({ ...AURA, vreach: AURA.vreach + 0.4, vspread: 0.9, drift: 0.7 });
    expect(m.uniforms.uVReach.value).toBe(AURA.vreach + 0.4);
    expect(m.uniforms.uVSpread.value).toBe(0.9);
    expect(m.uniforms.uDrift.value).toBe(0.7);
    // `vreach` used to grow the quad. It reaches further up and down INSIDE
    // the sheet's box now, for the same reason `reach` does sideways.
    expect(q.scale.y).toBeCloseTo(1, 9);
    set.apply(AURA);
  });

  it("uSpanY is the BOX in figure heights, whatever the sliders say", () => {
    // The shader works in figure heights and derives them from this; if it
    // disagrees with the quad actually being drawn, the figure sits at the
    // wrong height inside its own aura — with no error anywhere.
    const q = quads[0]!;
    for (const vreach of [0, 0.05, AURA.vreach, 0.3, 0.6]) {
      set.apply({ ...AURA, vreach });
      expect((q.material as any).uniforms.uSpanY.value, `vreach ${vreach}`)
        .toBeCloseTo(BOX.h / 1.15, 9);
    }
    set.apply(AURA);
  });

  it("puts the figure where the box says it is, not in the middle", () => {
    // The box is the sheet's, and the figure is not in the middle of it:
    // originX puts its column off centre and its feet are near the bottom.
    // These two are how the shader is told, and getting them wrong slides the
    // whole aura off the character with nothing to show for it.
    const u = (quads[0]!.material as any).uniforms;
    expect(u.uCentreU.value).toBeCloseTo(0.5 - BOX.cx / BOX.w, 9);
    expect(u.uFootV.value).toBeCloseTo(0.5 - BOX.cy / BOX.h, 9);
  });

  it("nothing is left with a top and bottom edge shared by every line", () => {
    // The box the developer saw: one fade applied to the whole quad, so every
    // line began at one height and stopped at another. Each line's own band
    // has to come out of the per-line hash, and the shared fade has to be gone.
    const frag = (quads[0]!.material as any).fragmentShader;
    expect(frag).toContain("vLo");
    expect(frag).toContain("vHi");
    expect(frag).toMatch(/vLo\s*=[^;]*g\.[zw]/);
    expect(frag).toMatch(/vHi\s*=[^;]*g\.[zw]/);
    // the old whole-quad fade, which is what made the edge shared
    expect(frag).not.toContain("smoothstep(0.0, 0.05, vUv.y)");
  });

  it("declares exactly the uniforms auraUniforms builds, and no others", () => {
    // The material's list and apply()'s list have to be the SAME list. They
    // were two hand-written copies for a while, and adding a knob then wrote
    // it into a material that had never declared it — a crash in apply(), or
    // worse, silence if the write had landed anywhere real.
    const m = quads[0]!.material as any;
    const built = Object.keys(auraUniforms(AURA, false)).sort();
    const declared = Object.keys(m.uniforms).sort();
    for (const k of built) expect(declared, `${k} missing from the material`).toContain(k);
    // what the MATERIAL adds on its own — the two colours, the clock, and the
    // baked aura shape, which is per FRAME and so cannot live in the settings
    expect(declared.filter((k) => !built.includes(k)).sort())
      .toEqual(["uAlphaField", "uAlphaFieldRect", "uHi", "uLo", "uTime"]);
  });

  it("the quad has room for the longest line to finish fading", () => {
    // This is the seam: lines reach out to uReachHi, and if the geometry stops
    // before that they are still lit when it ends — a straight vertical edge
    // standing off the body on every figure. The quad's own span has to cover
    // uReachHi or it comes back.
    //
    // Reads the uniform rather than parsing EDGE_ROOM back out of the shader
    // source, which is where this number used to live. It is uSpanX now
    // BECAUSE the span stopped being a constant: a quad sized to the frame's
    // padded box spans a different number of columns for every sheet, and a
    // test against the old constant would have gone on passing while saying
    // nothing about the quad actually being drawn.
    const m = quads[0]!.material as any;
    expect(m.uniforms.uSpanX.value).toBeGreaterThanOrEqual(m.uniforms.uReachHi.value);
  });

  it("cannot trace the silhouette even though it now reads the frame", () => {
    // SUPERSEDES "the shader has no way to trace the silhouette", which
    // asserted the shader held no sampler at all. That was true of the design
    // it was written for and is deliberately false now: the aura's shape comes
    // from the frame's own alpha, which is the thing the developer asked for.
    //
    // What it was really protecting still holds, and is what this checks
    // instead. The prototype clipped the streaks with the raw outline and the
    // cut read as a hitbox; the field this samples is that outline DILATED and
    // BLURRED (repack_sheets.py, --pack-aura-shape), so there is no edge on it
    // to trace. And the lines still each die at their own distance, so the
    // aura's own edge is ragged whatever the field says.
    const m = quads[0]!.material as any;
    expect(m.fragmentShader).toContain("uAlphaField");
    expect(m.fragmentShader).toContain("uReachLo");
    expect(m.uniforms.uReachLo.value).toBeLessThan(m.uniforms.uReachHi.value);
    // The only sampler in here is that field. A second one would mean somebody
    // handed the shader the sprite itself, which is what must not happen.
    expect(m.fragmentShader.match(/uniform sampler2D/g)).toHaveLength(1);
    // Off until a caller hands over a field, so a figure whose sheet has none
    // draws exactly what it drew before this existed.
    expect(m.uniforms.uAlphaFieldMix.value).toBe(0);
  });
});
