import { describe, it, expect } from "vitest";
import {
  arrivalScaleMul,
  DEPTH_SCALE, MELEE_ANCHOR_X_PX, MELEE_ANCHOR_Y_PX, APPROACH_MS, RETURN_MS, ARC_PEAK_PX,
  falloffAt, dirTo, angleToTargetDeg, strikeFrameFor,
  planAttack, startApproach, stepApproach,
  type ApproachTarget, type FloorSpace,
} from "./approachEngine";

// A deliberately simple stand-in for the real scene: the same linear projection
// SpriteLab uses (x untouched, y compressed by DEPTH_SCALE), a depth that is a
// plain function of screen-y, and 1px = 1 world unit so anchor offsets are easy
// to reason about in the assertions below.
const floor: FloorSpace = {
  toFloor: (x, y) => ({ fx: x, fy: y / DEPTH_SCALE }),
  toScreen: (fx, fy) => ({ x: fx, y: fy * DEPTH_SCALE }),
  zAt: (y) => -y,
  pxToWorld: (px) => px,
};

function recorder() {
  const frames: { x: number; y: number; z: number; m: number }[] = [];
  let last = { x: 0, y: 0, z: 0, m: 1 };
  const target: ApproachTarget = {
    setPosition(x, y, z) { last = { ...last, x, y, z }; },
    setScaleMul(m) { last = { ...last, m }; frames.push({ ...last }); },
  };
  return { target, frames, get last() { return last; } };
}

const FROM = { x: 0, y: 0, z: 0 };
const TARGET = { x: 10, y: 4 };

// round 4: at the target the attacker stands at the target's scale - its depth - keeping its own size
describe("the scale an attacker arrives at", () => {
  it("a hero walking up to an enemy ends at the enemy's scale; an enemy coming down to a hero, at the hero's", () => {
    expect(1.0 * arrivalScaleMul({ scale: 1.0 }, { scale: 0.9 })).toBeCloseTo(0.9, 9);
    expect(0.9 * arrivalScaleMul({ scale: 0.9 }, { scale: 1.0 })).toBeCloseTo(1.0, 9);
  });

  it("beside a boss a hero takes the boss's depth, not its size; a boss keeps its own size where it goes", () => {
    const boss = { scale: 1.2, sizeMul: 1.2 / 0.9 }; // BOSS_SCALE on the enemy row's 0.9 depth
    expect(1.0 * arrivalScaleMul({ scale: 1.0 }, boss)).toBeCloseTo(0.9, 9);
    expect(1.2 * arrivalScaleMul(boss, { scale: 1.0 })).toBeCloseTo(1.2 / 0.9, 9);
  });

  it("a published size stays the figure's own", () => {
    // a hero at 1.1 of its size on a 0.95 deep spot, to a monster at 1.3 of its size on a 0.8 deep one
    expect(1.1 * 0.95 * arrivalScaleMul({ scale: 1.1 * 0.95, sizeMul: 1.1 }, { scale: 1.3 * 0.8, sizeMul: 1.3 })).toBeCloseTo(1.1 * 0.8, 9);
  });
});

