/**
 * ELEMENTAL VARIANTS — one declaration, seven registries.
 *
 * A variant is a real, separately-summonable character that plays another
 * character's animations: its own id, name, element, rarity and skill ids, and
 * no art of its own (`HeroSheets.sheetsFrom`, web/src/lib/heroAnims.ts).
 *
 * WHY THIS FILE EXISTS. Nightveil, the first one, was written by hand into
 * seven places: the engine fixture, the HEROES registry, SUMMONABLE, the sheet
 * table, the attack-kind table, the art alias and the Sprite Lab catalog. That
 * is fine for one and unmaintainable at the scale the designer wants — the
 * roster has 12 summonable heroes and the game has EIGHT elements, so filling
 * even part of that grid by hand means the same character described seven
 * times over, with seven chances for one of them to disagree.
 *
 * So a variant is declared ONCE, here, and every registry derives from it.
 * Adding one is a row: a base, an element, a name.
 *
 * WHAT A VARIANT MAY AND MAY NOT CHANGE.
 *   - element, rarity, name, and per-skill names/numbers: yes.
 *   - the SHAPE of the kit: no. It plays the base's animations, so its skills
 *     keep the base's targets, cooldowns, hit counts and effects unless a row
 *     deliberately overrides a value. A variant whose spell3 became an attack
 *     would play a pose in which it is plainly not attacking anyone — the trap
 *     FEEKIN's own fixture comment describes.
 *   - geometry: nothing. Every frame number belongs to the base's sheets.
 *
 * SKILL NAMES DEFAULT TO THE BASE'S, which is the genre norm and keeps the
 * content cost of a variant at one name rather than four. Override them per
 * row when the flavour is worth it (Nightveil does).
 *
 * SKILL IDS NEVER DEFAULT. They are rewritten to the variant's own id, because
 * a skill id is what save files, replay logs and `spellunlock` reference — two
 * characters sharing one would make a replay ambiguous about who acted.
 */

import type { Element, HeroConfig, Skill } from "../types/entities";
import type { HeroClass, Rarity } from "./types";

/** A per-skill override, positional: index 0 is spell1, and so on. */
export interface VariantSkillOverride {
  /** Display name. Defaults to the base skill's own. */
  name?: string;
  /** Numbers a variant is allowed to retune without changing what plays. */
  damageMultiplier?: number;
  healMultiplier?: number;
}

export interface ElementalVariant {
  /** Registry id, and the sprite key's owner. Lowercase, matches `idOf`. */
  id: string;
  /** Display name. One word — never "Mohan Nightveil"; see the designer's own
   *  rule: do not split the name/id bond, it reaches replays. */
  name: string;
  /** The character whose animations, portrait and geometry this one plays. */
  base: string;
  element: Element;
  rarity: Rarity;
  /** Defaults to the base's class. Set it only to deliberately differ. */
  heroClass?: HeroClass;
  /** Flat stat deltas on top of the base's. A variant that is a pure clone is
   *  legitimate; a small trade gives the two a reason to be played apart. */
  statDelta?: Partial<Record<keyof HeroConfig["stats"], number>>;
  /** Positional per-skill overrides — index 0 is spell1. */
  skills?: (VariantSkillOverride | undefined)[];
  /**
   * How much element an UNSATURATED pixel takes, overriding the global
   * `RECOLOR_FLOOR`. Per character because the global is a constant applied to
   * a varying input: measured on the shipped sheets, the original figures carry
   * very different amounts of colour to begin with — grayet 9.9 mean chroma,
   * mohan 7.7, flena 6.5, longbo 4.1 — so one floor lands them in different
   * places. At the shared 0.25, longbo reached chroma 13.1 where mohan reached
   * 24.7 and read as a colouring-book version of himself.
   *
   * Raising it costs material identity: it is what makes a figure converge on
   * one colour. Measured on longbo, "how much colour difference survives inside
   * a luminance band" against the original: 246% at 0.25, 130% at 0.55, 83% at
   * 0.70, 55% at 0.85 — and a fully flat repaint measures 60%. Past ~0.70 the
   * figure stops being materials and starts being a colour.
   */
  floor?: number;
  /**
   * Which palette out of `ELEMENT_RAMPS` to use, when the element's default is
   * not saturated enough for this character. A NAME, never hex on the row: the
   * colours stay in one table, or in a year the same fire red is defined in
   * three places and two of them are wrong.
   */
  ramp?: string;
  /**
   * The slice of the LIGHTNESS axis the ramp is stretched over, [lo, hi].
   *
   * For a character whose art never reaches one end of that axis. A ramp can
   * only spread a figure along its own length, and one that stands on a
   * quarter of it comes out a single shade — hanca is the measured case, black
   * leather in dim light with 0.2% of her pixels in the ramp's top third
   * against longbo's 11.6%. Absent for everyone else, which means (0, 1) and
   * changes nothing.
   *
   * DECLARED, never derived: an automatic auto-level would restyle a character
   * the day their sheets are re-rendered a shade darker.
   */
  window?: [number, number];
  /**
   * The SATURATION window, [lo, hi], overriding the global `RECOLOR_SAT_LO`
   * and `RECOLOR_SAT_HI`.
   *
   * How much of the element a pixel takes is its own saturation, ramped from
   * `lo` to `hi` — and a pixel at or above `hi` is REPLACED by the ramp, which
   * is a function of luminance alone. Its own hue cannot survive that, and the
   * `floor` cannot bring it back: the floor is a LOWER bound, and such a pixel
   * is already at the top.
   *
   * WHICH IS WHY THIS EXISTS, and it is not hypothetical. 91.8% of lena's hair
   * (back view) sits above the shared `hi` of 0.30, mean weight 0.994, and
   * comes out one flat colour — measured on the shipped sheets. Widening the
   * window to 0.45 takes that to 0.4% and her shading comes back; it also
   * costs colour (mean chroma 75.5 -> 59.0 on fire), which is the trade, and
   * the reason this is per character rather than a new global.
   *
   * Absent means (RECOLOR_SAT_LO, RECOLOR_SAT_HI) and changes nothing.
   */
  sat?: [number, number];
  /**
   * How far this row's DARKEST ramp stop moves toward the second one, 0..1.
   *
   * For a character whose own art is near-black exactly where the palette is.
   * Measured on dagerna: her hair and leather live at L* 1-10, the window maps
   * that onto the very bottom of the ramp, and 8.3% of her fire variant's
   * recoloured pixels come out below L* 15 — patches as dark as the black she
   * started from. 11.4% on water. Every element she has lands there, because
   * the cause is her art, not one palette.
   *
   * A ROW'S FIELD, NOT A NEW PALETTE, and that is the point. `ELEMENT_RAMPS`
   * is shared — longbo, flena, mohan and the rest draw the same four hexes —
   * so lifting `fire-hot` to fix her would repaint them. This moves her copy
   * and leaves the table alone.
   *
   * Mixed in LINEAR light and rounded through an sRGB byte, which is what
   * `liftStop0` does and why; the lifted stop stays a colour somebody could
   * read off and paste.
   *
   * Absent means no lift, which is every row written before this existed.
   */
  lift?: number;
  /**
   * How much of the element the parts this row has NOT reached take, 0..1.
   *
   * `floor` colours the painted lines; this colours the cloth between them.
   * Absent is 0 - the step gate as it was, an unreached part keeping its own
   * colour outright.
   */
  floorBase?: number;
  /**
   * The lightness window the PAINTED steps are drawn through, when it differs
   * from the character's own `window`.
   *
   * A line drawn through the whole lightness range keeps the material's own
   * shading inside it, which reads as the colour being see-through. Narrowing
   * this pulls the lines into the palette's middle stops; a very narrow one
   * puts them all on one stop, which is a flat line. Absent is (0, 1), the
   * identity - the lines go through `window` like everything else.
   */
  windowLine?: [number, number];
  /**
   * HOW MUCH of the costume takes the element, as a step: 1 hair, 2 +eyes,
   * 3 +beard, 4 +ornaments, 5 +trims, 6 +the rest of the clothing.
   *
   * A variant recolours every part whose painted step is <= this one. Absent
   * means 6 — the whole costume, which is what every variant written before
   * the steps existed already looked like, so leaving it off changes nothing.
   *
   * The steps come off the mask's GREEN channel, painted per character (see
   * tools/blender/README.md). A character with no step paint has every
   * part at 6, so a low `level` on them recolours nothing: that is a missing
   * paint pass, not a shader bug.
   */
  level?: number;
  /**
   * Why this variant exists but must not be obtainable yet, in a few words.
   *
   * A blocked variant is a FULL character — template, sheets, stats, skills,
   * every completeness check — and simply is not in `SUMMONABLE`, so no scroll
   * can return it. That is deliberately not the same as deleting the row: the
   * work stays done, the reason travels with it, and unblocking is deleting
   * one field rather than reconstructing a character.
   *
   * A string rather than a boolean, because in a month the useful fact is not
   * that something was hidden but WHY.
   */
  blocked?: string;
}

/**
 * Every elemental variant in the game.
 *
 * ONE ROW TODAY, on purpose. The designer's call after seeing the mechanism:
 * make just one (Nightveil), see how it looks in the game, and then decide how
 * many there should be and for which characters. The machinery below is
 * what makes that decision cheap rather than a week of typing.
 */
