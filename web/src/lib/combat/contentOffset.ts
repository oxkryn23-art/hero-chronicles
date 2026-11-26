import { hasSheet, charFracOf, defaultViewFor } from "../heroAnims";
import { ELEMENTAL_VARIANTS } from "../../../../src/game/variants";
import { FIG_WORLD_H } from "../officialScene";
import { FIELD_H } from "./fieldZone";

/**
 * Per-DISPLAY-NAME sprite placement for the battle screen.
 *
 * Lives in its own module, not inside Battle.svelte, for two reasons: it is
 * plain measured data ABOUT characters (so it can go stale the moment one is
 * renamed or removed), and a
 * component's instance-scoped const cannot be reached by
 * characterCompleteness.test.ts, which now asserts every key here still names
 * a live HeroTemplate.
 *
 * manifestOffsetFor() and offsetOf() moved here from Battle.svelte on
 * 2026-09-21, unchanged, when Sprite Lab's Spells tab needed the same answer:
 * where does this character's sprite sit inside the old 170x204 box. A second
 * copy of that is the drift this file already exists to prevent, and a
 * component's instance scope cannot be imported. barAnchorPctOf() stays in
 * Battle.svelte — it is about the HP bar, not the sprite. No import here may
 * pull Phaser in (see combat/deathTiming.ts's comment).
 */

/**
 * A unit whose heroId has a HERO_SHEETS entry is now drawn by the shared
 * <BattleSpriteScene> canvas instead of HeroArt's own <img> (see
 * HeroArt.svelte's hasSheet() gate). To land the sprite EXACTLY where that
 * <img> used to sit, this table records, per DISPLAY NAME, how much of the
 * fixed 170x204 HeroArt box the OLD static PNG's own visible content
 * actually filled — measured 2026-08-23 from the live asset files
 * (/heroes/characters/<id>.png) via a real alpha-channel bounding-box scan
 * of each PNG, not guessed. Every one of those PNGs is natively 408x612,
 * so under object-fit:contain they are ALWAYS height-constrained (rendered
 * at exactly 204px tall / 136px wide, centred) — the only per-character
 * variable is how much of that native canvas is transparent padding around
 * the character. Keyed by the name whose art was measured.
 *   bottomPad:   box-bottom minus content-bottom, as a fraction of box height
 *   xOffsetFrac: content-centre minus box-centre, as a fraction of box width
 *   heightFrac:  fraction of box height that is visible character content
 * A name with no entry here (any future sprite-covered unit not yet
 * measured) falls back to {0,0,1} — pure box geometry.
 *
 * Roster unification, Phase 2 (2026-08-28): the Aqua/Zephyr/Cinder/Thorus
 * rows (display names of the 4 legacy starter templates knight/cleric/
 * rogue/mage) were kept here after those templates were deleted, on the
 * grounds that persisted replays still held BattleResults with those names
 * baked in, and this comment set its own deletion condition: "delete once
 * it's confirmed no persisted replay anywhere still references one of these
 * 4 names". That condition is now met, checked rather than assumed — see
 * Battle.svelte's own idOf() comment for the evidence — so the 4 rows are gone.
 *
 * What that leaves: of the 11 live templates, only Skeleton/Gargoyle/Witch/
 * Deathknight have a measured row. The other seven (Flena, Dagerna,
 * Grayet, Lena, Memfis, Ryass, Zombie) fall through to
 * manifestOffsetFor().
 *
 * How far off that is for those seven is UNKNOWN — there is nothing to
 * compare it against, which is the whole point of a missing row. What IS
 * known is that the formula is unreliable where it CAN be checked: against
 * the four rows that were hand-measured, it reproduces Gargoyle's tuned
 * value within ~5% but misses Skeleton/Witch/Deathknight by 30-60% (see
 * manifestOffsetFor's own comment in Battle.svelte). So it is a starting point whose
 * error is real and characterful, not small — and for the seven that error
 * is simply unmeasured. Measuring them is a live browser job and its own
 * decision, rather than something to guess at here.
 */
