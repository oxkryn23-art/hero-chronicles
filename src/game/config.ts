/**
 * Placeholder economy + content config. ALL numbers here are tunable knobs in
 * one place — balance happens later. Structure and rules are what matter now.
 *
 * Hero combat data (stats + skills) is reused from the engine fixtures so there
 * is a single source of truth for a hero's kit; this module only adds the
 * game-layer wrapper (rarity, per-level growth, level-1 base = fixture stats).
 */

import { BANSHEE, BONEGOLEM, FLENA, DAGERNA, DEATHKNIGHT, FEEKIN, GARGOYLE, GRAVEDIGGER, GRAYET, HANCA, LENA, LICH, LONGBO, MEMFIS, MESNA, MOHAN, RYASS, SKELETON, WITCH, ZOMBIE } from "../fixtures/heroes";
import type { Element, Stats } from "../types/entities";
import { buildVariantConfig, ELEMENTAL_VARIANTS } from "./variants";
import type { Account, ChapterDef, DungeonRowFight, GameConfig, HeroClass, HeroTemplate, Rarity } from "./types";

/**
 * Env access that survives the BROWSER.
 *
 * This module is imported by the client bundle (SpriteLab.svelte and
 * spriteLabCatalog.ts both read the hero roster from it — deliberately, so a
 * hand-retyped copy of the roster can't drift out of sync with the real one).
 * A bare `process.env` therefore runs in a browser too, where `process` does
 * not exist — and because it sits at MODULE SCOPE it throws while the module
 * is being evaluated, taking the whole import graph down with it: a blank
 * page, no error boundary, nothing rendered.
 *
 * That is not hypothetical. It shipped on 2026-09-03 (commit e2dce39, the one
 * that started importing this file from the client) and blanked the Vite dev
 * server until 2026-09-04. Production happened to survive only because Rollup
 * tree-shakes this constant out of the bundle entirely — so `npm run build`,
 * `tsc --noEmit` and the whole test suite were all green while the dev server
 * showed nothing at all. It is the second time this project has lost a page to
 * a node-only global evaluated at module scope.
 *
 * Guarded here rather than by removing the import: the client reading the real
 * roster is the correct arrangement, it just must not assume Node.
 * tests/clientGraph.test.ts imports this module with `globalThis.process`
 * deleted, which is the only check that actually fails when this breaks.
 */
const env: Record<string, string | undefined> =
  typeof process !== "undefined" && process.env ? process.env : {};

function template(
  id: string,
  src: { name: string; stats: HeroTemplate["base"]; skills: HeroTemplate["skills"] },
  rarity: HeroTemplate["rarity"],
  element: Element,
  growthPct: number,
  /** Cosmetic class — playable heroes only; omit for monster/enemy templates. */
  heroClass?: HeroClass,
  /** DISPLAY-ONLY role for monsters (the UI's "Type" row) — never combat. */
  role?: HeroClass,
): HeroTemplate {
  return {
    id, name: src.name, rarity, element, base: src.stats, growthPct, skills: src.skills,
    ...(heroClass ? { class: heroClass } : {}),
    ...(role ? { role } : {}),
  };
}

// Class assignment (cosmetic, per the designer). Playable heroes carry a real
// `class` (gear-eligible, flat-growth leveling); monsters stay classless (no
// gear/class system) but carry a display-only `role` so the unit-info popup's
// "Type" row can read mage/warrior/... instead of repeating the element, which
// the medallion already shows. Each role is read off the monster's own kit,
// not invented: casters -> mage, healer/debuffer -> cleric, bruisers ->
// warrior, fast strikers -> hunter.
// Declared in tools/character.py's manifest, which gates a character going live.
//
// "Revising the character-adding process" / roster unification (2026-08-28) —
// the designer's own decision, in two passes: the Sprite Lab catalog IS the
// official roster.
//   Phase 1 (additive): flena/lena/ryass/grayet/dagerna promoted from `role`
//     (display-only) to a real `class` below — their own `role` value already
//     matched the class they needed, so this moved the same value from one
//     field to the other, no design work. `zombie` stays classless/enemy-only.
//   Phase 2 (subtractive, THIS pass): the 8 legacy placeholder templates —
//     knight/cleric/rogue/mage (Aqua/Zephyr/Cinder/Thorus, the old starters)
//     and goblin/orc/shaman/ogre (their matching monster set) — REMOVED from
//     this registry entirely. Every downstream reference was migrated first:
//     the summon pool, the starter quartet, hellvorge-1 and the tower pool (all
//     below), plus the client's own lookup tables and 12 test files. Their
//     engine fixtures (KNIGHT/CLERIC/... in src/fixtures/heroes.ts) are
//     deliberately KEPT — tests/engine/manual.test.ts and tests/waves.test.ts
//     import those directly as raw HeroConfigs, which is the engine layer,
//     not this game-layer registry. Their 2D/3D art was MOVED (never deleted)
//     to web/_legacy_prerepack/heroes/, and `knight` keeps its HERO_SHEETS +
//     attack-kind entries on purpose — see heroArt.ts's own LEGACY note and
//     characterCompleteness.test.ts's SPRITE_ONLY_IDS for both exceptions.
const BASE_HEROES: Record<string, HeroTemplate> = {
  // THE GRAVEYARD FIGHTS AS ONE ELEMENT, 2026-09-25, on the designer's call:
  // the dungeon is a graveyard, so its monsters are dark. Three of the six
  // move (skeleton wind->dark, gargoyle water->dark, deathknight water->dark);
  // zombie and gravedigger were already dark and are untouched.
  //
  // THE WITCH JOINED THEM ON 2026-10-09 (the designer's call): DARK, not
  // water. She had stayed water on 2026-09-25, tinted in it and with a blue
  // aura, while every spell of hers was drawn as dark magic (spellLooks.ts:
  // her hex, her violet skulls); the two decisions disagreed on screen. Her
  // palette follows her element (BASE_RAMPS.witch), so a player reading her
  // colour and a player reading the matchup are still told the same thing.
  //
  // THIS MOVES THE CURVE and the enemy levels below were re-solved for it -
  // see the note on `difficulty.targets`. Element is not decoration here: the
  // reference team is dagerna(wind) / lena(light) / flena(lightning) /
  // ryass(ice), and against an all-dark dungeon flena's +30% vs water and
  // ryass's +30% vs wind both stop existing, while lena (light) goes from
  // neutral to symmetric +30% in both directions.
  skeleton: template("skeleton", SKELETON, "common", "dark", 6, undefined, "hunter"),
  gargoyle: template("gargoyle", GARGOYLE, "rare", "dark", 7, undefined, "warrior"),
  witch: template("witch", WITCH, "rare", "dark", 7, undefined, "mage"),
  // An ELITE since 2026-10-09 (the lich became the boss): epic and the epic
  // monsters' growth, like the bone golem - was legendary, 9.
  deathknight: template("deathknight", DEATHKNIGHT, "epic", "dark", 7, undefined, "mage"),
  // Lich - added 2026-10-09 on the designer's brief: the graveyard's BOSS, a
  // dark mage MONSTER that raises the fallen (fixtures/heroes.ts). The boss's
  // rarity and growth the deathknight had. Classless like every monster.
  lich: template("lich", LICH, "legendary", "dark", 9, undefined, "mage"),
  // Banshee - added 2026-10-08 on the designer's brief: a dark mage MONSTER,
  // the witch's kit with single/AoE/single targeting (fixtures/heroes.ts),
  // so the witch's rarity and growth. Classless like every monster. Not
  // placed in any dungeon yet - that is the designer's call.
  banshee: template("banshee", BANSHEE, "rare", "dark", 7, undefined, "mage"),
  // Bone Golem - added 2026-10-08 on the designer's brief: an EARTH melee
  // tank MONSTER (element his call), a team defense buff and a charged stun
  // blow (fixtures/heroes.ts). The zombie's rarity and growth - the other
  // tank. Classless like every monster, role warrior (a bruiser). Not placed
  // in any dungeon yet - that is the designer's call.
  bonegolem: template("bonegolem", BONEGOLEM, "epic", "earth", 7, undefined, "warrior"),
  // Task C content pass — originally 5 Sprite Lab characters with visual
  // assets (HERO_SHEETS entries) but no combat data, classless (role only).
  // Elements are each a distinct, previously-unused ring/pair value (earth/
  // ice/lightning/light/dark) — none of the 12 templates above used any of
  // them before this pass. light (lena) and dark (zombie) have no shipped
  // icon PNG yet (web/public/elements/) — safe by the fallbacks Task E
  // already added.
  //
  // "Revising the character-adding process" / roster unification
  // (2026-08-28): the designer's own decision — the Sprite Lab catalog IS the
  // official roster — promoted flena/lena/ryass/grayet/dagerna from `role` (display-only)
  // to a REAL `class` (playable, flat-growth leveling, can equip gear). Their
  // OWN `role` value already matched the class they needed — no design work,
  // just moving the same value from one field to the other. `zombie` stays
  // classless/enemy-only (never asked to be promoted; used as a dungeon/tower
  // enemy, see below).
  zombie: template("zombie", ZOMBIE, "epic", "dark", 7, undefined, "warrior"),
  flena: template("flena", FLENA, "common", "lightning", 7, "hunter"),
  // memfis has no spell1 and no attack sheet: his autoattack plays spell2,
  // because combat/swingClip.ts falls back over attack -> spell1 -> spell2 ->
  // spell3 (he froze in idle before that fallback existed). The designer is
  // supplying a new .blend with the missing animations.
  // A WARRIOR since 2026-11-02 (the designer: he is one in the icon pack and
  // everywhere else) - before it, classless awaiting that call, with
  // `warrior` as a display role. So he and his eight variants (which take the
  // base's class, withVariants) wear warrior gear and level on the classed
  // table with the warrior's mods, like every other playable hero. Not in the
  // reference team (REFERENCE_TEAM_IDS); an account starts with no heroes at
  // all (createAccount). A man.
  memfis: template("memfis", MEMFIS, "common", "earth", 7, "warrior"),
  lena: template("lena", LENA, "rare", "light", 7, "cleric"),
  ryass: template("ryass", RYASS, "epic", "ice", 7, "mage"),
  // Grayet — approved 2026-08-25: water (visual match to his staff's cyan
  // crystal — not a collision with any of his own Sprite-Lab-only siblings).
  // Approved as epic (matching ryass, his fellow mage); LEGENDARY since the
  // designer's rarity table of 2026-09-08 (see SUMMON_TIER_FALLBACK below).
  // A man (fixtures/heroes.ts).
  grayet: template("grayet", GRAYET, "legendary", "water", 7, "mage"),
  // Dagerna — approved 2026-08-25: wind (the only unused element in the
  // Sprite-Lab roster besides fire — fits a fast dagger assassin), hunter
  // (matches her dagger-rogue archetype, same as rogue/Cinder's own class),
  // epic (matches the majority of her Sprite-Lab-only siblings).
  dagerna: template("dagerna", DAGERNA, "epic", "wind", 7, "hunter"),
  // Batch added 2026-09-06 (the designer's own rarity/class/element table,
  // approved before any of it was written). Grave Digger is the only MONSTER
  // of the six — classless, `role` only, same treatment as zombie above; the
  // other five are playable heroes with a real class. Elements were picked to
  // spread the roster rather than by theme alone: fire had NOBODY before this
  // pass and now has two (hanca, feekin), which is more reasonable than zero
  // when water already had four.
  gravedigger: template("gravedigger", GRAVEDIGGER, "common", "dark", 6, undefined, "warrior"),
  longbo: template("longbo", LONGBO, "common", "ice", 6, "hunter"),
  // Hanca is fire, not dark: a flintlock and gunpowder carry it better, and
  // the roster had no fire character at all.
  hanca: template("hanca", HANCA, "rare", "fire", 7, "hunter"),
  mesna: template("mesna", MESNA, "mythical", "earth", 9, "warrior"),
  mohan: template("mohan", MOHAN, "mythical", "light", 9, "hunter"),
  feekin: template("feekin", FEEKIN, "legendary", "fire", 9, "warrior"),
};

/**
 * The base registry plus every ELEMENTAL VARIANT, derived from its own single
 * declaration (`ELEMENTAL_VARIANTS`, variants.ts).
 *
 * A variant is a full character here — its own element, rarity, class, name
 * and skill ids — and is written down in exactly one place, because the first
 * one was written down in seven and the roster has 12 heroes against 8
 * elements. What it does NOT have is a .blend: it plays its base's animations
 * (`HeroSheets.sheetsFrom`), so there is no render config and nothing of its
 * own in the packed manifest.
 *
 * Skills are the base's, structurally: same targets, cooldowns and hits,
 * because those are what the shared animation depicts, and every effect the
 * base's kit writes out, at its chance (the designer, 2026-10-09: memfis's
 * guaranteed stun included). A bare debuff (`elementDefault`) is the one
 * effect that changes: it is the variant's own element's
 * (src/engine/elementEffects.ts). Only ids (always) differ; a row MAY rename
 * a skill or retune its multiplier (`VariantSkillOverride`), but today only
 * nightveil renames and none retunes.
 */
function withVariants(base: Record<string, HeroTemplate>): Record<string, HeroTemplate> {
  const out = { ...base };
  for (const v of ELEMENTAL_VARIANTS) {
    const src = base[v.base];
    // A row naming a base that does not exist is caught by validateVariants()
    // in the tests; skipping here keeps a bad row from taking the page down.
    if (!src) continue;
    out[v.id] = template(
      v.id,
      buildVariantConfig(v, { name: src.name, stats: src.base, skills: src.skills }),
      v.rarity,
      v.element,
      src.growthPct,
      v.heroClass ?? src.class,
      src.role,
    );
  }
  return out;
}

const HEROES: Record<string, HeroTemplate> = withVariants(BASE_HEROES);

/**
 * Class stat modifiers — relative percentage multipliers applied to the hero's
 * BASE leveled stats (before gear), in `applyClassMods` (`heroes.ts`). The
 * class's own unique stat is always `atk` under the hood (mage=Intelligence,
 * warrior=Strength, hunter=Dexterity, cleric=Holy — display-label only, see
 * `CLASS_LABELS` on the web side). Numbers are the designer's spec, kept as
 * simple percent deltas (e.g. 20 = ×1.20).
 */
export const CLASS_MODS: Record<HeroClass, Partial<Record<keyof Stats, number>>> = {
  mage: { atk: 20, def: -10, critDmg: 15, res: -15, hp: -15 },
  hunter: { atk: 5, spd: 15, critDmg: -10 },
  warrior: { atk: -15, def: 20, hp: 15, spd: -15, res: 10, acc: -15 },
  cleric: { atk: 15, def: -15, hp: -15, res: 10, spd: 15 },
};

