/**
 * BattleSpriteScene.syncUnits() — headless test of the 2026-09-02 gate fix
 * (the same "Phaser Scene constructor touches nothing but plain fields"
 * premise as CombatHudScene.test.ts — read that file's own comment first;
 * this one repeats only what differs). `syncUnits()` reaches further into
 * a Scene's own machinery than CombatHudScene's hotzone clicks do (`this.
 * add.sprite(...)` for a brand-new unit, `this._queueIfNeeded()` -> `this.
 * load`/`this.textures` for a not-yet-ready sheet), but BOTH of those paths
 * are avoidable from the outside without touching the method itself:
 *   - pre-populate `this.ready` with every key used, so `_queueIfNeeded()`
 *     is never reached (the very first line of the per-unit loop skips a
 *     unit whose key isn't ready);
 *   - pre-populate `this.sprites` with a MOCK sprite object for every unit
 *     id used, so `this.add.sprite(...)` (the only OTHER call into real
 *     Phaser rendering machinery in this method) is never reached either.
 * Everything syncUnits() does after that touches only the mock sprite's own
 * methods/properties and this scene's own plain Map/Set fields — exactly
 * the surface this file exercises and asserts on.
 *
 * SCOPE: this is the bug found in the 2026-09-02 diagnosis ("Flena flips view
 * mid-swing on a far-left target") —
 * `sprite.setTexture(key)` used to run BEFORE `oneShotInFlight` was even
 * computed, so the protection that exists specifically to stop a mid-swing
 * sprite being reset ran too late to matter. These tests prove: (1) the
 * gate now genuinely blocks the texture change while a one-shot swing with
 * a DIFFERENT view is in flight; (2) a legitimate transition (no swing in
 * flight) is completely unaffected; (3) "DEAD ALWAYS WINS" still holds —
 * a dead unit's texture still gets forced regardless, since oneShotInFlight
 * is false by definition once a unit is dead; (4) setData("char"/"view")
 * still runs unconditionally (the developer's own explicit question this
 * round — decided NOT to gate it, see this file's own reasoning in
 * BattleSpriteScene.js right above those two lines); (5) a concurrent
 * resync() triggered by an UNRELATED unit dying still repositions every
 * surviving unit correctly (formation reflow), even while the fix is
 * actively protecting one unit's texture — and once that unit's own swing
 * later completes naturally, a further resync() correctly applies its own,
 * by-then-updated formation position.
 *
 * Real production values throughout, not placeholder strings: `sheetKey`/
 * `defaultViewFor` are heroAnims.ts's own exports, and the swing/idle keys
 * used are Flena's real "spell1"/"idle" sheets — the exact character and
 * exact "ally default ne vs. swing override nw" mismatch the diagnosis
 * found live via slotGeom()+planAttack()/dirTo() (tsx, see that
 * investigation's own commit) — not a synthetic stand-in.
 */
import { RAIN_PER_TARGET, AFTER_SPLASH, RAIN_TOTAL_MS, RAIN_UP_FRAC } from "./spellLooks";
import { rampFor, auraFor } from "./elementRamp";
import { swingDurationMs } from "./swingClip";
import { bowDrawAt } from "./bowDraw";
import { ELEMENTAL_VARIANTS } from "../../../../src/game/variants";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { useFakeClocks } from "../test/fakeClock";
import {
  sheetKey, defaultViewFor, originXOf, feetOf,
  auraShapeForSheet, auraShapeFit,
} from "../heroAnims";
import packedManifest from "../../../public/sprites/packed/manifest.json";

// Same Phaser-canvas-probe stub as CombatHudScene.test.ts — see that file's
// own long comment for exactly why this is needed (Phaser's own module-load
// side effect calls canvas.getContext('2d'), which jsdom returns null for).
if (
  typeof HTMLCanvasElement !== "undefined" &&
  !(HTMLCanvasElement.prototype as unknown as { __phaserProbeStub?: boolean }).__phaserProbeStub
) {
  const fakeCtx = {
    fillStyle: "",
    globalCompositeOperation: "source-over",
    fillRect() {},
    drawImage() {},
    putImageData() {},
    getImageData() {
      return { data: new Uint8ClampedArray([10, 20, 30, 127]) };
    },
  };
  const orig = HTMLCanvasElement.prototype.getContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HTMLCanvasElement.prototype as any).getContext = function (type: string, opts?: unknown) {
    if (type === "2d") return fakeCtx;
    return orig.call(this, type as never, opts as never);
  };
  (HTMLCanvasElement.prototype as unknown as { __phaserProbeStub: boolean }).__phaserProbeStub = true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let BattleSpriteSceneClass: any;
let swingDrawnAs: (sprite: unknown) => unknown;

beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  const mod = await import("./BattleSpriteScene.js");
  BattleSpriteSceneClass = mod.BattleSpriteScene;
  swingDrawnAs = mod.swingDrawnAs;
  // Phaser is one 7 MB bundle each worker parses again: ~0.5 s idle, and past
  // the default 10 s with the web and root suites running at once.
}, 30_000);

// A minimal stand-in for a Phaser.GameObjects.Sprite — only the surface
// syncUnits() actually touches. `setTexture` records every call (so a test
// can assert it was/wasn't invoked) AND updates `texture.key`, mirroring
// what the real call does — later assertions in the SAME test can then read
// `sprite.texture.key` and trust it reflects reality, not a stale mock.
//
// `isPlaying` lives on `sprite.anims` ITSELF (Phaser's own Animation STATE
// component), not inside `currentAnim` (the animation DEFINITION object) —
// a real Phaser API distinction, confirmed the hard way: the first version
// of this mock put it on `currentAnim` and both texture-gate tests failed
// (oneShotInFlight's own `spriteAnim?.isPlaying` read `undefined`, not the
// mock's `true`) until this was corrected. Matches
// `oneShotInFlight = ... && spriteAnim?.currentAnim?.repeat === 0 &&
// spriteAnim?.isPlaying` in BattleSpriteScene.js exactly.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeMockSprite(
  initialTextureKey: string,
  currentAnim: { key: string; repeat: number; duration?: number } | null,
  isPlaying = true,
) {
  const setTextureCalls: string[] = [];
  // play() used to be a no-op here; the stuck-swing tests below need to see
  // WHICH key it was forced back to, which is the whole recovery.
  const playCalls: string[] = [];
  const data = new Map<string, unknown>();
  // The dead-visual fallback's own three calls are recorded too (2026-09-02
  // round 3) — the missing-`dead`-sheet test below has to prove the corpse
  // still ENDS UP looking dead, not merely that setTexture was allowed to
  // run; alpha/tint/rotation are the only observable evidence of that.
  const visual: { alpha: number | null; tint: number | null; rotation: number | null } = {
    alpha: null, tint: null, rotation: null,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sprite: any = {
    texture: { key: initialTextureKey },
    anims: { currentAnim: currentAnim ? { ...currentAnim } : undefined, isPlaying: currentAnim ? isPlaying : false },
    setTexture(key: string) {
      setTextureCalls.push(key);
      sprite.texture = { key };
      return sprite;
    },
    setOrigin() {
      return sprite;
    },
    setData(k: string, v: unknown) {
      data.set(k, v);
      return sprite;
    },
    getData(k: string) {
      return data.get(k);
    },
    setPosition(x: number, y: number) {
      sprite.x = x;
      sprite.y = y;
    },
    setScale(s: number) {
      sprite.scale = s;
    },
    setDepth() {},
    setAlpha(a: number) {
      visual.alpha = a;
    },
    clearTint() {
      visual.tint = null;
    },
    setTint(t: number) {
      visual.tint = t;
    },
    setRotation(r: number) {
      visual.rotation = r;
    },
    play(key: string) {
      playCalls.push(key);
      return sprite;
    },
    destroy() {}, // syncUnits() prunes a sprite whose unit dropped out of the list — real, tested behavior below
    _setTextureCalls: setTextureCalls,
    _playCalls: playCalls,
    _visual: visual,
  };
  return sprite;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeScene(): any {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new BattleSpriteSceneClass();
}

const CHAR = "flena";
const ALLY_VIEW = defaultViewFor(CHAR, "ally"); // "ne" — the fixed, real default
const IDLE_KEY = sheetKey(CHAR, "idle", ALLY_VIEW);
const SWING_KEY_NW = sheetKey(CHAR, "spell1", "nw"); // a real, different-view swing key

describe("BattleSpriteScene.syncUnits() — the 2026-09-02 mid-swing texture gate", () => {
  it("does NOT call setTexture while a one-shot swing with a DIFFERENT view is genuinely in flight (repeat 0, isPlaying true)", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    const sprite = makeMockSprite(SWING_KEY_NW, { key: SWING_KEY_NW, repeat: 0 });
    scene.sprites.set("ally-0", sprite);

    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 10, y: 20, scale: 1, feetOf: 0.9,
          dead: false, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
      ],
      null,
    );

    expect(sprite._setTextureCalls).toEqual([]); // never called — this is the actual fix
    expect(sprite.texture.key).toBe(SWING_KEY_NW); // the swing's own texture survives untouched
  });

  it("DOES call setTexture for a genuine transition — no one-shot in flight (this test would also catch an over-broad gate)", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    // Sprite currently shows some OTHER, already-finished idle key — no
    // currentAnim at all (as if it just spawned), so oneShotInFlight is
    // unambiguously false and the normal path must still fire.
    const sprite = makeMockSprite("some_stale_key", null);
    scene.sprites.set("ally-0", sprite);

    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 10, y: 20, scale: 1, feetOf: 0.9,
          dead: false, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
      ],
      null,
    );

    expect(sprite._setTextureCalls).toEqual([IDLE_KEY]);
    expect(sprite.texture.key).toBe(IDLE_KEY);
  });

  it("DEAD (with NO death clip playing) STILL WINS — a dead unit's texture is forced even though it's technically not 'oneShotInFlight'; the round-3 !deathPlaying gate must not accidentally protect a corpse that has no clip of its own running", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    // A dead unit that (for whatever reason) still shows a swing-shaped
    // texture with repeat:0/isPlaying:true — even so, u.dead=true alone
    // must force the reset; oneShotInFlight's own `!u.dead &&` makes this
    // impossible to protect.
    //
    // Note this sprite never gets `deathPlaying` set, which is the whole
    // point: the 2026-09-02 round-3 gate yields ONLY to a genuinely
    // in-flight death clip, so the plain dead case below is unchanged by
    // it. The two adjacent tests at the bottom of this file cover the other
    // side (clip in flight -> protected) and the no-`dead`-sheet fallback.
    const sprite = makeMockSprite(SWING_KEY_NW, { key: SWING_KEY_NW, repeat: 0 });
    scene.sprites.set("ally-0", sprite);

    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 10, y: 20, scale: 1, feetOf: 0.9,
          dead: true, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
      ],
      null,
    );

    expect(sprite._setTextureCalls).toEqual([IDLE_KEY]);
  });

  it("setData('char'/'view') still run UNCONDITIONALLY during a protected swing — the developer's own explicit question this round; decided not to gate them (see BattleSpriteScene.js's own comment: both are per-unit CONSTANTS, every reader snapshots at its own call time, so a mid-swing write can never retroactively corrupt an already-in-flight chain-to-idle target)", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    const sprite = makeMockSprite(SWING_KEY_NW, { key: SWING_KEY_NW, repeat: 0 });
    scene.sprites.set("ally-0", sprite);

    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 10, y: 20, scale: 1, feetOf: 0.9,
          dead: false, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
      ],
      null,
    );

    expect(sprite._setTextureCalls).toEqual([]); // still protected, from the first test
    expect(sprite.getData("char")).toBe(CHAR);
    expect(sprite.getData("view")).toBe(ALLY_VIEW);
  });

  it("a concurrent resync() from an UNRELATED unit dying still repositions the swinging unit AND the survivor correctly — the fix protects TEXTURE only, never position/scale (those were always unconditional, unaffected by this reorder)", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    scene.ready.add(sheetKey(CHAR, "idle", defaultViewFor(CHAR, "enemy"))); // enemy-1's own idle key — must be ready too, or syncUnits() queues a real load

    const swinger = makeMockSprite(SWING_KEY_NW, { key: SWING_KEY_NW, repeat: 0 });
    const dying = makeMockSprite(IDLE_KEY, { key: IDLE_KEY, repeat: -1 });
    scene.sprites.set("ally-0", swinger);
    scene.sprites.set("enemy-1", dying);

    // "Before": enemy-1 alive, mid-formation. "After" (this call): enemy-1
    // has just died — simulating exactly what a concurrent kill during
    // ally-0's own swing looks like from spriteUnits' own point of view.
    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 15, y: 25, scale: 1, feetOf: 0.9,
          dead: false, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
        {
          id: "enemy-1", char: CHAR, view: defaultViewFor(CHAR, "enemy"), x: 60, y: 40, scale: 0.8, feetOf: 0.9,
          dead: true, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: sheetKey(CHAR, "idle", defaultViewFor(CHAR, "enemy")), side: "enemy",
        },
      ],
      null,
    );

    // The swing survives this resync (the fix), but its POSITION is still
    // live-updated exactly as before — formation math is untouched.
    expect(swinger._setTextureCalls).toEqual([]);
    expect(swinger.texture.key).toBe(SWING_KEY_NW);
    expect(swinger.x).toBe(15);
    expect(swinger.y).toBe(25);

    // Now simulate the OTHER surviving units reflowing into the gap the
    // death left (a real formation reposition — new x for the same unit),
    // WHILE ally-0's swing is STILL in flight (unchanged anim state).
    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 15, y: 25, scale: 1, feetOf: 0.9,
          dead: false, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
      ],
      null,
    );
    expect(swinger._setTextureCalls).toEqual([]); // still protected — the swing hasn't finished yet
    expect(swinger.x).toBe(15); // (no reposition asked for this unit this call — sanity)

    // Finally: the swing naturally completes (playSwing()'s own
    // chain(idleKey) fires — the sprite is now genuinely idling on its
    // real default key, matching `key` exactly, repeat !== 0). ONE more
    // resync(), this time with a real reposition for ally-0 too — must now
    // apply, proving nothing about this fix leaves a unit permanently
    // stuck once its own swing is genuinely done.
    swinger.anims.currentAnim = { key: IDLE_KEY, repeat: -1 };
    swinger.texture = { key: IDLE_KEY };
    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 33, y: 25, scale: 1, feetOf: 0.9,
          dead: false, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
      ],
      null,
    );
    expect(swinger.x).toBe(33); // formation reposition applies once the swing is really over
  });
});

