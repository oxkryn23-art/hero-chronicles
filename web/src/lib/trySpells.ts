/**
 * TRY SPELLS - the sandbox behind Sprite Lab's "Try Spells" tab (2026-10-06).
 *
 * A fight that is the REAL engine, run in the page with nothing saved and no
 * server: the team is built by the same builders the server uses for a hero
 * (buildHeroConfig + applyClassMods, no gear) and the enemies by the same
 * buildEnemyTeam a dungeon run uses, wave by wave. A cast is one real turn of
 * the engine (runTurn) for whoever the developer picked - damage, crits,
 * heals, effects, DoT ticks and deaths are the engine's own - and what the
 * page shows is the engine's own log, handed to the real Battle.svelte in the
 * shape the server sends (`BattleState`), so it plays exactly as a battle does.
 *
 * THE PLACE IS PICKED AS THE WORLD MAP PICKS IT (2026-10-06): a region, one of
 * its locations (the region menu's rows - Nelychbo's Outskirts ... Lord's
 * Grave) and a wave. A location fields what the server fields there: the
 * dungeon its row runs (regionStages), the row's own fight where it has one
 * (dungeonForRow - 1-1 is not nelychbo-1's first wave), then the Sprite Lab
 * scene published for it (sceneDungeon), as a dev server does. It used to
 * offer the dungeons themselves, so "1-1" showed nelychbo-1's monsters.
 *
 * THREE THINGS DIFFER FROM A BATTLE, ON PURPOSE - it is a bench, not a fight:
 *  - the developer picks who acts, not the ATB gauge;
 *  - the caster's cooldowns are cleared before the cast, so any spell can be
 *    cast again;
 *  - a stunned caster is unstunned first, or the engine would skip its turn
 *    and nothing would play.
 *
 * TWO BENCH SWITCHES (2026-10-06), so a spell can be tried again and again:
 *  - Immortal: no fighter's HP goes under 1 - the blow's number is still the
 *    whole blow (the engine logs the damage it dealt), the HP stops at 1 and
 *    nobody dies. Done on the sandbox's own fighters (an `hp` that will not
 *    go under 1), never in the engine;
 *  - Revive: the dead stand up at full HP with no effects; the living keep
 *    theirs. The fight opens again from its start, so the battle redraws
 *    everyone standing.
 */
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { variantBaseOf } from "../../../src/game/variants";
import { gapPctToWorld, lineUpAround, middleMost } from "./labFormation";
import { sizeOf, type FigureKind, type OfficialScene, type OfficialSizes, type ScenePatch } from "./officialScene";
import { applyClassMods, buildEnemyTeam, buildHeroConfig } from "../../../src/game/heroes";
import type { HeroConfig } from "../../../src/types/entities";
import { castable, initState, toView, type BattleState as EngineState, type Unit } from "../../../src/engine/state";
import { runTurn } from "../../../src/engine/turn";
import { Rng } from "../../../src/engine/rng";
import { introUnits } from "../../../src/engine/outcome";
import { ENGINE_VERSION } from "../../../src/engine/version";
import { ISLANDS, LAST_STAGE, dungeonIdForStage, locationName, regionName } from "../../../src/game/regionStages";
import { dungeonForRow } from "../../../src/game/dungeonRows";
import { sceneDungeon, type SceneReader } from "../../../src/game/scene-dungeon";
import type { DungeonDef, DungeonEnemy } from "../../../src/game/types";
import type { BattleState } from "./api";
import { swingClipFor } from "./combat/swingClip";

/** The fight while it waits for a move - what viewOf() hands the battle. */
export type AwaitingState = Extract<BattleState, { status: "awaiting" }>;

/** The regions with a fight, as the world map names them: island key and name. */
export function regionList(): { island: string; name: string }[] {
  return Object.keys(ISLANDS).filter((k) => locationsOf(k).length > 0).map((k) => ({ island: k, name: regionName(k) }));
}

/** A region's locations - its region-menu rows - with the dungeon each runs. */
export function locationsOf(island: string): { location: number; name: string; dungeonId: string }[] {
  const out: { location: number; name: string; dungeonId: string }[] = [];
  for (let n = 1; n <= LAST_STAGE; n++) {
    const id = dungeonIdForStage(island, n);
    if (id && DEFAULT_CONFIG.dungeons[id]) out.push({ location: n, name: locationName(island, n), dungeonId: id });
  }
  return out;
}

