/**
 * WHICH PAINTED FILES A FIGHTER'S EFFECTS ASK FOR - found by playing them, for the tests of the battle's
 * load plan (paintedPlan.ts). Not used by the game.
 *
 * Every painted file an effect draws is looked up through `paintedArt` (paintedVfx.ts), and that asks the
 * scene `textures.exists("painted_<name>")`. So the real BattleSpriteScene's own hooks - spellCast,
 * fireProjectile, spellStrike and its landing, spellEffects - are run, on a `this` whose textures say which
 * painted files the folder has (as a loaded battle would) and write down every painted key asked about.
 * The real SpellFx (and its ElementFx and MonsterFx) draws onto fxTestScene's stand-in; the sheet layer
 * (SpellVfx), which reads no painted file, is a stub. Every delayed call and every tween's end is run, so
 * what a shot does when it arrives, or a column when it falls, is asked too.
 *
 * Over-asks on purpose: every skill is cast from both sides, flies as an arrow and as a bolt, crits and
 * does not, lands twice; what it puts on fighters (a buff, a debuff, a tick, a heal, a raising) is landed
 * as its config says, with the caster as its giver. A plan that holds all of that holds what a battle
 * can draw.
 */
import { fakeFxScene } from "./fxTestScene";
import { SpellFx } from "./spellFx";
import { PAINTED, paintedFiles, paintedKey, registerPainted, type PaintedName } from "./paintedVfx";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PREFIX = "painted_";