describe("planAttack — where the attacker stops", () => {
  it("MELEE stops at an anchor BESIDE the target, never on it", () => {
    const p = planAttack({ from: FROM, target: TARGET, attackKind: "melee", floor });
    expect(p.toX).not.toBe(TARGET.x);
    expect(p.toY).not.toBe(TARGET.y);
    // attacker is left of the target (0 < 10) → sign -1 → anchor on the near side
    expect(p.toX).toBeCloseTo(TARGET.x - MELEE_ANCHOR_X_PX, 6);
    expect(p.toY).toBeCloseTo(TARGET.y + MELEE_ANCHOR_Y_PX, 6);
    expect(p.toZ).toBeCloseTo(floor.zAt(p.toY), 6);
  });

  // round 3: the stop the bodies give (combat/meleeReach.ts) wins over the anchors and their side
  it("MELEE stops where it is told, when told - whichever side it came from", () => {
    const fromRight = planAttack({ from: { x: 30, y: 0, z: 0 }, target: TARGET, attackKind: "melee", floor, meleeStopPx: { x: -25, y: 3 } });
    expect([fromRight.toX, fromRight.toY]).toEqual([TARGET.x - 25, TARGET.y + 3]);
    expect(fromRight.toZ).toBeCloseTo(floor.zAt(fromRight.toY), 6);
  });

  it("MELEE anchors on the other side when approaching from the right", () => {
    const p = planAttack({ from: { x: 30, y: 0, z: 0 }, target: TARGET, attackKind: "melee", floor });
    expect(p.toX).toBeCloseTo(TARGET.x + MELEE_ANCHOR_X_PX, 6);
  });

  it("RANGED does not walk — the stop point IS the start point", () => {
    const p = planAttack({ from: FROM, target: TARGET, attackKind: "ranged", floor });
    expect(p.toX).toBe(FROM.x);
    expect(p.toY).toBe(FROM.y);
    expect(p.toZ).toBe(FROM.z);
    expect(p.toFloorX).toBe(p.fromFloorX);
    expect(p.toFloorY).toBe(p.fromFloorY);
  });

  it("away-vector is a unit vector pointing back from the target", () => {
    const p = planAttack({ from: FROM, target: TARGET, attackKind: "ranged", floor });
    expect(Math.hypot(p.awayX, p.awayY)).toBeCloseTo(1, 6);
    expect(p.awayX).toBeLessThan(0); // target is to the right → away points left
  });

  it("distance is measured in FLOOR space, not raw screen space", () => {
    const p = planAttack({ from: FROM, target: { x: 0, y: 4 }, attackKind: "ranged", floor });
    // a purely vertical move covers 4 / DEPTH_SCALE of real ground, not 4
    expect(p.distFloor).toBeCloseTo(4 / DEPTH_SCALE, 6);
    expect(p.distFloor).toBeGreaterThan(4);
  });
});

describe("stepApproach — the out phase", () => {
  const run = (kind: "melee" | "ranged", steps: number, dt: number) => {
    const plan = planAttack({ from: FROM, target: TARGET, attackKind: kind, floor });
    const ap = startApproach(plan, kind, null);
    const rec = recorder();
    const events: string[] = [];
    for (let i = 0; i < steps; i++) {
      const e = stepApproach(ap, dt, floor, rec.target, { isSwingDone: () => true });
      if (e) events.push(e.type);
    }
    return { plan, ap, rec, events };
  };

  it("moves monotonically toward the stop point and shrinks as it goes", () => {
    const dt = (APPROACH_MS / 1000) / 12;
    const { rec } = run("melee", 12, dt);
    const xs = rec.frames.map((f) => f.x);
    const ms = rec.frames.map((f) => f.m);
    // x runs 0 → ~ -60 (the anchor), so it must be non-increasing
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeLessThanOrEqual(xs[i - 1]! + 1e-9);
    // scaleMul falls from 1 toward 1-SCALE_FALLOFF: strictly non-increasing, and
    // the last frame is genuinely smaller than the first
    for (let i = 1; i < ms.length; i++) expect(ms[i]!).toBeLessThanOrEqual(ms[i - 1]! + 1e-9);
    expect(ms.at(-1)!).toBeLessThan(ms[0]!);
    expect(ms.at(-1)!).toBeCloseTo(falloffAt(1), 6);
  });

  it("emits `arrived` exactly once, and lands exactly on the stop point", () => {
    // hold forever (isSwingDone false) so the figure stays parked at the stop
    // point — otherwise it would immediately walk home again and the assertion
    // below would be checking the START position instead.
    const plan = planAttack({ from: FROM, target: TARGET, attackKind: "melee", floor });
    const ap = startApproach(plan, "melee", null);
    const rec = recorder();
    const events: string[] = [];
    for (let i = 0; i < 40; i++) {
      const e = stepApproach(ap, (APPROACH_MS / 1000) / 8, floor, rec.target, { isSwingDone: () => false });
      if (e) events.push(e.type);
    }
    expect(events).toEqual(["arrived"]);
    expect(ap.phase).toBe("hold");
    // the hold phase re-anchors every frame → the last frame IS the stop point
    expect(rec.last.x).toBeCloseTo(plan.toX, 6);
    expect(rec.last.y).toBeCloseTo(plan.toY, 6);
  });

  it("depth is recomputed from the CURRENT y, never pre-baked", () => {
    const { rec } = run("melee", 10, (APPROACH_MS / 1000) / 12);
    for (const f of rec.frames) expect(f.z).toBeCloseTo(floor.zAt(f.y), 6);
  });

  it("RANGED never leaves its slot during the whole approach", () => {
    const { rec } = run("ranged", 20, (APPROACH_MS / 1000) / 8);
    for (const f of rec.frames) {
      expect(f.x).toBeCloseTo(FROM.x, 6);
      expect(f.y).toBeCloseTo(FROM.y, 6);
    }
  });
});

