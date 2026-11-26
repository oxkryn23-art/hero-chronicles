/**
 * CombatHudScene — a headless test of the Phaser SCENE CLASS itself, not its
 * .svelte wrapper (which needs a real WebGL context jsdom has none of — see
 * settingsStore.test.ts's own comment: "no Phaser scene in this project has
 * unit tests"). This file is the one exception, and only because
 * CombatHudScene's own architecture happens to make it possible with zero
 * rendering at all — verified by reading Phaser's own source before relying
 * on it (node_modules/phaser/src/scene/{Scene,Systems}.js): a Scene's
 * constructor only assigns plain fields (`this.sys = new Systems(this,
 * config)`; every other injected property — `this.add`, `this.cameras`,
 * `this.textures`, ... — is DECLARED but left `undefined` until the
 * SceneManager actually boots it into a live Game) — no renderer/canvas/DOM
 * access happens at construction time.
 *
 * What that buys us:
 *   - `hudHotzones()` is a plain, exported, pure function — no Scene
 *     instance needed at all.
 *   - `clickHotzone(id)` for every id EXCEPT "gear" (auto/instakill/speedN/
 *     skillN) does nothing but read `this.data0` (set by `init()`, itself
 *     pure field assignment) and call a callback — never touches
 *     `this.add`/`this.cameras`/`this.textures`. So `new CombatHudScene()`
 *     + `.init(data)` + `.clickHotzone(id)` is safe to call directly here.
 *   - "gear" (opens the Pause window: `openPause()` -> `buildPauseWindow()`
 *     -> `this.cameras.main.width`, `this.add.container`, text/graphics
 *     objects) DOES touch rendering — genuinely out of reach here, same
 *     limitation as every other Phaser scene in this project. Not tested.
 *   - Likewise `refreshSkills()`/`refreshAuto()`/`buildHud()` (anything
 *     that actually DRAWS something) are out of reach for the same reason.
 *
 * Scope, precisely: this file verifies CombatHudScene.js's own contract
 * with its caller — which callback fires for which click, and whether it's
 * conditional on anything — matching what the (now-deleted) old DOM panel's
 * tests actually verified underneath the DOM (the developer's own framing:
 * the tests cover not the DOM panel but the communication contract: onSubmit,
 * onToggleAuto, onSpeed).
 *
 * What this file CANNOT verify, and does not attempt to: Battle.svelte's OWN
 * pickSkill()/hudSkillClick() guard logic (busy/battle-status/pendingCast/
 * cooldown/locked-slot checks) — that logic lives in Battle.svelte, not in
 * CombatHudScene.js, and has NO remaining jsdom-testable entry point once
 * .skillbar is gone (CombatHudScene.svelte's own no-WebGL fallback means
 * Battle.test.ts's render() never reaches a real Phaser canvas either).
 * See the "skillN: calls onSkillClick ... REGARDLESS of the skill's state"
 * test below for the actual, load-bearing finding this investigation
 * surfaced: CombatHudScene itself provides NO such guard on its own — every
 * click reaches the caller's callback unconditionally, and protection is
 * entirely the CALLER's responsibility. For TODAY's one real caller
 * (Battle.svelte's hudSkillClick -> pickSkill), that protection exists and
 * is correct (read directly in Battle.svelte, not re-verified here — this
 * file only proves the SCENE never duplicates or bypasses it) — but it is a
 * real, disclosed design gap for any FUTURE caller that doesn't reproduce
 * pickSkill's own guards.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { HUD_Z, ROW_TIP_GAP, rowTipAnchor } from "./hudLayers";

// Real, load-bearing environmental fact, found empirically (not documented
// anywhere): `import "phaser"` ITSELF — not constructing a Game, not even a
// Scene, the bare `import` statement — synchronously runs Phaser's own
// canvas-feature-detection at module-load time (node_modules/phaser/src/
// device/CanvasFeatures.js's `checkInverseAlpha()`, called from that file's
// own `module.exports = init();` side effect). It does
// `canvas.getContext('2d').fillStyle = ...` — jsdom's `getContext('2d')`
// returns `null` (no `canvas` npm package installed, confirmed by the
// project-wide "Not implemented: HTMLCanvasElement's getContext()" warning
// already seen in every other test run), so this throws before a single
// line of OUR code ever runs. This is why no test in this project has ever
// imported "phaser" directly before: every *Scene.svelte wrapper's own
// `await import("phaser")` sits behind a WebGL probe that always exits
// early in jsdom, so that line is simply never reached in any existing
// test. A minimal stub — just enough fake 2D-context surface for Phaser's
// own probe to run without crashing, nothing that ever actually renders
// anything — unblocks the import; the headless Scene-construction premise
// this file relies on (see below) is otherwise unaffected.
if (typeof HTMLCanvasElement !== "undefined" && !(HTMLCanvasElement.prototype as unknown as { __phaserProbeStub?: boolean }).__phaserProbeStub) {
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

// CombatHudScene.js references the GLOBAL `Phaser` (not an ES import) —
// exactly mirroring what CombatHudScene.svelte's own onMount does
// (`(globalThis as any).Phaser = Phaser`) before dynamically importing this
// file. Must happen before CombatHudScene.js is first imported/evaluated, or
// `class CombatHudScene extends Phaser.Scene` throws a ReferenceError.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let CombatHudSceneClass: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let hudHotzones: (liveWidth: number, liveHeight: number, devTools?: boolean, interactiveSkills?: boolean, showSpeedAuto?: boolean, edge?: boolean, devLose?: boolean) => Array<{ id: string; x: number; y: number; w: number; h: number }>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let GEAR: any, SPEED: any;

beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  const mod = await import("./CombatHudScene.js");
  CombatHudSceneClass = mod.CombatHudScene;
  hudHotzones = mod.hudHotzones;
  GEAR = mod.GEAR;
  SPEED = mod.SPEED;
  // Phaser is one 7 MB bundle each worker parses again: ~0.5 s idle, and past
  // the default 10 s with the web and root suites running at once.
}, 30_000);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makeScene(data: Record<string, any>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scene = new CombatHudSceneClass();
  scene.init(data);
  return scene;
}

describe("hudHotzones() — pure zone geometry, no Scene needed", () => {
  it("always includes gear, 3 speed zones, and auto — never instakill/skills by default", () => {
    const ids = hudHotzones(1200, 800).map((z) => z.id);
    expect(ids).toEqual(["gear", "speed1", "speed2", "speed3", "auto"]);
  });

  // 2026-10-08: Try Spells draws no speed row or AUTO (they stood over ally slot 1) - nothing to press there
  it("without the speed row and AUTO: no zones for them, the gear stays", () => {
    expect(hudHotzones(1200, 800, false, false, false).map((z) => z.id)).toEqual(["gear"]);
  });

  it("without them the scene builds neither, and a later AUTO or speed refresh has nothing to touch", () => {
    const built: string[] = [];
    const self: Record<string, unknown> = { data0: { showSpeedAuto: false, showTimeMap: false }, skillGroup: { setVisible() {} } };
    for (const m of ["buildGear", "buildTimeMap", "buildSpeedAuto", "buildSkillSlots", "buildInstakill", "buildDevRow2"]) self[m] = () => built.push(m);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const proto = (CombatHudSceneClass as any).prototype;
    try { proto.buildHud.call(self); } catch { /* the rest of buildHud needs a scene */ }
    expect(built).not.toContain("buildSpeedAuto");
    expect(built).toContain("buildGear");
    expect(() => proto.refreshAuto.call(self, true, true)).not.toThrow();
    expect(() => proto.refreshSpeed.call(self, 2)).not.toThrow();
  });

  // PvP only (2026-10-12): LOSE, the third in the dev row - never without
  // the dev tools, never in a battle that did not ask for it (PvE).
  it("adds the dev LOSE zone only with devTools AND the PvP opt-in, beside 1 HP and CRIT", () => {
    expect(hudHotzones(1200, 800, true, false, true, false, false).map((z) => z.id)).not.toContain("lose");
    expect(hudHotzones(1200, 800, false, false, true, false, true).map((z) => z.id)).not.toContain("lose");
    const zones = hudHotzones(1200, 800, true, false, true, false, true);
    const lose = zones.find((z) => z.id === "lose")!;
    const crit = zones.find((z) => z.id === "forcecrit")!;
    expect(lose.y).toBe(crit.y);
    expect(lose.x).toBeGreaterThanOrEqual(crit.x + crit.w);
  });

  it("adds instakill only when devTools is true", () => {
    const without = hudHotzones(1200, 800, false, false).map((z) => z.id);
    const withDev = hudHotzones(1200, 800, true, false).map((z) => z.id);
    expect(without).not.toContain("instakill");
    expect(withDev).toContain("instakill");
  });

  it("adds sethp1 + forcecrit only when devTools is true, as a second row directly above instakill", () => {
    const without = hudHotzones(1200, 800, false, false).map((z) => z.id);
    const zones = hudHotzones(1200, 800, true, false);
    expect(without).not.toContain("sethp1");
    expect(without).not.toContain("forcecrit");
    const kill = zones.find((z) => z.id === "instakill")!;
    const hp1 = zones.find((z) => z.id === "sethp1")!;
    const crit = zones.find((z) => z.id === "forcecrit")!;
    expect(kill).toBeTruthy();
    expect(hp1).toBeTruthy();
    expect(crit).toBeTruthy();
    // Above the kill row (smaller y = higher on screen), same height as it.
    expect(hp1.y).toBeLessThan(kill.y);
    expect(hp1.y).toBe(crit.y);
    expect(hp1.h).toBe(kill.h);
    // Side by side, left to right, never overlapping.
    expect(hp1.x).toBeLessThan(crit.x);
    expect(hp1.x + hp1.w).toBeLessThanOrEqual(crit.x);
  });

  it("adds skill0/1/2 only when interactiveSkills is true (mirrors onSkillClick being set)", () => {
    const without = hudHotzones(1200, 800, false, false).map((z) => z.id);
    const withSkills = hudHotzones(1200, 800, false, true).map((z) => z.id);
    expect(without.filter((id) => id.startsWith("skill"))).toEqual([]);
    expect(withSkills.filter((id) => id.startsWith("skill"))).toEqual(["skill0", "skill1", "skill2"]);
  });

  it("gear stays pinned to its top-left margin regardless of canvas size", () => {
    const z1 = hudHotzones(800, 600).find((z) => z.id === "gear")!;
    const z2 = hudHotzones(2000, 1500).find((z) => z.id === "gear")!;
    expect(z1).toEqual({ id: "gear", x: GEAR.x, y: GEAR.y, w: GEAR.size, h: GEAR.size });
    expect(z2).toEqual(z1); // top/left-anchored — independent of live size
  });

  it("bottom-anchored zones (speed/auto/instakill/skills) track the live height, not a fixed y", () => {
    const a = hudHotzones(1200, 800, true, true);
    const b = hudHotzones(1200, 1600, true, true); // +800px of height
    const speedA = a.find((z) => z.id === "speed1")!;
    const speedB = b.find((z) => z.id === "speed1")!;
    expect(speedB.y).toBe(speedA.y + 800); // moved down by exactly the height delta
    expect(speedB.x).toBe(speedA.x); // x is left-anchored — unaffected
  });

  it("skill zones are ordered left-to-right by data index (skill0 leftmost, matching Battle.svelte's skillCircles[0]=basic attack)", () => {
    const zones = hudHotzones(1200, 800, false, true);
    const s0 = zones.find((z) => z.id === "skill0")!;
    const s1 = zones.find((z) => z.id === "skill1")!;
    const s2 = zones.find((z) => z.id === "skill2")!;
    expect(s0.x).toBeLessThan(s1.x);
    expect(s1.x).toBeLessThan(s2.x);
  });

  it("speed slots are evenly spaced left-to-right, matching SPEED.gap", () => {
    const zones = hudHotzones(1200, 800);
    const s1 = zones.find((z) => z.id === "speed1")!;
    const s2 = zones.find((z) => z.id === "speed2")!;
    const s3 = zones.find((z) => z.id === "speed3")!;
    expect(s2.x - s1.x).toBe(SPEED.w + SPEED.gap);
    expect(s3.x - s2.x).toBe(SPEED.w + SPEED.gap);
  });
});

