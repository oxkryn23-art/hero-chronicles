/**
 * Every fighter's shadow on the ground (2026-10-08): the developer's "a classic black shadow on the ground (soft,
 * half transparent) under every unit - under the feet at every size, for the bosses, in both views, and while
 * moving (approach, return, death)". groundShadow.ts's measure and placement, and BattleSpriteScene.js keeping
 * one under every figure it draws.
 */
import { describe, it, expect, beforeAll } from "vitest";
import packedManifest from "../../../public/sprites/packed/manifest.json";
import {
  shadowFootprint, shadowWidthPx, placeShadow, SHADOW_ALPHA, SHADOW_FLAT, SHADOW_DEPTH,
  layDown, applyLaid, castVector, castOf, lightOnCanvas, coverBox, CONTACT_K, GROUND_FLAT, HORIZON_Y, CAST_TUNE,
} from "./groundShadow";
import { OFFICIAL_BACKDROPS, lightFor } from "../battleBackdrop";
import index from "../../../public/bg/official/index.json";
import { sheetKey, defaultViewFor } from "../heroAnims";

// Phaser's module load asks a canvas for a 2d context, which jsdom has not got (see BattleSpriteScene.test.ts).
if (typeof HTMLCanvasElement !== "undefined" && !(HTMLCanvasElement.prototype as unknown as { __phaserProbeStub?: boolean }).__phaserProbeStub) {
  const fakeCtx = { fillStyle: "", globalCompositeOperation: "source-over", fillRect() {}, drawImage() {}, putImageData() {},
    getImageData() { return { data: new Uint8ClampedArray([10, 20, 30, 127]) }; } };
  const orig = HTMLCanvasElement.prototype.getContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HTMLCanvasElement.prototype as any).getContext = function (type: string, opts?: unknown) {
    if (type === "2d") return fakeCtx;
    return orig.call(this, type as never, opts as never);
  };
  (HTMLCanvasElement.prototype as unknown as { __phaserProbeStub: boolean }).__phaserProbeStub = true;
}

const IDLE_SHEETS = Object.keys(packedManifest).filter((k) => k.endsWith("_idle"));

describe("a fighter's shadow - its size and where it lies", () => {
  it("every idle sheet the game packs has a shadow, 0.42 to 0.62 of its figure's height wide", () => {
    expect(IDLE_SHEETS.length).toBeGreaterThanOrEqual(20);
    for (const k of IDLE_SHEETS) {
      const w = shadowFootprint(k);
      const box = (packedManifest as Record<string, { auraShapeBox?: number[] }>)[k]!.auraShapeBox!;
      expect(w, k).not.toBeNull();
      expect(w! / box[3]!, `${k}: wide as its figure is broad`).toBeGreaterThanOrEqual(0.42);
      expect(w! / box[3]!, k).toBeLessThanOrEqual(0.62);
    }
  });

  it("a broad figure's is broader than a slim one's - measured from its own silhouette, not one size for all", () => {
    const of = (k: string) => shadowFootprint(k)! / (packedManifest as unknown as Record<string, { auraShapeBox: number[] }>)[k]!.auraShapeBox[3]!;
    expect(of("gargoyle_front_idle"), "the gargoyle's wings").toBeGreaterThan(of("dagerna_front_idle") + 0.1);
    expect(shadowWidthPx([0, 0, 100, 300], 400)).toBeLessThan(shadowWidthPx([0, 0, 200, 300], 400));
  });

  it("lies at the sprite's feet: its x, its rest line - a leap lifts the figure off it, not it with the figure", () => {
    const standing = placeShadow({ x: 300, y: 500, restY: 500, scaleX: 1, alpha: 1, visible: true }, 120);
    expect([standing.x, standing.y, standing.w, standing.h]).toEqual([300, 500, 120, 120 * SHADOW_FLAT]);
    expect(standing.alpha).toBeCloseTo(SHADOW_ALPHA);
    const lifted = placeShadow({ x: 300, y: 496, restY: 500, scaleX: 1, alpha: 1, visible: true }, 120);
    expect(lifted.y, "still on the ground").toBe(500);
    expect(lifted.w, "a little smaller off the ground").toBeLessThan(standing.w);
    expect(lifted.alpha, "and fainter").toBeLessThan(standing.alpha);
  });

  it("is a boss's size for a boss, fades with a death and hides with its figure", () => {
    const boss = placeShadow({ x: 0, y: 0, restY: 0, scaleX: 1.5, alpha: 1, visible: true }, 120);
    expect(boss.w).toBeCloseTo(180);
    expect(placeShadow({ x: 0, y: 0, restY: 0, scaleX: -1, alpha: 1, visible: true }, 120).w, "a mirrored sprite").toBeCloseTo(120);
    expect(placeShadow({ x: 0, y: 0, restY: 0, scaleX: 1, alpha: 0.5, visible: true }, 120).alpha).toBeCloseTo(SHADOW_ALPHA * 0.5);
    expect(placeShadow({ x: 0, y: 0, restY: 0, scaleX: 1, alpha: 0, visible: true }, 120).visible, "faded out").toBe(false);
    expect(placeShadow({ x: 0, y: 0, restY: 0, scaleX: 1, alpha: 1, visible: false }, 120).visible).toBe(false);
  });
});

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