/** The painted names one skill of `char` asks for, cast from `side`. `Scene` is BattleSpriteScene's class. */
export function asksOfSkill(Scene: Any, char: string, skill: SkillLike, side: "ally" | "enemy", errors: string[] = []): Set<PaintedName> {
  const skillId = skill.id;
  const asked = new Set<PaintedName>();
  const f = fakeFxScene();
  const have = new Set(paintedFiles().map((p) => p.key));
  const queue: (() => void)[] = [];
  // only a file the folder has is a file to load: asking for one it lacks is the drawn fallback
  const exists = (k: string) => {
    if (k.startsWith(PREFIX) && have.has(k)) asked.add(k.slice(PREFIX.length) as PaintedName);
    return have.has(k) || f.textures.has(k);
  };
  const textures = {
    exists,
    get: (k: string) => {
      const spec = PAINTED[k.slice(PREFIX.length) as PaintedName] ?? { w: 64, h: 64, frames: 1 };
      return { getSourceImage: () => ({ width: spec.w * spec.frames, height: spec.h }), add() {}, source: [{ width: 64, height: 64 }], has: () => true };
    },
  };
  // the files the folder has, registered as a loaded battle has them
  registerPainted({ textures, anims: { exists: () => true, create() {} } });
  asked.clear();

  const ownSide = side, farSide = side === "ally" ? "enemy" : "ally";
  const units = [
    { id: "c-0", side: ownSide, dead: false }, { id: "c-1", side: ownSide, dead: false },
    { id: "f-0", side: farSide, dead: false }, { id: "f-1", side: farSide, dead: false },
  ];
  const at = (id: string) => {
    const i = units.findIndex((u) => u.id === id);
    const side = units[i]!.side;
    const x = side === "ally" ? 400 + i * 60 : 1300 + i * 60;
    const y = side === "ally" ? 800 : 500;
    return { id, x, gx: x, footY: y, bodyY: y - 75, bodyH: 150, k: 1, depth: y };
  };
  const sprite = (id: string, c: string) => ({
    x: at(id).x, y: at(id).footY, displayHeight: 150, depth: at(id).depth, scaleX: 1, scaleY: 1, flipX: false, visible: true,
    getData: (k: string) => (k === "char" ? c : k === "view" ? (units.find((u) => u.id === id)!.side === "ally" ? "ne" : "sw") : undefined),
    getBounds: () => ({ x: at(id).x - 50, y: at(id).footY - 150, width: 100, height: 150, centerX: at(id).x, centerY: at(id).footY - 75 }),
    setVisible() { return this; }, setAlpha() { return this; }, setDepth() { return this; },
  });
  const later = (fn: () => void) => queue.push(fn);
  const tween = (cfg: Record<string, Any>) => {
    later(() => {
      const tw = { getValue: () => 1, progress: 1, targets: cfg.targets, stop() {}, remove() {} };
      for (const k of ["onStart", "onUpdate", "onYoyo", "onRepeat", "onComplete"]) {
        if (typeof cfg[k] === "function") try { cfg[k](tw, cfg.targets); } catch (e) { errors.push(`${skillId} ${k}: ${(e as Error).message}`); }
      }
    });
    return { ...cfg, stop() {}, remove() {}, isPlaying: () => false, getValue: () => 1 };
  };
  // the sheet layer: every call answers itself, and as a number reads 0
  const stub: Any = new Proxy(function () {}, {
    get: (_t, key) => (key === "then" ? undefined : key === Symbol.toPrimitive ? () => 0 : stub),
    apply: () => stub,
  });

  const self: Any = Object.create(Scene.prototype);
  Object.assign(self, {
    ...f.scene,
    textures,
    anims: { exists: () => true, create() {}, generateFrameNumbers: () => [] },
    tweens: { add: tween, addCounter: tween, killTweensOf() {} },
    time: { delayedCall: (_ms: number, fn: () => void) => { later(fn); return { remove() {}, destroy() {} }; }, addEvent: () => ({ remove() {} }), now: 0 },
    cameras: { main: { centerX: 960, centerY: 540, width: 1920, height: 1080, worldView: { x: 0, y: 0, width: 1920, height: 1080 } } },
    renderer: { type: 0 },
    sys: { isActive: () => true },
    _spellOn: true,
    _spellOverrides: null,
    _pendingSpellHits: new Set(),
    _spell: stub,
    sprites: new Map(units.map((u) => [u.id, sprite(u.id, char)])),
    auras: new Map(),
    auraFx: new Map(),
    lastUnits: units,
    _addBlend: 1,
  });
  self._slot = (id: string) => (units.some((u) => u.id === id) ? at(id) : null);
  self._fx = new SpellFx(self, 1);

  const run = (label: string, fn: () => void) => {
    try { fn(); } catch (e) { errors.push(`${char} ${skillId} ${label}: ${(e as Error).message}`); }
    for (let n = 0; queue.length && n < 2000; n++) {
      const next = queue.shift()!;
      try { next(); } catch (e) { errors.push(`${char} ${skillId} ${label} (later): ${(e as Error).message}`); }
    }
  };
  for (const crit of [false, true]) {
    for (const kind of ["arrow", "bolt", null] as const) {
      run(`cast ${kind}`, () => self.spellCast("c-0", skillId, 1, 2));
      if (kind) run(`fly ${kind}`, () => self.fireProjectile("c-0", "f-0", kind, 0xffffff, 1, ["f-0", "f-1"], null, crit ? ["f-0"] : []));
      run("strike", () => { self.spellStrike(["f-0", "f-1"], crit ? ["f-0"] : []); self._flushSpellHits(); });
      run("strike 2", () => { self.spellStrike(["f-0", "f-1"], crit ? ["f-0"] : []); self._flushSpellHits(); });
    }
  }
  // what lands on fighters, as fxItemsFor makes it from the skill's own events - every stat for a buff the
  // skill gives, every tick it puts on, and the heal and the raising when it does either
  const lands = landsOf(skill);
  run("effects", () => self.spellEffects([
    ...(lands.heal ? [{ kind: "heal", id: "c-1", from: "c-0" }, { kind: "heal", id: "c-0", from: "c-0" }] : []),
    ...lands.up.map((stat) => ({ kind: "buff", id: "c-1", stat, from: "c-0" })),
    ...lands.down.map((stat) => ({ kind: "debuff", id: "f-0", stat })),
    ...lands.ticks.map((tick) => ({ kind: "tick", id: "f-0", tick })),
  ], 1));
  if (lands.revive) run("revive", () => self.spellEffects([{ kind: "revive", id: "c-1", from: "c-0" }], 1));
  return asked;
}

/** A skill as the config has it: what the tests read of it. */
export type SkillLike = { id: string; effects?: { type: string }[]; healMultiplier?: number; drainPct?: number; revivePct?: number };

/** What a skill lands on fighters besides its blow (spellLooks.ts statOf, tickOf). */
export function landsOf(skill: SkillLike) {
  const types = (skill.effects ?? []).map((e) => e.type);
  const stat = (dir: "up" | "down") => types.map((t) => /^(atk|def|spd)-(up|down)$/.exec(t)).filter((m) => m && m[2] === dir).map((m) => m![1]);
  return {
    heal: (skill.healMultiplier ?? 0) > 0 || (skill.drainPct ?? 0) > 0,
    up: stat("up"),
    down: stat("down"),
    ticks: types.map((t) => /^dot-(burn|poison|bleed)$/.exec(t)?.[1]).filter((t): t is string => !!t),
    revive: (skill.revivePct ?? 0) > 0,
  };
}

/** Every painted name `char`'s skills ask for, from either side. */
export function asksOfChar(Scene: Any, char: string, skills: readonly SkillLike[], errors: string[] = []): Set<PaintedName> {
  const all = new Set<PaintedName>();
  for (const s of skills) for (const side of ["ally", "enemy"] as const) for (const n of asksOfSkill(Scene, char, s, side, errors)) all.add(n);
  return all;
}

export { paintedKey };