/**
 * Which templates a summon may return — a BOOLEAN list, not a tier list.
 *
 * WHICH tier a hero can be pulled from is their own `rarity` field above, and
 * it is not written down a second time. `summon.pool` used to be that second
 * copy: ten of its eleven entries merely repeated the rarity already declared
 * for that hero, and the eleventh (dagerna, `epic`, listed under `common` AND
 * `legendary`) disagreed with it — not a design, a patch over an empty tier
 * (now SUMMON_TIER_FALLBACK). Deriving the pool removes the only place those
 * two facts could drift apart, and the old comment claiming placement is
 * "INDEPENDENT of their own rarity" argued it from cleric and mage, two
 * templates deleted from this registry on 2026-08-28.
 *
 * Membership is a real decision, so it stays written down here. It cannot be
 * inferred:
 *   - rarity does not imply it — `lich` is `legendary` and is a MONSTER,
 *     it must never drop from a scroll;
 *   - `class` does not imply it either — the monsters are classless and
 *     never summonable, while `memfis` was classless (until 2026-11-02)
 *     and seven of his variants (Firem, Wafis, ...) are in the pool.
 * `memfis` also still lacks `attack`/`spell1` sheets, so he and his variants
 * swing with `spell2` (combat/swingClip.ts's fallback), awaiting a new .blend.
 * Since 2026-09-25 no BASE is in this set (below).
 */
const SUMMONABLE: ReadonlySet<string> = new Set([
  // THE ELEVEN BASES LEFT ON 2026-09-25, and the set is variants only now.
  //
  // Each of them has a full eight, and a base standing in the pool beside its
  // own eight is the same character twelve times: one draw in nine would have
  // been a base, and the one it duplicates is whichever variant shares its
  // element. Taking them out is what every `blocked` string in variants.ts
  // meant by "enters the summon pool together with removing the bases from
  // SUMMONABLE" - that step is this one, and those strings are gone with it.
  //
  // A BASE LEAVING THE POOL TAKES NOTHING AWAY FROM ANYBODY. This set is read
  // in exactly one place, `buildSummonPool` below, which decides what a SCROLL
  // may roll. An account's heroes live in its own save; nothing in the account,
  // the collection or the team consults this - see tests/game/summon-pool.test.
  //
  // Every elemental variant is summonable — it is a character, not a skin —
  // EXCEPT one carrying `blocked`. What is left carrying it is one row per base:
  // the variant of the base's OWN element, which would be the same character in
  // the same colour drawn from one set of sheets. That reason is on each of
  // those rows, in its own words.
  ...ELEMENTAL_VARIANTS.filter((v) => !v.blocked).map((v) => v.id),
]);

/**
 * Where a rarity draws from when NOTHING summonable declares it.
 *
 * An empty tier is not a cosmetic gap: `summon.ts` throws EMPTY_SUMMON_POOL,
 * and 6.7% of classic rolls (10% premium) plus every pity-forced 30th summon
 * land on `legendary`. One line here states what the roster is missing, in the
 * one place someone would look; when a real legendary HERO exists, delete the
 * line and nothing else changes.
 */
const SUMMON_TIER_FALLBACK: Partial<Record<Rarity, Rarity>> = {
  // EMPTY, and that is the point. It held `legendary: "epic"` for one commit,
  // because no legendary HERO existed and an epic had to stand in. The
  // designer's own rarity table (2026-09-08) made grayet and feekin legendary,
  // so every tier now has heroes who genuinely declare it and nothing borrows
  // from anywhere. The mechanism stays wired and tested for the next time a
  // tier runs dry — one line brings it back.
  //
  // Nothing throws when a tier IS empty: this module is evaluated by the
  // client bundle, where a module-scope throw is a blank page (see `env`
  // above for the time that shipped). The guard is a test instead —
  // tests/game/summon-pool.test.ts, "has a candidate in every tier".
};

const RARITY_TIERS: readonly Rarity[] = ["common", "rare", "epic", "legendary", "mythical"];

/**
 * The tiers spelled the way the UI spells them ("Mythical"), for the tutorial
 * line that tells a new player what a Hero can come out as. DERIVED from
 * RARITY_TIERS rather than written out: a sixth tier has to change that
 * sentence, and a sentence somebody has to remember to change goes stale.
 */
const RARITY_TIER_NAMES = RARITY_TIERS.map((r) => `${r.charAt(0).toUpperCase()}${r.slice(1)}`);
const RARITY_TIER_LIST = [RARITY_TIER_NAMES.slice(0, -1).join(", "), RARITY_TIER_NAMES.slice(-1).join("")]
  .filter(Boolean)
  .join(" or ");

/**
 * Group the summonable templates by their OWN declared rarity, then fill any
 * tier still empty by following `fallback` (chained, cycle-safe).
 *
 * Exported so a test can pass templates it made up and prove the grouping came
 * from `rarity` — a test against the real registry would pass just as happily
 * against a hardcoded list that happens to match today.
 */
export function buildSummonPool(
  heroes: Record<string, HeroTemplate>,
  summonable: ReadonlySet<string>,
  fallback: Partial<Record<Rarity, Rarity>>,
): Record<Rarity, string[]> {
  const pool = Object.fromEntries(RARITY_TIERS.map((r) => [r, [] as string[]])) as Record<Rarity, string[]>;
  for (const [id, t] of Object.entries(heroes)) {
    if (summonable.has(id)) pool[t.rarity].push(id);
  }
  for (const tier of RARITY_TIERS) {
    if (pool[tier].length > 0) continue;
    const seen = new Set<Rarity>([tier]);
    for (let from = fallback[tier]; from && !seen.has(from); from = fallback[from]) {
      seen.add(from);
      if (pool[from].length > 0) {
        pool[tier] = [...pool[from]];
        break;
      }
    }
  }
  return pool;
}

/** The live pool. Never edited by hand — change a `rarity`, or SUMMONABLE. */
export const SUMMON_POOL: Record<Rarity, string[]> = buildSummonPool(
  HEROES,
  SUMMONABLE,
  SUMMON_TIER_FALLBACK,
);

/** Default config (placeholder numbers). Regen = 1 energy / 20 min. */
/**
 * CHAPTERS — how far the game goes, and how far a hero may grow with it.
 *
 * The hero level cap used to be a constant (20). It is a chapter's number now:
 * while Nelychbo is the furthest chapter a player has finished, heroes stop at
 * 20 and gear drops in 1..20. Chapter 2 (Fenrirs / the `hellvorge` region)
 * raises both — it is deliberately NOT here yet: that region has no monsters of
 * its own and no balance pass, and a chapter whose numbers nobody has simulated
 * is a promise the game cannot keep. Adding it is one entry, not an edit
 * through the config.
 *
 * `windhaven-1` (windhaven) and `verdanthia-1` (verdanthia) are outside the chapters on
 * purpose too: they sit between the two regions and nobody has decided which
 * chapter owns them. Until someone does, they keep today's behaviour exactly.
 */
const CHAPTERS: ChapterDef[] = [
  {
    id: "nelychbo",
    name: "Nelychbo",
    regionId: "nelychbo",
    // Lord's Grave, the region menu's 8th stage — the chapter's final boss.
    bossDungeonId: "nelychbo-boss",
    heroLevelCap: 20,
    dropLevels: { min: 1, max: 20 },
  },
];

/** What the tutorial's free Shop offer hands over, and what its x10 opens. */
export const STARTER_SCROLLS = 10;

/**
 * Unlocking a hero's 2nd and 3rd spell (`spellUnlock` below, spellunlock.ts).
 * Named here because the tutorial reads it too: it raises the team to the
 * 2nd spell's level and hands over exactly its price, so the step that has
 * the player unlock it can never be one they cannot pay for. One price for
 * every rarity - there is no per-rarity table.
 */
export const SPELL_UNLOCK_TIERS: ReadonlyArray<{ requiredLevel: number; goldCost: number }> = [
  { requiredLevel: 5, goldCost: 800 },
  { requiredLevel: 10, goldCost: 2500 },
];
/** The 2nd spell's tier: what the tutorial's skill steps teach on. */
const SECOND_SPELL = SPELL_UNLOCK_TIERS[0]!;

/**
 * NELYCHBO'S DIFFICULTY CURVE (2026-10-29, the designer: "tune the whole
 * Nelychbo curve at once"). A typical player's FIRST try at each row, played
 * through the chapter the way a real one gets there (tools/progress_sim/sim.ts
 * --table: the team, gear and levels the rows before it give, with the
 * farming the curve forces), aims at rows 1-2 ~85 %, 3-5 ~65 %, 6-7 ~55 %,
 * Lord's Grave ~40 % - rising smoothly, no wall under 30 %, a row cleared in
 * a few tries. Measured on three samples of 200 players (tools/progress_sim).
 * The same curve since 2026-11-01 on quicker fights: HP and DEF x0.8 (row 2
 * HP x0.85), a monster's ATK up to hold each row's win.
 *
 * Every row plays its dungeon's own waves and its published scene (a row
 * here sets no enemies, dungeonRows.ts); what it sets:
 *   sceneLevel - every scene monster's level (scene-dungeon.ts);
 *   atkScale   - on top of difficulty.dungeonAtkMult (x9). That x9 was solved
 *                on 2026-10-05 for teams of level 10-16, and the chapter
 *                MET it whole at row 3, coming from the tutorial's x1 with a
 *                level-5 team: 0 % at row 3 even with every monster at level
 *                1, and ~60 runs of row 2 to get past it. It stays global (the
 *                other regions, the Tower and difficulty.targets are solved
 *                at it); Nelychbo's rows take ~0.3 of it (x2.3-3.4), the
 *                tutorial's row 2 x4 of its x1;
 *   hpScale    - on top of difficulty.dungeonHpMult (x0.5);
 *   defScale   - DEF, which the difficulty multipliers leave alone;
 *   locationLevel - the location's level for gear (gear.locationDrops, the
 *                designer, 2026-11-12): a win drops 0-2 pieces 2-4 levels
 *                under it, never under 1; Lord's Grave (8-3, the chapter's
 *                boss) drops at its 20 exactly. Row 1 ("1-1") drops none.
 *                Rising 2 a row from row 2's 6 to row 7's 16.
 * Hard mode is these rows with hardMode.statMult on top, as before.
 *
 * A monster's spells open by its level like a hero's (2 at 5, 3 at 10), so
 * Lord's Grave's lich stands at 10 (`sceneLevels`): at the row's 8 he lost
 * Raise the Fallen, his third. Raising, his wave ran into the per-wave turn
 * cap as a draw (~70 of 200 first tries at its old HP), hence its HP x0.3.
 */
const NELYCHBO_ROWS = {
  2: { sceneLevel: 5, atkScale: 5, hpScale: 0.85, defScale: 0.8, locationLevel: 6 },
  3: { sceneLevel: 3, atkScale: 0.45, hpScale: 0.52, defScale: 0.8, locationLevel: 8 },
  4: { sceneLevel: 4, atkScale: 0.5, hpScale: 0.4, defScale: 0.8, locationLevel: 10 },
  5: { sceneLevel: 5, atkScale: 0.56, hpScale: 0.44, defScale: 0.8, locationLevel: 12 },
  6: { sceneLevel: 6, atkScale: 0.35, hpScale: 0.4, defScale: 0.8, locationLevel: 14 },
  7: { sceneLevel: 7, atkScale: 0.39, hpScale: 0.4, defScale: 0.8, locationLevel: 16 },
  8: { sceneLevel: 8, sceneLevels: { 3: { lich: 10 } }, atkScale: 0.515, hpScale: 0.24, defScale: 0.8, locationLevel: 20, dropsAtLocationLevel: true },
} as const satisfies Record<number, DungeonRowFight>;

/** The dungeon a request that names none plays (the routes' default): the
 *  first one, named rather than taken as "whichever key comes first". */
export const DEFAULT_DUNGEON_ID = "nelychbo-1";

/** One price for every config dungeon run, by difficulty (GameConfig.dungeonEnergy). */
export const DUNGEON_ENERGY = { normal: 4, hard: 8 } as const;

