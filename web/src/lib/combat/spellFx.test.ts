/**
 * The effects a spell leaves ON a fighter (spellFx.js, spellLooks.js), 2026-10-06.
 *
 * Read back from a stand-in scene (fxTestScene.ts): what was drawn, in which
 * colour, for how long - never a pixel.
 */
import { describe, it, expect, vi } from "vitest";
// round 6: Mohan 3's shots go through elementShot.ts - watched here, run as they are
const shots = vi.hoisted(() => ({ calls: [] as { from: unknown; to: unknown; el: unknown; t: { delay: number; growMs: number; holdMs: number; fadeMs: number } }[] }));
vi.mock("./elementShot", async (orig) => {
  const real = await orig<typeof import("./elementShot")>();
  return { ...real, elementShot: (el: never, from: never, to: never, element: never, t: never) => { shots.calls.push({ from, to, el: element, t }); return real.elementShot(el, from, to, element, t); } };
});
import { fakeFxScene, SLOT } from "./fxTestScene";
import { TIDE_OVER, TIDE_ROLL_MS, TIDE_BLOBS, STREAM_SPREAD, STREAM_HOLD_MS, STREAM_WIDTH, WAVE_LINE_POINTS, WAVE_LINE_AMP, AIR_STREAKS } from "./spellFx";
import { BUFF_SYMBOLS_N, BUFF_ORBIT_MS, BUFF_ARROW_PX_UNDER, FX_TEXTURES } from "./spellFx";
import { SYMBOL_TINT, BUFF_SYMBOLS, AFTER_SPLASH, SPLASH_LOOK } from "./spellLooks";
import { SpellFx, STUN_STARS, STUN_TURN_MS, STUN_SHOW_MS, CANNON_TINT, OLD_COLUMN_PX, BUFF_ARROWS, HEAL_RINGS, HEAL_SPIRAL } from "./spellFx";
import { BUFF_ARROW_TINT, DEBUFF_ARROW_TINT, DEBUFF_ARROWS, DEBUFF_ARROW_SCALE, ARROW_WAVE_MS, ARROW_WAVE_STAGGER_MS } from "./spellFx";
import { SLASH_HALF, cutStroke, type CutStroke } from "./spellLooks";
import { CHARGE_SKILLS } from "./spellLooks";
import { fxItemsFor, darken, HEAL_TINT, SOUL_TINT, STAT_TINT, STUN_TINT, TICK_LOOK, WIND_TINT, projectileLookOf, splitPoint } from "./spellLooks";
import { artIdOf } from "../heroAnims";

const ev = (o: { type: string } & Record<string, unknown>) => o;

describe("what a moment of the battle draws on fighters", () => {
  // 2026-10-08, the developer: "the holy heal is not seen in the game" - a full side healed for 0 drew nothing
  it("a heal on each fighter it reached - a full one healed for 0 too", () => {
    const items = fxItemsFor([
      ev({ type: "heal", targetId: "ally-0", amount: 40 }),
      ev({ type: "heal", targetId: "ally-1", amount: 12 }),
      ev({ type: "heal", targetId: "ally-2", amount: 0 }),
    ]);
    expect(items).toEqual([{ kind: "heal", id: "ally-0" }, { kind: "heal", id: "ally-1" }, { kind: "heal", id: "ally-2" }]);
  });

  it("a buff per stat it raises, once per fighter and stat", () => {
    const items = fxItemsFor([
      ev({ type: "effect-applied", targetId: "ally-0", effect: "atk-up" }),
      ev({ type: "effect-applied", targetId: "ally-0", effect: "spd-up" }),
      ev({ type: "effect-applied", targetId: "ally-0", effect: "atk-up" }),
    ]);
    expect(items).toEqual([{ kind: "buff", id: "ally-0", stat: "atk" }, { kind: "buff", id: "ally-0", stat: "spd" }]);
  });

  it("a buff knows who gave it; the war cries and the blessing give their own symbols", () => {
    expect(fxItemsFor([ev({ type: "effect-applied", sourceId: "ally-2", targetId: "ally-0", effect: "def-up" })]))
      .toEqual([{ kind: "buff", id: "ally-0", stat: "def", from: "ally-2" }]);
    expect(BUFF_SYMBOLS.mesna).toEqual(["fx_sym_axe"]);
    expect(BUFF_SYMBOLS.feekin).toEqual(["fx_sym_fist"]);
    expect(BUFF_SYMBOLS.hanca).toEqual(["fx_sym_cannon"]);
    expect(BUFF_SYMBOLS.lena).toEqual(["fx_sym_shield", "fx_sym_sword"]);
  });

  it("a debuff on EACH target of an AoE, in the stat it lowers", () => {
    const items = fxItemsFor(["enemy-0", "enemy-1", "enemy-2"].map((id) =>
      ev({ type: "effect-applied", targetId: id, effect: "def-down" })));
    expect(items).toEqual(["enemy-0", "enemy-1", "enemy-2"].map((id) => ({ kind: "debuff", id, stat: "def" })));
  });

  it("a tick on the fighter it ticks on, one per kind", () => {
    const items = fxItemsFor([
      ev({ type: "effect-tick", targetId: "enemy-0", effect: "dot-burn", amount: 7 }),
      ev({ type: "effect-tick", targetId: "enemy-0", effect: "dot-poison", amount: 5 }),
      ev({ type: "effect-tick", targetId: "enemy-1", effect: "dot-bleed", amount: 9 }),
    ]);
    expect(items).toEqual([
      { kind: "tick", id: "enemy-0", tick: "burn" }, { kind: "tick", id: "enemy-0", tick: "poison" }, { kind: "tick", id: "enemy-1", tick: "bleed" },
    ]);
  });

  it("nothing for a fighter this moment killed", () => {
    expect(fxItemsFor([ev({ type: "heal", targetId: "ally-0", amount: 5 })], new Set(["ally-0"]))).toEqual([]);
  });
});