/** No published scene anywhere: every wave is the dungeon's own. */
export const NO_SCENES: SceneReader = { get: () => undefined };

/**
 * What a location fields, as the server builds it for a fight started there
 * (GameService.startManualBattle): the row's own fight, then the published
 * scene over it, wave by wave.
 */
export function fightAt(island: string, location: number, scenes: SceneReader): DungeonDef | undefined {
  const id = dungeonIdForStage(island, location);
  const base = id ? DEFAULT_CONFIG.dungeons[id] : undefined;
  if (!base) return undefined;
  const row = dungeonForRow(base, location);
  return sceneDungeon(row, location, DEFAULT_CONFIG, scenes) ?? row;
}

/** `boss` is the LAST wave (the boss layout, the label); who in it is the boss is its entry's own mark (DungeonEnemy.boss). */
export interface WaveDef { label: string; enemies: DungeonEnemy[]; boss: boolean }

/** A fight's waves as a run fights them: its first, then each stage, the last a boss wave (run.ts). */
export function wavesOf(fight: DungeonDef | undefined): WaveDef[] {
  const d = fight;
  if (!d) return [];
  const stages = d.stages ?? [];
  const waves: WaveDef[] = [{ label: "wave 1", enemies: d.enemies, boss: false }];
  stages.forEach((st, i) => waves.push({ label: i === stages.length - 1 ? `wave ${i + 2} (boss)` : `wave ${i + 2}`, enemies: st, boss: i === stages.length - 1 }));
  return waves;
}

export interface SandboxSetup {
  /** The world map's island key (regionStages ISLANDS) and the location's row. */
  island: string;
  location: number;
  /** Index into wavesOf(fightAt(island, location)). */
  wave: number;
  /** Four hero template ids - any, elemental variants included. */
  team: string[];
  /** The team's level - its stats only: every fighter here has all its spells (allSpells). */
  level: number;
  seed: string;
}

export interface Sandbox {
  setup: SandboxSetup;
  state: EngineState;
  waveDef: WaveDef;
  fight: DungeonDef;
  /** Immortal is on: no HP goes under 1 (setImmortal). */
  immortal: boolean;
  /**
   * The earlier waves' enemies, lying dead as a real battle leaves them when
   * it reaches this wave (2026-10-09). Since ENGINE_VERSION 15 a raising
   * leaves them down - it raises only its own wave's fallen - so they are
   * never on screen; the bench's Revive leaves them down too.
   */
  fallenIds: ReadonlySet<string>;
}

/** A hero as the server builds one for a fight, without gear - with all its spells (allSpells). */
export function heroConfigFor(heroId: string, level: number): HeroConfig {
  const t = DEFAULT_CONFIG.heroes[heroId];
  if (!t) throw new Error(`no hero ${heroId}`);
  return allSpells(heroId, buildHeroConfig(t, level, t.skills.length, (s) => applyClassMods(s, t.class), DEFAULT_CONFIG.leveling));
}

/**
 * EVERY SPELL, WHATEVER THE LEVEL - for the TEAM (the developer, round 6). A
 * fight unlocks a fighter's spells by its level (heroes.ts SPELL_UNLOCK_LEVELS:
 * the second at 5, the third at 10). The team's level is the bench's own
 * pick, so its heroes have all of their template's spells.
 *
 * The MONSTERS do not (2026-10-09, the developer: "Try Spells must copy the
 * real location exactly - waves, line-ups, levels"): a location's monsters
 * are the battle's, at the battle's level, with the spells that level gives
 * them - 1-1's level-2 grave diggers have their first spell only, as in the
 * fight. realLocation.test.ts holds every location's every wave to what
 * GameService.startManualBattle fields there.
 */
function allSpells(heroId: string, hero: HeroConfig): HeroConfig {
  const t = DEFAULT_CONFIG.heroes[heroId];
  return t ? { ...hero, skills: [...t.skills] } : hero;
}

/**
 * A fresh fight: full HP, no effects. It opens as the engine opens that wave:
 * the battle-start event, and for a later wave a wave-start bringing its
 * enemies in - so the battle shows the wave it is (its number, and the
 * published scene's part for it: background and figure places).
 * `scenes` is the published Sprite Lab scenes (officialScene.ts); NO_SCENES
 * for none.
 */