export const CONTENT_OFFSET: Record<string, { bottomPad: number; xOffsetFrac: number; heightFrac: number }> = {
  Skeleton:    { bottomPad: 0.0016, xOffsetFrac: -0.0039, heightFrac: 0.9967 },
  // heightFrac corrected 0.6160→0.5556 (Problem 1/2/3 round, 2026-08-27): a
  // fresh live alpha-scan on the real gargoyle sprite (map 1-1-2, boss wave)
  // found the stored 0.6160 was stale by exactly the amount that showed up
  // as gargoyle's own outlier bar-to-head gap (~22px vs 5.5-9.2px for the
  // other four fighters on the same map) — re-measured, not re-derived from
  // any formula.
  //
  // bottomPad corrected 0.1928→0.0016 (this round): the SAME kind of stale
  // value as heightFrac above, just never caught in that pass — 0.1928 is a
  // DOM-art-era number (large, matching Aqua/Zephyr/Cinder/Thorus/Witch's
  // own static-PNG rows, all since deleted), left over from before Gargoyle
  // got sheet coverage and never re-measured for it. It made Gargoyle float
  // ~33px above the ground in a real battle (root-caused via positionFor()'s
  // own feetY formula: boxBottom - bottomPad*BOX_H*scale — bottomPad this big
  // pulls the anchor way up off the box floor). Re-measured to match every
  // other PACKED/sheet character's own convention (Skeleton/Deathknight,
  // both 0.0016) instead of guessed: with the sprite already correctly
  // grounded via heroAnims.ts's feet=0.9707 (the real, measured texture
  // row — never touched this round, was correct the whole time), bottomPad
  // only needs to place the BOX floor at the true ground line, which for a
  // packed character (crop-boxed tight, no DOM-art letterboxing) is ~0.
  //
  // heroAnims.ts's own `gargoyle.feet.front` was tried at 0.692743 first
  // (compensating for the bad bottomPad on the sprite-anchor side instead)
  // — worked for grounding alone, but silently dragged the WHOLE sprite
  // (head included) down with it, since Battle.svelte's barAnchorPctOf() reads
  // ONLY this table, never feetOf: bar-to-head gap blew out to ~40px.
  // Fixing bottomPad here instead (not compensating in heroAnims.ts) is
  // what keeps the sprite's own anchor point (feetOf) and the bar's own
  // anchor point (barAnchorPctOf, in Battle.svelte) in sync — they're driven by
  // two DIFFERENT tables/formulas, so a fix in only one of them moves one
  // without the other and reintroduces exactly this kind of mismatch.
  //
  // gap = 4.03 + heightFrac*163.2*(1 - 0.7169/charFrac) — proven
  // algebraically (matches measured values to <0.1px) that bottomPad's
  // effect on the sprite's position and on barAnchorPctOf()'s position
  // cancel out EXACTLY, so it can never move the bar-to-head gap, only the
  // ground line. Gargoyle's own gap (13.5px) sits ~3.5px above the other
  // characters' ~1-9px range purely because of how much empty headroom its
  // idle pose has within the shared multi-animation crop box (other
  // animations — wing-spread poses — need more vertical room) — heightFrac
  // is the only lever on gap, and it's already the alpha-scan-verified
  // value from the fix above; shrinking it to close this gap would just
  // reopen that one. Don't re-chase this via feetOf or bottomPad again.
  Gargoyle:    { bottomPad: 0.0016, xOffsetFrac: 0.0059,  heightFrac: 0.5556 },
  Witch:       { bottomPad: 0.1176, xOffsetFrac: 0.0000,  heightFrac: 0.7092 },
  Deathknight: { bottomPad: 0.0016, xOffsetFrac: -0.0010, heightFrac: 0.9967 },
};
export const DEFAULT_OFFSET = { bottomPad: 0, xOffsetFrac: 0, heightFrac: 1 };

// ── moved from Battle.svelte, 2026-09-21 — see this file's own header ──