describe("BattleSpriteScene.syncUnits() — the 2026-09-02 round-3 DEATH-clip texture gate", () => {
  // The hole 32b6ab1 left behind and 5b2b78f documented: the swing gate checks !oneShotInFlight, but oneShotInFlight
  // requires !u.dead, so for a DYING unit it was always false and the gate
  // was a no-op — playDeath()'s own in-flight `dead` clip could still be
  // reset to the unit's default-view idle sheet by any concurrent resync().
  const DEAD_KEY = sheetKey(CHAR, "dead", ALLY_VIEW); // flena really does have a `dead` sheet

  it("does NOT call setTexture while playDeath()'s own `dead` clip is genuinely in flight (u.dead + deathPlaying) — the actual round-3 fix", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    // Exactly the state playDeath()'s own go() leaves behind: showing the
    // `dead` sheet, deathPlaying true, deathOutcome "animated" (both set
    // together there, and only there).
    const sprite = makeMockSprite(DEAD_KEY, { key: DEAD_KEY, repeat: 0 });
    sprite.setData("deathPlaying", true);
    sprite.setData("deathOutcome", "animated");
    scene.sprites.set("ally-0", sprite);

    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 10, y: 20, scale: 1, feetOf: 0.9,
          dead: true, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
      ],
      null,
    );

    expect(sprite._setTextureCalls).toEqual([]); // the fix: never yanked back to idle
    expect(sprite.texture.key).toBe(DEAD_KEY); // the death clip's own texture survives
    // ...and the static dead-visual stays inhibited too, so the two never
    // fight over the same frame: deathOutcome is "animated", not "none".
    expect(sprite._visual.tint).toBeNull();
    expect(sprite._visual.rotation).toBeNull();
    // Position/scale are still live-updated — the gate protects TEXTURE only.
    expect(sprite.x).toBe(10);
    expect(sprite.y).toBe(20);
  });

  it("a character with NO `dead` sheet still falls back correctly — playDeath() resolves deathOutcome to 'none' without ever setting deathPlaying, so the texture is still forced AND the static dead-visual applies (the two mechanisms are complementary, not competing)", () => {
    // memfisprototype (the retired Memfis prototype) has no sheets at all, so
    // it ships no death take — specOf(char, "dead") is genuinely undefined
    // here, not a mocked one.
    const NO_DEAD_CHAR = "memfisprototype";
    const noDeadView = defaultViewFor(NO_DEAD_CHAR, "ally");
    const noDeadIdle = sheetKey(NO_DEAD_CHAR, "idle", noDeadView);

    const scene = makeScene();
    scene.ready.add(noDeadIdle);
    const sprite = makeMockSprite("some_stale_key", null);
    scene.sprites.set("ally-0", sprite);

    const unit = {
      id: "ally-0", char: NO_DEAD_CHAR, view: noDeadView, x: 10, y: 20, scale: 1, feetOf: 0.9,
      dead: true, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
      key: noDeadIdle, side: "ally",
    };

    // First resync: the unit has just died, but deathRequest's own (separate,
    // slightly later) effect hasn't called playDeath() yet — deathOutcome is
    // still undefined, so the static fallback is correctly withheld.
    scene.syncUnits([unit], null);
    expect(sprite._setTextureCalls).toEqual([noDeadIdle]); // not blocked — no clip is playing
    expect(sprite._visual.tint).toBeNull(); // race window: playDeath() hasn't spoken yet

    // Now the REAL playDeath() runs (no mock state hand-fed): with no `dead`
    // spec it takes its very first early return, setting deathOutcome:"none"
    // and — crucially for this fix — never setting deathPlaying.
    scene.playDeath("ally-0");
    expect(sprite.getData("deathOutcome")).toBe("none");
    expect(sprite.getData("deathPlaying")).toBeUndefined();

    // A later resync now applies the static dead-visual, and the texture gate
    // still doesn't block anything (deathPlaying is falsy) — the corpse ends
    // up looking dead exactly as it did before the round-3 gate existed.
    sprite.texture = { key: "some_stale_key" }; // force a real transition to observe
    scene.syncUnits([unit], null);
    expect(sprite._setTextureCalls).toEqual([noDeadIdle, noDeadIdle]);
    expect(sprite._visual.alpha).toBe(0.5);
    expect(sprite._visual.tint).toBe(0xa0a0a0);
    expect(sprite._visual.rotation).toBeCloseTo((82 * Math.PI) / 180, 5);
  });

  // ── round 4: the DEATH_FADE_MS tail ──────────────────────────────────────
  // ANIMATION_COMPLETE drops deathPlaying at the instant the fade tween
  // STARTS, not when it ends, so the ~400ms fade was still exposed to the
  // identical bug. The gate now reads `deathOutcome === "animated"` (set once
  // by playDeath()'s go(), never reset) instead of `deathPlaying`.
  it("does NOT call setTexture during the DEATH_FADE_MS fade-out tail either — deathPlaying is already false there, deathOutcome is still 'animated'", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    // Exactly the state playDeath()'s ANIMATION_COMPLETE handler leaves
    // behind: clip finished (deathPlaying false), Phaser holding the final
    // collapsed frame, the alpha tween now running.
    const sprite = makeMockSprite(DEAD_KEY, { key: DEAD_KEY, repeat: 0 }, false);
    sprite.setData("deathPlaying", false);
    sprite.setData("deathOutcome", "animated");
    scene.sprites.set("ally-0", sprite);

    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 10, y: 20, scale: 1, feetOf: 0.9,
          dead: true, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
      ],
      null,
    );

    expect(sprite._setTextureCalls).toEqual([]);
    expect(sprite.texture.key).toBe(DEAD_KEY); // the final collapsed frame survives the whole fade
    // The static dead-visual must STILL stay out of the way here — it is
    // gated on deathOutcome === "none", which this sprite is not.
    expect(sprite._visual.tint).toBeNull();
  });

  it("RECYCLING: a corpse's sprite is destroy()ed and dropped from this.sprites the moment its id leaves the render list, so a later unit reusing that id can never inherit its deathOutcome", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    const sprite = makeMockSprite(DEAD_KEY, { key: DEAD_KEY, repeat: 0 }, false);
    sprite.setData("deathOutcome", "animated"); // the flag that would block a live unit's texture
    let destroyed = 0;
    sprite.destroy = () => { destroyed++; };
    scene.sprites.set("enemy-0", sprite);

    // enemy-0 despawns (dead monsters are filtered out of spriteUnits) — the
    // prune at the end of syncUnits() must take its sprite with it.
    scene.syncUnits([], null);

    expect(destroyed).toBe(1);
    expect(scene.sprites.has("enemy-0")).toBe(false);
    // ...so the ONLY way enemy-0 can come back is through `this.add.sprite`,
    // which yields a sprite with no data at all. (Within one battle it can't
    // come back regardless: spawnNextWave() mints enemy ids off a monotonic
    // counter — verified against all four real multi-wave dungeons, wave 2
    // continues at enemy-2 and never restarts at enemy-0. Across battles the
    // whole Phaser game is destroyed with <Battle>.)
  });

  it("the `u.dead &&` half of the guard releases on revive — a unit whose deathOutcome is still 'animated' but is no longer dead gets its texture forced again (no revive path exists today; this is what stops the permanent flag freezing one if it's ever added)", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    const sprite = makeMockSprite(DEAD_KEY, { key: DEAD_KEY, repeat: 0 }, false);
    sprite.setData("deathOutcome", "animated"); // stale — never reset by anything
    scene.sprites.set("ally-0", sprite);

    scene.syncUnits(
      [
        {
          id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 10, y: 20, scale: 1, feetOf: 0.9,
          dead: false, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key: IDLE_KEY, side: "ally",
        },
      ],
      null,
    );

    expect(sprite._setTextureCalls).toEqual([IDLE_KEY]); // back to idle, not stuck on the corpse frame
  });
});


/**
 * STUCK-SWING CEILING (2026-09-03) — moved out of syncUnits() into
 * update()/_checkStuckSwings().
 *
 * The bug it closes is one of REACHABILITY, not of the ceiling's own logic:
 * syncUnits() runs on battle-state change, so during an in-flight approach
 * (where the client calls fastPositionUpdate ~100/s instead) and once a
 * battle goes quiet, the check simply never ran — precisely the situations
 * "stuck forever" describes. These tests therefore drive update() directly
 * and never call syncUnits() at all after the initial registration: that IS
 * the property under test.
 *
 * Time is injected by writing `_lastStuckCheck` and the record's own `at`,
 * never by waiting — a real 2.6s ceiling in a unit test would be dead weight.
 */
// 2026-10-09, the developer: "the monsters in the official dungeon levitate on the spot - they rise off the
// ground and sink again; they stand on the ground, a gentle idle movement only within the animation". An enemy
// rode a 4 px tween over its rest line, and over a shadow that stays on the ground that is levitation.
describe("BattleSpriteScene — an enemy stands on its rest line", () => {
  it("syncUnits() starts no bob for an enemy, and update() keeps its sprite on the rest line", () => {
    const scene = makeScene();
    const enemyView = defaultViewFor(CHAR, "enemy");
    const key = sheetKey(CHAR, "idle", enemyView);
    scene.ready.add(key);
    // a tween system that would put any bob straight to its height - the scene has no real one here
    const tweens: unknown[] = [];
    scene.tweens = {
      add(cfg: { targets: Record<string, number> } & Record<string, unknown>) {
        tweens.push(cfg);
        for (const k of Object.keys(cfg.targets)) if (typeof cfg[k] === "number") cfg.targets[k] = cfg[k] as number;
        return { stop() {} };
      },
    };
    const sprite = makeMockSprite(key, { key, repeat: -1 });
    scene.sprites.set("enemy-0", sprite);
    scene.syncUnits(
      [
        {
          id: "enemy-0", char: CHAR, view: enemyView, x: 60, y: 300, scale: 1, feetOf: 0.9,
          dead: false, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
          key, side: "enemy",
        },
      ],
      null,
    );
    for (let i = 0; i < 5; i++) scene.update();
    expect(tweens, "no tween drives an idle enemy").toEqual([]);
    expect(sprite.restY).toBe(300);
    expect(sprite.y, "its feet on its rest line, where its shadow lies").toBe(300);
  });
});

// 2026-10-11, the developer: "the gargoyle, the witch and most monsters fall when they die, then rise and hang in
// the air". The death takes lift a lying body over the floor (deadDrop.ts); update() draws it back down.
describe("BattleSpriteScene — a corpse lies on the ground", () => {
  it("update() draws a dying witch's frame 30 below her rest line by the table's drop times her scale", async () => {
    const { deadDropPx } = await import("./deadDrop");
    const scene = makeScene();
    const sprite = makeMockSprite("witch_front_dead", { key: "witch_front_dead", repeat: 0 });
    sprite.restY = 300; sprite.y = 300; sprite.scaleY = 0.4; sprite.frame = { name: 30 };
    sprite.setData("dead", true);
    sprite.setData("deathOutcome", "animated");
    scene.sprites.set("enemy-0", sprite);
    scene.update();
    const drop = deadDropPx("witch_front_dead", 30);
    expect(drop).toBeGreaterThan(60);
    expect(sprite.y).toBeCloseTo(300 + drop * 0.4, 6);
    expect(sprite.restY, "the rest line - the shadow's and the formation's - never moves").toBe(300);
  });

  it("a living figure, or a dead one with no death take, stays on its rest line", () => {
    const scene = makeScene();
    for (const [dead, outcome] of [[false, "animated"], [true, "none"]] as const) {
      const sprite = makeMockSprite("witch_front_dead", null);
      sprite.restY = 300; sprite.y = 300; sprite.scaleY = 0.4; sprite.frame = { name: 30 };
      sprite.setData("dead", dead);
      sprite.setData("deathOutcome", outcome);
      scene.sprites.set("u", sprite);
      scene.update();
      expect(sprite.y, `dead=${dead} outcome=${outcome}`).toBe(300);
    }
  });
});