function mockImage() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const img: any = { x: 0, y: 0, displayWidth: 0, displayHeight: 0, alpha: 1, visible: true, depth: 0, destroyed: false };
  img.setPosition = (x: number, y: number) => { img.x = x; img.y = y; return img; };
  img.setDisplaySize = (w: number, h: number) => { img.displayWidth = w; img.displayHeight = h; return img; };
  img.setAlpha = (a: number) => { img.alpha = a; return img; };
  img.setVisible = (v: boolean) => { img.visible = v; return img; };
  img.setDepth = (d: number) => { img.depth = d; return img; };
  img.destroy = () => { img.destroyed = true; };
  return img;
}

function mockSprite() {
  const data = new Map<string, unknown>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const s: any = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, flipX: false, originX: 0.5, originY: 1, alpha: 1, visible: true,
    texture: { key: "" }, frame: { name: 0 }, anims: { currentAnim: undefined, isPlaying: false }, tintFill: false, destroyed: false };
  s.setOrigin = (x: number, y: number) => { s.originX = x; s.originY = y; return s; };
  s.setFlipX = (f: boolean) => { s.flipX = f; return s; };
  s.setTintFill = () => { s.tintFill = true; return s; };
  s.setData = (k: string, v: unknown) => { data.set(k, v); return s; };
  s.getData = (k: string) => data.get(k);
  s.setPosition = (x: number, y: number) => { s.x = x; s.y = y; return s; };
  s.setScale = (k: number, ky?: number) => { s.scaleX = k; s.scaleY = ky ?? k; return s; };
  s.setDepth = () => s;
  s.setAlpha = (a: number) => { s.alpha = a; return s; };
  s.clearTint = () => s;
  s.setTint = () => s;
  s.setRotation = (r: number) => { s.rotation = r; return s; };
  s.setTexture = (k: string, f?: number | string) => { s.texture = { key: k }; if (f !== undefined) s.frame = { name: f }; return s; };
  s.play = () => s;
  s.destroy = () => { s.destroyed = true; };
  return s;
}

function mockContainer() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const c: any = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, alpha: 1, visible: true, depth: 0, destroyed: false };
  c.setPosition = (x: number, y: number) => { c.x = x; c.y = y; return c; };
  c.setRotation = (r: number) => { c.rotation = r; return c; };
  c.setScale = (x: number, y: number) => { c.scaleX = x; c.scaleY = y; return c; };
  c.setAlpha = (a: number) => { c.alpha = a; return c; };
  c.setVisible = (v: boolean) => { c.visible = v; return c; };
  c.setDepth = (d: number) => { c.depth = d; return c; };
  c.destroy = () => { c.destroyed = true; };
  return c;
}