describe("a heal and a buff no longer look the same", () => {
  // round 3, the developer's NosTale reference: blue circle, white spiral rings rising, a light-violet pillar
  it("a heal is a blue glowing circle under the feet, its rings, and blue motes rising off it", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).heal(SLOT);
    const disc = f.drawn.find((d) => d.key === "fx_glow")!;
    expect([disc.tint, disc.x, disc.y]).toEqual([HEAL_TINT.circle, SLOT.gx, SLOT.footY]);
    expect(f.drawn.filter((d) => d.key === "fx_ring" && d.tint === HEAL_TINT.ring && d.y === SLOT.footY)).toHaveLength(2);
    const motes = f.drawn.find((d) => d.type === "particles")!;
    expect((motes.config!.speedY as { max: number }).max, "they rise").toBeLessThan(0);
  });

  it("white rings rise round the body, one after another, past the head - behind it and before it", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).heal(SLOT);
    const back = f.drawn.filter((d) => d.key === "fx_halo_back" && d.tint === HEAL_TINT.spiral);
    const front = f.drawn.filter((d) => d.key === "fx_halo_front" && d.tint === HEAL_TINT.spiral);
    expect([back.length, front.length]).toEqual([HEAL_RINGS, HEAL_RINGS]);
    expect(back.every((d) => d.depth! < SLOT.depth) && front.every((d) => d.depth! > SLOT.depth)).toBe(true);
    const rises = f.tweens.filter((t) => Array.isArray(t.targets) && (t.targets as { key?: string }[])[0]!.key === "fx_halo_back");
    expect(rises.every((t) => (t.y as number) < SLOT.footY - SLOT.bodyH), "past the head").toBe(true);
    expect(new Set(rises.map((t) => t.delay)).size, "one after another").toBe(HEAL_RINGS);
  });

  it("white motes wind up the body in two strands, round it", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).heal(SLOT);
    const motes = f.drawn.filter((d) => d.key === "fx_soft" && d.type === "image" && d.tint === HEAL_TINT.spiral);
    expect(motes).toHaveLength(2 * HEAL_SPIRAL);
    const climbs = f.tweens.filter((t) => typeof t.onUpdate === "function").slice(0, 2 * HEAL_SPIRAL);
    climbs.forEach((t) => (t.onUpdate as (tw: { getValue: () => number }) => void)({ getValue: () => 0.5 }));
    expect(new Set(motes.map((d) => Math.round(d.x))).size, "round the body, not in a column").toBeGreaterThan(2);
    expect(motes.every((d) => d.y < SLOT.footY - SLOT.bodyH * 0.3), "halfway up").toBe(true);
  });

  it("then a light-violet pillar flares up, after the rings have started, and all of it is gone in under a second", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).heal(SLOT);
    expect(f.drawn.some((d) => d.key === "fx_beam" && d.tint === HEAL_TINT.pillar)).toBe(true);
    const flare = f.tweens.find((t) => Array.isArray(t.targets) && (t.targets as { key?: string }[])[0]!.key === "fx_beam")!;
    expect(flare.delay as number, "after the rings").toBeGreaterThan(0);
    const end = Math.max(...f.tweens.map((t) => ((t.delay as number) ?? 0) + (t.duration as number)));
    expect(end, "the longest single tween").toBeLessThan(1000);
  });

  // round 5, the developer: the arrows green for a buff and red for a debuff, whatever the stat
  // round 5: the ring at the feet green and red, like the arrows
  it("a buff is a ring and BUFF_ARROWS arrows up, both green for every stat", () => {
    for (const stat of ["atk", "def", "spd"] as const) {
      const f = fakeFxScene();
      new SpellFx(f.scene as never, 1).buff(SLOT, stat);
      expect(f.drawn.filter((d) => d.key === "fx_ring").map((d) => d.tint)).toEqual([BUFF_ARROW_TINT]);
      expect(f.drawn.filter((d) => d.key === "fx_chevron").map((d) => d.tint)).toEqual(Array(BUFF_ARROWS).fill(BUFF_ARROW_TINT));
      expect(f.drawn.some((d) => d.key === "fx_glow" && d.tint === HEAL_TINT.circle), "no heal circle on a buff").toBe(false);
    }
    expect(new Set(Object.values(STAT_TINT)).size, "three stats, three colours").toBe(3);
  });

  it("a debuff is a ring closing in and DEBUFF_ARROWS arrows falling, both red for every stat", () => {
    for (const stat of ["atk", "def", "spd"] as const) {
      const f = fakeFxScene();
      new SpellFx(f.scene as never, 1).debuff(SLOT, stat);
      expect(f.drawn.filter((d) => d.key === "fx_ring").map((d) => d.tint)).toEqual([DEBUFF_ARROW_TINT]);
      const arrows = f.drawn.filter((d) => d.key === "fx_arrow");
      expect(arrows.map((d) => d.tint)).toEqual(Array(DEBUFF_ARROWS).fill(DEBUFF_ARROW_TINT));
      expect(arrows.every((d) => d.flipY), "pointing down").toBe(true);
      // each arrow's tween takes it further DOWN the screen than it started
      const moves = f.tweens.filter((t) => (t.targets as { key?: string })?.key === "fx_arrow" || "y" in t);
      for (const [i, a] of arrows.entries()) expect(moves[i]!.y as number).toBeGreaterThan(a.y);
    }
  });

  it("a buff's arrows rise and a debuff's fall", () => {
    const up = fakeFxScene(), down = fakeFxScene();
    new SpellFx(up.scene as never, 1).buff(SLOT, "atk");
    new SpellFx(down.scene as never, 1).debuff(SLOT, "atk");
    const dy = (f: ReturnType<typeof fakeFxScene>) => {
      const arrows = f.drawn.filter((d) => d.key === "fx_arrow" || d.key === "fx_chevron");
      return f.tweens.filter((t) => "y" in t).map((t, i) => (t.y as number) - arrows[i]!.y);
    };
    expect(dy(up).every((v) => v < 0)).toBe(true);
    expect(dy(down).every((v) => v > 0)).toBe(true);
  });

  it("a buff has no holy rings - they are the heal's", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).buff(SLOT, "def");
    expect(f.drawn.some((d) => d.key.startsWith("fx_halo"))).toBe(false);
  });

  it("a heal and a buff stand at least as tall as the old column did (2026-10-06)", () => {
    // the pillar grows to its full height: the beam tween that sets scaleY
    const pillarHeight = (draw: (fx: SpellFx) => void) => {
      const f = fakeFxScene();
      draw(new SpellFx(f.scene as never, 1));
      const grow = f.tweens.find((t) => "scaleY" in t && Array.isArray(t.targets) && (t.targets as { key?: string }[])[0]!.key === "fx_beam")!;
      return (grow.scaleY as number) * 256;
    };
    expect(pillarHeight((fx) => fx.heal(SLOT))).toBeGreaterThanOrEqual(OLD_COLUMN_PX * SLOT.k);
    expect(pillarHeight((fx) => fx.buff(SLOT, "def"))).toBeGreaterThanOrEqual(OLD_COLUMN_PX * SLOT.k);
  });

  // round 5, the developer: the arrows minimal - one small wave of a few at the start, then nothing
  it("the arrows are one small wave: a few, small, no glow, all started within a beat and gone within half a second", () => {
    expect(BUFF_ARROWS).toBeLessThanOrEqual(5);
    expect(DEBUFF_ARROWS).toBeLessThanOrEqual(5);
    expect(DEBUFF_ARROW_SCALE, "smaller than round 4's 1.15").toBeLessThan(1.15);
    const down = fakeFxScene();
    new SpellFx(down.scene as never, 1).debuff(SLOT, "def");
    expect(down.drawn.filter((d) => d.key === "fx_arrow").every((d) => Math.abs((d.sx as number) - DEBUFF_ARROW_SCALE) < 1e-9)).toBe(true);
    for (const f of [fakeFxScene(), down]) {
      if (f !== down) new SpellFx(f.scene as never, 1).buff(SLOT, "atk");
      const moves = f.tweens.filter((t) => "y" in t);
      expect(Math.max(...moves.map((t) => t.delay as number)), "one wave").toBeLessThan(5 * ARROW_WAVE_STAGGER_MS);
      expect(Math.max(...moves.map((t) => (t.delay as number) + (t.duration as number))), "then nothing").toBeLessThanOrEqual(5 * ARROW_WAVE_STAGGER_MS + ARROW_WAVE_MS);
    }
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).buff(SLOT, "atk");
    const size = f.drawn.filter((d) => d.key === "fx_chevron").map((d) => (d.sx as number) * 32);
    expect(size).toHaveLength(BUFF_ARROWS);
    expect(Math.min(...size), "px at k = 1").toBeGreaterThanOrEqual(12);
    expect(Math.max(...size), "px at k = 1").toBeLessThanOrEqual(20);
    expect(f.drawn.some((d) => d.key === "fx_soft" && d.tint === BUFF_ARROW_TINT), "no glow").toBe(false);
  });

  // round 3: the war cries and the blessing send their symbols round the fighter instead of the pillar
  it("a buff with its giver's symbols: no pillar, BUFF_SYMBOLS_N symbols circling the waist, smaller arrows under them", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).buff(SLOT, "atk", 0, 1, ["fx_sym_shield", "fx_sym_sword"]);
    expect(f.drawn.some((d) => d.key === "fx_beam"), "no pillar").toBe(false);
    const syms = f.drawn.filter((d) => d.key.startsWith("fx_sym_"));
    expect(syms.map((d) => d.key)).toEqual(Array.from({ length: BUFF_SYMBOLS_N }, (_, i) => (i % 2 ? "fx_sym_sword" : "fx_sym_shield")));
    expect(syms.every((d) => d.tint === SYMBOL_TINT[d.key])).toBe(true);
    const orbits = f.tweens.filter((t) => typeof t.onUpdate === "function");
    expect(orbits).toHaveLength(BUFF_SYMBOLS_N);
    expect(BUFF_ORBIT_MS, "about 1 to 1.5 s").toBeGreaterThanOrEqual(1000);
    expect(BUFF_ORBIT_MS).toBeLessThanOrEqual(1500);
    expect(orbits[0]!.duration).toBe(BUFF_ORBIT_MS);
    const at = (v: number) => { (orbits[0]!.onUpdate as (t: { getValue: () => number }) => void)({ getValue: () => v }); return { x: syms[0]!.x, depth: syms[0]!.depth! }; };
    const a = at(0.1), b = at(0.5);
    expect(a.x, "it goes round").not.toBeCloseTo(b.x, 0);
    const depths = new Set([0.05, 0.2, 0.35, 0.5, 0.65].map((v) => at(v).depth > SLOT.depth));
    expect(depths, "before the body and behind it").toEqual(new Set([true, false]));
    const arrows = f.drawn.filter((d) => d.key === "fx_chevron").map((d) => (d.sx as number) * 32);
    expect(Math.max(...arrows), "smaller arrows").toBeLessThanOrEqual(BUFF_ARROW_PX_UNDER * 1.15 + 1e-6);
  });

  // round 5, the developer: every buff's symbols smaller, and more of them at once
  it("a buff's symbols: six round the fighter, each 24 px at k = 1 - smaller and more than round 3's four of 34", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).buff(SLOT, "atk", 0, 1, ["fx_sym_axe"]);
    const syms = f.drawn.filter((d) => d.key === "fx_sym_axe");
    expect(syms).toHaveLength(6);
    expect(syms.every((d) => Math.abs((d.sx as number) * FX_TEXTURES.fx_sym_axe! - 24) < 1e-9), "24 px").toBe(true);
    // evenly round the ring: at any moment one sixth of a turn apart
    const orbits = f.tweens.filter((t) => typeof t.onUpdate === "function");
    for (const o of orbits) (o.onUpdate as (t: { getValue: () => number }) => void)({ getValue: () => 0.3 });
    const angles = syms.map((d) => Math.atan2((d.y - (SLOT.footY - SLOT.bodyH * 0.55)) / 0.35, d.x - SLOT.gx)).sort((a, b) => a - b);
    angles.slice(1).forEach((a, i) => expect(a - angles[i]!).toBeCloseTo(Math.PI / 3, 6));
  });

  it("the second stat the same giver raised brings no second ring of symbols", () => {
    const f = fakeFxScene();
    const fx = new SpellFx(f.scene as never, 1);
    fx.buff(SLOT, "atk", 0, 2, ["fx_sym_axe"]);
    fx.buff(SLOT, "spd", 1, 2, ["fx_sym_axe"]);
    expect(f.drawn.filter((d) => d.key === "fx_sym_axe")).toHaveLength(BUFF_SYMBOLS_N);
  });

  it("the symbols are drawn shapes, made once", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1);
    for (const key of ["fx_sym_axe", "fx_sym_fist", "fx_sym_cannon", "fx_sym_shield", "fx_sym_sword"]) expect(f.textures.has(key), key).toBe(true);
  });

  it("two stats raised at once stand side by side, not on top of each other", () => {
    const f = fakeFxScene();
    const fx = new SpellFx(f.scene as never, 1);
    fx.buff(SLOT, "atk", 0, 2);
    fx.buff(SLOT, "spd", 1, 2);
    const xs = f.drawn.filter((d) => d.key === "fx_chevron").map((d) => Math.round(d.x));
    expect(new Set(xs).size, "every arrow its own place").toBe(2 * BUFF_ARROWS);
  });

  it("everything runs at the battle's speed", () => {
    const at = (pace: number) => {
      const f = fakeFxScene();
      const fx = new SpellFx(f.scene as never, 1);
      fx.pace = pace;
      fx.heal(SLOT);
      fx.buff(SLOT, "atk");
      return f;
    };
    const one = at(1), three = at(3);
    const durations = (f: ReturnType<typeof fakeFxScene>) => f.tweens.map((t) => t.duration as number);
    durations(three).forEach((d, i) => expect(d).toBeCloseTo(durations(one)[i]! / 3, 6));
    const life = (f: ReturnType<typeof fakeFxScene>) => (f.drawn.find((d) => d.type === "particles")!.config!.lifespan as { max: number }).max;
    expect(life(three)).toBeCloseTo(life(one) / 3, 6);
  });
});