// 2026-10-09: a take whose sheet another load already had in flight (a warm-up, another unit's swing) was
// dropped - `if (this.loading.has(key)) return` - and its caster stood idle through its own blow
// ON FAKE CLOCKS (2026-10-17): the waits for the sheet and the take's start against its landing were the real
// clock's; the scene's polling timers and performance are the fake ones now, and only the test moves them.
describe("BattleSpriteScene.playSwing — a take waits for its sheet and says when it starts", () => {
  beforeEach(() => { useFakeClocks(); });
  afterEach(() => { vi.useRealTimers(); });
  function swinging() {
    const scene = makeScene();
    scene._ensureMask = () => {};
    scene._auraCue = () => {};
    scene.textures = { exists: () => false }; // nothing on the GPU but what `ready` says
    const sprite = makeMockSprite(IDLE_KEY, { key: IDLE_KEY, repeat: -1 });
    sprite.setFlipX = () => sprite;
    sprite.once = () => sprite;
    sprite.anims.chain = () => {};
    sprite.setData("char", CHAR);
    sprite.setData("view", ALLY_VIEW);
    scene.sprites.set("ally-0", sprite);
    return { scene, sprite, key: sheetKey(CHAR, "spell1", ALLY_VIEW) };
  }

  it("a sheet already on its way: the take plays once it lands, and onStart comes with it, not before", async () => {
    const { scene, sprite, key } = swinging();
    scene.loading.add(key); // a warm-up has it in flight
    let startedAt: number | null = null;
    scene.playSwing("ally-0", "spell1", 1, false, null, true, () => { startedAt = performance.now(); });
    expect(sprite._playCalls, "nothing to play yet").toEqual([]);
    expect(startedAt).toBeNull();
    await vi.advanceTimersByTimeAsync(120);
    expect(startedAt, "still loading").toBeNull();
    // the warm-up lands
    scene.loading.delete(key);
    scene.ready.add(key);
    const landed = performance.now();
    await vi.advanceTimersByTimeAsync(120);
    expect(sprite._playCalls, "the caster plays its own take").toEqual([key]);
    expect(startedAt).not.toBeNull();
    expect(startedAt!).toBeGreaterThanOrEqual(landed);
  });

  it("a ready sheet starts at once; no take to play starts at once too", () => {
    const { scene, sprite, key } = swinging();
    scene.ready.add(key);
    let n = 0;
    scene.playSwing("ally-0", "spell1", 1, false, null, true, () => n++);
    expect(sprite._playCalls).toEqual([key]);
    expect(n).toBe(1);
    scene.playSwing("nobody", "spell1", 1, false, null, true, () => n++);
    expect(n, "no sprite: nothing to wait for").toBe(2);
  });
});

describe("BattleSpriteScene — the stuck-swing ceiling runs off update(), not syncUnits()", () => {
  const SWING = { key: SWING_KEY_NW, repeat: 0, duration: 1300 };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function sceneWithStuckSwing(sprite: any, ageMs: number) {
    const scene = makeScene();
    scene.sprites.set("ally-0", sprite);
    scene.swingStartTimes.set("ally-0", { at: performance.now() - ageMs, idleKey: IDLE_KEY });
    scene._lastStuckCheck = -Infinity; // let the next update() actually check
    return scene;
  }

  it("forces idle once the swing runs past 2x its own duration — with NO syncUnits() call", () => {
    const sprite = makeMockSprite(SWING_KEY_NW, SWING);
    const scene = sceneWithStuckSwing(sprite, 1300 * 2 + 50);
    scene.update();
    expect(sprite._playCalls, "recovered to the unit's own idle key").toEqual([IDLE_KEY]);
    expect(scene.swingStartTimes.has("ally-0"), "record cleared after recovery").toBe(false);
  });

  it("leaves a swing alone while it is still inside the ceiling", () => {
    const sprite = makeMockSprite(SWING_KEY_NW, SWING);
    const scene = sceneWithStuckSwing(sprite, 1300 * 2 - 200);
    scene.update();
    expect(sprite._playCalls, "must not cut a legitimate swing short").toEqual([]);
    expect(scene.swingStartTimes.has("ally-0"), "still tracked").toBe(true);
  });

  // The ceiling must never "revive" a corpse mid-collapse — the same flag
  // syncUnits()'s own texture gate checks (deathOwnsTexture).
  it("never forces idle on a unit whose death clip owns the texture", () => {
    const sprite = makeMockSprite(SWING_KEY_NW, SWING);
    sprite.setData("deathOutcome", "animated");
    const scene = sceneWithStuckSwing(sprite, 1300 * 10);
    scene.update();
    expect(sprite._playCalls).toEqual([]);
    expect(scene.swingStartTimes.has("ally-0"), "record dropped, but nothing played").toBe(false);
  });

  it("drops the record when the swing finished on its own (chained back to idle)", () => {
    const sprite = makeMockSprite(IDLE_KEY, { key: IDLE_KEY, repeat: -1, duration: 1000 });
    const scene = sceneWithStuckSwing(sprite, 1300 * 10);
    scene.update();
    expect(sprite._playCalls, "already idle — nothing to recover").toEqual([]);
    expect(scene.swingStartTimes.has("ally-0")).toBe(false);
  });

  it("drops the record when the sprite is gone", () => {
    const sprite = makeMockSprite(SWING_KEY_NW, SWING);
    const scene = sceneWithStuckSwing(sprite, 1300 * 10);
    scene.sprites.delete("ally-0");
    scene.update();
    expect(scene.swingStartTimes.has("ally-0")).toBe(false);
  });

  it("is throttled — a second update() in the same interval does not re-check", () => {
    const sprite = makeMockSprite(SWING_KEY_NW, SWING);
    const scene = sceneWithStuckSwing(sprite, 1300 * 2 + 50);
    scene.update();                       // recovers
    expect(sprite._playCalls).toEqual([IDLE_KEY]);
    // re-register and immediately update again: the throttle must swallow it
    scene.swingStartTimes.set("ally-0", { at: performance.now() - 1300 * 10, idleKey: IDLE_KEY });
    scene.update();
    expect(sprite._playCalls, "throttled — still just the one recovery").toEqual([IDLE_KEY]);
    expect(scene.swingStartTimes.has("ally-0"), "record survives the throttled pass").toBe(true);
  });

  it("syncUnits() only RECORDS a swing now — it never forces idle itself", () => {
    const scene = makeScene();
    scene.ready.add(IDLE_KEY);
    const sprite = makeMockSprite(SWING_KEY_NW, SWING);
    scene.sprites.set("ally-0", sprite);
    // same unit shape the gate tests above use — syncUnits() reads `key` off
    // the unit itself and skips anything not in `ready`
    const UNIT = {
      id: "ally-0", char: CHAR, view: ALLY_VIEW, x: 10, y: 20, scale: 1, feetOf: 0.9,
      dead: false, sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1,
      key: IDLE_KEY, side: "ally",
    };
    scene.syncUnits([UNIT], null);
    const rec = scene.swingStartTimes.get("ally-0");
    expect(rec, "registered on first sight").toBeTruthy();
    expect(rec.idleKey, "carries the idle key for update() to recover to").toBe(IDLE_KEY);
    // even wildly past the ceiling, a further syncUnits() must not recover —
    // that is update()'s job now
    scene.swingStartTimes.set("ally-0", { at: performance.now() - 1300 * 100, idleKey: IDLE_KEY });
    scene.syncUnits([UNIT], null);
    expect(sprite._playCalls, "syncUnits no longer owns the ceiling").toEqual([]);
  });
});

/**
 * The aura's quad and its shape frame, worked out from the SPRITE.
 *
 * These two are the only arithmetic the battle does that the lab does not, so
 * they are the only part of the aura's shape a lab screenshot cannot vouch
 * for. Both are pure functions of a sprite and the manifest's own numbers,
 * which is why they can be checked without a GPU.
 */
describe("BattleSpriteScene — the aura's quad and its shape frame", () => {
  const KEY = sheetKey("grayet", "spell1", "front");
  const FIT = auraShapeFit(KEY, "grayet", "front")!;
  const ENTRY = (packedManifest as Record<string, {
    frameWidth: number; frameHeight: number; auraShapePad: number; auraShapeBox: number[];
  }>)[KEY];

  /** A sprite as Phaser presents one: origin at the standing column and the
   *  feet, a display size, and a named frame. */
  function spriteAt(scale: number, frameName: string) {
    return {
      scaleX: scale, scaleY: scale,
      displayWidth: ENTRY.frameWidth * scale,
      displayHeight: ENTRY.frameHeight * scale,
      originX: originXOf("grayet", "front"),
      originY: feetOf("grayet", "front"),
      frame: { name: frameName },
    };
  }

  it("has a baked shape and a stamped box to work from at all", () => {
    // If either is missing the rest of the block is vacuous rather than wrong.
    expect(FIT, `no aura shape fit for ${KEY}`).toBeTruthy();
    expect(ENTRY.auraShapePad).toBeGreaterThan(0);
    expect(ENTRY.auraShapeBox, "box not stamped").toHaveLength(4);
  });

  it("is the sheet's OWN box plus the padding, not the whole frame", () => {
    // The saving this exists for. A frame is the crop box shared by every
    // animation a character has; for one sheet most of it is empty, and the
    // aura used to shade all of it.
    const pad = ENTRY.auraShapePad;
    const [, , bw, bh] = ENTRY.auraShapeBox;
    expect(FIT.w).toBe(bw + 2 * pad);
    expect(FIT.h).toBe(bh + 2 * pad);
    const frame = (ENTRY.frameWidth + 2 * pad) * (ENTRY.frameHeight + 2 * pad);
    expect(FIT.w * FIT.h, "quad is not actually smaller than the frame")
      .toBeLessThan(frame);
  });

  it("measures the quad from the figure's column and feet, not the frame's centre", () => {
    const [bx, by, bw, bh] = ENTRY.auraShapeBox;
    // The figure is not in the middle of its own frame — originX puts its
    // standing column off centre — and a box measured from the frame would
    // slide the shape off the character.
    expect(FIT.cx).toBeCloseTo(bx + bw / 2 - originXOf("grayet", "front") * ENTRY.frameWidth, 6);
    // cy is measured UP from the feet, so a standing figure's box sits above them
    expect(FIT.cy).toBeCloseTo(feetOf("grayet", "front") * ENTRY.frameHeight - (by + bh / 2), 6);
    expect(FIT.cy).toBeGreaterThan(0);
  });

  it("scales the fit by the sprite and does nothing else", () => {
    const scene = makeScene();
    const one = scene._auraBox(spriteAt(1, "0"), FIT);
    const three = scene._auraBox(spriteAt(3, "0"), FIT);
    expect(one.w).toBeCloseTo(FIT.w, 6);
    expect(one.cx).toBeCloseTo(FIT.cx, 6);
    // three times the sprite is nine times the fragments, and the same glow
    // thickness relative to the figure
    expect((three.w * three.h) / (one.w * one.h)).toBeCloseTo(9, 6);
  });

  it("reads the shape frame out of the sheet's own grid, upside down", () => {
    const scene = makeScene();
    const cols = 6, rows = 10;                     // grayet_front_spell1, 60 frames
    scene.textures = { get: () => ({ source: [{ width: 156 * cols, height: 104 * rows }] }) };
    const baked = auraShapeForSheet(KEY)!;
    const rect = scene._auraShapeRect(spriteAt(1, "13"), baked, "k", FIT);
    // frame 13 of a 6-wide grid is column 1, row 2, and the crop sits inside it
    expect(rect[0]).toBeCloseTo((1 + FIT.crop.u) / cols, 6);
    expect(rect[1]).toBeCloseTo((2 + FIT.crop.v + FIT.crop.dv) / rows, 6);
    expect(rect[2]).toBeCloseTo(FIT.crop.du / cols, 6);
    // NEGATIVE, because the shader's v runs up from the feet while Phaser's
    // texture v runs down. The right way up cuts the aura by the wrong end of
    // the wrong frame, which reads as the shape simply being wrong.
    expect(rect[3]).toBeCloseTo(-FIT.crop.dv / rows, 6);
  });

  it("gives every frame of a sheet the SAME sized window", () => {
    // The box is the union over the whole sheet on purpose. A per-frame box
    // would resize the quad between frames, and the streaks are positioned in
    // the quad's own coordinates — so every line would jump sideways on every
    // frame, which reads as the aura twitching rather than as a quad resizing.
    const scene = makeScene();
    scene.textures = { get: () => ({ source: [{ width: 156 * 6, height: 104 * 10 }] }) };
    const baked = auraShapeForSheet(KEY)!;
    const a = scene._auraShapeRect(spriteAt(1, "3"), baked, "k", FIT);
    const b = scene._auraShapeRect(spriteAt(1, "44"), baked, "k", FIT);
    expect(a[2]).toBe(b[2]);
    expect(a[3]).toBe(b[3]);
    expect(a[0], "different frames really are different cells").not.toBe(b[0]);
  });

  it("falls back to frame 0 rather than NaN when the frame has no number", () => {
    const scene = makeScene();
    scene.textures = { get: () => ({ source: [{ width: 156 * 6, height: 104 * 10 }] }) };
    const baked = auraShapeForSheet(KEY)!;
    // Phaser's own placeholder frame name. A NaN here would reach the shader
    // as an undefined texture coordinate and take the aura with it.
    const rect = scene._auraShapeRect(spriteAt(1, "__BASE"), baked, "k", FIT);
    expect(rect.every((v: number) => Number.isFinite(v))).toBe(true);
    expect(rect[0]).toBeCloseTo(FIT.crop.u / 6, 6);
  });
});

