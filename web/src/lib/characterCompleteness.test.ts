/**
 * CHARACTER-ADDITION COMPLETENESS — guards the character-addition process.
 *
 * Adding a character means keeping several independent lists in sync by
 * hand. This already went wrong twice for real, both caught only by eye:
 *   - a "Zombie"-named unit had no ID_BY_NAME entry, so idOf() silently
 *     fell back to "knight" (Aqua's art) instead of the real zombie sprite.
 *   - `knight` (Aqua, the actual starter hero) was missing from BOTH
 *     ATTACK_KIND_BY_ID and its SpriteLab mirror, defaulting to "melee"
 *     even though her kit is 100% cast-type — found and fixed in this same
 *     pass, 2026-08-28.
 *
 * SCOPE, deliberately narrower than "every list in the codebase": this
 * file can only check tables that are plain, importable TS modules. That
 * used to exclude three real drift-prone tables that sat in a Svelte
 * component's instance scope (Battle.svelte's `CONTENT_OFFSET`,
 * BattlePrep.svelte's `MONSTER_INFO`, and `MONSTER_FILL`, which was
 * literally duplicated in BattlePrep AND Adventure). They were extracted
 * to combat/contentOffset.ts and monsterTables.ts (2026-09-03) precisely
 * so they could be checked here — the drift they were exposed to is real
 * and already bit once: MONSTER_INFO.gargoyle said `fire` while its
 * HeroTemplate said `water` (fixed in 139b743, the round before this one).
 * monsterTables.ts is gone since 2026-10-18: the enemy squares show only
 * the monsters the server says a location fields, with the server's own
 * labels, so there is no filler left to label.
 *
 * Roster unification, Phase 2 (2026-08-28): the 4 legacy starters (Aqua/
 * Zephyr/Cinder/Thorus = knight/cleric/rogue/mage) had their HeroTemplate
 * removed from config.ts outright — no NEW battle can ever produce a combat
 * unit with one of these 4 display names again (buildPlayerTeam/
 * buildEnemyTeam throw UNOWNED_HERO/UNKNOWN_DUNGEON before buildHeroConfig()
 * is ever called for a missing template — confirmed by reading heroes.ts
 * directly, there is no "fallback to a hardcoded template" anywhere in this
 * codebase for a missing HeroTemplate). `ID_BY_NAME`/`CONTENT_OFFSET` kept
 * those 4 rows for a while afterwards, on the grounds that persisted replays
 * still held BattleResults with those names baked in — that claim was
 * finally CHECKED rather than assumed (2026-09-03, f2ecdc5: no record in
 * `.data/state.json`'s replay store references any of the 4, and the replay-
 * viewing UI cannot render one at all), so `ID_BY_NAME` is gone entirely
 * (replaced by a plain `name.toLowerCase()`) and the 4 CONTENT_OFFSET rows
 * with it.
 *
 * What CONTENT_OFFSET is still NOT asserted for: completeness. Of the 11
 * live templates only Skeleton/Gargoyle/Witch/Deathknight have a measured
 * row; the other seven fall through to manifestOffsetFor(). That is today's
 * state, not a bug — the values are hand-measured in a live browser and
 * proven un-derivable (the bar anchor cannot be computed from the
 * manifest), so re-measuring the seven is a separate decision. The check below is therefore orphan-only:
 * every row must still name a live character, none may be missing.
 *
 * SPRITE_ONLY_IDS below used to carve out one id from the "ZERO known
 * exceptions" rule. It is empty as of 2026-09-08 — the one id it held was
 * retired to web/_legacy_prerepack/ — so the rule now holds with nothing
 * excused. See its own comment.
 *
 * "Declared animation has an existing sheet" (the memfis `spell1`
 * class of bug) is ALREADY fully covered, for this exact roster, by
 * spritePipeline.test.ts's own "config <-> manifest" describe block — not
 * re-implemented or re-invoked here, per the explicit "don't duplicate
 * checkConfigMatchesManifest, compose with it" instruction: composing here
 * would mean re-running the identical check against the identical data,
 * which proves nothing a second time.
 */