describe("hudHotzones() — skill row on a narrow (portrait phone) canvas", () => {
  type Z = { id: string; x: number; y: number; w: number; h: number };
  const overlaps = (a: Z, b: Z) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  // The HUD lays out in the real viewport even when Battle.svelte rotates the
  // stage for portrait, so an upright phone gives it 360-414px of width.
  const narrow: Array<[number, number]> = [[360, 780], [390, 844], [414, 896]];
  for (const [w, h] of narrow) {
    it(`${w}x${h}: every skill slot is fully on screen and clear of speed/AUTO`, () => {
      const zones = hudHotzones(w, h, false, true);
      const skills = zones.filter((z) => z.id.startsWith("skill"));
      const bottomRow = zones.filter((z) => /^(speed\d|auto)$/.test(z.id));
      expect(skills).toHaveLength(3);
      for (const s of skills) {
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x + s.w).toBeLessThanOrEqual(w);
        expect(s.y).toBeGreaterThanOrEqual(0);
        for (const b of bottomRow) expect(overlaps(s, b), `${s.id} over ${b.id}`).toBe(false);
      }
      skills.slice(1).forEach((s, i) => expect(overlaps(skills[i]!, s)).toBe(false));
    });
  }

  it("where the row fits beside speed/AUTO, it is the full-size bottom-right row it always was", () => {
    // The pre-change formula: 112px slots, right-anchored 40px in, 40px up.
    const wide: Array<[number, number]> = [[1672, 941], [844, 390]];
    for (const [w, h] of wide) {
      const skills = hudHotzones(w, h, false, true).filter((z) => z.id.startsWith("skill"));
      skills.forEach((s, d) => {
        expect(s).toEqual({ id: `skill${d}`, x: w - 40 - 112 - (2 - d) * 124, y: h - 40 - 112, w: 112, h: 112 });
      });
    }
  });
});