describe("BattleSpriteScene — a sheet that fails to load is asked for once, not for the whole battle", () => {
  // The loader stand-in: records every sheet request, and lets the test play
  // Phaser's own behaviour for a file that fails — COMPLETE still fires, the
  // texture never appears. That is what an HTML page served for a missing PNG
  // does: it downloads, fails to decode, and no error event is emitted.
  function withFailingLoader(scene: any) {
    const requested: string[] = [];
    let onComplete: (() => void) | null = null;
    scene.load = {
      spritesheet: (key: string) => { requested.push(key); },
      image: () => {},
      once: (_ev: string, cb: () => void) => { onComplete = cb; },
      start: () => {},
    };
    scene.textures = { exists: () => false };
    scene.renderer = null;
    const finishBatch = () => { const cb = onComplete; onComplete = null; cb?.(); };
    return { requested, finishBatch, pendingBatch: () => onComplete !== null };
  }
  const unit = {
    id: "ally-0", char: "skeleton", view: "back", key: sheetKey("skeleton", "idle", "back"),
    sheetUrl: "/sprites/packed/skeleton_back_idle.png", frameWidth: 308, frameHeight: 325,
    frames: 72, frameRate: 24, feetOf: 0.98, x: 100, y: 100, scale: 0.5, dead: false,
  };

  it("syncUnits() does not queue the same missing sheet again after its batch completes", () => {
    const scene = makeScene();
    const loader = withFailingLoader(scene);
    scene.syncUnits([unit]);
    for (let i = 0; i < 5 && loader.pendingBatch(); i++) loader.finishBatch();
    expect(loader.requested).toEqual([unit.key]);
    expect(loader.pendingBatch()).toBe(false);
    // and a later resync (a new turn, a resize) does not ask for it again either
    scene.syncUnits([unit]);
    expect(loader.requested).toEqual([unit.key]);
  });

  it("the loading screen is not held forever by a sheet that will never arrive", () => {
    const scene = makeScene();
    const loader = withFailingLoader(scene);
    let drawn = 0;
    scene.notifyWhenDrawn(() => { drawn += 1; });
    scene.syncUnits([unit]);
    loader.finishBatch();
    expect(drawn).toBe(1);
  });

  it("warmChars() skips a key that already failed", () => {
    const scene = makeScene();
    const loader = withFailingLoader(scene);
    scene.syncUnits([unit]);
    loader.finishBatch();
    scene.warmChars([{ key: unit.key, url: unit.sheetUrl, frameWidth: 308, frameHeight: 325 }]);
    expect(loader.requested).toEqual([unit.key]);
  });
});

// Spell effects, 2026-10-06 - what spellCast() still draws at the cast.
/** The scene's own spellCast(), on a `this` that records what the layer drew. */
function castWith(casterChar: string, skillId: string) {
  const columns: string[] = [];
  const units = [
    { id: "ally-0", side: "ally", dead: false }, { id: "ally-1", side: "ally", dead: false },
    { id: "enemy-0", side: "enemy", dead: false }, { id: "enemy-1", side: "enemy", dead: false },
  ];
  const self = {
    _spellOn: true,
    _spellOverrides: null,
    _pendingSpellHits: new Set(),
    sprites: new Map(units.map((u) => [u.id, { getData: () => casterChar }])),
    lastUnits: units,
    _slot: (id: string) => ({ x: 500, gx: 500, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600, id }),
    _farSlots: () => [],
    time: { delayedCall: (_ms: number, fn: () => void) => fn() },
    _spell: {
      tintFor: () => 0xffffff, beginCast() {}, castAt() {}, reachOver: () => 0, shockwaveFrom() {},
      columnAt: (s: { id: string }) => columns.push(s.id),
    },
  };
  BattleSpriteSceneClass.prototype.spellCast.call(self, "ally-0", skillId, 1);
  return columns;
}

describe("a blessing no longer stands a column on everyone", () => {
  it("a heal and a battle cry draw no column at the cast - their effects land with each heal and buff", () => {
    expect(castWith("lena", "lena.healing-light")).toEqual([]);
    expect(castWith("feekin", "feekin.war-cry")).toEqual([]);
    expect(castWith("mesna", "mesna.war-roar")).toEqual([]);
  });

  it("a mass debuff still stands its column on every enemy", () => {
    expect(castWith("witch", "witch.dark-curse")).toEqual(["enemy-0", "enemy-1"]);
  });
});

// 2026-10-07: the cut's half for Mohan's two slashes, whichever side the blow comes from
describe("Mohan's slashes cut the same half every time", () => {
  /** Which way the cut sheet was drawn (fromLeft) for a blow from `fromX` onto a fighter at 500. */
  function cutFrom(skillId: string, fromX: number): boolean[] {
    const ways: boolean[] = [];
    const self = {
      _spell: { beginCast() {}, impactAt() {}, slashAt: (_s: unknown, fromLeft: boolean) => ways.push(fromLeft) },
      _fx: { pace: 1, afterSplash() {}, slashMarks: (_s: unknown, fromLeft: boolean) => ways.push(fromLeft), blunt() {}, pierce() {} },
    };
    const slot = { x: 500, gx: 500, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 };
    BattleSpriteSceneClass.prototype._landAt.call(self, slot, { char: "mohan", skillId, recipe: null, element: null, tint: 0xffffff, speed: 1 }, { ...slot, gx: fromX }, false);
    return ways;
  }

  it("Moon Slash the right half (the sheet mirrored), from either side; Lunar Strike the left", () => {
    expect(cutFrom("mohan.moon-slash", 100)).toEqual([false]);
    expect(cutFrom("mohan.moon-slash", 900)).toEqual([false]);
    expect(cutFrom("mohan.lunar-strike", 100)).toEqual([true]);
    expect(cutFrom("mohan.lunar-strike", 900)).toEqual([true]);
    expect(cutFrom("nightveil.moon-slash", 900), "Dohan's as Mohan's").toEqual([false]);
  });

  // round 3: half of the HALF-circle - only the upper half of the sheet, the arc's right or left quarter
  it("Mohan's draw only half of the arc over the target; any other slash its whole cut", () => {
    const upper: [string, boolean][] = [];
    const self = (skill: string) => ({
      _spell: { beginCast() {}, impactAt() {}, slashAt: (_s: unknown, _l: boolean, _t: unknown, _c: boolean, u: boolean) => upper.push([skill, !!u]) },
      _fx: { pace: 1, afterSplash() {}, slashMarks() {}, blunt() {}, pierce() {} },
    });
    const slot = { x: 500, gx: 500, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 };
    for (const [char, skill] of [["mohan", "mohan.moon-slash"], ["mohan", "mohan.lunar-strike"], ["deathknight", "deathknight.doom-blade"]] as const) {
      BattleSpriteSceneClass.prototype._landAt.call(self(skill), slot, { char, skillId: skill, recipe: null, element: null, tint: 0xffffff, speed: 1 }, { ...slot, gx: 100 }, false);
    }
    expect(upper).toEqual([["mohan.moon-slash", true], ["mohan.lunar-strike", true], ["deathknight.doom-blade", false]]);
  });

  it("any other slash still follows its blow", () => {
    const self = (ways: boolean[]) => ({
      _spell: { beginCast() {}, impactAt() {}, slashAt: (_s: unknown, fromLeft: boolean) => ways.push(fromLeft) },
      _fx: { pace: 1, afterSplash() {}, slashMarks() {}, blunt() {}, pierce() {} },
    });
    const slot = { x: 500, gx: 500, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 };
    const a: boolean[] = [], b: boolean[] = [];
    BattleSpriteSceneClass.prototype._landAt.call(self(a), slot, { char: "deathknight", skillId: "deathknight.doom-blade", recipe: null, element: null, tint: 0xffffff, speed: 1 }, { ...slot, gx: 100 }, false);
    BattleSpriteSceneClass.prototype._landAt.call(self(b), slot, { char: "deathknight", skillId: "deathknight.doom-blade", recipe: null, element: null, tint: 0xffffff, speed: 1 }, { ...slot, gx: 900 }, false);
    expect([a[0], b[0]]).toEqual([true, false]);
  });
});

describe("every landing draws the way what struck it lands", () => {
  function landWith(char: string, skillId: string) {
    const drawn: string[] = [];
    const self = {
      _spell: {
        beginCast() {},
        impactAt: () => drawn.push("magic burst"),
        slashAt: () => drawn.push("cut sheet"),
      },
      _fx: {
        pace: 1,
        afterSplash() {},
        slashMarks: () => drawn.push("blade marks"),
        blunt: () => drawn.push("thump"),
        pierce: () => drawn.push("puncture"),
      },
    };
    const slot = { x: 500, gx: 500, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 };
    BattleSpriteSceneClass.prototype._landAt.call(self, slot, { char, skillId, recipe: null, element: null, tint: 0xffffff, speed: 1 }, { ...slot, gx: 100 }, false);
    return drawn;
  }

  it("a blade cuts, a fist thumps, an arrow punctures, a spell bursts", () => {
    // round 9: no drawn blade marks over the cut sheet any more
    expect(landWith("deathknight", "deathknight.doom-blade")).toEqual(["cut sheet"]);
    expect(landWith("feekin", "feekin.iron-fist")).toEqual(["thump"]);
    expect(landWith("flena", "flena.quick-shot")).toEqual(["puncture"]);
    expect(landWith("grayet", "grayet.arcane-bolt")).toEqual(["magic burst"]);
  });

  it("an elemental variant lands as its base", () => {
    expect(landWith("nightveil", "nightveil.moon-slash")).toEqual(["cut sheet"]);
  });
});