import { describe, it, expect } from "vitest";
import { HAS_PACKED_PNG } from "./test/pipelineSources";
import { HERO_SHEETS, animsOf, artIdOf, isVariant, sheetKey, sheetUrl, viewsOf } from "./heroAnims";
import { characterOf, avatarOf, portraitOf } from "./heroArt";
import { ATTACK_KIND_BY_ID, PROJECTILE_KIND_BY_ID, PROJECTILE_ARROW_IDS } from "./attackKind";
import { MONSTER_AVATAR_ART } from "./monsterArt";
import { CONTENT_OFFSET } from "./combat/contentOffset";
import { RELEASE_FRAC_BY_ID } from "./combat/releaseFrac";
import {
  PROP_ASYMMETRIC_IDS, RANGED_NO_FLIP, DELIBERATELY_FLIPPING, rangedPropCharacters,
} from "./characterFacing";
import { HERO_CATALOG, ENEMY_CATALOG, canRenderOn } from "./spriteLabCatalog";
// Node builtins — this file already runs under vitest's node process (jsdom
// is only the DOM environment), so reading web/public is legitimate here.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
// Same relative-import pattern SpriteLab.svelte already uses to reach
// src/engine/* from web/src/lib — root game config, not a web-local module.
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { ELEMENTAL_VARIANTS, variantBaseOf } from "../../../src/game/variants";

// ── roster ───────────────────────────────────────────────────────────────
// "Battle-eligible" = has BOTH a real sprite sheet (HERO_SHEETS) AND real
// combat data (a registered HeroTemplate) — the same definition used
// throughout this whole task. Computed live, not hardcoded, so a future
// character added to one but not the other shows up as a real gap instead
// of silently sitting outside the roster this file checks.
const HEROES = DEFAULT_CONFIG.heroes;
const ROSTER = Object.keys(HERO_SHEETS).filter((id) => id in HEROES).sort();

// SPRITE_ONLY_IDS is EMPTY, and that is the point: this file's rule is "a
// sprite implies a template" with zero exceptions, and it now has zero.
// It held one id until 2026-09-08 — `knight` (Aqua, a retired starter whose
// sheets stayed registered in case she came back). The developer decided she
// is not part of the roster, so her sheets, manifest block and registry
// entries moved to web/_legacy_prerepack/sprites/knight/ and the carve-out
// went with them. Kept as a named set rather than deleted: the next
// sprite-without-a-template will want somewhere to be declared deliberate,
// and an empty set says the bar is zero rather than leaving no bar at all.
const SPRITE_ONLY_IDS = new Set<string>([]);

describe("character completeness: roster sanity", () => {
  it("the roster is non-empty and matches HERO_SHEETS x HeroTemplate exactly (minus SPRITE_ONLY_IDS)", () => {
    expect(ROSTER.length).toBeGreaterThan(0);
    // every HERO_SHEETS character has a HeroTemplate too, except the
    // documented SPRITE_ONLY_IDS above — a character with sprites but no
    // combat data would otherwise be silently excluded from every check
    // below, which is worth surfacing, not hiding.
    const spritesButNoTemplate = Object.keys(HERO_SHEETS).filter(
      (id) => !(id in HEROES) && !SPRITE_ONLY_IDS.has(id),
    );
    expect(spritesButNoTemplate, "sprite sheet exists but no HeroTemplate registered").toEqual([]);
  });

  /**
   * THE OTHER DIRECTION, and the trap this file was one line away from.
   *
   * ROSTER is an INTERSECTION. A character with a HeroTemplate but no
   * HERO_SHEETS entry does not fail anything above — it silently drops out of
   * ROSTER, and therefore out of every check in this file: attack kind,
   * element, rarity, skills, all of it. It would be summonable, ownable and
   * fieldable while rendering nothing at all, and the whole completeness
   * suite would stay green.
   *
   * That is precisely the shape an elemental variant takes if someone adds
   * the template and forgets `sheetsFrom`. It costs one assertion to make the
   * silence impossible, so here it is.
   */
  it("every HeroTemplate has sprite coverage — no template can be invisible", () => {
    const templatesButNoSprite = Object.keys(HEROES).filter((id) => !(id in HERO_SHEETS));
    expect(
      templatesButNoSprite,
      "HeroTemplate with no HERO_SHEETS entry — it would be excluded from ROSTER, and from every check in this file, while rendering nothing in battle",
    ).toEqual([]);
  });
});