export const ELEMENTAL_VARIANTS: ElementalVariant[] = [
  {
    id: "nightveil",
    name: "Dohan",
    base: "mohan",
    element: "dark",
    rarity: "mythical",
    // LEVEL 5, 2026-09-23, once his step mask shipped. At 6 the whole costume
    // took the element AND so did the whole sword; at 5 his hair, his trims
    // and only the ORNAMENT on the sword do, and the blade keeps its own
    // metal. It is the only level that turns the sword on at all: steps 2 to 4
    // add a few hundred pixels of outline along the robe's seams and nothing
    // else, so 2, 3 and 4 are indistinguishable from each other in a fight.
    //
    // MOHAN IS NOT IN BASE_RAMPS, unlike hanca and longbo, so there is no base
    // to keep in step with - his own art is never recoloured and "the family"
    // is this row and `emberhan`.
    level: 5,
    // FLOOR 0.40, AND HE GOES THE OTHER WAY FROM DAGERNA. She was near-grey, so
    // a higher floor bought her colour AND material identity at once. He is
    // pale cream and already colourful, and the two trade against each other:
    // measured at level 5 on the back view, fire runs identity 668% / chroma
    // 43.2 at the shared 0.25, 620% / 46.0 at 0.40, then HALVES to 284% / 52.3
    // at 0.55 and 279% / 62.0 at 0.70; water 428/19.5, 325/21.5, 204/25.8,
    // 205/32.3. The knee is between 0.40 and 0.55, and at battle size that is
    // where his fur stops being drawn hair and becomes one orange cone. 0.25 to
    // 0.40 costs little identity and buys 2.6 chroma; the next step costs half.
    //
    // NO WINDOW, although tools/repack_sheets.py measures [0.15, 0.82] for him
    // and prints it on every repack. That number comes from where his art SITS
    // (p2..p98 of his lightness), not from what comes out, and on him it loses
    // on all three counts: fire 520% -> 478% identity, 46.0 -> 42.6 chroma and
    // 0.1% -> 2.2% of pixels under L* 15; water 325 -> 288, 21.5 -> 17.1,
    // 0.4% -> 2.9%. Hanca's window helped because she is dark all over and
    // never reached the top of the ramp; he reaches it, so narrowing only
    // clips his ends.
    //
    // NO LIFT. `lift` exists for a costume whose shadows crush into one mass,
    // and his do not: measured across all eight elements at level 5 and floor
    // 0.40, the darkest is EARTH at 1.8% of the front under L* 15, against the
    // ~5% where lift starts being worth it. Applying it moves identity and
    // chroma by tenths.
    floor: 0.40,
    // THE `-hot` PALETTE, like every other family on the roster. She shipped on
    // the plain `dark` ramp only because she predates the `-hot` twins; every
    // set decided since (dagerna's eight, hanca's eight, longbo's eight) takes
    // the hotter palette wherever ELEMENT_RAMPS has one, and the two elements
    // with no twin - lightning and light - are the only ones that do not.
    ramp: "dark-hot",
    // Dark is the roster's debuff element and ACC is what lands a debuff, so
    // she trades 6 points of crit rate for it. Like every number in the
    // fixtures this is a placeholder for the designer to retune; the point is
    // that the two are not the same hero in a different colour.
    statDelta: { critRate: -6, acc: 8 },
    skills: [
      { name: "Shadowthread" },
      { name: "Waning Moon" },
      { name: "Umbral Eclipse" }, // placeholder name: mohan's spell3 is the AoE eclipse now, no veil
    ] },

  // --- FIRE, the first full element across the playable roster --------------
  //
  // NINE, not eleven, WHEN THIS WAS WRITTEN: `hanca` and `feekin` are already
  // fire, and while a base was obtainable it WAS its own element's variant, so
  // a fire row for them would have been the same character under a second
  // name. That stopped being true when the designer decided the base models
  // will not be live — a character nobody can summon cannot stand in for its
  // own element, so hanca and feekin need a fire row like everyone else. The
  // nine below are still nine because nobody has written those two yet, not
  // because they are refused.
  //
  // SIX OF THE NINE WERE BLOCKED until their painted skin masks shipped. What
  // decided it was not how much a character recolours but whether the
  // recoloured face CONTRASTS with what surrounds it, which is why the three
  // that passed maskless were not the three with the lowest numbers: Emberflen
  // is turned away, Embrayet's face stays pale while his hair and robe carry the
  // element, and Emberhan's face was never readable to begin with. Emberbo had a
  // middling weight and looked worst of all, because his face went red while his
  // coat stayed grey.
  //
  // As of 2026-09-15 NONE is blocked. Each row that was unblocked says below
  // what its mask covers and how its floor was picked.
  //
  // Names come from the agreed element stem ("Ember") fused onto the base's
  // own name. Four were adjusted by hand where the mechanical form read
  // wrongly — noted on each. Skills are inherited unchanged, ids and all;
  // only the element, the name and the skill IDs differ from the base.
  // flena's fire row lived here until 2026-09-25; it is `emberflen` under the
  // name Fireflen now and sits with her other seven at the end of this file.
  // "Emberlena" would read as Ember + LENA, who is a different character.
  // memfis's fire row lived here until 2026-09-23; it is `embermis` under the
  // name Firem now and sits with the other seven at the end of this file.
  // Unblocked once longbo's painted skin mask reached the shader. IDLE ONLY:
  // the other five animations come from a .blend that is not painted, so a
  // swing still recolours his face. The designer asked to see it in a fight
  // with that known.
  // The roster's least colourful original (mean chroma 4.1 against mohan's
  // 7.7), so the shared floor left him barely tinted. Measured pick: 0.70 with
  // the hotter fire palette reaches chroma 35.6 while keeping 95% of the
  // material identity — the highest colour of everything measured that still
  // sits above a flat repaint.
  { id: "emberbo", name: "Emberbo", base: "longbo", element: "fire", rarity: "common",
    floor: 0.80, ramp: "fire-hot", level: 1, lift: 0.55, floorBase: 0.20 },
  // --- LONGBO'S FULL SET ------------------------------------------------
  //
  // ONE LOOK ACROSS ALL EIGHT since 2026-09-23: floor 0.70, level 5, lift 0.35.
  // `level` came from his props (below); `lift` from the same measurement that
  // gave hanca hers - his dark row put 13.9% of its recoloured pixels below
  // L* 15 front and 20.0% back, the worst number on the roster, and the lift
  // halves it. It is on all eight rather than the six that needed it so the
  // set reads as one decision; on the two that did not it costs nothing.
  //
  // `aurelbo` dropped `light-steel` for the shipped `light` on the designer's
  // call after seeing both. light-steel was built for him because the shipped
  // light takes him up 27 L* and leaves 26% of his material differences - it
  // is still in ELEMENT_RAMPS and now has no row.
  // He is the only character with a painted mask on all six animations, so he
  // is the only one where a whole element set can be judged rather than
  // guessed. Every row carries floor 0.70 for the same reason Emberbo does —
  // his original is the least colourful on the roster (mean chroma 4.1) and
  // the shared 0.25 leaves him barely tinted — and a `-hot` palette wherever
  // the element's shipped one could not carry that floor. `lightning` and
  // `light` needed no override: both were rewritten outright, see
  // ELEMENT_RAMPS.
  //
  // EIGHT, and `frostbo` is the reason that sentence had to be rewritten. It
  // read "SEVEN, not eight: longbo's OWN element is ice, so an ice variant of
  // him would be him", which was true when it was written and stopped being
  // true when the ice row was added and blocked. The rule it described is real
  // and still enforced - tests/game/variants.test.ts refuses an own-element
  // variant of a base that opts into BASE_RAMPS - and longbo left that table
  // on 2026-09-24, so `frostbo` is no longer that case.
  //
  // ALL EIGHT ARE BLOCKED, and the line that used to sit here said the
  // opposite: "None is blocked. The mask is what the blocks were waiting for."
  // That was true of the MASK - it was what the rows were waiting on - and it
  // was never true of the summon pool. `config.ts` builds SUMMONABLE out of
  // the bases plus every variant WITHOUT `blocked`, so a live row stands in the
  // pool beside the base it is a recolour of, which is exactly what the shared
  // reason is about. feekin, hanca, lena, memfis, ryass and grayet all block
  // their full eight; longbo and mohan were the two that did not, for no reason
  // anybody wrote down. dagerna keeps `embergern` live on purpose and
  // tests/game/variants.test.ts:340 says why: she is WIND and that row is fire,
  // so it is a different character beside her rather than a second copy of her.
  //
  // Skill NAMES are the base's on all seven, deliberately: the ids are
  // rewritten per variant (buildVariantConfig), which is what replays need,
  // but naming eight sets of skills is writing, not wiring.
  { id: "tidebo", name: "Tidebo", base: "longbo", element: "water", rarity: "common",
    floor: 0.80, ramp: "water-hot", level: 1, lift: 0.55, floorBase: 0.20 },
  { id: "galebo", name: "Galebo", base: "longbo", element: "wind", rarity: "common",
    floor: 0.80, ramp: "wind-hot", level: 1, lift: 0.55, floorBase: 0.20 },
  { id: "terrabo", name: "Terrabo", base: "longbo", element: "earth", rarity: "common",
    floor: 0.80, ramp: "earth-hot", level: 1, lift: 0.55, floorBase: 0.20 },
  { id: "voltbo", name: "Voltbo", base: "longbo", element: "lightning", rarity: "common",
    floor: 0.80, level: 1, lift: 0.55, floorBase: 0.20 },
  // The shipped `light` ramp bleached him: +27 L* and 26% of his material
  // differences left, the weakest of the set. `light-steel` is the same idea
  // with the whites pulled down — +9 L*, and the drawing survives.
  { id: "aurelbo", name: "Aurelbo", base: "longbo", element: "light", rarity: "common",
    floor: 0.80, level: 1, lift: 0.55, floorBase: 0.20 },
  { id: "umbrabo", name: "Umbrabo", base: "longbo", element: "dark", rarity: "common",
    floor: 0.80, ramp: "dark-hot", level: 1, lift: 0.55, floorBase: 0.20 },
  // ICE, LONGBO'S OWN ELEMENT, completing his eight (2026-09-23). Legal since
  // 85a1a22: a variant may share its base's element, and the rule that replaced
  // "never your base's element" is one variant per (base, element).
  //
  // THE ONLY ONE OF HIS EIGHT THAT IS BLOCKED, and for the reason hanca's whole
  // set is: the base is still in SUMMONABLE and IS ice, so an obtainable row
  // here would put two ice hunters in the pool drawn from one set of sheets.
  // The other seven are different elements from longbo and read as different
  // characters beside him, which is why they stay in.
  //
  // `ice-hot` was built and measured for longbo before his own element turned
  // out to BE ice (see ELEMENT_RAMPS) - chroma 31.0 at 71% material identity
  // against the shipped ice's 20.0 at 43%. It finally has a row.
  //
  // THE NAME IS THE DESIGNER'S, confirmed off the eight-element strip on
  // 2026-09-23. It started as this tool's invention and is recorded as having
  // done so here, because "who chose this" is the fact that stops being
  // recoverable first.
  { id: "frostbo", name: "Frostbo", base: "longbo", element: "ice", rarity: "common",
    floor: 0.80, ramp: "ice-hot", level: 1, lift: 0.55, floorBase: 0.20,
    blocked: "longbo IS ice, so an obtainable ice row would be a second ice hunter off one set of sheets - the same reason the other ten own-element rows carry. `ice-hot` was built and measured for him BEFORE his own element turned out to be ice, which is why this row exists at all and why it is the one that cannot ship" },

  // ryass's fire row lived here until 2026-09-23; it is `emryass` under the
  // name Firys now and sits with his other seven at the end of this file.
  // "Emberyass" does not fuse; eliding to "Em-" does.
  // Unblocked 2026-09-15 once dagerna's painted mask reached all twelve sheets:
  // face, hands, upper arms, cleavage, midriff and the bare hip keep their own
  // colour; the "thighs" the block named are dark stockings, which take the
  // element with the rest of her leather. The dagger is protected by name.
  // FLOOR 0.70, AND IT USED TO BE 0.40. Both of the earlier decisions are
  // still worth reading, because the reason they reversed is not that anyone
  // changed their mind.
  //
  // WHAT THEY SAID. With the skin out she is as grey as longbo (mean chroma
  // 3.4-3.9), and the longbo rule points at fire-hot 0.70 (chroma 54.2,
  // 114-124% material identity). Looked at, 0.70 "pulled her into one red and
  // her gold and bronze trim disappeared into the leather", so 0.40 was
  // picked. Re-measured on 2026-09-23 the numbers favoured 0.70 again -
  // chroma 39.0/45.2 -> 54.4/60.9, the share of recoloured pixels below L* 15
  // falling 12.1/8.9% -> 8.0/5.2% - and it was left at 0.40 anyway, on the
  // argument that chroma measures how much colour there is and not whether two
  // materials still read apart.
  //
  // WHY THAT REVERSED, AND IT IS NOT A CHANGE OF TASTE. Both of those looks
  // were taken in Sprite Lab, and Sprite Lab was linearising the sheet twice
  // and sRGB-encoding it twice from 2026-09-17 until ed6fad4 on 2026-09-23.
  // Measured on hanca at the size the Lab draws her, that cost the recoloured
  // pixels half their tonal spread (L* std 9.48 against the battle's 19.72),
  // 7 units of chroma and 40% of their distinct colours. A figure shown that
  // flat and that dark is exactly a figure whose trim has "disappeared into
  // the leather" - the flood that was seen at 0.70 was the bug, on top of the
  // floor, and the eye was reading it correctly.
  //
  // MEASURED AGAIN AFTER THE FIX, through the offscreen probe (which was
  // correct all along) and at BATTLE SIZE, which is the other half of why this
  // was misjudged - 32x106 px, not 327x376. Back view, 0.40 -> 0.70: fire
  // identity 940% -> 1249% and chroma 26.8 -> 35.5, water 746% -> 971% and
  // 18.8 -> 24.9. Identity is the metric the old note was reaching for - how
  // much a*b* spread survives inside a luminance band, which IS "do two
  // materials still read apart" - and it goes UP, not down. In a fight at 0.40
  // she reads as a dark figure with coloured trim; at 0.70 she reads as the
  // element.
  //
  // So: do not put this back to 0.40 on the strength of the two notes above.
  // They describe a picture the Lab is no longer capable of drawing.
  //
  // FLOOR 1.00 SINCE 2026-09-28, ALL EIGHT - THE 0.70 ABOVE IS SUPERSEDED.
  // Found on her head avatar, where she read a different hue from everyone
  // else. Her hair is near-grey (median saturation 0.22), so on 55% of it the
  // recolour weight IS the floor: at 0.70 a third of her own grey-brown stayed
  // mixed in, and her hair chroma sat 8-18 below memfis's on the same `-hot`
  // palettes (fire 66 against 80, water 42 against 60). At 1.00 the mean
  // |dC| to memfis over the eight elements goes 10.6 -> 1.6. It is the same
  // move grayet's near-grey hair got, and the same DIRECTION the 2026-09-23
  // measurement pointed: in battle, idle frame 0 through material_identity,
  // fire front identity 1178% -> 1528% and chroma 29.8 -> 37.7, back 1214% ->
  // 1542% and 34.7 -> 43.7, with the share under L* 15 unchanged.
  { id: "embergern", name: "Dagfira", base: "dagerna", element: "fire", rarity: "epic",
    floor: 1.00, ramp: "fire-hot", window: [0.05, 0.60], level: 5, lift: 0.35},
  // DAGERNA'S OTHER SEVEN, 2026-09-21. The id stays `embergern` above because
  // an id is the sprite key and reaches replays; only the NAME moved, to sit
  // with the seven below.
  //
  // ONE SETTING FOR SIX, AND LIGHTNING AND LIGHT APART. Picked off a rendered
  // strip of all eight elements rather than from a number: the `-hot` palette
  // where one exists, window [0.05, 0.60] (was [0.03, 0.54], see THE WINDOW
  // WIDENED below), level 5 and lift 0.35. The floor moved 0.40 -> 0.70 on all
  // eight on 2026-09-23 and 0.70 -> 1.00 on 2026-09-28, for the reasons written
  // above her fire row. Lightning and light split off on 2026-09-28 - see
  // LIGHTNING AND LIGHT below.
  //
  // THE WINDOW STAYS WIDE, AND HANCA'S DOES NOT - checked 2026-09-23 when
  // hanca's went from 0.05..0.45 to 0.15..0.35 to bring her hair's gradient
  // out. The same move does almost nothing here, for two measured reasons.
  //
  // FIRST, THE ART. Hanca's hair carries a monotonic root-to-tip luminance
  // gradient in both views, which is what a narrow window amplifies. Dagerna's
  // does not: from the FRONT her hair runs L* 23.8, 28.7, 20.7, 17.0, 17.4
  // root to tip - it rises before it falls, so there is no single direction to
  // stretch. (From the back it is monotonic, 32.9 -> 19.8, and that is the
  // view where a narrower window does help a little.)
  //
  // SECOND, THE FIGURE. Her hair sits at L* 3.1..39.5 but the figure reaches
  // L* 73 at the front, so a window tight enough for the hair throws a third
  // of her away. Measured: 0.18..0.38 buys +3 dE root-to-tip at the front and
  // clips 28.9% of her onto stop0 and 19.8% onto stop3. Hanca's own move
  // bought +17 dE for 30%/14%, because she is dark ALL OVER (L* 3..44) and
  // never had this conflict.
  //
  // THE WINDOW WAS MEASURED, [0.03, 0.54]. tools/repack_sheets.py reports her
  // own lightness spread on every repack - L* p2 0.03, p50 0.24, p98 0.54 over
  // 155587 recolourable pixels - so the default (0, 1) spends most of the ramp
  // on tones her art never reaches.
  //
  // THE WINDOW WIDENED, 2026-09-28, to [0.05, 0.60] - the designer's pick, the
  // same window hanca's eight carry. Seen on her head avatar: fire read as a
  // yellow cap over the top of the hairdo. Measured there, it is neither shine
  // nor texture - under 2% of her hair passes L 200 in the render, and her
  // albedo never does - it is the ramp: everything past L* 54 lands on the
  // hottest stop, and 55% of the top of the hair sat in the ramp's yellow third,
  // 32% clamped at its very end. Her avatar light came down first (courtyard
  // 0.5, flat 0.8: 47% / 22%); this window takes it to 40% / 13%, and the
  // installed avatar - courtyard 0.35 over a re-painted mask - to 35% / 8.5%
  // with the face still at L 134. It is a ROW
  // field, so it moves her battle sprites with it, all eight.
  //
  // LEVEL 5 IS THE POINT OF THE STEP MASK, and it changes what these look like
  // in a battle: at 6 the whole costume took the element, at 5 only her hair
  // and her trims do and the leather keeps its own colour. Her step paint holds
  // exactly two parts that survive at battle size - step 1 hair and step 5
  // trims; steps 2 and 4 are painted on 13 and 54 vertices and are invisible
  // (tools/blender/configs/dagerna.json has the numbers). Measured against the raw
  // base, level 5 + window trades chroma for material identity: fire 25.0 at
  // 922% against the shipped level 6's 38.0 at 420% (back view).
  //
  // LIGHTNING TAKES NO `ramp`. There is no `lightning-hot` at all, and
  // naming `lightning` explicitly renders byte-identically to leaving `ramp`
  // off - checked on the strip, max |dRGBA| = 0 on both views - so the field
  // would be noise. `light` has no `-hot` either; `light-steel` and `light`
  // were rendered beside each other on 2026-09-21 and both came out an order
  // of magnitude weaker than any other element on her (chroma 2.5-4.2 against
  // 10.8-25.0), so the shipped `light` stood until 2026-09-28.
  //
  // LIGHTNING AND LIGHT, 2026-09-28: no lift, window [0.05, 0.75], and light on
  // `light-steel`. Measured on her head avatar against memfis, who wears the
  // same two palettes: the window at 0.60 put her hair at the white end of
  // both (L* 83-84 at floor 1.00), and 0.75 brings it back to his (lightning
  // L* 77 C* 72 against 76/72). `lift` raises stop 0 for DARK art; these two
  // palettes are pale already, and memfis and lena carry none on these rows.
  // `light-steel` is the palette built for "a character the shipped `light`
  // bleaches": on the avatar her hair keeps its drawing (L* 48) instead of
  // going white (L* 77).
  // LIGHT IS WEAKER IN BATTLE, AND THAT IS APPROVED. On the sprites the trims
  // carry the variant, and on steel they sit much closer to her leather:
  // idle frame 0, trim contrast against the surrounding leather +41 -> +20 L*
  // front and +44 -> +21 back against the window-0.60 rows, and +44 -> +19 /
  // +47 -> +21 against the rows that shipped before (window 0.54), the trims
  // going from cream to steel-grey. The designer looked at it and chose it
  // over the brighter trims, on 2026-09-28.
  { id: "watgrena", name: "Watgrena", base: "dagerna", element: "water", rarity: "epic",
    floor: 1.00, ramp: "water-hot", window: [0.05, 0.60], level: 5, lift: 0.35 },
  { id: "swisgerna", name: "Swisgerna", base: "dagerna", element: "wind", rarity: "epic",
    floor: 1.00, ramp: "wind-hot", window: [0.05, 0.60], level: 5, lift: 0.35,
    blocked: "dagerna IS wind, so an obtainable wind row would be a second wind hunter off one set of sheets - the same reason Bohan, Firekik, Solfis, Sanlyn, Icrys, Wayet, Thuflen and Solsna carry in their own `blocked` strings. Her set keeps `embergern` obtainable instead, because dagerna is WIND and a fire hunter beside a wind one reads as a different character" },
  // Wind is dagerna's OWN element, which a variant may take since 85a1a22 -
  // before that a row could not share its base's element, because an
  // obtainable base WAS that element's variant.
  { id: "grestona", name: "Grestona", base: "dagerna", element: "earth", rarity: "epic",
    floor: 1.00, ramp: "earth-hot", window: [0.05, 0.60], level: 5, lift: 0.35 },
  { id: "icygra", name: "Icygra", base: "dagerna", element: "ice", rarity: "epic",
    floor: 1.00, ramp: "ice-hot", window: [0.05, 0.60], level: 5, lift: 0.35 },
  // First row to use `ice-hot`, which was built and measured for longbo before
  // his own element turned out to BE ice.
  { id: "thungerna", name: "Thungerna", base: "dagerna", element: "lightning", rarity: "epic",
    floor: 1.00, window: [0.05, 0.75], level: 5 },
  // LIGHT HAS TO BE LIGHT, 2026-10-02: window [0.05, 0.75] -> [0.05, 0.26].
  // Her hair is near-black (L* ~19), and at 0.75 it sat on the steel
  // palette's two dark stops: slate grey at L* 30-40 on the avatar, the body
  // and both battle views - read as dark, not light. The palette stays the
  // designer's `light-steel`; the narrower window lifts the hair onto its
  // light stops, L* 60-80, with its shading kept.
  { id: "sugrena", name: "Sugrena", base: "dagerna", element: "light", rarity: "epic",
    floor: 1.00, ramp: "light-steel", window: [0.05, 0.26], level: 5 },
  { id: "dagernessa", name: "Dagernessa", base: "dagerna", element: "dark", rarity: "epic",
    floor: 1.00, ramp: "dark-hot", window: [0.05, 0.60], level: 5, lift: 0.35 },
  // --- GRAYET'S FULL SET --------------------------------------------------
  //
  // ONE LOOK ACROSS ALL EIGHT since 2026-09-24: floor 0.60, level 5, and the
  // `-hot` palette wherever the element has one. The floor and the level came
  // off the whole figure in eight colours, front and back, with his staff
  // taking the element for the first time - it left `mask_protect` for
  // `mask_snap` at a threshold measured on him, 115, the same day.
  //
  // LIFT 0.55 ON THREE, and the three are `--trim`'s answer rather than a
  // taste. It measures the UNLIFTED column with material_identity - the share
  // of recoloured, non-skin pixels below L* 15, worse view of the two - and
  // keeps the lift only above a 5% bar. On the mask that ships now, with his
  // staff live, that is water 5.2%, earth 5.7% and dark 5.4%; fire 4.2%, ice
  // 4.3%, wind 3.7%, lightning 3.6% and light 3.6% are under it.
  //
  // FIVE WAS MEASURED ON THE MASK BEFORE THE STAFF, and it is the kind of
  // number that goes stale without saying so: with the staff still protected
  // the same eight read 5.6/6.9/7.7/5.8/7.3 against 4.9/4.8/4.8, which kept
  // fire and ice as well. Recolouring the staff moved every one of them down
  // about 1.4 points, because the staff is a large surface that is now part of
  // what gets measured.
  //
  // `Embrayet` KEEPS ITS ID and changes its name to Firyet, because the id is
  // what a save file holds and the name is what a player reads. The comment
  // that used to sit here - "Emberyet loses the G that makes it Grayet's" - was
  // about a name nobody uses now; the designer's stem is `-yet`.
  // FLOOR 1.00, 2026-09-28, from 0.60. His hair is white in the texture, not
  // lit white: raw, before any recolour and with no lighting filter at all, 56%
  // of it is over 8-bit luminance 200 and its mean saturation is 0.08. There is
  // almost no hue in it for a ramp to follow, and `floor` is exactly the knob for
  // that - it is the share of the element an UNSATURATED pixel still takes.
  //
  // THE LIGHT WAS CUT FIRST, and it was not enough on its own. His head avatar is
  // rendered with courtyard at strength 0.5 and --flat-light 1.0, which takes the
  // share of his hair over 200 from 79% to 62%, but moves the recoloured hair's
  // chroma by only 0.6 on fire and 2.6 on water at the old floor. At floor 1.00 on
  // that light: fire L* 71 / chroma 71, water L* 78 / chroma 29, against 80/46 and
  // 85/16 before. `sat` and `windowLine` were swept on him too and did nothing
  // useful - `windowLine [0.20, 0.70]` made him paler. Water stays weak whatever
  // is done: `water-hot` finds little to work with on hair this pale.
  { id: "embrayet", name: "Firyet", base: "grayet", element: "fire", rarity: "legendary",
    floor: 1.00, ramp: "fire-hot", level: 5 },
  { id: "wayet", name: "Wayet", base: "grayet", element: "water", rarity: "legendary",
    floor: 1.00, ramp: "water-hot", level: 5, lift: 0.55,
    blocked: "grayet IS water, so an obtainable water row would be a second water mage off one set of sheets - the same reason Bohan, Firekik, Solfis, Sanlyn and Icrys carry in their own `blocked` strings. He is not in BASE_RAMPS, so nothing but this string stops it: the test that refuses an own-element variant only covers a base that opts into being recoloured" },
  //
  // PICKED PER ELEMENT by the designer, 2026-09-30, off three strengths of each
  // (today / soft / softer): fire and water stay as they are, wind takes
  // `wind-softer` with a window of [0, 1.1] - the one row with a window, and no
  // wider: [0, 1.5] was tried on all eight and rejected as flat - and earth,
  // ice, lightning, light and dark take the soft one. Where a row had lift
  // 0.55 the soft pick brings it to 0.35. See THE SOFT SET in elementRamp.ts.
  { id: "wiyet", name: "Wiyet", base: "grayet", element: "wind", rarity: "legendary",
    floor: 1.00, ramp: "wind-softer", window: [0, 1.1], level: 5 },
  { id: "solyet", name: "Solyet", base: "grayet", element: "earth", rarity: "legendary",
    floor: 1.00, ramp: "earth-hot", level: 5, lift: 0.35 },
  { id: "icyet", name: "Icyet", base: "grayet", element: "ice", rarity: "legendary",
    floor: 1.00, ramp: "ice-soft", level: 5 },
  { id: "thuyet", name: "Thuyet", base: "grayet", element: "lightning", rarity: "legendary",
    floor: 1.00, ramp: "lightning-soft", level: 5 },
  { id: "sanyet", name: "Sanyet", base: "grayet", element: "light", rarity: "legendary",
    floor: 1.00, ramp: "light-soft", level: 5 },
  { id: "daryet", name: "Daryet", base: "grayet", element: "dark", rarity: "legendary",
    floor: 1.00, ramp: "dark-soft", level: 5, lift: 0.35 },
  // lena's fire row lived here until 2026-09-23; it is `emberlyn` under the
  // name Firelyn now and sits with her other seven at the end of this file.
  // Lena's mechanical form was "Emberna", which is not a name. "Emberlyn" is
  // the element name the designer already approved and it fits her exactly.
  // Unblocked 2026-09-15 once mesna's painted mask reached all sixteen sheets:
  // face, neck, bare chest, upper arms, knees and bare feet keep their own
  // brown; trousers, bracers, boots, straps and hair take the element, and the
  // weapon is protected by name. With the skin taken out, what is left of him
  // is as grey as longbo (mean chroma 3.4 front / 4.5 back, longbo 3.1 on the
  // same measure), so he takes longbo's setting for longbo's reason. Measured
  // on his idle, fire-hot: floor 0.70 reaches chroma 50.3 / 56.3 with 170% /
  // 178% material identity, 0.85 already sits on a flat repaint (138% against
  // 138% at 1.0 front, 125% against 126% back) - so 0.70 is the highest floor
  // that still keeps materials apart.
  // mesna's fire row lived here until 2026-09-25; it is `embersna` under the
  // name Firesna now and sits with his other seven at the end of this file.
  // Level 5 and floor 0.40 with nightveil, and for the reasons written on her
  // row: level 5 is the only one that reaches the sword's ornament without
  // taking the blade, and 0.40 is the last floor before his fur stops reading
  // as hair. No window and no lift, measured, also on her row.
  { id: "emberhan", name: "Fohan", base: "mohan", element: "fire", rarity: "mythical",
    floor: 0.40, ramp: "fire-hot", level: 5 },

  // --- MOHAN'S OTHER SIX, 2026-09-23 -------------------------------------
  //
  // The same setting his two already carry: level 5, floor 0.40, the `-hot`
  // palette where ELEMENT_RAMPS has one. Lightning and light have no twin and
  // take the shipped default. The reasoning for all three numbers is on
  // Dohan's row above.
  //
  // THE IDS OF THE TWO THAT ALREADY EXISTED DO NOT MATCH THEIR NAMES, and the
  // six below do: `nightveil` and `emberhan` were named before this set was a
  // set, and an id is the sprite key and reaches replays, so they stay. Nobody
  // should read the mismatch as a mistake to tidy up.
  { id: "wohan", name: "Wohan", base: "mohan", element: "water", rarity: "mythical",
    floor: 0.40, ramp: "water-hot", level: 5 },
  { id: "wihan", name: "Wihan", base: "mohan", element: "wind", rarity: "mythical",
    floor: 0.40, ramp: "wind-hot", level: 5 },
  { id: "sohan", name: "Sohan", base: "mohan", element: "earth", rarity: "mythical",
    floor: 0.40, ramp: "earth-hot", level: 5 },
  { id: "cyhan", name: "Cyhan", base: "mohan", element: "ice", rarity: "mythical",
    floor: 0.40, ramp: "ice-hot", level: 5 },
  { id: "thocan", name: "Thocan", base: "mohan", element: "lightning", rarity: "mythical",
    floor: 0.40, level: 5 },
  { id: "bohan", name: "Bohan", base: "mohan", element: "light", rarity: "mythical",
    floor: 0.40, level: 5,
    blocked: "mohan IS light, so an obtainable light row would be a second light hunter off one set of sheets - the same reason fanca and feekfire carry this" },

  // --- HANCA'S EIGHT, 2026-09-22 -----------------------------------------
  //
  // The second base to get a full set, and the first where the SET was decided
  // before any single row: one setting for all eight, picked off a rendered
  // strip rather than from a number - floor 0.70 (hers, from BASE_RAMPS),
  // window [0.05, 0.45], level 5, lift 0.35.
  //
  // LEVEL 5 IS THE WEAPON'S DOING. Her weapon left `mask_protect` for
  // `mask_snap` so its painted ornament could survive the pack, and those two
  // contradict each other - so it stopped being flat-protected. At level 6
  // every one of its 331 front and 318 back pixels takes the element; at 5
  // only the ornament does, 149 and 90. Her base carries `level: 5` for the
  // same reason (BASE_RAMPS, elementRamp.ts).
  //
  // LIFT 0.35 ON ALL EIGHT, including the two that did not need it. Measured
  // over the recoloured pixels: without it dark takes 15.3% of them below
  // L* 15, water 13.6%, earth 10.1%, ice 9.4%, fire 8.9%, wind 5.7% - dagerna
  // needed hers at 8.3%. With it: 7.0, 5.7, 3.4, 3.1, 3.7, 2.5. `lightning`
  // (3.9%) and `light` (1.9%) were already under the threshold and are lifted
  // anyway so the row reads the same eight times; it costs them nothing -
  // lightning's dark share halves to 1.9% and its chroma rises 46.2 -> 48.8,
  // light moves 1.9% -> 1.8% and 6.4 -> 6.5, which is nothing happening.
  //
  // THE PALETTE is the element's `-hot` wherever ELEMENT_RAMPS has one.
  // `lightning` and `light` have none and take their own, the same as
  // dagerna's two. `light-steel` exists and is longbo's, chosen for his
  // whites; it is not a general "light" palette.
  // ALL EIGHT ARE BLOCKED, which is where this set differs from dagerna's.
  // Hers keeps one row obtainable (embergern/Dagfira) because dagerna is WIND:
  // a fire hunter standing beside a wind one reads as a different character.
  // Hanca IS fire, so an obtainable fire row would put two fire hunters in the
  // pool drawn from one set of sheets, told apart by this row's `lift` alone -
  // a few per cent of the recoloured pixels by the measurement above. So fanca
  // waits with the other seven, and the same step releases all eight.
  // THE WINDOW WIDENED, 2026-09-27, from [0.15, 0.35] to [0.05, 0.60]. Her hair
  // is 52128 of the pixels a variant recolours on her head avatar, and the old
  // window clamped almost all of it onto the ramp's top stop: measured on the
  // painted square, mean L* of that hair came out at 69.3 on fire and 75.3 on
  // water, against flena's 44.0/54.9 and mesna's 26.2/30.0 on the same
  // measurement. It read as fluorescent rather than as dyed hair.
  //
  // THE KNOBS WERE SWEPT FIRST, as they should be before anyone reaches for
  // a palette. Seven candidates, each written as a
  // real row and asked through `rampFor`: `floor` moved her hair by 0.1 L* (it
  // never binds - the hair is saturated, so the floor is not what decides it),
  // `sat [0.10, 0.60]` by 3, dropping `lift` by 2. Only the window moved it,
  // and this is the middle of the three that did: [0.05, 0.60] lands at
  // 55.6/57.0, where the wider [0.15, 0.85] goes to 42.5/36.5 and reads dark.
  //
  // WHAT IT DOES NOT FIX, said out loud: chroma goes UP, not down - 68.6 to
  // 80.0 on fire - because walking down a `-hot` ramp walks towards its most
  // saturated stops, which peak at C* 92.5 against the `-deep` set's 46.9.
  // Hanca does not qualify for `-deep` (she fails the line test on all eight
  // elements including the two it is built from, so there is no working curve
  // to build hers on), so the saturation stays an open question and the
  // lightness is what this row fixes.
  { id: "fanca", name: "Fanca", base: "hanca", element: "fire", rarity: "rare",
    floor: 0.70, ramp: "fire-hot", window: [0.05, 0.60], level: 5, lift: 0.35,
    blocked: "hanca IS fire, so an obtainable fire row would put two fire hunters in the pool drawn from one set of sheets, told apart by this row's `lift` alone - a few per cent of the recoloured pixels. The comment above this row has said so since the set was written; it is on the row now, because a reason a tool cannot read is a reason that gets deleted with the generic one" },
  { id: "lica", name: "Lica", base: "hanca", element: "water", rarity: "rare",
    floor: 0.70, ramp: "water-hot", window: [0.05, 0.60], level: 5, lift: 0.35 },
  { id: "wianca", name: "Wianca", base: "hanca", element: "wind", rarity: "rare",
    floor: 0.70, ramp: "wind-hot", window: [0.05, 0.60], level: 5, lift: 0.35 },
  { id: "bianca", name: "Bianca", base: "hanca", element: "earth", rarity: "rare",
    floor: 0.70, ramp: "earth-hot", window: [0.05, 0.60], level: 5, lift: 0.35 },
  { id: "solanca", name: "Solanca", base: "hanca", element: "ice", rarity: "rare",
    floor: 0.70, ramp: "ice-hot", window: [0.05, 0.60], level: 5, lift: 0.35 },
  { id: "thianca", name: "Thianca", base: "hanca", element: "lightning", rarity: "rare",
    floor: 0.70, window: [0.05, 0.60], level: 5, lift: 0.35 },
  { id: "sanca", name: "Sanca", base: "hanca", element: "light", rarity: "rare",
    floor: 0.70, window: [0.05, 0.60], level: 5, lift: 0.35 },
  { id: "denca", name: "Denca", base: "hanca", element: "dark", rarity: "rare",
    floor: 0.70, ramp: "dark-hot", window: [0.05, 0.60], level: 5, lift: 0.35 },

  // --- FEEKIN'S EIGHT, 2026-09-23 ----------------------------------------
  //
  // ONE SETTING FOR ALL EIGHT: floor 0.40, level 5, the `-hot` palette where
  // ELEMENT_RAMPS has one. Lightning and light have no twin and take the
  // shipped default, which is what every other set does.
  //
  // LEVEL 5, not 6, because the designer does not want the whole costume
  // recoloured - at 5 his hair, beard, ornaments and trims take the element
  // and his trousers keep their own colour. His steps 1 to 4 do not survive
  // the packer as parts, but that costs
  // nothing at 5: the gate is `step <= level`, so every painted step is
  // recoloured together and only step 6, the unpainted rest, is held back.
  //
  // FLOOR 0.40. He is near-grey like dagerna, so the floor buys colour AND
  // material separation at once with no trade: measured at level 5 on the back
  // view, fire runs identity 685% / chroma 11.7 at the shared 0.25, 981% /
  // 14.9 at 0.40, 1324% / 18.6 at 0.55, 1669% / 22.4 at 0.70 and 1987% / 25.9
  // at 0.85, and his TRIMS alone go from chroma 19.7 to 63.8 across that
  // range. 0.40 is the designer's pick off the rendered strip; the numbers
  // would let it go further and the picture is his call.
  //
  // LIFT 0.35 ON ALL EIGHT. 17-23% of his recoloured pixels sit under L* 15 at
  // every floor, far over the ~5% where lift starts being worth it, and it is
  // a small consistent gain rather than a fix: measured on all eight, it adds
  // 3-6% material identity and 0.3-0.7 chroma and takes about ONE point off
  // the dark share (fire 22.5% -> 21.7% back, 16.3% -> 14.5% front). His dark
  // pixels are dark in the ART - black trousers - not because the ramp's first
  // stop is, so raising that stop can only do so much. Taken for the gain,
  // with the limit written down.
  //
  // THE NAMES ARE THE DESIGNER'S, 2026-09-23, off the eight-element strip:
  // Firekik, Wakikk, Winfist, Feekth, Solifist, Thunkin, Sankik, Dakik. The
  // IDS ARE NOT THE NAMES and do not follow them: an id is the sprite key and
  // reaches replays, so `feekfire` stays `feekfire` under the name Firekik,
  // exactly as `embergern` stayed when it was renamed Dagfira. Nothing reads a
  // name but a person, which is why renaming moves no pixel - verified.
  //
  // THE LOOK, 2026-09-30: floor 0.85, lift 0.15 and the `-rich` palettes on
  // seven of the eight. His beard and tufts are grey (chroma 7.5), so at floor
  // 0.40 sixty per cent of the grey stayed under the colour, lift 0.35 raised
  // the darks, and the -hot palettes sat high: the designer called it washed
  // and see-through, and named the earth row as the one that was right. Earth
  // is therefore UNCHANGED and the other seven are brought to it - beard L*
  // 28-31 on all of them against earth's 31, where they were 34-62. See THE
  // RICH SET in elementRamp.ts for why not -deep. Sankik takes `light-steel`:
  // the designer's pick over light-deep, and it needs no DEEP_BASES entry.
  { id: "feekfire", name: "Firekik", base: "feekin", element: "fire", rarity: "legendary",
    floor: 0.85, ramp: "fire-rich", level: 5, lift: 0.15,
    blocked: "feekin IS fire, so an obtainable fire row would be a second fire warrior off one set of sheets - the same reason fanca carries this" },
  { id: "feekwatr", name: "Wakikk", base: "feekin", element: "water", rarity: "legendary",
    floor: 0.85, ramp: "water-rich", level: 5, lift: 0.15 },
  { id: "feekwind", name: "Winfist", base: "feekin", element: "wind", rarity: "legendary",
    floor: 0.85, ramp: "wind-rich", level: 5, lift: 0.15 },
  { id: "feekeart", name: "Feekth", base: "feekin", element: "earth", rarity: "legendary",
    floor: 0.40, ramp: "earth-hot", level: 5, lift: 0.35 },
  { id: "feekicee", name: "Solifist", base: "feekin", element: "ice", rarity: "legendary",
    floor: 0.85, ramp: "ice-rich", level: 5, lift: 0.15 },
  { id: "feeklgtn", name: "Thunkin", base: "feekin", element: "lightning", rarity: "legendary",
    floor: 0.85, ramp: "lightning-rich", level: 5, lift: 0.15 },
  // WINDOW [0, 0.36], 2026-10-02: his dark beard and stripes sat on
  // `light-steel`'s dark stops - grey-blue at L* 41-53 on the body and in
  // battle, read as dark rather than light. The window lifts them onto the
  // steel's light stops (L* 62-83); the palette is still the designer's pick.
  { id: "feeklite", name: "Sankik", base: "feekin", element: "light", rarity: "legendary",
    floor: 0.85, ramp: "light-steel", level: 5, lift: 0.15, window: [0, 0.36] },
  { id: "feekdark", name: "Dakik", base: "feekin", element: "dark", rarity: "legendary",
    floor: 0.85, ramp: "dark-rich", level: 5, lift: 0.15 },

  // MEMFIS, all eight, 2026-09-23. His fire row is the one that already
  // existed: `embermis` keeps its id under the name Firem, the way `embergern`
  // stayed when it became Dagfira and `emberhan` when it became Fohan. An id is
  // the sprite key and reaches replays; nothing but a person reads a name.
  //
  // LEVEL 5 IS THE DESIGN, not a setting. His step paint stops there, so the
  // gate takes his hair, his whole shield, his trims and his sword and leaves
  // the PLATE - unpainted, therefore step 6 - steel. At level 6 the plate goes
  // too and he is one coloured figure: identity 685% -> 365% on fire and
  // 626% -> 342% on water, chroma 26.9 -> 42.4 and 22.7 -> 33.6.
  //
  // FLOOR 0.40 HELD, and the reason it was first picked no longer applies. The
  // old note said 0.70 "pours his plate and his leather straps into one
  // orange"; at level 5 the plate is not recoloured at ANY floor, so what the
  // floor moves is the trims, the sword and the shield. Re-measured on the
  // fixed Sprite Lab at level 5, fire-hot: chroma 20.5-22.7 at 0.25, 26.4-27.8
  // at 0.40, 30.4-35.7 at 0.55, 34.4-43.4 at 0.70, 38.2-50.4 at 0.85.
  //
  // HIS IDENTITY NUMBER DOES NOT PICK A FLOOR, recorded so nobody tries again:
  // he starts near-achromatic, so the a*b* ratio explodes with any colour and
  // rises monotonically with the floor, PEAKING at the flat repaint (1120%
  // fire, 979% water). "The highest floor still above a flat repaint" has no
  // bar to clear on him. The picture decided.
  //
  // LIFT 0.35 ON SIX, NOT EIGHT, and the six are the ones that measured over
  // the ~5% dark share where it starts being worth anything - on his back view,
  // which is the worse of the two: earth 11.7%, dark 10.2%, water 9.4%, ice
  // 7.5%, fire 7.3%, wind 5.1%. Lightning (2.8%) and light (2.4%) are under it
  // and carry no lift. What it bought, back view: fire 7.3 -> 5.0, water
  // 9.4 -> 7.3, wind 5.1 -> 2.4, earth 11.7 -> 8.2, ice 7.5 -> 5.0, dark
  // 10.2 -> 7.9, while identity rose 15-21 points and chroma 0.5-1.4. Unlike
  // feekin, whose dark pixels are black trousers in the ART, memfis's are
  // shadow on steel, which is why the same lift moves him further.
  //
  // LIGHT IS THE WEAKEST ELEMENT HE HAS and it is not his fault: chroma 4.1
  // back / 4.4 front against 22-30 for everything else, identity 58%/55%. A
  // white palette on a grey plate knight has nothing to move. The designer
  // approved it as it stands here, as he did on feekin and mohan - it is the
  // third character it has measured weakest on, which is a fact about the
  // palette rather than about any of them.
  //
  // EARTH IS THE SECOND WEAKEST (chroma 10.0/11.2) because `earth-hot` is brown
  // and his straps already are. It is also his OWN element, which is the reason
  // its `blocked` outlives the others'.
  { id: "embermis", name: "Firem", base: "memfis", element: "fire", rarity: "common",
    floor: 0.40, ramp: "fire-hot", level: 5, lift: 0.35 },
  { id: "wafis", name: "Wafis", base: "memfis", element: "water", rarity: "common",
    floor: 0.40, ramp: "water-hot", level: 5, lift: 0.35 },
  { id: "wimem", name: "Wimem", base: "memfis", element: "wind", rarity: "common",
    floor: 0.40, ramp: "wind-hot", level: 5, lift: 0.35 },
  { id: "solfis", name: "Solfis", base: "memfis", element: "earth", rarity: "common",
    floor: 0.40, ramp: "earth-hot", level: 5, lift: 0.35,
    blocked: "memfis IS earth, so an obtainable earth row would be a second earth warrior off one set of sheets - the same reason fanca and Bohan carry this. Stays blocked past the step that unblocks the other seven" },
  { id: "icyfis", name: "Icyfis", base: "memfis", element: "ice", rarity: "common",
    floor: 0.40, ramp: "ice-hot", level: 5, lift: 0.35 },
  { id: "thufis", name: "Thufis", base: "memfis", element: "lightning", rarity: "common",
    floor: 0.40, level: 5 },
  { id: "sanfis", name: "Sanfis", base: "memfis", element: "light", rarity: "common",
    floor: 0.40, level: 5 },
  { id: "darkis", name: "Darkis", base: "memfis", element: "dark", rarity: "common",
    floor: 0.40, ramp: "dark-hot", level: 5, lift: 0.35 },


  // LENA, all eight, 2026-09-23. Her fire row is the one that already existed:
  // `emberlyn` keeps its id under the name Firelyn, the way `embermis` became
  // Firem and `embergern` became Dagfira. An id is the sprite key and reaches
  // replays; nothing but a person reads a name. Everything below is her own
  // comment, moved here with the row.
  //
  // THE SETTING FOR ALL EIGHT: level 5, the SHARED floor (no override - see
  // below for why sweeping it is a waste), her `sat: [0.10, 0.45]`, the `-hot`
  // palette where ELEMENT_RAMPS has one, and the shipped default for lightning
  // and light. `lift: 0.35` on SIX of them and not eight: fire 13.8%, water
  // 17.7%, wind 5.5%, earth 20.0%, ice 15.3% and dark 18.7% of their
  // recoloured pixels sit under L* 15 on her FRONT view, against lightning and
  // light at 1.2%. It pays most where the dark is shadow the ramp's first stop
  // can reach - fire 13.8 -> 3.5%, ice 15.3 -> 4.8%, wind 5.5 -> 1.2% - and
  // least on earth, 20.0 -> 16.0%.
  //
  // LIGHT IS HER WEAKEST ELEMENT AND THE FOURTH CHARACTER IT HAS BEEN WEAKEST
  // ON, after mohan, feekin and memfis: identity 61% and chroma 10.9 against
  // 179-489% and 20-42 for her other seven. It is also HER OWN element, which
  // is why Sanlyn's `blocked` outlives everyone else's. Approved as it stands;
  // a new palette is the fix if one is ever wanted.
  //
  // EARTH IS SECOND WEAKEST (identity 179%, chroma 21.1) because `earth-hot` is
  // brown and her dress and leather already are.
  // Unblocked 2026-09-15 once lena's painted mask reached all twelve sheets:
  // face, neck, chest, arms, thighs and knees keep their own colour; hair,
  // dress, leather and boots take the element, and the book is protected by
  // name. THE BOOK IS SNAPPED RATHER THAN PROTECTED since 2026-09-23 - it
  // carries step paint of its own now. NO FLOOR override, by number and by
  // eye alike: she is the
  // most colourful of the painted characters (mean chroma 13.3-14.5 with the
  // skin out, against 3-4 for longbo, mesna and dagerna), so the shared fire
  // at 0.25 already reaches chroma 50-55 - where the others needed 0.70 to
  // get. Higher floors turn her white boots peach and then the whole figure
  // one orange, the way grayet's coat went.
  //
  // THE SATURATION WINDOW IS HERS, AND THE FLOOR IS WHY SHE NEEDED ONE. Her
  // hair came out one flat colour at every floor, because the floor never
  // reached it: 91.8% of her hair (back view) sits above the shared satHi of
  // 0.30, so it was at weight 1.0 and WAS ramp(L*), which has no hue of its
  // own to vary. Measured on the packed idle over 1,611 hair pixels, widening
  // satHi to 0.45 takes that 91.8% to 0.4%, mean weight 0.994 -> 0.709, and
  // the a*b* surviving inside a luminance band from 86% to 271% - her shading
  // comes back and she is still red.
  //
  // 0.45 AND NOT WIDER, and satLo left at the shared 0.10: the trade is
  // colour. Her hair's mean chroma falls 75.5 -> 59.0 at 0.45, 46.6 at 0.60
  // and 39.4 at 0.80. satLo 0.20 holds more material still (368%) and was
  // refused by eye - on water it drops her to chroma 23.7 and she reads as a
  // pale mannequin.
  //
  // The first and only row with one. It reaches nobody else: ryass's dark
  // trousers ARE touched by a wider window (56.4% at weight 1.0 today, 6.8% at
  // 0.45) but in the wrong direction, taking colour off cloth whose problem is
  // that it is dark; longbo and feekin are pinned by their own floors and do
  // not move at all.
  //
  // LEVEL 5 SINCE 2026-09-23, off her level strip. Her step paint is the most
  // that has survived the packer on anyone: THREE real steps, 1 (hair, 62404
  // vertices, 24.0x over the interpolation continuum), 4 (ornaments, 1560,
  // 4.0x) and 5 (trims 16179 plus the book's 1053, 10.6x). Level 5 takes all
  // three and her BOOK with them and leaves the dress her own; level 6 takes
  // the dress too and she falls apart as a picture - identity 365% -> 247% on
  // fire and 304% -> 183% on water. Levels 2 and 3 do nothing on her: step 2
  // is seventeen vertices and step 3 was never painted.
  // LIFT 0.35, and the first version of this comment said the opposite. It read
  // "no lift, her dark share is 0.1-2.8% at every level" - her BACK view alone,
  // which is what the sweep strip printed at the time.
  // Measured on both: back 0.5% at level 5, FRONT 15.0% on fire and 21.5% on
  // water, and the front stays between 14.8% and 21.6% at every level from 1 to
  // 6. Three to four times over the ~5% bar. Her front is an open book and a
  // shadowed dress where her back is hair; the strip now names the view.
  //
  // FLOOR STAYS AT THE SHARED 0.25, and this is measured so nobody sweeps it
  // again. At level 5 with her sat window on, four floors move her almost
  // nothing: identity 365 / 359 / 351 / 372% at 0.25 / 0.40 / 0.55 / 0.70 on
  // fire and 304 / 303 / 305 / 328% on water, chroma 35.5 -> 40.2 and
  // 20.2 -> 24.6, against a flat repaint at 482% and 448%. The reason is that
  // her `sat` window is already doing the work the floor would do: a pixel
  // above satHi is REPLACED by the ramp and the floor is only a lower bound on
  // the ones below it, so on a character whose costume sits high in saturation
  // the floor has little left to reach. Raising it would buy chroma she gets
  // more cheaply from the palette.
  //
  // RAMP fire-hot: the one change that pays on every axis at once. Against the
  // default fire at the same floor, level and sat - identity 365 -> 442% back
  // and 339 -> 410% front, chroma 35.5 -> 41.7 and 32.8 -> 38.4, AND the dark
  // share falls 15.0 -> 13.8%. water-hot does the same (304 -> 342%,
  // 20.2 -> 24.2, dark 21.5 -> 17.7%) and is what her water row should take
  // when it exists. Nothing in the floor sweep came close to that.
  //
  // PICKED PER ELEMENT by the designer, 2026-09-30, the way grayet's were: her
  // blond hair lands on the palettes' light stops as his white does. Fire,
  // lightning and light take the soft palette; water, wind and ice the softer
  // one with lift 0.15 (water and wind with window [0, 1.1] as well); earth
  // and dark stay as they were. Her own `sat` stays on every row.
  { id: "emberlyn", name: "Firelyn", base: "lena", element: "fire", rarity: "rare",
    ramp: "fire-soft", sat: [0.10, 0.45], level: 5, lift: 0.35 },
  { id: "walyn", name: "Walyn", base: "lena", element: "water", rarity: "rare",
    ramp: "water-softer", sat: [0.10, 0.45], window: [0, 1.1], level: 5, lift: 0.15 },
  { id: "wilyn", name: "Wilyn", base: "lena", element: "wind", rarity: "rare",
    ramp: "wind-softer", sat: [0.10, 0.45], window: [0, 1.1], level: 5, lift: 0.15 },
  { id: "solyn", name: "Solyn", base: "lena", element: "earth", rarity: "rare",
    ramp: "earth-hot", sat: [0.10, 0.45], level: 5, lift: 0.35 },
  { id: "icylyn", name: "Icylyn", base: "lena", element: "ice", rarity: "rare",
    ramp: "ice-softer", sat: [0.10, 0.45], level: 5, lift: 0.15 },
  { id: "thulyn", name: "Thulyn", base: "lena", element: "lightning", rarity: "rare",
    ramp: "lightning-soft", sat: [0.10, 0.45], level: 5 },
  { id: "sanlyn", name: "Sanlyn", base: "lena", element: "light", rarity: "rare",
    ramp: "light-soft", sat: [0.10, 0.45], level: 5,
    blocked: "lena IS light, so an obtainable light row would be a second light cleric off one set of sheets - the same reason fanca, Bohan, Firekik and Solfis carry this. Stays blocked past the step that unblocks the other seven" },
  { id: "darlyn", name: "Darlyn", base: "lena", element: "dark", rarity: "rare",
    ramp: "dark-hot", sat: [0.10, 0.45], level: 5, lift: 0.35 },


  // RYASS, all eight, 2026-09-23. His fire row is the one that already existed:
  // `emryass` keeps its id under the name Firys, the way `emberlyn` became
  // Firelyn and `embermis` became Firem. An id is the sprite key and reaches
  // replays; nothing but a person reads a name. Everything below is his own
  // comment, moved here with the row.
  //
  // THE SETTING FOR ALL EIGHT: level 5, the SHARED floor with no override, the
  // `-hot` palette where ELEMENT_RAMPS has one, the shipped default for
  // lightning and light, and `lift: 0.35` on ALL EIGHT - the first set where
  // none is left out. Every element measures 19.2% to 22.9% of its recoloured
  // pixels under L* 15 on the front view, so every one clears the ~5% bar, and
  // the gain is small on all of them alike: 2-5 points of identity and 0.1-1.2
  // chroma. His dark pixels are BLACK TROUSERS IN THE ART, feekin's case rather
  // than memfis's, so a lifted first stop has little to reach.
  //
  // `-hot` THROUGHOUT, and the comment below records why that took a diagnosis.
  //
  // ICE IS HIS OWN ELEMENT, so Icrys carries the second `blocked` reason that
  // fanca, Bohan, Firekik, Solfis and Sanlyn carry, and it outlives the step
  // that unblocks the other seven. It is also, with water, the weakest thing
  // the palette table can do to him: he is BLUE, so blue changes little -
  // ice 133/134% identity at chroma 18.1, water 212/219% at 22.8, against
  // fire 326/342% at 29.5.
  //
  // LIGHT IS WEAKEST OF ALL AT 81/89% and chroma 8.6 - the fifth character it
  // has come last on, after mohan, feekin, memfis and lena - and the designer
  // approved it off the strip as still readable. A new palette is the fix if
  // one is ever wanted; it is not a per-row number.
  // Unblocked 2026-09-15 once ryass's painted mask reached all twelve sheets.
  // Only the face is painted, and that is complete: gloves run past his
  // wrists, so no other skin shows. The face keeps its own colour; the rest of
  // him takes the element.
  //
  // NO FLOOR OVERRIDE, and that part has always been right: he is saturated
  // (mean chroma 11.8-12.2, recolour weight ~0.79), so fire at the shared 0.25
  // already reaches chroma 47-49 and every step up only costs him material.
  //
  // THE PALETTE IS A SEPARATE QUESTION AND THIS COMMENT USED TO JOIN THEM. It
  // read "NO floor or ramp override ... material identity 135-190% at 0.25,
  // 61-77% at fire-hot 0.70", which is one sentence describing TWO changes
  // made together: the palette AND the floor, 0.25 -> 0.70. It was measured on
  // 2026-09-15 (544ec4f), on FIRE alone, before the step gate existed and
  // before `earth-hot` and `wind-hot` were re-hued in df8d842. Read as "the
  // hot palettes damage ryass" it is wrong, and it was read that way.
  // MEASURED AT HIS OWN FLOOR AND LEVEL - 0.25, level 5, both views - `-hot`
  // costs him nothing on any element and helps on five of six:
  //   fire   278/293% -> 326/342%   chroma 25.9 -> 29.5
  //   water  126/126% -> 212/219%   chroma 19.2 -> 22.8
  //   wind   179/188% -> 315/330%   chroma 18.2 -> 28.1
  //   dark   199/202% -> 276/283%   chroma 24.9 -> 30.1
  //   ice    122/126% -> 133/134%   chroma 14.8 -> 18.1
  //   earth  145/156% -> 144/153%   chroma 14.5 -> 15.5
  // Earth is the only one that does not gain identity, and it is the one that
  // most needs the swap anyway: the default `earth` is olive and every other
  // earth row in the file is on `earth-hot`.
  // `lightning` and `light` have no `-hot` twin and are unaffected.
  //
  // LEVEL 5 SINCE 2026-09-23, and it does less on him than on anyone else. Two
  // of his steps survive the packer - 1 (hair, 58073 vertices, 21.5x over the
  // interpolation continuum) and 5 (trims, 18996, 5.5x) - and about 90% of his
  // costume is UNPAINTED, so it stays step 6. Levels 1 to 5 therefore all draw
  // roughly the same picture, his own blue coat with red hair and thin trims:
  // chroma 19.2 at level 1 against 25.9 at level 5, and then 46.7 at level 6
  // when the coat finally goes. He is the opposite of lena and memfis, where
  // level 5 does most of the work.
  //
  // HIS GLASSES ARE PAINTED AND DO NOTHING, recorded so the idea is not had
  // twice. The designer painted `styl69_bryle`, 261 vertices, to have a variant
  // with the glasses recoloured and one without. On the packed sheet step 4
  // stands 1.0x over the continuum - no plateau - and between level 3 and level
  // 4 not one pixel of the HEAD changes: the 713 px that do change are 321
  // separate blobs whose largest is 29 px, which is the shape of gradient
  // flanks and not of a part. It is lena's finding from the other side. Her
  // step 4 holds a plateau on 1560 vertices because her ornaments are solid
  // pieces with an interior; his are a wire frame, and after his 0.4324
  // downscale the rim is thinner than a pixel, so there is no interior left to
  // hold its own value. Widening the paint would mean colouring the LENSES.
  // DARK SHARE OVER 20% AT EVERY LEVEL (front view, 20.3-24.6%), so a `lift`
  // is warranted whenever he gets a set; this row has none because it predates
  // the field.
  { id: "emryass", name: "Firys", base: "ryass", element: "fire", rarity: "epic",
    ramp: "fire-hot", level: 5, lift: 0.35 },
  { id: "warys", name: "Warys", base: "ryass", element: "water", rarity: "epic",
    ramp: "water-hot", level: 5, lift: 0.35 },
  { id: "wirys", name: "Wirys", base: "ryass", element: "wind", rarity: "epic",
    ramp: "wind-hot", level: 5, lift: 0.35 },
  { id: "solrys", name: "Solrys", base: "ryass", element: "earth", rarity: "epic",
    ramp: "earth-hot", level: 5, lift: 0.35 },
  { id: "icrys", name: "Icrys", base: "ryass", element: "ice", rarity: "epic",
    ramp: "ice-hot", level: 5, lift: 0.35,
    blocked: "ryass IS ice, so an obtainable ice row would be a second ice mage off one set of sheets - the same reason Bohan, Firekik, Solfis and Sanlyn carry in their own `blocked` strings, and frostbo and fanca in the comments above their rows. Stays blocked past the step that unblocks the other seven" },
  { id: "thurys", name: "Thurys", base: "ryass", element: "lightning", rarity: "epic",
    level: 5, lift: 0.35 },
  { id: "sanrys", name: "Sanrys", base: "ryass", element: "light", rarity: "epic",
    level: 5, lift: 0.35 },
  { id: "darys", name: "Darys", base: "ryass", element: "dark", rarity: "epic",
    ramp: "dark-hot", level: 5, lift: 0.35 },

  // FLENA'S EIGHT. One look across all eight: floor 0.60, level 5, lift 0.55
  // and no other knob on any row. The designer picked it off the whole figure
  // in eight colours, four directions, on the RGB mask that has shipped since
  // 6426112 - before that one her 72 mask sheets were written greyscale,
  // R = G = B, so the shader read her skin flag and her step out of the same
  // channel and every look taken off them was of something else.
  //
  // FOUR OF THE EIGHT DRAW THE `-deep` SET, which she was the first to need -
  // five until 2026-10-02, when light left it: see `sanflen` below.
  // `fire-deep`, `wind-deep`, `ice-deep` and `lightning-deep` sit
  // at the end of ELEMENT_RAMPS with the measurements that produced them; they
  // carried her name until mesna measured the same way and came out on the
  // same hexes. The short version is that her level-5
  // gate paints LINES on leather, and a line reads as scribble rather than as
  // dyed material when it comes out lighter than the leather under it. The
  // three she keeps - water, earth and dark - were already on the right side
  // of that line at +5.9, +2.0 and +3.4 L*; the five that were not ran from
  // +10.0 to +38.7. No per-row knob closes that, because what is missing is in
  // the palettes. Nothing existing in ELEMENT_RAMPS was touched.
  //
  // LEVEL 5 IS THE WHOLE DECISION, and it is what this row set exists for. Her
  // interior test - erode each step's byte band by one pixel and see what
  // survives - says she painted exactly two steps: step 1 keeps 13-43% of its
  // band and step 5 keeps 10-20%, while steps 2, 3 and 4 keep 0.0% in all four
  // views. Those three are the antialiased ring around the other two, not
  // paint: 94-95% of their mass sits within 2 pixels of a real plateau, median
  // 1. So the gate at 5 opens her hair and her ornament and leaves the leather
  // alone, and the gate at 6 opens the leather too.
  //
  // WHAT THAT DOES TO THE NUMBERS, and why `identity` decided it rather than
  // chroma. At level 6 identity FALLS as the floor rises - 438% at 0.40, 265%
  // at 0.60, 125% at 0.80 (fire, ne) - with L* std down to 5.5 at the top. That
  // is the flat repaint, and it is exactly the flood the old note on this row
  // described: "pours her leather into one red and loses its panels". At level
  // 5 identity RISES with the floor - 789 / 914 / 1054 over the same three -
  // and L* std does not move (9.6-12.6 across the whole grid), because the
  // material the gate leaves alone keeps its own contrast to sit against. The
  // old note saw the flood correctly and reached for the wrong dial: the answer
  // was never a lower floor, it was the gate.
  //
  // LIFT 0.55 ON ALL EIGHT. `--trim` measures the UNLIFTED column with
  // material_identity - the share of recoloured, non-skin pixels below L* 15,
  // worse of the four views - against a 5% bar, and every one of the eight
  // cleared it by a wide margin: light 11.2%, lightning 11.3%, wind 11.7%,
  // fire 13.3%, ice 13.9%, water 16.6%, dark 17.5%, earth 19.2%. No column was
  // dropped, which is the first set where that happened.
  //
  // LINE WIDTH LEFT ALONE, on the designer's call and with the reason measured.
  // Growing step 5 by one pixel is a NO-OP under level 5: the shader reads the
  // step only through `step(step_, uLevel)`, so steps 1 to 5 are the same pixel
  // below the gate, and the first ring around every line is already step 2/3/4.
  // Measured, fire sw: today chroma 36.4, +1px 36.4, +2px 38.7, +3px 43.6,
  // +4px 47.4 - nothing moves until the line grows out past the ring and into
  // material nobody painted. Bolder lines are a Blender job, not a packer one.
  // `mask_step_plateau` was offered for the three phantom bands and turned down
  // for the same reason from the other side: it would make the lines thinner.
  //
  // PROPS STAY `mask_protect`. The bow and the quiver are 7.8-16.1% of her
  // drawn silhouette - more than all her visible skin in three views of four -
  // and they keep their own sage green in all eight columns. See `solflen` for
  // the one measurement that costs.
  //
  // `Emberflen` KEEPS ITS ID and changes its name to Fireflen, because the id
  // is what a save file holds and the name is what a player reads. The name
  // Emberflen is still quoted as prose in this file above; those are records
  // of what was true when they were written and are left alone on purpose.
  { id: "emberflen", name: "Fireflen", base: "flena", element: "fire", rarity: "common",
    floor: 0.60, ramp: "fire-deep", level: 5, lift: 0.55 },
  { id: "waflen", name: "Waflen", base: "flena", element: "water", rarity: "common",
    floor: 0.60, ramp: "water-hot", level: 5, lift: 0.55 },
  { id: "wiflen", name: "Wiflen", base: "flena", element: "wind", rarity: "common",
    floor: 0.60, ramp: "wind-deep", level: 5, lift: 0.55 },
  // EARTH FAILS THE BROWN RULE IN ONE VIEW OF FOUR, and the rule is what is
  // wrong, not the row. The brown rule checks mean R - G over the top
  // 22% of the silhouette at battle size against a bar of 20. She reads +21.9
  // (ne), +28.4 (se) and +33.2 (sw), and +12.9 on nw. That crop on nw is 40.7%
  // bow and quiver, which `mask_protect` keeps sage green at R - G -5.7, and
  // only 16.7% hair - the least hair and the most prop of any of her views.
  // Same image, same crop, same bar, with the protected prop taken out: nw goes
  // to +21.5 and passes. The share of prop in the crop orders the four views
  // exactly (6.0% -> +33.2, 21.8% -> +28.4, 29.5% -> +21.9, 40.7% -> +12.9).
  // This is the open TODO item from 8194d01 - "the earth rule measures the top
  // 22% of the figure, which is not the hair on everyone", written for grayet's
  // upright staff - and flena is its second case. Left as a known failure of
  // the rule, on the designer's call; the fix would touch every character and
  // has not been proposed yet.
  { id: "solflen", name: "Solflen", base: "flena", element: "earth", rarity: "common",
    floor: 0.60, ramp: "earth-hot", level: 5, lift: 0.55 },
  { id: "iceflen", name: "Iceflen", base: "flena", element: "ice", rarity: "common",
    floor: 0.60, ramp: "ice-deep", level: 5, lift: 0.55 },
  { id: "thuflen", name: "Thuflen", base: "flena", element: "lightning", rarity: "common",
    floor: 0.60, ramp: "lightning-deep", level: 5, lift: 0.55,
    blocked: "flena IS lightning, so an obtainable lightning row would be a second lightning hunter off one set of sheets - the same reason Bohan, Firekik, Solfis, Sanlyn, Icrys and Wayet carry in their own `blocked` strings. She is not in BASE_RAMPS, so nothing but this string stops it: the test that refuses an own-element variant only covers a base that opts into being recoloured" },
  // `light-soft`, 2026-10-02, from `light-deep`. The deep palette drew her
  // blond hair DARKER than her own - grey-olive at L* 28-36 everywhere, light
  // in name only. Pearl lands it at L* 56-72 and keeps its shading; a narrow
  // window on the deep palette was tried first and flattened it to one tone.
  { id: "sanflen", name: "Sanflen", base: "flena", element: "light", rarity: "common",
    floor: 0.60, ramp: "light-soft", level: 5, lift: 0.55 },
  { id: "darflen", name: "Darflen", base: "flena", element: "dark", rarity: "common",
    floor: 0.60, ramp: "dark-hot", level: 5, lift: 0.55 },
  // MESNA'S EIGHT. floor 0.60, level 5, lift 0.55 and no other knob on any row,
  // the same shape flena's set takes. His mask is new in this commit: the paint
  // was in the .blend since 2026-09-22 but the mask RENDER was from 2026-09-15,
  // seven days earlier, so every green byte in it was a copy of red and the
  // packed mask was greyscale. Nothing was wrong with the packer this time.
  //
  // LEVEL 5, from the interior test on the mask that now ships - erode each
  // step's byte band by one pixel and see what survives. He painted four steps
  // that hold up: 1 hair (30/42% interior), 4 straps (36/40%), 5 trims (44/41%)
  // and 3 beard, which is real from the back (20%) and almost nothing from the
  // front (1%). Step 2 is the eyes, four vertices, 0.0% interior in both views -
  // it will never be a step and does not need to be, because level 5 opens
  // everything above it anyway.
  //
  // FIVE OF THE EIGHT DREW THE `-deep` SET (four since light left it on
  // 2026-10-02 - see `sansna` below), and this is the commit that made it
  // a set rather than flena's. He was measured the same way - mean L* of the
  // step-5 plateau minus mean L* of the unpainted material beside it - and the
  // shipped palettes failed on the same five elements she did: earth +8.5/+6.2,
  // dark +9.9/+7.7 and water +11.5/+9.3 read as dyed material, while ice
  // +16.0/+13.8, fire +17.5/+15.4, wind +25.7/+23.4, light +41.5/+39.2 and
  // lightning +41.8/+39.5 read as scribble. On `-deep` the five land at
  // +8.2..+8.9 back and +6.0..+6.6 front, which is earth's own number on him.
  //
  // HIS BAR IS NOT FLENA'S, and that is the point of reading it off earth. Her
  // three good elements sit at +2.0 to +6.5; his best possible is +6.2. His
  // material is 11 L* darker (15.9/16.7 against her 27.7/23.4), so every line
  // stands further above it and a threshold copied from her would condemn the
  // look that is right on him.
  //
  // THE WEAPON STAYS ON `mask_protect`, so the 3166 vertices of step-5 paint on
  // it are inert - the same trade flena's bow takes. `Embersna` KEEPS ITS ID and
  // becomes Firesna; the id is what a save file holds, and heroArt.ts's avatar
  // table and heroAvatarAura's seed both key off it.
  { id: "embersna", name: "Firesna", base: "mesna", element: "fire", rarity: "mythical",
    floor: 0.60, ramp: "fire-deep", level: 5, lift: 0.55 },
  { id: "wasna", name: "Wasna", base: "mesna", element: "water", rarity: "mythical",
    floor: 0.60, ramp: "water-hot", level: 5, lift: 0.55 },
  { id: "wisna", name: "Wisna", base: "mesna", element: "wind", rarity: "mythical",
    floor: 0.60, ramp: "wind-deep", level: 5, lift: 0.55 },
  { id: "solsna", name: "Solsna", base: "mesna", element: "earth", rarity: "mythical",
    floor: 0.60, ramp: "earth-hot", level: 5, lift: 0.55,
    blocked: "mesna IS earth, so an obtainable earth row would be a second earth warrior off one set of sheets - the same reason Bohan, Firekik, Solfis, Sanlyn, Icrys, Wayet and Thuflen carry in their own `blocked` strings. He is not in BASE_RAMPS, so nothing but this string stops it: the test that refuses an own-element variant only covers a base that opts into being recoloured" },
  { id: "icesna", name: "Icesna", base: "mesna", element: "ice", rarity: "mythical",
    floor: 0.60, ramp: "ice-deep", level: 5, lift: 0.55 },
  { id: "thusna", name: "Thusna", base: "mesna", element: "lightning", rarity: "mythical",
    floor: 0.60, ramp: "lightning-deep", level: 5, lift: 0.55 },
  // `light` and window [0, 0.30], 2026-10-02, from `light-deep` alone. His
  // hair is near-black (L* ~15) and the deep palette left it there: L* 21-23,
  // within 2-6 dE of mesna's own on every surface - a light hero with his
  // base's black hair. No window on `light-deep` reached light (L* 42-47 at
  // [0, 0.25]); the plain palette over [0, 0.30] does, L* 62-76.
  { id: "sansna", name: "Sansna", base: "mesna", element: "light", rarity: "mythical",
    floor: 0.60, ramp: "light", window: [0, 0.30], level: 5, lift: 0.55 },
  { id: "darsna", name: "Darsna", base: "mesna", element: "dark", rarity: "mythical",
    floor: 0.60, ramp: "dark-hot", level: 5, lift: 0.55 },

];