describe("a damage-over-time ticks in its own shape", () => {
  const tickOn = (tick: "burn" | "poison" | "bleed") => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).tick(SLOT, tick);
    return f.drawn.find((d) => d.type === "particles")!;
  };

  it("a burn is flame tongues rising, a poison green bubbles rising, a bleed drops falling", () => {
    const burn = tickOn("burn"), poison = tickOn("poison"), bleed = tickOn("bleed");
    expect([burn.key, poison.key, bleed.key]).toEqual(["fx_flame", "fx_bubble", "fx_drop"]);
    expect([burn.tint, poison.tint, bleed.tint]).toEqual([TICK_LOOK.burn.tint, TICK_LOOK.poison.tint, TICK_LOOK.bleed.tint]);
    expect((burn.config!.speedY as { max: number }).max, "flames rise").toBeLessThan(0);
    expect((poison.config!.speedY as { max: number }).max, "bubbles rise").toBeLessThan(0);
    expect(bleed.config!.gravityY as number, "drops fall").toBeGreaterThan(0);
  });

  it("blood is solid, not additive light", () => {
    expect(tickOn("bleed").config!.blendMode).toBeUndefined();
    expect(tickOn("burn").config!.blendMode).toBeDefined();
  });
});

describe("a stunned fighter wears stars for as long as the stun", () => {
  const slotOf = () => SLOT;
  const stars = (f: ReturnType<typeof fakeFxScene>) => f.drawn.filter((d) => d.key === "fx_star");

  it("stars appear round the head with the stun and are gone with it", () => {
    const f = fakeFxScene();
    const fx = new SpellFx(f.scene as never, 1);
    fx.syncStuns([{ id: "enemy-0", stunned: true }, { id: "enemy-1" }], slotOf, 0);
    expect(stars(f)).toHaveLength(STUN_STARS);
    expect(stars(f).every((d) => d.tint === STUN_TINT)).toBe(true);
    // round the head: the top fifth of the body, below where the HP bar sits
    expect(stars(f).every((d) => d.y < SLOT.bodyY - SLOT.bodyH * 0.3 && d.y > SLOT.bodyY - SLOT.bodyH * 0.5), "round the head").toBe(true);
    fx.syncStuns([{ id: "enemy-0", stunned: true }], slotOf, 16);
    expect(stars(f), "not drawn twice").toHaveLength(STUN_STARS);
    fx.syncStuns([{ id: "enemy-0", stunned: false }], slotOf, 32);
    expect(stars(f).every((d) => d.destroyed), "gone with the stun").toBe(true);
  });

  it("a fighter that dies stunned loses its stars", () => {
    const f = fakeFxScene();
    const fx = new SpellFx(f.scene as never, 1);
    fx.syncStuns([{ id: "enemy-0", stunned: true }], slotOf, 0);
    fx.syncStuns([{ id: "enemy-0", stunned: true, dead: true }], slotOf, 16);
    expect(stars(f).every((d) => d.destroyed)).toBe(true);
  });

  // 2026-10-07: the stars circle about 2 s and go; the stun's pill says the rest
  it("they circle for STUN_SHOW_MS and are gone, though the stun lasts; a new stun brings them back", () => {
    expect(STUN_SHOW_MS).toBe(2000);
    const f = fakeFxScene();
    const fx = new SpellFx(f.scene as never, 1);
    for (let t = 0; t <= STUN_SHOW_MS - 100; t += 100) fx.syncStuns([{ id: "enemy-0", stunned: true }], slotOf, t);
    expect(stars(f).filter((d) => !d.destroyed), "still circling just before 2 s").toHaveLength(STUN_STARS);
    for (let t = STUN_SHOW_MS - 100; t <= STUN_SHOW_MS + 4000; t += 100) fx.syncStuns([{ id: "enemy-0", stunned: true }], slotOf, t);
    expect(stars(f).every((d) => d.destroyed), "gone after 2 s").toBe(true);
    expect(stars(f), "and not drawn again while the same stun lasts").toHaveLength(STUN_STARS);
    fx.syncStuns([{ id: "enemy-0", stunned: false }], slotOf, 7000);
    fx.syncStuns([{ id: "enemy-0", stunned: true }], slotOf, 9000);
    expect(stars(f).filter((d) => !d.destroyed), "a new stun: stars again").toHaveLength(STUN_STARS);
  });

  it("at 3x they are gone three times as soon", () => {
    const f = fakeFxScene();
    const fx = new SpellFx(f.scene as never, 1);
    fx.pace = 3;
    for (let t = 0; t <= 2000 / 3 + 100; t += 50) fx.syncStuns([{ id: "e", stunned: true }], slotOf, t);
    expect(stars(f), "they were drawn").toHaveLength(STUN_STARS);
    expect(stars(f).every((d) => d.destroyed), "and gone after 2 s / 3").toBe(true);
  });

  it("they circle, and at 3x three times as fast", () => {
    const angleAfter = (pace: number, ms: number) => {
      const f = fakeFxScene();
      const fx = new SpellFx(f.scene as never, 1);
      fx.pace = pace;
      fx.syncStuns([{ id: "e", stunned: true }], slotOf, 0);
      fx.syncStuns([{ id: "e", stunned: true }], slotOf, ms);
      return fx.stuns.get("e")!.turn;
    };
    expect(angleAfter(1, STUN_TURN_MS / 4)).toBeCloseTo(0.25, 6);
    expect(angleAfter(3, STUN_TURN_MS / 4)).toBeCloseTo(0.75, 6);
  });
});