describe("CombatHudScene() construction — proves the headless premise", () => {
  it("constructs with no Phaser.Game/WebGL/canvas anywhere", () => {
    expect(() => new CombatHudSceneClass()).not.toThrow();
  });

  it("init() is pure field assignment — no rendering touched", () => {
    const scene = makeScene({ paused: true });
    expect(scene.paused).toBe(true);
    expect(scene.confirmOpen).toBe(false); // no confirmGroup exists yet
  });
});

describe("CombatHudScene.clickHotzone() — the communication contract", () => {
  it('auto: calls onToggleAuto, unconditionally — even when locked', () => {
    // Matches this file's own comment in the scene: "Always call through —
    // never gate on autoUnlocked here ... whether a locked CLICK does
    // something is the caller's call, not this scene's."
    let calls = 0;
    const scene = makeScene({ autoUnlocked: false, onToggleAuto: () => calls++ });
    scene.clickHotzone("auto");
    expect(calls).toBe(1);
  });

  it("instakill: calls onInstakill when provided, no-ops silently when not", () => {
    let calls = 0;
    const scene = makeScene({ onInstakill: () => calls++ });
    scene.clickHotzone("instakill");
    expect(calls).toBe(1);

    const sceneNoCb = makeScene({});
    expect(() => sceneNoCb.clickHotzone("instakill")).not.toThrow();
  });

  it("sethp1: calls onSetOneHp when provided, no-ops silently when not", () => {
    let calls = 0;
    const scene = makeScene({ onSetOneHp: () => calls++ });
    scene.clickHotzone("sethp1");
    expect(calls).toBe(1);

    const sceneNoCb = makeScene({});
    expect(() => sceneNoCb.clickHotzone("sethp1")).not.toThrow();
  });

  it("forcecrit: calls onForceCrit when provided, no-ops silently when not", () => {
    let calls = 0;
    const scene = makeScene({ onForceCrit: () => calls++ });
    scene.clickHotzone("forcecrit");
    expect(calls).toBe(1);

    const sceneNoCb = makeScene({});
    expect(() => sceneNoCb.clickHotzone("forcecrit")).not.toThrow();
  });

  it("speedN: calls onSpeed with the clicked slot's own number, not a cycle off the current speed", () => {
    const got: number[] = [];
    const scene = makeScene({ onSpeed: (n: number) => got.push(n) });
    scene.clickHotzone("speed1");
    scene.clickHotzone("speed2");
    scene.clickHotzone("speed3");
    expect(got).toEqual([1, 2, 3]); // clicking the "×2" slot calls onSpeed(2) directly
  });

  it("skillN: calls onSkillClick with the data index, REGARDLESS of the skill's state — no internal gate", () => {
    // The real finding: CombatHudScene never checks skills[i].state before
    // calling through. ready/cooldown/locked only ever change the VISUAL
    // (refreshSkills' own tint/dark-overlay/padlock) — never the click
    // behavior. See this file's own header comment for what that implies.
    const got: number[] = [];
    const scene = makeScene({
      skills: [
        { state: "cooldown", turns: 2 },
        { state: "locked" },
        { state: "ready", label: "Slash" },
      ],
      onSkillClick: (i: number) => got.push(i),
    });
    scene.clickHotzone("skill0"); // on cooldown — clicked anyway
    scene.clickHotzone("skill1"); // locked (no skill exists here) — clicked anyway
    scene.clickHotzone("skill2"); // ready
    expect(got).toEqual([0, 1, 2]); // all three reached the callback, unfiltered
  });

  it("skillN: does nothing (no crash) when onSkillClick isn't provided at all", () => {
    const scene = makeScene({ skills: [{ state: "ready" }] });
    expect(() => scene.clickHotzone("skill0")).not.toThrow();
  });

  it("a skill slot draws the socket it was handed in its opening, and nothing until it has one", () => {
    const scene = makeScene({}) as any;
    const known = new Set<string>();
    const added: unknown[] = [];
    const drawn: { key: string; size: number }[] = [];
    const image = { setOrigin: () => image, setDisplaySize: (w: number) => { drawn[drawn.length - 1]!.size = w; return image; } };
    scene.textures = { exists: (k: string) => known.has(k), addCanvas: (k: string, c: unknown) => { known.add(k); added.push(c); } };
    scene.add = { image: (_x: number, _y: number, key: string) => { drawn.push({ key, size: 0 }); return image; } };
    scene.skillGroup = { add: () => {} };
    const ov = { extra: [] as unknown[] };
    // no icon painted yet: the slot keeps its name
    expect(scene.skillIcon({ label: "Slash" }, 0, 0, 100, ov)).toBeNull();
    expect(drawn).toEqual([]);
    const canvas = {};
    expect(scene.skillIcon({ iconKey: "spell_a", iconCanvas: canvas }, 0, 0, 100, ov)).toBe(image);
    expect(added).toEqual([canvas]);
    expect(drawn).toEqual([{ key: "spell_a", size: 88 }]);
    expect(ov.extra).toEqual([image]);
    // the next refresh reuses the texture
    scene.skillIcon({ iconKey: "spell_a", iconCanvas: canvas }, 0, 0, 100, ov);
    expect(added).toEqual([canvas]);
  });

  it("an unrecognized hotzone id is a silent no-op", () => {
    const scene = makeScene({ onToggleAuto: () => { throw new Error("should not fire"); } });
    expect(() => scene.clickHotzone("nonsense")).not.toThrow();
  });
});

