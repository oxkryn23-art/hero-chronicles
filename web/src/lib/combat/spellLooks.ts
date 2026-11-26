// ===========================================================================
//  spellLooks.ts — WHAT a spell's effect looks like, decided apart from HOW
//  it is drawn (spellFx.ts) so the decisions can be read and tested without
//  a renderer.
//
//  Every shape the layer draws is white and gets its colour from a tint, as
//  the sheets in web/public/vfx/fx do. An ELEMENT colours a spell's own
//  magic; a STAT colours a buff or a debuff, because "attack up" has to read
//  the same whoever cast it. The notes these follow are the developer's own
//  (spellyCharacters.txt, 2026-10-04).
// ===========================================================================
/** A buff's or a debuff's colour, by the stat it moves - never by element. */
export type Stat = "atk" | "def" | "spd";

export const STAT_TINT: Record<Stat, number> = {
  atk: 0xff5a3c, // attack: red-orange
  def: 0x3d9bff, // defense: blue
  spd: 0x52f2e0, // speed: cyan
};

/** A heal is green and gold: the glow is the green, the rising sparks both,
 *  the holy aura round the healed (2026-10-07) a warm gold-white. */
/**
 * The holy heal's colours (the developer, round 3, after NosTale's): the blue
 * circle under the feet and its rings, the white spiral rising, the
 * light-violet pillar.
 */
export const HEAL_TINT = { circle: 0x3f8cff, ring: 0x8fd2ff, spiral: 0xffffff, pillar: 0xd8c4ff };
/**
 * THE HOLY HEAL'S HEALERS, by their art - a variant heals as its base
 * (2026-10-08, round 5, the developer: "Lena, Healing Light: the column gone
 * altogether; round every healed ally bold, thick rings - the holy heal - in
 * images of their own, today it looks too artificial"): spellFx.ts holyHeal.
 * Any other heal (the death knight's drain) keeps the heal it had.
 */
export const HOLY_HEALERS: ReadonlySet<string> = new Set(["lena"]);

/**
 * THE SYMBOLS A BUFF'S GIVER SENDS ROUND THE FIGHTER (the developer, round 3:
 * "instead of the pillar, symbols circle for about 1-1.5 s"), by the giver's
 * art - an elemental variant gives its base's: Mesna's and Feekin's war cries
 * their weapon (an axe, a fist), Hanca's rally a cannon, Lena's blessing a
 * shield and a sword. A buff from anyone else keeps its pillar. Drawn
 * shapes (spellFx.ts ensureFxTextures), each in its own colour.
 */
export const BUFF_SYMBOLS: Readonly<Record<string, readonly string[]>> = {
  mesna: ["fx_sym_axe"],
  feekin: ["fx_sym_fist"],
  hanca: ["fx_sym_cannon"],
  lena: ["fx_sym_shield", "fx_sym_sword"],
  // the bone golem's ward (2026-10-08): a round shield of bone plates
  bonegolem: ["fx_sym_boneshield"],
};
/** How many symbols a giver sends round each fighter, where it is not BUFF_SYMBOLS_N (Lena's blessing, 2026-10-08: "more symbols"). */
export const BUFF_SYMBOL_COUNT: Readonly<Record<string, number>> = { lena: 10 };
/**
 * A battle cry that STAMPS (2026-10-08, the developer: Feekin's cry "blunt
 * effects, not cutting lines"): a stamp at the caster's feet - dust thrown up
 * and a ring of it running out over the floor - and his aura at rest dimmed
 * through the take (its streaks are the lines).
 */
export const CRY_STAMP: ReadonlySet<string> = new Set(["feekin"]);
export const SYMBOL_TINT: Readonly<Record<string, number>> = {
  fx_sym_axe: 0xdfe6ee, fx_sym_fist: 0xffd2a6, fx_sym_cannon: 0xb9b3aa, fx_sym_shield: 0xa9d0ff, fx_sym_sword: 0xf3f6ff,
  fx_sym_boneshield: 0xe8dcc0,
};

/** What a damage-over-time looks like as it ticks: its shape and its colour. */
export type Tick = "burn" | "poison" | "bleed";
export const TICK_LOOK: Record<Tick, { shape: "flame" | "bubble" | "drop"; tint: number }> = {
  burn: { shape: "flame", tint: 0xff8a2a },
  poison: { shape: "bubble", tint: 0x8cff4a },
  bleed: { shape: "drop", tint: 0xd01830 },
};

/** "dot-burn" -> "burn"; null for anything that is not a damage-over-time. */
export function tickOf(effect: unknown): Tick | null {
  const m = /^dot-(burn|poison|bleed)$/.exec(String(effect));
  return m ? (m[1] as Tick) : null;
}

/** The stars circling a stunned fighter's head. */
export const STUN_TINT = 0xffe15a;

/** A debuff's colour: its stat's, darkened - it takes something away. */
export function darken(hex: number, f = 0.5): number {
  const c = (shift: number) => Math.round(((hex >> shift) & 0xff) * f) << shift;
  return c(16) | c(8) | c(0);
}

/** "atk-up" -> { stat: "atk", up: true }; null for anything that is not a stat. */
export function statOf(effect: unknown): { stat: Stat; up: boolean } | null {
  const m = /^(atk|def|spd)-(up|down)$/.exec(String(effect));
  return m ? { stat: m[1] as Stat, up: m[2] === "up" } : null;
}

/**
 * What one on-screen moment of a battle should draw, from its events.
 *
 * Called with exactly the events Battle.svelte's applyEvents() shows at once,
 * so every item lands with its number: a heal with its green number, a buff
 * and a debuff as their pills appear, a damage-over-time with its tick's
 * number. A target this same moment killed gets
 * nothing - its death clip is what plays. One item per target, kind and
 * stat: an AoE debuff draws on each of its targets, and a buff that moves
 * two stats draws its arrows in both colours at once.
 */
/** One thing to draw on one fighter. */
export interface FxItem { kind: "heal" | "buff" | "debuff" | "tick" | "revive"; id: string; stat?: Stat; tick?: Tick; from?: string }

/** The fields of a battle event this reads - the log's own shape, loosely. */
type FxEvent = { type: string; targetId?: unknown; unitId?: unknown; amount?: unknown; effect?: unknown; sourceId?: unknown };