describe("what flies is what the shooter holds", () => {
  const slot = (x: number) => ({ x, gx: x, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 });

  function flyWith(char: string) {
    const fired: string[] = [];
    const self = {
      _cast: { char, recipe: { tune: { travelMs: 360 } }, element: null, tint: 0xffffff, speed: 1 },
      _slot: (id: string) => slot(id === "ally-0" ? 100 : 800),
      _landAt() {},
      _bowAt: (_id: string, s: unknown) => s,
      _spell: { beginCast() {}, muzzleOf: (s: unknown) => s, aimAt: (s: unknown) => s, launch: () => fired.push("bolt") },
      _fx: { pace: 1, afterSplash() {}, cannonball: () => fired.push("cannonball") },
    };
    BattleSpriteSceneClass.prototype._spellFlight.call(self, "ally-0", ["enemy-0"], 1);
    return fired;
  }

  it("a variant of Hanca's cannonball drags its element; Hanca's own does not", () => {
    const trailOf = (char: string) => {
      let trail: unknown = "unset";
      const self = {
        _cast: { char, recipe: { tune: { travelMs: 360 } }, element: "fire", tint: 0xff5a2a, speed: 1 },
        _slot: (id: string) => slot(id === "ally-0" ? 100 : 800),
        _landAt() {},
        _bowAt: (_id: string, s: unknown) => s,
      _spell: { beginCast() {}, muzzleOf: (s: unknown) => s, aimAt: (s: unknown) => s, launch() {} },
        _fx: { pace: 1, afterSplash() {}, cannonball: (_a: unknown, _b: unknown, _d: unknown, _o: unknown, t: unknown) => { trail = t; } },
      };
      BattleSpriteSceneClass.prototype._spellFlight.call(self, "ally-0", ["enemy-0"], 1);
      return trail;
    };
    expect(trailOf("hanca"), "Hanca's own: smoke").toBeNull();
    expect(trailOf("fanca"), "a variant: its element").toBe(0xff5a2a);
  });

  // 2026-10-07: Ryass's three shots each fly a look of their own
  it("Ryass 1 flies an orb, 2 pours a stream, 3 sends one wave over the whole line; Grayet still a bolt", () => {
    const flown = (char: string, skillId: string, targets: string[]) => {
      const fired: string[] = [];
      const landed: number[] = [];
      const self = {
        _cast: { char, skillId, recipe: { tune: { travelMs: 360 } }, element: "ice", tint: 0x7fd8ff, speed: 1 },
        _slot: (id: string) => slot(id === "ally-0" ? 100 : id === "enemy-0" ? 800 : 950),
        _landAt: (s: { x: number }) => landed.push(s.x),
        _bowAt: (_id: string, s: unknown) => s,
      _spell: { beginCast() {}, muzzleOf: (s: unknown) => s, aimAt: (s: unknown) => s, launch: () => fired.push("bolt") },
        time: { delayedCall: (_ms: number, fn: () => void) => fn() },
        _fx: {
          pace: 1, cannonball: () => fired.push("cannonball"),
          el: { beam: (_f: unknown, _t: unknown, el: string, o: { delay?: number; growMs: number }) => fired.push(`beam ${el} ${o.delay ?? 0}+${o.growMs}`) },
          mon: {
            skullShot: (_f: unknown, _t: unknown, d: number, onArrive: () => void) => { fired.push(`skull ${d}`); onArrive(); },
            plague: (_f: unknown, far: unknown[], d: number, onArrive: () => void) => { fired.push(`plague over ${far.length} ${d}`); onArrive(); },
          },
          orb: (_f: unknown, _t: unknown, tint: number, d: number) => fired.push(`orb ${tint.toString(16)} ${d}`),
          stream: (_f: unknown, _t: unknown, tint: number, d: number) => fired.push(`stream ${tint.toString(16)} ${d}`),
          tide: (_f: unknown, far: unknown[], tint: number, d: number, onArrive: () => void) => { fired.push(`tide over ${far.length} ${d}`); onArrive(); },
        },
      };
      BattleSpriteSceneClass.prototype._spellFlight.call(self, "ally-0", targets, 1);
      return { fired, landed };
    };
    expect(flown("ryass", "ryass.frost-spark", ["enemy-0"]).fired).toEqual(["orb 7fd8ff 360"]);
    expect(flown("ryass", "ryass.frost-lance", ["enemy-0"]).fired).toEqual(["stream 7fd8ff 360"]);
    // 2026-10-08: Ryass 3's waves are drawn from his cast, by his hands (PINCH) - nothing flies, and (round 5)
    // nothing lands with the shot either: his two hits land as the battle lands them (spellStrike)
    const pinch = flown("ryass", "ryass.glacial-burst", ["enemy-0", "enemy-1"]);
    expect(pinch.fired, "nothing flies").toEqual([]);
    expect(pinch.landed, "nothing lands with the shot").toEqual([]);
    // 2026-10-08: Grayet 1 a beam of his element, Grayet 2 LINES_PER_TARGET of them to each, all arriving with the shot
    expect(flown("grayet", "grayet.arcane-bolt", ["enemy-0"]).fired).toEqual(["beam ice 0+360"]);
    const lines = flown("grayet", "grayet.bolt-barrage", ["enemy-0", "enemy-1"]);
    expect(lines.fired).toEqual(["beam ice 0+360", "beam ice 70+290", "beam ice 140+220", "beam ice 0+360", "beam ice 70+290", "beam ice 140+220"]);
    expect(lines.landed, "every target lands as the lines arrive").toEqual([800, 950]);
    // 2026-10-08: the witch's plague is skulls and its sigil; her hex a violet skull to each target
    const plague = flown("witch", "witch.plague-wave", ["enemy-0", "enemy-1"]);
    expect(plague.fired).toEqual(["plague over 2 360"]);
    expect(plague.landed, "every target lands with it").toEqual([800, 950]);
    expect(flown("witch", "witch.hex-bolt", ["enemy-0", "enemy-1"]).fired).toEqual(["skull 360", "skull 360"]);
  });

  it("Hanca fires a cannonball, a caster a bolt", () => {
    expect(flyWith("hanca")).toEqual(["cannonball"]);
    expect(flyWith("grayet")).toEqual(["bolt"]);
  });

  // 2026-10-08: straight from the bow to the middle of each body, never feet to feet
  it("Flena's split arrow flies from the bow as one to halfway, then one per target, into each body", () => {
    const images: { x: number; y: number }[] = [];
    const tweens: { x: number; y: number; onComplete: () => void }[] = [];
    const sprite = (x: number, y: number) => ({ x, y, displayHeight: 150, getData: () => "flena" });
    const bodies: Record<string, { x: number; bodyY: number }> = { "ally-0": { x: 100, bodyY: 525 }, "enemy-0": { x: 700, bodyY: 240 }, "enemy-1": { x: 900, bodyY: 280 } };
    const self = {
      _spellOn: true,
      _spell: {},
      _cast: { arch: "projectile_aoe", skillId: "flena.split-arrow", char: "flena", usedFlight: false, recipe: { tune: { travelMs: 360 } }, speed: 1 },
      sprites: new Map([["ally-0", sprite(100, 600)], ["enemy-0", sprite(700, 300)], ["enemy-1", sprite(900, 340)]]),
      _slot: (id: string) => ({ ...slot(0), ...bodies[id] }),
      _bowAt: () => ({ x: 130, y: 500 }),
      _landAt() {},
      _ensureArrowTexture() {},
      textures: { exists: () => true, get: () => ({ getSourceImage: () => ({ height: 32 }) }) },
      add: { image: (x: number, y: number) => {
        const img = { x, y, setScale: () => img, setRotation: () => img, setDepth: () => img, setTint: () => img, setBlendMode: () => img, setAlpha: () => img, destroy() {} };
        images.push({ x, y });
        return img;
      } },
      tweens: { add: (t: { x: number; y: number; onComplete: () => void }) => tweens.push(t) },
      _arrowImages: BattleSpriteSceneClass.prototype._arrowImages,
    };
    BattleSpriteSceneClass.prototype.fireProjectile.call(self, "ally-0", "enemy-0", "arrow", null, 1, ["enemy-0", "enemy-1"]);
    expect(images, "one arrow leaves the bow, not the feet").toEqual([{ x: 130, y: 500 }]);
    expect({ x: tweens[0]!.x, y: tweens[0]!.y }, "to halfway to the bodies' middle").toEqual({ x: 465, y: 380 });
    tweens[0]!.onComplete();
    expect(images.slice(1), "then one per target, from where it split").toEqual([{ x: 465, y: 380 }, { x: 465, y: 380 }]);
    expect(tweens.slice(1).map((t) => [t.x, t.y]), "into each body").toEqual([[700, 240], [900, 280]]);
  });
});

// 2026-10-08, the developer: no old mini projectile flying late after a spell that throws nothing
describe("a spell that throws nothing fires no shot", () => {
  function fire(arch: string, casterId: string) {
    const flown: string[] = [];
    const sprite = (x: number, y: number) => ({ x, y, displayHeight: 150, getData: () => "grayet" });
    const self = {
      _spellOn: true,
      _spell: { blend: 99 },
      _cast: { arch, casterId, skillId: "grayet.arcane-wave", char: "grayet", usedFlight: false, recipe: { tune: { travelMs: 360 } }, speed: 1 },
      sprites: new Map([["ally-0", sprite(100, 600)], ["ally-1", sprite(300, 600)], ["enemy-0", sprite(700, 300)]]),
      _slot: () => null,
      _spellFlight: () => flown.push("spell flight"),
      _ensureBoltTexture: () => flown.push("bolt"),
      _ensureArrowTexture() {},
    };
    BattleSpriteSceneClass.prototype.fireProjectile.call(self, "ally-0", "enemy-0", "bolt", 0xc080ff, 1, ["enemy-0"]);
    return flown;
  }

  it("Grayet 3's wave and the witch's column: nothing flies from the caster", () => {
    expect(fire("shockwave", "ally-0")).toEqual([]);
    expect(fire("column", "ally-0")).toEqual([]);
  });

  it("a spell that does fly still flies, and another caster's shot is not held back", () => {
    expect(fire("projectile", "ally-0")).toEqual(["spell flight"]);
    expect(fire("shockwave", "ally-1"), "the cast is someone else's: a plain shot").toEqual(["bolt"]);
  });
});

// 2026-10-07: a real arrow - wood, steel, feathers - and a variant's with its element's glow
describe("an arrow is a real arrow", () => {
  function shoot(char: string, tint: number | null) {
    const made: { key: string; tint?: number; blend?: boolean }[] = [];
    const sprite = (x: number, y: number) => ({ x, y, displayHeight: 150, getData: () => char });
    const self = {
      _spellOn: false,
      _spell: { blend: 99 },
      sprites: new Map([["ally-0", sprite(100, 600)], ["enemy-0", sprite(700, 300)]]),
      _slot: () => null,
      _ensureArrowTexture() {},
      textures: { exists: () => true, get: () => ({ getSourceImage: () => ({ height: 32 }) }) },
      add: { image: (_x: number, _y: number, key: string) => {
        const m: { key: string; tint?: number; blend?: boolean } = { key };
        made.push(m);
        const img = { setScale: () => img, setRotation: () => img, setDepth: () => img, setAlpha: () => img,
          setTint: (t: number) => { m.tint = t; return img; }, setBlendMode: () => { m.blend = true; return img; }, destroy() {} };
        return img;
      } },
      tweens: { add() {} },
      _arrowImages: BattleSpriteSceneClass.prototype._arrowImages,
    };
    BattleSpriteSceneClass.prototype.fireProjectile.call(self, "ally-0", "enemy-0", "arrow", tint, 1, null);
    return made;
  }

  it("a base archer's arrow flies in its own colours - wood and steel, never tinted", () => {
    expect(shoot("flena", 0xffe680)).toEqual([{ key: "vfx_arrow_wood" }]);
    expect(shoot("longbo", 0x9fe8ff)).toEqual([{ key: "vfx_arrow_wood" }]);
  });

  it("an elemental variant's arrow is the same arrow, with its element's glow behind it", () => {
    const made = shoot("emberflen", 0xff6a2a);
    expect(made.map((m) => m.key)).toEqual(["vfx_arrow_wood", "vfx_arrow_wood"]);
    expect(made[0], "the glow: tinted, additive").toEqual({ key: "vfx_arrow_wood", tint: 0xff6a2a, blend: true });
    expect(made[1], "the arrow itself untouched").toEqual({ key: "vfx_arrow_wood" });
  });
});

// round 5, the developer: "a trail behind a projectile by its element - go through every projectile and every element";
// 2026-10-11: formless - its wake (elementFx.ts wake), no longer one stretched streak
describe("an arrow drags its element's wake", () => {
  it("each arrow of a shot: the archer's own element, moved with the arrow and ended as it lands", () => {
    const got: { el: unknown; moves: number; ended: boolean }[] = [];
    const tweens: { onUpdate?: () => void; onComplete?: () => void }[] = [];
    const sprite = (x: number, y: number, char: string) => ({ x, y, displayHeight: 150, getData: () => char });
    const self = {
      _spellOn: true, _cast: null,
      _spell: { blend: 99 },
      sprites: new Map([["ally-0", sprite(100, 600, "emberflen")], ["enemy-0", sprite(700, 300, "zombie")]]),
      _slot: () => null,
      _ensureArrowTexture() {},
      textures: { exists: () => true, get: () => ({ getSourceImage: () => ({ height: 32 }) }) },
      add: { image: () => { const img = { x: 0, y: 0, setScale: () => img, setRotation: () => img, setDepth: () => img, setAlpha: () => img, setTint: () => img, setBlendMode: () => img, destroy() {} }; return img; } },
      tweens: { add: (c: { onUpdate?: () => void; onComplete?: () => void }) => tweens.push(c) },
      _arrowImages: BattleSpriteSceneClass.prototype._arrowImages,
      _shotStreak: BattleSpriteSceneClass.prototype._shotStreak,
      _fx: { el: { wake: (_x: number, _y: number, el: unknown) => { const s = { el, moves: 0, ended: false }; got.push(s); return { objs: [], move: () => { s.moves++; }, end: () => { s.ended = true; } }; } } },
    };
    BattleSpriteSceneClass.prototype.fireProjectile.call(self, "ally-0", "enemy-0", "arrow", 0xff6a2a, 1, null);
    expect(got.map((g) => g.el), "Emberflen's fire").toEqual(["fire"]);
    tweens[0]!.onUpdate!();
    tweens[0]!.onComplete!();
    expect(got[0]).toMatchObject({ moves: 1, ended: true });
  });
});

// round 3: the charge sits on the bow - where the arrow and the drawn string are, measured on the frames
describe("a charged shot charges on the bow", () => {
  const slot = { x: 400, gx: 400, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 };
  /** Where the charge goes on `char` swinging in `view`, the swing recorded through playSwing itself. */
  const at = (char: string, view: string, flip = false) => {
    const sprite = { getData: (k: string) => (k === "char" ? char : null), play() {} };
    const self = {
      sprites: new Map([["ally-0", sprite]]), _pendingAuraHits: [], _auraCue() {},
      _spell: { muzzleOf: () => ({ x: -1, y: -1 }) },
    };
    try { BattleSpriteSceneClass.prototype.playSwing.call(self, "ally-0", "spell2", 1, flip, view); } catch { /* the rest of the swing needs a scene */ }
    return BattleSpriteSceneClass.prototype._bowAt.call(self, "ally-0", slot) as { x: number; y: number };
  };

  it("Flena from behind, facing up-right: on the bow, out in front of her and level with her face", () => {
    const p = at("flena", "ne");
    const m = bowDrawAt("flena", "ne")!;
    expect([p.x, p.y]).toEqual([400 + m.dx * 150, 600 - m.up * 150]);
    expect(p.x, "out towards the bow, right of her").toBeGreaterThan(400 + 150 * 0.12);
    expect(p.y, "up at her face, not the middle of her body").toBeLessThan(525 - 150 * 0.3);
  });

  it("every measured view has its own place; a mirrored swing mirrors it; an unmeasured fighter keeps the muzzle", () => {
    expect(new Set(["ne", "nw", "se", "sw"].map((v) => Math.round(at("flena", v).x))).size).toBe(4);
    expect(at("longbo", "back").x - 400).toBeCloseTo(-(at("longbo", "back", true).x - 400), 6);
    expect(at("hanca", "back")).toEqual({ x: -1, y: -1 });
  });

  it("the swing remembers what it was drawn as", () => {
    const sprite = { getData: (k: string) => (k === "char" ? "flena" : "ne"), play() {} };
    const self = { sprites: new Map([["ally-0", sprite]]), _pendingAuraHits: [], _auraCue() {} };
    try { BattleSpriteSceneClass.prototype.playSwing.call(self, "ally-0", "spell2", 1, true, "nw"); } catch { /* the rest of the swing needs a scene */ }
    expect(swingDrawnAs(sprite)).toEqual({ view: "nw", flip: true, anim: "spell2" });
  });
});