export const DEFAULT_CONFIG: GameConfig = {
  // The designer, 2026-10-11: max 40, +1 permanent slot per 2 summoner levels
  // (energyCap, energy.ts); a dungeon run costs 4 on normal and 8 on hard.
  // REGEN is NOT the designer's number: at the old 1 per 10 min, 4 energy a run doubled
  // the runs a day at the grind dungeon (windhaven-1 cost 8) and broke the
  // pacing the balance invariants ask for (tests/balance.test.ts: a hero team maxes in
  // 1.1 days instead of 2-6). 1 per 20 min gives back exactly the old runs a
  // day, and a 40 bar fills in 13 h - a PLACEHOLDER waiting for a design call.
  energy: { regenMs: 20 * 60 * 1000, cap: 40, slotEveryLevels: 2 },
  dungeonEnergy: DUNGEON_ENERGY,
  // Hard mode's stat multiplier is a PLACEHOLDER: the designer asked for "the
  // same monsters, only higher stats" and left the number open.
  hardMode: { statMult: 1.5 },
  // A lost fight pays a fifth of the win's gold and XP, so a loss is not for
  // nothing - PLACEHOLDERS waiting for the designer's numbers.
  defeatShare: { goldFrac: 0.2, xpFrac: 0.2 },
  // A fight GIVEN UP (a dungeon's QUIT) pays far less than one fought to the
  // end: a twentieth of the win's gold and XP (the designer, 2026-10-18) - a
  // PLACEHOLDER, kept apart from the loss's.
  forfeitShare: { goldFrac: 0.05, xpFrac: 0.05 },
  // "Beginnings are always hard": three Basic Scrolls with the knight's word
  // after the first lost dungeon fight (the designer, 2026-10-19; the number
  // is final, the words are a placeholder).
  firstLossScrolls: 3,
  starting: { energy: 40, gold: 0 },
  seedSalt: "", // set a server-only secret in production
  heroes: HEROES,
  // Flat-growth leveling for classed (playable) heroes:
  //   stat = baseByRarity + gainByClass × rarityGainMult × (level-1)
  // Class = SHAPE (mage stacks ATK, warrior DEF/HP, hunter SPD/ATK, cleric bulkish
  // support), rarity = SCALE. Every number is a PLACEHOLDER — the designer retunes.
  // Design targets (the designer's spec): level-1 stats are SMALL (two-digit
  // ATK/DEF — early levels feel like big progress), the lvl-1 rarity gap is mild
  // (~1.2× common→mythical), and at MAX hero level (20) a mythical ends ~1.8× a
  // common (gains ≈ base/6.3 per level + gain mult 2.0 make that come out).
  // SPD/ACC/RES differ only slightly by rarity; crit gets NO rarity scaling.
  // Tuning reminder: per-hit damage plateaus at DEF_CONST × (atk gain / def gain)
  // when both sides level equally, so HP gains are what set fight length.
  leveling: {
    baseByRarity: {
      common: { hp: 750, atk: 55, def: 40, spd: 98 },
      rare: { hp: 790, atk: 58, def: 42, spd: 99 },
      epic: { hp: 830, atk: 61, def: 44, spd: 100 },
      legendary: { hp: 880, atk: 64, def: 47, spd: 102 },
      mythical: { hp: 900, atk: 66, def: 48, spd: 104 },
    },
    // Gains tuned to the designer's lvl-20 mythical targets: mage ATK ≈ 520,
    // warrior HP ≈ 6000, warrior RES 30 / mage RES 15 (RES grows a touch per
    // level; ACC + crit never grow). SPD/DEF gains kept deliberately shallow —
    // gear % substats are where the big lategame spread comes from.
    gainByClass: {
      mage: { hp: 66, atk: 9.2, def: 3.6, spd: 0.45, res: 0.22 }, // glass cannon — ATK snowballs
      hunter: { hp: 80, atk: 8, def: 5.4, spd: 0.65, res: 0.2 }, // fast decent-DPS — the fastest-growing SPD
      warrior: { hp: 105, atk: 4, def: 8, spd: 0.5, res: 0.22 }, // tank — effective HP scales, damage doesn't
      cleric: { hp: 88, atk: 6.5, def: 6.3, spd: 0.55, res: 0.2 }, // support — modest everything, heals scale off HP
    },
    rarityGainMult: { common: 1, rare: 1.2, epic: 1.4, legendary: 1.7, mythical: 2 },
    accResBonusByRarity: { common: 0, rare: 1, epic: 2, legendary: 3, mythical: 5 },
  },
  // Shown on the map but closed to everyone until the designer takes an id out
  // of this list (the designer, 2026-11-12): Fenrirs (`hellvorge`), and
  // Windhaven and Verdanthia - the map kept those two dark, but the server
  // opened their rows to anyone who had finished Nelychbo.
  progression: { chapters: CHAPTERS, comingSoonRegions: ["hellvorge", "windhaven", "verdanthia"] },
  dungeons: {
    // ── DIFFICULTY CURVE ──────────────────────────────────────────────────
    // Enemy levels below are a BALANCE BLOCK: they were solved by simulation
    // (60 seeds per cell, the real starter team, real gear rolls), not chosen
    // by feel, and `difficulty.targets` right below records what each one is
    // supposed to produce. `tests/difficulty.test.ts` re-runs that simulation,
    // so changing a level here fails CI unless the target moves with it.
    "nelychbo-1": {
      id: "nelychbo-1",
      // The three dungeons of region `nelychbo` are named after the island the
      // knight actually sends the player to (the designer's call, 2026-09-27);
      // the dungeons of OTHER regions keep their own names. The screen title is
      // not this — it is "<region> — <location>" (regionStages.battleTitle) —
      // so this name is now the internal/balance one and the fallback.
      name: "Nelychbo I",
      region: "nelychbo",
      energyCost: DUNGEON_ENERGY.normal,
      // THE TUTORIAL. Region-menu stages 1-2. Deliberately clearable by ANY
      // team at level 1 with no gear (simulated: 100%) — it is also the ONLY
      // dungeon at gate 1, so it is the sole entry point for player XP, and a
      // loss pays only `defeatShare` of a win (nothing inside the tutorial). Making this
      // harder strands a new account with no way to level at all: the only
      // ungated alternative is casual PvP Easy, which is 540 energy (~3.8 days)
      // to reach player level 10 versus 72 energy (~0.5 days) here.
      // The boss that used to be this dungeon's stage 3 now lives in nelychbo-2.
      //
      // ROW 1 ("1-1") is the tutorial's stage and fights on its own terms
      // (`rows`, dungeonRows.ts; the designer, 2026-10-03): at a quarter of the
      // HP the rest of this dungeon has (half until 2026-10-19), players first. Its four enemies below were
      // the 1-1 scene's line-up on 2026-10-03; since 2026-10-18 every server
      // fields the PUBLISHED scene's (skeletons and zombies, scene-dungeon.ts),
      // and these stand only where none is published. Row 2 plays the waves
      // below, unchanged. Simulated at hero level 1 with the reference team:
      // 100% either way.
      rows: {
        1: {
          enemies: [
            { heroId: "gravedigger", level: 2 },
            { heroId: "witch", level: 2 },
            { heroId: "witch", level: 2 },
            { heroId: "gravedigger", level: 2 },
          ],
          // A quarter of the HP since 2026-10-19 (half before): the first
          // fight must be a sure win (the designer). At 0.25 every hero a new
          // account can summon wins it ALONE at level 1 on auto, against the
          // published scene's line-up; at 0.5, 42 of 77 lost alone
          // (tests/game/tutorialSureWin.test.ts).
          hpScale: 0.25,
          // The player always takes the first turn here (the designer,
          // 2026-10-13): the tutorial teaches the bars, the speed and a skill
          // before anyone moves, and a witch opening the fight read as the
          // enemy attacking while the knight still talks. The slowest hero a
          // new account can summon has SPD 86 at level 1 (the Feek family);
          // these enemies have 96 (grave digger) and 104 (witch). x0.8 puts
          // them at 77 and 83, under every summonable hero, while keeping
          // their own order. `tutorialFirstTurn.test.ts` starts the real fight
          // with every summonable hero alone and fails if one does not move
          // first. Only this row: the rest of nelychbo-1 and every other
          // dungeon keep their speed.
          spdScale: 0.8,
          // ...and since 2026-10-18 by the turn order itself, whatever the
          // line-up: the published 1-1 scene's skeletons outrun 21 summonable
          // heroes even at x0.8. Round 1 is every hero, then every enemy
          // (BattleInput.alliesFirst, atb.ts); x0.8 stays, the designer's call.
          alliesFirst: true,
          // No gear drops on 1-1 (the designer, 2026-11-12): every other
          // location drops 0-2 pieces (NELYCHBO_ROWS, gear.locationDrops).
          noGearDrop: true,
        },
        2: NELYCHBO_ROWS[2],
      },
      enemies: [
        { heroId: "skeleton", level: 2 },
      ],
      stages: [
        // No boss here (no `boss` mark): the boss moved to nelychbo-2. Until
        // 2026-10-18 both were flagged boss for standing in the last stage.
        [{ heroId: "skeleton", level: 2 }, { heroId: "gargoyle", level: 2 }],
      ],
      loot: {
        goldMin: 120,
        goldMax: 280,
        scrollChance: 8,
        // mat-herb (35%) and mat-wood (20%) were removed 2026-10-04: nothing in
        // the game used them, and they only ever showed as a stand-in icon.
        items: [
          // No Upgrade materials here: rows 1-2 (Outskirts, South) come before
          // Paths, the first location that drops them (2026-10-09, nelychbo-2).
        ],
      },
      rewardXp: 50,
      heroXp: 40,
    },
    "nelychbo-2": {
      id: "nelychbo-2",
      // NOT "— Lord's Grave", which it called itself while running rows 3-7:
      // Lord's Grave is row 8 and `nelychbo-boss` is the dungeon that runs it.
      name: "Nelychbo II",
      region: "nelychbo",
      energyCost: DUNGEON_ENERGY.normal,
      // Region-menu stages 3-7 of the FIRST region: the first real check.
      // (Stage 8, Lord's Grave, is its own dungeon now — "nelychbo-boss".)
      //
      // RE-SOLVED 2026-09-25 for the all-dark graveyard (stage 9 -> 8, boss
      // 12 -> 11). Simulated, 60 seeds, reference team: level 10 with no gear
      // = 0%; level 10 + 2 geared (lv10) = 35%; level 12 + 2 geared (lv2) =
      // 70%. Before the element change those two read 23% and 68%, so the
      // second is restored and the first sits higher; the alternative measured
      // was boss 12 -> 11 alone, which gives 28% and 77% instead.
      //
      // The numbers this comment used to carry (43% / 98% / 27% / 88%) were
      // already stale: they predate flena going epic -> common on 2026-09-08,
      // which is what the two `pending` rows in difficulty.targets record.
      // Those bands are still nobody's decision and are untouched here.
      //
      // Rows 3-7 play these waves through their published scenes at the
      // chapter curve's levels and scales (NELYCHBO_ROWS, 2026-10-29); the
      // levels below stand where no scene is published, and for the bands.
      rows: { 3: NELYCHBO_ROWS[3], 4: NELYCHBO_ROWS[4], 5: NELYCHBO_ROWS[5], 6: NELYCHBO_ROWS[6], 7: NELYCHBO_ROWS[7] },
      enemies: [
        { heroId: "skeleton", level: 8 },
        { heroId: "gargoyle", level: 8 },
      ],
      stages: [
        // The deathknight fights here as an elite since 2026-10-09, at the
        // wave's level; the lich took his place as the boss, at his level.
        [{ heroId: "witch", level: 8 }, { heroId: "zombie", level: 8 }, { heroId: "deathknight", level: 8 }],
        // `boss: true` is what makes him the boss (DungeonEnemy.boss), not the
        // stage he stands in; a published scene that fields him in this wave
        // takes the mark with him (scene-dungeon.ts), one that does not has no boss.
        [{ heroId: "lich", level: 11, boss: true }],
      ],
      loot: {
        goldMin: 180,
        goldMax: 400,
        scrollChance: 12,
        // Nelychbo's 4th location, Paths, is the first to drop the Upgrade
        // building's materials (the designer, 2026-10-09). Paths runs this
        // dungeon - and so does East, the 3rd: loot is the dungeon's, never a
        // row's (DungeonDef.rows), so East drops them too.
        items: [
          { itemId: "upgradeq1", chance: 50 }, // iron
          { itemId: "upgradeq2", chance: 10 }, // Rekin metal
        ],
      },
      rewardXp: 70,
      heroXp: 55,
    },
    "nelychbo-boss": {
      id: "nelychbo-boss",
      name: "Nelychbo — Lord's Grave (Boss)",
      region: "nelychbo",
      energyCost: DUNGEON_ENERGY.normal,
      // THE CHAPTER FINALE: region-menu stage 8, and the only way to finish
      // Nelychbo (config.progression.chapters). Everything the chapter gates
      // hangs off winning this once, so it has to be a real fight the cap can
      // actually beat.
      //
      // RE-SOLVED 2026-09-25 for the all-dark graveyard: every level down one
      // (17 -> 16, 18 -> 17, 20 -> 19). Simulated, 60 seeds, reference team:
      //   lv16 + 4 geared (lv14) = 45%  — a stretch, the way a finale should be
      //   lv18 + 4 geared (lv16) = 92%
      //   lv20 + 4 geared (lv18) = 100%
      // Which is the curve it had at the old levels against the old elements
      // (45% / 93% / 100%) — the finale is meant to feel the same, not easier.
      // At the old levels the same three read 28% / 75% / 100%, and the first
      // two are the rows that failed: the reference team is dagerna(wind) /
      // lena(light) / flena(lightning) / ryass(ice), and an all-dark dungeon
      // takes flena's +30% vs water and ryass's +30% vs wind away at once.
      //
      // Harder than verdanthia-1 at the same level and below hellvorge-1, which it opens
      // the road to.
      //
      // DEATHKNIGHT 19 -> 22 (2026-10-05, the designer's call): after the
      // balance pass (hp 0.5 / atk 9 / boss resistance, spells by level) the
      // lv16 stretch measured 83% against its 30-60 band, and the global
      // multipliers cannot move it without moving nelychbo-2. Reference team,
      // spells by level, 60 seeds (the test's) / 240 seeds:
      //   lv16 + 4 geared (lv14) = 55% / 58%  (band 30-60)
      //   lv18 + 4 geared (lv16) = 90% / 88%  (band 85-100)
      //   lv20 + 4 geared (lv18) = 100% / 98% (band 90-100)
      // 21 leaves lv16 at 70% (240 seeds), 23 drops lv18 to 81%: 22 is the one
      // level that holds both. The loot moves with it: a dropped piece's
      // level is the dungeon's highest enemy level, capped by the chapter's
      // 1-20 band, so common-legendary drops here are requiredLevel 20, not
      // 19 (+2.6% on every number, levelScale 1.90 -> 1.95; mythical was 20
      // already). Their price band, the gold and the XP are unchanged.
      enemies: [
        { heroId: "skeleton", level: 16 },
        { heroId: "zombie", level: 16 },
      ],
      // BANSHEE (2026-10-09, the designer's call): the wave before the boss -
      // second half of Nelychbo, never 1-1 or the tutorial's waves. She takes
      // the GARGOYLE's slot, beside the witch whose kit she shares, and the
      // wave keeps its size. Measured (60 seeds) before -> after: lv16 58 ->
      // 53%, lv18 92 -> 90%, lv20 98 -> 98%. In the witch's slot instead the
      // lv16 stretch read 63%, over its 30-60 band. A placeholder line-up.
      stages: [
        // The deathknight an elite at the wave's level, the lich the boss at
        // his (2026-10-09) - see nelychbo-2. The banshee keeps the place the
        // designer gave her the same day; the deathknight joins as the third.
        [{ heroId: "witch", level: 17 }, { heroId: "banshee", level: 17 }, { heroId: "deathknight", level: 17 }],
        [{ heroId: "lich", level: 22, boss: true }], // the chapter's last boss
      ],
      // Row 8 plays these waves through the published 8-1..8-3 scenes at the
      // chapter curve's level and scales (NELYCHBO_ROWS, 2026-10-29): its
      // monsters stood at the slot levels above (16 / 17 / 22) and a typical
      // first try won 0 %. The levels below stand where no scene is published,
      // and for difficulty.targets (a battle with no row).
      rows: { 8: NELYCHBO_ROWS[8] },
      loot: {
        goldMin: 340,
        goldMax: 660,
        scrollChance: 18,
        items: [ // the Upgrade building's materials, as in nelychbo-2
          { itemId: "upgradeq1", chance: 60 }, // iron
          { itemId: "upgradeq2", chance: 20 }, // Rekin metal
        ],
      },
      rewardXp: 140,
      heroXp: 110,
    },
    "windhaven-1": {
      id: "windhaven-1",
      name: "Whispering Forest II (Boss)",
      region: "windhaven",
      energyCost: DUNGEON_ENERGY.normal,
      // Was a single wave of level-5 enemies — the starter team cleared it 100%
      // at level 4, so it taught nothing. Now three waves and a real boss.
      // Simulated: lvl 12 + half the team geared = 15%; lvl 15 + full team = 90%.
      enemies: [
        { heroId: "skeleton", level: 9 },
        { heroId: "witch", level: 9 },
        { heroId: "gargoyle", level: 9 },
      ],
      stages: [
        [{ heroId: "witch", level: 10 }, { heroId: "zombie", level: 10 }],
        [{ heroId: "gargoyle", level: 12, boss: true }],
      ],
      loot: {
        goldMin: 220,
        goldMax: 480,
        scrollChance: 15,
        items: [ // the Upgrade building's materials, as in nelychbo-2
          { itemId: "upgradeq1", chance: 60 }, // iron
          { itemId: "upgradeq2", chance: 15 }, // Rekin metal
        ],
      },
      rewardXp: 90,
      heroXp: 70,
    },
    "verdanthia-1": {
      id: "verdanthia-1",
      name: "Gloom Cave I",
      region: "verdanthia",
      energyCost: DUNGEON_ENERGY.normal,
      // The gear wall proper: level alone no longer carries it.
      //
      // RE-SOLVED 2026-09-25 for the all-dark graveyard (stage 14 -> 13, boss
      // 16 -> 15). Simulated, 60 seeds, reference team: lv15 + 4 geared (lv14)
      // = 82%, lv18 + 4 geared (lv16) = 100% — which is the curve this dungeon
      // had the day before the element change, to the point.
      //
      // The numbers this comment used to carry (30% / 77% / 93%) were already
      // stale: they predate flena going epic -> common on 2026-09-08, which is
      // what the `pending` row in difficulty.targets records. That band is
      // still nobody's decision and is untouched here.
      enemies: [
        { heroId: "skeleton", level: 13 },
        { heroId: "zombie", level: 13 },
      ],
      // BONE GOLEM (2026-10-09, the designer's call): wave 2. He takes the
      // gargoyle's slot - both are the wave's warrior - so the wave keeps its
      // size. Measured (60 seeds) before -> after: lv15 97 -> 98%, lv18 100 ->
      // 100%. A placeholder line-up.
      stages: [
        // The deathknight an elite at the wave's level, the lich the boss at
        // his (2026-10-09) - see nelychbo-2. The bone golem keeps the place the
        // designer gave him the same day; the deathknight joins as the third.
        [{ heroId: "witch", level: 13 }, { heroId: "bonegolem", level: 13 }, { heroId: "deathknight", level: 13 }],
        [{ heroId: "lich", level: 15, boss: true }],
      ],
      loot: {
        goldMin: 280,
        goldMax: 560,
        scrollChance: 16,
        items: [ // the Upgrade building's materials, as in nelychbo-2
          { itemId: "upgradeq1", chance: 60 }, // iron
          { itemId: "upgradeq2", chance: 18 }, // Rekin metal
        ],
      },
      rewardXp: 110,
      heroXp: 90,
    },
    "hellvorge-1": {
      id: "hellvorge-1",
      name: "Gloom Cave II (Gargoyle)",
      region: "hellvorge",
      energyCost: DUNGEON_ENERGY.normal,
      // Endgame. Needs BOTH max hero level and upgraded gear — but it must stay
      // beatable at that ceiling, so it is deliberately not pushed further:
      // simulated lvl 18 + full team geared = 38%, lvl 20 + upgraded = 73%.
      // (An earlier, harsher candidate sat at 2% even at level 20 with a full
      // set — unbeatable at the hero level cap, i.e. a wall, and was rejected.)
      enemies: [
        { heroId: "zombie", level: 14 },
        { heroId: "skeleton", level: 15 },
      ],
      stages: [
        [{ heroId: "witch", level: 15 }, { heroId: "zombie", level: 15 }],
        [{ heroId: "gargoyle", level: 17, boss: true }],
      ],
      loot: {
        goldMin: 380,
        goldMax: 720,
        scrollChance: 20,
        items: [ // the Upgrade building's materials, as in nelychbo-2
          { itemId: "upgradeq1", chance: 65 }, // iron
          { itemId: "upgradeq2", chance: 22 }, // Rekin metal
        ],
      },
      rewardXp: 150,
      heroXp: 120,
    },
  },
  // ── DIFFICULTY TARGETS (balance block) ───────────────────────────────────
  // What the enemy levels above are SUPPOSED to produce. Every number was
  // measured with 60 seeds against the reference team (`referenceTeam()`,
  // its spells opened by level — tests/difficulty.test.ts); `heroLevel` is every
  // hero's level, `gearedHeroes` how many of the 4 wear a full 6-slot set, and
  // `gearLevel` the requiredLevel those pieces rolled at (which scales their
  // value bands). Tuning belongs HERE and in the dungeon levels above —
  // nothing else may hardcode a difficulty number.
  //
  // "Shorten the fights" pass: raising enemy HP alone (an earlier, rejected fix
  // for multi-hundred-turn fights) only ever produced FAKE difficulty — the
  // player's team was already winning the underlying stat race at every gate,
  // a bigger HP pool just made the win take longer, and the old whole-battle
  // 300-turn cap (engine/state.ts, DEFAULT_WAVE_MAX_TURNS today) cut the
  // fight off as a draw before it could resolve — read as "not a win" by the
  // old win% metric, LOOKING like real difficulty it never was. Fixed by
  // SHORTENING fights (dungeonHpMult) while making incoming damage real
  // (dungeonAtkMult), so an under-leveled/under-geared team gets a genuine,
  // fast LOSS instead of a slow, disguised eventual win — plus the turn cap
  // itself became PER-WAVE (not a running total across a multi-stage
  // dungeon) and was raised to 100 — see DEFAULT_WAVE_MAX_TURNS's own doc
  // comment in engine/state.ts for the full story, incl. the real bug a
  // naive whole-battle 50 would have caused (an unwinnable tutorial).
  //
  // Simulation was confirmed to fully exercise enemy skills/debuffs/AI
  // before this pass was finalized (autoPolicy drives BOTH sides identically
  // — see policy.ts and run.ts's own resolveBattle call, which is exactly
  // what tests/difficulty.test.ts replays) — dungeonAtkMult=5.5 is a real
  // number against a real fight, not against basic-attack-only enemies. It
  // is ALREADY exercised by both sides today, not just a future mechanic:
  // the default starter (dagerna) has a real atk-down debuff
  // (dagerna.crippling), and the tutorial-remapped enemy roster's own
  // skeleton has one too (skeleton.drain) — both fire in real battles
  // (confirmed via a live log dump), so this number already accounts for
  // debuff play, not basic-attack-only combat. Those were the kits of the
  // time: since 2026-10-05 every hero and monster plays spellyCharacters.txt's
  // kit (no dagerna.crippling or skeleton.drain any more).
  //
  // BALANCE PASS 2026-10-05 (the spellyCharacters.txt kits). Re-measured
  // with the reference team's spells opened by level, boss resistance in the
  // engine (BOSS_DEBUFF_FACTOR, src/engine/effects.ts) and a grid of
  // dungeonHpMult x dungeonAtkMult, every target's band kept as the intent
  // in its comment below. The designer picked hp 0.5 / atk 9 / boss
  // resistance 0.5: every target in band but the nelychbo-boss lv16 stretch.
  // The targets are `difficulty.targets`, replayed by tests/difficulty.test.ts.
  //
  // The multipliers are global, so they cannot separate the chapter finale
  // at lv16 (nelychbo-boss) from nelychbo-2 at lv10-12: every pair that keeps
  // nelychbo-2's rows in band leaves the lv16 finale at 80-95%. The finale
  // got its own fix instead - its deathknight at 22 (see nelychbo-boss
  // above) - and every target is now asserted.
  difficulty: {
    // Boss stat multiplier, applied to the LAST wave of a multi-stage dungeon.
    // Wired and tested, but 1.0 on purpose: the curve above was solved with
    // levels alone, and every target below was measured at 1.0. Raising it
    // makes those targets wrong until they are re-measured.
    bossStatMult: 1.0,
    // Every DUNGEON enemy's HP/ATK (buildEnemyTeam's dungeonId param — never
    // the tutorial nelychbo-1, "any team, no preparation", and never PvP's own
    // mirror-match NPC, which has its own separate levelScale knob). HP cut
    // to half so a fight resolves in well under DEFAULT_WAVE_MAX_TURNS
    // (engine/state.ts, 100 PER WAVE); ATK x9 so a real loss is possible when
    // the player is under-leveled/under-geared, not merely slower to win —
    // see DifficultyConfig.dungeonHpMult's own doc comment for the full
    // reasoning. DEF is untouched (only HP/ATK, per the designer's own spec).
    //
    // 0.5 / 9 (2026-10-05, was 0.4 / 5.5 for the old kits and an
    // autoattack-only reference team): the designer's pick from the balance
    // pass grid. At 240 seeds nelychbo-2's three rows measure 0 / 34 / 74%
    // (bands 0-10 / 25-60 / 70-100); ATK 10 already drops the 25-60 row to 20%
    // and the 70-100 row to 55%; ATK 8 lifts the 25-60 row to 58% (60 seeds).
    dungeonHpMult: 0.5,
    dungeonAtkMult: 9,
    // Tutorial-only HP cut (never ATK) — see DifficultyConfig.tutorialHpMult's
    // own doc comment. 0.1 measured to land nelychbo-1 at ~10 ally-turns
    // (was ~88 unscaled) while staying 100% winnable.
    tutorialHpMult: 0.1,
    // A row the curve cannot meet yet carries `pending` with what it
    // measures: a decision owed, never a band quietly widened to whatever the
    // game happens to do today. Four were pending since 2026-10-09: the lich took
    // the boss's place, raising the fallen, with the deathknight a wave before
    // him - the designer left the difficulty for later. On 2026-10-17 the
    // raising was narrowed to the lich's OWN wave's fallen (ENGINE_VERSION 15),
    // and in these config rosters he stands alone, so he never raises: three of
    // the four now meet their bands and are asserted again, and two rows left
    // theirs the other way (easier). Still the designer's to decide.
    targets: [
      // the tutorial: any team, no preparation
      { dungeonId: "nelychbo-1", heroLevel: 1, gearedHeroes: 0, gearLevel: 1, minWin: 95, maxWin: 100 },
      // stage 3+: level alone is not enough...
      { dungeonId: "nelychbo-2", heroLevel: 10, gearedHeroes: 0, gearLevel: 1, minWin: 0, maxWin: 10 },
      // ...half the team geared makes it a real fight...
      { dungeonId: "nelychbo-2", heroLevel: 10, gearedHeroes: 2, gearLevel: 10, minWin: 25, maxWin: 60,
        pending: "the lich raises only his own wave's fallen (2026-10-17) and stands alone here, so he never raises: measures 73% (60 seeds; 8% before); difficulty left to the designer" },
      // ...and the way out is reachable with the TUTORIAL's own drops
      { dungeonId: "nelychbo-2", heroLevel: 12, gearedHeroes: 2, gearLevel: 2, minWin: 70, maxWin: 100 },
      // deeper dungeons, a prepared team: 90-100%. They measure 95-100% (60
      // seeds); the bands are the intent, not a designed depth curve — that
      // needs per-dungeon settings, which do not exist yet.
      { dungeonId: "windhaven-1", heroLevel: 12, gearedHeroes: 2, gearLevel: 10, minWin: 90, maxWin: 100 },
      { dungeonId: "windhaven-1", heroLevel: 15, gearedHeroes: 4, gearLevel: 12, minWin: 90, maxWin: 100 },
      { dungeonId: "verdanthia-1", heroLevel: 15, gearedHeroes: 4, gearLevel: 12, minWin: 90, maxWin: 100 },
      { dungeonId: "verdanthia-1", heroLevel: 18, gearedHeroes: 4, gearLevel: 14, minWin: 90, maxWin: 100 },
      { dungeonId: "hellvorge-1", heroLevel: 18, gearedHeroes: 4, gearLevel: 14, minWin: 90, maxWin: 100 },
      // the ceiling must stay winnable — a wall here has no way out
      { dungeonId: "hellvorge-1", heroLevel: 20, gearedHeroes: 4, gearLevel: 20, minWin: 90, maxWin: 100 },
      // The chapter finale: a stretch at 16, comfortable at the cap.
      { dungeonId: "nelychbo-boss", heroLevel: 16, gearedHeroes: 4, gearLevel: 14, minWin: 30, maxWin: 60,
        pending: "the lich raises only his own wave's fallen (2026-10-17) and stands alone here, so he never raises: measures 92% (60 seeds); difficulty left to the designer" },
      { dungeonId: "nelychbo-boss", heroLevel: 18, gearedHeroes: 4, gearLevel: 16, minWin: 85, maxWin: 100 },
      { dungeonId: "nelychbo-boss", heroLevel: 20, gearedHeroes: 4, gearLevel: 18, minWin: 90, maxWin: 100 },
    ],
  },
  summon: {
    // Classic scroll + the 12h free roll share this table (the designer's rates).
    rates: { common: 52.8, rare: 25, epic: 15, legendary: 6.7, mythical: 0.5 },
    // Premium scroll — better odds (the designer's rates).
    premiumRates: { common: 21, rare: 40, epic: 25, legendary: 10, mythical: 4 },
    // DERIVED, not written: each summonable hero sits in the tier their own
    // `rarity` declares. Nothing to edit here — change the hero's rarity, or
    // their membership in SUMMONABLE (both above, with the reasoning).
    pool: SUMMON_POOL,
    freeRollCooldownMs: 12 * 60 * 60 * 1000, // 12h
    pityThreshold: 30, // guaranteed legendary on the 30th summon since a reset
  },
  gear: {
    // 6-slot, class-restricted, multi-substat gear. Every number below is a
    // PLACEHOLDER (the designer balances the real values later) — the mechanic is
    // what matters: rarity → substat COUNT (1..5), each substat's value band scales
    // by rarity AND by the item's `requiredLevel` (via `levelScale`), so a low-level
    // mythical is weaker than a high-level epic.
    dropChance: 35, // % of wins that drop a piece, where no locationLevel is set
    // A location's drops (the designer, 2026-11-12): 0-2 pieces a win, 2-4
    // levels under the location's level (NELYCHBO_ROWS), never under 1.
    locationDrops: { maxPieces: 2, below: { min: 2, max: 4 } },
    variance: 0.2, // up to 20% below the rarity high
    // Mirrors config.summon.rates for now (kept as an independent copy — may diverge).
    dropRates: { common: 52.8, rare: 25, epic: 15, legendary: 6.7, mythical: 0.5 },
    rarityMult: { common: 1, rare: 1.6, epic: 2.4, legendary: 3.5, mythical: 5 },
    slotCountByRarity: { common: 1, rare: 2, epic: 3, legendary: 4, mythical: 5 },
    // Placeholder per-(stat,flavor) base value band (before rarity/level scaling).
    // SPD has no `pct` entry — it's the one flat-only stat.
    // Flats sized to the small-number stat scale (two-digit lvl-1 ATK/DEF);
    // percents are scale-free.
    statBase: {
      hp: { flat: 50, pct: 8 },
      atk: { flat: 5, pct: 8 },
      def: { flat: 4, pct: 8 },
      spd: { flat: 3 },
      critRate: { flat: 5, pct: 5 },
      critDmg: { flat: 8, pct: 6 },
      acc: { flat: 8, pct: 6 },
      res: { flat: 8, pct: 6 },
    },
    // Percent substats are the PREMIUM roll: rarer than flat (pctChance < 50 →
    // the chased outcome / grind driver), and on WEAPONS they roll 50% higher
    // bands — a god-roll %-weapon is the top grind target.
    pctChance: 30,
    weaponPctMult: 1.5,
    weaponBaseDamage: { common: 2, rare: 4, epic: 8, legendary: 16, mythical: 32 },
    levelScale: 0.05, // +5% power per requiredLevel above 1 (placeholder)
    // The hero level a piece of each rarity requires at least — a floor under
    // the dungeon's own level hint. PLACEHOLDER numbers (the designer tunes later),
    // spread over the 1-20 hero level range.
    requiredLevelByRarity: { common: 1, rare: 5, epic: 10, legendary: 15, mythical: 20 },
    // THE UPGRADE BUILDING (upgrade.ts, 2026-10-09) - the recurring Gold +
    // material sink the economy needs (docs/GAME-DESIGN.md, Economy). The designer's design: it
    // opens at player level 10; ENHANCE takes a piece +1..+5, about +10% of a
    // weapon's base damage a level, 100% to reach +1 and 70% to reach +2, and a
    // failed roll keeps the piece and spends the cost; RARITY is a chance at
    // the next rarity, and a failed roll DESTROYS the piece. Every number
    // below that is not one of those is a placeholder.
    //
    // Expected cost of one COMMON piece from +0 to +5 (cost / chance, summed):
    // ~23,300 Gold, ~53 iron, ~13 Rekin metal; a legendary pays the Gold x3.
    // Against ~6,300 Gold a day that is a few days of Gold per
    // piece, for 24 worn pieces: a sink that does not run dry.
    upgrade: {
      unlockLevel: 10,
      // The ids are the two materials the old enhancement used (`upgradeq1`,
      // `upgradeq2`): an account that kept some from the drops before
      // 2026-10-04, a redeem code or a grant holds them as iron and Rekin metal.
      materials: { iron: "upgradeq1", rekin: "upgradeq2" },
      enhance: {
        maxLevel: 5,
        steps: [
          { chancePct: 100, gold: 300, iron: 2, rekin: 0 }, // +1
          { chancePct: 70, gold: 600, iron: 3, rekin: 0 }, // +2
          { chancePct: 50, gold: 1200, iron: 4, rekin: 1 }, // +3
          { chancePct: 35, gold: 2000, iron: 5, rekin: 1 }, // +4
          { chancePct: 25, gold: 3500, iron: 6, rekin: 2 }, // +5
        ],
        goldRarityMult: { common: 1, rare: 1.5, epic: 2, legendary: 3, mythical: 4 },
        // "+10% of the base damage a level, the other stats alike by the kind
        // of gear": every number on a weapon, armor, helmet or gloves +10% a
        // level; boots and rings, which carry the speed and crit rolls, +8%.
        bonusPctBySlot: { weapon: 10, armor: 10, helmet: 10, gloves: 10, boots: 8, ring: 8 },
      },
      // The next rarity, keyed by the CURRENT one. Above the drop odds of the
      // rarity it reaches (rare 25%, epic 15%, legendary 6.7%, mythical 0.5%),
      // because the piece itself is the stake. Every slot may try for
      // mythical (the designer, 2026-10-12), taking art drawn for the rarity
      // it reaches (itemArt.ts, upgrade.ts).
      rarity: {
        common: { chancePct: 50, gold: 1500, iron: 5, rekin: 1 },
        rare: { chancePct: 35, gold: 4000, iron: 8, rekin: 2 },
        epic: { chancePct: 20, gold: 10000, iron: 12, rekin: 4 },
        legendary: { chancePct: 10, gold: 25000, iron: 20, rekin: 8 },
      },
    },
    // What a piece is worth (the designer's model, 2026-09-16; see gear.ts's
    // `rollItemPrice`). The bands follow the levels today's dungeons actually
    // drop: a piece's requiredLevel is its dungeon's toughest enemy level (2, 12,
    // 12, 16, 17) raised to its rarity's floor. The Tower is not a band of its
    // own: its pieces price in the top band, however deep the floor.
    // Enhancement is ignored — the price is fixed when the piece is granted.
    price: {
      bands: [
        { fromLevel: 1, dungeons: ["nelychbo-1"] }, // 120-280
        { fromLevel: 8, dungeons: ["nelychbo-2", "windhaven-1"] }, // 180-480
        { fromLevel: 13, dungeons: ["verdanthia-1"] }, // 280-560
        // nelychbo-boss (also level 17+, 340-660) is deliberately NOT listed:
        // a band is a level -> Gold mapping, and adding it would drag the
        // bottom of this band down and reprice every level-17+ piece in the
        // game. The chapter finale pays its own loot either way.
        { fromLevel: 17, dungeons: ["hellvorge-1"] }, // 380-720
      ],
      rarityMult: { common: 3, rare: 5, epic: 8, legendary: 11, mythical: 14 },
      // 10%, not 20%: at 20% a common from the first dungeon sold for 72-168
      // against 120-280 for the win itself, and a piece drops on 35% of wins,
      // so selling would have added tens of percent to the Gold a game pays —
      // against the economy's sink >= source rule (tests/balance.test.ts).
      sellPct: 0.1,
      roundTo: 10,
    },
  },
  // ─────────────────────────────────────────────────────────────────────────
  // SACRIFICE + SELL — the roster's only outflow. ⚠ BALANCE PLACEHOLDER:
  // every number below is a first pass and is expected to be tuned. They live
  // together on purpose — nothing else may hardcode a sacrifice/sell number.
  // ─────────────────────────────────────────────────────────────────────────
  fuse: {
    // Feed duplicate heroes into a target → the target gains hero XP (→ levels).
    xpPerFodder: 100,
    xpPerFodderLevel: 20, // + this per fodder level (a lvl-5 fodder = 100 + 100 XP)
    // ⚠ placeholder: a lvl-1 common fodder = 120 XP (0.8 of a hero level at
    // heroLevel.xpPerLevel 150); a lvl-10 mythical = 900 XP (6 levels).
    xpRarityMult: { common: 1.0, rare: 1.3, epic: 1.7, legendary: 2.2, mythical: 3.0 },
    // The ACCOUNT's own level (Account.playerLevel — the same field that gates
    // dungeons and autoplay, run.ts:113), never a hero's. Gating on a hero
    // would open the building for someone with one levelled hero and nothing
    // to spend it on; account level is the measure of progress through the
    // game, which is the real criterion.
    unlockLevel: 5,
    // A FLOOR OF FOUR, the designer's call (2026-09-08): no hero-consuming
    // mechanic may leave an account unable to field a full battle line. It was
    // 1 ("never sell your very last hero"), which let a player fuse down to a
    // team that cannot fill four slots and then find every dungeon harder with
    // no way back except more scrolls. Enforced in BOTH sellHeroes() and
    // fuseHeroes() — fusion had no floor of any kind before this.
    minHeroesKept: 4,
    sell: {
      // ⚠ placeholder. Same shape AND same seeded-factor treatment as
      // gear.sell, so a given hero's price is stable and cannot be re-rolled
      // by asking again.
      rarityBase: { common: 200, rare: 500, epic: 1200, legendary: 3000, mythical: 8000 },
      perLevel: 60,
      randomRangePct: 0.1,
    },
  },
  // The last 10 per account, none older than 30 days (30 is a placeholder).
  // One file per account (replay.ts).
  replay: { maxPerAccount: 10, maxAgeDays: 30 },
  notify: { max: 20 }, // capped notification ring buffer per account
  // Global village chat (anti-spam). maxPerMinute and the mute are placeholder
  // numbers: 10 a minute is a fast conversation;
  // 5 refused posts within 2 minutes mute for 5 minutes, and the mute ends by itself.
  chat: {
    max: 80, maxLen: 200, minIntervalMs: 1500,
    maxPerMinute: 10, repeatWindowMs: 60_000, strikesToMute: 5, strikeWindowMs: 120_000, muteMs: 5 * 60_000,
  },
  // Anti-abuse (abuse.ts): crossing a threshold only marks accounts for the
  // admin's review. Placeholder numbers, set so a household or a cafe sits
  // under them.
  abuse: {
    retentionDays: 30,
    sharedAddressAccounts: 6,
    sharedNetworkAccounts: 20,
    signupsPerAddress: 5,
    signupWindowHours: 24,
    sharedDeviceAccounts: 3,
    pvpWindowDays: 14,
    pvpLinkedMinMatches: 3,
    pvpLinkedOneSidedShare: 0.8,
    pvpAnyMinMatches: 10,
    pvpAnyOneSidedShare: 0.9,
    // Win trading with the winner swapping (A and B
    // alternating ten wins passed the one-sided share untouched). Two real
    // rivals swap winners about half the time; 6 decided matches with 75 %
    // swaps is a script's pattern. 8 meetings of one pair in a server day is
    // more than two people queueing at random in any population we have.
    // Placeholder numbers.
    pvpTradeMinMatches: 6,
    pvpTradeAlternateShare: 0.75,
    pvpPairMatchesPerDay: 8,
    maxAddressesPerAccount: 20,
    maxDevicesPerAccount: 10,
    maxResultsPerPair: 50,
  },
  // Private messages between friends (dm.ts). Placeholder numbers, picked to
  // sit well above a real conversation: one message a second, twenty a
  // minute, and twenty in a row before the other side has to answer.
  dm: { maxPerConversation: 100, maxLen: 200, minIntervalMs: 1000, maxPerMinute: 20, maxUnanswered: 20 },
  // Player reports. Placeholder numbers the designer can tune: 3 DISTINCT
  // reporters is deliberately low while the player base is tiny — it only
  // writes a line to the review file, it never punishes anyone.
  reports: { flagThreshold: 3, maxPerReporterPerDay: 10, max: 500 },
  // Uploaded profile photos: a 256px square, <= 512 KB. The client crops and
  // re-encodes to exactly this; the server re-checks both from the raw bytes.
  avatar: { size: 256, maxBytes: 512 * 1024, allowedTypes: ["png", "jpeg", "webp"] },
  tower: {
    // Closed: its island on the world map has no unlock rule, and the server
    // now agrees. The chapter progression opens it.
    open: false,
    // Endless climb — floors scale, a boss every 5th. Gold/XP scale with depth.
    baseLevel: 4,
    levelPerFloor: 2, // floor N enemy level = 4 + (N-1)·2
    energyCost: 10,
    enemyCount: 3,
    // "Revising the character-adding process" / roster unification (2026-08-28):
    // goblin/orc/shaman/ogre retired — same remap as hellvorge-1 above.
    pool: ["skeleton", "zombie", "witch"], // non-boss draws
    boss: "gargoyle", // every 5th floor
    bossEvery: 5,
    goldBase: 200,
    goldPerFloor: 40,
    rewardXp: 60,
    heroXp: 50,
  },
  heroLevel: {
    // 150/level (was 100): maxing a TEAM was ~1.5 days; this paces it to ~2–3 days
    // so hero level stays a goal for a few days (the long grind is gear, later).
    xpPerLevel: 150, // XP per hero level (free; from participating wins)
    // The ceiling across ALL chapters — DERIVED, so adding a chapter raises it
    // by itself. What an individual player may reach right now is their own
    // chapter's cap (heroLevelCapFor), which is this only once the last
    // chapter is finished.
    maxLevel: Math.max(...CHAPTERS.map((c) => c.heroLevelCap)),
  },
  spellUnlock: {
    // Gold sink. tiers[0] = 2nd spell (needs lvl 5), tiers[1] = 3rd (needs lvl 10).
    // Bumped (500/1500 → 800/2500) so building a full roster is a longer Gold sink.
    tiers: SPELL_UNLOCK_TIERS.map((t) => ({ ...t })),
  },
  player: {
    xpPerLevel: 200,
    maxLevel: 50,
    levelReward: { gold: 200, scrolls: 1 },
  },
  autoplay: {
    // One-time unlock, then permanent — no per-run fee. No level gate (the
    // designer, 2026-11-12): from the first fight on, a player pays 40,000
    // Gold, here or as the shop's goods (goodsShop.ts) - one price for both.
    unlockCost: 40000,
  },
  purchases: {
    // Gold sinks (goodsShop.ts). 60 energy is 15 normal runs (4 energy each):
    // about 1,800-4,200 Gold in the first region, up to ~7,500 later. The
    // first refill costs about what it returns late in the game and more than
    // that early, and each further buy in 24 h costs 2,000 more (capped at 5),
    // so a refill buys TIME, never a Gold -> energy -> more Gold loop.
    energyRefill: { energy: 60, basePrice: 4000, priceStep: 2000, maxPerDay: 5 },
    // About a day and a half of early PvE Gold for a summon at the better
    // odds. No daily limit (the designer, 2026-11-12).
    premiumScroll: { scrolls: 1, price: 4000 },
  },
  quickPlay: {
    unlockWins: 5, // beat a dungeon 5x to unlock quick play for it
  },
  account: {
    nameMin: 3,
    nameMax: 15,
    minRunsForSocial: 1,
    maxOpenBattles: 32,
    // Renaming was unlimited, so one account could claim and hand around any
    // number of names, and guest accounts made that cheap.
    // The first name - the onboarding prompt - is still free.
    renameCooldownMs: 7 * 24 * 60 * 60 * 1000,
    // A month: long enough that the people who knew the name have seen it go.
    deletedNameHoldMs: 30 * 24 * 60 * 60 * 1000,
  },
  guild: {
    memberCap: 20,
    nameMaxLen: 24,
    tagMinLen: 2,
    tagMaxLen: 5,
    // Guild war was a free, repeatable faucet: found a guild for nothing, declare
    // on a strong guild, disband, found again - the target had no cooldown and
    // its members were paid every time (2026-09-17). The
    // numbers below are the designer's:
    //  - founding 2000 gold: ~4x one war's reward, so a one-use guild does not
    //    pay; low enough that a new player is not walled off a social feature.
    //  - 6 h per declaring guild, 6 h per target guild: at most 4 wars a day on
    //    either side (Elo lost to harassment <= 100/day).
    //  - 6 h per ACCOUNT between rewards, whichever guild it is in: what
    //    actually kills the found-declare-disband loop and guild hopping.
    //    4 x 600 gold = 2400/day, about a third of the PvE ceiling (~7200/day).
    createCostGold: 2000,
    // The queue a "request only" guild holds. Small enough that it cannot be
    // used to bury a leader, large enough to choose from: 30 waiting against
    // 20 seats. Three per account keeps one player from sitting in every
    // guild's queue at once, and a week is long enough for a leader who plays
    // at weekends without letting the save grow forever.
    joinRequests: { perAccount: 3, perGuild: 30, ttlMs: 7 * 24 * 60 * 60 * 1000 },
    // Invites the leader sends: as many as the queue holds, for as long.
    invites: { perGuild: 30, ttlMs: 7 * 24 * 60 * 60 * 1000 },
    startElo: 200, // guild-war Elo a new guild starts at
    warCooldownMs: 6 * 60 * 60 * 1000, // between wars a guild can declare - and its leader, and whoever declared, in any guild
    targetCooldownMs: 6 * 60 * 60 * 1000, // before a guild can be attacked again, by anyone
    warRewardCooldownMs: 6 * 60 * 60 * 1000, // between war rewards to one account
    // a guild of alts without heroes lost
    // every round by walkover and paid the declaring guild's members gold
    // every 6 h. A war pays only when a round was fought between
    // members who are not linked (address, device), and the winner took most
    // of THOSE rounds; the same two guilds
    // pay once a server day. 1, so a war of two one-member guilds still pays:
    // what shuts the faucet is which rounds count, not how many.
    // Placeholder numbers.
    warMinCountedRounds: 1,
    warRewardsPerGuildPairPerDay: 1,
    // A kicked player cannot rejoin the guild that kicked them for this long -
    // joining is open, so without it a kick is undone by the next request.
    kickRejoinCooldownMs: 24 * 60 * 60 * 1000,
    // The guild's own words on its GUILD INFO tab: room for a few sentences,
    // short enough to read at a glance (a placeholder length).
    descriptionMaxLen: 300,
    warElo: 25, // guild Elo the winner gains / loser loses
    warReward: { gold: 600 }, // gold to each winning member
  },
  friends: {
    maxFriends: 50,
    maxPendingOut: 20,
    // Incoming requests had no cap, and sending needed nothing, so free guest
    // accounts could pile any number onto one player.
    maxPendingIn: 50,
    // A request that nobody answered in a month is not waiting for anything -
    // it is just holding a seat in an inbox of 50. They expire on their own
    // now, silently: a "your request expired" notice a month later is noise,
    // not news, and the sender can see how long theirs have been waiting.
    requestTtlMs: 30 * 24 * 60 * 60 * 1000,
    // Three times what a player adding a whole guild by hand would send in a
    // day; a spammer's send-cancel-send loop stops at the 30th notification.
    maxRequestsPerDay: 30,
    // A request declined or taken back can be sent again - twice more today.
    maxRequestsPerTargetPerDay: 3,
  },
  tutorial: {
    // Onboarding. Shown to a new account from its first entry; hidden for good
    // once the last step is done (`Account.tutorialDone`). The COPY is
    // placeholder - the flow is the real one: a new
    // account owns no heroes and ten scrolls, so the tutorial walks it to the
    // x10 and then into its first battle.
    //
    // Only steps with `requires` are checked by the server; the rest complete
    // on the client's word because nothing is paid for them (a dialogue or
    // info step when it is read, a pointer step without `requires` when its
    // last target is pressed). The reward is
    // additionally gated on a played run in GameService.advanceTutorial, so a
    // reordering here cannot put it in front of the battle.
    //
    // A LOST tutorial battle (a reload mid-fight, a defeat) is fought again
    // from here, with the usual guidance - the designer's call, 2026-10-04.
    // See TutorialStep.battle and GameService.tutorialBattleLost.
    battleFrom: "pick-stage",
    steps: [
      // The COPY is the designer's own script. Where a step points at more than
      // one control his sentences are split across the targets rather than
      // rewritten: each caption is the sentence that names the control the
      // pointer is on. `{name}` is the player's own name (TutorialCoach).
      //
      // `targets` is the whole PATH, outermost first, so a player who lands
      // on a step somewhere else (a reload puts them in the village) is led
      // back in. An outer control's caption is HIS line for that control,
      // copied word for word from the step that points at it on its own;
      // tests/game/tutorial.test.ts fails if a copy drifts from its source.
      //
      // The VERBS follow the Microsoft Writing Style Guide's "Describing
      // interactions with UI": `select` for a control (never "click" or
      // "click on", and never device-specific), `open` for a screen, and the
      // control is named by its own label without the word "icon" or "button".
      {
        id: "intro",
        kind: "dialogue",
        title: "Welcome",
        body: "",
        lines: [
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "Welcome, {name}! I'm glad you're here." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "I'll guide you through the basics and help you get started." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "First you'll need Heroes of your own. What lies beyond is not something to face alone." },
        ],
      },
      {
        id: "open-shop",
        kind: "point",
        // `webOnly` (TutorialStep.webOnly) is a leftover of a removed
        // client layout without a Shop; no client acts on it any more.
        webOnly: true,
        title: "The Shop",
        body: "Open the Shop.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "screen-close", text: "Head back to the village first." },
          { id: "nav-shop", text: "Every journey starts with supplies. Open the Shop." },
        ],
      },
      {
        // The scrolls a new account no longer starts with. The step hands them
        // over itself, so the player is shown where scrolls come from.
        id: "take-scrolls",
        kind: "point",
        webOnly: true,
        title: "A gift to get you started",
        body: "Take the free Basic Scrolls.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        grant: { scrolls: STARTER_SCROLLS },
        // The whole PATH, not just the card: a player who reaches this step
        // in the village (a reload, or the Shop closed while the press that
        // ended `open-shop` was still on its way) is led back in. The Shop
        // button keeps the designer's own line from `open-shop`.
        targets: [
          { id: "nav-shop", text: "Every journey starts with supplies. Open the Shop." },
          { id: "shop-free-scrolls", text: "A small gift to mark the beginning. Select “FREE” to take your Basic Scrolls." },
        ],
      },
      {
        id: "scrolls-received",
        kind: "dialogue",
        at: "anywhere",
        title: "Your scrolls",
        body: "",
        lines: [
          // One line ON PURPOSE. The second one said the Heroes are yours once
          // the scrolls are opened, which `open-summon` then says again as a
          // pointer and `congrats` says a third time after they are open (the
          // designer's call, 2026-09-27).
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: `You've just received ${STARTER_SCROLLS} Basic Scrolls!` },
        ],
      },
      {
        id: "leave-shop",
        kind: "point",
        webOnly: true,
        endsInVillage: true,
        title: "Back to the village",
        body: "Return to the village.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "screen-close", text: "Return to the village." },
        ],
      },
      {
        id: "open-summon",
        kind: "point",
        title: "The Summon Platform",
        body: "Open the Summon Platform.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "village-summon", text: "Open the “Summon Platform” and summon your first Heroes to begin your adventure." },
        ],
      },
      {
        id: "first-summon",
        kind: "point",
        title: "Your first Heroes",
        body: "Open all ten scrolls at once.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        requires: "has-heroes",
        targets: [
          { id: "village-summon", text: "Open the “Summon Platform” and summon your first Heroes to begin your adventure." },
          { id: "summon-basic", text: "Select the Basic Scroll — those are the ten you carry." },
          { id: "summon-x10", text: `Select “SUMMON ×${STARTER_SCROLLS}” to open all ten scrolls at once.` },
        ],
      },
      {
        // Silent until the ritual and the reveal have played out: the window
        // this points at does not exist until they have.
        id: "summon-ok",
        kind: "point",
        endsInVillage: true,
        title: "Your new Heroes",
        body: "",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        quiet: true,
        targets: [
          { id: "summon-ok", text: "These Heroes have answered your call. Select “OK”." },
        ],
      },
      {
        id: "congrats",
        kind: "dialogue",
        at: "anywhere",
        title: "Congratulations",
        body: "",
        lines: [
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "Congratulations on your new Heroes!" },
          // The player has just watched ten cards turn over, so this is where
          // the rarities mean something: the tier list is DERIVED (see
          // RARITY_TIER_LIST), and the Premium line is why that scroll exists
          // (`summon.premiumRates` are better at every tier above common).
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: `Every Hero comes in one of ${RARITY_TIERS.length} rarities — ${RARITY_TIER_LIST}.` },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "Premium Scrolls carry a better chance at the rarer ones." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "You'll find them in the Shop, under “PREMIUM”." },
        ],
      },
      {
        id: "leave-summon",
        kind: "point",
        endsInVillage: true,
        title: "Back to the village",
        body: "Return to the village.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "screen-close", text: "Return to the village." },
        ],
      },
      {
        id: "open-heroes",
        kind: "point",
        title: "Your Heroes",
        body: "Open Heroes.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "nav-character", text: "Open “Heroes” to see your entire collection, along with their stats and skills." },
        ],
      },
      {
        id: "pick-hero",
        kind: "point",
        title: "Choose a Hero",
        body: "Select a Hero.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        // Only the FIRST tile is the target (HeroesBar.svelte); the dim covers
        // the rest, so the hero the next steps teach on is that one.
        targets: [
          { id: "nav-character", text: "Open “Heroes” to see your entire collection, along with their stats and skills." },
          { id: "heroes-hero", text: "Select a Hero." },
        ],
      },
      {
        id: "favorite-hero",
        kind: "point",
        title: "Favorites",
        body: "Select “Favorite”.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        requires: "has-favorite",
        targets: [
          { id: "nav-character", text: "Open “Heroes” to see your entire collection, along with their stats and skills." },
          { id: "heroes-hero", text: "Select a Hero." },
          { id: "heroes-favorite", text: "Now select “Favorite”. Your favorite Heroes will always appear at the front of your selection." },
        ],
      },
      {
        id: "leave-heroes",
        kind: "point",
        endsInVillage: true,
        title: "Back to the village",
        body: "Return to the village.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "screen-close", text: "Now, return to the village." },
        ],
      },
      {
        id: "to-adventure",
        kind: "point",
        title: "Adventure",
        body: "Select “Adventure”.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "nav-dungeons", text: "Select “Adventure”. Let's head into battle!" },
        ],
      },

      // -- the knight ---------------------------------------------------
      // `at: "anywhere"` puts these on the world map. App.svelte holds the
      // whole coach back while that map is still booting, so the knight
      // greets the player over the map rather than over its loading cover.
      {
        id: "knight-intro",
        kind: "dialogue",
        at: "anywhere",
        title: "The demons stir",
        body: "",
        lines: [
          { speaker: "Knight", portrait: "/ui/portraits/knight.webp?v=2", text: "Glad you made it! The forces of darkness are gathering once again." },
          { speaker: "Knight", portrait: "/ui/portraits/knight.webp?v=2", text: "We must strike down their generals before this continent is drowned in blood a second time." },
        ],
      },
      {
        id: "pick-region",
        kind: "point",
        title: "Nelychbo",
        body: "Select “Nelychbo”.",
        speaker: "Knight",
        portrait: "/ui/portraits/knight.webp?v=2",
        targets: [
          { id: "nav-dungeons", text: "Select “Adventure”. Let's head into battle!" },
          { id: "map-nelychbo", text: "The last confirmed traces of the demons were found on the graveyard island of Nelychbo. Select “Nelychbo”." },
        ],
      },
      {
        id: "pick-stage",
        kind: "point",
        title: "Fight your way in",
        body: "Select “Battle”.",
        speaker: "Knight",
        portrait: "/ui/portraits/knight.webp?v=2",
        targets: [
          { id: "nav-dungeons", text: "Select “Adventure”. Let's head into battle!" },
          { id: "map-nelychbo", text: "The last confirmed traces of the demons were found on the graveyard island of Nelychbo. Select “Nelychbo”." },
          { id: "stage-1", text: "Their leader hides deep within Nelychbo — you'll have to fight your way to him. Your first battle is on me — every one after it costs Energy, shown beside “Battle”. Select “Battle”." },
        ],
      },
      {
        id: "pick-team",
        kind: "point",
        title: "Your team",
        body: "Select your Heroes, then select “Start Battle”.",
        speaker: "Knight",
        portrait: "/ui/portraits/knight.webp?v=2",
        requires: "run-played",
        targets: [
          { id: "nav-dungeons", text: "Select “Adventure”. Let's head into battle!" },
          { id: "map-nelychbo", text: "The last confirmed traces of the demons were found on the graveyard island of Nelychbo. Select “Nelychbo”." },
          { id: "stage-1", text: "Their leader hides deep within Nelychbo — you'll have to fight your way to him. Your first battle is on me — every one after it costs Energy, shown beside “Battle”. Select “Battle”." },
          { id: "prep-roster", text: "You can bring up to 4 Heroes into battle. For this first fight, take these four." },
          { id: "prep-start", text: "Select your Heroes, then select “Start Battle”." },
        ],
      },
      {
        // `mark: "bars"` lights the bars themselves while this is read, rather
        // than dimming the fight around one of them.
        id: "battle-bars",
        kind: "dialogue",
        battle: true,
        at: "battle",
        title: "Turn order",
        body: "",
        mark: "bars",
        lines: [
          { speaker: "Knight", portrait: "/ui/portraits/knight.webp?v=2", text: "The green bar under each unit is its Health. When it runs out, the unit falls." },
          { speaker: "Knight", portrait: "/ui/portraits/knight.webp?v=2", text: "Speed decides the turn order. The strip at the top shows who acts now, and who comes next." },
        ],
      },
      {
        id: "battle-speed",
        kind: "point",
        battle: true,
        title: "Battle speed",
        body: "Select a battle speed.",
        speaker: "Knight",
        portrait: "/ui/portraits/knight.webp?v=2",
        targets: [
          {
            id: "battle-speedrow",
            text: "A fight runs at whatever pace suits you. Select “1×”, “2×” or “3×” to set the battle speed.",
            // The PC battle HUD has one SPEED button (2026-10-19): the
            // designer's sentence with only the control's name changed (a
            // placeholder edit).
            pcText: "A fight runs at whatever pace suits you. Select “SPEED” to set the battle speed.",
          },
        ],
      },
      {
        id: "battle-skill",
        kind: "point",
        battle: true,
        title: "Skills",
        body: "Select a Skill.",
        speaker: "Knight",
        portrait: "/ui/portraits/knight.webp?v=2",
        targets: [
          {
            id: "battle-skill0",
            text: "Your Hero's Skills are in the bottom-right corner. Each one has its own damage and its own cooldown. Select a Skill.",
            // The PC battle HUD puts the skills by the acting hero (2026-10-19):
            // the first sentence is a placeholder, the rest the designer's.
            pcText: "Your Hero's Skills appear beside them when it is their turn. Each one has its own damage and its own cooldown. Select a Skill.",
          },
        ],
      },
      {
        // `mark: "enemies"` puts an arrow over EVERY living enemy instead of a
        // ring around one: the player picks their own target, and nothing has
        // to be cropped to a sprite that moves.
        id: "battle-target",
        kind: "point",
        battle: true,
        title: "Choose a target",
        // The body is the caption itself: it shows whenever no enemy can be
        // picked yet (a turn playing out), and a different line there made the
        // caption flip between the two every turn.
        body: "Now select your target — any enemy you like.",
        speaker: "Knight",
        portrait: "/ui/portraits/knight.webp?v=2",
        mark: "enemies",
        targets: [
          { id: "battle-enemy", text: "Now select your target — any enemy you like." },
        ],
      },
      {
        id: "battle-fight",
        kind: "dialogue",
        battle: true,
        at: "battle",
        title: "Finish them",
        body: "",
        lines: [
          { speaker: "Knight", portrait: "/ui/portraits/knight.webp?v=2", text: "Now defeat your enemies!" },
        ],
      },
      {
        // Silent until the last enemy has fallen and the chest is on screen.
        // The chest also stops opening itself for this one fight (Battle.svelte
        // passes `requireTap`), so the player is the one who opens it.
        id: "claim-loot",
        kind: "point",
        battle: true,
        title: "Your loot",
        body: "",
        speaker: "Knight",
        portrait: "/ui/portraits/knight.webp?v=2",
        quiet: true,
        // The ring the equipment steps below teach on: the dungeon's own gear
        // drop is a 35% roll, and a tutorial cannot rest on a roll. And the
        // battle's reward: the four Heroes who fought it reach the 2nd
        // spell's level, which `unlock-skill` then teaches on.
        grant: { gear: "ring", heroLevel: SECOND_SPELL.requiredLevel },
        targets: [
          { id: "chest-open", text: "Congratulations on your first victory! But don't let your guard down — this was only the beginning. Select the chest to claim your loot." },
        ],
      },
      {
        // Looked at, not pressed, like `hero-stats`.
        id: "review-rewards",
        kind: "point",
        look: true,
        battle: true,
        title: "Your rewards",
        body: "Look over what you won.",
        speaker: "Knight",
        portrait: "/ui/portraits/knight.webp?v=2",
        targets: [
          { id: "reward-drops", text: "Here you can review your rewards. Anything that dropped lands in these slots." },
        ],
      },
      {
        id: "leave-rewards",
        kind: "point",
        battle: true,
        title: "Carry on",
        body: "Select “Continue”.",
        speaker: "Knight",
        portrait: "/ui/portraits/knight.webp?v=2",
        targets: [
          { id: "chest-continue", text: "Select “Continue” when you're ready." },
        ],
      },

      // -- the narrator again: equipment ---------------------------------
      {
        // Back from the first fight. The COPY of this step is not the
        // designer's script (a placeholder).
        id: "back-in-village",
        kind: "dialogue",
        title: "Your first victory",
        body: "",
        lines: [
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "Well fought, {name}! Your first victory is behind you, and Nelychbo will remember it." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: `Every Hero who stood with you in that battle has grown to level ${SECOND_SPELL.requiredLevel}.` },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "But the darkness will not fall back this easily again. Now is the time to make your Heroes stronger." },
        ],
      },
      {
        id: "to-heroes-again",
        kind: "point",
        title: "Back to your Heroes",
        body: "Open Heroes.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "nav-character", text: "You've brought back your first loot from battle. To put it to good use, open “Heroes”." },
        ],
      },
      {
        id: "pick-hero-again",
        kind: "point",
        title: "Choose a Hero",
        body: "Select the Hero to equip.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "nav-character", text: "You've brought back your first loot from battle. To put it to good use, open “Heroes”." },
          { id: "heroes-hero", text: "Select this Hero to equip them." },
        ],
      },
      {
        // The PC layout's Heroes window has the paperdoll beside the hero and
        // no EQUIPMENT tab to open, so there this step passes on its own.
        id: "open-equipment",
        kind: "point",
        skipOnPc: true,
        title: "Equipment",
        body: "Open “Equipment”.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "nav-character", text: "You've brought back your first loot from battle. To put it to good use, open “Heroes”." },
          { id: "heroes-hero", text: "Select this Hero to equip them." },
          { id: "heroes-equipment", text: "Now open “Equipment”." },
        ],
      },
      {
        // Looked at, not pressed (`look`): the mouse resting on the stats, a
        // tap on them, or 5 s - the designer's call, 2026-10-19.
        id: "hero-stats",
        kind: "point",
        look: true,
        title: "Reading a Hero",
        body: "Look over your Hero's stats.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        targets: [
          { id: "nav-character", text: "You've brought back your first loot from battle. To put it to good use, open “Heroes”." },
          { id: "heroes-hero", text: "Select this Hero to equip them." },
          { id: "heroes-equipment", text: "Now open “Equipment”." },
          {
            id: "equip-stats",
            text: "Here you can view your Hero's stats and equipment — their name, their Element and Class, and every number that decides a fight.",
            // The PC Heroes window shows no Element.
            pcText: "Here you can view your Hero's stats and equipment — their name, their Class, and every number that decides a fight.",
          },
        ],
      },
      {
        id: "equip-ring",
        kind: "point",
        title: "Equip the Ring",
        body: "Select “Ring”, choose the Ring you obtained, and equip it.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        requires: "gear-equipped",
        targets: [
          { id: "nav-character", text: "You've brought back your first loot from battle. To put it to good use, open “Heroes”." },
          { id: "heroes-hero", text: "Select this Hero to equip them." },
          { id: "heroes-equipment", text: "Now open “Equipment”." },
          { id: "equip-slot-ring", text: "Select “Ring”." },
          { id: "equip-gear-tile", text: "Select the Ring you just obtained." },
          { id: "equip-confirm", text: "Now select “CONFIRM” to equip it." },
          { id: "item-action", text: "Select “Equip”." },
        ],
      },
      {
        id: "equip-explained",
        kind: "dialogue",
        at: "anywhere",
        title: "Equipment",
        body: "",
        lines: [
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "Rings can be equipped by any Hero, but other equipment pieces may be restricted to a specific Class." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "On the left side, you can see how much stronger your Hero has become after equipping the new item.",
            // The PC Heroes window has no comparison on the left.
            pcText: "Your Hero's stats now include the new item — every piece you wear makes them stronger." },
        ],
      },

      // -- the second spell ------------------------------------------------
      // The COPY of these two steps is not the designer's script (a
      // placeholder).
      {
        // Hands over exactly the 2nd spell's price - one price for every
        // rarity (SPELL_UNLOCK_TIERS) - so the next step can always be paid.
        // And the chest step's level once more: a player who passed the chest
        // on v0.1.0-alpha.3, before it raised anyone, reaches `unlock-skill`
        // with level-1 heroes and could never unlock (found 2026-10-18 by
        // loading an alpha.3 data dir, tests/server/alpha3-snapshot.test.ts).
        // A hero already there is left alone, so everyone else gets nothing.
        id: "skills-intro",
        kind: "dialogue",
        at: "anywhere",
        title: "Skills",
        body: "",
        grant: { gold: SECOND_SPELL.goldCost, heroLevel: SECOND_SPELL.requiredLevel },
        lines: [
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "Equipment is only half of a Hero's strength. The other half lies in their Skills." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: `At level ${SECOND_SPELL.requiredLevel}, your Heroes are ready to learn a second Skill. Take these ${SECOND_SPELL.goldCost} Gold — exactly what the lesson costs.` },
        ],
      },
      {
        // The whole PATH from wherever the equipment steps left the player
        // (the Equipment screen) to the YES that unlocks it. The hero tile is
        // every tile whose hero can unlock now (Heroes.svelte), never the
        // first tile: the favourite need not have fought the battle.
        id: "unlock-skill",
        kind: "point",
        title: "A second Skill",
        body: "Unlock your Hero's second Skill.",
        speaker: "Aria",
        portrait: "/ui/portraits/guide.webp?v=2",
        requires: "spell-unlocked",
        targets: [
          // From the Equipment screen its way out is the arrow back to Heroes;
          // from any other screen, the way to the village. One line for both.
          { id: "screen-close", text: "Go back — your Heroes are waiting." },
          { id: "nav-character", text: "Open “Heroes” — your Heroes are ready to learn something new." },
          { id: "heroes-hero-skill", text: `Select a Hero who fought at your side — they are level ${SECOND_SPELL.requiredLevel} now.` },
          // The PC layout's Heroes window opens on STATS; the phone's opens on
          // SKILL and never registers this one (PcHeroes.svelte).
          { id: "heroes-skill", text: "Open “Skill” to see your Hero's Skills." },
          { id: "heroes-spell-unlock", text: "Select the locked second Skill to unlock it." },
          { id: "heroes-unlock-confirm", text: "Select “YES” to spend the Gold and learn the Skill." },
        ],
      },
      {
        id: "outro",
        kind: "dialogue",
        // Where `unlock-skill` leaves the player - the Heroes window - and not
        // only in the village: in the village only, the knight's "Head back to
        // the village to continue." came first, in the middle of Aria's
        // goodbye.
        at: "anywhere",
        title: "Good luck",
        body: "",
        lines: [
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "That's all for now, my Hero. Don't underestimate your enemies, and take good care of your Heroes." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "Your quests are waiting — claim their rewards, then push on through Nelychbo." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "Energy above your limit is kept — it just stops refilling until you drop below it." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "I've heard rumors of a mysterious power that may help you in the battles ahead... but for now, I must leave." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "I'll return when the time is right." },
          { speaker: "Aria", portrait: "/ui/portraits/guide.webp?v=2", text: "Good luck on your journey — and above all, stay alive!" },
        ],
      },
    ],
    reward: { gold: 1000, scrolls: 1, energy: 30 },
  },
  pvp: {
    // Ranked PvP (pvp-live.ts) Elo math (placeholders). No Gold is minted —
    // wins grant Arena Points, spent below in arenaShop.
    startRating: 200, // Elo everyone starts at
    // The Arena (casual and ranked) opens when the tutorial is finished, not
    // at a level (the designer, 2026-10-11): arenaGate.ts enforces it on the
    // server, regions.ts unlocks the island on the same fact.
    eloMaxDelta: 30, // hard cap on a single match's Elo swing
    // Rolled deterministically: the favourite swings less, the underdog more.
    eloHigher: { min: 15, max: 25 }, // this player's own Elo >= their opponent's
    eloLower: { min: 20, max: 30 }, // this player's own Elo < their opponent's (underdog)
    // An Arena fight never ends drawn on time (the designer, 2026-10-28: "a
    // limit of 300 unit-turns, then sudden death, e.g. +10 % damage for
    // everyone every turn, cumulative, and healing -50 %"; compounding,
    // x1.1 a unit-turn - suddenDeath.ts says why). Measured with
    // tools/draw_sim (--pvp). The
    // 600 is the last word, for a fight where nobody can hurt anybody: the HP
    // left decides it (suddenDeath.ts capOutcome).
    fight: { maxTurns: 600, suddenDeath: { afterTurns: 300, damageStepPct: 10, healPct: 50 } },
    // THE pace of every Arena fight - casual, ranked, a guild war, the
    // Champion's Trial: both sides' HP and DEF x these (arenaRules.ts paceTeam).
    // The one lever: it took the place of the Arena's HP x0.5, the trial's DEF
    // x0.3 and nothing at all for a guild war. Measured with
    // tools/draw_sim/pace.ts. `fight` above is no lever on the length: it only ends the
    // rare fight that would not end.
    pace: { hpScale: 0.5, defScale: 0.45 },
    // Arena Points buy UTILITY only — NO Gold item (Arena must not mint Gold: it
    // would re-open the faucet the Arena redesign closed, and out-faucet PvE).
    arenaShop: [
      // Once a day: 30 points for 60 energy
      // with no limit made one ranked win (20 points) worth 40 energy, ~9
      // PvE runs, so the Arena was the cheap way past the energy gate. Now
      // two wins buy 20 energy (~4-5 runs), at most once a server day: under
      // a third of the 72 the day regenerates (1 per 20 min). Placeholder
      // numbers.
      { item: "energy", cost: 40, energy: 20, perDay: 1, describe: "+20 energy (once a day)" },
      { item: "scroll", cost: 60, scrolls: 1, describe: "+1 summon scroll" },
    ],
    // The Arena's minigames (src/game/minigame.ts): the designer's decisions of
    // 2026-10-17; the bars are all placeholders to tune by feel.
    minigame: {
      // OFF in every PvP mode (the designer, 2026-11-11: "turn the minigames
      // off in PvP, entirely for now"). One switch for ranked, casual, the
      // Champion's Trial and guild wars; a match
      // reads it once, when it is created (LiveMatch.arena, CasualMatch.arena),
      // so a running match finishes under the rules it began with. `true`
      // brings them back unchanged - the code below and in minigame.ts stays.
      enabled: false,
      countdownMs: 3000, // 3-2-1, then the challenge
      resultMs: 2500, // both results on screen before the fight goes on
      latencyCapMs: 250, // at most this much of each leg is forgiven
      clientToleranceMs: 150, // the client's own time counts within this of the server's
      rttSamples: 10,
      echoKept: 4, // an echo counts only if it is one of the last 4 serverNow values handed to that account, once
      math: { limitMs: 3000, minFactor: 2, maxFactor: 10, maxProduct: 100, choices: 4 },
      reaction: { delayMinMs: 1200, delayMaxMs: 3500, minMs: 120, maxMs: 350 }, // under 120 ms is anticipation
      needle: { sweepMs: 600, passZone: 0.07, targetSpread: 0.5, limitMs: 3000 }, // the old check swept 900 ms, linear
      arrows: { count: 5, perArrowMs: 400 }, // the old check gave 700 ms an arrow
      // the fastest a person answers (reaction: its minMs above); under it no pass, and it counts toward
      // the review mark (tests/game/minigameHumanFloor.test.ts holds these floors)
      humanFloorMs: { math: 450, needle: 450, arrowEach: 120 },
      // the review mark needs a pattern, not one lucky result: 3 under the floor in the last 10, or
      // 6+ would-be passes of one kind in the last 30 spread under 3 % (placeholders)
      review: { window: 10, minUnderFloor: 3, steady: { window: 30, minSamples: 6, maxCv: 0.03 } },
      bots: {
        queue: 0.55, // the Training Bot (pvp.live.queueBot), as casual medium
        guild: { window: 50, prior: 0.5, priorWeight: 10, min: 0.25, max: 0.85 },
      },
      logSize: 50,
    },
    casual: {
      energyCost: 6, // same gate PvE runs use — casual pays Gold, so it can't be free
      difficulties: [
        { id: "easy", label: "Easy", levelScale: 0.8, minigamePass: 0.3, reward: { gold: 120, playerXp: 20 } },
        { id: "medium", label: "Medium", levelScale: 1.0, minigamePass: 0.55, reward: { gold: 260, playerXp: 45 } },
        { id: "hard", label: "Hard", levelScale: 1.25, minigamePass: 0.8, reward: { gold: 500, playerXp: 90 } },
      ],
    },
    live: {
      turnTimeoutMs: 20_000, // then the AI takes the turn for you
      // ...counted once the screen has played what started the turn: the
      // allowance below is added to the deadline, from the action's own events
      // (turnAllowance.ts). The beats were measured in a live ranked match of
      // two accounts at 1x, 2026-10-17 (117 turns, the time from the poll that
      // brought the action to the input unlocking): a cast p90 2.10 s (max
      // 2.72), a death in it +0.1, a tick +0.11, the opening 9.6 s in a cold
      // browser. Before this a player had 17.6 s left at 1x (p50, min 16.7),
      // 10.1 s on the opening turn.
      turnAllowance: {
        atSpeed: 2, // PvP's default speed (web/src/lib/battleSpeed.ts, PVP_DEFAULT_SPEED, since 2026-10-17); 3x gets the same, more than it needs - a player who sets 1x gets half the beats' time
        pollMs: 1000, // the 800 ms poll + a round trip (measured p90 0.77 s from the push to the first poll that showed it)
        startMs: 6000, // the opening: the entry screen, the sheets, the first beats - not 9.6 s, the cap keeps the first turn sane
        castMs: 2100,
        deathMs: 300, // 4 kills measured, +0.1 s; rounded up for the death take's fade
        tickMs: 200,
        skipMs: 500, // not measured (no stun in the runs): one beat with no walking
        capMs: 8000, // no log can stretch a turn past 28 s
      },
      pickMs: 15_000, // the ranked pick before the fight (the designer, 2026-10-12)
      queueRange: 150, // start narrow…
      queueWidenPerSec: 25, // …widen while waiting…
      queueRangeMax: 5000, // …eventually match anyone (small population)
      queueStaleMs: 15_000, // stopped polling -> drop from the queue
      matchStaleMs: 90_000, // stopped polling mid-match -> settle it
      // not heard from this long (the client polls every 800 ms) -> the other
      // player sees "disconnected" and the countdown to matchStaleMs
      awayAfterMs: 5_000,
      autoTurnsBeforeForfeit: 3,
      // 60 s from the fight's start for a screen that has not built it yet:
      // measured at 1.5 s latency and 200 KB/s, the client with the fixes of
      // 2026-11-10 needs ~60-80 s from the match found (the pick's 15 s in
      // it); the cover reveals itself near the deadline (App.svelte), so a
      // slow player enters a fight with fighters still arriving rather than
      // losing it unseen. A placeholder.
      loadGraceMs: 60_000,
      winGold: 100,
      winPoints: 20,
      dailyGoldCap: 1000, // ranked pays Gold — cap what one account can farm a day
      // Win-trading: the loser
      // forfeiting at turn 0 paid the winner in full, as often as the queue
      // paired them. Real matches at the Arena's pace end under 12 unit-turns
      // in under 1 % of fights (tools/draw_sim/pace.ts; under the 20 this was
      // before the faster pace, up to 3.3 % of ranked and 7.3 % of the trial),
      // so 12 only ever catches early exits - forfeit, going quiet, auto-taken
      // turns. 5 wins over one opponent a server day still leaves two active
      // players in a small population room to meet often; one pair can extract
      // at most 100 points and 500 Gold.
      minTurnsForReward: 12, // unit-turns, both sides; fewer and the winner gets nothing
      // two scripted accounts played those
      // 12 unit-turns in 2 s and traded 10 paid wins a day, the cap being per
      // winner. The rules below are placeholders; src/game/pvpRewardGate.ts
      // says how they combine.
      // 30 s of fight on the server's clock. A cast plays 2.1 s at 1x
      // (turnAllowance.castMs), 1.05 s at PvP's 2x and 0.7 s at 3x; with the
      // opening (startMs) and the poll that carries each move to the other
      // screen (~0.8 s), a fast player at 3x needs ~25-30 s for 12 unit-turns,
      // so 30 s cuts nothing the 12-turn floor lets through. Ranked fights run
      // a median 48-62 unit-turns (tools/draw_sim/pace.ts). The audit's script
      // played its 12 unit-turns in 1-2 s; now it waits 30 s a win, and the
      // pair cap below is what bounds it.
      minFightMs: 30_000,
      // A fight that ended on the field: both players made 3 moves themselves.
      minOwnTurns: 3,
      // Both directions together: one pair extracts at most 5 paid wins (100
      // points, 500 Gold) a day, however the wins are split between them.
      maxRewardedWinsPerPairPerDay: 5,
      // 3 forfeits before 12 unit-turns in 30 min shut the ranked queue for
      // 15 min (Elo tanking to farm low-rated opponents, smurfing). One rage
      // quit costs nothing more than its Elo; a habit costs time.
      quickForfeit: { max: 3, windowMs: 30 * 60_000, cooldownMs: 15 * 60_000 },
      // A player alone in the queue this long fights the Training Bot, a copy
      // of their own team, as an unranked training match (the designer,
      // 2026-10-28). A DEV_TOOLS server waits 6 s (world.ts).
      queueBot: { afterMs: 20_000, pickDelayMs: 4_000, moveDelayMs: 2_000 },
    },
  },
  // The Champion's Trial event (src/game/trial.ts). Every number is a
  // placeholder for the designer to tune.
  trial: {
    name: "Champion's Trial",
    durationDays: 14,
    previewMs: 15_000, // the ranked pick's own length: a look at both fours and their spells
    points: {
      pvpWin: 30,
      agentWin: { apprentice: 10, veteran: 20, champion: 30 },
      loss: 5,
      streakStep: 5,
      streakMax: 25,
    },
    dailyRewardedMatches: 12,
    maxRewardedWinsVsOpponentPerDay: 3,
    minTurnsForReward: 12, // ranked's own floor: a forfeit at once pays nobody
    queueAgentAfterMs: 30_000,
    queueAgentDifficulty: "veteran",
    agents: {
      apprentice: { name: "Apprentice Corvin", portrait: "lena", mistakePct: 45, minigamePass: 0.3, thinkMs: 1800 },
      veteran: { name: "Veteran Isolde", portrait: "flena", mistakePct: 15, minigamePass: 0.55, thinkMs: 1400 },
      champion: { name: "Champion Maelor", portrait: "ryass", mistakePct: 0, minigamePass: 0.75, thinkMs: 1000 },
    },
    prizes: [
      { fromRank: 1, toRank: 1, gold: 50_000, premiumScrolls: 10, title: "Trial Champion" },
      { fromRank: 2, toRank: 3, gold: 30_000, premiumScrolls: 6, title: "Trial Finalist" },
      { fromRank: 4, toRank: 10, gold: 15_000, premiumScrolls: 3, title: "Trial Contender" },
      { fromRank: 11, toRank: 50, gold: 5_000, premiumScrolls: 1 },
    ],
    participation: { minMatches: 5, gold: 1_000 },
    ladderSize: 10,
  },
  // Every objective kind used below has a real, already-wired game event
  // behind it (src/game/quest.ts's own QuestEvent/advanceBy) — the callers
  // of advanceBy show exactly which action drives which quest. All reward
  // numbers are placeholders (this project's own
  // standing convention — the designer tunes exact balance later), scaled
  // roughly daily -> weekly (~6-8x) -> monthly (~25-30x).
  quests: {
    resetOffsetMs: 0, // every period's reset boundary anchors to UTC midnight
    daily: [
      {
        id: "daily-clear-nelychbo1-5",
        description: "Clear Nelychbo I 5 times",
        objective: { kind: "win-dungeon", target: 5, dungeonId: "nelychbo-1" },
        reward: { gold: 700 },
      },
      {
        id: "daily-energy-100",
        description: "Spend 100 energy",
        objective: { kind: "spend-energy", target: 100 },
        reward: { energy: 30, gold: 100 },
      },
      {
        id: "daily-summon-1",
        description: "Summon 1 hero",
        objective: { kind: "summon", target: 1 },
        reward: { scrolls: 1 },
      },
      {
        id: "daily-win-3",
        description: "Win 3 battles",
        objective: { kind: "win-dungeons", target: 3 },
        reward: { energy: 30 },
      },
      {
        id: "daily-equip-1",
        description: "Equip any item",
        objective: { kind: "equip-item", target: 1 },
        reward: { gold: 150 },
      },
      // 2026-09-25: the quest kinds below arrived with this row set; the
      // rewards are placeholders, pitched at or under
      // the quests above so the new set adds little to the Gold source.
      {
        id: "daily-defeat-30",
        description: "Defeat 30 enemies",
        objective: { kind: "defeat-enemies", target: 30 },
        reward: { gold: 200 },
      },
      {
        id: "daily-pvp-1",
        description: "Fight 1 arena match",
        objective: { kind: "play-pvp", target: 1 },
        reward: { energy: 20 },
      },
      {
        id: "daily-visit-shop",
        description: "Visit the shop",
        objective: { kind: "visit", target: 1, place: "shop" },
        reward: { gold: 50 },
      },
    ],
    weekly: [
      {
        id: "weekly-clear-nelychbo1-25",
        description: "Clear Nelychbo I 25 times",
        objective: { kind: "win-dungeon", target: 25, dungeonId: "nelychbo-1" },
        reward: { gold: 5000 },
      },
      {
        id: "weekly-summon-10",
        description: "Summon 10 heroes",
        objective: { kind: "summon", target: 10 },
        reward: { scrolls: 5 },
      },
      {
        id: "weekly-energy-500",
        description: "Spend 500 energy",
        objective: { kind: "spend-energy", target: 500 },
        reward: { energy: 150, gold: 500 },
      },
      {
        id: "weekly-hero-level-10",
        description: "Reach level 10 with any hero",
        objective: { kind: "reach-hero-level", target: 10 },
        reward: { gold: 1000, scrolls: 2 },
      },
      {
        id: "weekly-boss-3",
        description: "Defeat 3 bosses",
        objective: { kind: "defeat-boss", target: 3 },
        reward: { gold: 1500 },
      },
      {
        id: "weekly-win-pvp-5",
        description: "Win 5 arena matches",
        objective: { kind: "win-pvp", target: 5 },
        reward: { scrolls: 2 },
      },
      {
        id: "weekly-upgrade-5",
        description: "Upgrade gear 5 times",
        objective: { kind: "upgrade-gear", target: 5 },
        reward: { gold: 800 },
        // Parked 2026-10-04 while no screen called the gear upgrade; offered
        // again since the Upgrade building (2026-10-09). Every roll counts,
        // an enhance or a rarity attempt, a success or a failure.
      },
      {
        id: "weekly-buy-1",
        description: "Buy anything",
        objective: { kind: "buy-item", target: 1 },
        reward: { energy: 60 },
      },
    ],
    monthly: [
      {
        id: "monthly-clear-nelychbo1-100",
        description: "Clear Nelychbo I 100 times",
        objective: { kind: "win-dungeon", target: 100, dungeonId: "nelychbo-1" },
        reward: { gold: 20000 },
      },
      {
        id: "monthly-summon-40",
        description: "Summon 40 heroes",
        objective: { kind: "summon", target: 40 },
        reward: { scrolls: 20 },
      },
      {
        id: "monthly-energy-2000",
        description: "Spend 2000 energy",
        objective: { kind: "spend-energy", target: 2000 },
        reward: { energy: 600, gold: 2000 },
      },
      {
        id: "monthly-hero-level-20",
        description: "Reach level 20 with any hero",
        objective: { kind: "reach-hero-level", target: 20 },
        reward: { gold: 4000, scrolls: 8 },
      },
      {
        id: "monthly-defeat-1000",
        description: "Defeat 1000 enemies",
        objective: { kind: "defeat-enemies", target: 1000 },
        reward: { gold: 5000 },
      },
      {
        id: "monthly-spell-3",
        description: "Unlock 3 spells",
        objective: { kind: "unlock-spell", target: 3 },
        reward: { scrolls: 3 },
      },
      {
        id: "monthly-sacrifice-20",
        description: "Sacrifice 20 heroes",
        objective: { kind: "sacrifice-heroes", target: 20 },
        reward: { gold: 3000 },
      },
      {
        id: "monthly-sell-10",
        description: "Sell 10 heroes",
        objective: { kind: "sell-heroes", target: 10 },
        reward: { gold: 1000 },
      },
    ],
  },
};