function sceneWithStage() {
  const scene = new Scene();
  const images: ReturnType<typeof mockImage>[] = [];
  const containers: ReturnType<typeof mockContainer>[] = [];
  const sprites: ReturnType<typeof mockSprite>[] = [];
  scene.add = {
    sprite: () => { const sp = mockSprite(); sprites.push(sp); return sp; },
    image: () => { const i = mockImage(); images.push(i); return i; },
    container: () => { const c = mockContainer(); containers.push(c); return c; },
  };
  scene.scale = { width: 1920, height: 1080 };
  scene.textures = { exists: (k: string) => k === "ground_shadow" };
  scene._noRampReported = new Set(); // create()'s, which a scene Phaser never booted has not run
  return { scene, images, containers, sprites };
}

function unit(id: string, char: string, side: "ally" | "enemy", x: number, y: number, scale = 1) {
  const view = defaultViewFor(char, side);
  const key = sheetKey(char, "idle", view);
  return { id, char, view, side, key, x, y, scale, feetOf: 0.97, originX: 0.5, dead: false, frames: 1, frameRate: 1 };
}

describe("BattleSpriteScene keeps a shadow under every figure it draws", () => {
  it("a figure syncUnits draws gets its shadow below every fighter, put at its feet on the next frame", () => {
    const { scene, images } = sceneWithStage();
    const hero = unit("ally-0", "mesna", "ally", 400, 620), mon = unit("enemy-0", "skeleton", "enemy", 900, 300);
    for (const u of [hero, mon]) scene.ready.add(u.key);
    scene.syncUnits([hero, mon]);
    expect([...scene.shadows.keys()].sort()).toEqual(["ally-0", "enemy-0"]);
    scene.update();
    const sh = scene.shadows.get("ally-0").img;
    expect([sh.x, sh.y], "the hero's feet").toEqual([400, 620]);
    expect(sh.depth, "under every fighter and every effect (over the silhouette a light casts)").toBe(SHADOW_DEPTH + 1);
    expect(sh.displayWidth).toBeCloseTo(shadowFootprint(hero.key)!);
    expect(images).toHaveLength(2);
  });

  it("follows a figure that moves (an approach's fast path), stays down while it is lifted, and goes when it goes", () => {
    const { scene, images } = sceneWithStage();
    const mon = unit("enemy-0", "zombie", "enemy", 900, 300);
    scene.ready.add(mon.key);
    scene.syncUnits([mon]);
    scene.updateOverridePosition("enemy-0", 700, 420, 1.2);
    scene.update();
    const sh = scene.shadows.get("enemy-0").img;
    expect([sh.x, sh.y]).toEqual([700, 420]);
    expect(sh.displayWidth, "at the approach's own scale").toBeCloseTo(shadowFootprint(mon.key)! * 1.2);
    scene.sprites.get("enemy-0").y = 416; // a take that leaves the floor: the figure drawn 4 px up
    scene.update();
    expect(scene.sprites.get("enemy-0").y, "the figure up").toBe(416);
    expect(sh.y, "its shadow on the ground still").toBe(420);
    scene.sprites.get("enemy-0").alpha = 0.25; // a death's fade
    scene.update();
    expect(sh.alpha).toBeLessThan(SHADOW_ALPHA * 0.3);
    scene.syncUnits([]);
    expect(scene.shadows.size).toBe(0);
    expect(images[0]!.destroyed, "its picture freed with the figure").toBe(true);
  });

  it("a boss's shadow is the boss's size", () => {
    const { scene } = sceneWithStage();
    const a = unit("enemy-0", "deathknight", "enemy", 500, 300, 1), b = unit("enemy-1", "deathknight", "enemy", 800, 300, 1.6);
    scene.ready.add(a.key);
    scene.syncUnits([a, b]);
    scene.update();
    expect(scene.shadows.get("enemy-1").img.displayWidth / scene.shadows.get("enemy-0").img.displayWidth).toBeCloseTo(1.6);
  });
});

