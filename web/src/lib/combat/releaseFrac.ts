/**
 * Per-character impact-release timing for the battle screen.
 *
 * Lives in its own module, not inside Battle.svelte, for the same reason
 * combat/contentOffset.ts does: it is measured data ABOUT characters (it
 * can go stale the moment one is renamed or re-rendered), and a
 * component's instance-scoped const cannot be reached by
 * characterCompleteness.test.ts, which now asserts every key here still
 * names a live HeroTemplate.
 *
 * The consumer stays in Battle.svelte: releaseFracFor(). This file is the
 * table only. No import here may pull Phaser in (see deathTiming.ts).
 */

import { artIdOf } from "../heroAnims";

/**
 * RHYTHM FIX (2026-08-30, battle animation timing and rhythm) — fraction
 * of the swing clip's own 1x duration at which the impact VISUAL (floating
 * number + crit/kill zoom, via fireHit()/onImpact() in Battle.svelte's playApproach())
 * fires, instead of at frame 0 ("arrived") like before this fix. Verified
 * safe before implementing: onImpact() only ever touches presentation
 * state (lastHit, critZoom/killZoom) — the real HP value (`units`/`u.hp`)
 * comes straight from the server's own `battle.allies`/`battle.enemies`,
 * visible from the instant the response lands, completely independent of
 * this timing. Moving WHEN the visual fires can never move a real
 * damage/HP mutation.
 *
 * ONE SHARED VALUE DOES NOT FIT THE ROSTER — verified, not assumed. Live
 * timing couldn't be trusted for this (this sandbox's tab runs
 * `document.hidden`, which stalls Phaser's own animation clock — see this
 * file's own tick-loop comment), so instead the ACTUAL frames at 0.5/0.6/
 * 0.7 (and beyond) of each character's real packed spell1 sheet — the
 * clip every character's swing actually resolves to; NO character in the
 * roster has an "attack" sheet at all, confirmed via grep, so
 * swingDurationMs()'s fallback always lands on spell1 — were extracted
 * with Pillow and viewed directly (composited side by side), the same
 * technique already proven for MELEE_STRIKE_FRAC on the Memfis
 * prototype.
 *
 * Result: flena's bow doesn't visually let go of the string until
 * frame ~50/60 (frac 0.83-0.85) — 0.5/0.6/0.7 are ALL still mid-draw for
 * her, arrow still nocked. Meanwhile most of the melee/caster roster
 * (zombie/gargoyle/skeleton/witch/grayet/ryass) reach their own dynamic
 * "swing connects"/"gesture peaks" pose EARLY, around frac 0.2-0.4, then
 * either hold or retract for the rest of the clip — firing at 0.7 for
 * them would land well after the visual action already finished. This is
 * exactly the "the bow draws for a long time and fires late, a slash lands
 * earlier" case flagged up front — confirmed, not hypothetical.
 *
 * So: RELEASE_FRAC_DEFAULT (0.3) covers that early-connect majority,
 * with RELEASE_FRAC_BY_ID overriding the measured outliers. Every value
 * below is a real frame read off the actual packed sheet, not a guess:
 *  - flena 0.85 — bow fully drawn, string not yet released before this
 *  - lena 0.5 — her own "cast" tell isn't a strike at all, it's the book
 *    swinging open; that pose is reached ~frac 0.35 and held to ~0.75, so
 *    0.5 sits centred in that hold rather than right at its edge
 *  - dagerna 0.65 — the dagger's own forward thrust/extension (arms
 *    spread, blade forward) lands later than the rest of the melee
 *    cluster, around f36-42/60
 *  - zombie 0.45 — the reach/grab pose is a PLATEAU, not a sharp peak:
 *    f21-f33/60 (0.35-0.55) all show the same deep hunch, arms extended
 *    forward-down; 0.45 sits centred in that plateau rather than at 0.3,
 *    which is still mid-lean into it (a real swing already, just not yet
 *    at its own deepest point)
 *  - deathknight 0.68 — REVISED after a finer sweep than the one that set
 *    the original 0.4 (which read f24 as "mid-downswing, retracting by
 *    f36" — wrong, checked again: f24-f39/60 is all still ONE continuous
 *    downswing, blade going from vertical to forward-down, nowhere near
 *    retracting yet). The sheet has its own objective "this is the hit"
 *    tell: a bright motion-trail/flash lights up the blade exactly at
 *    f41/60 (0.68), fully extended forward-down — gone again by f45
 *    (0.75), where the blade is already swinging back up into recovery.
 *    0.68 is that lit frame, not a guess at the visual peak.
 * memfis has no spell1 (or "attack") sheet at all — swingDurMs1x is
 * `null` for her, which already keeps the ORIGINAL immediate-fireHit()
 * behaviour regardless of any value here (see Battle.svelte's own "arrived" branch).
 */
export const RELEASE_FRAC_DEFAULT = 0.3;
export const RELEASE_FRAC_BY_ID: Record<string, number> = {
  flena: 0.85,
  deathknight: 0.68,
  lena: 0.5,
  dagerna: 0.65,
  zombie: 0.45,
};

/**
 * The fraction of a swing at which that character releases — its art owner's
 * row, or the default.
 *
 * MOVED from Battle.svelte (2026-09-21) for the same reason as
 * swingDurationMs() in swingClip.ts: Sprite Lab's Spells tab fires a cast on
 * the battle's own schedule, and the two must read one table through one
 * function. Takes the CHARACTER ID and reads `artIdOf` of it, like
 * combat/hitTiming.ts (2026-10-05): an elemental variant plays its base's
 * sheets, so it releases on its base's frame. It used to take the display
 * name, which no variant's row matched — every variant got the default.
 */
export const releaseFracFor = (char: string): number =>
  RELEASE_FRAC_BY_ID[artIdOf(char)] ?? RELEASE_FRAC_DEFAULT;