export function fxItemsFor(events: readonly FxEvent[], deadIds: ReadonlySet<string> = new Set()): FxItem[] {
  const out: FxItem[] = [];
  const seen = new Set<string>();
  const push = (item: FxItem) => {
    const key = `${item.kind}:${item.id}:${item.stat ?? item.tick ?? ""}`;
    if (seen.has(key) || deadIds.has(item.id)) return;
    seen.add(key);
    out.push(item);
  };
  for (const ev of events) {
    // every heal that reached a fighter (2026-10-08, the developer: "the holy heal is not seen in the game"):
    // a full fighter healed for 0 is still healed, and Healing Light on a full side drew nothing at all
    // ...and who healed it (round 5): Lena's heal is the holy one (HOLY_HEALERS)
    if (ev.type === "heal" && Number(ev.amount) >= 0) push({ kind: "heal", id: String(ev.targetId), ...(ev.sourceId != null ? { from: String(ev.sourceId) } : {}) });
    else if (ev.type === "effect-applied") {
      const s = statOf(ev.effect);
      // a buff knows who gave it: its symbols are the giver's (BUFF_SYMBOLS)
      if (s) push({ kind: s.up ? "buff" : "debuff", id: String(ev.targetId), stat: s.stat, ...(s.up && ev.sourceId != null ? { from: String(ev.sourceId) } : {}) });
    } else if (ev.type === "effect-tick") {
      const t = tickOf(ev.effect);
      if (t) push({ kind: "tick", id: String(ev.targetId), tick: t });
    } else if (ev.type === "unit-revived") {
      // a fallen fighter raised (the lich, 2026-10-09) - drawn on the raised one, by its raiser
      push({ kind: "revive", id: String(ev.unitId), ...(ev.sourceId != null ? { from: String(ev.sourceId) } : {}) });
    }
  }
  return out;
}

/**
 * HOW A BLOW LANDS, by what struck it - per spell, from the developer's notes
 * (spellyCharacters.txt):
 *
 *   slash   an edge: axe, sword, dagger, claw - the cut and two blade marks
 *   cut     a blade drawn through the body as a line: a blade line and
 *           sparks, no half circle - Dagerna's knives straight across, Mesna's
 *           axe slanting (the developer 2026-10-07; how each runs: CUT_STROKES)
 *   blunt   a fist, an elbow, a head, a shovel, a cannonball - a short flash
 *           and dust kicked up at the feet
 *   pierce  a point: an arrow, a bite - a small puncture, splinters out the
 *           far side
 *   magic   a spell - the burst, flame, ring and sparks of its element (the
 *           look every blow had before 2026-10-06)
 *
 * Keyed by the BASE skill: an elemental variant strikes as its base does.
 * A skill missing here lands as its attack kind's default (impactKindOf).
 */
export type ImpactKind = "slash" | "cut" | "blunt" | "pierce" | "magic";
export const IMPACT_KIND: Readonly<Record<string, ImpactKind>> = {
  // Mesna: one axe, then the big two-and-three-swing cleave - slanting cuts (round 3); the cry hits nothing
  "mesna.axe-swing": "cut", "mesna.rending-cleave": "cut",
  // Hanca: a hand cannon, big and bigger
  "hanca.cannon-shot": "blunt", "hanca.heavy-blast": "blunt",
  // Longbo, Flena: arrows
  "longbo.longshot": "pierce", "longbo.arrow-rain": "pierce", "longbo.piercing-shot": "pierce",
  "flena.quick-shot": "pierce", "flena.charged-arrow": "pierce", "flena.split-arrow": "pierce",
  // Memfis: a sword - its air slash cuts too
  "memfis.blade-strike": "slash", "memfis.air-slash": "slash", "memfis.crushing-slash": "slash",
  // Grayet, Ryass: magic bolts and waves
  "grayet.arcane-bolt": "magic", "grayet.bolt-barrage": "magic", "grayet.arcane-wave": "magic",
  "ryass.frost-spark": "magic", "ryass.frost-lance": "magic", "ryass.glacial-burst": "magic",
  // Mohan: two sword swings, then the dark spell
  "mohan.moon-slash": "slash", "mohan.lunar-strike": "slash", "mohan.eclipse": "magic",
  // Dagerna: knife cuts straight across, one per hit; the elbow
  "dagerna.twin-fangs": "cut", "dagerna.elbow-smash": "blunt", "dagerna.shadow-rend": "cut",
  // Feekin: fists, then a flurry of fists
  "feekin.iron-fist": "blunt", "feekin.fist-flurry": "blunt",
  // Lena: a holy bolt
  "lena.smite": "magic",
  // skeleton: fists and a headbutt with the skull
  "skeleton.bone-fist": "blunt", "skeleton.bone-crush": "blunt", "skeleton.skull-bash": "blunt",
  // gargoyle: stone fists
  "gargoyle.stone-fist": "blunt", "gargoyle.stone-pummel": "blunt", "gargoyle.twin-slam": "blunt",
  // bone golem: his fists, then both of them coming down from his leap
  "bonegolem.bone-maul": "blunt", "bonegolem.grave-quake": "blunt",
  // witch: dark magic, all of it
  "witch.hex-bolt": "magic", "witch.plague-wave": "magic", "witch.dark-curse": "magic",
  // banshee: her scream, all of it
  "banshee.soul-shriek": "magic", "banshee.keening-wave": "magic", "banshee.death-veil": "magic",
  // lich: soul fire and plague, both magic (his raising deals no blow)
  "lich.soul-bolt": "magic", "lich.plague-nova": "magic",
  // death knight: the greatsword, then the soul-draining wave
  "deathknight.death-strike": "slash", "deathknight.doom-blade": "slash", "deathknight.soul-harvest": "magic",
  // gravedigger: a shovel
  "gravedigger.shovel-swing": "blunt", "gravedigger.grave-strike": "blunt", "gravedigger.grave-slam": "blunt",
  // zombie: fists, all three - the developer's call (2026-10-06), whatever the skills are named
  "zombie.rotten-claw": "blunt", "zombie.rotting-bite": "blunt", "zombie.feral-lunge": "blunt",
};

