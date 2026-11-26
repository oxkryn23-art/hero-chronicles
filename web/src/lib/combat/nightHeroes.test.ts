/**
 * The heroes' night list (2026-10-08, block B): what each hero's spells now do
 * that they did not - each test fails on the code before it.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { SpellFx, FX_TEXTURES, CANNON_BALL, SPLASH_MORE, CHARGE_SIZE, WAVE_LINE_RUN, PINCH_WALL } from "./spellFx";
import { BUFF_SYMBOL_COUNT, CRY_STAMP, CHARGE_FROM, STRAIGHT_SHOTS, PINCH } from "./spellLooks";
import { impactFracs } from "./hitTiming";
import { SPELL_SOUNDS, VOICE_SFX } from "../audio/spellCues";
import { fakeFxScene, SLOT } from "./fxTestScene";

// Phaser's canvas probe, as BattleSpriteScene.test.ts stubs it
if (typeof HTMLCanvasElement !== "undefined" && !(HTMLCanvasElement.prototype as unknown as { __phaserProbeStub?: boolean }).__phaserProbeStub) {
  const fakeCtx = { fillStyle: "", globalCompositeOperation: "source-over", fillRect() {}, drawImage() {}, putImageData() {}, getImageData() { return { data: new Uint8ClampedArray([10, 20, 30, 127]) }; } };
  const orig = HTMLCanvasElement.prototype.getContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HTMLCanvasElement.prototype as any).getContext = function (type: string, opts?: unknown) { return type === "2d" ? fakeCtx : orig.call(this, type as never, opts as never); };
  (HTMLCanvasElement.prototype as unknown as { __phaserProbeStub: boolean }).__phaserProbeStub = true;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Scene: any;
beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  // @ts-expect-error - a plain JS module, no declaration file
  Scene = (await import("./BattleSpriteScene.js")).BattleSpriteScene;
  // Phaser is one 7 MB bundle each worker parses again: ~0.5 s idle, and past
  // the default 10 s with the web and root suites running at once.
}, 30_000);

describe("Feekin's battle cry: blunt, not cutting lines; a darker shout", () => {
  function cry(char: string, skillId: string) {
    const log: string[] = [];
    const units = [{ id: "ally-0", side: "ally", dead: false }, { id: "enemy-0", side: "enemy", dead: false }];
    const self = {
      _spellOn: true, _spellOverrides: null, _pendingSpellHits: new Set(), lastUnits: units,
      sprites: new Map(units.map((u) => [u.id, { getData: () => char }])),
      _slot: () => SLOT, _unitOf: (id: string) => units.find((u) => u.id === id) ?? null,
      time: { delayedCall: () => {} },
      _spell: { tintFor: () => 0xffffff, beginCast() {}, castAt: () => log.push("circle") },
      _fx: { pace: 1, stamp: () => log.push("stamp") },
      _auraHush: () => log.push("aura hushed"),
    };
    Scene.prototype.spellCast.call(self, "ally-0", skillId, 1);
    return log;
  }

  it("Feekin stamps at his feet and his aura's streaks are hushed through the take; Mesna's cry does not stamp", () => {
    expect(CRY_STAMP.has("feekin")).toBe(true);
    expect(cry("feekin", "feekin.war-cry")).toEqual(["stamp", "aura hushed"]);
    expect(cry("mesna", "mesna.war-roar")).toEqual([]);
  });

  it("the stamp is dust and a ring of it on the floor - nothing additive that cuts", () => {
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).stamp(SLOT);
    expect(f.drawn.some((d) => d.key === "fx_streak" || d.key === "fx_shard"), "no blade marks").toBe(false);
    expect(f.drawn.some((d) => d.key === "fx_ring")).toBe(true);
    expect(f.drawn.find((d) => d.type === "particles")!.count, "dust").toBeGreaterThan(10);
  });

  it("the hush takes the aura down and lets it back over the take, paced", () => {
    const fx = { dying: 0, cue: null as null | { peak: number; fall: number } };
    Scene.prototype._auraHush.call({ auraFx: new Map([["ally-0", fx]]) }, "ally-0", 3);
    expect(fx.cue!.peak).toBeLessThan(0.5);
    expect(fx.cue!.fall).toBeCloseTo(1.2 / 3, 6);
  });

  it("a darker man's shout of its own, never sped up", () => {
    expect(SPELL_SOUNDS["feekin:2"]!.cast).toBe("spell.cry.maleC");
    expect(VOICE_SFX.has("spell.cry.maleC")).toBe(true);
  });
});

describe("Hanca: a smaller Cannon Shot, a much bigger Heavy Blast with bigger flames", () => {
  it("the balls' sizes and the blast's splash", () => {
    expect(CANNON_BALL["hanca.cannon-shot"]!).toBeLessThan(0.85);
    expect(CANNON_BALL["hanca.heavy-blast"]!).toBeGreaterThan(0.85 * 1.4);
    expect(SPLASH_MORE["hanca.heavy-blast"]!).toBeGreaterThan(1.3);
  });

  it("the ball flies at its size", () => {
    const f = fakeFxScene();
    const fx = new SpellFx(f.scene as never, 1);
    fx.cannonball({ x: 0, y: 0, k: 1, depth: 0 }, { x: 100, y: 0, k: 1, depth: 0 }, 300, () => {}, null, "fire", CANNON_BALL["hanca.heavy-blast"]);
    expect(f.drawn.find((d) => d.key === "fx_ball" && d.type === "image")!.sx).toBeCloseTo(1.35, 6);
  });
});

describe("Lena: a straight smite, the holy heal, more symbols", () => {
  it("her smite flies straight", () => {
    expect(STRAIGHT_SHOTS.has("lena.smite")).toBe(true);
    const launched: unknown[][] = [];
    const self = {
      _cast: { char: "lena", skillId: "lena.smite", recipe: { tune: { travelMs: 360 } }, element: "light", tint: 0xffffff, speed: 1 },
      _slot: () => SLOT, _landAt() {},
      _bowAt: (_id: string, s: unknown) => s,
      _spell: { beginCast() {}, muzzleOf: (s: unknown) => s, aimAt: (s: unknown) => s, launch: (...a: unknown[]) => launched.push(a) },
      _fx: null,
    };
    Scene.prototype._spellFlight.call(self, "ally-0", ["enemy-0"], 1);
    expect(launched[0]![8], "straight").toBe(true);
  });

  it("her blessing sends ten symbols round each fighter, the others six", () => {
    expect(BUFF_SYMBOL_COUNT.lena).toBe(10);
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).buff(SLOT, "atk", 0, 1, ["fx_sym_shield", "fx_sym_sword"], BUFF_SYMBOL_COUNT.lena);
    expect(f.drawn.filter((d) => d.key.startsWith("fx_sym_")).length).toBe(10);
  });
});

describe("Flena and Longbo: a smaller charge once the bow is drawn; the draw heard as it is drawn", () => {
  it("the charge starts at f30 of 60, is smaller, and the draw sound is set to the draw", () => {
    expect(CHARGE_FROM["flena.charged-arrow"]).toBeCloseTo(0.5, 6);
    expect(CHARGE_FROM["longbo.piercing-shot"]).toBeCloseTo(0.5, 6);
    expect(CHARGE_SIZE).toBeLessThan(1);
    // 2026-10-08, round 5: all three of Flena's draws at f28, where the string comes back
    for (const n of [1, 2, 3]) expect(SPELL_SOUNDS[`flena:${n}`]!.castAt).toBeCloseTo(28 / 60, 6);
    expect(SPELL_SOUNDS["longbo:3"]!.castAt).toBeCloseTo(28 / 60, 6);
    const f = fakeFxScene();
    new SpellFx(f.scene as never, 1).charge({ x: 0, y: 0, k: 1, depth: 0 }, 0xffffff);
    expect(f.drawn.find((d) => d.key === "fx_glow")!.sx, "smaller than before").toBeCloseTo(0.15 * CHARGE_SIZE, 6);
  });
});

describe("Dagerna's elbow and Ryass's hands, timed from the frames", () => {
  it("the elbow lands at f27.7 (f39, then f30, then 50 ms sooner), Ryass 3 twice: f24 as the waves come in, f31 as his hands fly out", () => {
    // 2026-10-11, the developer: "Dagerna spell 2, the sound and the impact 50 ms earlier" - 2.3 frames of her 1.3 s take
    expect(impactFracs("dagerna", "spell2", 1, "dagerna.elbow-smash")).toEqual([27.7 / 60]);
    expect((30 - 27.7) * (1300 / 60)).toBeCloseTo(50, 0);
    // round 5: two hits (the kit's hitSplit [30, 70]) - the wave in, then the wave out
    // 2026-10-11, the developer: the first number during the waves in, the second as the big wave leaves the middle
    expect(impactFracs("ryass", "spell3", 2, "ryass.glacial-burst")).toEqual([24 / 60, 31 / 60]);
    expect(24 / 60).toBeGreaterThan(PINCH.inFrom);
    expect(24 / 60).toBeLessThan(PINCH.inTo);
    expect(31 / 60).toBeCloseTo(PINCH.outFrom, 6);
    expect(PINCH.inTo).toBeCloseTo(29 / 60, 6);
    expect(PINCH.inTo).toBeLessThan(PINCH.outFrom);
    expect(PINCH.outTo).toBeCloseTo(37 / 60, 6);
  });

  it("Ryass 3: a smaller wave from both ends to the middle, then a bigger one from the middle out", () => {
    const f = fakeFxScene();
    const far = [{ ...SLOT, x: 300 }, { ...SLOT, x: 700 }];
    new SpellFx(f.scene as never, 1).pinch(far, "ice", 0x9fe8ff, [100, 300], [400, 500]);
    // round 5, "more massive, a bigger difference": four walls - two in, two out - each glows stacked from the
    // feet, a band over the floor and a white heart standing in them, shedding his element's bits
    const W = PINCH_WALL;
    expect(f.drawn.filter((d) => d.key === "fx_glow").length).toBe(2 * (W.in.glows + 2) + 2 * (W.out.glows + 2));
    expect(f.drawn.some((d) => d.key === "fx_beam"), "no hard-edged column").toBe(false);
    const hearts = f.drawn.filter((d) => d.key === "fx_glow" && d.tint === 0xffffff).map((d) => d.sy!);
    expect(hearts).toHaveLength(4);
    expect(hearts[2]! / hearts[0]!, "the wave out stands twice as tall").toBeCloseTo(W.out.tall / W.in.tall, 6);
    expect(W.out.tall / W.in.tall).toBeGreaterThanOrEqual(2);
    expect(W.out.wide / W.in.wide).toBeGreaterThanOrEqual(2);
    expect(W.in.tall, "and the wave in is no wisp either: over a body and a half").toBeGreaterThanOrEqual(1.5);
    const shed = f.drawn.filter((d) => d.type === "particles");
    expect(shed.map((d) => d.key), "his element's own bits - ice shards").toEqual(Array(4).fill("fx_shard"));
    const runs = f.tweens.filter((t) => "onUpdate" in t);
    expect(runs.length, "nothing moves before its time").toBe(0);
  });
});

describe("Grayet 3: from the left, a smaller lag between its ends", () => {
  it("runs out over a quarter of its time, from the left end wherever he stands", () => {
    expect(WAVE_LINE_RUN).toBeLessThan(0.3);
    const f = fakeFxScene();
    const far = [{ ...SLOT, x: 300, bodyY: 300 }, { ...SLOT, x: 700, bodyY: 300 }];
    new SpellFx(f.scene as never, 1).elementWave({ ...SLOT, x: 900 }, far, 0x40a0ff, 600);
    const front = f.drawn.filter((d) => d.key === "fx_glow").at(-1)!;
    expect(front.x, "its front starts left of the leftmost").toBeLessThan(300);
  });
});

it("FX_TEXTURES still lists the streak the beams are drawn from", () => {
  expect(FX_TEXTURES.fx_streak).toBe(96);
});