/**
 * Elemental variants (HeroSheets.sheetsFrom) — a character with its own
 * template and somebody else's art.
 *
 * The pipeline half (the source must be real and repacked, the variant must
 * not carry its own geometry) lives in spritePipeline.test.ts, next to the
 * manifest it checks against. What belongs HERE is the roster half: a variant
 * is a full character, so it must satisfy everything a normal one does — which
 * it already does by being in ROSTER above — plus actually resolve to art.
 */
describe("character completeness: elemental variants", () => {
  const variants = Object.keys(HERO_SHEETS).filter((id) => isVariant(id));

  it("is a real character, not a sprite-only id", () => {
    const withoutTemplate = variants.filter((id) => !(id in HEROES));
    expect(withoutTemplate, "an elemental variant with no HeroTemplate").toEqual([]);
  });

  it("differs from its source in NAME — otherwise it is a duplicate", () => {
    // The element half of this check is gone on purpose. It read "differs in
    // element or name", which was true while a base was obtainable and was
    // therefore its own element's variant. With the bases coming off the
    // roster, every character needs a variant in its own element too, so
    // sharing the source's element is the normal case rather than a defect.
    // The name still has to differ, and that alone is enough to keep a variant
    // from being the same character twice in the Heroes list. That there is
    // only ONE variant per (base, element) is enforced where the rows are
    // declared — validateVariants, src/game/variants.ts.
    const same: string[] = [];
    for (const id of variants) {
      const t = HEROES[id]; const src = HEROES[artIdOf(id)];
      if (!t || !src) continue;
      if (t.name === src.name) same.push(`${id}: same name as ${src.id}`);
    }
    expect(same, "a variant that is indistinguishable from the character it borrows from").toEqual([]);
  });

  it.skipIf(!HAS_PACKED_PNG)("resolves every animation to the source's real file on disk", () => {
    // The one that would have caught a silently invisible variant: a wrong
    // sheetsFrom, or a sheetUrl that forgot to resolve it, produces URLs that
    // 404 — nothing on screen, no error anyone reads.
    const missing: string[] = [];
    for (const id of variants) {
      for (const anim of animsOf(id)) {
        for (const view of viewsOf(id, anim)) {
          const url = sheetUrl(id, anim, view).split("?")[0]!;
          if (!publicFileExists(url)) missing.push(`${id} ${anim}/${view} -> ${url}`);
        }
      }
    }
    expect(missing, "an elemental variant points at a sheet that does not exist").toEqual([]);
  });

  it("shares the source's texture key rather than loading a second copy", () => {
    for (const id of variants) {
      expect(sheetKey(id, "idle", "back")).toBe(sheetKey(artIdOf(id), "idle", "back"));
    }
  });

  it("has a head avatar and a full-body image that exist - and no portrait", () => {
    // Since 2026-09-30 a hero with a head avatar has no portrait: every
    // screen draws the avatar, and the old .jpg crops were deleted.
    const missing: string[] = [];
    for (const id of variants) {
      for (const url of [avatarOf(id), characterOf(id)]) {
        if (!url) { missing.push(`${id}: no art registered at all`); continue; }
        if (!publicFileExists(url.split("?")[0]!)) missing.push(`${id} -> ${url}`);
      }
      if (portraitOf(id)) missing.push(`${id}: still has a portrait, ${portraitOf(id)}`);
    }
    expect(missing, "an elemental variant has no avatar/character image, or a portrait").toEqual([]);
  });
});