/**
 * WHICH HALF OF THE CIRCLE a slash cuts, for the slashes that always cut the
 * same one (the developer, round 4): Mohan's Moon Slash the RIGHT half - the
 * cut drawn whole, as round 2 drew it, then cut by a vertical line through
 * the target: the arc on the right, the straight side on the left, a D - his
 * Lunar Strike the LEFT half, its mirror. On SCREEN, always: whichever side
 * he stands on, whichever view he swings in, whichever way the blow comes.
 * (Round 3 cut the upper half instead, a quarter of the circle: not this.)
 * Any other slash still draws its whole cut and follows its blow.
 * The cut sheet (web/public/vfx/fx/slash.png) is a left half-circle "(";
 * mirrored, the right one (spellVfx.js slashAt, `halfOnly`).
 */
export type SlashHalf = "left" | "right";
/**
 * WHERE A HALF CIRCLE LIES ON ITS TARGET (2026-10-08, round 6, the developer:
 * "Mohan's half circles are too far outside the monster - the arc must pass
 * through the target's body, for every element and every size of monster").
 * The cut sheet (web/public/vfx/fx/slash.png, 170 x 266 a frame) has its "("
 * in the left half of each frame: its bulge reaches about APEX_PX left of the
 * frame's middle line, it runs about HEIGHT_PX from top to bottom round row
 * CENTER_ROW_PX (measured over its six frames). It was drawn at a fixed scale
 * of the fighter, centred on it - the bulge 0.4-0.7 of a body height out to
 * the side and the arc taller than the body. Now it is sized by the struck
 * body itself - HEIGHT_OF_BODY of its height - and moved so its bulge lies
 * INTO_BODY of the body height inside the body's middle: the arc runs in
 * through the body, its ends just beyond its other side.
 */
export const HALF_ARC = { apexPx: 73, heightPx: 205, centerRowPx: 127.5, frameW: 170, frameH: 266, heightOfBody: 1.1, intoBody: 0.12, crit: 1.15 };
/** Where a half circle's sprite goes on `slot` (its centre `x`, `y` and `scale`), and its arc on screen: the chord's x, the bulge's x, half its height. */
export function halfArcAt(slot: { x: number; bodyY: number; bodyH: number }, fromLeft: boolean, crit = false) {
  const h = HALF_ARC, sc = (slot.bodyH * h.heightOfBody * (crit ? h.crit : 1)) / h.heightPx;
  // "(" for the left half bulges left (x scale +sc), ")" for the right bulges right (-sc)
  const side = fromLeft ? -1 : 1;
  const apexX = slot.x + side * slot.bodyH * h.intoBody;
  const chordX = apexX - side * h.apexPx * sc;
  return { x: chordX, y: slot.bodyY + (h.frameH / 2 - h.centerRowPx) * sc, scale: sc, chordX, apexX, ry: (h.heightPx / 2) * sc };
}
export const SLASH_HALF: Readonly<Record<string, SlashHalf>> = {
  "mohan.moon-slash": "right",
  "mohan.lunar-strike": "left",
};

/**
 * HOW EACH CUT RUNS (the CUT kind), hit by hit of a take - the n-th hit
 * draws the n-th stroke, round and round:
 *
 *   tilt    degrees from the level, positive running DOWN the way the blow
 *           goes
 *   y       where it crosses the body, as a fraction of its height below the
 *           middle
 *   back    it cuts back the other way
 *   weight  how long and thick it is against a knife's
 *
 * Dagerna's knives straight across, the second lower and back; Mesna's axe
 * (the developer, round 3: "slanting cuts, each hit its own line at another
 * angle") through the body on a slant, the next on the other slant, a third
 * steeper.
 */
export interface CutStroke { tilt: number; y: number; back: boolean; weight: number }
const KNIFE: readonly CutStroke[] = [
  { tilt: 6, y: -0.1, back: false, weight: 1 },
  { tilt: -6, y: 0.1, back: true, weight: 1 },
];
const AXE: readonly CutStroke[] = [
  { tilt: 38, y: -0.05, back: false, weight: 1.25 },
  { tilt: -40, y: 0.05, back: true, weight: 1.25 },
  { tilt: 65, y: 0, back: false, weight: 1.35 },
];
export const CUT_STROKES: Readonly<Record<string, readonly CutStroke[]>> = {
  "dagerna.twin-fangs": KNIFE, "dagerna.shadow-rend": KNIFE,
  "mesna.axe-swing": AXE, "mesna.rending-cleave": AXE,
};
/**
 * THE CUTS A BLADE DRAWS, hit by hit (2026-10-08, the developer's night list):
 * elementFx.ts `cut`, in the striker's element, each on its own hit - the
 * n-th hit of a take draws the n-th cut of its row, the crit take its own row.
 * `way` is how the cut runs ON SCREEN, whichever side the striker stands on:
 *
 *   tlbr  top left to bottom right       trbl  top right to bottom left
 *   lr    left to right                  rl    right to left
 *   td    top down                       x     a cross
 *
 * `size` "s" a knife's, "l" a sword's or an axe's; `splash` the after-splash's
 * strength instead of the kind's (AFTER_SPLASH): Dagerna 1's smaller, 3's
 * bigger. A skill with a row here draws these cuts and nothing else of a blade.
 *
 *   Memfis 1  one cut from the top left down to the bottom right
 *   Memfis 3  a cross
 *   Mesna 1   one from the top right down to the bottom left; its crit
 *             right to left, then left to right
 *   Mesna 3   right to left, then left to right; its crit those two and a
 *             third from the top down
 *   Dagerna 1 right to left, then left to right, small, a small splash;
 *             Dagerna 3 the same, big, a big splash
 */
