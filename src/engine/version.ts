/**
 * Which combat rules produced a battle log.
 *
 * Stamped into every `battle-start` event, so a stored log (a replay, the
 * audit trail's seed + actions) says which rules it was produced under. A
 * seed + action list reproduces its log only under those same rules.
 *
 * BUMP THIS whenever the same BattleInput can produce a different log: a new
 * RNG draw, a changed formula, a changed turn order, a new event. Then pin the
 * golden hash for the new version in tests/engine/version.test.ts, which fails
 * until both are done.
 *
 * It covers the ENGINE only. Kit and config data (src/fixtures, src/game/config)
 * also change outcomes for the same seed and are not versioned here.
 *
 * Logs without the field predate versioning (version 0).
 *
 * History:
 *   1 — 2026-10-05: the version is stamped.
 *   2 — 2026-10-05: no stacking — re-applying an effect only renews its
 *       duration (it used to keep the higher value and the longer duration),
 *       and `effect-applied` logs what the unit carries.
 *   3 — 2026-10-05: the crit is rolled before the hits — once per cast for a
 *       single-target spell, once per target for an AoE (it used to be one
 *       roll per hit).
 *   4 — 2026-10-05: `hitSplit` / `critHitSplit` — the spell's total damage
 *       split unevenly over its hits, and the crit picking the hit count
 *       (src/engine/hits.ts). A skill without them is unchanged.
 *   5 — 2026-10-05: `onCrit` effects — attempted only where the crit came up.
 *   6 — 2026-10-05: `oneOf` effects — a type drawn once per cast.
 *   7 — 2026-10-05: `elementDefault` effects — the caster's element's own
 *       debuff (src/engine/elementEffects.ts).
 *   8 — 2026-10-05: `drainPct` — the caster heals from the HP its hits removed.
 *   9 — 2026-10-05: the shield is gone — no unit carries one, no
 *       `shield-applied`, and a hit's `damage` event has no `absorbed`.
 *  10 — 2026-10-05: boss resistance — on a `boss` unit a debuff lands at
 *       half its chance and carries half its value (BOSS_DEBUFF_FACTOR).
 *  11 — 2026-10-07: every hit of a multi-hit spell is logged, the ones after
 *       the hit that killed too (`overkill`, they take nothing and draw no
 *       RNG), and `unit-defeated` follows the last hit, not the killing one.
 *  12 — 2026-10-09: earth's own debuff (`elementDefault`) is one of def/spd
 *       down drawn per cast, -30 % for 2 turns; it was a 1-turn stun
 *       (ELEMENT_DEBUFF, src/engine/elementEffects.ts).
 *  13 — 2026-10-09: `revivePct` (lich 3) — every fallen unit of the caster's
 *       side, any wave, stands up with that share of its max HP and logs
 *       `unit-revived`; the auto policy's `fallen-allies-at-least` gate.
 *  14 — 2026-10-17: rounds (rounds.ts) and the Arena's blessings
 *       (blessings.ts). A battle without minigames plays as under 13 - only
 *       this stamp moves; one with them logs `round-start`, `minigame`,
 *       `blessing-applied` / `blessing-expired`, and its blessings scale
 *       damage and SPD.
 *  15 — 2026-10-17: a revive raises only the units of its side that fell in
 *       the CURRENT wave (`Unit.fellInWave`, `raisableAllies`), never an
 *       earlier wave's; and with nobody to raise it is neither offered nor
 *       accepted (`castable`, turn.ts), nor picked by the auto policy.
 *  16 — 2026-10-18: `alliesFirst` (BattleInput) - round 1 is every ally,
 *       then every enemy, each by SPD, whatever the gauges; the ATB from
 *       round 2 (atb.ts openingNext). Nelychbo 1-1 only; a battle without
 *       the flag plays as under 15 - only this stamp moves.
 *  17 - 2026-10-28: `suddenDeath` (BattleInput, suddenDeath.ts) - past its
 *       turn hits and DoTs land harder each unit-turn, heals weaker, and the
 *       cap is decided by the HP left. The Arena only; a battle without it
 *       plays as under 16 - only this stamp moves.
 *  18 - 2026-11-01: the Arena's minigames before every 3rd round, not every
 *       4th (MINIGAME_EVERY_ROUNDS, rounds.ts). A battle without minigames
 *       plays as under 17 - only this stamp moves.
 */
export const ENGINE_VERSION = 18;