/** Fast lookup: variant id -> its declaration. */
export const VARIANT_BY_ID: Record<string, ElementalVariant> = Object.fromEntries(
  ELEMENTAL_VARIANTS.map((v) => [v.id, v]),
);

/** Which base a variant borrows art from, or undefined for a normal character. */
export function variantBaseOf(id: string): string | undefined {
  return VARIANT_BY_ID[id]?.base;
}

/**
 * Build a variant's engine fixture from its base's.
 *
 * Everything structural is carried over by reference to the base's own skill
 * object and then narrowed: same targetType, cooldown, hits, effects
 * and auto policy, because those are what the shared animation depicts.
 */
export function buildVariantConfig(v: ElementalVariant, base: HeroConfig): HeroConfig {
  const stats = { ...base.stats };
  for (const [stat, delta] of Object.entries(v.statDelta ?? {})) {
    const key = stat as keyof typeof stats;
    stats[key] = (stats[key] ?? 0) + (delta ?? 0);
  }

  const skills: Skill[] = base.skills.map((skill, i) => {
    const o = v.skills?.[i];
    // The id is rewritten, never inherited: `mohan.moon` -> `nightveil.moon`.
    // Split on the FIRST dot so a base id that carries dots keeps its suffix.
    const suffix = skill.id.slice(skill.id.indexOf(".") + 1);
    return {
      ...skill,
      id: `${v.id}.${suffix}`,
      name: o?.name ?? skill.name,
      ...(o?.damageMultiplier !== undefined ? { damageMultiplier: o.damageMultiplier } : {}),
      ...(o?.healMultiplier !== undefined ? { healMultiplier: o.healMultiplier } : {}),
    };
  });

  return { name: v.name, stats, skills, ...(base.element ? { element: base.element } : {}) };
}