describe("a charged shot charges from the take to the shot", () => {
  function caster(skillId: string, char = "flena") {
    const log: string[] = [];
    const units = [{ id: "ally-0", side: "ally", dead: false }, { id: "enemy-0", side: "enemy", dead: false }];
    const slot = { x: 100, gx: 100, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 };
    const self: Record<string, unknown> = {
      _spellOn: true, _spellOverrides: null, _pendingSpellHits: new Set(),
      sprites: new Map(units.map((u) => [u.id, { getData: () => char }])),
      lastUnits: units,
      _slot: () => slot,
      time: { delayedCall: () => {} },
      _spell: { tintFor: () => 0xffe680, beginCast() {}, castAt() {}, muzzleOf: (s: unknown) => s },
      _bowAt: (_id: string, s: unknown) => s,
      _unitOf: (id: string) => units.find((u) => u.id === id) ?? null,
      _fx: { pace: 1, afterSplash() {}, charge: () => { log.push("charge"); return { release: () => log.push("release") }; } },
    };
    (self.time as { delayedCall: unknown }).delayedCall = (ms: number, fn: () => void) => { log.push(`after ${Math.round(ms)}`); fn(); };
    BattleSpriteSceneClass.prototype.spellCast.call(self, "ally-0", skillId, 1);
    return { self, log };
  }

  // 2026-10-08, the developer: "the charge starts later, once the bow is drawn and aimed" (f30 of her take)
  it("Flena 2 charges once her bow is drawn and lets go as the shot flies", () => {
    const { self, log } = caster("flena.charged-arrow");
    expect(log).toEqual([`after ${Math.round((swingDurationMs("flena", "ally", "flena.charged-arrow")! * 30) / 60)}`, "charge"]);
    expect(swingDurationMs("flena", "ally", "flena.charged-arrow"), "her take a little slower: 1.55 s").toBeGreaterThan(1500);
    BattleSpriteSceneClass.prototype.fireProjectile.call(self, "ally-0", "nobody", "arrow", null, 1, null);
    expect(log.slice(1)).toEqual(["charge", "release"]);
  });

  it("Flena 1 does not charge", () => {
    expect(caster("flena.quick-shot").log).toEqual([]);
  });
});

// 2026-10-07: Longbo 2 looses one arrow up, and a shower falls on every enemy
describe("Longbo's arrow rain", () => {
  function rain(targets: string[]) {
    const images: { x: number; y: number; rot: number }[] = [];
    const tweens: { x?: number; y: number; delay?: number; duration: number; onComplete?: () => void; onStart?: () => void; onUpdate?: () => void }[] = [];
    const wakes: { el: unknown; moves: number; ended: boolean }[] = [];
    const landed: number[] = [];
    const sprite = (x: number, y: number) => ({ x, y, displayHeight: 150, getData: () => "longbo" });
    const at: Record<string, number> = { "enemy-0": 700, "enemy-1": 900 };
    const self: Record<string, unknown> = {
      _spellOn: true,
      _spell: { beginCast() {} },
      _cast: { arch: "projectile_aoe", skillId: "longbo.arrow-rain", char: "longbo", element: "wind", usedFlight: false, recipe: { tune: { travelMs: 360 } }, speed: 1 },
      sprites: new Map([["ally-0", sprite(100, 600)], ["enemy-0", sprite(700, 300)], ["enemy-1", sprite(900, 340)]]),
      _slot: (id: string) => ({ x: at[id] ?? 100, footY: id === "enemy-1" ? 340 : 300, bodyH: 150 }),
      _bowAt: () => ({ x: 120, y: 520 }),
      _landAt: (s: { x: number }) => landed.push(s.x),
      _ensureArrowTexture() {},
      textures: { exists: () => true, get: () => ({ getSourceImage: () => ({ height: 32 }) }) },
      add: { image: (x: number, y: number) => {
        const m = { x, y, rot: 0 };
        images.push(m);
        const img = { setOrigin: () => img, setScale: () => img, setRotation: (r: number) => { m.rot = r; return img; }, setDepth: () => img, setTint: () => img,
          setBlendMode: () => img, setAlpha: () => img, destroy() {} };
        return img;
      } },
      tweens: { add: (t: (typeof tweens)[number]) => tweens.push(t) },
      _arrowImages: BattleSpriteSceneClass.prototype._arrowImages,
      _fx: { el: { wake: (_x: number, _y: number, el: unknown) => { const w = { el, moves: 0, ended: false }; wakes.push(w); return { objs: [], move: () => { w.moves++; }, end: () => { w.ended = true; } }; } } },
    };
    BattleSpriteSceneClass.prototype.fireProjectile.call(self, "ally-0", targets[0], "arrow", null, 1, targets);
    return { images, tweens, wakes, landed };
  }

  it("one arrow goes up, then a shower falls irregularly over the whole enemy line, all in the rain's time, and all land at once", () => {
    const { images, tweens, wakes, landed } = rain(["enemy-0", "enemy-1"]);
    expect(images, "one up, RAIN_PER_TARGET for each of the two").toHaveLength(1 + 2 * RAIN_PER_TARGET);
    expect(RAIN_PER_TARGET).toBeGreaterThanOrEqual(9);
    // 2026-10-11, the developer: a formless trail of the element behind every arrow - the shot's wake
    expect(wakes, "a wake of his element behind every falling arrow").toHaveLength(2 * RAIN_PER_TARGET);
    expect(wakes.every((w) => w.el === "wind")).toBe(true);
    // round 8, the developer: "one arrow upward, roughly over the middle of the enemies" (it went straight up)
    expect(tweens[0]!.x, "the first flies over the middle of the enemies").toBeCloseTo((700 + 900) / 2, 6);
    expect(images[0]!.rot, "pointing there").toBeCloseTo(Math.atan2((tweens[0]!.y as number) - 520, 800 - 120), 6);
    expect(tweens[0]!.y, "and leaves the picture").toBeLessThan(0);
    const falls = tweens.slice(1, 1 + 2 * RAIN_PER_TARGET);
    expect(falls.every((t) => (t.y as number) > images[1]!.y), "they fall").toBe(true);
    const ends = falls.map((t) => (t.delay ?? 0) + t.duration);
    expect(Math.max(...ends), "the last within the rain's own time").toBeCloseTo(RAIN_TOTAL_MS, 6);
    expect(Math.max(...ends), "longer than a volley").toBeGreaterThan(360 * 1.5);
    // round 8: "then arrows fall FAST on the enemies FROM ABOVE" - steep, and each one quick
    const slants = images.slice(1).map((m) => Math.abs((m.rot * 180) / Math.PI));
    expect(slants.every((d) => d > 75 && d < 90), "from above, steep").toBe(true);
    expect(new Set(slants.map((d) => d.toFixed(2))).size, "each at its own slant").toBeGreaterThan(5);
    const shower = RAIN_TOTAL_MS * (1 - RAIN_UP_FRAC);
    expect(falls.every((t) => t.duration <= shower * 0.4 + 1e-6), "each falls fast").toBe(true);
    // 2026-10-11: over one rectangle from left of the first enemy to right of the last - the gap between them too
    const xs = falls.map((t) => t.x as number);
    expect(Math.min(...xs), "past the leftmost").toBeLessThan(700);
    expect(Math.max(...xs), "past the rightmost").toBeGreaterThan(900);
    expect(xs.filter((x) => x > 740 && x < 860).length, "into the gap between them").toBeGreaterThanOrEqual(3);
    expect(new Set(ends.map((e) => Math.round(e))).size, "landing at their own moments").toBeGreaterThan(8);
    falls.forEach((t) => t.onUpdate?.());
    expect(wakes.every((w) => w.moves === 1), "each wake follows its arrow").toBe(true);
    const order = falls.map((t, i) => [ends[i]!, t] as const).sort((p, q) => p[0] - q[0]);
    order.slice(0, -1).forEach(([, t]) => t.onComplete!());
    expect(landed, "nothing lands before the last arrow").toEqual([]);
    order.at(-1)![1].onComplete!();
    expect(landed.sort(), "every target at once").toEqual([700, 900]);
    expect(wakes.every((w) => w.ended), "and every wake ended").toBe(true);
  });

  it("one enemy left still gets a rain, not a single arrow", () => {
    const { images, tweens } = rain(["enemy-0"]);
    expect(images).toHaveLength(1 + RAIN_PER_TARGET);
    expect(tweens.slice(1).every((t) => (t.delay ?? 0) > 0), "falling after the arrow went up").toBe(true);
  });
});

describe("the spells with a look of their own", () => {
  const slotAt = (x: number, y: number) => ({ x, gx: x, footY: y + 75, bodyY: y, bodyH: 150, k: 1, depth: y });
  const circles: string[] = [];
  let waits: number[] = [];
  function castSpecial(casterChar: string, skillId: string) {
    const drawn: string[] = [];
    waits = [];
    const units = [
      { id: "ally-0", side: "ally", dead: false },
      { id: "enemy-0", side: "enemy", dead: false }, { id: "enemy-1", side: "enemy", dead: false },
    ];
    const self = {
      _spellOn: true, _spellOverrides: null, _pendingSpellHits: new Set(),
      sprites: new Map(units.map((u) => [u.id, { getData: () => casterChar }])),
      lastUnits: units,
      _slot: (id: string) => (id === "ally-0" ? slotAt(300, 600) : slotAt(id === "enemy-0" ? 700 : 900, 300)),
      _farSlots: () => [slotAt(700, 300), slotAt(900, 300)],
      _ownSlots: () => [slotAt(300, 600)],
      _above: BattleSpriteSceneClass.prototype._above,
      _unitOf: (id: string) => units.find((u) => u.id === id) ?? null,
      // where a take's shot leaves the caster (bowDraw.ts launchAt): a point of its own, known here by its numbers
      _bowAt: (_id: string, s: { x: number; footY: number }) => ({ x: s.x + 11, y: s.footY - 99, k: 1, depth: 600 }),
      time: { delayedCall: (ms: number, fn: () => void) => { waits.push(Math.round(ms)); fn(); } },
      _spell: {
        tintFor: () => 0xffffff, beginCast() {}, castAt: () => circles.push(casterChar), reachOver: () => 0,
        shockwaveFrom: () => drawn.push("ring"), columnAt: () => drawn.push("column"),
      },
      _fx: {
        pace: 1,
        airWave: (_f: unknown, far: unknown[]) => drawn.push(`air wave over ${far.length}`),
        airSweep: (far: unknown[], d: number, from?: { x: number; y: number } | null) => drawn.push(`air sweep over ${far.length} in ${Math.round(d)}${from ? ` from ${from.x},${from.y}` : ""}`),
        stamp: () => drawn.push("stamp"),
        pinch: () => drawn.push("pinch"),
        mon: {
          skullRings: (far: unknown[], ms: number) => drawn.push(`skulls round ${far.length} for ${Math.round(ms)}`),
          hit: (_s: unknown, kit: string) => drawn.push(kit),
          drain: (_c: unknown, far: unknown[], outMs: number) => drawn.push(`drain over ${far.length}, lines arriving at ${Math.round(outMs)}`),
        },
        elementWave: (_f: unknown, far: unknown[]) => drawn.push(`element wave over ${far.length}`),
        darkPool: () => drawn.push("dark pool"),
        celestial: (at: { x: number; y: number }, far: unknown[], el: string) => drawn.push(`${el} body at ${Math.round(at.x)},${Math.round(at.y)} over ${far.length}`),
      },
    };
    BattleSpriteSceneClass.prototype.spellCast.call(self, "ally-0", skillId, 1);
    return drawn;
  }

  // round 5, the developer: a battle cry is its circling symbols and one wave of arrows, nothing else
  it("a battle cry draws no cast circle; a blessing and an attack still do", () => {
    circles.length = 0;
    castSpecial("mesna", "mesna.war-roar");
    castSpecial("hanca", "hanca.rally-cry");
    castSpecial("feekin", "feekin.war-cry");
    expect(circles, "no circle for the three cries").toEqual([]);
    castSpecial("lena", "lena.blessing");
    castSpecial("memfis", "memfis.air-slash");
    expect(circles).toEqual(["lena", "memfis"]);
  });

  // 2026-10-08: Memfis 2's one wave reaches the line by f45. 2026-10-11, the developer: "out of the very point where he
  // cuts the air with his sword, straight at the enemies" - it leaves his cut (f33) from the take's own point (_bowAt)
  it("Memfis 2 sends his air wave out of his cut at the line, Grayet 3 rolls his element over it - not the ring", () => {
    const take = 1304;
    expect(castSpecial("memfis", "memfis.air-slash")).toEqual([`air sweep over 2 in ${Math.round((take * 12) / 60)} from 311,576`]);
    expect(waits, "from his cut").toEqual([Math.round((take * 33) / 60)]);
    expect(castSpecial("grayet", "grayet.arcane-wave")).toEqual(["element wave over 2"]);
    // 2026-10-08: the knight's drain - lines out arriving at his hit (f30 of his 60-frame take)
    expect(castSpecial("deathknight", "deathknight.soul-harvest"), "the drain, not the ring").toEqual([`drain over 2, lines arriving at ${Math.round((1304 * 30) / 60)}`]);
  });

  // round 3: Mohan 3's body of his element appears in the middle of the map, between the two sides
  it("Mohan 3 and witch 3 stand their columns in pools of dark; Mohan's open a body of his element between the sides first", () => {
    // round 5: above both rows' heads - Mohan at 300,600, the enemies at 700 and 900 on 300 (feet 375, 150 tall,
    // heads at 225): halfway across, 0.8 of a body over the higher heads
    expect(castSpecial("mohan", "mohan.eclipse")).toEqual([`${DEFAULT_CONFIG.heroes.mohan!.element} body at 550,105 over 2`, "column", "dark pool", "column", "dark pool"]);
    // 2026-10-08: the witch's curse is skulls round every enemy, no column. 2026-10-11 (the developer: "they spin as
    // she casts, then explode darkly - only then the damage"): they spin until her hit's own moment and burst there -
    // no separate blow drawn at the recipe's castMs
    const take = swingDurationMs("witch", "enemy", "witch.dark-curse", false)!;
    expect(castSpecial("witch", "witch.dark-curse")).toEqual([`skulls round 2 for ${Math.round(take * (32 / 60))}`]);
  });

  // 2026-10-08: the drain is drawn from his cast (spellCast -> monsterFx drain), not as the blow lands
  it("the death knight's blow lands without the old soul stream", () => {
    const streams: number[] = [];
    const landed: string[] = [];
    const units = [{ id: "enemy-0", side: "enemy" }, { id: "ally-0", side: "ally" }, { id: "ally-1", side: "ally" }];
    const self = {
      _pendingSpellHits: new Set(["ally-0", "ally-1"]),
      _cast: { casterId: "enemy-0", char: "deathknight", skillId: "deathknight.soul-harvest", usedStrike: false, recipe: null, element: "dark", tint: 0x8000ff, speed: 1 },
      _spell: { beginCast() {} },
      _fx: { pace: 1, afterSplash() {}, soulStream: () => streams.push(1) },
      _unitOf: (id: string) => units.find((u) => u.id === id),
      _slot: (id: string) => (id === "enemy-0" ? slotAt(800, 300) : slotAt(id === "ally-0" ? 300 : 500, 600)),
      _landAt: (_s: unknown, c: { skillId: string }) => landed.push(c.skillId),
    };
    BattleSpriteSceneClass.prototype._flushSpellHits.call(self);
    expect(landed, "each target lands").toHaveLength(2);
    expect(streams, "no soul stream here").toEqual([]);
  });
});

