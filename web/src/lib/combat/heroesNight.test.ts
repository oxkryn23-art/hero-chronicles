/**
 * The heroes' night (2026-10-11, the developer's list): every shot leaves from where the take holds it, at the
 * frame it leaves; the sounds of Longbo, Lena, Feekin, Mohan and Dagerna on their frames.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { launchAt, bowDrawAt, LAUNCH_MEASURED } from "./bowDraw";
import { impactFracs, IMPACT_FRAMES, SKILL_IMPACT_FRAMES } from "./hitTiming";
import { SPELL_SOUNDS, SPELL_SFX } from "../audio/spellCues";
import { framesOf } from "../heroAnims";
import { SpellFx, PINCH_BILLOW, STREAM_STORM, GRAYET_WAVE_OFF, AIR_WAVE } from "./spellFx";
import { fakeFxScene, SLOT } from "./fxTestScene";
import { paintedKey, registerPainted, type PaintedName } from "./paintedVfx";
import { BATTLE_FPS, startOwnClock } from "./battleClock";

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
});

describe("every shot leaves from where the take holds it", () => {
  const slot = { x: 400, gx: 400, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 };
  const MUZZLE = { x: -1, y: -1 };
  /** Where `char`'s shot leaves it, swinging `anim` in `view` - the swing recorded through playSwing itself. */
  const at = (char: string, anim: string, view: string, flip = false) => {
    const sprite = { getData: (k: string) => (k === "char" ? char : null), play() {} };
    const self = { sprites: new Map([["ally-0", sprite]]), _pendingAuraHits: [], _auraCue() {}, _spell: { muzzleOf: () => MUZZLE } };
    try { Scene.prototype.playSwing.call(self, "ally-0", anim, 1, flip, view); } catch { /* the rest of the swing needs a scene */ }
    return Scene.prototype._bowAt.call(self, "ally-0", slot) as { x: number; y: number };
  };

  it("Hanca's ball from her barrel's mouth, above her head from behind (allies), at her face from the front", () => {
    const back = at("hanca", "spell1", "back");
    expect(back.y, "from behind: the barrel up over her head").toBeLessThan(600 - 150 * 0.95);
    const front = at("hanca", "spell1", "front");
    expect(front.y).toBeGreaterThan(back.y);
    expect(at("hanca", "spell3", "back"), "Heavy Blast from the same barrel").toEqual(back);
    expect(at("fanca", "spell1", "back"), "her elemental variant plays her takes").toEqual(back);
    expect(at("hanca", "spell2", "back"), "her rally cry shoots nothing: the muzzle").toEqual(MUZZLE);
  });

  it("Grayet's line from his staff's tip, far out to the side - and mirrored with his swing", () => {
    const tip = launchAt("grayet", "back", "spell1")!;
    expect(Math.abs(tip.dx), "a staff's length out from his standing column").toBeGreaterThan(0.25);
    expect(launchAt("grayet", "front", "spell1")!.dx * tip.dx, "the other side from the front").toBeLessThan(0);
    const p = at("grayet", "spell1", "back"), q = at("grayet", "spell1", "back", true);
    expect(p.x - 400).toBeCloseTo(-(q.x - 400), 6);
  });

  it("a take's own point wins over the bow's; an unmeasured take keeps the bow, a non-shooter the muzzle", () => {
    expect(launchAt("longbo", "back", "spell2"), "the rain's arrow loosed upright").not.toEqual(bowDrawAt("longbo", "back"));
    expect(launchAt("longbo", "back", "spell1"), "Longshot drawn as Piercing Shot").toEqual(bowDrawAt("longbo", "back"));
    expect(launchAt("mesna", "back", "spell1")).toBeNull();
    for (const key of Object.keys(LAUNCH_MEASURED)) {
      const [art, take] = key.split(":") as [string, string];
      for (const view of ["back", "front"]) expect(launchAt(art, view, take), `${key} ${view}`).not.toBeNull();
    }
  });
});

describe("the shots leave on the frame of the release", () => {
  it("Longbo looses Longshot as the string flies at f48, the rain's arrow at f20 of 41; Grayet f22, Ryass f26, Lena f30", () => {
    expect(impactFracs("longbo", "spell1", 1)).toEqual([48 / 60]);
    expect(impactFracs("longbo", "spell2", 1)).toEqual([20 / framesOf("longbo", "spell2", null)!]);
    expect(framesOf("longbo", "spell2", null)).toBe(41);
    expect(impactFracs("grayet", "spell1", 1)).toEqual([22 / 60]);
    expect(impactFracs("grayet", "spell2", 1)).toEqual([22 / 60]);
    expect(impactFracs("ryass", "spell1", 1)).toEqual([26 / 60]);
    expect(impactFracs("lena", "spell1", 1)).toEqual([30 / 60]);
  });

  it("Mohan's Lunar Strike lands as the sword sweeps out (f27); Lena's blessing as her hand is up (f21)", () => {
    expect(IMPACT_FRAMES.mohan!.spell2).toEqual([27]);
    expect(SKILL_IMPACT_FRAMES["lena.blessing"]).toEqual([21]);
  });
});

