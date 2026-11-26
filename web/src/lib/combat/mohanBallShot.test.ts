/**
 * Mohan 3's ball lives by its element and shoots the element itself (2026-10-08,
 * round 6, the developer). Each test fails on the code before it: the ball
 * carried the painted `mote_<element>` and generic sparks, and its shot was
 * elementFx's beam - a line.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SpellFx } from "./spellFx";
import { ELEMENT_BITS } from "./elementFx";
import { fakeFxScene, SLOT } from "./fxTestScene";
import { _resetPainted, paintedKey, registerPainted, type PaintedName } from "./paintedVfx";
import { BOLT, BOLT_SPAN, jagged, shotOf, SHOT_STREAM_W, STREAM_FILL, STREAM_OVER } from "./elementShot";
import { LIVING } from "./celestialLife";

afterEach(() => _resetPainted());

const ART: Record<string, PaintedName> = {
  fire: "celestial_fire", water: "celestial_water", ice: "celestial_ice", lightning: "celestial_lightning", dark: "celestial_moon_dark", light: "celestial_moon_light",
};

/** A fake scene with `names` painted, whose delayed calls are kept so a test can run them. */
function withPainted(names: PaintedName[]) {
  const f = fakeFxScene();
  for (const n of names) f.textures.add(paintedKey(n));
  const calls: (() => void)[] = [];
  const scene = {
    ...f.scene,
    textures: {
      exists: (k: string) => f.textures.has(k),
      get: (k: string) => ({ getSourceImage: () => (k.includes("water_strand") ? { width: 128, height: 512 } : { width: 512, height: 512 }), add() {} }),
    },
    time: { delayedCall: (ms: number, fn: () => void) => { f.delays.push(ms); calls.push(fn); return { fn }; } },
  };
  registerPainted(scene, names.map((name) => ({ name, key: paintedKey(name), url: `/x/${name}.png` })));
  return { ...f, scene, calls, fx: new SpellFx(scene as never, 1) };
}

const LIFE: Record<string, PaintedName[]> = {
  water: ["water_flow", "puff_water"], ice: ["frost_mist", "puff_ice"], fire: ["flame_lick", "flame_tongue"], dark: ["puff_dark"], lightning: [],
};
/** The shapes drawn in code an element's life must not use when its pictures are there (round 7: "no emoji-like
 *  flamelets or stars", "water more formless"). */
const DRAWN_SHAPES = ["fx_drop", "fx_star", "fx_flame", "fx_shard", "fx_crescent"];