// ---- round 2: the figure's own silhouette, cast away from the map's light ----------------------------------------

describe("a shadow cast by the map's light - the figure laid on the ground", () => {
  const A = (v: { x: number; y: number }, rot: number, p: { x: number; y: number }) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const q = { x: c * p.x - s * p.y, y: s * p.x + c * p.y }; // the sprite's own rotation first
    return { x: q.x - v.x * q.y, y: -v.y * q.y };
  };

  it("layDown is exactly the lay-on-the-ground affine, split into what Phaser can draw - any cast, any corpse's turn", () => {
    for (const v of [{ x: 0.3, y: 0.25 }, { x: -0.6, y: 0.4 }, { x: 0, y: 0.5 }, { x: 0.9, y: -0.2 }, { x: -0.1, y: 0.05 }]) {
      for (const rot of [0, 0.4, -1.2, (82 * Math.PI) / 180]) {
        const laid = layDown(v, rot);
        for (const p of [{ x: 0, y: -300 }, { x: 80, y: 0 }, { x: -40, y: -120 }]) {
          const got = applyLaid(laid, p), want = A(v, rot, p);
          expect(got.x, JSON.stringify({ v, rot, p })).toBeCloseTo(want.x, 6);
          expect(got.y).toBeCloseTo(want.y, 6);
        }
      }
    }
  });

  it("keeps the feet where they stand and as wide as they are, and puts the top of the figure at the cast", () => {
    const laid = layDown({ x: 0.4, y: 0.3 });
    expect(applyLaid(laid, { x: 0, y: 0 }).x).toBeCloseTo(0);
    const foot = applyLaid(laid, { x: 50, y: 0 });
    expect(foot.x).toBeCloseTo(50, 6);
    expect(foot.y).toBeCloseTo(0, 6);
    const top = applyLaid(laid, { x: 0, y: -300 });
    expect(top.x).toBeCloseTo(120, 6);
    expect(top.y).toBeCloseTo(90, 6);
  });

  it("points away from the light, squashed where it runs up or down the screen", () => {
    const v = castVector({ x: 800, y: 900 }, { x: 400, y: 100 }, 1);
    expect(v.x, "light up-left: the shadow goes right").toBeGreaterThan(0);
    expect(v.y, "and down the screen").toBeGreaterThan(0);
    const n = Math.hypot(400, 800);
    expect(v.x).toBeCloseTo(400 / n);
    expect(v.y).toBeCloseTo((800 / n) * GROUND_FLAT);
    expect(castVector({ x: 300, y: 900 }, { x: 900, y: 100 }, 1).x, "light up-right: it goes left").toBeLessThan(0);
  });

  it("a light low over the horizon casts longer and fainter than one high in the sky; `length` stretches it", () => {
    const high = castOf(0.8), low = castOf(0.1);
    expect(low.reach).toBeGreaterThan(high.reach * 1.5);
    expect(low.alpha).toBeLessThan(high.alpha);
    expect(castOf(0.8, 2).reach).toBeCloseTo(high.reach * 2);
    expect(castOf(0.8, 2).alpha, "a longer shadow is fainter").toBeLessThan(high.alpha);
  });

  it("is drawn at the picked strength - longer and darker than the light-height curve alone (round 3)", () => {
    const plain = castOf(0.8, 1, { reach: 1, dark: 1 }), game = castOf(0.8);
    expect(CAST_TUNE.reach, "longer").toBeGreaterThan(1);
    expect(CAST_TUNE.dark, "darker").toBeGreaterThan(1);
    expect(game.reach).toBeCloseTo(plain.reach * CAST_TUNE.reach);
    expect(game.alpha).toBeCloseTo(Math.min(0.95, plain.alpha * CAST_TUNE.dark));
  });

  it("finds the light on the canvas wherever the picture is drawn, its elevation read from the picture", () => {
    // a 16:9 stage over a 7:3 picture drawn `cover`: the picture's sides spill out, its height fills the stage
    const box = coverBox(16 / 9, 3808 / 1632);
    expect(box.top).toBe(0);
    expect(box.height).toBe(1);
    expect(box.width).toBeCloseTo((3808 / 1632) / (16 / 9));
    expect(box.left).toBeCloseTo((1 - box.width) / 2);
    const l = lightOnCanvas({ x: 0.5, y: 0.1 }, box);
    expect(l.fx, "the picture's middle is the stage's").toBeCloseTo(0.5);
    expect(l.fy).toBeCloseTo(0.1);
    expect(l.elev).toBeCloseTo(1 - 0.1 / HORIZON_Y);
    expect(lightOnCanvas({ x: 0.5, y: 0.6 }, box).elev, "under the horizon: at it").toBe(0);
    expect(l.length).toBe(1);
  });

  it("reads each map's light from the index the mask tool writes - the hall has none, so its shadows stay straight", () => {
    const lit = (index as { url: string; light?: { x: number; y: number } }[]).filter((e) => e.light);
    expect(lit.length, "the three moonlit maps").toBe(3);
    for (const e of lit) {
      expect(lightFor(e.url), e.url).toEqual(e.light);
      expect(e.light!.x).toBeGreaterThan(0); expect(e.light!.x).toBeLessThan(1);
      expect(e.light!.y, "in the sky").toBeLessThan(HORIZON_Y);
    }
    const hall = OFFICIAL_BACKDROPS.find((b) => b.url.endsWith("/map_06.jpg"))!;
    expect(lightFor(hall.url)).toBeNull();
  });
});