export type CutWay = "tlbr" | "trbl" | "lr" | "rl" | "td" | "x";
export interface BladeCut { way: CutWay; size: "s" | "l" }
const cutOf = (way: CutWay, size: "s" | "l" = "l"): BladeCut => ({ way, size });
export const BLADE_CUTS: Readonly<Record<string, { normal: readonly BladeCut[]; crit?: readonly BladeCut[]; splash?: number }>> = {
  "memfis.blade-strike": { normal: [cutOf("tlbr")] },
  "memfis.crushing-slash": { normal: [cutOf("x")] },
  "mesna.axe-swing": { normal: [cutOf("trbl")], crit: [cutOf("rl"), cutOf("lr")] },
  "mesna.rending-cleave": { normal: [cutOf("rl"), cutOf("lr")], crit: [cutOf("rl"), cutOf("lr"), cutOf("td")] },
  "dagerna.twin-fangs": { normal: [cutOf("rl", "s"), cutOf("lr", "s")], splash: 0.35 },
  "dagerna.shadow-rend": { normal: [cutOf("rl"), cutOf("lr")], splash: 1 },
  // the death knight's greatsword (2026-10-08): a big cut across, then a cross for the mega blow
  "deathknight.death-strike": { normal: [cutOf("trbl")] },
  "deathknight.doom-blade": { normal: [cutOf("x")] },
};
/** The `nth` hit's cut for a base skill (its crit row on a crit), or null for a skill with no row. */
export function bladeCut(baseSkill: string | null | undefined, nth: number, crit = false): BladeCut | null {
  const row = baseSkill ? BLADE_CUTS[baseSkill] : undefined;
  if (!row) return null;
  const cuts = (crit && row.crit) || row.normal;
  return cuts[nth % cuts.length]!;
}
/** How a cut's `way` is drawn from the two files (slash_diag runs top left to bottom right, slash_flat left to right). */
export function cutDrawOf(way: CutWay): { shape: "diag" | "flat" | "cross"; mirror: boolean; angle: number } {
  if (way === "x") return { shape: "cross", mirror: false, angle: 0 };
  if (way === "tlbr" || way === "trbl") return { shape: "diag", mirror: way === "trbl", angle: 0 };
  return { shape: "flat", mirror: way === "rl", angle: way === "td" ? 90 : 0 };
}

/**
 * MEMFIS 2's AIR WAVE (2026-10-08, the developer: "time it to when he swings
 * the sword out to the left - about a second later than now - and send ONE
 * huge unbroken wave from the leftmost living enemy to the rightmost, across
 * the gaps between them; no small waves"): it leaves at `from` of his take
 * (f34, the sword out to the left after his turn) and has crossed the line
 * at `to` (f45, his hit's frame, hitTiming.ts SKILL_IMPACT_FRAMES).
 */
// 2026-10-11 (the developer: "the wave comes out of the very point where he cuts the air with his sword"): it leaves at
// f33, the blade at mid-slash on its way down (measured by its green, both views: bowDraw.ts launchAt memfis spell2)
export const AIR_SWEEP = { from: 33 / 60, to: 45 / 60 };

/** The `nth` hit's stroke for a base skill; a skill with no row cuts as a knife. */
export function cutStroke(baseSkill: string | null | undefined, nth: number): CutStroke {
  const strokes = (baseSkill ? CUT_STROKES[baseSkill] : undefined) ?? KNIFE;
  return strokes[nth % strokes.length]!;
}

/**
 * THE AFTER-SPLASH OF A BLOW (the developer, round 3): when a blow has landed,
 * a short splash of the ATTACKER's element bursts off the target - fire
 * sparks and little flames, water a spray of drops, ice shards, wind a whirl,
 * earth stones and dust, lightning discharges, light a flare, dark a shadow -
 * as strong as this row says for what struck (1 = the full splash). The
 * developer's order: an arrow faintly (the arrow is an effect of its own), a
 * sword or an axe more, a fist most. A spell's own landing is already its
 * element's burst, so it adds none. Every hit of a take splashes on its own -
 * Feekin's four fists, four splashes.
 */
/**
 * A STRIKER'S OWN IMPACTS (round 8, the developer: "Hanca: generate her own round or shattered impacts for every
 * element - do not borrow other characters' impacts; they are too big, earth most of all, make them smaller"):
 * by art id, the painted `<prefix>_<element>` her blow lands as instead of the shared `hit_<element>`, and its
 * size as a share of the struck body's height - a cannonball's was the blunt "l", 1.05 of it.
 */
export const OWN_HITS: Readonly<Record<string, { prefix: string; size: number }>> = { hanca: { prefix: "hanca_hit", size: 0.62 } };

export const AFTER_SPLASH: Readonly<Record<ImpactKind, number>> = {
  pierce: 0.35, // arrows, a bite
  slash: 0.7,   // swords, an axe's half-circle
  cut: 0.7,     // knives, Mesna's axe
  blunt: 1,     // fists, a head, a shovel, a cannonball
  magic: 0,     // the element's burst is the landing itself
};

/** What each element's after-splash is made of. */
export type SplashLook = "sparks" | "drops" | "shards" | "whirl" | "stones" | "discharge" | "flare" | "shadow";
export const SPLASH_LOOK: Readonly<Record<string, SplashLook>> = {
  fire: "sparks", water: "drops", ice: "shards", wind: "whirl", earth: "stones",
  lightning: "discharge", light: "flare", dark: "shadow",
};

/** How a blow lands: its row above, else a ranged caster's magic and a melee fighter's fist. */
export function impactKindOf(baseSkill: string | null | undefined, attackKind: string): ImpactKind {
  return (baseSkill ? IMPACT_KIND[baseSkill] : undefined) ?? (attackKind === "ranged" ? "magic" : "blunt");
}

/**
 * WHAT A RANGED ATTACK FIRES, by the character who fires it (its art owner -
 * a variant fires as its base): an arrow from a bow, a cannonball from
 * Hanca's hand cannon, and a magic bolt from everyone who casts.
 */
export type ProjectileLook = "arrow" | "cannon" | "bolt";
export const PROJECTILE_LOOK: Readonly<Record<string, ProjectileLook>> = {
  longbo: "arrow", flena: "arrow",
  hanca: "cannon",
  grayet: "bolt", ryass: "bolt", lena: "bolt", witch: "bolt", banshee: "bolt", lich: "bolt",
};
export function projectileLookOf(artId: string | null | undefined): ProjectileLook {
  return (artId ? PROJECTILE_LOOK[artId] : undefined) ?? "bolt";
}

