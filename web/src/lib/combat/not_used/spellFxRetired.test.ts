// RETIRED with spellFx.ts's tide, airWave and soulStream (round 9, see spellFxRetired.ts): their tests as they
// were in spellFx.test.ts. Not run - vitest excludes this folder.
/* eslint-disable */
// @ts-nocheck

describe("retired spells", () => {
  it("the tide rolls from the caster over the whole line, as wide as it, and on past it - on a stage where the enemies stand above", () => {
    const f = fakeFxScene();
    let arrived = 0;
    const line = [at(300, 300), at(500, 290), at(700, 300)];
    new SpellFx(f.scene as never, 1).tide(at(500, 600), line, 0x7fd8ff, 360, () => arrived++);
    const band = f.drawn.filter((d) => d.key === "fx_glow" && d.tint === 0x7fd8ff);
    expect(band, "a band").toHaveLength(TIDE_BLOBS);
    expect(f.drawn.filter((d) => d.key === "fx_glow" && d.tint === 0xffffff), "its heart").toHaveLength(TIDE_BLOBS);
    expect(Math.min(...band.map((d) => d.y)), "it starts at the caster").toBeGreaterThan(500);
    const sweep = f.tweens[0]!;
    expect(sweep.duration, "in the shot's own time").toBe(360);
    run(sweep, 1);
    expect(Math.max(...band.map((d) => d.y)), "over the line").toBeLessThanOrEqual(300 + 1e-6);
    expect(Math.min(...band.map((d) => d.x)), "wider than the line, this side").toBeLessThan(300);
    expect(Math.max(...band.map((d) => d.x)), "and that").toBeGreaterThan(700);
    expect(arrived).toBe(0);
    (sweep.onComplete as () => void)();
    expect(arrived, "the blows land as it gets there").toBe(1);
    const roll = f.tweens[1]!;
    expect(roll.duration).toBe(TIDE_ROLL_MS);
    run(roll, 1);
    expect(Math.max(...band.map((d) => d.y)), "and it rolls on past").toBeLessThanOrEqual(300 - 150 * TIDE_OVER + 1);
  });

  it("the tide's crest lies along the enemy line even when the caster stands off to one side", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).tide(at(900, 600), [at(300, 300), at(700, 300)], 0x7fd8ff, 360, () => {});
    run(f.tweens[0]!, 0.5);
    const ys = f.drawn.filter((d) => d.key === "fx_glow" && d.tint === 0x7fd8ff).map((d) => d.y);
    expect(Math.max(...ys) - Math.min(...ys), "level, as the line is").toBeLessThan(1e-6);
  });

  it("the air wave flies to the middle of the enemy line, then opens across it", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).airWave(at(300, 600), far, 600);
    const wave = f.drawn.find((d) => d.key === "fx_crescent")!;
    expect(wave.tint).toBe(WIND_TINT);
    const fly = f.tweens.find((t) => "x" in t)!;
    expect([fly.x, fly.y]).toEqual([800, 300]);
    expect((fly.duration as number) < 600, "and then has time left to open").toBe(true);
  });

  // 2026-10-07: every side-wide spell stronger
  it("the air wave comes twice, and as it opens the wind sweeps the whole line from end to end", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).airWave(at(300, 600), far, 600);
    expect(f.drawn.filter((d) => d.key === "fx_crescent"), "a crescent and its echo").toHaveLength(2);
    const streaks = f.drawn.filter((d) => d.key === "fx_streak");
    expect(streaks, "the wind").toHaveLength(AIR_STREAKS);
    expect(streaks.every((d) => d.x < 700), "from before the line").toBe(true);
    const sweeps = f.tweens.filter((t) => streaks.some((s) => (t.targets as { x: number }).x === s.x && t.delay !== undefined) && (t.x as number) > 900);
    expect(sweeps, "to past its far end").toHaveLength(AIR_STREAKS);
    expect(f.tweens.every((t) => ((t.delay as number) ?? 0) + (t.duration as number) <= 600 + 1e-6), "within the cast's own time").toBe(true);
  });

  it("the drain sends souls from every target to the caster", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).soulStream([at(300, 600), at(500, 600)], at(800, 300), 520);
    const souls = f.drawn.filter((d) => d.key === "fx_soft");
    expect(souls.length).toBe(10);
    expect(souls.every((d) => d.tint === SOUL_TINT)).toBe(true);
    // run every soul's flight to its end: each ends on the caster
    for (const t of f.tweens) (t.onUpdate as (tw: { getValue: () => number }) => void)({ getValue: () => 1 });
    expect(souls.every((d) => Math.round(d.x) === 800 && Math.round(d.y) === 300)).toBe(true);
  });
});