// 2026-10-07: Dagerna's knives cut across, and a take of two hits lands two cuts
// round 3: a buff carries its giver's symbols, a variant's as its base's; anyone else's none
// round 5: Lena's heal is the holy one - a variant's as hers - and the death knight's drain keeps the heal it had
describe("a heal is holy when Lena heals", () => {
  it("Lena and her variant heal holy; the death knight's drain heals his own way (round 9), anyone else as before", () => {
    const drawn: string[] = [];
    const sanlyn = ELEMENTAL_VARIANTS.find((x) => x.base === "lena")!.id;
    const chars: Record<string, string> = { "ally-0": "lena", "ally-1": sanlyn, "enemy-0": "deathknight", "enemy-1": "mohan" };
    const self = {
      _spellOn: true,
      sprites: new Map(Object.entries(chars).map(([id, c]) => [id, { getData: () => c }])),
      _slot: (id: string) => ({ id }),
      _healsHoly: BattleSpriteSceneClass.prototype._healsHoly,
      _healerArt: BattleSpriteSceneClass.prototype._healerArt,
      _fx: { pace: 1, heal: (s: { id: string }, dk: boolean) => drawn.push(`heal ${s.id}${dk ? " dk" : ""}`), holyHeal: (s: { id: string }) => drawn.push(`holy ${s.id}`) },
    };
    BattleSpriteSceneClass.prototype.spellEffects.call(self, [
      { kind: "heal", id: "ally-2", from: "ally-0" },
      { kind: "heal", id: "ally-3", from: "ally-1" },
      { kind: "heal", id: "enemy-0", from: "enemy-0" },
      { kind: "heal", id: "enemy-1", from: "enemy-1" },
    ], 1);
    expect(drawn).toEqual(["holy ally-2", "holy ally-3", "heal enemy-0 dk", "heal enemy-1"]);
  });
});

describe("a buff's symbols are its giver's", () => {
  it("Lena's blessing sends shield and sword round every fighter it buffed; a buff from a fighter with no symbols, none", () => {
    const calls: { id: string; nth: number; sym: unknown }[] = [];
    const chars: Record<string, string> = { "ally-0": "mesna", "ally-1": "lena", "ally-2": "zombie" };
    const self = {
      _spellOn: true,
      sprites: new Map(Object.entries(chars).map(([id, c]) => [id, { getData: () => c }])),
      _slot: (id: string) => ({ id }),
      _symbolsFrom: BattleSpriteSceneClass.prototype._symbolsFrom,
      _symbolCountFrom: BattleSpriteSceneClass.prototype._symbolCountFrom,
      _fx: { pace: 1, afterSplash() {}, buff: (s: { id: string }, _st: string, nth: number, _of: number, sym: unknown) => calls.push({ id: s.id, nth, sym }) },
    };
    BattleSpriteSceneClass.prototype.spellEffects.call(self, [
      { kind: "buff", id: "ally-0", stat: "atk", from: "ally-1" },
      { kind: "buff", id: "ally-0", stat: "def", from: "ally-1" },
      { kind: "buff", id: "ally-2", stat: "atk", from: "ally-1" },
      { kind: "buff", id: "ally-1", stat: "spd", from: "ally-2" },
    ], 1);
    expect(calls).toEqual([
      { id: "ally-0", nth: 0, sym: ["fx_sym_shield", "fx_sym_sword"] },
      { id: "ally-0", nth: 1, sym: ["fx_sym_shield", "fx_sym_sword"] },
      { id: "ally-2", nth: 0, sym: ["fx_sym_shield", "fx_sym_sword"] },
      { id: "ally-1", nth: 0, sym: null },
    ]);
  });

  it("an elemental variant gives its base's", () => {
    const v = ELEMENTAL_VARIANTS.find((x) => x.base === "hanca")!;
    const self = { sprites: new Map([["ally-0", { getData: () => v.id }]]) };
    expect(BattleSpriteSceneClass.prototype._symbolsFrom.call(self, "ally-0")).toEqual(["fx_sym_cannon"]);
  });
});

// 2026-10-08, round 5: Ryass 3 is two hits - the wave in, then the wave out - each landing as the battle lands it
describe("Ryass 3's two hits", () => {
  it("each hit lands on every target it struck: the wave in lighter (its element's splash), the wave out the big burst", () => {
    const drawn: string[] = [];
    const units = [{ id: "ally-0", side: "ally" }, { id: "enemy-0", side: "enemy" }, { id: "enemy-1", side: "enemy" }];
    const slotAt = (x: number) => ({ x, gx: x, footY: 300, bodyY: 225, bodyH: 150, k: 1, depth: 300 });
    const self: Record<string, unknown> = {
      _spellOn: true,
      _pendingSpellHits: new Set<string>(),
      _cast: { casterId: "ally-0", char: "ryass", skillId: "ryass.glacial-burst", arch: "projectile_aoe", element: "ice", tint: 1, recipe: null, speed: 1, hits: 2, strikeN: 0, usedStrike: false },
      _spell: { beginCast() {}, impactAt: () => drawn.push("burst") },
      _fx: { pace: 1, critFlash() {}, el: { hit: (_s: unknown, el: string, size: string) => { drawn.push(`${el} ${size}`); return true; } } },
      _unitOf: (id: string) => units.find((u) => u.id === id),
      _slot: (id: string) => slotAt(id === "ally-0" ? 100 : id === "enemy-0" ? 600 : 800),
    };
    self._landAt = BattleSpriteSceneClass.prototype._landAt;
    const hit = () => {
      BattleSpriteSceneClass.prototype.spellStrike.call(self, ["enemy-0", "enemy-1"]);
      BattleSpriteSceneClass.prototype._flushSpellHits.call(self);
    };
    hit();
    expect(drawn, "the wave in: a middle splash of ice on each, no burst").toEqual(["ice m", "ice m"]);
    drawn.length = 0;
    hit();
    expect(drawn, "the wave out: the burst on each").toEqual(["burst", "ice m", "burst", "ice m"]);
    drawn.length = 0;
    hit();
    expect(drawn, "a third strike draws nothing - the cast is used up").toEqual([]);
  });
});

// round 3: every landing ends in a splash of the attacker's element, as strong as what struck it
describe("the after-splash", () => {
  const slotAt = (x: number) => ({ x, gx: x, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 });
  const splashes = (char: string, skillId: string, element: string, crit = false) => {
    const got: [string | null, number][] = [];
    const self = {
      _spell: { beginCast() {}, slashAt() {}, impactAt() {} },
      _fx: {
        pace: 1, cut() {}, slashMarks() {}, blunt() {}, pierce() {}, critFlash() {},
        afterSplash: (_s: unknown, el: string | null, _t: number, power: number) => got.push([el, power]),
      },
    };
    BattleSpriteSceneClass.prototype._landAt.call(self, slotAt(700), { char, skillId, element, tint: 1, speed: 1, recipe: null }, slotAt(100), crit);
    return got;
  };

  it("in the attacker's element: a fist the strongest, an arrow the faintest, a spell none", () => {
    expect(splashes("dagerna", "dagerna.elbow-smash", "dark")).toEqual([["dark", AFTER_SPLASH.blunt]]);
    expect(splashes("mesna", "mesna.axe-swing", "earth")).toEqual([["earth", AFTER_SPLASH.cut]]);
    expect(splashes("flena", "flena.quick-shot", "wind")).toEqual([["wind", AFTER_SPLASH.pierce]]);
    expect(splashes("grayet", "grayet.arcane-bolt", "light")).toEqual([]);
    expect(splashes("dagerna", "dagerna.elbow-smash", "dark", true)[0]![1], "a crit splashes harder").toBeGreaterThan(AFTER_SPLASH.blunt);
  });

  // 2026-10-08, round 5, the developer: "Feekin's impacts after the fists a little smaller"
  it("Feekin's fists splash smaller than a fist's: a middle splash, even on a crit", () => {
    for (const skill of ["feekin.iron-fist", "feekin.fist-flurry"]) {
      const [[el, power]] = splashes("feekin", skill, "fire") as [[string, number]];
      expect(el).toBe("fire");
      expect(power, skill).toBeCloseTo(AFTER_SPLASH.blunt * 0.7, 6);
      expect(power, "under the large splash (afterSplash: 0.95)").toBeLessThan(0.95);
      expect(splashes("feekin", skill, "fire", true)[0]![1], "a crit too").toBeLessThan(0.95);
    }
  });

  it("Feekin's four fists: four splashes, one after each", () => {
    const got: number[] = [];
    const self: Record<string, unknown> = {
      _pendingSpellHits: new Set(["enemy-0"]),
      _cast: { casterId: "ally-0", char: "feekin", skillId: "feekin.fist-flurry", element: "fire", tint: 1, usedStrike: false, hits: 4, strikeN: 0, recipe: null, speed: 1 },
      _spell: { beginCast() {}, impactAt() {} },
      _fx: { pace: 1, blunt() {}, critFlash() {}, afterSplash: () => got.push(1) },
      _unitOf: (id: string) => ({ side: id.startsWith("ally") ? "ally" : "enemy" }),
      _slot: (id: string) => slotAt(id === "enemy-0" ? 700 : 100),
      _landAt: BattleSpriteSceneClass.prototype._landAt,
    };
    for (let i = 0; i < 4; i++) {
      (self._pendingSpellHits as Set<string>).add("enemy-0");
      BattleSpriteSceneClass.prototype._flushSpellHits.call(self);
    }
    expect(got).toHaveLength(4);
  });
});

describe("a take of several hits lands each of them", () => {
  const slotAt = (x: number) => ({ x, gx: x, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 });

  it("a cast of two hits lands both, each as its own; a later tick lands nothing", () => {
    const landed: number[] = [];
    const self: Record<string, unknown> = {
      _pendingSpellHits: new Set(["enemy-0"]),
      _cast: { casterId: "ally-0", char: "dagerna", skillId: "dagerna.twin-fangs", usedStrike: false, hits: 2, strikeN: 0, recipe: null, speed: 1 },
      _spell: { beginCast() {} },
      _fx: null,
      _unitOf: (id: string) => ({ side: id.startsWith("ally") ? "ally" : "enemy" }),
      _slot: (id: string) => slotAt(id === "enemy-0" ? 700 : 100),
      _landAt: (_s: unknown, _c: unknown, _f: unknown, _crit: boolean, nth: number) => landed.push(nth),
    };
    const flush = () => BattleSpriteSceneClass.prototype._flushSpellHits.call(self);
    flush();
    (self._pendingSpellHits as Set<string>).add("enemy-0");
    flush();
    (self._pendingSpellHits as Set<string>).add("enemy-0");
    flush();
    expect(landed, "the first hit, the second, and not the tick").toEqual([0, 1]);
  });
});