// 2026-10-07: Mohan 1 the right half of the circle, Mohan 2 the left, every time
describe("a slash that always cuts the same half", () => {
  it("Moon Slash cuts the right half, Lunar Strike the left - by their base skills", () => {
    expect(SLASH_HALF["mohan.moon-slash"]).toBe("right");
    expect(SLASH_HALF["mohan.lunar-strike"]).toBe("left");
    expect(SLASH_HALF["mesna.axe-swing"], "any other slash follows its blow").toBeUndefined();
  });
});

// 2026-10-07: Flena 2 and Longbo 3 charge at the bow before the shot
describe("a charged shot", () => {
  it("Flena 2 and Longbo 3 charge - a variant's as its base's", () => {
    expect(CHARGE_SKILLS.has("flena.charged-arrow")).toBe(true);
    expect(CHARGE_SKILLS.has("longbo.piercing-shot")).toBe(true);
    expect(CHARGE_SKILLS.has("flena.quick-shot")).toBe(false);
  });

  it("gathers a glow of the element at the bow, and the shot's release flashes it away", () => {
    const f = fakeFxScene();
    const fx = new SpellFx(f.scene as never, 1);
    const at = { x: 300, y: 500, k: 1, depth: 600 };
    const c = fx.charge(at, 0xffe680);
    const gathered = f.drawn.filter((d) => !d.destroyed);
    expect(gathered.some((d) => d.key === "fx_glow" && d.tint === 0xffe680 && d.x === 300 && d.y === 500), "a glow at the bow").toBe(true);
    expect(gathered.filter((d) => d.key === "fx_ring"), "rings closing in").toHaveLength(3);
    c.release();
    expect(gathered.every((d) => d.destroyed), "gone with the shot").toBe(true);
    expect(f.drawn.filter((d) => !d.destroyed).map((d) => d.key), "a flash").toEqual(["fx_glow"]);
  });
});