/**
 * The tutorial, in one number: a new account owns NO heroes and ten scrolls.
 *
 * The designer's own design (2026-09-08): the player gets ten scrolls, opens
 * them with the x10 summon, and plays with whatever heroes that yields.
 * The mechanism it needs already exists (`summonX10`, POST /api/summon/x10),
 * so the tutorial is that one click rather than a new system.
 *
 * Every account used to receive the identical quartet dagerna/lena/flena/
 * ryass, so every player's first team was the same team. Now the first team is
 * whatever ten pulls at the classic-scroll odds produce.
 *
 * Duplicates are expected and allowed, in the same team included: 52.8% of
 * rolls are common and that tier holds three heroes, so ten pulls will often
 * repeat one. That is the real distribution, and fusion exists to use repeats.
 */

/** The level the reference quartet opens at. Only that constant needs it —
 *  real heroes now arrive from a summon, which mints them at level 1. */
const REFERENCE_TEAM_LEVEL = 5;

/**
 * A FIXED four, for anything that needs a team it can predict.
 *
 * Not what anyone receives — a new account owns no heroes and opens ten
 * scrolls, so no two accounts share a team any more. This is the quartet every account
 * used to get, kept because two things genuinely need a constant: the
 * difficulty curve, which is a claim about dungeons and must not move when a
 * roll moves, and the tests that assert on a named hero rather than on the
 * roster. Both say so at their call site by passing this in explicitly, which
 * is the point — a test that silently inherited the starter roster was a test
 * coupled to a design decision it had no interest in.
 */