/**
 * The pause window's second button, PvE and Arena (2026-10-12). The dungeon's
 * stays QUIT DUNGEON with its warning; the Arena's is FORFEIT, and its confirm
 * is the shared Confirm's compact window - "Forfeit?", YES / NO and nothing
 * else. Drawn on a stand-in for Phaser's factories that keeps every object it
 * makes, so what the windows hold is read off them.
 */
type Made = { kind: string; text?: string; children: Made[]; handlers: Record<string, () => void>; destroyed: boolean };
function fakeStage(scene: Record<string, unknown>) {
  const made: Made[] = [];
  const make = (kind: string, text?: string): Made => {
    const obj: Made = { kind, text, children: [], handlers: {}, destroyed: false };
    made.push(obj);
    // callable, and every unknown field is itself again: `img.texture.getSourceImage().width`
    const self: unknown = new Proxy(function () {}, {
      apply: () => self,
      get(_t, k) {
        if (k === "then" || typeof k === "symbol") return undefined;
        if (k === "__made") return obj;
        if (k === "text") return obj.text;
        if (k === "x" || k === "y" || k === "width" || k === "height") return 100;
        if (k === "add") return (c: { __made?: Made }) => { obj.children.push(c.__made!); return self; };
        if (k === "on" || k === "once") return (ev: string, fn: () => void) => { obj.handlers[ev] = fn; return self; };
        if (k === "destroy") return () => { obj.destroyed = true; };
        return self;
      },
    });
    return self as Made;
  };
  scene.add = new Proxy({}, { get: (_t, k) => (_x: number, _y: number, third?: unknown) => make(String(k), k === "text" ? String(third) : undefined) });
  scene.cameras = { main: { width: 1920, height: 1080 } };
  scene.scale = { on() {}, off() {} };
  scene.events = { once() {} };
  scene.textures = { exists: () => true, addImage() {} };
  const textsIn = (group: Made | undefined): string[] => {
    const out: string[] = [];
    const walk = (o: Made) => { if (o.kind === "text") out.push(o.text!); o.children.forEach(walk); };
    if (group) walk((group as unknown as { __made: Made }).__made);
    return out;
  };
  return { made, textsIn };
}
function hudFor(quitKind: "dungeon" | "forfeit" | undefined) {
  const calls = { quit: 0, pause: [] as boolean[] };
  const scene = makeScene({
    quitKind,
    onQuit: () => calls.quit++,
    onPauseChange: (p: boolean) => calls.pause.push(p),
    onConfirmChange: () => {},
  });
  const stage = fakeStage(scene);
  // a button is a pressable frame made just before its label: press the newest one
  const press = (label: string) => {
    const at = stage.made.map((m) => m.kind === "text" && m.text === label).lastIndexOf(true);
    expect(at, label).toBeGreaterThanOrEqual(0);
    const frame = stage.made.slice(0, at).reverse().find((m) => m.kind === "nineslice");
    expect(frame?.handlers.pointerdown, label).toBeTruthy();
    frame!.handlers.pointerdown!();
  };
  return { scene, calls, press, texts: () => ({ pause: stage.textsIn(scene.pauseGroup), confirm: stage.textsIn(scene.confirmGroup) }) };
}

