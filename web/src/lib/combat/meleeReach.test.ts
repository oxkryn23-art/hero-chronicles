/**
 * Where a melee attacker stands to strike (meleeReach.ts meleeFront, round 4):
 * in front of the target on its own side, facing it, a small offset across, a
 * gap between the torsos - and a lunge only when the blow would not reach.
 * Checked against the measured numbers themselves.
 */
import { describe, it, expect } from "vitest";
import { meleeFront, lungeAt, meleeEntry, MELEE_SIDE, MELEE_DEPTH_GAP, TORSO_BAND, LUNGE_IN_MS, LUNGE_OUT_MS } from "./meleeReach";
import { DEPTH_SCALE } from "../approachEngine";
import data from "./meleeReach.json";

const at = (art: string, view: string, anim: string | null, px: number) => ({ art, view, anim, bodyPx: px });
const tgt = (art: string, view: string, px: number) => ({ art, view, bodyPx: px });

describe("a melee attacker stands in front of its target", () => {
  it("every melee fighter is measured, and faces by its view", () => {
    for (const art of data.melee) expect(meleeEntry(art, "front")?.faces, art).toBe("left");
    for (const art of ["mesna", "memfis", "mohan", "dagerna", "feekin"]) expect(meleeEntry(art, "back")?.faces, art).toBe("right");
  });

  it("an ally stands below its target, a little to its left (it faces right); an enemy above, a little to its right", () => {
    const up = meleeFront(at("mohan", "back", "spell1", 95), tgt("skeleton", "front", 97), true)!;
    expect(up.dy, "nearer the camera").toBeGreaterThan(0);
    expect(up.dx).toBeCloseTo(-MELEE_SIDE * 95, 9);
    const down = meleeFront(at("skeleton", "front", "spell1", 97), tgt("feekin", "back", 108), false)!;
    expect(down.dy, "further from it").toBeLessThan(0);
    expect(down.dx).toBeCloseTo(MELEE_SIDE * 97, 9);
  });

  it("across it stays near the target's middle - far nearer than round 3's beside-it stop", () => {
    for (const [a, t] of [[at("mesna", "back", "spell3", 95), tgt("gargoyle", "front", 156)], [at("feekin", "back", "spell1", 95), tgt("skeleton", "front", 97)]] as const) {
      expect(Math.abs(meleeFront(a, t, true)!.dx), `${a.art}`).toBeLessThan(0.15 * a.bodyPx);
    }
  });

  it("the torsos keep a gap: their half-widths and MELEE_DEPTH_GAP of the mean body apart on the floor", () => {
    const a = meleeEntry("mohan", "back")!, t = meleeEntry("gargoyle", "front")!;
    const s = meleeFront(at("mohan", "back", "spell1", 100), tgt("gargoyle", "front", 140), true)!;
    const floor = s.dy / DEPTH_SCALE;
    const halves = ((a.body.left + a.body.right) / 2) * 100 + ((t.body.left + t.body.right) / 2) * 140;
    expect(floor - halves).toBeCloseTo(MELEE_DEPTH_GAP * 120, 6);
  });

  it("a body its own size is reached from in front: every melee hero's swing on a skeleton, at most a short step in as it lands", () => {
    for (const art of ["mesna", "memfis", "mohan", "dagerna", "feekin"]) {
      for (const anim of Object.keys(meleeEntry(art, "back")!.reach!)) {
        const s = meleeFront(at(art, "back", anim, 95), tgt("skeleton", "front", 97), true)!;
        expect(s.lunge.dx, `${art} ${anim}: across it reaches`).toBe(0);
        expect(s.lunge.dy, `${art} ${anim}: up, if at all`).toBeLessThanOrEqual(0);
        expect(-s.lunge.dy, `${art} ${anim}: under a sixth of its body`).toBeLessThan(95 / 6);
      }
    }
  });

  it("a bigger body - a gargoyle, the boss - is reached by a short lunge up as the blow lands, never past level with it", () => {
    for (const t of [tgt("gargoyle", "front", 104), tgt("deathknight", "front", 130)]) {
      const s = meleeFront(at("mohan", "back", "spell1", 95), t, true)!;
      expect(s.lunge.dx, t.art).toBe(0);
      expect(s.lunge.dy, `${t.art}: up`).toBeLessThan(0);
      expect(-s.lunge.dy, `${t.art}: no further than level`).toBeLessThanOrEqual(s.dy);
    }
  });

  it("the lunge brings the torsos level with each other, and the blow onto the target's", () => {
    const [lo, hi] = TORSO_BAND;
    const meet = (dy: number, a: number, t: number) => Math.min(dy - lo * a, -lo * t) - Math.max(dy - hi * a, -hi * t);
    const s = meleeFront(at("feekin", "back", "spell1", 70), tgt("gargoyle", "front", 120), true)!;
    expect(s.lunge.dy, "up towards it").toBeLessThan(0);
    expect(meet(s.dy + s.lunge.dy, 70, 120), "the bands meet once lunged").toBeGreaterThan(meet(s.dy, 70, 120));
    expect(meet(s.dy + s.lunge.dy, 70, 120)).toBeGreaterThan(0);
  });

  it("no measurement, no stop: the old anchors stand", () => {
    expect(meleeFront(at("lena", "back", "spell1", 95), tgt("skeleton", "front", 97), true)).toBeNull();
  });
});

describe("the lunge, as each blow lands", () => {
  it("rises to the full step at the blow's moment and is gone after it", () => {
    expect(lungeAt(1000, [1000])).toBe(1);
    expect(lungeAt(1000 - LUNGE_IN_MS / 2, [1000])).toBeCloseTo(0.5, 9);
    expect(lungeAt(1000 + LUNGE_OUT_MS, [1000])).toBe(0);
    expect(lungeAt(500, [1000])).toBe(0);
  });
  it("at the battle's speed", () => {
    expect(lungeAt(1000 - LUNGE_IN_MS / 6, [1000], 3)).toBeCloseTo(0.5, 9);
  });
});