describe("character completeness: ATTACK_KIND_BY_ID / AUTOPLAY_ATTACK_KIND", () => {
  it("every battle-eligible character has an attack-kind entry", () => {
    const missing = ROSTER.filter((id) => !(id in ATTACK_KIND_BY_ID));
    expect(missing, "missing from ATTACK_KIND_BY_ID — defaults silently to \"melee\"").toEqual([]);
  });

  it("no orphaned ids in ATTACK_KIND_BY_ID (a stale/renamed character reference, minus SPRITE_ONLY_IDS)", () => {
    const orphans = Object.keys(ATTACK_KIND_BY_ID).filter(
      (id) => !(id in HEROES) && !SPRITE_ONLY_IDS.has(id),
    );
    expect(orphans, "ATTACK_KIND_BY_ID references a heroId with no HeroTemplate at all").toEqual([]);
  });
});

describe("character completeness: PROJECTILE_KIND_BY_ID derivation", () => {
  it("every ranged character gets a projectile kind, no melee character does", () => {
    const rangedIds = Object.entries(ATTACK_KIND_BY_ID)
      .filter(([, kind]) => kind === "ranged").map(([id]) => id);
    const meleeIds = Object.entries(ATTACK_KIND_BY_ID)
      .filter(([, kind]) => kind === "melee").map(([id]) => id);
    const rangedWithoutProjectile = rangedIds.filter((id) => !(id in PROJECTILE_KIND_BY_ID));
    const meleeWithProjectile = meleeIds.filter((id) => id in PROJECTILE_KIND_BY_ID);
    expect(rangedWithoutProjectile, "ranged but no PROJECTILE_KIND_BY_ID entry").toEqual([]);
    expect(meleeWithProjectile, "melee character wrongly has a projectile kind").toEqual([]);
  });

  it("only PROJECTILE_ARROW_IDS and their variants get \"arrow\" — everyone else ranged gets \"bolt\"", () => {
    for (const [id, kind] of Object.entries(PROJECTILE_KIND_BY_ID)) {
      const expected = PROJECTILE_ARROW_IDS.has(variantBaseOf(id) ?? id) ? "arrow" : "bolt";
      expect(kind, `${id} should be "${expected}"`).toBe(expected);
    }
  });

  // round 8, the developer: "Longbo's arrows fly in giant arcs ... the same for the improved rain" - every variant of an
  // archer shot an element core on a big arc (spellVfx launch), and its Arrow Rain never rained
  it("every variant of an archer shoots arrows, as its base does", () => {
    const archers = ELEMENTAL_VARIANTS.filter((v) => PROJECTILE_ARROW_IDS.has(v.base));
    expect(archers.length).toBeGreaterThanOrEqual(16);
    for (const v of archers) expect(PROJECTILE_KIND_BY_ID[v.id], v.id).toBe("arrow");
  });
});

describe("character completeness: HeroTemplate schema", () => {
  it("every battle-eligible character has element and rarity set", () => {
    const bad: string[] = [];
    for (const id of ROSTER) {
      const t = HEROES[id]!;
      if (!t.element) bad.push(`${id}: no element`);
      if (!t.rarity) bad.push(`${id}: no rarity`);
    }
    expect(bad).toEqual([]);
  });

  it("every battle-eligible character has at least one skill", () => {
    const bad = ROSTER.filter((id) => (HEROES[id]!.skills?.length ?? 0) === 0);
    expect(bad, "HeroTemplate with zero skills").toEqual([]);
  });
});

// ── UI tables extracted from Svelte components (2026-09-03) ──────────────
// They are plain data ABOUT characters, so they can go stale the
// moment one is renamed, retyped or removed. Each check below comes in the
// same two flavours: nothing may reference a character that no longer
// exists (orphan), and — where the table is meant to be exhaustive — no
// live character may be missing from it.