// round 3: after a blow, a splash of the attacker's element - an arrow faintly, a blade more, a fist most
describe("the after-splash of a blow", () => {
  const pieces = (element: string, power: number) => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).afterSplash(SLOT, element, 0xff6a2a, power);
    return {
      f,
      count: f.drawn.reduce((a, d) => a + (d.type === "particles" ? (d.count ?? 0) : 1), 0),
      keys: new Set(f.drawn.map((d) => d.key)),
    };
  };

  it("an arrow faintly, a blade more, a fist most; a spell's own burst adds none", () => {
    expect(AFTER_SPLASH.pierce).toBeLessThan(AFTER_SPLASH.slash);
    expect(AFTER_SPLASH.slash).toBe(AFTER_SPLASH.cut);
    expect(AFTER_SPLASH.cut).toBeLessThan(AFTER_SPLASH.blunt);
    expect(AFTER_SPLASH.magic).toBe(0);
    for (const el of Object.keys(SPLASH_LOOK)) {
      expect(pieces(el, AFTER_SPLASH.pierce).count, el).toBeLessThan(pieces(el, AFTER_SPLASH.blunt).count);
    }
  });

  it("each element splashes as itself", () => {
    expect(pieces("fire", 1).keys).toEqual(new Set(["fx_soft", "fx_flame"]));
    expect(pieces("water", 1).keys).toEqual(new Set(["fx_drop"]));
    expect(pieces("ice", 1).keys).toEqual(new Set(["fx_shard"]));
    expect(pieces("wind", 1).keys).toEqual(new Set(["fx_crescent", "fx_soft"]));
    expect(pieces("earth", 1).keys).toEqual(new Set(["fx_ball", "fx_soft"]));
    expect(pieces("lightning", 1).keys).toEqual(new Set(["fx_streak"]));
    expect(pieces("light", 1).keys).toEqual(new Set(["fx_glow", "fx_streak"]));
    expect(pieces("dark", 1).keys).toEqual(new Set(["fx_soft"]));
    expect(Object.keys(SPLASH_LOOK).sort()).toEqual(["dark", "earth", "fire", "ice", "light", "lightning", "water", "wind"]);
  });

  it("nothing without an element or a power", () => {
    expect(pieces("plasma", 1).count).toBe(0);
    expect(pieces("fire", 0).count).toBe(0);
  });
});

