/**
 * FACING / MIRRORING — one FACT about each character, and the separate
 * POLICIES each consumer applies on top of it.
 *
 * Extracted from SpriteLab.svelte (`NO_FLIP`) and attackKind.ts
 * (`RANGED_NO_FLIP`) on 2026-09-03. Both were hand-typed sets that looked
 * like the same list at different sizes; they are not. One is a measured
 * property of the artwork, the other is a per-consumer decision about what
 * to do with that property. Keeping them in one file makes the difference
 * visible instead of leaving it as two lists in two components that a
 * future editor has to guess the relationship between.
 *
 * No import here may pull Phaser in (see combat/deathTiming.ts's comment).
 */
import { ATTACK_KIND_BY_ID } from "./attackKind";

/**
 * THE FACT: characters whose artwork holds an ASYMMETRIC PROP — mirroring
 * swaps a book/dagger/staff/shield into the other hand, which reads as
 * plainly wrong rather than merely different.
 *
 * The bar (refined at Ryass's own decision in b9b0a8a) is NOT "any asymmetry found" — it is "mirroring
 * changes how the SILHOUETTE READS". Ryass has a genuine one-sided cape
 * panel and is deliberately NOT here: at the target size (310px) the
 * flipped panel is imperceptible, while facing away from the target is not.
 *
 * Determined by opening each character's own idle sheet frame 0 and
 * looking, not assumed:
 *   lena         — book, LEFT hand              (heroAnims.ts's own note)
 *   dagerna      — dagger, RIGHT hand fingertip (heroAnims.ts's own note;
 *                  this line was in the original set's comment in c5cd182,
 *                  lost when she was removed and re-added — restored here)
 *   memfis  — sword LEFT hand / shield RIGHT (measured: memfis_
 *                  front_idle frame 0 — a mirror would swap them, "clearly
 *                  visible" per the developer's own words)
 *   witch        — staff, LEFT hand              (measured: witch_front_
 *                  idle frame 0 — an orb-topped staff, one hand only)
 *   grayet       — crystal-topped staff held in ONE hand only (measured:
 *                  back view frame 0 raises it screen-left, front view
 *                  frame 0 holds it screen-right — the same physical
 *                  (right) hand seen from opposite camera angles, not a
 *                  different grip per view). Same class as witch/lena.
 *   deathknight  — greatsword, held CENTERED/two-handed, roughly
 *                  bilaterally symmetric (measured: deathknight_front_
 *                  idle frame 0) — no single "wrong hand" a mirror would
 *                  swap it into, unlike the others. Included anyway: the
 *                  blade itself still has real left/right asymmetry
 *                  (curvature, edge serrations) that would look subtly
 *                  wrong reversed, and — being front-only (no back view
 *                  exists for it) — it can never be a HERO anyway, so
 *                  losing "faces its target" costs nothing gameplay-wise
 *                  a walking melee attacker with a symmetric-ish grip
 *                  wouldn't already read fine facing its render's own
 *                  natural direction. A judgment call, not a measured
 *                  requirement like the others — reasonable to flip this
 *                  one specific decision if it looks wrong live.
 *
 *   longbo       — a real bow, held LEFT hand only (measured: longbo_front_
 *                  idle frame 0 — a large, unmistakable silhouette, plus a
 *                  quiver over the opposite shoulder; mirroring swaps both)
 *   hanca        — ornate flintlock, RIGHT hand only (measured: hanca_front_
 *                  idle frame 0 holds it at the hip, spell1 raises it to
 *                  eye level — small, but it is the whole point of her kit)
 *   mesna        — a large axe, RIGHT hand only (measured: mesna_front_idle
 *                  frame 0 — same class as memfis's sword)
 *
 * Checked and confirmed to have NO held prop (idle frame 0 viewed, several
 * frames each): skeleton, zombie, gargoyle (bare hands/claws/wings —
 * mirroring changes nothing an observer could call "wrong"), gravedigger
 * (bare-handed in idle; his shovel appears only in the swing takes and is
 * gripped with BOTH hands, roughly symmetric — the deathknight case without
 * deathknight's blade asymmetry), mohan (enormous sweeping hair, no weapon
 * readable in the silhouette at 310px) and therefore nightveil, who draws
 * mohan's sheets (heroAnims.ts `sheetsFrom`) — this is a measured property of
 * the ARTWORK, so a variant inherits it and can never legitimately disagree.
 *
 * flena is not here and does not need to be: she is `isDirectional`
 * (heroAnims.ts) — four real per-angle renders — so every consumer excludes
 * her from mirroring through its own separate directional branch, not
 * through this set.
 */