export function createSandbox(setup: SandboxSetup, scenes: SceneReader): Sandbox {
  const fight = fightAt(setup.island, setup.location, scenes);
  const waveDef = wavesOf(fight)[setup.wave];
  if (!fight || !waveDef) throw new Error(`no wave ${setup.wave} at ${setup.island} ${setup.location}`);
  const allies = setup.team.map((id) => heroConfigFor(id, setup.level));
  // the location's monsters as the battle builds them: its level, its spells (allSpells' header)
  const enemies = buildEnemyTeam(waveDef.enemies, DEFAULT_CONFIG, fight.id, fight.hpScale ?? 1, 1, fight.spdScale ?? 1, fight.atkScale ?? 1, fight.defScale ?? 1);
  // the waves before this one, dead, ahead of it in the battle's order - as the engine has them by now
  const earlier = wavesOf(fight).slice(0, setup.wave).flatMap((w) =>
    buildEnemyTeam(w.enemies, DEFAULT_CONFIG, fight.id, fight.hpScale ?? 1, 1, fight.spdScale ?? 1, fight.atkScale ?? 1, fight.defScale ?? 1));
  const state = initState(allies, [...earlier, ...enemies], new Rng(setup.seed), 100000);
  if (setup.wave > 0) state.wave = setup.wave + 1;
  const fallen = state.units.filter((u) => u.side === "enemy").slice(0, earlier.length);
  for (const u of fallen) {
    u.alive = false;
    u.hp = 0;
  }
  const sb: Sandbox = { setup, state, waveDef, fight, immortal: false, fallenIds: new Set(fallen.map((u) => u.id)) };
  open(sb);
  // Immortal's floor: each fighter's HP, under 1 only while Immortal is off
  for (const u of state.units) {
    let hp = u.hp;
    Object.defineProperty(u, "hp", {
      get: () => hp,
      set: (v: number) => { hp = sb.immortal ? Math.max(1, v) : v; },
      enumerable: true,
      configurable: true,
    });
  }
  return sb;
}

/** The fight's opening, as the engine opens this wave - written as the log's start. */
function open(sb: Sandbox): void {
  const units = introUnits(sb.state);
  sb.state.log.length = 0;
  if (sb.setup.wave === 0) {
    sb.state.log.push({ type: "battle-start", engineVersion: ENGINE_VERSION, units });
  } else {
    sb.state.log.push({ type: "battle-start", engineVersion: ENGINE_VERSION, units: units.filter((u) => u.side === "ally") });
    // the earlier waves' fallen were introduced in their own waves: the battle-start's wave 1
    // (no wave-start of its own), so the view keeps them off this one's formation until raised
    sb.state.log.push({ type: "wave-start", turn: 0, wave: sb.state.wave, units: units.filter((u) => u.side === "enemy" && !sb.fallenIds.has(u.id)) });
  }
}

/** Immortal on or off: on, no fighter's HP goes under 1 and nobody dies. */
export function setImmortal(sb: Sandbox, on: boolean): void {
  sb.immortal = on;
}

/**
 * Revive: every dead fighter of this wave stands up at full HP with no
 * effects (the earlier waves' fallen stay down - `fallenIds`); the living
 * keep their HP and effects. The log opens again from the fight's start, so
 * the battle redraws everyone standing. Returns how many stood up.
 */
export function revive(sb: Sandbox): number {
  const dead = sb.state.units.filter((u) => !u.alive && !sb.fallenIds.has(u.id));
  for (const u of dead) {
    u.alive = true;
    u.hp = u.maxHp;
    u.effects = [];
  }
  open(sb);
  return dead.length;
}

export function unitOf(sb: Sandbox, id: string): Unit | undefined {
  return sb.state.units.find((u) => u.id === id);
}

/** Who a skill may be aimed at, and how: one fighter, or a whole side at once. */
export function targetsFor(sb: Sandbox, casterId: string, skillId: string): { mode: "single" | "side" | "self"; ids: string[] } {
  const caster = unitOf(sb, casterId);
  const skill = caster?.skills.find((s) => s.id === skillId);
  if (!caster || !skill) return { mode: "single", ids: [] };
  const living = (side: string) => sb.state.units.filter((u) => u.alive && u.side === side).map((u) => u.id);
  const foes = caster.side === "ally" ? "enemy" : "ally";
  switch (skill.targetType) {
    case "enemy-single": return { mode: "single", ids: living(foes) };
    case "all-enemies": return { mode: "side", ids: living(foes) };
    case "ally-single": return { mode: "single", ids: living(caster.side) };
    case "all-allies": return { mode: "side", ids: living(caster.side) };
    default: return { mode: "self", ids: [casterId] };
  }
}