describe("BattleSpriteScene casts every figure's silhouette under a light", () => {
  const LIGHT = { fx: 0.25, fy: 0.08, elev: 0.8, length: 1 };

  function lit() {
    const st = sceneWithStage();
    const hero = unit("ally-0", "mesna", "ally", 900, 950), mon = unit("enemy-0", "zombie", "enemy", 1200, 500);
    for (const u of [hero, mon]) st.scene.ready.add(u.key);
    st.scene.syncUnits([hero, mon]);
    st.scene.setShadowLight(LIGHT);
    st.scene.update();
    return { ...st, hero, mon };
  }

  it("each figure gets a black copy of its own sprite, under the contact shadow, below every fighter", () => {
    const { scene } = lit();
    for (const id of ["ally-0", "enemy-0"]) {
      const sh = scene.shadows.get(id), sp = scene.sprites.get(id);
      expect(sh.sil.tintFill, `${id}: black`).toBe(true);
      expect(sh.sil.texture.key, `${id}: its own sheet`).toBe(sp.texture.key);
      expect(sh.box.depth).toBe(SHADOW_DEPTH);
      expect(sh.img.depth, "the contact shadow over it").toBe(SHADOW_DEPTH + 1);
      expect([sh.box.x, sh.box.y], `${id}: at the feet`).toEqual([sp.x, sp.restY]);
    }
  });

  it("lays the figure down away from the light: the top of it lands where castVector says", () => {
    const { scene } = lit();
    const sh = scene.shadows.get("ally-0"), sp = scene.sprites.get("ally-0");
    const laid = { outer: sh.box.rotation, sx: sh.box.scaleX, sy: sh.box.scaleY, inner: sh.sil.rotation };
    const h = 300;
    const top = applyLaid(laid, { x: 0, y: -h });
    const want = castVector({ x: sp.x, y: sp.restY }, { x: LIGHT.fx * 1920, y: LIGHT.fy * 1080 }, castOf(LIGHT.elev).reach);
    expect(top.x).toBeCloseTo(want.x * h, 4);
    expect(top.y).toBeCloseTo(want.y * h, 4);
    expect(top.x, "the moon is up-left of him: his shadow falls right").toBeGreaterThan(0);
  });

  it("moves with the animation: a swing's sheet and frame are the silhouette's on the next frame", () => {
    const { scene } = lit();
    const sp = scene.sprites.get("ally-0"), sh = scene.shadows.get("ally-0");
    sp.texture = { key: "mesna_back_attack" };
    sp.frame = { name: 17 };
    sp.flipX = true;
    scene.update();
    expect([sh.sil.texture.key, sh.sil.frame.name, sh.sil.flipX]).toEqual(["mesna_back_attack", 17, true]);
  });

  // 2026-10-12, the developer: "the lich on f28/f35 is still above his shadow". The corpse is drawn down by its
  // drop (deadDrop.ts); the silhouette was laid down from the rest line with the frame as rendered, so its body
  // started where the scythe tip had been pinned - away from the body lying on the ground.
  it("a corpse's silhouette is moved down in its frame by the corpse's own drop: the shadow starts at the body", () => {
    const { scene } = lit();
    const sp = scene.sprites.get("enemy-0"), sh = scene.shadows.get("enemy-0");
    const fh = 323, drop = 90;
    sp.texture = { key: "lich_front_dead" };
    sp.frame = { name: 35, realHeight: fh };
    sp.setData("dead", true);
    sp.setData("deathOutcome", "animated");
    scene._syncCorpses = () => { sp.y = sp.restY + drop * Math.abs(sp.scaleY); }; // the table's drop, whatever it is
    scene.update();
    const laid = { outer: sh.box.rotation, sx: sh.box.scaleX, sy: sh.box.scaleY, inner: sh.sil.rotation };
    // the frame row the sprite draws ON the rest line (the body's lowest point) is the silhouette's origin
    const bodyRow = (sp.originY * fh) - drop;
    const silRowAtOrigin = sh.sil.originY * fh;
    expect(silRowAtOrigin).toBeCloseTo(bodyRow, 6);
    expect(applyLaid(laid, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    // a living figure, or a leap over the rest line, keeps the frame's own origin
    sp.setData("dead", false);
    scene.update();
    expect(sh.sil.originY).toBe(sp.originY);
  });

  it("the ellipse shrinks to the contact shadow under a light; without one the silhouette goes and the ellipse is whole again", () => {
    const { scene, hero } = lit();
    const sh = scene.shadows.get("ally-0");
    const full = shadowFootprint(hero.key)!;
    expect(sh.img.displayWidth).toBeCloseTo(full * CONTACT_K);
    scene.setShadowLight(null);
    scene.update();
    expect(sh.box.visible).toBe(false);
    expect(sh.img.displayWidth).toBeCloseTo(full);
  });

  it("a published scene's own shadow - Sprite Lab's opacity and size - is applied", () => {
    const { scene } = lit();
    const sh = scene.shadows.get("ally-0");
    const [w0, a0, c0] = [sh.img.displayWidth, sh.img.alpha, sh.box.alpha];
    scene.setShadowStyle({ opacity: 0.7, size: 1.5 }); // Sprite Lab's default is 0.35, 1
    scene.update();
    expect(sh.img.displayWidth).toBeCloseTo(w0 * 1.5);
    expect(sh.img.alpha).toBeCloseTo(Math.min(1, a0 * 2));
    expect(sh.box.alpha).toBeCloseTo(Math.min(1, c0 * 2));
  });

  it("nothing is left behind: a figure that goes takes its silhouette and its container with it", () => {
    const { scene, containers } = lit();
    const sils = [...scene.shadows.values()].map((s) => s.sil);
    scene.syncUnits([]);
    expect(scene.shadows.size).toBe(0);
    expect(containers.every((c) => c.destroyed)).toBe(true);
    expect(sils.every((s) => s.destroyed)).toBe(true);
  });
});
