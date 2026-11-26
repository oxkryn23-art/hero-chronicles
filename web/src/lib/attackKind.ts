import { ELEMENTAL_VARIANTS, variantBaseOf } from "../../../src/game/variants";

export type AttackKind = "melee" | "ranged";

// The CANONICAL melee/ranged fact per character id. Was two independently
// hand-typed copies — Battle.svelte's own `ATTACK_KIND_BY_ID` and
// SpriteLab.svelte's own `AUTOPLAY_ATTACK_KIND` — moved here (2026-08-28,
// character-onboarding revision, Phase 2) for two reasons: (1) it has the
// exact same drift risk ELEMENT_GLOW had (two files, one fact, only a code
// comment asking a future editor to remember to update both — this already
// almost happened: `knight` was missing from BOTH copies until this same
// pass added it), and (2) a Svelte component's own instance-scoped `const`
// cannot be imported by a test file — moving the data here is what makes
// `characterCompleteness.test.ts` able to check it at all.
//
// Both files still decide differently HOW a character with a given kind
// actually behaves (Battle.svelte's real approach/projectile system vs.
// SpriteLab's own interactive-attack/autoplay preview) — only the melee/
// ranged FACT itself is now shared.
//
// "melee" walks up to an anchor beside the target, strikes, walks back.
// "ranged" fires from its own spot — plan/startApproach still run, but the
// attacker's stop point is set equal to its own start, so it never leaves
// its slot; the only motion is a small recoil kick on release.
export const ATTACK_KIND_BY_ID: Record<string, AttackKind> = {
  gargoyle: "melee",
  zombie: "melee",
  skeleton: "melee",
  deathknight: "melee",
  memfis: "melee",
  // Dagerna is a dagger rogue — a close-combat striker, not a caster. Her
  // spell1/2/3 (all from the same mixamo.com.003 lunge take) are forward
  // strikes, not a stationary cast — walks up like the melee set above.
  dagerna: "melee",
  flena: "ranged",
  // Witch is `role: "mage"` in src/game/config.ts, so firing from the spot
  // is correct for her (checked, not assumed).
  witch: "ranged",
  // Banshee is a mage like the witch (role "mage", config.ts): she casts from
  // her spot, and none of her three takes walks up to anyone.
  banshee: "ranged",
  // Bone Golem (2026-10-08) is a tank who hits with his fists: all three of
  // his takes are blows delivered up close (spell2's roar is cast where he
  // stands like every buff), so he walks up like the gargoyle.
  bonegolem: "melee",
  // The lich (2026-10-09) is a caster (role "mage", config.ts): his bolt and
  // his nova are thrown from where he stands, and his raising is cast there.
  lich: "ranged",
  // Aqua (`knight`) had a `ranged` entry here until 2026-09-08. It was kept
  // after her HeroTemplate was retired so she stayed previewable in Sprite
  // Lab; the developer has now decided she is not part of the roster, so the
  // entry went with her sheets to web/_legacy_prerepack/sprites/knight/.
  // Nothing was deleted — restoring her means a template, the sheets and one
  // line here saying `ranged` (her kit is 100% cast-type, which is why).
  // Lena is a cleric — she stands and casts, never walks to the target.
  lena: "ranged",
  // Ryass casts at his own body (all six takes are in-place, corr_cm 0) —
  // stands and casts like witch/lena.
  ryass: "ranged",
  // Grayet casts at her own body (idle/spell1/spell2/spell3's own render
  // corr_cm ~0 — no meaningful root motion in the takes that matter for
  // casting; hit/dead do travel a little, same as every other character's
  // reaction/death takes) — stands and casts like witch/lena/ryass.
  grayet: "ranged",
  // Batch added 2026-09-06. Grave Digger swings a shovel, Mesna an axe and
  // Mohan a thin blade — all three walk up. Mesna is MELEE deliberately: his
  // spell1 shows the axe detached and in front of him, which reads as a
  // throw, but it is part of the swing — he has no ranged animation at all,
  // and a generic bolt VFX where an axe should be would look worse than the
  // walk-up his takes already read as (the developer's own call).
  gravedigger: "melee",
  mesna: "melee",
  mohan: "melee",
  // Feekin is a bare-fisted brawler — nothing to shoot with, so he walks up.
  feekin: "melee",
  // Longbo has an actual bow and Hanca an ornate flintlock — both fire from
  // their own spot. Only Longbo gets the arrow texture (see
  // PROJECTILE_ARROW_IDS below); a flintlock ball has no asset, so Hanca
  // falls through to the generic bolt.
  longbo: "ranged",
  hanca: "ranged",
};