/**
 * Does `char` (a sprite key, a variant's own) have a crit take of its own for
 * this skill - spell1_crit, spell3_crit (heroAnims.ts)? Those spells get a
 * forced-crit button in Try Spells (cast's `crit`).
 */
export function hasCritTake(char: string, skillId: string): boolean {
  const crit = swingClipFor(char, skillId, true);
  return !!crit && crit !== swingClipFor(char, skillId, false);
}

/** The target used when the developer picks none: the weakest it can reach, or itself. */
export function defaultTarget(sb: Sandbox, casterId: string, skillId: string): string | null {
  const { ids } = targetsFor(sb, casterId, skillId);
  const pool = ids.map((id) => unitOf(sb, id)!).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
  return pool[0]?.id ?? null;
}

/**
 * Cast: one real engine turn for `casterId` with this skill on this target.
 * Returns false (and changes nothing) for a dead caster, a skill it does not
 * have, or a target the skill cannot take.
 *
 * `crit` (2026-10-08, the developer: "buttons for a forced crit, so I can try
 * the crit at once - its take, its hits, its damage, its effects"): the cast
 * crits, through the engine's own dev-only `forceCrit` (Action.forceCrit) -
 * the crit's hit count, damage and on-crit effects are the engine's, as in a
 * battle that rolled one. It draws no RNG, so the fight's dice stay as they were.
 */
export function cast(sb: Sandbox, casterId: string, skillId: string, targetId: string | null, opts: { crit?: boolean } = {}): boolean {
  const caster = unitOf(sb, casterId);
  const skill = caster?.skills.find((s) => s.id === skillId);
  if (!caster || !caster.alive || !skill) return false;
  // what the engine would refuse (a raising with nobody of this wave down) is no cast:
  // runTurn would play its fallback in its place, a spell the developer never picked
  if (!castable(sb.state, caster, skill)) return false;
  const target = targetId ?? defaultTarget(sb, casterId, skillId);
  if (!target || !targetsFor(sb, casterId, skillId).ids.includes(target)) return false;
  // a bench: any spell, any time (this file's header)
  caster.cooldowns = {};
  caster.effects = caster.effects.filter((e) => e.type !== "stun");
  runTurn(sb.state, caster, () => ({ skillId, targetId: target, ...(opts.crit ? { forceCrit: true } : {}) }));
  return true;
}

/**
 * The fight as the client gets it from the server (web/src/lib/api.ts
 * BattleState), with `actorId` the fighter the developer has picked - its
 * spells are what the HUD would offer.
 */
export function viewOf(sb: Sandbox, actorId: string | null): AwaitingState {
  const actor = actorId ? unitOf(sb, actorId) : undefined;
  const views = sb.state.units.map(toView);
  return {
    status: "awaiting",
    turn: sb.state.turn,
    actorId: actor?.id ?? views[0]!.id,
    availableSkills: (actor?.skills ?? []).map((s) => ({ id: s.id, name: s.name, cooldown: s.cooldown, targetType: s.targetType })),
    allies: views.filter((u) => u.side === "ally"),
    enemies: views.filter((u) => u.side === "enemy"),
    wave: sb.setup.wave + 1,
    // a boss wave is shown as the battle shows its last wave: the boss in the middle, crowned
    lastWave: sb.waveDef.boss,
    nextActorId: null,
    log: [...sb.state.log],
  } as unknown as AwaitingState;
}

/** The heroes the team can be picked from: every template with sprites, variants included. */
export function pickableHeroes(hasSheet: (id: string) => boolean): string[] {
  return Object.keys(DEFAULT_CONFIG.heroes).filter(hasSheet).sort();
}

/**
 * The heroes a search finds (the developer, 2026-10-07): those whose name, id
 * or element contains `query`, ignoring case - "fla" finds Flena, "fire"
 * every fire hero - and, for a base character's name, every one of its
 * elemental variants too (round 3: "Ryass" finds Ryass and Firys, Warys ...).
 * A variant follows its base when both are found. An empty search finds all.
 */