/**
 * The shots that CHARGE before they fly (the developer, 2026-10-07): a glow of
 * the shooter's element gathers at the bow from the start of the take until
 * the shot leaves it - Flena 2's Charged Arrow, Longbo 3's Piercing Shot.
 */
export const CHARGE_SKILLS: ReadonlySet<string> = new Set(["flena.charged-arrow", "longbo.piercing-shot"]);
/**
 * WHEN THE CHARGE STARTS, as a share of the take (2026-10-08, the developer:
 * "the charge starts later, once the bow is in hand, drawn and aimed"):
 * measured on the frame grids - Flena draws an arrow
 * from the quiver (f12-16), nocks it (f17-25), raises the bow (f26-28) and
 * holds it drawn and aimed from f30; Longbo holds his string drawn from f30.
 */
export const CHARGE_FROM: Readonly<Record<string, number>> = { "flena.charged-arrow": 30 / 60, "longbo.piercing-shot": 30 / 60 };
/** The shots that fly straight, with no bow of a flight (2026-10-08: Lena 1, "straighter and direct"). */
export const STRAIGHT_SHOTS: ReadonlySet<string> = new Set(["lena.smite"]);
/**
 * RYASS 3, BY HIS HANDS (2026-10-08, the developer: "hands in - a smaller wave
 * from both ends to the middle; hands out - a bigger wave from the middle to
 * the ends"): as shares of his take, measured on spell3's frames - his arms,
 * spread at f15, come in until his hands meet at f29, and fly out wide from
 * f31 to f37 (his hit's frame, hitTiming.ts).
 */
export const PINCH = { inFrom: 15 / 60, inTo: 29 / 60, outFrom: 31 / 60, outTo: 37 / 60 };

/**
 * The shots that RAIN (the developer, 2026-10-07): the archer looses one arrow
 * straight up, out of the picture, and a shower of them falls from above onto
 * every target - RAIN_PER_TARGET each. Longbo 2's Arrow Rain. The whole of it
 * takes the volley's own fixed flight time, so it lands where the volley did.
 */
export const RAIN_SKILLS: ReadonlySet<string> = new Set(["longbo.arrow-rain"]);
/**
 * THE BATTLE CRIES (round 5, the developer: "away with the yellow column over
 * the fighter - only the circling symbols and one quiet wave of arrows"):
 * their take plays, and the caster's aura does not flare with it. The column
 * was the aura's own cast breath (BattleSpriteScene.js _auraCue "cast": the
 * element's streaks at 2.2 brightness and 2.5 speed) - for Mesna's earth a
 * golden one standing over the whole figure. The aura at rest stays.
 */
export const BATTLE_CRIES: ReadonlySet<string> = new Set(["mesna.war-roar", "hanca.rally-cry", "feekin.war-cry", "bonegolem.ossuary-ward"]);
/** Is `skillId` a battle cry - a variant's as its base's (`<id>.<skill>`: the art's own skill of that name). */
export const isBattleCry = (artId: string, skillId: string | null | undefined): boolean =>
  !!skillId && BATTLE_CRIES.has(`${artId}.${skillId.slice(skillId.indexOf(".") + 1)}`);
// 2026-10-08, the developer: "longer and denser, nicer arrows" - 9 a target (was 5), and the shower falls
// for 78 % of the rain (was two thirds: RAIN_UP_FRAC). The rain's whole time stays: its hit must land
// inside Longbo's take (he lets go at 0.3 of his 1.28 s spell2, the rain lands 0.9 s later), or the
// take would end before it and the hit land early, without its arrows.
export const RAIN_PER_TARGET = 9;
/**
 * How long the rain takes at 1x, from the arrow leaving the bow to the last one
 * landing (round 4, the developer: "let it fall a little longer"): RAIN_UP_FRAC
 * of it the arrow going up, the rest the shower. It was the volley's 360 ms.
 * The hit - its numbers, its reaction, its sound - comes when it lands
 * (Battle.svelte), RAIN_TOTAL_MS after the shot, not with the shot: about 0.54 s
 * later than before at 1x, inside the take (Longbo's spell2 is 2 s, he lets go
 * at 0.3 of it), so the turn ends no later than it did.
 */
export const RAIN_TOTAL_MS = 900;
export const RAIN_UP_FRAC = 0.22;
/** The rain's arrows: this much bigger than a shot's, and slanting this many degrees from the level as they fall. */
// 1.9 (2026-10-08, "nicer arrows": they were small to notice at 1.45), each with a streak of light behind it
export const RAIN_ARROW_SCALE = 1.9;
// round 8, the developer: "then arrows fall fast on the enemies FROM ABOVE" - steep (it was 63 degrees), and each
// falling in a third of the shower (it was 60 % of it)
export const RAIN_ARROW_SLANT_DEG = 80;
export const RAIN_FALL_SHARE = 0.35;
/** How long a rain arrow that has landed stands in the floor before it fades, at 1x. */
// 90 (2026-10-11): at 160 every arrow of the shower stood at once and the line read as a fence
export const RAIN_STUCK_MS = 90;
/**
 * WHERE THE RAIN FALLS (2026-10-11, the developer: "arrows falling irregularly all over a rectangle above every
 * enemy, not only the impact"): one rectangle over the whole enemy line - across, from the leftmost body to
 * the rightmost and RAIN_FIELD.pad of a body height past each; down, the floor they stand on - from RAIN_FIELD.top
 * of a body height behind their feet to RAIN_FIELD.front in front of them, following the line's slope. On the
 * floor, not up their bodies: an arrow stands in the ground where it lands for a moment (RAIN_STUCK_MS), and one
 * landed at the height of a chest stood in the air (the first live capture, 2026-10-11); the shower still falls
 * through the bodies on its way down. Deep (0.35 behind them to 0.45 in front, 2026-10-11): a band of a fifth of a
 * body (0.12 to 0.22) set every arrow on one line in front of them, a row of stakes.
 */