describe("a blow lands as what struck it", () => {
  it("a blunt blow kicks dust up at the feet, drawn solid", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).blunt(SLOT, 0xff0000);
    const dust = f.drawn.find((d) => d.type === "particles")!;
    expect(dust.y).toBeGreaterThan(SLOT.bodyY);
    expect(dust.config!.blendMode, "solid").toBeUndefined();
    expect(f.drawn.some((d) => d.key === "fx_ring" || d.key === "fx_flame"), "no ring, no flame").toBe(false);
  });

  it("a pierce throws splinters out the far side", () => {
    const from = (fromLeft: boolean) => {
      const f = fakeFxScene();
      new SpellFx(f.scene as never, 1).pierce(SLOT, fromLeft, 0xffffff);
      return f.drawn.find((d) => d.key === "fx_shard")!.config!.speedX as { min: number; max: number };
    };
    expect(from(true).min, "shot from the left: splinters fly right").toBeGreaterThan(0);
    expect(from(false).max, "shot from the right: splinters fly left").toBeLessThan(0);
  });
});

describe("what a ranged attack fires", () => {
  it("bows fire arrows, Hanca's hand cannon a cannonball, casters a bolt - a variant as its base", () => {
    expect(["longbo", "flena", "hanca", "grayet", "ryass", "lena", "witch"].map(projectileLookOf))
      .toEqual(["arrow", "arrow", "cannon", "bolt", "bolt", "bolt", "bolt"]);
    expect(projectileLookOf(artIdOf("fanca")), "a Hanca variant").toBe("cannon");
    expect(projectileLookOf("somebody-new")).toBe("bolt");
  });

  // 2026-10-07: a variant's cannonball drags its element; Hanca's own stays grey smoke
  it("an elemental variant's cannonball drags a glowing trail of its element; the ball stays iron", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).cannonball({ x: 100, y: 500, k: 1, depth: 600 }, { x: 500, y: 525, k: 1, depth: 600 }, 360, () => {}, 0xff5a2a);
    const trail = f.drawn.filter((d) => d.type === "particles" && d.tint === 0xff5a2a);
    expect(trail, "the trail").toHaveLength(1);
    expect(trail[0]!.config!.blendMode, "it glows").toBeDefined();
    expect(f.drawn.find((d) => d.key === "fx_ball")!.tint, "the ball is iron").toBe(CANNON_TINT.ball);
  });

  it("a cannonball is dark iron with smoke, neither of them glowing", () => {
    const f = fakeFxScene();
    let arrived = 0;
    new SpellFx(f.scene as never, 1).cannonball({ x: 100, y: 500, k: 1, depth: 600 }, { x: 500, y: 525, k: 1, depth: 600 }, 360, () => arrived++);
    const ball = f.drawn.find((d) => d.key === "fx_ball")!;
    expect(ball.tint).toBe(CANNON_TINT.ball);
    const smoke = f.drawn.filter((d) => d.type === "particles");
    expect(smoke.length, "a muzzle puff and a trail").toBe(2);
    expect(smoke.every((d) => d.tint === CANNON_TINT.smoke && d.config!.blendMode === undefined)).toBe(true);
    const flight = f.tweens.find((t) => t.duration === 360)!;
    (flight.onComplete as () => void)();
    expect(arrived, "lands when it arrives").toBe(1);
  });

  it("a split shot splits halfway to the middle of its targets", () => {
    expect(splitPoint({ x: 0, y: 0 }, [{ x: 100, y: 40 }, { x: 300, y: 80 }])).toEqual({ x: 100, y: 30 });
  });
});