describe("character completeness: the enemy squares (Adventure's rows, the team select)", () => {
  // Since 2026-10-03 an enemy square draws the monster's baked head avatar
  // (monsterArt.ts) and nothing else: an id without one is a square that
  // spins for good. Since 2026-10-18 a square shows what a location really
  // fields first (GET /api/dungeons, GameService.fightAt) - a dungeon's
  // first wave, one of its rows' (DungeonDef.rows), a published scene's
  // first part in the release - and the boss window its boss, so every
  // monster any of them can put there needs one.
  it("every monster a location can show in a square has a head avatar", () => {
    const configWaves = Object.values(DEFAULT_CONFIG.dungeons).flatMap((d) => [
      // a row without enemies of its own plays the dungeon's (dungeonRows.ts)
      d.enemies, ...Object.values(d.rows ?? {}).map((r) => r.enemies ?? []),
      [d.enemies, ...(d.stages ?? [])].flat().filter((e) => e.boss),
    ]);
    const release = JSON.parse(readFileSync(resolve(__dirname, "../../../content/officialScenes.json"), "utf8")) as
      Record<string, { enemies?: { id: string }[] }>;
    const sceneIds = Object.values(release).flatMap((sc) => (sc.enemies ?? []).map((f) => f.id)).filter((id) => id in HEROES);
    expect(sceneIds.length, "the release's scenes were read").toBeGreaterThan(0);
    const shown = new Set([...configWaves.flat().map((e) => e.heroId), ...sceneIds]);
    const bare = [...shown].filter((id) => !MONSTER_AVATAR_ART.has(id));
    expect(bare, "an enemy square would never get a picture").toEqual([]);
  });
});

describe("character completeness: CONTENT_OFFSET (sprite placement)", () => {
  // ORPHAN-ONLY, on purpose. Seven of the eleven live characters have no row
  // and that is today's state, not a bug — see this file's own header. What
  // must never happen is a row surviving a rename: keyed by DISPLAY NAME, a
  // stale key silently stops applying and the character quietly falls back
  // to manifestOffsetFor(), which is exactly the kind of regression nobody
  // notices until a sprite is visibly floating.
  it("no orphaned rows — every key is a live character's display name", () => {
    const liveNames = new Set(Object.values(HEROES).map((t) => t.name));
    const orphans = Object.keys(CONTENT_OFFSET).filter((name) => !liveNames.has(name));
    expect(orphans, "CONTENT_OFFSET row whose display name no longer exists (renamed/removed?)").toEqual([]);
  });

  it("every row's fractions are in range", () => {
    const bad: string[] = [];
    for (const [name, o] of Object.entries(CONTENT_OFFSET)) {
      if (!(o.heightFrac > 0 && o.heightFrac <= 1)) bad.push(`${name}.heightFrac=${o.heightFrac}`);
      if (!(o.bottomPad >= 0 && o.bottomPad < 1)) bad.push(`${name}.bottomPad=${o.bottomPad}`);
      if (Math.abs(o.xOffsetFrac) >= 0.5) bad.push(`${name}.xOffsetFrac=${o.xOffsetFrac}`);
    }
    expect(bad, "CONTENT_OFFSET fraction outside its measurable range").toEqual([]);
  });
});

// ── facing: one fact, two policies ───────────────────────────────────────
// PROP_ASYMMETRIC_IDS is a measured property of the artwork; RANGED_NO_FLIP
// (battle) and Sprite Lab's own NO_FLIP (= the fact itself) are separate
// policies over it. They were two hand-typed sets of different sizes in two
// components until 2026-09-03, with the relationship between them living
// only in prose — the exact shape of drift this file exists to catch.