export const PROP_ASYMMETRIC_IDS = new Set<string>([
  "lena", "dagerna", "memfis", "witch", "deathknight", "grayet",
  "longbo", "hanca", "mesna",
]);

/**
 * POLICY (real battle): which ranged casters never mirror.
 *
 * Battle.svelte only ever mirrors RANGED characters — a melee attacker
 * walks to an anchor beside its target and never needs to face the other
 * way — so the melee members of PROP_ASYMMETRIC_IDS above never reach this
 * code path at all. The ranged members are witch / lena / grayet.
 *
 * Longbo and Hanca (added 2026-09-06) split deliberately, one into each
 * bucket, so the open question below gets a live A/B on two characters
 * added in the same batch instead of staying an argument on paper. Longbo
 * is protected: his bow is a large, unmistakable silhouette and mirroring
 * swaps both it and the quiver. Hanca flips: her flintlock is small enough
 * that a wrong hand is easy to miss, while aiming away from the target is
 * not.
 *
 * Of the older three, only `witch` is protected. `lena` and `grayet` hold an
 * asymmetric prop too and are listed in DELIBERATELY_FLIPPING below: they
 * flip in battle on the developer's own explicit call, to see the trade-off
 * live before deciding — the question (which is worse: the prop in the other
 * hand, or the character facing somewhere else entirely) has NOT been answered, and re-asked
 * 2026-09-03 it was left open again on purpose.
 *
 * NOT DERIVED on purpose. Writing this as
 * `PROP_ASYMMETRIC_IDS ∩ ranged − DELIBERATELY_FLIPPING` would be shorter
 * and would make the subset invariant true by construction — which is
 * exactly the problem: characterCompleteness.test.ts asserts that
 * invariant, and a derived set turns that assertion into a tautology that
 * can never fail. Two explicit sets plus a test that checks their real
 * relationship catches "a new ranged prop character was added and nobody
 * decided which bucket it belongs in"; a derived set would silently pick a
 * default instead.
 */
export const RANGED_NO_FLIP = new Set<string>(["witch", "longbo"]);

/**
 * The named difference between the two policies above: characters that
 * hold an asymmetric prop (so SpriteLab never mirrors them) but DO mirror
 * in real battle.
 *
 * This set exists to make that difference explicit. It was previously
 * invisible — two hand-typed sets of different sizes in two files, with the
 * reason living only in prose — which is the exact failure mode this whole
 * round of work is removing.
 *
 * OPEN DECISION, not a settled design: whether lena/grayet should flip is
 * a developer call that has not been made. If the answer is "they should not flip", move them into
 * RANGED_NO_FLIP and delete them from here; if it is "flipping is fine",
 * this set stays and gains a note saying the question is closed.
 */
export const DELIBERATELY_FLIPPING = new Set<string>(["lena", "grayet", "hanca"]);

/** Ranged ids that hold an asymmetric prop — the population the two
 *  policies above have to partition between them. Derived, so the test can
 *  check that every such character has actually been decided about. */
export const rangedPropCharacters = (): string[] =>
  [...PROP_ASYMMETRIC_IDS].filter((id) => ATTACK_KIND_BY_ID[id] === "ranged");