export const RAIN_FIELD = { pad: 0.45, top: 0.35, front: 0.45 };
export interface RainField { left: number; right: number; top: (x: number) => number; bottom: (x: number) => number }
export function rainField(targets: readonly { x: number; footY: number; bodyH: number }[]): RainField {
  const byX = [...targets].sort((a, b) => a.x - b.x);
  const l = byX[0]!, r = byX[byX.length - 1]!, h = Math.max(...targets.map((t) => t.bodyH));
  const foot = (x: number) => (r.x === l.x ? l.footY : l.footY + ((r.footY - l.footY) * (x - l.x)) / (r.x - l.x));
  return { left: l.x - h * RAIN_FIELD.pad, right: r.x + h * RAIN_FIELD.pad, top: (x) => foot(x) - h * RAIN_FIELD.top, bottom: (x) => foot(x) + h * RAIN_FIELD.front };
}
/**
 * THE ARROWS OF ONE RAIN, irregular: `n` landing spots over `field`, spread across it (each in its own slice
 * of the width, anywhere in that slice and anywhere up and down - so no gap is left and no row forms), each
 * with its own moment `at` (0..1 of the shower; one of them lands last, at 1), a tilt off the rain's slant
 * (radians) and a size. `rnd` is the source of chance (Math.random in the battle; a seeded one in the tests).
 */
export function rainDrops(field: RainField, n: number, rnd: () => number): { x: number; y: number; at: number; tilt: number; size: number }[] {
  const out = Array.from({ length: Math.max(1, n) }, (_, i) => {
    const x = field.left + ((i + rnd()) / Math.max(1, n)) * (field.right - field.left);
    const y = field.top(x) + rnd() * (field.bottom(x) - field.top(x));
    return { x, y, at: rnd() * 0.97, tilt: (rnd() - 0.5) * 0.16, size: 0.82 + rnd() * 0.36 };
  });
  // shuffled in time: the latest one lands at the end of the shower, with the hit
  let last = 0;
  out.forEach((d, i) => { if (d.at > out[last]!.at) last = i; });
  out[last]!.at = 1;
  return out;
}
/** Is `skillId` an arrow rain - a variant's as its base's (`<id>.<skill>`: the art's own skill of that name). */
export const isRainSkill = (artId: string, skillId: string | null | undefined): boolean =>
  !!skillId && RAIN_SKILLS.has(`${artId}.${skillId.slice(skillId.indexOf(".") + 1)}`);

/**
 * THE SHOTS WITH A FLIGHT OF THEIR OWN (the developer, 2026-10-07), by the
 * BASE skill - a variant's flies as its base's:
 *
 *   orb     Ryass 1: a ball, prettier - a white core in a pulsing glow of
 *           the element, two motes circling it, a glittering tail
 *   stream  Ryass 2: a stream of the element poured from him onto the
 *           target, like a flamethrower or a waterfall
 *   (tide   retired in round 9 - nothing flew it any more; not_used/spellFxRetired.ts)
 *   line    Grayet 1 (2026-10-08, the developer: "a line instead of the
 *           rings, flying straighter, in his element's way - not a dull
 *           straight line"): a beam of his element (elementFx.ts beam) shot
 *           from him to the target
 *   lines   Grayet 2: more of them - LINES_PER_TARGET to each target
 *   pinch   Ryass 3 (2026-10-08): two waves drawn from his cast by his hands
 *           (PINCH) - nothing flies at the hit, every blow lands as the big
 *           wave reaches the ends
 *
 * Each takes the shot's own fixed flight time to reach its target, so every
 * blow still lands when it did.
 */
export type FlightLook = "orb" | "stream" | "line" | "lines" | "pinch" | "skull" | "plague" | "shriek" | "keen" | "veil" | "soulbolt" | "hands";
export const FLIGHT_LOOK: Readonly<Record<string, FlightLook>> = {
  "ryass.frost-spark": "orb",
  "ryass.frost-lance": "stream",
  "ryass.glacial-burst": "pinch",
  // the witch (2026-10-08, the developer: block C): a violet skull, and the plague - skulls and its sigil
  "witch.hex-bolt": "skull",
  "witch.plague-wave": "plague",
  "grayet.arcane-bolt": "line",
  "grayet.bolt-barrage": "lines",
  // the banshee (2026-10-08, the developer: "a scream, ghostly waves, veils"; monsterFx.ts): her scream as
  // waves of spectral mist from her mouth to the one she screams at; her keening as veils of mist rolling
  // over the whole enemy line; her death veil a shroud falling over its one victim and her wailing face
  "banshee.soul-shriek": "shriek",
  "banshee.keening-wave": "keen",
  "banshee.death-veil": "veil",
  // the lich (2026-10-09, monsterFx.ts): a bolt of soul fire at the one he strikes; a wave of plague rolling
  // over the floor to every enemy, its cloud blooming over each
  "lich.soul-bolt": "soulbolt",
  // 2026-10-11 (the developer): "at the end of the swing 2-3 grey bone hands grow out of the ground by the target,
  // hug it, and then the damage" - no wave rolls any more (monsterFx.ts boneHands)
  "lich.plague-nova": "hands",
};
/**
 * A BLOW THAT LANDS LATER THAN ITS SHOT, by the base skill (2026-10-11): the shot leaves at the take's impact
 * frame (hitTiming.ts), and the hit - its numbers, its reaction, its sound - comes this many ms later (1x), as an
 * arrow rain's does (RAIN_TOTAL_MS). The lich's bone hands grow and close round their target first. Inside his
 * take: his spell 2 is 1304 ms, his shot at f33 (717 ms), so the blow lands at 1267 ms.
 */
export const LICH_HANDS_MS = 550;
export const LAND_DELAY_MS: Readonly<Record<string, number>> = { "lich.plague-nova": LICH_HANDS_MS };
/** A skill's landing delay - a variant's as its base's (`<id>.<skill>`: the art's own skill of that name); 0 for none. */
export const landDelayOf = (artId: string, skillId: string | null | undefined): number =>
  (skillId ? LAND_DELAY_MS[`${artId}.${skillId.slice(skillId.indexOf(".") + 1)}`] : undefined) ?? 0;
/**
 * Where the banshee's scream leaves her: her MOUTH, as a share of her body's
 * height over her feet - measured on her packed idle (her open mouth's row
 * on frame 0, 2026-10-08) - not the chest every other shot leaves from.
 */