describe("CombatHudScene pause window — QUIT DUNGEON in a dungeon, FORFEIT in the Arena", () => {
  it("a dungeon keeps QUIT DUNGEON and its warning, CONFIRM / RETURN", () => {
    const hud = hudFor(undefined);
    hud.scene.openPause();
    expect(hud.texts().pause).toContain("QUIT DUNGEON");
    expect(hud.texts().pause).not.toContain("FORFEIT");
    hud.press("QUIT DUNGEON");
    expect(hud.texts().confirm).toEqual(["You will lose all progress.", "CONFIRM", "RETURN"]);
  });

  it("the Arena shows FORFEIT, and its confirm is only \"Forfeit?\" with YES / NO", () => {
    const hud = hudFor("forfeit");
    hud.scene.openPause();
    expect(hud.texts().pause).toContain("FORFEIT");
    expect(hud.texts().pause).not.toContain("QUIT DUNGEON");
    hud.press("FORFEIT");
    expect(hud.texts().confirm).toEqual(["Forfeit?", "YES", "NO"]);
    // the compact window's size, as ui/Confirm.svelte's COMPACT
    const win = hud.scene._report.find((r: { name: string }) => r.name === "forfeit-confirm window");
    expect([win.w, win.h]).toEqual([440, 200]);
  });

  it("NO only closes the confirm: no forfeit, the pause window stays", () => {
    const hud = hudFor("forfeit");
    hud.scene.openPause();
    hud.press("FORFEIT");
    hud.press("NO");
    expect(hud.calls.quit).toBe(0);
    expect(hud.scene.confirmOpen).toBe(false);
    expect(hud.scene.paused).toBe(true);
  });

  it("YES forfeits once and closes both windows", () => {
    const hud = hudFor("forfeit");
    hud.scene.openPause();
    hud.press("FORFEIT");
    hud.press("YES");
    expect(hud.calls.quit).toBe(1);
    expect(hud.scene.confirmOpen).toBe(false);
    expect(hud.scene.paused).toBe(false);
    expect(hud.calls.pause).toEqual([true, false]);
  });
});