export const REFERENCE_TEAM_IDS = ["dagerna", "lena", "flena", "ryass"] as const;

/**
 * The reference quartet as account heroes. `level` defaults to a starter's.
 *
 * `unlockedSpells` defaults to 1. Only the difficulty curve passes more — the
 * spells an enemy of that level has (`autoUnlockCountForLevel`), the
 * instrument the designer chose for the 2026-10-05 balance pass. The bots,
 * the demo account and every other test keep one.
 */
export function referenceTeam(
  level: number = REFERENCE_TEAM_LEVEL,
  { unlockedSpells = 1 }: { unlockedSpells?: number } = {},
): Account["heroes"] {
  return REFERENCE_TEAM_IDS.map((heroId) => ({
    instanceId: `h-${heroId}`, heroId, level, xp: 0, unlockedSpells,
  }));
}

/**
 * Create a fresh account. `now` anchors energy regen.
 *
 * It starts with NO heroes AND NO SCROLLS. The scrolls are the tutorial's own
 * first errand: its Shop step puts `STARTER_SCROLLS` of them on the shelf for
 * free and hands them over when the player takes them (`grant.scrolls`), so
 * the player is shown where scrolls come from instead of finding ten in their
 * bag. The x10 opening of those scrolls IS their starting roster. Pass
 * `heroes` to override — the tests and the difficulty simulation do, via
 * `referenceTeam()`.
 */
