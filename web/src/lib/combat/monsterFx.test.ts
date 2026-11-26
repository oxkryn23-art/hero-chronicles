/**
 * The monsters' own dark set (2026-10-08, the developer's night list, block C):
 * every monster lands with its kit in the dark style, the boss bigger and
 * apart, the witch's skulls, the knight's drain - and the timings measured on
 * the frames. Each test fails on the code before it.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { SpellFx } from "./spellFx";
import { BSH_FACE_AT, BSH_WAVES, DRAIN_GLOW_MS, GOLEM_WARD_PLATES, LICH_RISE_MS, LICH_SIGIL_PX, MON_BOSS_MUL, MON_RING_SKULLS, MON_RING_TIERS, MON_SIZE, WCH_SKULL_PX, WCH_SKULL_TURN } from "./monsterFx";
import { LICH_HANDS_MS, RAISE_SKILLS, fxItemsFor, landDelayOf } from "./spellLooks";
import { AIR_SWEEP, BATTLE_CRIES, BUFF_SYMBOLS, DRAIN_BACK_MS, DRAIN_HOLD_MS, GOLEM_GATHER, LEAP_LIFT, LEAP_STEP, MONSTER_FX, SPECIAL_LOOK, FLIGHT_LOOK, WARD_GIVERS, leapLift } from "./spellLooks";
import { placeShadow } from "./groundShadow";
import { charFracOf, sheetKey, type AnimName } from "../heroAnims";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { AIR_SWEEP_TAIL_MS } from "./spellFx";
import { impactFracs } from "./hitTiming";
import { fakeFxScene, SLOT } from "./fxTestScene";
import { _resetPainted, paintedKey, registerPainted, type PaintedName } from "./paintedVfx";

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
afterEach(() => _resetPainted());

const SET: PaintedName[] = ["mon_hit", "dk_hit", "dk_rune", "mon_bones", "mon_smoke", "mon_poison", "mon_dirt", "mon_flame", "mon_skull", "mon_plague", "dk_soul",
  "bsh_wave", "bsh_veil", "bsh_mist", "bsh_wisp", "bsh_hit", "bsh_wail",
  "bgl_hit", "bgl_dust", "bgl_quake", "bgl_charge", "bgl_plate",
  "lch_bolt", "lch_hit", "lch_nova", "lch_miasma", "lch_sigil", "lch_pillar", "lch_soul",
  // 2026-10-11: the new impact's smoke strip, the witch's side skull, the golem's rib, the lich's hands and column
  "imp_smoke", "wch_skull", "bgl_rib", "lch_hand", "lch_column"];
function withSet(px = 320, without: PaintedName[] = []) {
  const f = fakeFxScene();
  const set = SET.filter((n) => !without.includes(n));
  for (const n of set) f.textures.add(paintedKey(n));
  const scene = { ...f.scene, textures: { exists: (k: string) => f.textures.has(k), get: () => ({ getSourceImage: () => ({ width: px, height: px }), add() {} }) } };
  registerPainted(scene, set.map((name) => ({ name, key: paintedKey(name), url: `/x/${name}.png` })));
  return { ...f, fx: new SpellFx(scene as never, 1) };
}
const keys = (f: ReturnType<typeof withSet>) => f.drawn.map((d) => d.key);

describe("a monster's blow lands in the dark set, its kit's pieces flying", () => {
  // 2026-10-11, the developer: "a new impact for the monsters - dark formless smoke, cut differently every hit"
  it("each kit: the dark smoke (a cut of imp_smoke, never the one shared mon_hit) and its own pieces", () => {
    const want: Record<string, string> = { bone: "mon_bones", poison: "mon_poison", stone: "mon_dirt", dirt: "mon_dirt", hex: "mon_flame" };
    for (const [kit, piece] of Object.entries(want)) {
      const f = withSet();
      f.fx.mon.hit(SLOT, kit as never, "m");
      expect(keys(f), kit).toContain(paintedKey("imp_smoke"));
      expect(keys(f), kit).not.toContain(paintedKey("mon_hit"));
      expect(keys(f).some((k) => k === paintedKey(piece as PaintedName) || k === piece), `${kit}: ${piece}`).toBe(true);
      expect(keys(f).some((k) => k.startsWith("painted_hit_")), "never a hero's element splash").toBe(false);
    }
  });

  it("without the smoke strip, the old shared burst stands in - a blow never lands with nothing", () => {
    const f = withSet(320, ["imp_smoke"]);
    f.fx.mon.hit(SLOT, "bone", "m");
    expect(keys(f)).toContain(paintedKey("mon_hit"));
  });

  it("a monster with a burst of its own keeps it, over a smaller smoke", () => {
    const f = withSet();
    f.fx.mon.hit(SLOT, "golem", "m");
    const smoke = f.drawn.filter((d) => d.key === paintedKey("imp_smoke"));
    const own = f.drawn.find((d) => d.key === paintedKey("bgl_hit"))!;
    expect(own).toBeDefined();
    expect(smoke.length).toBeGreaterThan(0);
    expect(Math.max(...smoke.map((d) => d.depth!))).toBeLessThan(own.depth!);
  });

  it("the boss's own: its vortex MON_BOSS_MUL bigger than a monster's, a seal under the target (round 9: no drawn ring)", () => {
    const f = withSet();
    f.fx.mon.hit(SLOT, "boss", "m");
    const vortex = f.drawn.find((d) => d.key === paintedKey("dk_hit"))!;
    expect(vortex, "the boss's vortex, not a monster's burst").toBeDefined();
    const grow = f.tweens.find((t) => (t.targets as { key?: string })?.key === paintedKey("dk_hit") && "scaleX" in t) as { scaleX: number };
    expect(grow.scaleX * 320).toBeCloseTo(SLOT.bodyH * MON_SIZE.m * MON_BOSS_MUL, 6);
    expect(keys(f)).toContain(paintedKey("dk_rune"));
    expect(keys(f)).not.toContain("fx_ring");
  });
});

describe("the landing picks the monster's set", () => {
  function land(char: string, skillId: string) {
    const log: string[] = [];
    const self = {
      _spell: { beginCast() {}, impactAt: () => log.push("hero burst") },
      _fx: {
        pace: 1, afterSplash: () => log.push("element splash"), critFlash() {}, blunt: () => log.push("blunt"),
        el: { cut: (_s: unknown, shape: string, tint: number) => log.push(`cut ${shape} ${tint.toString(16)}`), hit: () => log.push("element hit") },
        mon: { hit: (_s: unknown, kit: string, size: string) => log.push(`${kit} ${size}`) },
      },
    };
    Scene.prototype._landAt.call(self, SLOT, { skillId, char, recipe: null, element: "dark", tint: 0x6020ff, speed: 1 }, { gx: 100, depth: 700 }, false, 0);
    return log;
  }

  it("every monster's skill has its kit; a monster never lands with a hero's look", () => {
    expect(land("skeleton", "skeleton.skull-bash")).toEqual(["bone l"]);
    expect(land("zombie", "zombie.rotting-bite")).toEqual(["poison m"]);
    expect(land("gargoyle", "gargoyle.stone-fist")).toEqual(["stone s"]);
    expect(land("gravedigger", "gravedigger.grave-slam")).toEqual(["dirt l"]);
    expect(land("witch", "witch.hex-bolt")).toEqual(["hex m"]);
    expect(land("banshee", "banshee.death-veil")).toEqual(["wail m"]);
    for (const m of ["skeleton", "zombie", "gargoyle", "gravedigger", "witch", "deathknight", "banshee"]) {
      expect(Object.keys(MONSTER_FX).filter((k) => k.startsWith(`${m}.`)), m).toHaveLength(3);
    }
    // the bone golem's two blows; his ward lands nothing (a buff, no hit)
    expect(land("bonegolem", "bonegolem.bone-maul")).toEqual(["golem m"]);
    expect(land("bonegolem", "bonegolem.grave-quake")).toEqual(["golem l"]);
    expect(Object.keys(MONSTER_FX).filter((k) => k.startsWith("bonegolem.")).sort()).toEqual(["bonegolem.bone-maul", "bonegolem.grave-quake"]);
  });

  it("the death knight's greatsword cuts in violet, then the boss's burst", () => {
    expect(land("deathknight", "deathknight.death-strike")).toEqual(["cut diag 9b4dff", "boss m"]);
    expect(land("deathknight", "deathknight.doom-blade")).toEqual(["cut cross 9b4dff", "boss l"]);
  });

  it("a hero still lands as a hero", () => {
    expect(land("feekin", "feekin.iron-fist")).toEqual(["blunt", "element splash"]);
  });
});

describe("the witch", () => {
  it("a skull, the plague, skulls round everyone - no column", () => {
    expect(FLIGHT_LOOK["witch.hex-bolt"]).toBe("skull");
    expect(FLIGHT_LOOK["witch.plague-wave"]).toBe("plague");
    expect(SPECIAL_LOOK["witch.dark-curse"]).toBe("skullrings");
  });

  // 2026-10-11, the developer: "the skulls smaller, they turn and 'look' at the target, dark smoke behind like an exhaust"
  it("her skull: the side-on painted skull, smaller, never tinted, dark smoke pouring out behind it", () => {
    const f = withSet();
    let arrived = false;
    f.fx.mon.skullShot({ x: 0, y: 0, k: 1, depth: 0 }, { x: 300, y: 0, k: 1, depth: 0 }, 360, () => { arrived = true; });
    const skull = f.drawn.find((d) => d.key === paintedKey("wch_skull"))!;
    expect(skull.tint).toBeUndefined();
    expect(Math.abs(skull.sx!) * 320).toBeCloseTo(WCH_SKULL_PX, 6);
    expect(WCH_SKULL_PX).toBeLessThan(70);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("imp_smoke"))).toBe(true);
    (f.tweens.find((t) => "onComplete" in t && "onUpdate" in t) as { onComplete: () => void }).onComplete();
    expect(arrived).toBe(true);
  });

  it("her skull ends its flight looking at its target, upright both ways", () => {
    for (const [tx, ty] of [[300, 120], [-300, 120]] as const) {
      const f = withSet();
      f.fx.mon.skullShot({ x: 0, y: 0, k: 1, depth: 0 }, { x: tx, y: ty, k: 1, depth: 0 }, 360, () => {});
      const skull = f.drawn.find((d) => d.key === paintedKey("wch_skull"))!;
      const flight = f.tweens.find((t) => "onUpdate" in t) as { onUpdate: (tw: { getValue: () => number }) => void };
      flight.onUpdate({ getValue: () => WCH_SKULL_TURN + 0.05 });
      // the picture faces right; flying leftwards it is mirrored and looks left
      const facing = skull.sx! > 0 ? 0 : Math.PI;
      const look = { x: Math.cos(skull.rot! + facing), y: Math.sin(skull.rot! + facing) };
      const want = Math.atan2(ty, tx);
      expect(Math.cos(Math.atan2(look.y, look.x) - want), `towards ${tx},${ty}`).toBeGreaterThan(0.95);
      expect(tx < 0 ? skull.sx! < 0 : skull.sx! > 0, "mirrored only when flying left").toBe(true);
    }
  });

  // 2026-10-11: "the skulls spin as she casts, then explode darkly - only then the damage"
  it("her curse: three tiers of skulls spin round every enemy until her hit, then burst into dark smoke", () => {
    const f = withSet();
    f.fx.mon.skullRings([SLOT, { ...SLOT, gx: 800 }], 1000);
    expect(f.drawn.filter((d) => d.key === paintedKey("wch_skull")).length).toBe(2 * MON_RING_TIERS * MON_RING_SKULLS);
    const spins = f.tweens.filter((t) => "onUpdate" in t && t.duration === 1000);
    expect(spins, "one spin a target, as long as asked").toHaveLength(2);
    expect(f.drawn.some((d) => d.key === paintedKey("imp_smoke")), "no blast before the hit").toBe(false);
    (spins[0] as { onComplete: () => void }).onComplete();
    expect(f.drawn.filter((d) => d.key === paintedKey("imp_smoke")).length, "the blast at the hit").toBeGreaterThan(1);
  });
});

// the banshee (2026-10-08, the developer: "a scream, ghostly waves, veils - painted, not shapes")
describe("the banshee", () => {
  it("her scream, her keening and her death veil each fly their own way", () => {
    expect(FLIGHT_LOOK["banshee.soul-shriek"]).toBe("shriek");
    expect(FLIGHT_LOOK["banshee.keening-wave"]).toBe("keen");
    expect(FLIGHT_LOOK["banshee.death-veil"]).toBe("veil");
  });

  it("her blow lands as her own spectral burst and wisps of ghost mist - not the monsters' dark burst", () => {
    const f = withSet();
    f.fx.mon.hit(SLOT, "wail", "m");
    expect(keys(f)).toContain(paintedKey("bsh_hit"));
    expect(keys(f)).not.toContain(paintedKey("mon_hit"));
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("bsh_wisp"))).toBe(true);
  });

  it("her scream: BSH_WAVES painted waves from her mouth, never tinted, the blow at the flight's end", () => {
    const f = withSet();
    let arrived = false;
    f.fx.mon.shriek({ x: 0, y: 0, k: 1, depth: 0 }, { x: 300, y: 200, k: 1, depth: 0 }, 420, () => { arrived = true; });
    const waves = f.drawn.filter((d) => d.key === paintedKey("bsh_wave"));
    expect(waves).toHaveLength(BSH_WAVES);
    for (const w of waves) expect(w.tint).toBeUndefined();
    expect(f.delays).toContain(420);
    expect(arrived, "the blow waits for the flight").toBe(false);
  });

  it("her keening: a band of mist and a veil to every enemy; her death veil and her wailing face on its one victim", () => {
    const f = withSet();
    f.fx.mon.keen({ x: 0, y: 0, k: 1, depth: 0 }, [SLOT, { ...SLOT, x: 800 }], 500, () => {});
    expect(f.drawn.filter((d) => d.key === paintedKey("bsh_mist"))).toHaveLength(2);
    expect(f.drawn.filter((d) => d.key === paintedKey("bsh_veil"))).toHaveLength(2);
    const g = withSet();
    g.fx.mon.deathVeil(SLOT, 500, () => {});
    expect(g.drawn.filter((d) => d.key === paintedKey("bsh_veil"))).toHaveLength(1);
    expect(g.delays, "the blow at 500 ms, the face opening at BSH_FACE_AT of the fall").toEqual(expect.arrayContaining([500, 500 * BSH_FACE_AT]));
  });
});

// the bone golem (2026-10-08, the developer: "heavy bone blows, a defense buff as a bone aura or a carapace, a
// charged blow with its charging and a massive landing - generated assets, not drawn shapes")
describe("the bone golem", () => {
  it("his blow lands as his own burst of bone and earth, splinters and dust - not the monsters' dark burst", () => {
    const f = withSet();
    f.fx.mon.hit(SLOT, "golem", "m");
    expect(keys(f)).toContain(paintedKey("bgl_hit"));
    expect(keys(f)).not.toContain(paintedKey("mon_hit"));
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("mon_bones"))).toBe(true);
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("bgl_dust"))).toBe(true);
    expect(keys(f), "only his slam cracks the ground").not.toContain(paintedKey("bgl_quake"));
  });

  it("his slam (size l) cracks the ground open in a crater under the one it falls on, a ring of dust round it", () => {
    const f = withSet();
    f.fx.mon.hit(SLOT, "golem", "l");
    const crater = f.drawn.find((d) => d.key === paintedKey("bgl_quake"))!;
    expect(crater, "the crater").toBeDefined();
    expect(crater.y, "on the floor, under the target").toBe(SLOT.footY);
    expect(f.drawn.filter((d) => d.key === paintedKey("bgl_dust") && d.type !== "particles").length).toBeGreaterThan(4);
  });

  it("his slam gathers the earth in a painted vortex behind him, untinted, until he leaps", () => {
    expect(GOLEM_GATHER["bonegolem.grave-quake"]).toBe(13 / 56);
    expect(Object.keys(GOLEM_GATHER)).toEqual(["bonegolem.grave-quake"]);
    const f = withSet();
    f.fx.mon.gather(SLOT, 400);
    const v = f.drawn.filter((d) => d.key === paintedKey("bgl_charge"));
    expect(v).toHaveLength(1);
    expect(v[0]!.tint).toBeUndefined();
    expect(v[0]!.depth, "behind his body").toBeLessThan(SLOT.depth);
  });

  // 2026-10-11, the developer: "the things like halved coffee beans away or redone" - ribs instead of bgl_plate
  it("his ward: GOLEM_WARD_PLATES ribs close round each fighter, with the buff system's own symbol", () => {
    const f = withSet();
    f.fx.mon.ward(SLOT);
    expect(f.drawn.filter((d) => d.key === paintedKey("bgl_rib"))).toHaveLength(GOLEM_WARD_PLATES);
    expect(f.drawn.filter((d) => d.key === paintedKey("bgl_plate")), "no bean-like plate").toHaveLength(0);
    expect(BUFF_SYMBOLS.bonegolem).toEqual(["fx_sym_boneshield"]);
    expect(BATTLE_CRIES.has("bonegolem.ossuary-ward"), "a cry: its symbols and arrows, no cast circle").toBe(true);
    expect(WARD_GIVERS.has("bonegolem")).toBe(true);
  });

  it("a DEF buff FROM HIM closes the shell, once per fighter; a buff from anyone else does not", () => {
    const ward: string[] = [], buffs: string[] = [];
    const char = { bonegolem: "bonegolem", hanca: "hanca" } as Record<string, string>;
    const self = {
      _spellOn: true,
      _fx: { pace: 1, buff: (_s: unknown, stat: string) => buffs.push(stat), mon: { ward: () => ward.push("shell") } },
      _slot: () => SLOT,
      sprites: new Map(Object.keys(char).map((id) => [id, { getData: (k: string) => (k === "char" ? char[id] : null) }])),
      _symbolsFrom: Scene.prototype._symbolsFrom, _symbolCountFrom: Scene.prototype._symbolCountFrom, _wardFrom: Scene.prototype._wardFrom,
    };
    Scene.prototype.spellEffects.call(self, [
      { kind: "buff", id: "a1", stat: "def", from: "bonegolem" },
      { kind: "buff", id: "a1", stat: "spd", from: "bonegolem" },
      { kind: "buff", id: "a2", stat: "def", from: "bonegolem" },
      { kind: "buff", id: "a3", stat: "atk", from: "hanca" },
    ], 1);
    expect(buffs).toEqual(["def", "spd", "def", "atk"]);
    expect(ward, "one shell for a1's two buffs, one for a2").toEqual(["shell", "shell"]);
  });
});

// the bone golem's leap (2026-10-09, the developer: "render the jump pinned to the ground, its height in code")
describe("the bone golem's leap, its height added in the scene", () => {
  it("the table is his spell3's own: as many source frames as the render config's range", () => {
    // ORIGIN: the table's length comes from the take it was measured on - a range edited in the config and
    // not re-measured fails here
    const cfg = JSON.parse(readFileSync(resolve(__dirname, "../../../../tools/blender/configs/bonegolem.json"), "utf8")) as
      { jobs: { out: string; frame_start: number; frame_end: number }[] };
    const job = cfg.jobs.find((j) => j.out === "spell3")!;
    const t = LEAP_LIFT["bonegolem:spell3"]!;
    expect(t.frames).toBe(job.frame_end - job.frame_start + 1);
    // one value every LEAP_STEP source frames, the first frame and the last both among them
    expect((t.frames - 1) % LEAP_STEP).toBe(0);
    expect(t.lift).toHaveLength((t.frames - 1) / LEAP_STEP + 1);
    expect(Object.keys(LEAP_LIFT)).toEqual(["bonegolem:spell3"]);
  });

  it("on the floor at both ends, up to 1.3 of his height in the air, pressed down where his fists hit the ground", () => {
    expect(leapLift("bonegolem", "spell3", 0)).toBe(0);
    expect(Math.abs(leapLift("bonegolem", "spell3", 1))).toBeLessThan(0.01);
    const peak = Math.max(...Array.from({ length: 101 }, (_, i) => leapLift("bonegolem", "spell3", i / 100)));
    expect(peak).toBeGreaterThan(1.3);
    expect(leapLift("bonegolem", "spell3", 0.39)).toBeGreaterThan(1.25);
    // his slam (f39 of 56): the pinned render had lifted him by his fists
    expect(leapLift("bonegolem", "spell3", 39 / 56)).toBeLessThan(-0.1);
    // his feet leave the floor at f13 (GOLEM_LEAP_AT): still on it just before, well up a few frames after
    expect(leapLift("bonegolem", "spell3", 11 / 56)).toBeLessThan(0.05);
    expect(leapLift("bonegolem", "spell3", 17 / 56)).toBeGreaterThan(0.5);
    // nobody else's take, and none of his other takes
    expect(leapLift("bonegolem", "spell1", 0.39)).toBe(0);
    expect(leapLift("gargoyle", "spell3", 0.39)).toBe(0);
  });

  function leaping(progress: number, playing = true) {
    const sprite = {
      y: 0, restY: 500, displayHeight: 300,
      anims: { isPlaying: playing, currentAnim: { key: "K" }, getProgress: () => progress },
      getData: (k: string) => (k === "char" ? "bonegolem" : k === "view" ? "front" : null),
    };
    const self = {
      sprites: new Map([["e0", sprite]]),
      _leaps: new Map([["e0", { key: "K", art: "bonegolem", anim: "spell3" }]]),
      _leapAt: Scene.prototype._leapAt,
    };
    Scene.prototype._syncLeaps.call(self);
    return { sprite, self };
  }

  it("lifts the sprite over its rest line by his body height times the table", () => {
    const bodyH = 300 * charFracOf("bonegolem", "front");
    const { sprite } = leaping(0.39);
    expect(sprite.y).toBeCloseTo(500 - leapLift("bonegolem", "spell3", 0.39) * bodyH, 6);
    expect(500 - sprite.y, "about 1.3 body heights up").toBeGreaterThan(bodyH * 1.25);
  });

  // 2026-10-11: the walk-up writes his position from Battle.svelte every frame AFTER the scene's update, and wrote
  // the height straight off - recorded on auto, his y never left his rest line through his whole slam
  it("keeps his height when the walk-up moves him (updateOverridePosition)", () => {
    const { sprite, self } = leaping(0.39);
    const moved = Object.assign(sprite, { setPosition(x: number, y: number) { sprite.y = y; return sprite; }, setScale() { return sprite; }, setDepth() { return sprite; } });
    Scene.prototype.updateOverridePosition.call(self, "e0", 40, 620, 1);
    const bodyH = 300 * charFracOf("bonegolem", "front");
    expect(moved.restY).toBe(620);
    expect(moved.y).toBeCloseTo(620 - leapLift("bonegolem", "spell3", 0.39) * bodyH, 6);
  });

  it("puts him back on his rest line, and forgets the leap, once the take is over", () => {
    const { sprite, self } = leaping(0.39, false);
    expect(sprite.y).toBe(500);
    expect(self._leaps.size).toBe(0);
  });

  it("his shadow stays on the floor under him in the air, smaller", () => {
    const { sprite } = leaping(0.39);
    const up = placeShadow({ x: 0, y: sprite.y, restY: sprite.restY, scaleX: 1, alpha: 1, visible: true }, 100);
    const down = placeShadow({ x: 0, y: 500, restY: 500, scaleX: 1, alpha: 1, visible: true }, 100);
    expect(up.y).toBe(500);
    expect(up.w).toBeLessThan(down.w);
  });

  it("only his spell3 is lifted: the swing registers it, any other take does not", () => {
    const registered = (anim: string) => {
      const key = sheetKey("bonegolem", anim as AnimName, "front");
      const sprite = {
        getData: (k: string) => (k === "char" ? "bonegolem" : k === "view" ? "front" : null),
        play() {}, setFlipX() { return this; }, once() {}, anims: { timeScale: 1, chain() {} }, visible: true,
      };
      const self = {
        sprites: new Map([["e0", sprite]]), _pendingAuraHits: [] as string[], _auraCue() {},
        ready: new Set([key]), _ensureMask() {}, _leaps: new Map(),
      };
      Scene.prototype.playSwing.call(self, "e0", anim, 1);
      return [...self._leaps.keys()];
    };
    expect(registered("spell3")).toEqual(["e0"]);
    expect(registered("spell1")).toEqual([]);
  });
});

describe("the death knight's drain", () => {
  it("lines out to every enemy, spirals when they arrive, lines home, and he glows healed - at the battle's pace", () => {
    const f = withSet();
    const beams: { growMs: number }[] = [];
    f.fx.el.beam = ((_a: unknown, _b: unknown, _e: unknown, o: { growMs: number }) => { beams.push(o); return { stop() {} }; }) as never;
    f.fx.pace = 2;
    f.fx.mon.drain({ ...SLOT, x: 900 }, [SLOT, { ...SLOT, x: 400 }], 440, 180, 120);
    expect(beams.map((b) => b.growMs), "out, reaching them at 440 ms paced (880 at 1x)").toEqual([880, 880]);
    expect(f.delays, "spirals at the arrival, home after them, the glow last").toEqual([440, 620, 440, 620, 740]);
  });
});

// the night list: "nothing may run into the next turn more than today"
describe("nothing runs on past its take more than before", () => {
  const take = 1304;
  it("the knight's drain is over no later than the old stream of souls was (his hit at f41, 520 ms of souls)", () => {
    const hit = impactFracs("deathknight", "spell3", 1)![0]! * take;
    expect(hit + DRAIN_HOLD_MS + DRAIN_BACK_MS + DRAIN_GLOW_MS).toBeLessThanOrEqual((take * 41) / 60 + 520);
  });
  it("Memfis 2's wave is gone inside his take", () => {
    expect(take * AIR_SWEEP.to + AIR_SWEEP_TAIL_MS).toBeLessThanOrEqual(take);
  });
});

describe("the monsters hit on their frames", () => {
  it("the knight, the gravedigger, the witch, the skeleton and the zombie, from the frame grids", () => {
    expect(impactFracs("deathknight", "spell1", 1)).toEqual([32 / 60]);
    expect(impactFracs("deathknight", "spell2", 1)).toEqual([27 / 60]);
    expect(impactFracs("gravedigger", "spell3", 1)).toEqual([25 / 60]); // 2026-10-11: the slam reaching the ground
    expect(impactFracs("witch", "spell2", 1)).toEqual([32 / 60]);
    expect(impactFracs("skeleton", "spell3", 1)).toEqual([22 / 60]);
    expect(impactFracs("zombie", "spell1", 1)).toEqual([20 / 60]);
    expect(impactFracs("banshee", "spell2", 1)).toEqual([23 / 60]);
    expect(impactFracs("banshee", "spell3", 1)).toEqual([22 / 60]);
    // the bone golem's sheets hold 56 frames (his frame's width - repack_sheets.py FRAME_TARGET_OVERRIDES)
    expect(impactFracs("bonegolem", "spell1", 1)).toEqual([28 / 56]);
    expect(impactFracs("bonegolem", "spell3", 1)).toEqual([39 / 56]);
  });
});

describe("the lich (2026-10-09)", () => {
  const SLOT2 = { ...SLOT, x: SLOT.x + 300, gx: SLOT.gx + 300 };
  it("his bolt flies its own way, his spell 2 is the bone hands; his raising is a raising, no cast circle", () => {
    expect(FLIGHT_LOOK["lich.soul-bolt"]).toBe("soulbolt");
    expect(FLIGHT_LOOK["lich.plague-nova"]).toBe("hands");
    expect(RAISE_SKILLS.has("lich.raise-the-fallen")).toBe(true);
    expect(MONSTER_FX["lich.soul-bolt"]?.kit).toBe("lich");
    expect(MONSTER_FX["lich.plague-nova"]?.kit).toBe("lich");
  });

  it("his blow lands as his own soul fire with souls torn out of it - not the monsters' dark burst", () => {
    const f = withSet();
    f.fx.mon.hit(SLOT, "lich", "m");
    expect(keys(f)).toContain(paintedKey("lch_hit"));
    expect(keys(f)).not.toContain(paintedKey("mon_hit"));
    expect(f.drawn.some((d) => d.type === "particles" && d.key === paintedKey("lch_soul"))).toBe(true);
  });

  it("his bolt: one painted bolt, never tinted, aimed where it flies", () => {
    const f = withSet();
    f.fx.mon.soulBolt({ x: 0, y: 0, k: 1, depth: 1 }, { x: 100, y: 100, k: 1, depth: 1 }, 300, () => {});
    const bolt = f.drawn.filter((d) => d.key === paintedKey("lch_bolt"));
    expect(bolt).toHaveLength(1);
    expect(bolt[0]!.tint).toBeUndefined();
    expect(bolt[0]!.rot).toBeCloseTo(Math.PI / 4);
  });

  // 2026-10-11, the developer: "at the end of the swing 2-3 grey bone hands grow out of the ground by the target,
  // hug it, and then the damage"
  it("his bone hands: 2-3 a target rise from its floor, and the blow lands as they hold it - not before", () => {
    const f = withSet();
    let landed = false;
    f.fx.mon.boneHands([SLOT, SLOT2], LICH_HANDS_MS, () => { landed = true; });
    const hands = f.drawn.filter((d) => d.key === paintedKey("lch_hand"));
    expect(hands.length).toBeGreaterThanOrEqual(4);
    expect(hands.length).toBeLessThanOrEqual(6);
    for (const h of hands) expect([SLOT.footY, SLOT2.footY].some((y) => Math.abs(h.y - y) < SLOT.bodyH * 0.2), "on the floor").toBe(true);
    expect(landed, "not at once").toBe(false);
    expect(f.delays, "the blow waits for the hug").toContain(LICH_HANDS_MS);
    expect(landDelayOf("lich", "lich.plague-nova")).toBe(LICH_HANDS_MS);
    // inside his take (1304 ms, his shot at f33 of 60): the blow lands before the take ends
    expect((33 / 60) * 1304 + LICH_HANDS_MS).toBeLessThan(1304);
  });

  it("his raising: the sigil opens on the floor under him; each one raised rises in a column of souls standing on its floor", () => {
    const f = withSet();
    f.fx.mon.raiseSigil(SLOT, 1000);
    const sigil = f.drawn.find((d) => d.key === paintedKey("lch_sigil"))!;
    expect(sigil.y).toBe(SLOT.footY);
    const g = withSet();
    g.fx.mon.revive(SLOT2);
    // 2026-10-11: a black column where it lies, growing, streaming and falling; the raised one shows after it
    const col = g.drawn.find((d) => d.key === paintedKey("lch_column"))!;
    expect(col, "the black column").toBeDefined();
    expect(col.x).toBe(SLOT2.gx);
    expect(g.delays, "the glow and the souls once it has fallen").toContain(LICH_RISE_MS);
    expect(g.drawn.some((d) => d.key === paintedKey("lch_sigil") && d.y === SLOT2.footY)).toBe(true);
    // "the pool smaller"
    expect(LICH_SIGIL_PX).toBeLessThan(2.1);
  });

  it("a revive in the log is a revive on the screen, on the one raised, by its raiser", () => {
    expect(fxItemsFor([{ type: "unit-revived", unitId: "enemy-0", sourceId: "enemy-5" }])).toEqual([{ kind: "revive", id: "enemy-0", from: "enemy-5" }]);
  });
});