// 2026-10-07: Ryass's orb, stream and tide
describe("Ryass's shots, drawn", () => {
  const at = (x: number, y: number) => ({ ...SLOT, x, gx: x, bodyY: y, footY: y + 75, depth: y });
  const run = (tw: Record<string, unknown>, v: number) => (tw.onUpdate as (t: { getValue: () => number }) => void)({ getValue: () => v });

  // round 5, the developer: Ryass 1 "less like a cannonball, more like a magic spell"
  // round 9: no drawn ring and no drawn arcs round it any more (his rune is painted when its file is there)
  it("the orb: no solid ball - a small heart in his element's glow, his rune turning, weaving - and it lands on arrival", () => {
    const f = fakeFxScene();
    f.textures.add("fx_rune");
    let arrived = 0;
    new SpellFx(f.scene as never, 1).orb({ x: 100, y: 500, k: 1, depth: 600 }, { x: 700, y: 500, k: 1, depth: 600 }, 0x7fd8ff, 360, () => arrived++, "ice");
    expect(f.drawn.some((d) => d.key === "fx_soft" && d.type === "image"), "no white ball").toBe(false);
    expect(f.drawn.some((d) => d.key === "fx_rune"), "his rune (drawn: no file here)").toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_ring" || (d.key === "fx_streak" && d.tint === 0x7fd8ff)), "no drawn ring, no drawn arcs in his tint").toBe(false);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === "fx_shard"), "ice's bits off it").toBe(true);
    const flight = f.tweens[0]!;
    expect(flight.duration, "the shot's own time").toBe(360);
    const heart = f.drawn.find((d) => d.key === "fx_glow" && d.tint === 0xffffff)!;
    run(flight, 0.25);
    expect(Math.abs(heart.y - (500 - Math.sin(0.25 * Math.PI) * 600 * 0.08)), "it weaves off its way").toBeGreaterThan(4);
    run(flight, 1);
    expect(heart.x, "it gets there").toBeCloseTo(700, 6);
    (flight.onComplete as () => void)();
    expect(arrived).toBe(1);
  });

  // round 5, the developer: Ryass 2 "the effect over the whole length and width of the beam - wind looks like a plain line"
  it("the stream: its element through its whole length and width, the front reaching the target in the shot's time, pouring on a moment", () => {
    const f = fakeFxScene();
    let arrived = 0;
    new SpellFx(f.scene as never, 1).stream({ x: 100, y: 500, k: 1, depth: 600 }, { x: 700, y: 500, k: 1, depth: 600 }, 0x7fd8ff, 360, () => arrived++, "wind");
    const bits = f.drawn.find((d) => d.type === "particles" && d.key === "fx_crescent")!;
    expect(bits, "wind's own gusts").toBeDefined();
    const zone = (bits.config!.emitZone as { source: { getRandomPoint: (p: { x: number; y: number }) => { x: number; y: number } } }).source;
    const front = f.tweens.find((t) => t.duration === 360 && "onUpdate" in t && t.ease === "Linear")!;
    run(front, 1);
    const pts = Array.from({ length: 400 }, () => zone.getRandomPoint({ x: 0, y: 0 }));
    expect(Math.max(...pts.map((q) => q.x)), "along its whole length").toBeGreaterThan(540);
    expect(Math.max(...pts.map((q) => q.y)) - Math.min(...pts.map((q) => q.y)), "across its whole width").toBeGreaterThan(STREAM_WIDTH * 0.8);
    run(front, 0.5);
    // round 9: the glow under it is a soft glow too now - the front is the last of them
    expect(f.drawn.filter((d) => d.key === "fx_glow" && d.tint === 0x7fd8ff).at(-1)!.x, "halfway at half time").toBeCloseTo(400, 6);
    (front.onComplete as () => void)();
    expect(arrived, "the blow lands as the front arrives").toBe(1);
    expect(f.delays, "it pours on a moment").toContain(STREAM_HOLD_MS);
  });

});