describe("the night's sounds on their frames", () => {
  it("Longbo's draw as he draws: Longshot from f28, Arrow Rain from f11 of 41 - both before his release", () => {
    expect(SPELL_SOUNDS["longbo:1"]!.castAt).toBeCloseTo(28 / 60, 6);
    expect(SPELL_SOUNDS["longbo:2"]!.castAt).toBeCloseTo(11 / 41, 6);
    expect(SPELL_SOUNDS["longbo:1"]!.castAt!).toBeLessThan(impactFracs("longbo", "spell1", 1)![0]!);
    expect(SPELL_SOUNDS["longbo:2"]!.castAt!).toBeLessThan(impactFracs("longbo", "spell2", 1)![0]!);
  });

  it("the rain sounds as a shower, its own file, besides the hit", () => {
    expect(SPELL_SOUNDS["longbo:2"]!.rain).toBe("spell.arrow.rainFall");
    expect(SPELL_SFX["spell.arrow.rainFall"].file).toBe("sfx_spell_arrow_rain_fall.ogg");
    expect(SPELL_SOUNDS["longbo:2"]!.impact).toBe("spell.arrow.rain");
  });

  it("Lena 1 without its creaky cast; Lena 3's blessing at the very moment the blessing lands", () => {
    expect(SPELL_SOUNDS["lena:1"]!.cast).toBeUndefined();
    expect(SPELL_SOUNDS["lena:1"]!.impact).toBe("spell.smite");
    expect(SPELL_SOUNDS["lena:3"]!.castAt).toBeCloseTo(impactFracs("lena", "spell3", 1, "lena.blessing")![0]!, 6);
  });

  it("Feekin's wind-up before his first punch, and before the crit's kick", () => {
    const s = SPELL_SOUNDS["feekin:3"]!;
    expect(s.cast).toBe("spell.punch.swing");
    expect(s.castAt! * 60).toBeLessThan(IMPACT_FRAMES.feekin!.spell3![0]!);
    expect(s.critCast).toBe("spell.punch.swing");
    expect(s.critCastAt! * 60).toBeLessThan(IMPACT_FRAMES.feekin!.spell3_crit![0]!);
    expect(s.critCastAt!, "the kick winds up later than the flurry").toBeGreaterThan(s.castAt!);
  });

  it("Mohan's swish before his blow, within a quarter second of it", () => {
    const s = SPELL_SOUNDS["mohan:2"]!;
    expect(s.cast).toBe("spell.sword.swing");
    const ms = (f: number) => f * 1300;
    const blow = IMPACT_FRAMES.mohan!.spell2![0]! / 60;
    expect(ms(blow) - ms(s.castAt!)).toBeGreaterThan(80);
    expect(ms(blow) - ms(s.castAt!)).toBeLessThan(250);
  });
});

describe("Ryass 3's waves are formless", () => {
  function waves(names: PaintedName[]) {
    const f = fakeFxScene();
    for (const n of names) f.textures.add(paintedKey(n));
    const scene = { ...f.scene, textures: { exists: (k: string) => f.textures.has(k), get: () => ({ getSourceImage: () => ({ width: 256, height: 256 }), add() {} }) },
      time: { delayedCall: (_ms: number, fn: () => void) => { fn(); return { fn }; } } };
    registerPainted(scene, names.map((name) => ({ name, key: paintedKey(name), url: `/x/${name}.png` })));
    new SpellFx(scene as never, 1).pinch([{ ...SLOT, x: 300 }, { ...SLOT, x: 700 }], "ice", 0x9fe8ff, [0, 300], [320, 600]);
    // every front runs its whole way
    for (const t of [...f.tweens]) { const u = t.onUpdate as ((tw: unknown) => void) | undefined; if (u) for (const v of [0.25, 0.5, 0.75, 1]) u({ getValue: () => v }); }
    return f.drawn;
  }

  it("with his element's puff: puffs billow along each front, no wall of glows and no picture on its crest", () => {
    const drawn = waves(["puff_ice", "hit_ice"]);
    const puffs = drawn.filter((d) => d.key === paintedKey("puff_ice"));
    expect(puffs.length, "many puffs, the big waves' and the middle's").toBeGreaterThan(PINCH_BILLOW.burst + 20);
    expect(drawn.some((d) => d.key === paintedKey("hit_ice")), "no painted burst riding the crest or opening the middle").toBe(false);
    // the walls were glows stacked from the feet (PINCH_WALL glows 3 and 5 a front): only the bands over the floor and the flash remain
    expect(drawn.filter((d) => d.key === "fx_glow" && d.visible !== false).length).toBeLessThanOrEqual(6);
  });

  it("without the puff's file the wall stands as before", () => {
    const drawn = waves(["hit_ice"]);
    expect(drawn.filter((d) => d.key === "fx_glow").length).toBeGreaterThan(16);
    expect(drawn.some((d) => d.key === paintedKey("hit_ice"))).toBe(true);
  });
});