// the old cut's own tests (spellFx.test.ts), and the battle's two that reached it through a scene with no element
// layer (BattleSpriteScene.test.ts "a take of several hits")
// 2026-10-07: Dagerna's knives cut straight across, no half circle; a second hit cuts lower, back the other way
// round 3: a cut can slant - Mesna's axe through the body on the diagonal, the next on the other diagonal
describe("a slanting cut", () => {
  const lineOf = (stroke: CutStroke) => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).cut(SLOT, true, 0x9a5cff, false, 0, stroke);
    return { blade: f.drawn.find((d) => d.key === "fx_streak" && d.tint === 0xffffff)!, f };
  };
  it("starts up and before the body for a downward slant, and its sparks fly on down the slant", () => {
    const { blade, f } = lineOf(cutStroke("mesna.axe-swing", 0));
    expect(blade.x, "from the side the blow came from").toBeLessThan(SLOT.x);
    expect(blade.y, "starting above where it crosses").toBeLessThan(SLOT.bodyY - SLOT.bodyH * 0.2);
    const sparks = f.drawn.find((d) => d.type === "particles")!;
    expect((sparks.config!.speedY as { min: number }).min, "flung downward too").toBeGreaterThan(0);
  });
  it("the next hit slants the other way", () => {
    const a = lineOf(cutStroke("mesna.rending-cleave", 0)).blade, b = lineOf(cutStroke("mesna.rending-cleave", 1)).blade;
    expect(Math.sign(a.y - SLOT.bodyY)).not.toBe(Math.sign(b.y - SLOT.bodyY));
  });
  it("a knife still cuts straight across, as before", () => {
    const { blade } = lineOf(cutStroke("dagerna.twin-fangs", 0));
    expect(Math.abs(blade.y - (SLOT.bodyY - SLOT.bodyH * 0.1))).toBeLessThan(SLOT.bodyH * 0.1);
  });
});

describe("Dagerna's cut", () => {
  it("a white blade line across the body with the element's glow under it - no crescent", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).cut(SLOT, true, 0x9a5cff);
    const lines = f.drawn.filter((d) => d.key === "fx_streak");
    expect(lines.map((d) => d.tint).sort(), "a blade and its glow").toEqual([0x9a5cff, 0xffffff].sort());
    expect(f.drawn.some((d) => d.key === "fx_crescent" || d.key.startsWith("vfx_")), "no half circle").toBe(false);
    expect(lines.every((d) => d.x < SLOT.x), "from the side it came from").toBe(true);
    expect(f.drawn.some((d) => d.type === "particles" && d.tint === 0x9a5cff), "sparks").toBe(true);
  });

  it("the second hit cuts lower and back the other way", () => {
    const at = (nth: number) => {
      const f = fakeFxScene();
      new SpellFx(f.scene as never, 1).cut(SLOT, true, 0x9a5cff, false, nth);
      return f.drawn.find((d) => d.key === "fx_streak" && d.tint === 0xffffff)!;
    };
    expect(at(1).y, "lower").toBeGreaterThan(at(0).y + SLOT.bodyH * 0.1);
    expect(at(0).x < SLOT.x && at(1).x > SLOT.x, "one from each side").toBe(true);
  });
});

describe("the battle reaching the old cut", () => {
  // round 3: Mesna's axe cuts on a slant, every hit its own stroke
  it("Mesna's axe cuts - no half circle - each hit with its own stroke, slanting", () => {
    const strokes: { nth: number; tilt: number }[] = [];
    const self = {
      _spell: { beginCast() {}, slashAt: () => strokes.push({ nth: -1, tilt: 0 }), impactAt() {} },
      _fx: { pace: 1, afterSplash() {}, cut: (_s: unknown, _l: boolean, _t: number, _c: boolean, nth: number, st: { tilt: number }) => strokes.push({ nth, tilt: st.tilt }), slashMarks() {} },
    };
    for (const nth of [0, 1, 2]) {
      BattleSpriteSceneClass.prototype._landAt.call(self, slotAt(700), { char: "mesna", skillId: "mesna.rending-cleave", tint: 1, speed: 1, recipe: null }, slotAt(100), false, nth);
    }
    expect(strokes.map((s) => s.nth), "a cut for each hit, no half circle").toEqual([0, 1, 2]);
    expect(new Set(strokes.map((s) => s.tilt)).size, "each at its own angle").toBe(3);
    expect(strokes.every((s) => Math.abs(s.tilt) >= 30), "slanting").toBe(true);
  });

  it("Dagerna's knives cut straight across; Mohan's sword still cuts its half circle", () => {
    const drawn: string[] = [];
    const self = {
      _spell: { beginCast() {}, slashAt: () => drawn.push("half circle"), impactAt() {} },
      _fx: { pace: 1, afterSplash() {}, cut: (_s: unknown, _l: boolean, _t: number, _c: boolean, nth: number) => drawn.push(`cut ${nth}`), slashMarks() {} },
    };
    const land = (char: string, skillId: string, nth = 0) =>
      BattleSpriteSceneClass.prototype._landAt.call(self, slotAt(700), { char, skillId, tint: 1, speed: 1, recipe: null }, slotAt(100), false, nth);
    land("dagerna", "dagerna.twin-fangs", 0);
    land("dagerna", "dagerna.shadow-rend", 1);
    land("mohan", "mohan.moon-slash");
    expect(drawn).toEqual(["cut 0", "cut 1", "half circle"]);
  });
});
