/**
 * Round 8 (2026-10-08, the developer): Hanca's shot at her recoil, her own smaller impacts and a flatter ball; Lena's
 * heal with many more rings; the plague on the floor; Ryass 3's wind a tornado. Each test fails on the code before it.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SpellFx, CANNON_ARC, HOLY_RINGS, HOLY_RING_STAGGER_MS, HOLY_RING_MS, PINCH_TORNADO } from "./spellFx";
import { OWN_HITS } from "./spellLooks";
import { hitTimesMs } from "./hitTiming";
import { fakeFxScene, SLOT } from "./fxTestScene";
import { _resetPainted, paintedKey, registerPainted, type PaintedName } from "./paintedVfx";

afterEach(() => _resetPainted());

function withPainted(names: PaintedName[], px = 512, ph = px) {
  const f = fakeFxScene();
  for (const n of names) f.textures.add(paintedKey(n));
  const scene = {
    ...f.scene,
    textures: {
      exists: (k: string) => f.textures.has(k),
      get: () => ({ getSourceImage: () => ({ width: px, height: ph }), add() {} }),
    },
  };
  registerPainted(scene, names.map((name) => ({ name, key: paintedKey(name), url: `/x/${name}.png` })));
  return { ...f, scene, fx: new SpellFx(scene as never, 1) };
}

describe("Hanca", () => {
  // "move the shot - the ball leaving - and the shot's sound to the moment of the hand cannon's recoil; measure it
  // from the frames of both views": the barrel kicks up on f29 of 60, front and back, in Cannon Shot and Heavy Blast
  it("her shot - the number, its sound, the ball - leaves on the recoil, f29, not the default 0.3 (f18)", () => {
    for (const anim of ["spell1", "spell3"] as const) {
      expect(hitTimesMs("hanca", anim, 1, 1304, 0.3)[0], anim).toBeCloseTo((1304 * 29) / 60, 6);
    }
    // a variant plays her takes, so it shoots on them too
    expect(hitTimesMs("fanca", "spell1", 1, 1304, 0.3)[0]).toBeCloseTo((1304 * 29) / 60, 6);
  });

  it("her ball flies a small arc, smaller than before", () => {
    const f = fakeFxScene();
    const fx = new SpellFx(f.scene as never, 1);
    fx.cannonball({ x: 0, y: 500, k: 1, depth: 0 }, { x: 400, y: 500, k: 1, depth: 0 }, 300, () => {});
    const fly = f.tweens.find((t) => "onUpdate" in t && (t as { duration: number }).duration === 300) as { onUpdate: (tw: unknown) => void };
    const ball = f.drawn.find((d) => d.key === "fx_ball")!;
    let top = 500;
    for (let i = 0; i <= 20; i++) { fly.onUpdate({ getValue: () => i / 20 }); top = Math.min(top, ball.y); }
    expect(500 - top, "an arc, still").toBeGreaterThan(0);
    expect(500 - top, "a small one").toBeCloseTo(400 * CANNON_ARC, 6);
    expect(CANNON_ARC).toBeLessThan(0.12);
  });

  // "generate her own round or shattered impacts for every element - do not borrow other characters'; they are too
  // big, earth most of all, make them smaller"
  it("her blow lands as her own painted impact of its element, smaller than the shared blunt splash", () => {
    const own = OWN_HITS.hanca!;
    for (const el of ["fire", "earth"]) {
      const f = withPainted([`hanca_hit_${el}` as PaintedName, `hit_${el}` as PaintedName]);
      f.fx.afterSplash(SLOT, el, 0xffffff, 1, true, own);
      const hit = f.drawn.find((d) => d.key === paintedKey(`hanca_hit_${el}` as PaintedName));
      expect(hit, `${el}: her own`).toBeTruthy();
      expect(f.drawn.some((d) => d.key === paintedKey(`hit_${el}` as PaintedName)), `${el}: not the shared one`).toBe(false);
      const grow = f.tweens.find((t) => (t.targets as unknown) && "scale" in t) as { scale: number };
      expect(grow.scale * 512, `${el}: her size`).toBeCloseTo(SLOT.bodyH * own.size, 6);
    }
    expect(own.size, "smaller than the blunt splash's 1.05 of the body").toBeLessThan(1.05);
    // without her own file, the shared one as before
    const f = withPainted(["hit_water"]);
    f.fx.afterSplash(SLOT, "water", 0xffffff, 1, true, own);
    expect(f.drawn.some((d) => d.key === paintedKey("hit_water"))).toBe(true);
  });
});

describe("Lena's holy heal", () => {
  // "the rings more yellow to white, generated with depth (3D); in Lena's heal give many more of them than now"
  it("many more rings than three, lit, all risen within the rune circle's time", () => {
    expect(HOLY_RINGS).toBeGreaterThanOrEqual(9);
    const f = withPainted(["heal_ring", "heal_rune"]);
    f.fx.holyHeal(SLOT);
    expect(f.drawn.filter((d) => d.key === paintedKey("heal_ring"))).toHaveLength(HOLY_RINGS * 2);
    expect((HOLY_RINGS - 1) * HOLY_RING_STAGGER_MS + HOLY_RING_MS, "the last risen by the time the rune is gone").toBeLessThanOrEqual(620 + 280);
  });
});

describe("the witch's plague", () => {
  // "mon_plague: move it to the ground under the target as a pedestal, not over the figure (it is in the way of the
  // HP and SPD bars)"
  it("lies on the floor under each target, flat, not over its head", () => {
    const f = withPainted(["mon_plague"]);
    const calls: (() => void)[] = [];
    f.scene.time.delayedCall = ((ms: number, fn: () => void) => { calls.push(fn); return { fn }; }) as never;
    f.fx.mon.plague({ x: 100, y: 600, k: 1, depth: 600 }, [SLOT], 600, () => {});
    for (const c of calls) c();
    const p = f.drawn.find((d) => d.key === paintedKey("mon_plague"))!;
    expect([p.x, p.y], "at the feet").toEqual([SLOT.gx, SLOT.footY]);
    expect(p.depth!, "under the fighter").toBeLessThan(SLOT.depth);
    expect(p.sy! / p.sx!, "lying flat").toBeLessThan(0.5);
    const turns = f.tweens.filter((t) => "rotation" in t && (t.targets as { key?: string })?.key === paintedKey("mon_plague"));
    expect(turns, "never turned (a turned ellipse tilts)").toHaveLength(0);
  });
});

describe("Ryass 3, wind", () => {
  // "instead of the waves generate a tornado, and with it a texture of wind - not round, a flow, a breeze - that
  // drives the tornado"
  it("each front is a painted tornado on the floor, driven by the painted breeze along the floor behind it", () => {
    const f = withPainted(["tornado", "wind_flow", "hit_wind"], 512, 1024);
    const calls: (() => void)[] = [];
    f.scene.time.delayedCall = ((ms: number, fn: () => void) => { calls.push(fn); return { fn }; }) as never;
    const far = [{ ...SLOT, x: 300, gx: 300 }, { ...SLOT, x: 700, gx: 700 }];
    f.fx.pinch(far, "wind", 0x9ff5d2, [0, 300], [320, 600]);
    for (const c of calls) c();
    const twisters = f.drawn.filter((d) => d.key === paintedKey("tornado"));
    expect(twisters, "one for each front: two in, two out").toHaveLength(4);
    expect(f.drawn.filter((d) => d.key === paintedKey("wind_flow")), "a breeze behind each").toHaveLength(4);
    // no crest riding the fronts - the one hit_wind is his hands' burst in the middle (round 9: painted, not a ring)
    expect(f.drawn.filter((d) => d.key === paintedKey("hit_wind")), "no crest").toHaveLength(1);
    // run a front to its end: the tornado stands on the floor where it has got to, as tall as its wall
    const runs = f.tweens.filter((t) => "onUpdate" in t) as { onUpdate: (tw: unknown) => void }[];
    for (const r of runs) r.onUpdate({ getValue: () => 1 });
    for (const t of twisters) expect(t.y, "on the floor").toBe(SLOT.footY);
    const ts = (SLOT.bodyH * 3.2 * PINCH_TORNADO.tall) / 1024;
    expect(twisters.some((t) => Math.abs(t.sy! - ts) < 1e-9), "the big ones as tall as the big wall").toBe(true);
  });

  it("another element keeps its wall", () => {
    const f = withPainted(["tornado", "wind_flow", "hit_water"], 512, 1024);
    f.fx.pinch([{ ...SLOT, x: 300 }, { ...SLOT, x: 700 }], "water", 0x2fa8ff, [0, 300], [320, 600]);
    expect(f.drawn.some((d) => d.key === paintedKey("tornado"))).toBe(false);
  });
});