export function heroesMatching(ids: readonly string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...ids];
  const named = (id: string) => [DEFAULT_CONFIG.heroes[id]?.name ?? "", id].some((s) => s.toLowerCase().includes(q));
  const hit = (id: string) => named(id) || (DEFAULT_CONFIG.heroes[id]?.element ?? "").toLowerCase().includes(q);
  // a base found by its NAME brings its variants; one found by its element does not
  const found = new Set(ids.filter((id) => hit(id) || named(variantBaseOf(id) ?? id)));
  const out: string[] = [];
  for (const id of ids) {
    if (!found.has(id)) continue;
    const base = variantBaseOf(id);
    if (base && found.has(base)) continue; // listed right after its base
    out.push(id);
    if (!base) out.push(...ids.filter((v) => found.has(v) && variantBaseOf(v) === id));
  }
  return out;
}

/**
 * TRY SPELLS' LAYOUT (the developer, round 3): `scene` with one side lined up
 * round its `anchor` slot (labFormation.ts lineUpAround - the anchor stays,
 * the rest stand `gapPct` of the map's width apart on the scene's own row
 * tilt, kept on the map and the ground band) and with `sizes` (1 = as the
 * figure is; omitted = left as the scene has it). `side` null lines up
 * nothing. Pure: the panel shows the result as a draft and publishes it.
 */
export function layoutScene(
  scene: OfficialScene,
  opts: { side: "heroes" | "enemies" | null; anchor: number; gapPct: number; tiltDeg: number; mapAspect: number; sizes?: OfficialSizes },
): OfficialScene {
  const out: OfficialScene = { ...scene, heroes: scene.heroes.map((f) => ({ ...f })), enemies: scene.enemies.map((f) => ({ ...f })) };
  if (opts.sizes) out.sizes = { ...scene.sizes, ...opts.sizes };
  if (opts.side) {
    const figs = [...out[opts.side]].sort((a, b) => a.slot - b.slot);
    const at = figs.findIndex((f) => f.slot === opts.anchor);
    const half = 5 * opts.mapAspect;
    const spots = lineUpAround(figs, at < 0 ? middleMost(figs) : at, gapPctToWorld(opts.gapPct, opts.mapAspect), opts.tiltDeg,
      { minX: -half, maxX: half, minY: scene.ground.groundBottom, maxY: scene.ground.groundTop });
    figs.forEach((f, i) => { f.x = spots[i]!.x; f.y = spots[i]!.y; }); // the anchor exactly where it was
  }
  return out;
}

/**
 * What Try Spells' Publish sends (round 4, the developer: "Publish must not
 * overwrite anything I did not publish in that step"): the figures of the
 * sides Line up moved, and the size kinds that differ from `published` -
 * nothing else of the draft, which is built on this browser's copy of the
 * scene and may be older than what the server holds.
 */
export function layoutPatch(draft: OfficialScene, published: OfficialScene | null, linedUp: readonly ("heroes" | "enemies")[]): ScenePatch {
  const patch: ScenePatch = {};
  for (const side of new Set(linedUp)) {
    patch[side] = Object.fromEntries(draft[side].map((f) => [String(f.slot), { id: f.id, x: f.x, y: f.y, scaleMult: f.scaleMult, rotDeg: f.rotDeg }]));
  }
  const sizes: Partial<Record<FigureKind, number>> = {};
  for (const k of ["hero", "monster", "boss"] as const) {
    if (Math.abs(sizeOf(draft, k) - sizeOf(published, k)) > 1e-9) sizes[k] = sizeOf(draft, k);
  }
  if (Object.keys(sizes).length) patch.sizes = sizes;
  return patch;
}

/** The scene key a Try Spells fight reads: `<region>-<location>-<wave>` (Battle.svelte's own key). */
export const sceneKeyOf = (region: string, location: number, wave: number): string => `${region}-${location}-${wave + 1}`;

/** How a hero reads in Try Spells' pickers: its name and element, and a variant's base. */
export function heroLabel(id: string): string {
  const h = DEFAULT_CONFIG.heroes[id];
  const base = variantBaseOf(id);
  const of = base ? ` (${DEFAULT_CONFIG.heroes[base]?.name ?? base})` : "";
  return `${h?.name ?? id} - ${h?.element ?? "?"}${of}`;
}