describe("stepApproach — the arc", () => {
  // The arc is perpendicular to the straight path. Measure the perpendicular
  // component of (position - straight-line-at-the-same-progress).
  const perpOffsetAt = (progressFraction: number) => {
    const plan = planAttack({ from: FROM, target: TARGET, attackKind: "melee", floor });
    const ap = startApproach(plan, "melee", null);
    const rec = recorder();
    const total = APPROACH_MS / 1000;
    const n = 1000;
    let out = 0;
    for (let i = 1; i <= n; i++) {
      stepApproach(ap, total / n, floor, rec.target, { isSwingDone: () => false });
      if (i === Math.round(n * progressFraction)) {
        const f = floor.toFloor(rec.last.x, rec.last.y);
        const p = i / n;
        const e = 1 - Math.pow(1 - p, 3);
        const sx = plan.fromFloorX + (plan.toFloorX - plan.fromFloorX) * e;
        const sy = plan.fromFloorY + (plan.toFloorY - plan.fromFloorY) * e;
        const dxF = plan.toFloorX - plan.fromFloorX, dyF = plan.toFloorY - plan.fromFloorY;
        const len = Math.hypot(dxF, dyF) || 1;
        // perpendicular distance from the straight line
        out = Math.abs((f.fx - sx) * (-dyF / len) + (f.fy - sy) * (dxF / len));
      }
    }
    return out;
  };

  it("bows out mid-path and is flat at both ends", () => {
    // The arc peaks at EASED progress e=0.5, and the easing front-loads hard
    // (e = 1-(1-p)^3), so that happens at raw p ≈ 1-cbrt(0.5) ≈ 0.206 — NOT at
    // p=0.5, where the bow has already largely closed again.
    const pPeak = 1 - Math.cbrt(0.5);
    const peak = perpOffsetAt(pPeak);
    const start = perpOffsetAt(0.002);
    const half = perpOffsetAt(0.5);
    const end = perpOffsetAt(1.0);

    expect(peak).toBeCloseTo(ARC_PEAK_PX, 0);      // ~15px of real sideways bow
    expect(end).toBeCloseTo(0, 6);                 // exactly nothing at the end
    expect(start).toBeLessThan(ARC_PEAK_PX * 0.05); // ~nothing at the very start
    expect(half).toBeLessThan(peak);                // already closing again by p=0.5
    expect(half).toBeGreaterThan(0);
  });
});