export const BANSHEE_MOUTH = 0.85;
/** Grayet 2's lines to each target, one after another LINE_STAGGER_MS apart (1x), all landing with the shot. */
export const LINES_PER_TARGET = 3;
export const LINE_STAGGER_MS = 70;

/** The shots that split on the way: one arrow, then one per target (Flena 3). */
export const SPLIT_SKILLS: ReadonlySet<string> = new Set(["flena.split-arrow"]);

/** Where a splitting shot splits: halfway from the shooter to the middle of its targets. */
export function splitPoint(from: { x: number; y: number }, targets: readonly { x: number; y: number }[]): { x: number; y: number } {
  const cx = targets.reduce((a, t) => a + t.x, 0) / targets.length;
  const cy = targets.reduce((a, t) => a + t.y, 0) / targets.length;
  return { x: from.x + (cx - from.x) * 0.5, y: from.y + (cy - from.y) * 0.5 };
}

/**
 * THE SPELLS WITH A LOOK OF THEIR OWN, beyond their archetype (from the
 * developer's notes):
 *
 *   airwave      Memfis 2: the sword throws a wave of air that sweeps
 *                across every enemy
 *   elementwave  Grayet 3: a wavy line of his element drawn straight across
 *                the enemy line and past it (the developer, 2026-10-07 - it
 *                was a wall of light rolling over the floor)
 *   drain        death knight 3: the dark wave, then the souls of everyone
 *                it hit streaming back into him
 *   darkcolumn   Mohan 3: the column, standing in a pool of dark
 *                with motes rising from it
 *   skullrings   witch 3 (2026-10-08): skulls turning round every enemy, on
 *                three tiers - no column (it shared Mohan's before)
 */
export type SpecialLook = "airwave" | "elementwave" | "drain" | "darkcolumn" | "skullrings";
export const SPECIAL_LOOK: Readonly<Record<string, SpecialLook>> = {
  "memfis.air-slash": "airwave",
  "grayet.arcane-wave": "elementwave",
  "deathknight.soul-harvest": "drain",
  "mohan.eclipse": "darkcolumn",
  // witch 3 (2026-10-08): skulls turning round every enemy, on three tiers - no column
  "witch.dark-curse": "skullrings",
};

/**
 * THE MONSTERS' DARK SET (2026-10-08, the developer's night list, block C):
 * what each monster's blow lands with (monsterFx.ts hit) - a kit and a size -
 * instead of the heroes' element splash. By the base skill.
 *
 *   skeleton     bones: a fist, a harder fist, a headbutt (the biggest, a skull)
 *   zombie       poison: a claw, a bite, a lunge
 *   gargoyle     stone: fists, harder, two slams
 *   gravedigger  grave dirt: a shovel, harder, a slam
 *   witch        a curse's violet flames
 *   banshee      her scream's spectral burst and wisps of ghost mist
 *   bone golem   his own: a burst of bone and earth, splinters and dust; his slam cracks the ground (monsterFx.ts quake)
 *   death knight the boss's own: bigger, a seal under the target, a ring of dark (an elite since
 *                2026-10-09 - the look stays his own)
 *   lich         the boss since 2026-10-09: a burst of soul fire and souls torn out of it, rising
 */
export const MONSTER_FX: Readonly<Record<string, { kit: "bone" | "poison" | "stone" | "dirt" | "hex" | "boss" | "wail" | "golem" | "lich"; size: "s" | "m" | "l" }>> = {
  "skeleton.bone-fist": { kit: "bone", size: "s" }, "skeleton.bone-crush": { kit: "bone", size: "m" }, "skeleton.skull-bash": { kit: "bone", size: "l" },
  "zombie.rotten-claw": { kit: "poison", size: "s" }, "zombie.rotting-bite": { kit: "poison", size: "m" }, "zombie.feral-lunge": { kit: "poison", size: "l" },
  "gargoyle.stone-fist": { kit: "stone", size: "s" }, "gargoyle.stone-pummel": { kit: "stone", size: "m" }, "gargoyle.twin-slam": { kit: "stone", size: "m" },
  "gravedigger.shovel-swing": { kit: "dirt", size: "s" }, "gravedigger.grave-strike": { kit: "dirt", size: "m" }, "gravedigger.grave-slam": { kit: "dirt", size: "l" },
  "witch.hex-bolt": { kit: "hex", size: "m" }, "witch.plague-wave": { kit: "hex", size: "l" }, "witch.dark-curse": { kit: "hex", size: "s" },
  "banshee.soul-shriek": { kit: "wail", size: "m" }, "banshee.keening-wave": { kit: "wail", size: "m" }, "banshee.death-veil": { kit: "wail", size: "m" },
  "bonegolem.bone-maul": { kit: "golem", size: "m" }, "bonegolem.grave-quake": { kit: "golem", size: "l" },
  "lich.soul-bolt": { kit: "lich", size: "m" }, "lich.plague-nova": { kit: "lich", size: "s" },
  "deathknight.death-strike": { kit: "boss", size: "m" }, "deathknight.doom-blade": { kit: "boss", size: "l" }, "deathknight.soul-harvest": { kit: "boss", size: "s" },
};
/** The death knight's drain, at 1x: the spirals turn this long round each target, the lines run home in this long. */
// (2026-10-08: short enough that the drain is over no later than the old stream of souls was - 0.1 s past
// his take - with his hit at f30, hitTiming.ts)
export const DRAIN_HOLD_MS = 260;
/**
 * THE BONE GOLEM'S SLAM GATHERS (2026-10-08, the developer: "a charged blow,
 * with its charging"): the earth gathers round him from the start of his take
 * until he leaps - this share of the take, measured on his packed spell3 (his
 * feet leave the ground) - monsterFx.ts gather.
 */
// his feet leave the floor at f13 of the 56 packed (f8 of the 35 his leap's own frame held)
export const GOLEM_LEAP_AT = 13 / 56;
/**
 * A TAKE'S HEIGHT, ADDED BACK IN THE SCENE (2026-10-09, the developer: "render the jump pinned to the
 * ground and give it its height in code"): how high a take holds the figure over its rest line, in its
 * own body heights, along the take. The bone golem's spell3 is rendered with its feet on the floor in
 * every frame (574x511, 56 frames); his leap is the difference between that render and one that kept the
 * height, measured frame by frame on the raw frames (the bottom AND top edge moved alike, sideways 0) -
 * every SOURCE frame's own, one in LEAP_STEP (the first and the last among them), as its height over
 * the floor in render px / 373 (his idle height there). Up to 1.31 in the air; below 0 where his fists
 * hit the ground in front of him and the pinned render had lifted him by them. BattleSpriteScene.js
 * plays it on the sprite's y over its rest line, so his shadow stays on the floor and shrinks under him.
 */