describe("the spells with a look of their own, drawn", () => {
  const at = (x: number, y: number) => ({ ...SLOT, x, gx: x, bodyY: y, footY: y + 75, depth: y });
  const far = [at(700, 300), at(900, 300)];

  // 2026-10-07: Grayet 3 is a wavy line straight across the enemies, not a wall rolling over the floor
  it("the element wave is an unbroken wavy ribbon of the element run straight across the enemy line and past it, white at its heart", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).elementWave(at(300, 600), far, 0x3dc8ff, 600);
    const segs = f.drawn.filter((d) => d.key === "fx_streak");
    expect(segs.filter((d) => d.tint === 0xffffff), "its heart").toHaveLength(WAVE_LINE_POINTS);
    expect(segs.filter((d) => d.tint === 0x3dc8ff), "the ribbon and its twin").toHaveLength(2 * WAVE_LINE_POINTS);
    const wave = f.tweens[0]!;
    expect(wave.duration, "within the cast's own time").toBe(600);
    (wave.onUpdate as (t: { getValue: () => number }) => void)({ getValue: () => 0.6 });
    const heart = segs.filter((d) => d.tint === 0xffffff);
    heart.slice(1).forEach((d, i) => {
      const prev = heart[i]!;
      expect(d.x - prev.x, "one piece after the next, nothing between").toBeCloseTo((heart[1]!.x - heart[0]!.x), 6);
    });
    const over = heart.filter((d) => d.x >= 700 && d.x <= 900);
    expect(over.length, "across the enemies").toBeGreaterThan(8);
    expect(Math.max(...heart.map((d) => d.x)), "and past the far end").toBeGreaterThan(900);
    const ys = over.map((d) => d.y);
    expect(Math.max(...ys) - Math.min(...ys), "wavy").toBeGreaterThan(150 * WAVE_LINE_AMP);
    expect(ys.every((y) => Math.abs(y - 300) <= 150 * WAVE_LINE_AMP + 1e-6), "level with the enemies").toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_glow" && d.y > 600), "not rolling over the floor").toBe(false);
  });

  // round 3: Mohan 3 - a body of his element between the sides, a moon in eclipse for light and dark, an orb for the rest
  const body = (element: string) => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).celestial({ x: 550, y: 405 }, far, element, 0x9a5cff, 300, 860);
    return f;
  };

  it("light and dark: a moon in eclipse - a dark disc in a ring of the corona - where it is told, between the sides", () => {
    for (const el of ["light", "dark"]) {
      const f = body(el);
      expect(f.drawn.find((d) => d.key === "fx_glow" && d.tint === darken(0x9a5cff, 0.12)), `${el}: the dark disc`).toBeDefined();
      const ring = f.drawn.find((d) => d.key === "fx_ring")!;
      expect([ring.x, ring.y]).toEqual([550, 405]);
    }
  });

  it("any other element: an orb of it - no moon - its motes moving as the element does", () => {
    for (const [el, key] of [["fire", "fx_flame"], ["water", "fx_drop"], ["ice", "fx_shard"], ["earth", "fx_ball"], ["wind", "fx_soft"], ["lightning", "fx_streak"]]) {
      const f = body(el!);
      expect(f.drawn.some((d) => d.key === "fx_ring"), `${el}: no moon`).toBe(false);
      expect(f.drawn.some((d) => d.key === key && (d.type === "particles" || d.x === 550 || d.y === 405)), `${el}: its ${key}`).toBe(true);
    }
  });

  // round 5: the body over its rays, so a ray shows only from the body's edge out
  // round 6: a shot of his element (elementShot.ts) - a stream, a wraith, a bolt - drawn after the whole body
  it("every ray lies under every part of the body - drawn or painted", () => {
    for (const el of ["fire", "light", "dark", "water", "lightning"]) {
      const f = body(el);
      const corona = f.drawn[0]!;
      const first = f.drawn.findIndex((d) => d.x === 550 && d.y === 405 && d.depth! < corona.depth!);
      const rays = f.drawn.slice(first).filter((d) => d.x === 550 && d.y === 405);
      const parts = f.drawn.slice(0, first).filter((d) => d.x === 550 && d.y === 405 && d.type === "image");
      expect(first, el).toBeGreaterThan(0);
      expect(rays.length, el).toBeGreaterThan(0);
      expect(Math.max(...rays.map((d) => d.depth!)), el).toBeLessThan(Math.min(...parts.map((d) => d.depth!)));
    }
  });

  // 2026-10-08: each ray a beam of his element - lightning jagged, fire burning...; round 6: a SHOT of it (elementShot.ts)
  it("a ray of his element falls from the body on every enemy, reaching it as their columns fall, and is gone in its time", () => {
    for (const pace of [1, 3]) {
      const f = fakeFxScene();
      const fx = new SpellFx(f.scene as never, 1);
      fx.pace = pace;
      shots.calls.length = 0;
      fx.celestial({ x: 550, y: 405 }, far, "lightning", 0x9a5cff, 300 / pace, 860 / pace);
      const beams = shots.calls.map((c) => ({ from: c.from, to: c.to, el: c.el, o: c.t }));
      expect(beams.map((b) => [b.from, b.to, b.el]), "one of his element per enemy, from the body to each").toEqual(
        far.map((s) => [{ x: 550, y: 405 }, { x: s.x, y: s.bodyY }, "lightning"]));
      // a beam paces its own times: it gets them at 1x
      expect(beams.every((b) => Math.abs((b.o.delay ?? 0) + b.o.growMs - 300) < 1e-6), "reaching them at the fall").toBe(true);
      expect(beams.every((b) => 300 + b.o.holdMs + b.o.fadeMs <= 860), "gone within the cast").toBe(true);
    }
  });

  it("a dark pool is solid dark at the feet, with motes rising", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).darkPool(SLOT, 0x9b59ff);
    const pool = f.drawn.find((d) => d.key === "fx_glow")!;
    expect(pool.tint).toBe(darken(0x9b59ff, 0.3));
    // round 9: no drawn rim round it any more
    expect(f.drawn.some((d) => d.key === "fx_ring"), "no drawn rim").toBe(false);
    expect(pool.y).toBe(SLOT.footY);
    expect(((f.drawn.find((d) => d.type === "particles")!.config!.speedY) as { max: number }).max).toBeLessThan(0);
  });
});

describe("a crit's flash", () => {
  it("is white over the blow, with a ring in the cast's colour bursting off it", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).critFlash(SLOT, 0xff4400);
    expect(f.drawn.find((d) => d.key === "fx_glow")!.tint).toBe(0xffffff);
    expect(f.drawn.find((d) => d.key === "fx_ring")!.tint).toBe(0xff4400);
  });

  it("a crit's blow is drawn bigger", () => {
    const size = (crit: boolean) => {
      const f = fakeFxScene();
      new SpellFx(f.scene as never, 1).blunt(SLOT, 0xffffff, crit);
      return (f.drawn.find((d) => d.type === "particles")!.config!.scale as { start: number }).start;
    };
    expect(size(true)).toBeGreaterThan(size(false));
  });
});