describe("character completeness: facing / mirroring", () => {
  it("no orphaned ids in PROP_ASYMMETRIC_IDS", () => {
    const orphans = [...PROP_ASYMMETRIC_IDS].filter(
      (id) => !(id in HEROES) && !SPRITE_ONLY_IDS.has(id),
    );
    expect(orphans, "PROP_ASYMMETRIC_IDS names a character with no HeroTemplate").toEqual([]);
  });

  it("no orphaned ids in RANGED_NO_FLIP / DELIBERATELY_FLIPPING", () => {
    const orphans = [...RANGED_NO_FLIP, ...DELIBERATELY_FLIPPING].filter(
      (id) => !(id in HEROES) && !SPRITE_ONLY_IDS.has(id),
    );
    expect(orphans, "a facing policy names a character with no HeroTemplate").toEqual([]);
  });

  // The invariant the whole split exists to make checkable: a policy may
  // narrow the fact, never contradict it. Protecting a character that holds
  // no asymmetric prop would mean the two are describing different things
  // again, which is how they drifted apart in the first place.
  it("RANGED_NO_FLIP is a subset of PROP_ASYMMETRIC_IDS", () => {
    const notAFact = [...RANGED_NO_FLIP].filter((id) => !PROP_ASYMMETRIC_IDS.has(id));
    expect(notAFact, "RANGED_NO_FLIP protects a character that holds no asymmetric prop").toEqual([]);
  });

  it("DELIBERATELY_FLIPPING is a subset of PROP_ASYMMETRIC_IDS", () => {
    const notAFact = [...DELIBERATELY_FLIPPING].filter((id) => !PROP_ASYMMETRIC_IDS.has(id));
    expect(notAFact, "DELIBERATELY_FLIPPING names a character that has no prop to flip").toEqual([]);
  });

  // The completeness half, and the one that earns its keep going forward:
  // every RANGED character holding a prop must be in exactly one bucket —
  // protected, or deliberately flipping. A new one landing in neither means
  // nobody decided, and it would silently pick up the flipping default.
  it("every ranged prop-bearing character is in exactly one facing bucket", () => {
    const undecided: string[] = [];
    const both: string[] = [];
    for (const id of rangedPropCharacters()) {
      const protectedHere = RANGED_NO_FLIP.has(id);
      const flips = DELIBERATELY_FLIPPING.has(id);
      if (protectedHere && flips) both.push(id);
      if (!protectedHere && !flips) undecided.push(id);
    }
    expect(both, "in RANGED_NO_FLIP and DELIBERATELY_FLIPPING at once — contradictory").toEqual([]);
    expect(undecided, "ranged + holds a prop but neither protected nor listed as deliberately flipping").toEqual([]);
  });
});

describe("character completeness: RELEASE_FRAC_BY_ID (impact timing)", () => {
  it("no orphaned ids — every row names a live character", () => {
    const orphans = Object.keys(RELEASE_FRAC_BY_ID).filter(
      (id) => !(id in HEROES) && !SPRITE_ONLY_IDS.has(id),
    );
    expect(orphans, "RELEASE_FRAC_BY_ID row for a character with no HeroTemplate").toEqual([]);
  });

  // Partial ON PURPOSE, like CONTENT_OFFSET: an unlisted character uses
  // RELEASE_FRAC_DEFAULT, which is a real, working value — not a bug.
  it("every fraction is a sane point inside its own clip", () => {
    const bad = Object.entries(RELEASE_FRAC_BY_ID)
      .filter(([, f]) => !(f > 0 && f < 1))
      .map(([id, f]) => `${id}=${f}`);
    expect(bad, "release fraction outside (0,1) — it indexes into the swing clip").toEqual([]);
  });
});

// ── Sprite Lab catalogs: one derivation, one choice ──────────────────────
// ENEMY_CATALOG is derived from the roster, so its own "no orphans" is true
// by construction and not worth asserting; what IS worth asserting is that
// the derivation's CONDITION is right (nothing unrenderable slipped in) and
// that it stays complete. HERO_CATALOG is a hand-picked choice and gets the
// full treatment.