describe("Mohan 3's ball lives by its element", () => {
  for (const el of ["water", "ice", "fire", "lightning", "dark"]) {
    it(`${el}: no painted motes and no generic sparks lie on it - its own life does`, () => {
      // its shot sheds its element's painted puffs too (elementShot.ts stream)
      const f = withPainted([ART[el]!, `mote_${el}` as PaintedName, `puff_${el}` as PaintedName, ...LIFE[el]!]);
      f.fx.celestial({ x: 500, y: 200 }, [{ ...SLOT, x: 300 }], el, 0xffffff, 900, 2000);
      expect(f.drawn.some((d) => d.key === paintedKey(`mote_${el}` as PaintedName)), "the painted motes are gone").toBe(false);
      // the generic sparks: the element's own bits (in its own tints) shed over the ball - the shot's bits pour under it
      const bits = ELEMENT_BITS[el as keyof typeof ELEMENT_BITS], corona = f.drawn.find((d) => d.key === "fx_glow")!;
      const sparks = f.drawn.filter((d) => d.type === "particles" && d.key === bits.key && JSON.stringify(d.tint) === JSON.stringify(bits.tints) && d.depth! > corona.depth!);
      expect(sparks.length, "no generic bits off its rim").toBe(0);
      const before = f.drawn.length;
      for (const c of [...f.calls]) c();
      const life = f.drawn.slice(before);
      const has = (key: string) => life.some((d) => d.key === key) || f.drawn.some((d) => d.key === key);
      // round 7: painted, formless - no drawn drop, star or flamelet anywhere on it
      expect(f.drawn.filter((d) => DRAWN_SHAPES.includes(d.key)).map((d) => d.key), "no shape drawn in code").toEqual([]);
      if (el === "water") {
        expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("puff_water")), "a mist of water off it").toBe(true);
        expect(has(paintedKey("water_flow")), "formless water sliding down it").toBe(true);
      }
      if (el === "ice") { expect(has(paintedKey("frost_mist")), "cold vapour").toBe(true); expect(has(paintedKey("puff_ice")), "frost glinting").toBe(true); }
      if (el === "fire") {
        const flames = life.filter((d) => d.key === paintedKey("flame_lick") || d.key === paintedKey("flame_tongue"));
        expect(flames.length, "flames licking out of it all through its time").toBeGreaterThan(10);
        expect(new Set(flames.map((d) => d.key)).size, "irregular: more than one flame").toBe(2);
      }
      if (el === "lightning") expect(life.filter((d) => d.key === "fx_streak" && d.tint === 0x9a6bff).length, "discharges jumping over it").toBeGreaterThan(10);
      if (el === "dark") { expect(has(paintedKey("puff_dark")), "glowing smoke moving on it").toBe(true); expect(has("fx_ring"), "darkness radiating as painted puffs (round 9), no drawn ring").toBe(false); }
    });

    // round 7, the developer: "the effects on every ball must end before the ball or with it - today they linger after it"
    it(`${el}: nothing of its life outlives the ball`, () => {
      const f = withPainted([ART[el]!, ...LIFE[el]!]);
      // a clock: every delayed call runs at its own time, and every tween started then ends at now + delay + duration
      let now = 0, last = 0;
      const queue: { at: number; fn: () => void }[] = [];
      f.scene.time.delayedCall = ((ms: number, fn: () => void) => { queue.push({ at: now + ms, fn }); return { fn }; }) as never;
      const add = (cfg: Record<string, unknown>) => {
        const d = ((cfg.delay as number) ?? 0) + ((cfg.duration as number) ?? 0) * (cfg.yoyo ? 2 : 1);
        if (!cfg.repeat) last = Math.max(last, now + d);
        return cfg;
      };
      f.scene.tweens.add = add as never;
      f.scene.tweens.addCounter = add as never;
      const duration = 2000;
      f.fx.celestial({ x: 500, y: 200 }, [{ ...SLOT, x: 300 }], el, 0xffffff, 900, duration);
      const killed: number[] = [];
      for (const d of f.drawn) if (d.type === "particles") (d as unknown as { killAll: () => void }).killAll = () => killed.push(now);
      while (queue.length) {
        queue.sort((a, b) => a.at - b.at);
        const q = queue.shift()!;
        now = q.at;
        last = Math.max(last, now);
        q.fn();
      }
      expect(last, "every piece and fade on the ball done by the time it is gone").toBeLessThanOrEqual(duration + 1e-6);
    });
  }

  it("light, wind and earth shed their element off the rim; only they get the generic flashes", () => {
    expect([...LIVING].sort()).toEqual(["dark", "fire", "ice", "lightning", "water"]);
    const f = withPainted(["celestial_moon_light"]);
    f.fx.celestial({ x: 500, y: 200 }, [{ ...SLOT, x: 300 }], "light", 0xffffff, 900, 2000);
    const corona = f.drawn.find((d) => d.key === "fx_glow")!;
    expect(f.drawn.some((d) => d.type === "particles" && d.key === ELEMENT_BITS.light.key && d.depth! > corona.depth!)).toBe(true);
  });
});