describe("lightning Ryass's stream storms", () => {
  function pour(element: string, painted: PaintedName[]) {
    const f = fakeFxScene();
    for (const n of painted) f.textures.add(paintedKey(n));
    const scene = { ...f.scene, textures: { exists: (k: string) => f.textures.has(k), get: () => ({ getSourceImage: () => ({ width: 779, height: 256 }), add() {} }) } };
    registerPainted(scene, painted.map((name) => ({ name, key: paintedKey(name), url: `/x/${name}.png` })));
    new SpellFx(scene as never, 1).stream({ x: 100, y: 500, k: 1, depth: 500 }, { x: 600, y: 200, k: 1, depth: 200 }, 0x9a6bff, 360, () => {}, element);
    // the storm's bolts lie over the stream (its own beam down the middle draws the painted bolt too, under them)
    return f.drawn.filter((d) => d.key === paintedKey("stream_lightning") && d.depth! >= 507);
  }
  it("a painted bolt struck down it again and again, the last the biggest; another element none", () => {
    const bolts = pour("lightning", ["stream_lightning"]);
    // two copies of each bolt (its main channel drawn twice over, elementShot.ts)
    expect(bolts).toHaveLength(STREAM_STORM.strikes.length * 2);
    const spans = bolts.filter((_, i) => i % 2 === 0).map((b) => b.sy!);
    expect(spans.at(-1)!, "the last bolt the biggest").toBeGreaterThan(Math.max(...spans.slice(0, -1)));
    expect(pour("ice", ["stream_lightning"])).toHaveLength(0);
  });
});

describe("Grayet 3's wave from edge to edge", () => {
  it("runs from off the screen's left edge to off its right, whoever stands where", () => {
    const f = fakeFxScene();
    const scene = { ...f.scene, scale: { width: 1280, height: 720 } };
    new SpellFx(scene as never, 1).elementWave({ ...SLOT, x: 640 }, [{ ...SLOT, x: 500 }, { ...SLOT, x: 700 }], 0x2fa8ff, 400, "water");
    const glows = f.drawn.filter((d) => d.key === "fx_glow");
    const xs = glows.map((g) => g.x);
    // the eight glows along it, the front at its start
    expect(Math.min(...xs), "it starts off the left edge").toBeLessThan(0 + 1280 / 8);
    expect(Math.max(...xs), "and reaches past the right").toBeGreaterThan(1280 - 1280 / 8);
    expect(glows.some((g) => g.x === -SLOT.bodyH * GRAYET_WAVE_OFF), "its front starts just off the screen").toBe(true);
  });

  it("its painted band's opaque part - not its fading tips - lies from edge to edge (water's band is opaque 0.21-0.78)", () => {
    const f = fakeFxScene();
    f.textures.add(paintedKey("band_water"));
    const scene = { ...f.scene, scale: { width: 1280, height: 720 }, textures: { exists: (k: string) => f.textures.has(k), get: () => ({ getSourceImage: () => ({ width: 1024, height: 256 }), add() {} }) } };
    registerPainted(scene, [{ name: "band_water", key: paintedKey("band_water"), url: "/x/band_water.png" }]);
    new SpellFx(scene as never, 1).elementWave({ ...SLOT, x: 640 }, [{ ...SLOT, x: 500 }, { ...SLOT, x: 700 }], 0x2fa8ff, 400, "water");
    const rope = f.drawn.find((d) => d.type === "rope")!;
    const sc = rope.sx!, xs = (rope.points as { x: number }[]).map((p) => p.x * sc);
    // measured on band_water.png itself (alpha over 30 % of its peak), not read back from the table under test
    const [a, b] = [0.21, 0.78];
    const from = -SLOT.bodyH * GRAYET_WAVE_OFF, to = 1280 + SLOT.bodyH * GRAYET_WAVE_OFF, len = xs.at(-1)! - xs[0]!;
    expect(xs[0]! + len * a, "the opaque part starts off the left edge").toBeCloseTo(from, 3);
    expect(xs[0]! + len * b, "and ends off the right").toBeCloseTo(to, 3);
  });
});