export function createAccount(
  id: string,
  now: number,
  config: GameConfig = DEFAULT_CONFIG,
  heroes: Account["heroes"] = [],
  name: string = id,
): Account {
  return {
    id,
    name,
    gold: config.starting.gold,
    energy: config.starting.energy,
    energyUpdatedAt: now,
    createdAt: now,
    runCounter: 0,
    openBattles: [],
    heroes,
    inventory: { scrolls: 0, premiumScrolls: 0, items: {} },
    gear: [],
    gearCounter: 0,
    playerXp: 0,
    playerLevel: 1,
    pity: 0,
    summonCounter: 0,
    // Backdate a full cooldown so the free roll is available immediately,
    // independent of the absolute clock value.
    lastFreeRollAt: now - config.summon.freeRollCooldownMs,
    dailyResetDay: -1, // lazily reset on first quest interaction
    dailyQuests: {},
    weeklyResetIndex: -1, // lazily reset on first quest interaction
    weeklyQuests: {},
    monthlyResetIndex: -1, // lazily reset on first quest interaction
    monthlyQuests: {},
    autoplayUnlocked: false,
    activeTeam: heroes.slice(0, 4).map((h) => h.instanceId),
    defenseTeam: heroes.slice(0, 4).map((h) => h.instanceId),
    guildDefenseTeam: heroes.slice(0, 4).map((h) => h.instanceId),
    arenaPoints: 0,
    kind: "player", // seedBot/dev-account override this where it differs
    dungeonWins: {},
    stageClears: {},
    unlockedRegions: [],
    redeemedCodes: [],
    friends: [],
    friendRequestsIn: [],
    friendRequestsOut: [],
    pvpRating: config.pvp.startRating,
    pvpWins: 0,
    pvpLosses: 0,
    tutorialStep: 0,
    tutorialDone: false,
    towerFloor: 0,
    nameSet: false, // a fresh account picks a display name on first entry
  };
}