describe("Mohan 3's shot is the element, not a line", () => {
  it("lightning strikes as a bolt, dark rushes as a wraith, the rest pour as a stream", () => {
    expect(shotOf("lightning")).toBe("bolt");
    expect(shotOf("dark")).toBe("wraith");
    for (const el of ["fire", "water", "ice", "light", "wind", "earth", null]) expect(shotOf(el)).toBe("stream");
  });

  it("a jagged channel runs from end to end and leaves the straight line", () => {
    let s = 7;
    const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
    const a = { x: 0, y: 0 }, b = { x: 400, y: 0 };
    const pts = jagged(a, b, BOLT.segments, BOLT.rough, rnd);
    expect(pts.length - 1).toBeGreaterThanOrEqual(BOLT.segments);
    expect(pts[0]).toEqual(a);
    expect(pts[pts.length - 1]).toEqual(b);
    expect(Math.max(...pts.map((p) => Math.abs(p.y))), "it zigzags").toBeGreaterThan(400 * BOLT.rough * 0.25);
  });

  const shoot = (el: string, names: PaintedName[]) => {
    const f = withPainted([ART[el] ?? "celestial_fire", ...names]);
    const target = { ...SLOT, x: 300 };
    f.fx.celestial({ x: 500, y: 200 }, [target], el, 0xffffff, 900, 2000);
    return { f, target };
  };
  /** The counter that carries the shot - the one whose start and length end when the blow lands. */
  const landing = (f: ReturnType<typeof withPainted>) =>
    f.tweens.filter((t) => "onUpdate" in t && (t as { delay?: number }).delay !== undefined).map((t) => t as { delay: number; duration: number; onUpdate: (tw: unknown) => void; onStart?: () => void; onComplete?: () => void });

  it("lightning: a branched bolt - glow and core along a zigzag, forks off it - striking as the blow lands", () => {
    const { f } = shoot("lightning", []);
    const glow = f.drawn.filter((d) => d.key === "fx_streak" && d.tint === BOLT.glow);
    expect(glow.length, "a main channel and its forks").toBeGreaterThan(BOLT.segments);
    expect(new Set(glow.map((d) => d.rot!.toFixed(2))).size, "never one straight line").toBeGreaterThan(5);
    const strike = landing(f).find((t) => t.delay + t.duration === 900);
    expect(strike, "it has struck by the time the blow lands").toBeTruthy();
  });

  it("dark: the painted wraith flies head first from the ball onto the target", () => {
    const { f, target } = shoot("dark", ["stream_dark", "smoke_wisp"]);
    const body = f.drawn.find((d) => d.key === paintedKey("stream_dark"))!;
    expect(body, "the wraith").toBeTruthy();
    const fly = landing(f).find((t) => t.delay + t.duration === 900)!;
    fly.onUpdate({ getValue: () => 1 });
    expect([body.x, body.y]).toEqual([target.x, target.bodyY]);
  });

  // round 7, the developer: "a classic unbroken branched bolt like the reference: the thickest, brightest main line
  // aims at the enemy, the branches splinter off to the sides"
  it("lightning, painted: ONE continuous bolt from the ball onto the target, struck along it as the blow lands", () => {
    const { f, target } = shoot("lightning", ["stream_lightning"]);
    const copies = f.drawn.filter((d) => d.key === paintedKey("stream_lightning"));
    expect(copies, "the bolt and its brighter main channel over it").toHaveLength(2);
    expect(f.drawn.filter((d) => d.key === "fx_streak" && d.tint === BOLT.glow), "no drawn segments").toHaveLength(0);
    const dist = Math.hypot(target.x - 500, target.bodyY - 200);
    for (const c of copies) {
      expect([c.x, c.y], "from the ball").toEqual([500, 200]);
      expect(c.sx! * 512, "its main channel ends on the target").toBeCloseTo(dist, 6);
      expect(c.rot).toBeCloseTo(Math.atan2(target.bodyY - 200, target.x - 500), 6);
    }
    expect(copies[1]!.sy!, "the second copy narrower: the main channel brightest").toBeLessThan(copies[0]!.sy!);
    expect(copies[0]!.sy! * 512).toBeLessThanOrEqual(Math.min(BOLT_SPAN.px, dist * BOLT_SPAN.share) + 1e-6);
    const strike = landing(f).find((t) => t.delay + t.duration === 900)!;
    strike.onUpdate({ getValue: () => 0.5 });
    expect(copies[0]!.crop![2], "struck along: half of it at half the strike").toBeCloseTo(256, 6);
  });

  for (const el of ["water", "fire", "ice"]) {
    it(`${el}: a stream of the painted stream_${el} reaching the target as the blow lands`, () => {
      const { f, target } = shoot(el, [`stream_${el}` as PaintedName]);
      const body = f.drawn.find((d) => d.key === paintedKey(`stream_${el}` as PaintedName))!;
      expect(body, "the stream").toBeTruthy();
      const pour = landing(f).find((t) => t.delay + t.duration === 900)!;
      pour.onUpdate({ getValue: () => 1 });
      const dist = Math.hypot(target.x - 500, target.bodyY - 200);
      // round 7: "the stream must reach the enemy whole" - its picture's soft end lies on and past the target
      expect(body.sx! * 512, "as long as the way to the target, and a little past it").toBeCloseTo(dist * STREAM_OVER, 0);
      expect(STREAM_OVER).toBeGreaterThan(1);
      expect(body.sy! * 512 * STREAM_FILL[el]!, "the element itself narrow").toBeCloseTo(SHOT_STREAM_W, 6);
    });
  }
});
