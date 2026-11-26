// ---------------------------------------------------------------------------
//  Which sprite clip a cast skill should play.
//
//  Before this existed, Battle.svelte asked for `"attack"` for EVERY cast, and
//  BattleSpriteScene.playSwing() fell back `attack -> spell1`. Measured live on
//  2026-09-04, in a real Nelychbo fight with the server log next to a 40ms
//  sampler on `sprite.anims.currentAnim.key`:
//
//    - NOT ONE of the 12 characters in heroAnims.ts has an `attack` sheet.
//      Every single one has spell1/spell2/spell3 instead (memfis has only
//      spell2/spell3). So the fallback was not a fallback — it was the only
//      path, and `spell1` was the only swing clip the game could ever render.
//    - flena cast `flena.shot` (slot 1) and `flena.pierce` (slot 2)
//      in the same fight and played `flena_ne_spell1` for both.
//    - memfis cast `memfis.strike` three times and its sprite stayed
//      on `memfis_back_idle` for 100% of sampled ticks — it has no
//      `spell1`, so playSwing() hit its own `if (!spec) return` and the
//      character simply never moved.
//
//  THE MAPPING IS DERIVED, NOT A TABLE. A hand-written per-character table was
//  the obvious shape and would have been wrong: the engine already fixes this
//  correspondence. src/game/spellunlock.ts unlocks with
//  `spellIndex = hero.unlockedSpells`, i.e. a skill's INDEX in its template IS
//  its spell-slot number, and src/fixtures/heroes.ts labels them that way in
//  its own comments ("spell1 — free", "spell2 — hero lvl 5"). So slot i maps
//  to `spell{i+1}`, and a table would only be a second copy of that rule,
//  free to drift.
//
//  Reading the roster from DEFAULT_CONFIG is deliberate and is the same
//  arrangement spriteLabCatalog.ts uses — see src/game/config.ts's own `env`
//  comment for the one thing that makes importing it into the client safe.
// ---------------------------------------------------------------------------

import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { specOf, framesOf, fpsOf, type AnimName } from "../heroAnims";

/**
 * What to play when the skill can't be resolved to a slot. Ordered, and
 * `attack` first ONLY so that a character who ever gains a real `attack` sheet
 * gets it without another edit — today no character has one, so in practice
 * this resolves to `spell1`, which is exactly what the old hardcoded path did.
 */
const SWING_FALLBACK_ORDER: AnimName[] = ["attack", "spell1", "spell2", "spell3"];

/**
 * How long a cast waits for its take to START before its hits land without it
 * (ms, real time). A take plays only once its sheet is on the GPU, and a
 * monster's first cast of a spell often asks for a sheet still on its way;
 * the hits are timed from the take's own start (BattleSpriteScene.playSwing's
 * `onStart`), and this is the bound on that wait (2026-10-09: the developer saw
 * "a monster hits a hero with no animation at all, at once" - recorded on auto,
 * a skeleton's and a gargoyle's first spell2 started 7-26 ms before its number).
 * The scene gives up at the same moment, so a take never starts after its hits.
 */
export const TAKE_WAIT_MS = 4000;

/** A skill's index in its own template's `skills` array, or null. */
export function skillSlotOf(char: string, skillId: string | null | undefined): number | null {
  if (!skillId) return null;
  const skills = DEFAULT_CONFIG.heroes[char]?.skills;
  if (!skills) return null;
  const i = skills.findIndex((s) => s.id === skillId);
  return i >= 0 ? i : null;
}

/**
 * The swing clip for `char` casting `skillId`, or null when the character has
 * no swing sheet at all (playSwing() then stays in idle, unchanged).
 *
 * Falls back for two real cases, not defensively:
 *   - a skillId that is in no template — the dev instakill sentinel
 *     (INSTAKILL_SKILL) logs a `skill-used` event like any other cast since
 *     2026-09-03, and it is deliberately not a real skill;
 *   - a slot whose own sheet the character doesn't have (memfis has no
 *     spell1, so its slot-1 `strike` lands here and plays spell2 instead of
 *     nothing at all — which is the whole point of the fallback for it).
 */
/**
 * `crit`: the cast crit (the engine rolls it once per cast, before the hits),
 * so the slot's crit take plays where the character has one — mesna's
 * `spell1_crit`/`spell3_crit`, mohan's and feekin's. A slot without one, and
 * a fallback clip (memfis has no spell1), plays its normal take.
 */
export function swingClipFor(char: string, skillId?: string | null, crit = false): AnimName | null {
  const slot = skillSlotOf(char, skillId);
  if (slot !== null) {
    const wanted = `spell${slot + 1}` as AnimName;
    const critTake = `${wanted}_crit` as AnimName;
    if (crit && specOf(char, wanted) && specOf(char, critTake)) return critTake;
    if (specOf(char, wanted)) return wanted;
  }
  for (const anim of SWING_FALLBACK_ORDER) if (specOf(char, anim)) return anim;
  return null;
}

/**
 * How long, in 1x milliseconds, the clip this skill resolves to actually
 * lasts. `null` for a character with no swing sheet at all — there is nothing
 * to time against.
 *
 * MOVED from Battle.svelte (2026-09-21), unchanged. It was a component-local
 * helper over three module functions, and Sprite Lab's Spells tab has to fire
 * a cast on exactly the battle's own schedule; two copies of "how long is this
 * swing" is how the lab and the battle would drift apart while both looked
 * right on their own.
 *
 * Resolves the clip through swingClipFor() above rather than separately: the
 * duration has to be the duration of the clip that really plays, and different
 * spells are different lengths.
 */
export function swingDurationMs(char: string, side: "ally" | "enemy" | null, skillId?: string | null, crit = false): number | null {
  const anim = swingClipFor(char, skillId, crit);
  if (!anim) return null;
  const view = side === "ally" ? "back" : "front";
  const frames = framesOf(char, anim, view) ?? framesOf(char, anim, null);
  if (!frames) return null;
  return (frames / fpsOf(char, anim, view)) * 1000;
}

/**
 * A skill aimed at a WHOLE SIDE - "all enemies" or "all allies" (the
 * template's own targetType). Its caster does not walk to anybody: it stands
 * where it is and plays its take there (the developer, 2026-10-07 - Mohan 3,
 * Memfis 2, Grayet, Ryass and the witch used to walk up to the first enemy).
 * Decided by the skill, not by how many it hit: an AoE with one enemy left is
 * still cast in place.
 */
export function isSideWide(char: string, skillId: string | null | undefined): boolean {
  if (!skillId) return false;
  const t = DEFAULT_CONFIG.heroes[char]?.skills.find((s) => s.id === skillId)?.targetType;
  return t === "all-enemies" || t === "all-allies";
}