/**
 * `heightFrac` FROM THE MANIFEST — the automatic tier the developer approved
 * ("variantu C", 2026-08-30) for any sprite-covered character that has no
 * hand-measured `CONTENT_OFFSET` row at all. The gate below is purely
 * technical (`hasSheet(id)` + a real `charFracOf`), not a curated
 * character list, so it actually covers 7 today, not 6: flena/
 * memfis/lena/ryass/grayet/dagerna (the 6 real playable heroes added
 * since the roster unification) PLUS `zombie` — a monster template, not a
 * playable hero, but it independently qualifies the same way (confirmed
 * live 2026-08-31: a real fielded zombie's `--bar-anchor` read `50.37%`,
 * matching `charFracOf('zombie','front')=0.7654 * 204/310 = 0.5037`
 * exactly). Before this tier existed, all 7 rendered at the flat
 * `heightFrac:1` "fill the whole box" default, ~20-33% oversized vs. any
 * hand-tuned humanoid row. This computed value is itself just a single-animation-
 * phase snapshot, not a verified-correct measurement (2026-08-31 finding:
 * `heightFrac` isn't a fixed property of an animated character at all).
 *
 * `HERO_TARGET_PX` mirrors `tools/repack_sheets.py`'s own same-named
 * constant (310) — the standing (idle) height, in PACKED-SHEET pixels,
 * every properly-repacked character is normalized to at render/pack time
 * (verified live against `packed/manifest.json`: `_meta_<char>.
 * charHeightPx === 310` for all 11 modern characters). `charFracOf(id,
 * view)` is exactly `HERO_TARGET_PX / thatCharactersOwnFrameHeight`, so
 * `charFracOf * HERO_TARGET_PX` would just re-derive 310 again for
 * everyone — no differentiating signal. `BOX_H_REF` (204) mirrors
 * `BattleSpriteScene.svelte`'s own private `BOX_H` — kept as a literal
 * here (not imported) for the same reason `barAnchorPctOf`'s own
 * BOX_H-derived magic numbers below are literals: two different files,
 * one small cross-referenced constant, not worth a new export/import for.
 *
 * DIRECTION CORRECTION, disclosed: the developer's own literal spec was
 * `charFrac * HERO_TARGET_PX / BOX_H_REF` — computed exactly as written,
 * that gives heightFrac in the 1.09-1.32 range for all 6 target
 * characters (BIGGER than the current heightFrac:1 default, the opposite
 * of the stated goal — six characters made smaller). Implemented the
 * dimensionally-inverted form instead, `charFrac * BOX_H_REF /
 * HERO_TARGET_PX`, which lands all 6 in 1.09→0.72 — comfortably below 1,
 * in the same order of magnitude as Gargoyle's own hand-tuned 0.5556.
 * Still not a precise per-character measurement (re-confirmed this same
 * round: this exact formula reproduces Gargoyle's own tuned value within
 * ~5% but is 30-60% off for Skeleton/Witch/Deathknight — heightFrac has
 * no clean derivation from crop-box geometry) — it is a reasonable AUTOMATIC STARTING POINT, same spirit as
 * every other un-derivable measurement in this table: refine per
 * character (this table) or per map (`officialScene`) once someone looks.
 */
export const HERO_TARGET_PX = 310;
export const BOX_H_REF = 204;

/**
 * HOW TALL A STANDING CHARACTER IS DRAWN, as a fraction of the 204px box.
 * One number for everybody, and it is the ONLY thing that decides sprite SIZE.
 *
 * It used to be per character, and that number had nothing to do with the
 * sprite: `CONTENT_OFFSET` records how much of the old 170x204 HeroArt box
 * each character's old STATIC PNG filled, measured in 2026-08-23 off those
 * PNGs, and `manifestOffsetFor` guesses the same quantity from crop-box
 * geometry. Neither describes the sheet the battle actually draws. The result
 * was a 2.26x spread in drawn body height — Skeleton and Deathknight at 203px
 * against Mohan at 90px — on characters the pipeline had already made the same
 * size.
 *
 * Because it HAD: `tools/repack_sheets.py` scales every character so its
 * standing idle height lands on HERO_TARGET_PX (310) in the sheet, which is
 * why `charHeightPx` is 310 for every entry in packed/manifest.json without
 * exception, and why `charFrac x frameHeight` measures 289-318px across all 33
 * sheeted characters. positionFor() then divides by exactly that product, so
 * it cancels and the drawn body height is `heightFrac x BOX_H x scale` and
 * nothing else. One constant there is all it takes.
 *
 * 0.53 keeps the heroes where they already were (Flena was 0.5361, Memfis
 * 0.5352, Ryass 0.5437) and brings the monsters to them. It is a look, so it
 * is the developer's number to move.
 *
 * WHAT THIS IS NOT: the per-map scale a published scene carries, which
 * multiplies this in positionFor() and stays per figure; and the enemy:hero
 * ratio, which is battleFloor's ENEMY_HEIGHT_RATIO and rides on `scale`.
 */
export const BODY_HEIGHT_FRAC = 0.53;