export const LEAP_STEP = 2;
export const LEAP_LIFT: Readonly<Record<string, { frames: number; lift: readonly number[] }>> = {
  "bonegolem:spell3": {
    frames: 155,
    lift: [
      0.0, 0.0, 0.003, 0.003, 0.003, 0.003, 0.003, 0.003, 0.005, 0.008, 0.011, 0.013, 0.013,
      0.013, 0.013, 0.019, 0.029, 0.04, 0.078, 0.206, 0.386, 0.579, 0.794, 0.987, 1.097, 1.177,
      1.231, 1.268, 1.295, 1.311, 1.314, 1.311, 1.298, 1.271, 1.233, 1.182, 1.118, 1.043, 0.909,
      0.775, 0.63, 0.483, 0.381, 0.265, 0.177, 0.046, -0.003, -0.005, -0.005, -0.003, -0.147, -0.134,
      -0.172, -0.198, -0.182, -0.177, -0.164, -0.164, -0.166, -0.177, -0.19, -0.196, -0.193, -0.188, -0.185,
      -0.18, -0.177, -0.174, -0.172, -0.177, -0.182, -0.174, -0.155, -0.134, -0.107, -0.075, -0.038, 0.003,
    ],
  },
};
/** How high `art`'s take `anim` holds the figure at `progress` (0..1 of the take), in body heights; 0 for any other take. */
export function leapLift(art: string, anim: string, progress: number): number {
  const t = LEAP_LIFT[`${art}:${anim}`];
  if (!t) return 0;
  const s = Math.min(1, Math.max(0, progress)) * (t.frames - 1) / LEAP_STEP;
  const i = Math.min(t.lift.length - 1, Math.floor(s)), j = Math.min(t.lift.length - 1, i + 1);
  return t.lift[i]! + (t.lift[j]! - t.lift[i]!) * (s - i);
}
export const GOLEM_GATHER: Readonly<Record<string, number>> = { "bonegolem.grave-quake": GOLEM_LEAP_AT };
/**
 * WHEN A LEAP COMES DOWN, as a share of its take: the first moment after its highest point where LEAP_LIFT has
 * the figure back on its rest line (under LAND_EPS of a body height). Read off the table, never typed in, so it
 * moves with the measurement. The bone golem's: his dust bursts there (monsterFx.ts landDust, 2026-10-11).
 */
export const LAND_EPS = 0.01;
export function landingFrac(key: string): number | null {
  const t = LEAP_LIFT[key];
  if (!t) return null;
  const top = t.lift.indexOf(Math.max(...t.lift));
  const i = t.lift.findIndex((v, j) => j > top && v <= LAND_EPS);
  return i < 0 ? null : (i * LEAP_STEP) / (t.frames - 1);
}
/** The leaps whose landing throws up dust, by the base skill: the take it plays. */
export const LAND_DUST: Readonly<Record<string, string>> = { "bonegolem.grave-quake": "bonegolem:spell3" };
/**
 * THE SPELLS THAT RAISE THE FALLEN (the lich's, 2026-10-09): from the start of
 * the take the sigil opens under the caster (monsterFx.ts raiseSigil) - no
 * cast circle - and each one raised rises in a column of souls as its
 * `unit-revived` lands (spellEffects, a "revive" item).
 */
export const RAISE_SKILLS: ReadonlySet<string> = new Set(["lich.raise-the-fallen"]);
/** Whose DEF buff closes a shell of bone round each fighter it lands on (monsterFx.ts ward), by the giver's art. */
export const WARD_GIVERS: ReadonlySet<string> = new Set(["bonegolem"]);
export const DRAIN_BACK_MS = 200;

/**
 * MOHAN 3's CELESTIAL BODY (the developer, round 3): as the cast starts, a
 * body of his element appears in the middle of the map, between the two
 * sides, and from it the spell falls on every enemy - a ray to each of them,
 * landing as their columns fall. Light and dark: a moon in eclipse; every
 * other element an orb of it (CELESTIAL_MOTE). The witch's dark curse used
 * to keep the columns alone; since 2026-10-08 it has none (SPECIAL_LOOK
 * `skullrings`).
 */
export const ECLIPSE_SKILLS: ReadonlySet<string> = new Set(["mohan.eclipse"]);
/**
 * Where the body stands (round 5, the developer: "higher, over the fighters -
 * above both teams' heads, between them - not down among their feet"):
 * across, halfway between the two sides; up and down, CELESTIAL_ABOVE of a
 * body height over the higher row's heads.
 */
export const CELESTIAL_ABOVE = 0.8;

/**
 * The orb's element, in what moves round it: fire's flames rise, water drips,
 * ice shards and earth stones circle it, wind whirls round it, lightning
 * flickers across it. Light, dark and an element with no row are a moon.
 */
export type MoteMotion = "rise" | "fall" | "orbit" | "swirl" | "flicker";
export const CELESTIAL_MOTE: Readonly<Record<string, { key: string; motion: MoteMotion; solid?: boolean }>> = {
  fire: { key: "fx_flame", motion: "rise" },
  water: { key: "fx_drop", motion: "fall" },
  ice: { key: "fx_shard", motion: "orbit" },
  earth: { key: "fx_ball", motion: "orbit", solid: true },
  wind: { key: "fx_soft", motion: "swirl" },
  lightning: { key: "fx_streak", motion: "flicker" },
};
export function celestialOf(element: string | null | undefined): "moon" | "orb" {
  return element && CELESTIAL_MOTE[element] ? "orb" : "moon";
}

/** The souls a drain pulls back, and the dark a dark column stands in. */
export const SOUL_TINT = 0xb48cff;
export const WIND_TINT = 0xe2fbff;