describe("Memfis 2's wave out of his cut", () => {
  it("a stream of wind from the point of his cut straight at the middle of the line, bursting across the whole line as it lands", () => {
    const f = fakeFxScene();
    f.textures.add(paintedKey("wind_flow"));
    const scene = { ...f.scene, textures: { exists: (k: string) => f.textures.has(k), get: () => ({ getSourceImage: () => ({ width: 1000, height: 200 }), add() {} }) } };
    registerPainted(scene, [{ name: "wind_flow", key: paintedKey("wind_flow"), url: "/x/wind_flow.png" }]);
    const fx = new SpellFx(scene as never, 1);
    const beams: { from: { x: number; y: number }; to: { x: number; y: number } }[] = [];
    fx.el.beam = ((a: { x: number; y: number }, b: { x: number; y: number }) => { beams.push({ from: a, to: b }); }) as never;
    const far = [{ ...SLOT, x: 400, bodyY: 200 }, { ...SLOT, x: 800, bodyY: 200 }];
    fx.airSweep(far, 300, { x: 520, y: 470, k: 1, depth: 600 });
    expect(beams, "one stream, from his cut to the middle of the line").toEqual([{ from: { x: 520, y: 470, k: 1, depth: 600 }, to: { x: 600, y: 200 } }]);
    expect(f.drawn.some((d) => d.key === paintedKey("wind_flow")), "no breeze until it lands").toBe(false);
    const run = f.tweens.find((t) => typeof t.onComplete === "function" && (t as { ease?: string }).ease === "Linear") as { onComplete: () => void };
    run.onComplete();
    const burst = f.drawn.filter((d) => d.key === paintedKey("wind_flow"));
    expect(burst.map((b) => [b.x, b.y]), "both halves open where it struck").toEqual([[600, 200], [600, 200]]);
    const grow = f.tweens.filter((t) => "scaleX" in t && (t as { duration: number }).duration === AIR_WAVE.burstMs) as unknown as { scaleX: number }[];
    // out to each end of the line and AIR_WAVE.over a body past it: 200 + 75 px each way
    expect(grow.map((g) => Math.round(g.scaleX * 1000))).toEqual([200 + SLOT.bodyH * AIR_WAVE.over, 200 + SLOT.bodyH * AIR_WAVE.over]);
  });
});

describe("the battle's figures run on Battle's real clock (battleClock.ts)", () => {
  /** Phaser's own TimeStep with `fps`, stepped by hand: the delta each frame hands the game. */
  async function deltas(fps: Record<string, unknown>, times: number[]) {
    const Phaser = (await import("phaser")).default as unknown as { Core: { TimeStep: new (g: unknown, c: unknown) => Record<string, unknown> } };
    const ts = new Phaser.Core.TimeStep({ config: {} }, fps) as unknown as { lastTime: number; callback: (t: number, d: number) => void; step: (t: number) => void; resetDelta: () => void };
    const out: number[] = [];
    ts.callback = (_t, d) => out.push(Math.round(d));
    ts.resetDelta(); // as the game's boot does
    ts.lastTime = times[0]!;
    for (const t of times.slice(1)) ts.step(t);
    return out;
  }
  // a long frame of 170 ms (a take's sheet coming off the loader), then frames of 6 ms
  const times = [0, 6, 12, 18, 188, 194, 200, 206, 212];

  it("BATTLE_FPS: every frame is handed its own real time - a long frame does not leak into the next ones", async () => {
    expect(await deltas(BATTLE_FPS, times)).toEqual([6, 6, 6, 170, 6, 6, 6, 6]);
    // and with smoothing on (Phaser's default) the same frames do not come out as they were
    expect(await deltas({ smoothStep: true }, times)).not.toEqual([6, 6, 6, 170, 6, 6, 6, 6]);
  });

  it("a take started in the middle of a frame counts from its own start, not the frame's", () => {
    const anims = { accumulator: 0 };
    // the frame's step at 1000, the sheet ready and the take played at 1263; at 2x
    expect(startOwnClock(anims, 1000, 1263, 2)).toBe(263);
    expect(anims.accumulator).toBe(-526);
    // so the next update's delta (the frame's whole 269 ms at 2x) moves it on by what has passed since play(): 12 ms
    expect(anims.accumulator + 269 * 2).toBe(12);
    expect(startOwnClock(anims, 1300, 1290), "a step after play() takes nothing off").toBe(0);
    expect(startOwnClock(null, 1000, 1263)).toBe(0);
  });
});