/**
 * Esc and a fresh fight (2026-11-11). The quit confirm of one fight was found
 * standing over the next, unpressable: Esc now steps back out of the windows
 * on its own, and a HUD starts with none of them up.
 */
describe("CombatHudScene windows - Esc, and none up at the start", () => {
  it("a new HUD starts with no window up, whatever the fight", () => {
    for (const kind of ["dungeon", "forfeit"] as const) {
      const hud = hudFor(kind);
      hud.scene.input = { on() {}, off() {} };
      hud.scene.create();
      expect(hud.scene.paused, kind).toBe(false);
      expect(hud.scene.confirmOpen, kind).toBe(false);
      expect(hud.scene.pauseGroup, kind).toBeNull();
      expect(hud.calls.pause, kind).toEqual([]);
    }
  });

  it("Esc is RETURN on the dungeon's confirm, then RESUME, then nothing - and never quits", () => {
    const hud = hudFor("dungeon");
    hud.scene.openPause();
    hud.press("QUIT DUNGEON");
    expect(hud.scene.escape()).toBe("confirm");
    expect(hud.scene.confirmOpen).toBe(false);
    expect(hud.scene.paused).toBe(true);
    expect(hud.texts().pause).toContain("QUIT DUNGEON");
    expect(hud.scene.escape()).toBe("pause");
    expect(hud.scene.paused).toBe(false);
    expect(hud.scene.escape()).toBeNull();
    expect(hud.scene.paused, "Esc never opens the window").toBe(false);
    expect(hud.calls.quit).toBe(0);
    expect(hud.calls.pause).toEqual([true, false]);
  });

  it("Esc is NO on the Arena's \"Forfeit?\"", () => {
    const hud = hudFor("forfeit");
    hud.scene.openPause();
    hud.press("FORFEIT");
    expect(hud.scene.escape()).toBe("confirm");
    expect(hud.calls.quit).toBe(0);
    expect(hud.texts().confirm).toEqual([]);
  });
});