describe("a crit lands bigger and brighter", () => {
  const slotAt = (x: number) => ({ x, gx: x, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 });

  it("the landing is told which of its targets were critted", () => {
    const landed: [number, boolean][] = [];
    const self = {
      _pendingSpellHits: new Set(["enemy-0", "enemy-1"]),
      _cast: { casterId: "ally-0", char: "mesna", skillId: "mesna.axe-swing", usedStrike: false, critIds: new Set(["enemy-1"]), recipe: null, speed: 1 },
      _spell: { beginCast() {} },
      _fx: null,
      _unitOf: (id: string) => ({ side: id.startsWith("ally") ? "ally" : "enemy" }),
      _slot: (id: string) => slotAt(id === "enemy-0" ? 700 : 900),
      _landAt: (s: { x: number }, _c: unknown, _f: unknown, crit: boolean) => landed.push([s.x, crit]),
    };
    BattleSpriteSceneClass.prototype._flushSpellHits.call(self);
    expect(landed).toEqual([[700, false], [900, true]]);
  });

  it("a shot remembers its crits until it lands", () => {
    const cast: { arch: string; usedStrike: boolean; critIds?: Set<string> } = { arch: "projectile", usedStrike: false };
    const self = { _spellOn: true, _spell: {}, _cast: cast, _pendingSpellHits: new Set() };
    BattleSpriteSceneClass.prototype.spellStrike.call(self, ["enemy-0"], ["enemy-0"]);
    expect([...cast.critIds!]).toEqual(["enemy-0"]);
    expect(self._pendingSpellHits.size, "a flying blow still lands on arrival, not here").toBe(0);
  });

  it("a crit adds a white flash over whatever the blow draws; a normal blow does not", () => {
    const run = (crit: boolean) => {
      const drawn: string[] = [];
      const self = {
        _spell: { beginCast() {}, impactAt: (_s: unknown, _e: unknown, _t: unknown, c: boolean) => drawn.push(`burst${c ? " (crit size)" : ""}`) },
        _fx: { pace: 1, afterSplash() {}, critFlash: () => drawn.push("crit flash") },
      };
      BattleSpriteSceneClass.prototype._landAt.call(self, slotAt(700), { char: "grayet", skillId: "grayet.arcane-bolt", speed: 1 }, slotAt(100), crit);
      return drawn;
    };
    expect(run(true)).toEqual(["burst (crit size)", "crit flash"]);
    expect(run(false)).toEqual(["burst"]);
  });
});

// Round 6, the developer: Try Spells drew a variant in its base's colours under
// another hero's aura. Its Reset fields a new team on the SAME scene, ally-0 to
// ally-3 again, and the sprite made for the slot's first hero - its recolour
// and its aura set once, at creation - stayed.
describe("BattleSpriteScene.syncUnits() - a unit id that comes back as another character", () => {
  const VIEW = defaultViewFor("mohan", "ally");
  const KEY = sheetKey("mohan", "idle", VIEW); // a variant draws its base's sheet
  const unitAs = (char: string) => ({
    id: "ally-0", char, view: VIEW, x: 10, y: 20, scale: 1, feetOf: 0.9, dead: false,
    sheetUrl: "", frameWidth: 1, frameHeight: 1, frames: 1, frameRate: 1, key: KEY, side: "ally",
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function stage(): { scene: any; made: any[]; quads: any[] } {
    const scene = makeScene();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const made: any[] = [], quads: any[] = [];
    scene.ready.add(KEY);
    scene._rampReady = true;
    scene._auraReady = true;
    scene.textures = { exists: () => true }; // every mask already loaded
    scene._ensureShadow = () => {}; // auras only: no shadow among the images counted as quads
    scene.add = {
      sprite: () => {
        const s = makeMockSprite(KEY, null);
        s.pipelines = [] as unknown[];
        s.setPipeline = (name: string, data: unknown) => { s.pipelines.push([name, data]); return s; };
        s.destroyed = false;
        s.destroy = () => { s.destroyed = true; };
        made.push(s);
        return s;
      },
      image: () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const q: any = { destroyed: false, setBlendMode: () => q, destroy: () => { q.destroyed = true; } };
        q.setPipeline = (_n: string, data: unknown) => { q.data = data; return q; };
        quads.push(q);
        return q;
      },
    };
    return { scene, made, quads };
  }

  it("Mohan's slot taken by Dohan: a new sprite with Dohan's recolour and Dohan's aura, the old ones gone", async () => {
    // @ts-expect-error - a plain JS module, no declaration file
    const { RAMP_PIPELINE } = await import("./rampPipeline"); // after the Phaser stub above
    expect(rampFor("mohan"), "a base runs no recolour").toBeFalsy();
    expect(rampFor("nightveil"), "Dohan is recoloured").toBeTruthy();
    expect(auraFor("nightveil")?.element).not.toBe(auraFor("mohan")?.element);

    const { scene, made, quads } = stage();
    scene.syncUnits([unitAs("mohan")], null);
    expect(made.length).toBe(1);
    expect(made[0].pipelines, "Mohan himself is drawn as he is").toEqual([]);
    const mohanQuads = scene.auras.get("ally-0");

    scene.syncUnits([unitAs("nightveil")], null);
    expect(made.length, "Dohan gets a sprite of his own").toBe(2);
    expect(made[0].destroyed, "Mohan's sprite is gone").toBe(true);
    expect(scene.sprites.get("ally-0")).toBe(made[1]);
    expect(made[1].pipelines).toEqual([[RAMP_PIPELINE, rampFor("nightveil")]]);
    expect(mohanQuads.every((q: { destroyed: boolean }) => q.destroyed), "Mohan's aura is gone").toBe(true);

    // Dohan's aura is the one a fight that fields him from the start draws
    const fresh = stage();
    fresh.scene.syncUnits([unitAs("nightveil")], null);
    const auraOf = (qs: { data: { colors: unknown } }[]) => qs.map((q) => q.data.colors);
    expect(auraOf(scene.auras.get("ally-0"))).toEqual(auraOf(fresh.scene.auras.get("ally-0")));
    expect(auraOf(scene.auras.get("ally-0"))).not.toEqual(auraOf(mohanQuads));
    expect(quads.length).toBe(4);
  });

  it("the same character on the next sync keeps its sprite and its aura", () => {
    const { scene, made, quads } = stage();
    scene.syncUnits([unitAs("nightveil")], null);
    scene.syncUnits([unitAs("nightveil")], null);
    expect(made.length).toBe(1);
    expect(made[0].destroyed).toBe(false);
    expect(quads.length).toBe(2);
  });
});

// 2026-10-08, the developer's night list: Memfis, Mesna and Dagerna draw their own cuts, hit by hit
describe("a blade draws its own cuts", () => {
  const slot = { x: 700, gx: 700, footY: 375, bodyY: 300, bodyH: 150, k: 1, depth: 300 };
  function land(skillId: string, char: string, nth: number, crit = false) {
    const cuts: string[] = [];
    const splashes: number[] = [];
    const along: { element: unknown; power: unknown }[] = [];
    const self = {
      _spell: { beginCast() {}, impactAt: () => cuts.push("burst"), slashAt: () => cuts.push("half circle") },
      _fx: {
        pace: 1, el: { cut: (_s: unknown, shape: string, _t: number, o: { mirror?: boolean; angle?: number; size?: string; element?: unknown; power?: unknown }) => {
          cuts.push(`${shape}${o.mirror ? " mirrored" : ""}${o.angle ? ` ${o.angle}` : ""} ${o.size}`);
          along.push({ element: o.element, power: o.power });
        }, hit() {} },
        afterSplash: (_s: unknown, _e: unknown, _t: number, power: number) => splashes.push(power),
        critFlash() {}, slashMarks: () => cuts.push("marks"), cut: () => cuts.push("old cut"),
      },
    };
    BattleSpriteSceneClass.prototype._landAt.call(self, slot, { skillId, char, recipe: null, element: "earth", tint: 0xd8a040, speed: 1 }, { gx: 300 }, crit, nth);
    return { cuts, splashes, along };
  }

  it("each hit its own cut, running the way the developer set out, and nothing else of a blade", () => {
    expect(land("memfis.blade-strike", "memfis", 0).cuts, "top left to bottom right").toEqual(["diag l"]);
    expect(land("memfis.crushing-slash", "memfis", 0).cuts, "a cross").toEqual(["cross l"]);
    expect(land("mesna.axe-swing", "mesna", 0).cuts, "top right to bottom left").toEqual(["diag mirrored l"]);
    expect([0, 1].map((n) => land("mesna.axe-swing", "mesna", n, true).cuts[0]), "its crit: right to left, left to right").toEqual(["flat mirrored l", "flat l"]);
    expect([0, 1].map((n) => land("mesna.rending-cleave", "mesna", n).cuts[0])).toEqual(["flat mirrored l", "flat l"]);
    expect([0, 1, 2].map((n) => land("mesna.rending-cleave", "mesna", n, true).cuts[0]), "its crit: and from the top down").toEqual(["flat mirrored l", "flat l", "flat 90 l"]);
    expect([0, 1].map((n) => land("dagerna.twin-fangs", "dagerna", n).cuts[0]), "Dagerna 1: small").toEqual(["flat mirrored s", "flat s"]);
    expect([0, 1].map((n) => land("dagerna.shadow-rend", "dagerna", n).cuts[0]), "Dagerna 3: big").toEqual(["flat mirrored l", "flat l"]);
  });

  // round 5, the developer: "the element's effect along the wound on both sides of the line, not the whole picture of
  // the effect - today at Mesna earth a whole rock jumps out"
  it("its element goes along the cut, not as a painted burst over the body", () => {
    const m = land("mesna.axe-swing", "mesna", 0);
    expect(m.along).toEqual([{ element: "earth", power: AFTER_SPLASH.cut }]);
    expect(m.splashes, "no after-splash - the rock").toEqual([]);
  });

  it("Dagerna 1 splashes smaller, 3 bigger; a variant cuts as its base; a blade without a row keeps its old look", () => {
    expect(land("dagerna.twin-fangs", "dagerna", 0).along[0]!.power as number).toBeLessThan(land("dagerna.shadow-rend", "dagerna", 0).along[0]!.power as number);
    expect(land("embergern.twin-fangs", "embergern", 0).cuts, "a variant cuts as its base").toEqual(["flat mirrored s"]);
    expect(land("mohan.moon-slash", "mohan", 0).cuts, "Mohan's half circle stays").toEqual(["half circle"]);
  });
});

// 2026-10-12: Battle.svelte holds a shot's hit until the scene says the shot has landed (shotLanding.test.ts) -
// so every way out of fireProjectile tells it, once: the arrow's arrival, a spell's flight landing, nothing to fly
describe("a shot tells Battle when it has landed", () => {
  const slot = (id: string) => ({ id, x: id === "ally-0" ? 100 : 800, gx: 0, footY: 600, bodyY: 525, bodyH: 150, k: 1, depth: 600 });
  function scene(over: Record<string, unknown> = {}) {
    const tweens: { onComplete?: () => void }[] = [];
    const sprite = { x: 0, y: 0, displayHeight: 150, getData: () => "longbo" };
    const self: Record<string, unknown> = {
      sprites: new Map([["ally-0", sprite], ["enemy-0", sprite]]),
      _charge: null, _spellOn: false, _spell: null, _cast: null, _fx: null,
      _slot: slot, _bowAt: (_id: string, s: unknown) => s,
      _ensureArrowTexture() {},
      textures: { exists: () => true, get: () => ({ getSourceImage: () => ({ height: 32 }) }) },
      _arrowImages: () => [{ x: 0, y: 0, destroy() {} }],
      _shotStreak: () => null,
      tweens: { add: (cfg: { onComplete?: () => void }) => { tweens.push(cfg); } },
      ...over,
    };
    return { self, tweens };
  }
  const fire = (self: Record<string, unknown>, onLand: () => void) =>
    BattleSpriteSceneClass.prototype.fireProjectile.call(self, "ally-0", "enemy-0", "arrow", null, 1, ["enemy-0"], onLand, []);

  it("an arrow lands when its flight ends, not when it is loosed", () => {
    const { self, tweens } = scene();
    let told = 0;
    fire(self, () => told++);
    expect(told, "told at the shot").toBe(0);
    expect(tweens.length).toBe(1);
    tweens[0]!.onComplete!();
    expect(told).toBe(1);
  });

  it("nothing to fly between - a DOM-only figure - lands at once", () => {
    const { self } = scene({ sprites: new Map() });
    let told = 0;
    fire(self, () => told++);
    expect(told).toBe(1);
  });

  it("a spell's flight lands with its first landing drawn, once", () => {
    const cast = { casterId: "ally-0", arch: "projectile", char: "grayet", skillId: "grayet.arcane-bolt", usedFlight: false, recipe: { tune: { travelMs: 360 } }, element: null, tint: 0xffffff, speed: 1 };
    let flightLand: (() => void) | null = null;
    const { self } = scene({
      _spellOn: true, _cast: cast,
      _spell: { beginCast() {}, muzzleOf: (s: unknown) => s, aimAt: (s: unknown) => s, launch: (_m: unknown, _a: unknown, _k: unknown, _e: unknown, _t: unknown, _s: unknown, arrive: () => void) => { flightLand = arrive; } },
    });
    // the scene's own _landAt, with the drawing stubbed out after its first line
    self._landAt = function (this: unknown, s: unknown, c: { onLand?: (() => void) | null }) {
      if (c.onLand) { const f = c.onLand; c.onLand = null; f(); }
    };
    self._spellFlight = BattleSpriteSceneClass.prototype._spellFlight;
    let told = 0;
    BattleSpriteSceneClass.prototype.fireProjectile.call(self, "ally-0", "enemy-0", "bolt", null, 1, ["enemy-0"], () => told++, []);
    expect(told, "told at the shot").toBe(0);
    flightLand!();
    expect(told).toBe(1);
  });

  it("the scene's _landAt is what tells a spell's flight landing", () => {
    const src = BattleSpriteSceneClass.prototype._landAt.toString();
    expect(src).toMatch(/cast\.onLand/);
  });
});