describe("character completeness: Sprite Lab HERO_CATALOG (a choice)", () => {
  it("no orphaned ids — every hero-slot entry is a live character", () => {
    const orphans = HERO_CATALOG.filter((e) => !(e.id in HEROES)).map((e) => e.id);
    expect(orphans, "HERO_CATALOG offers a character with no HeroTemplate").toEqual([]);
  });

  // The real constraint on a choice: you may leave a character out, you may
  // not offer one the hero slot physically cannot draw. A front-only monster
  // has no back view, so placing it there would fall back to the wrong view.
  it("every hero-slot entry can actually render on a hero slot", () => {
    const cannot = HERO_CATALOG.filter((e) => !canRenderOn(e.id, "hero")).map((e) => e.id);
    expect(cannot, "HERO_CATALOG offers a character with no back/ne view").toEqual([]);
  });

  it("no duplicate ids", () => {
    const ids = HERO_CATALOG.map((e) => e.id);
    expect(ids.length, "duplicate id in HERO_CATALOG").toBe(new Set(ids).size);
  });
});

describe("character completeness: Sprite Lab ENEMY_CATALOG (derived)", () => {
  it("every entry can actually render on an enemy slot", () => {
    const cannot = ENEMY_CATALOG.filter((e) => !canRenderOn(e.id, "enemy")).map((e) => e.id);
    expect(cannot, "ENEMY_CATALOG contains a character with no front/se view").toEqual([]);
  });

  // Completeness in the other direction: the derivation must not silently
  // drop a character that IS placeable. If this fails, either a character
  // lost its front view or the filter grew a condition it shouldn't have.
  it("every enemy-capable character is offered", () => {
    const missing = Object.keys(HEROES)
      .filter((id) => canRenderOn(id, "enemy"))
      .filter((id) => !ENEMY_CATALOG.some((e) => e.id === id));
    expect(missing, "a character can render as an enemy but is not in ENEMY_CATALOG").toEqual([]);
  });

  it("no duplicate ids", () => {
    const ids = ENEMY_CATALOG.map((e) => e.id);
    expect(ids.length, "duplicate id in ENEMY_CATALOG").toBe(new Set(ids).size);
  });
});

describe("character completeness: catalog kind/file", () => {
  // Both are optional now. Half-filled is always a mistake: `file` without
  // `kind` never reaches a load branch, `kind` without `file` would have
  // loaded `undefined` before the branches were guarded.
  it("kind and file are either both set or both absent", () => {
    const half = [...HERO_CATALOG, ...ENEMY_CATALOG]
      .filter((e) => Boolean(e.kind) !== Boolean(e.file))
      .map((e) => `${e.id}: kind=${e.kind ?? "-"} file=${e.file ?? "-"}`);
    expect(half, "catalog entry has kind without file, or file without kind").toEqual([]);
  });
});

// ── asset paths that are actually loaded ─────────────────────────────────
// The one check in this file that leaves the type system and looks at disk.
// It exists because of a concrete finding: on 2026-09-03 the Sprite Lab
// catalogs turned out to carry 17 GLB paths (of 19) pointing at files that
// do not exist. Nothing had ever noticed, because those fields were inert —
// no code path read them.
const PUBLIC_DIR = resolve(__dirname, "../../public");
const publicFileExists = (url: string): boolean =>
  existsSync(resolve(PUBLIC_DIR, url.replace(/^\//, "")));

describe("character completeness: Sprite Lab catalog files", () => {
  // The trap armed for the thing that actually went wrong. VACUOUS TODAY on
  // purpose: no catalog entry sets `file` any more (they were removed in the
  // same round, being 17/19 dead). The moment one does — a real GLB entry —
  // it is checked, instead of quietly 404ing like its predecessors did.
  it("any catalog entry that sets a file points at a real one", () => {
    const missing = [...HERO_CATALOG, ...ENEMY_CATALOG]
      .filter((e) => e.file && !publicFileExists(e.file))
      .map((e) => `${e.id} -> ${e.file}`);
    expect(missing, "catalog entry names a file that does not exist").toEqual([]);
  });
});