/**
 * The scene's resize hook is on the GAME's Scale Manager, and the game is kept
 * for the next battle (keptGame.ts) with this scene removed - which Phaser
 * reports as "destroy", never "shutdown". Left hooked, the dead scene's
 * handleResize threw on the next battle's first resize (2026-11-11).
 */
describe("CombatHudScene's resize hook leaves with the scene", () => {
  function sceneWithEmitters() {
    const hud = hudFor("dungeon");
    const Emitter = (globalThis as unknown as { Phaser: { Events: { EventEmitter: new () => { listenerCount(e: string): number; emit(e: string): void } } } }).Phaser.Events.EventEmitter;
    const scale = new Emitter(), events = new Emitter(), input = new Emitter();
    Object.assign(hud.scene, { scale, events, input });
    hud.scene.create();
    return { scene: hud.scene, scale, events };
  }
  for (const end of ["destroy", "shutdown"]) {
    it(`is unhooked on "${end}"`, () => {
      const { scale, events } = sceneWithEmitters();
      expect(scale.listenerCount("resize")).toBe(1);
      events.emit(end);
      expect(scale.listenerCount("resize")).toBe(0);
    });
  }

  it("a resize that still reaches a destroyed scene does nothing and throws nothing", () => {
    const { scene } = sceneWithEmitters();
    // as Phaser leaves a destroyed scene: no display list, and its factory throws on the first object
    scene.sys.displayList = null;
    scene.add = { container: () => { throw new TypeError("Cannot read properties of null (reading 'add')"); } };
    expect(() => scene.handleResize()).not.toThrow();
  });
});