describe("stepApproach — the back phase", () => {
  it("returns to the EXACT starting position and full scale", () => {
    const plan = planAttack({ from: { x: 3, y: -7, z: 42 }, target: TARGET, attackKind: "melee", floor });
    const ap = startApproach(plan, "melee", null);
    const rec = recorder();
    const events: string[] = [];
    const dt = 1 / 60;
    for (let i = 0; i < 200 && !events.includes("returned"); i++) {
      const e = stepApproach(ap, dt, floor, rec.target, { isSwingDone: () => true });
      if (e) events.push(e.type);
    }
    expect(events).toEqual(["arrived", "returned"]);
    expect(rec.last.x).toBe(3);
    expect(rec.last.y).toBe(-7);
    expect(rec.last.z).toBe(42);
    expect(rec.last.m).toBe(1);
  });

  it("does not drift after five attacks in a row", () => {
    const start = { x: 3, y: -7, z: 42 };
    const rec = recorder();
    for (let round = 0; round < 5; round++) {
      const plan = planAttack({ from: { ...start }, target: TARGET, attackKind: "melee", floor });
      const ap = startApproach(plan, "melee", null);
      let done = false;
      for (let i = 0; i < 200 && !done; i++) {
        const e = stepApproach(ap, 1 / 60, floor, rec.target, { isSwingDone: () => true });
        if (e?.type === "returned") done = true;
      }
      expect(done).toBe(true);
      expect(rec.last.x).toBe(start.x);
      expect(rec.last.y).toBe(start.y);
      expect(rec.last.z).toBe(start.z);
      expect(rec.last.m).toBe(1);
    }
  });

  it("waits in `hold` until the swing is actually done", () => {
    const plan = planAttack({ from: FROM, target: TARGET, attackKind: "melee", floor });
    const ap = startApproach(plan, "melee", null);
    const rec = recorder();
    let swingDone = false;
    for (let i = 0; i < 60; i++) stepApproach(ap, 1 / 60, floor, rec.target, { isSwingDone: () => swingDone });
    expect(ap.phase).toBe("hold"); // still holding after a full second
    swingDone = true;
    stepApproach(ap, 1 / 60, floor, rec.target, { isSwingDone: () => swingDone });
    expect(ap.phase).toBe("back");
  });

  it("the whole cycle takes about APPROACH_MS + RETURN_MS of movement", () => {
    const plan = planAttack({ from: FROM, target: TARGET, attackKind: "melee", floor });
    const ap = startApproach(plan, "melee", null);
    const rec = recorder();
    const dt = 1 / 240;
    let elapsed = 0, done = false;
    for (let i = 0; i < 5000 && !done; i++) {
      const e = stepApproach(ap, dt, floor, rec.target, { isSwingDone: () => true });
      elapsed += dt;
      if (e?.type === "returned") done = true;
    }
    // hold lasts a single frame here (isSwingDone is immediately true)
    expect(elapsed * 1000).toBeGreaterThan(APPROACH_MS + RETURN_MS - 20);
    expect(elapsed * 1000).toBeLessThan(APPROACH_MS + RETURN_MS + 40);
  });
});

describe("falloffAt", () => {
  it("is absolute, clamped, and disable-able", () => {
    expect(falloffAt(0, 0.12, true)).toBeCloseTo(1, 6);
    expect(falloffAt(1, 0.12, true)).toBeCloseTo(0.88, 6);
    expect(falloffAt(2, 0.12, true)).toBeCloseTo(0.88, 6); // clamped
    expect(falloffAt(-1, 0.12, true)).toBeCloseTo(1, 6);   // clamped
    expect(falloffAt(1, 0.12, false)).toBe(1);             // switched off
  });
});

describe("strikeFrameFor", () => {
  it("never exceeds total - 1, for any frac", () => {
    for (const total of [1, 2, 24, 60, 72, 105]) {
      for (const frac of [0, 0.25, 0.45, 0.5, 0.9, 0.99, 1, 1.5, -0.3]) {
        const f = strikeFrameFor(total, frac);
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThanOrEqual(total - 1);
      }
    }
  });

  it("rounds to the nearest frame in the ordinary case", () => {
    expect(strikeFrameFor(68, 43 / 68)).toBe(43);
    expect(strikeFrameFor(60, 0.6)).toBe(36);
  });
});