/**
 * ELEMENTAL VARIANTS inherit their base's attack kind, and cannot differ.
 *
 * Melee-vs-ranged is not a design choice for a variant — it is a property of
 * the ART, and a variant plays its base's sheets (heroAnims.ts `sheetsFrom`).
 * A "ranged" variant of a melee base would fire from its slot while playing a
 * take in which it visibly walks up and swings. Derived from the same single
 * declaration everything else about a variant comes from.
 */
for (const v of ELEMENTAL_VARIANTS) {
  const kind = ATTACK_KIND_BY_ID[v.base];
  if (kind) ATTACK_KIND_BY_ID[v.id] = kind;
}

/**
 * Which projectile TEXTURE a ranged attack fires, in the REAL battle
 * (Battle.svelte's own fireProjectile()/BattleSpriteScene.js — NOT
 * SpriteLab's separate, narrower RANGED_PROJECTILE set, which intentionally
 * lags real content: its own dev-tool projectile VFX doesn't exist yet for
 * witch/lena/ryass/grayet, even though they DO get one here).
 *
 * Derived from ATTACK_KIND_BY_ID (2026-08-28 — was a hand-typed table that
 * needed its own manual update every time a ranged character was added):
 * every "ranged" id gets a projectile, "bolt" by default. flena is the
 * one exception — she has an actual bow (an arrow, drawn procedurally in
 * BattleSpriteScene.js) — everyone else ranged is a caster with nothing
 * held to shoot, so they get the existing bolt.png VFX asset instead: the
 * developer's own call: no effect at all looks worse than a caster's swing landing on the target with nothing visibly
 * having left their hands. Adding a new ranged character to
 * ATTACK_KIND_BY_ID above is now enough on its own — it picks up "bolt"
 * here automatically; only a future actual-bow character needs a line
 * added to PROJECTILE_ARROW_IDS.
 */
export const PROJECTILE_ARROW_IDS = new Set<string>(["flena", "longbo"]);
export const PROJECTILE_KIND_BY_ID: Record<string, "arrow" | "bolt"> = Object.fromEntries(
  Object.entries(ATTACK_KIND_BY_ID)
    .filter(([, kind]) => kind === "ranged")
    // a variant shoots its base's bow (round 8: every Longbo and Flena variant got "bolt" - an element core flown on
    // a big arc, its Arrow Rain no rain at all - the developer: "arrows fly in giant arcs")
    .map(([id]) => [id, PROJECTILE_ARROW_IDS.has(variantBaseOf(id) ?? id) ? "arrow" : "bolt"]),
);

/**
 * RANGED FACING (mirror, not yaw) — a ranged caster's swing clip is one fixed
 * pose (arms/staff reaching a specific screen direction), unaware of where
 * the actual target sits. Real yaw-based turning (Sprite Lab's `pickView` +
 * per-angle sheets) exists only for `flena` and is a separate, much
 * bigger feature — the cheap fix is to mirror the
 * sprite horizontally (`setFlipX`) when the target is on the opposite side
 * from where the animation naturally reaches.
 *
 * `RANGED_NO_FLIP` — which ranged casters are exempt from that mirror —
 * MOVED to ./characterFacing.ts (2026-09-03). It is a POLICY over a FACT
 * (`PROP_ASYMMETRIC_IDS`: does this character hold an asymmetric prop), and
 * Sprite Lab applies a DIFFERENT policy over the same fact. Keeping the two
 * policies and the fact in one file is what makes the difference between
 * them visible; it used to be two hand-typed sets of different sizes in two
 * components, with the relationship living only in prose.
 *
 * `flena` is excluded from mirroring unconditionally, not via any set —
 * she is `isDirectional` (heroAnims.ts), meaning she already has real
 * per-angle renders; mirroring one of those on top would show an
 * anatomically wrong combination (see Battle.svelte's own call site).
 */