describe("CombatHudScene.clampVolume() — pure helper (a real past bug: Number(null) === 0)", () => {
  it("clamps to 0..100 and rounds", () => {
    const scene = makeScene({});
    expect(scene.clampVolume(150)).toBe(100);
    expect(scene.clampVolume(-20)).toBe(0);
    expect(scene.clampVolume(42.6)).toBe(43);
    expect(scene.clampVolume(null)).toBe(0);
    expect(scene.clampVolume(undefined)).toBe(0); // Number(undefined) is NaN -> the isFinite guard
    expect(scene.clampVolume("70")).toBe(70); // a stringly-typed value still coerces correctly
  });
});

/**
 * "Autoplay not unlocked" sat in the stage under the HUD and showed as "Au..u"
 * between the speed buttons (2026-10-10). It is the HUD's own now: above the
 * row it talks about, on a layer above its buttons. Measured against the real
 * zones at the developer's size and at a small window, dev row included.
 */
describe("rowTipAnchor() — the tip about the speed row and AUTO sits over them", () => {
  for (const [w, h] of [[1920, 1080], [1280, 720]] as const) {
    it(`at ${w}x${h}: its bottom edge is above every speed and AUTO button, by the gap, at the row's left`, () => {
      const zones = hudHotzones(w, h, true, true);
      const boxes = zones.map((z) => ({ id: z.id, left: z.x, top: z.y }));
      const row = zones.filter((z) => /^speed\d$|^auto$/.test(z.id));
      const at = rowTipAnchor(boxes)!;
      expect(at.bottom).toBe(Math.min(...row.map((z) => z.y)) - ROW_TIP_GAP);
      for (const z of row) expect(at.bottom, z.id).toBeLessThan(z.y);
      expect(at.left).toBe(Math.min(...row.map((z) => z.x)));
    });
  }

  it("is drawn above the HUD's own buttons", () => {
    expect(HUD_Z.tip).toBeGreaterThan(HUD_Z.hotzone);
  });

  it("has no anchor where the HUD has no such row (Try Spells)", () => {
    const boxes = hudHotzones(1920, 1080, false, false, false).map((z) => ({ id: z.id, left: z.x, top: z.y }));
    expect(rowTipAnchor(boxes)).toBeNull();
  });
});