describe("dirTo / angleToTargetDeg", () => {
  // BOTH take FLOOR-SPACE (fx,fy) — a FloorSpace.toFloor() output — not raw
  // screen x/y. See dirTo()'s own doc comment: the caller's toFloor() is what
  // normalizes "bigger fy = further away" across differing y conventions
  // (SpriteLab's Three.js y needs no inversion; Battle's DOM top% does). These
  // inputs are already floor-space, so no further DEPTH_SCALE division happens
  // inside dirTo()/angleToTargetDeg() itself — that responsibility moved to
  // the caller's toFloor(), exactly once, instead of being silently assumed.
  it("buckets each quadrant to its verified render", () => {
    expect(dirTo(0, 0, 10, 10)).toBe("ne");   // up-right
    expect(dirTo(0, 0, -10, 10)).toBe("nw");  // up-left
    expect(dirTo(0, 0, -10, -10)).toBe("se"); // down-left
    expect(dirTo(0, 0, 10, -10)).toBe("sw");  // down-right
  });

  it("agrees with dirTo (same formula, one before bucketing)", () => {
    for (const [x, y] of [[10, 3], [-8, 5], [-6, -9], [7, -2]] as const) {
      const a = angleToTargetDeg(0, 0, x, y);
      const expected = a >= 0 && a < 90 ? "ne" : a >= 90 && a <= 180 ? "nw" : a >= -90 && a < 0 ? "sw" : "se";
      expect(dirTo(0, 0, x, y)).toBe(expected);
    }
  });

  it("planAttack still expands the raw screen angle via the caller's own toFloor() (the floor expansion moved, it didn't disappear)", () => {
    // module-level `floor` test double: toFloor divides y by DEPTH_SCALE
    // (SpriteLab's own convention) — a 45° screen delta becomes steeper once
    // that expansion runs, same physical effect the old internal-to-dirTo
    // division had, just now applied once, by the caller, before dirTo() ever
    // sees it.
    const screenAng = (Math.atan2(4, 4) * 180) / Math.PI;
    const plan = planAttack({ from: FROM, target: { x: 4, y: 4 }, attackKind: "ranged", floor });
    expect(plan.angDeg).toBeGreaterThan(screenAng);
  });

  // The actual 2026-09-02 bug: planAttack() used to call dirTo() with RAW
  // from.y/target.y, bypassing the caller's own `floor.toFloor()` — correct
  // by accident for a FloorSpace like SpriteLab's own (toFloor is a bare
  // `y / DEPTH_SCALE`, no inversion needed), silently backward for one like
  // Battle's (`(100 - y) / DEPTH_SCALE` — DOM top%, where SMALLER y is
  // further away/up-screen, the opposite sense). This locks in the fix: an
  // ally below its target (Battle's real shape — ally top% 85, enemy top%
  // 42) must resolve to the "up" family (ne/nw), never "down" (se/sw).
  it("planAttack resolves the up family for a target above, even through an INVERTING FloorSpace (Battle's own DOM top% shape)", () => {
    const invertingFloor: FloorSpace = {
      toFloor: (x, y) => ({ fx: x, fy: (100 - y) / DEPTH_SCALE }),
      toScreen: (fx, fy) => ({ x: fx, y: 100 - fy * DEPTH_SCALE }),
      zAt: (y) => y,
      pxToWorld: (px) => px,
    };
    // ally at DOM top%=85 (near the bottom of the screen), enemy at top%=42
    // (near the top) — directly above, same x, exactly battleFloor.ts's own
    // ALLY_ROW_TOP_PCT/ENEMY_ROW_TOP_PCT.
    const plan = planAttack({
      from: { x: 50, y: 85, z: 0 },
      target: { x: 50, y: 42 },
      attackKind: "ranged",
      floor: invertingFloor,
    });
    expect(["ne", "nw"]).toContain(plan.facingDir);
    // dead-ahead (dx=0) lands exactly on the ne/nw boundary (90°) — pin the
    // actual bucket too, not just the family, so a regression can't silently
    // slide to the other member of the same family.
    expect(plan.facingDir).toBe("nw");
  });
});