/**
 * Every check a variant row must pass, as a list of problems (empty = fine).
 *
 * Exported rather than thrown at module load: this module is reachable from
 * the client bundle, where a module-scope throw is a blank page (see the `env`
 * note in config.ts for the time that shipped). The test calls it instead.
 */
export function validateVariants(
  variants: ElementalVariant[],
  knownIds: ReadonlySet<string>,
  skillCountOf: (id: string) => number,
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const variantIds = new Set(variants.map((v) => v.id));
  // One variant per (base, element), and that is the ONLY thing keeping two
  // rows apart now.
  //
  // Until the bases stop being obtainable, "a base IS its own element's
  // variant" did this job for free: a row could not take its base's element,
  // and nothing else could collide because the grid was one row per remaining
  // element. With a base off the roster every character needs a variant in its
  // own element too, so that rule had to go — and with it went the only reason
  // a second `dagerna`/`wind` row could not sit quietly beside the first,
  // shadowing it in the summon pool and looking identical in the Heroes list.
  //
  // So it is stated here rather than left implied. It is also the first check
  // in this function about a relationship BETWEEN rows rather than inside one,
  // which is why it needs its own map.
  const byBaseElement = new Map<string, string>();
  /** lowercased display name -> the id that took it. See the name check below. */
  const seenNames = new Map<string, string>();

  for (const v of variants) {
    if (seen.has(v.id)) problems.push(`${v.id}: declared twice`);
    seen.add(v.id);
    const slot = `${v.base}/${v.element}`;
    const taken = byBaseElement.get(slot);
    if (taken) {
      problems.push(`${v.id}: ${v.base} already has a ${v.element} variant (${taken}) — one per element`);
    } else {
      byBaseElement.set(slot, v.id);
    }
    if (v.id !== v.id.toLowerCase()) problems.push(`${v.id}: id must be lowercase (it IS the sprite key)`);
    if (/\s/.test(v.name)) problems.push(`${v.id}: name "${v.name}" has a space — variants get one word`);
    // TWO ROWS MAY NOT SHARE A NAME, and the id check above does not cover it:
    // a name is what the player reads in the Heroes list, in a summon reveal
    // and in a replay, and two characters called the same thing are one
    // character as far as anyone playing can tell. It went unchecked until
    // dagerna got eight rows at once and `embergern` was renamed to sit with
    // them — the moment a rename could collide with a name already in the
    // file. Compared case-insensitively, because "Dagfira" and "dagfira" are
    // the same word to a reader.
    const lower = v.name.toLowerCase();
    const namedBy = seenNames.get(lower);
    if (namedBy) problems.push(`${v.id}: name "${v.name}" is already ${namedBy}'s`);
    else seenNames.set(lower, v.id);
    if (knownIds.has(v.id) && !variantIds.has(v.id)) problems.push(`${v.id}: collides with an existing character`);
    if (!knownIds.has(v.base)) problems.push(`${v.id}: base "${v.base}" is not a character`);
    if (variantIds.has(v.base)) problems.push(`${v.id}: base "${v.base}" is itself a variant — chains are not allowed`);
    if (v.base === v.id) problems.push(`${v.id}: is its own base`);

    // The saturation window has to be a window: a pair inside [0, 1] with the
    // low end below the high one. Both halves are checked because both fail
    // silently in the shader rather than loudly — it divides by
    // `max(hi - lo, 0.0001)`, so lo >= hi does not blow up, it turns the ramp
    // into a hard step at `lo` and every pixel above it jumps to full weight.
    // That is a different look, arrived at by accident, and nothing would say
    // so.
    // The lift is a FRACTION of the way from stop0 to stop1, so 1 would mean
    // "make the darkest stop the second one" — a three-stop ramp with a
    // duplicate, which is a different palette arrived at by accident. Above 1
    // it overshoots past stop1 into a colour nobody chose. Both come out as a
    // picture rather than an error, so they are refused here.
    if (v.lift !== undefined) {
      if (!(v.lift >= 0 && v.lift < 1)) {
        problems.push(`${v.id}: lift ${v.lift} is outside [0, 1) — it is a fraction of the way from stop0 to stop1`);
      }
    }

    if (v.sat) {
      const [lo, hi] = v.sat;
      if (!(lo >= 0 && lo <= 1) || !(hi >= 0 && hi <= 1)) {
        problems.push(`${v.id}: sat [${lo}, ${hi}] is outside [0, 1] — it is a saturation, not a percent`);
      } else if (!(lo < hi)) {
        problems.push(`${v.id}: sat lo ${lo} is not below hi ${hi} — that is a step, not a window`);
      }
    }

    const n = skillCountOf(v.base);
    if (v.skills && v.skills.length > n) {
      problems.push(`${v.id}: ${v.skills.length} skill overrides but ${v.base} has ${n} skills`);
    }
  }
  return problems;
}