/**
 * HOW TALL A FIGURE OF A PUBLISHED SCENE IS DRAWN, as a fraction of the 204px
 * box: what Sprite Lab draws, against the same map (2026-10-16).
 *
 * Sprite Lab stands every figure FIG_WORLD_H (1.8) world units tall times its
 * scale, on a map 10 world units tall (planeMetrics; the ortho camera). The
 * battle drew the same figure BODY_HEIGHT_FRAC x 204 = 108 px times the same
 * scale, on a map 1080 px tall at zoom 1 - 0.556 of the Lab's 194 px. Every
 * published fight showed its figures at a little over half the size they
 * were authored at, at every window size alike, and the scale the developer
 * set arrived intact - it multiplied the wrong base. Measured with
 * tools/figure_scale/measure.cjs on nelychbo-1-1: a hero 0.105 of the map's
 * height in the fight against 0.189 in Test Live, an enemy 0.087 against
 * 0.157.
 *
 * So a placed figure's height comes from the map it stands on: FIG_WORLD_H of
 * the map's 10 world units, the map being `mapHeightPct` of the 1080px field
 * (projectMap's box, which follows the scene's camera zoom). The scene's
 * scale multiplies this in positionFor(), as it multiplies BODY_HEIGHT_FRAC
 * for a fight with no scene, which keeps its own look.
 */
export function sceneBodyFrac(mapHeightPct: number): number {
  return ((FIG_WORLD_H / 10) * (mapHeightPct / 100) * FIELD_H) / BOX_H_REF;
}

/**
 * DISPLAY NAME -> the id its art is registered under.
 *
 * `name.toLowerCase()` was the whole mapping, in two places, and it silently
 * failed for the one character whose name has a space: "Grave Digger" ->
 * "grave digger", which is not a HERO_SHEETS key, so `hasSheet` said no. That
 * did not merely lose its offsets — Battle.svelte's spriteUnits drops any unit
 * whose id has no sheet, so a fielded Grave Digger was not DRAWN AT ALL.
 *
 * Stripping everything that is not a letter or a digit covers spaces, hyphens
 * and apostrophes at once. The test walks every display name in the real
 * config and asserts the id it produces has a sheet, so the next name this
 * cannot handle fails loudly instead of vanishing.
 *
 * SLUGGING THE NAME IS A GUESS, and it holds only while a display name IS its
 * id. That was true of everyone until dagerna's fire variant was renamed from
 * Embergern to Dagfira on 2026-09-21 — the id stays `embergern`, because an id
 * is the sprite key and reaches saved replays, so the two came apart. Slugged,
 * "Dagfira" resolves to `dagfira`, which is nobody: manifestOffsetFor returns
 * null and the figure silently falls through to DEFAULT_OFFSET.
 *
 * So the DECLARATION is asked first. Variants are the rows where a name and an
 * id can differ, and they carry both, which makes this a lookup rather than a
 * second table to keep in step — rename another one tomorrow and nothing here
 * needs touching. The slug stays as the answer for everyone else.
 */
const ID_BY_VARIANT_NAME: Record<string, string> = Object.fromEntries(
  ELEMENTAL_VARIANTS.map((v) => [v.name.toLowerCase(), v.id]),
);
export const idOfDisplayName = (name: string): string => {
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return ID_BY_VARIANT_NAME[name.toLowerCase()] ?? slug;
};

export function manifestOffsetFor(id: string, side: "ally" | "enemy") {
  if (!hasSheet(id)) return null;
  const view = defaultViewFor(id, side);
  const cf = charFracOf(id, view);
  if (!cf) return null; // no measured charFrac for this (id, view) — fall through to DEFAULT_OFFSET
  return { bottomPad: 0, xOffsetFrac: 0, heightFrac: (cf * BOX_H_REF) / HERO_TARGET_PX };
}
// Priority, per the developer's own spec: officialScene (a published map's
// own per-slot scale, applied separately in positionFor() — never touches
// this table) > CONTENT_OFFSET's explicit, hand-measured row (if one
// exists for this exact display name — this NEVER falls through to the
// manifest tier, protecting both the 4 legacy names AND the 4 hand-tuned
// monster rows from being silently replaced by an unverified formula) >
// manifest-derived (this character has real HERO_SHEETS data but no row
// yet) > DEFAULT_OFFSET (no sprite data at all — should be unreachable
// from spriteUnits, which already gates on hasSheet(), kept as the
// ultimate safety net).
export const offsetOf = (name: string, side: "ally" | "enemy") => ({
  // PLACEMENT still comes from the tiers below — bottomPad and xOffsetFrac are
  // about where the feet and the standing column are, not how big the figure
  // is, and they have not been re-measured. They are the open half of
  // battle positioning.
  ...(CONTENT_OFFSET[name] ?? manifestOffsetFor(idOfDisplayName(name), side) ?? DEFAULT_OFFSET),
  // SIZE is one number for everyone. It overrides whatever tier won above,
  // deliberately: those rows' own heightFrac is legacy static-PNG data.
  // barAnchorPctOf (Battle.svelte) reads this too, and must — the HP bar hangs
  // off the top of the body, and the body is this tall now.
  heightFrac: BODY_HEIGHT_FRAC,
});
