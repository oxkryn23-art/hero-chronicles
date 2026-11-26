/**
 * Round 9 (2026-10-08, the developer): every shape drawn in code in a spell, hit, status or buff - painted instead,
 * formless, by element; the drawn shape only where its file is missing. Each test fails on the code before it.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  BUFF_ARROW_PX, DK_HEAL_SOULS, FX_TEXTURES, PAINTED_ARROW_PX, PAINTED_ARROW_TRAVEL, PAINTED_ARROWS, SpellFx, STAMP_PUFFS, STUN_STAR_PX, STUN_STARS,
  STUN_STARS_PAINTED,
} from "./spellFx";
import { fakeFxScene, SLOT } from "./fxTestScene";
import { TICK_LOOK } from "./spellLooks";
import { _resetPainted, paintedFiles, paintedKey, registerPainted, type PaintedName } from "./paintedVfx";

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

describe("hits", () => {
  it("a crit bursts as the painted crit_burst, no drawn ring", () => {
    const f = withPainted(["crit_burst"]);
    f.fx.critFlash(SLOT, 0xff4400);
    expect(f.drawn.some((d) => d.key === paintedKey("crit_burst"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_ring")).toBe(false);
  });

  it("an arrow's point goes out the far side as the shooter's painted puffs, no drawn splinters", () => {
    const f = withPainted(["puff_wind"]);
    f.fx.pierce(SLOT, true, 0xffffff, false, "wind");
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("puff_wind"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_shard")).toBe(false);
  });

  it("a blunt blow kicks up painted dust, no drawn dots", () => {
    const f = withPainted(["puff_earth"]);
    f.fx.blunt(SLOT, 0xffffff);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("puff_earth"))).toBe(true);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === "fx_soft")).toBe(false);
  });

  it("no drawn blade marks over a slash any more", () => {
    expect("slashMarks" in SpellFx.prototype).toBe(false);
  });

  it("without the files, the drawn shapes as before", () => {
    const f = withPainted([]);
    f.fx.critFlash(SLOT, 0xff4400);
    f.fx.pierce(SLOT, true, 0xffffff, false, "wind");
    expect(f.drawn.some((d) => d.key === "fx_ring")).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_shard")).toBe(true);
  });
});

describe("cuts", () => {
  it("the painted slashes are in the folder (the cut read them already; the files were missing)", () => {
    const names = paintedFiles().map((f) => f.name);
    expect(names).toEqual(expect.arrayContaining(["slash_diag", "slash_flat"]));
  });

  // 5: the blade of light a cut draws (Memfis, Mesna, Dagerna, the death knight) is the painted slash, tinted
  it("a cut draws the painted slash of its shape, no drawn blade", () => {
    // a cross is the two slants, each the painted diag
    for (const shape of ["diag", "flat", "cross"] as const) {
      const file = `slash_${shape === "cross" ? "diag" : shape}` as PaintedName;
      const f = withPainted([file]);
      f.fx.el.cut(SLOT, shape, 0xd8a040, {});
      expect(f.drawn.some((d) => d.key === paintedKey(file)), shape).toBe(true);
      expect(f.drawn.some((d) => d.key.startsWith("fx_slash_")), shape).toBe(false);
    }
  });
});

describe("shots", () => {
  const A = { x: 300, y: 500, k: 1, depth: 600 }, B = { x: 900, y: 300, k: 1, depth: 500 };

  // 6: Hanca's ball and the smoke at her muzzle, painted
  it("a cannonball is the painted ball, out of painted smoke", () => {
    const f = withPainted(["cannonball", "mon_smoke"]);
    f.fx.cannonball(A, B, 400, () => {});
    expect(f.drawn.some((d) => d.key === paintedKey("cannonball"))).toBe(true);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("mon_smoke"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_ball")).toBe(false);
  });

  // 7: Ryass 1's orb - the painted rune, no drawn ring round it
  it("Ryass's orb is the painted rune, no drawn ring", () => {
    const f = withPainted(["rune_orb"]);
    f.fx.orb(A, B, 0x66ccff, 400, () => {}, "water");
    expect(f.drawn.some((d) => d.key === paintedKey("rune_orb"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_ring" || d.key === "fx_rune")).toBe(false);
  });

  // 9: a charge gathers painted puffs of its element closing in, no drawn rings
  it("a charge draws its element's puffs in, no drawn rings", () => {
    const f = withPainted(["puff_fire"]);
    f.fx.charge(A, 0xff6a2a, 1600, "fire");
    expect(f.drawn.filter((d) => d.key === paintedKey("puff_fire")).length).toBeGreaterThanOrEqual(3);
    expect(f.drawn.some((d) => d.key === "fx_ring")).toBe(false);
  });

  it("without the files, the drawn ball and rings as before", () => {
    const f = withPainted([]);
    f.fx.cannonball(A, B, 400, () => {});
    f.fx.charge(A, 0xff6a2a, 1600, "fire");
    expect(f.drawn.some((d) => d.key === "fx_ball")).toBe(true);
    expect(f.drawn.filter((d) => d.key === "fx_ring")).toHaveLength(3);
  });
});

describe("beams", () => {
  const A = { x: 300, y: 500, k: 1, depth: 600 }, B = { x: 900, y: 300, k: 1, depth: 500 };
  const far = [{ ...SLOT, x: 700 }, { ...SLOT, x: 1000 }];

  // 10: a beam (Grayet 1/2, Ryass 2's middle, Memfis 2, the death knight's drain) is its element's painted stream
  it("a beam is its element's painted stream, no drawn streaks", () => {
    const f = withPainted(["stream_fire", "puff_fire"]);
    f.fx.el.beam(A, B, "fire", { k: 1, depth: 600, growMs: 300, holdMs: 100, fadeMs: 100 });
    expect(f.drawn.some((d) => d.key === paintedKey("stream_fire"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_streak" || d.key === "fx_flame")).toBe(false);
  });

  // 11: Ryass 2's underglow is a plain glow, not a drawn lozenge stretched as one
  it("Ryass 2's stream glows under it, no drawn streak", () => {
    const f = withPainted(["stream_water", "band_water"]);
    f.fx.stream(A, B, 0x2fa8ff, 400, () => {}, "water");
    expect(f.drawn.some((d) => d.key === "fx_streak")).toBe(false);
  });

  // 12: Grayet 3's ribbon is his element's painted band bent along the wave, its sparks painted puffs
  it("Grayet 3's wave is the painted band on a rope, no drawn streaks or shards", () => {
    const f = withPainted(["band_lightning", "puff_lightning"]);
    f.fx.elementWave(SLOT, far, 0xa868ff, 600, "lightning");
    expect(f.drawn.filter((d) => d.type === "rope" && d.key === paintedKey("band_lightning")).length).toBe(2);
    expect(f.drawn.some((d) => d.key === "fx_streak" || d.key === "fx_shard")).toBe(false);
  });

  // 13: Memfis 2's sweep - the painted breeze in front, painted gusts, no drawn crescent
  it("Memfis 2's sweep is the painted breeze, no drawn crescent", () => {
    const f = withPainted(["wind_flow", "puff_wind", "stream_wind"]);
    f.fx.airSweep(far, 500);
    expect(f.drawn.some((d) => d.key === paintedKey("wind_flow"))).toBe(true);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("puff_wind"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_crescent")).toBe(false);
  });

  // 14: Ryass 3's hands-out burst is his element's painted hit, no drawn ring
  it("Ryass 3's burst between his hands is the painted hit, no drawn ring", () => {
    const f = withPainted(["hit_water"]);
    // the burst comes when his hands fly out (a delayed call): run every delayed call
    const later: (() => void)[] = [];
    (f.scene as { time: unknown }).time = { delayedCall: (_ms: number, fn: () => void) => { later.push(fn); return { fn }; } };
    f.fx.pinch(far, "water", 0x2fa8ff, [0, 300], [320, 600]);
    for (let i = 0; i < later.length && i < 50; i++) later[i]!();
    expect(f.drawn.some((d) => d.key === paintedKey("hit_water"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_ring")).toBe(false);
  });
});

describe("dark", () => {
  // 15: Mohan 3, dark - the darkness radiating off his painted dark body is painted dark puffs swelling out, not
  // drawn rings (they come one after another: every delayed call run)
  const darkBody = (names: PaintedName[]) => {
    const f = withPainted(names);
    const later: (() => void)[] = [];
    (f.scene as { time: unknown }).time = { delayedCall: (_ms: number, fn: () => void) => { later.push(fn); return { fn }; } };
    f.fx.celestial({ x: 640, y: 200 }, [SLOT], "dark", 0x8a4dff, 600, 1200);
    for (let i = 0; i < later.length && i < 400; i++) later[i]!();
    return f;
  };
  it("Mohan 3's dark body radiates painted dark puffs, no drawn rings", () => {
    const f = darkBody(["celestial_moon_dark", "puff_dark"]);
    expect(f.drawn.filter((d) => d.key === paintedKey("puff_dark")).length).toBeGreaterThan(3);
    expect(f.drawn.some((d) => d.key === "fx_ring")).toBe(false);
  });

  // 16: the dark pool at the feet - no drawn rim, painted dark motes rising
  it("the dark pool: no drawn rim, painted dark motes rising", () => {
    const f = withPainted(["puff_dark"]);
    f.fx.darkPool(SLOT, 0x8a4dff);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("puff_dark"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_ring")).toBe(false);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === "fx_soft")).toBe(false);
  });

  it("without the files, the drawn rings and motes", () => {
    expect(darkBody(["celestial_moon_dark"]).drawn.some((d) => d.key === "fx_ring")).toBe(true);
    const g = withPainted([]);
    g.fx.darkPool(SLOT, 0x8a4dff);
    expect(g.drawn.some((d) => d.type === "particles" && d.key === "fx_soft")).toBe(true);
  });
});

describe("heals", () => {
  // 17: Lena's holy heal - its sparkles are painted light puffs, no drawn stars
  it("Lena's sparkles are painted light puffs, no drawn stars", () => {
    const f = withPainted(["puff_light", "heal_ring", "heal_rune"]);
    f.fx.holyHeal(SLOT);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("puff_light"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_star")).toBe(false);
  });

  // 18: the death knight's heal - his rune on the floor, souls and dark puffs rising; nothing drawn
  it("the death knight heals in his rune with souls rising, no drawn rings, halos, motes or pillar", () => {
    const f = withPainted(["dk_rune", "dk_soul", "puff_dark"]);
    f.fx.heal(SLOT, true);
    expect(f.drawn.some((d) => d.key === paintedKey("dk_rune"))).toBe(true);
    expect(f.drawn.filter((d) => d.key === paintedKey("dk_soul")).length).toBe(DK_HEAL_SOULS);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("puff_dark"))).toBe(true);
    expect(f.drawn.some((d) => d.key.startsWith("fx_") && d.key !== "fx_glow")).toBe(false);
  });

  it("anyone else's heal stays as it was", () => {
    const f = withPainted(["dk_rune", "dk_soul", "puff_dark"]);
    f.fx.heal(SLOT);
    expect(f.drawn.some((d) => d.key === paintedKey("dk_rune"))).toBe(false);
    expect(f.drawn.some((d) => d.key === "fx_halo_front")).toBe(true);
  });
});

describe("status", () => {
  const arrows = (f: ReturnType<typeof withPainted>, name: PaintedName) => f.drawn.filter((d) => d.key === paintedKey(name));

  // 19, 20: three painted arrows over the head, not in a row; no ring at the feet, no drawn chevrons or arrows
  it("a buff: three painted arrows starting over the head, placed irregularly, no ring at the feet", () => {
    const f = withPainted(["buff_arrow"], 256, 512);
    f.fx.buff(SLOT, "atk", 0, 1, ["fx_sym_axe"]);
    const a = arrows(f, "buff_arrow");
    expect(a).toHaveLength(PAINTED_ARROWS);
    expect(PAINTED_ARROWS).toBe(3);
    for (const o of a) expect(o.y, "over the head").toBeLessThan(SLOT.footY - SLOT.bodyH);
    expect(new Set(a.map((o) => o.y)).size, "not in a row").toBe(3);
    expect(f.drawn.some((d) => d.key === "fx_ring" || d.key === "fx_chevron")).toBe(false);
  });

  it("a debuff: three painted arrows falling from over the head, no ring at the feet", () => {
    const f = withPainted(["debuff_arrow"], 256, 512);
    f.fx.debuff(SLOT, "def");
    const a = arrows(f, "debuff_arrow");
    expect(a).toHaveLength(3);
    for (const o of a) expect(o.y).toBeLessThan(SLOT.footY - SLOT.bodyH);
    expect(f.drawn.some((d) => d.key === "fx_ring" || d.key === "fx_arrow")).toBe(false);
  });

  it("the painted arrows are bigger than the drawn ones were", () => {
    // a painted arrow is slender: it reads "a little bigger" than the chunky drawn chevron only at about twice its height
    expect(PAINTED_ARROW_PX).toBeGreaterThanOrEqual(BUFF_ARROW_PX * 2);
  });

  // the HP bar stands over the head, over the canvas: a debuff's arrows start above it and fall to the head, a buff's
  // start just over the head and rise past it - neither stays hidden behind it
  it("a debuff's arrows start over the HP bar, a buff's start over the head and rise", () => {
    const b = withPainted(["buff_arrow"], 256, 512);
    b.fx.buff(SLOT, "atk", 0, 1, ["fx_sym_axe"]);
    const d = withPainted(["debuff_arrow"], 256, 512);
    d.fx.debuff(SLOT, "def");
    const ys = (f: ReturnType<typeof withPainted>, n: PaintedName) => f.drawn.filter((o) => o.key === paintedKey(n)).map((o) => o.y);
    expect(Math.max(...ys(d, "debuff_arrow")), "over the bar").toBeLessThan(Math.min(...ys(b, "buff_arrow")));
    const rise = b.tweens.find((t) => (t.targets as { key?: string })?.key === paintedKey("buff_arrow")) as { y: number; targets: { y: number } };
    const fall = d.tweens.find((t) => (t.targets as { key?: string })?.key === paintedKey("debuff_arrow")) as { y: number; targets: { y: number } };
    expect(rise.y - rise.targets.y, "a buff's rise").toBeCloseTo(-SLOT.bodyH * PAINTED_ARROW_TRAVEL, 6);
    expect(fall.y - fall.targets.y, "a debuff's fall").toBeCloseTo(SLOT.bodyH * PAINTED_ARROW_TRAVEL, 6);
  });

  // 21: a tick painted - a burn flame tongues and fire puffs, a poison the monsters' poison, a bleed the blood
  it("ticks are painted: flames and fire puffs, poison, blood - no drawn flames, bubbles or drops", () => {
    const f = withPainted(["flame_lick", "puff_fire", "mon_poison", "bleed"]);
    for (const t of ["burn", "poison", "bleed"] as const) f.fx.tick(SLOT, t);
    const keys = f.drawn.filter((d) => d.type === "particles").map((d) => d.key);
    for (const n of ["flame_lick", "puff_fire", "mon_poison", "bleed"] as const) expect(keys, n).toContain(paintedKey(n));
    expect(keys.some((k) => ["fx_flame", "fx_bubble", "fx_drop"].includes(k))).toBe(false);
    // the blood in its tick's red (its pale rims read tan on a dark body, small)
    const blood = f.drawn.find((d) => d.type === "particles" && d.key === paintedKey("bleed"))!;
    expect(blood.tint, "the bleed's red").toBe(TICK_LOOK.bleed.tint);
  });

  // 22: the stun's stars painted, a little smaller and a few more; they still circle the head
  it("a stun: more painted stars, smaller, circling the head", () => {
    const f = withPainted(["stun_star"]);
    const slotOf = () => SLOT;
    f.fx.syncStuns([{ id: "a", stunned: true }], slotOf, 0);
    f.fx.syncStuns([{ id: "a", stunned: true }], slotOf, 200);
    const stars = f.drawn.filter((d) => d.key === paintedKey("stun_star"));
    expect(stars).toHaveLength(STUN_STARS_PAINTED);
    expect(STUN_STARS_PAINTED).toBeGreaterThan(STUN_STARS);
    expect(STUN_STAR_PX).toBeLessThan(FX_TEXTURES.fx_star! * 1.1);
    expect(new Set(stars.map((d) => Math.round(d.x))).size, "round the head, not on one spot").toBeGreaterThan(1);
    expect(f.drawn.some((d) => d.key === "fx_star")).toBe(false);
  });

  // 23: Feekin's stamp - painted earth puffs running out and thrown up, no drawn ring or dots
  it("Feekin's stamp is painted earth puffs, no drawn ring", () => {
    const f = withPainted(["puff_earth"]);
    f.fx.stamp(SLOT);
    expect(f.drawn.filter((d) => d.type === "image" && d.key === paintedKey("puff_earth")).length).toBe(STAMP_PUFFS);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("puff_earth"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_ring" || (d.type === "particles" && d.key === "fx_soft"))).toBe(false);
  });
});

describe("monsters", () => {
  const particleKeys = (f: ReturnType<typeof withPainted>) => f.drawn.filter((d) => d.type === "particles").map((d) => d.key);

  // 24: the zombie's drops thrown off are painted poison, no drawn drops
  it("the zombie's drops are painted poison", () => {
    const f = withPainted(["mon_hit", "mon_poison"]);
    f.fx.mon.hit(SLOT, "poison", "m");
    expect(particleKeys(f).filter((k) => k === paintedKey("mon_poison")).length, "the cloud and the drops").toBe(2);
    expect(f.drawn.some((d) => d.key === "fx_drop")).toBe(false);
  });

  // 25: the gargoyle's stones are painted clods, no drawn balls
  it("the gargoyle's stones are painted clods", () => {
    const f = withPainted(["mon_hit", "mon_smoke", "mon_dirt"]);
    f.fx.mon.hit(SLOT, "stone", "m");
    expect(particleKeys(f)).toContain(paintedKey("mon_dirt"));
    expect(f.drawn.some((d) => d.key === "fx_ball")).toBe(false);
  });

  // 26: the death knight's blow - no drawn ring of dark running out
  it("the death knight's blow has no drawn ring", () => {
    const f = withPainted(["dk_hit", "dk_rune", "mon_flame"]);
    f.fx.mon.hit(SLOT, "boss", "l");
    expect(f.drawn.some((d) => d.key === paintedKey("dk_rune"))).toBe(true);
    expect(f.drawn.some((d) => d.key === "fx_ring")).toBe(false);
  });

  // 27: his drain's spirals are painted souls and dark puffs, and so are the motes as he is healed
  it("the drain's spirals and the knight's healing motes are painted", () => {
    const f = withPainted(["dk_soul", "puff_dark"]);
    f.fx.mon.spiral(SLOT, 600);
    f.fx.mon.healFlash(SLOT);
    expect(f.drawn.filter((d) => d.key === paintedKey("dk_soul")).length).toBe(7);
    expect(f.drawn.filter((d) => d.type === "image" && d.key === paintedKey("puff_dark")).length).toBe(7);
    expect(particleKeys(f)).toContain(paintedKey("puff_dark"));
    expect(f.drawn.some((d) => d.key === "fx_soft")).toBe(false);
  });
});
