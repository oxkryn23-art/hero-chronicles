// ===========================================================================
//  spellFx.ts — the effects a spell leaves on a fighter: a heal, a buff, a
//  debuff, a damage-over-time tick, a stun, and the shapes a blow lands with.
//
//  DRAWN, NOT PAINTED. Every shape here is generated once at runtime with
//  Phaser's own Graphics (ensureFxTextures) - a soft dot, a glow, an arrow, a
//  ring - white, so a tint gives it its colour, the same contract the sheets
//  in web/public/vfx/fx keep. Nothing here is an image file.
//
//  AT THE BATTLE'S SPEED. Every duration is divided by `pace` (1x/2x/3x) and
//  every particle flies `pace` times faster for a life `pace` times shorter,
//  so it covers the same ground - the rule spellVfx.js's beginCast() sets out.
//
//  WHAT LOOKS LIKE WHAT is decided in spellLooks.ts; this file only draws it.
// ===========================================================================
import { cutStroke, type CutStroke, celestialOf, CELESTIAL_MOTE } from "./spellLooks";
import { SYMBOL_TINT, SPLASH_LOOK } from "./spellLooks";
import { buffArtOf, celestialArtOf, paintedArt, type PaintedName } from "./paintedVfx";
import { ElementFx, ELEMENT_BITS, type FxSize, type OwnHit } from "./elementFx";
import { celestialLife, FIRE_GLOW, LIVING } from "./celestialLife";
import { elementShot } from "./elementShot";
import { DK_SMOKE_ALPHA, MonsterFx } from "./monsterFx";
import { HEAL_TINT, SOUL_TINT, STAT_TINT, STUN_TINT, TICK_LOOK, WIND_TINT, darken, type Stat, type Tick } from "./spellLooks";

/* eslint-disable @typescript-eslint/no-explicit-any -- the Phaser scene and its
   game objects, as BattleSpriteScene.js hands them over (untyped there) */
type Scene = any;
type GameObject = any;

/** Where an effect is drawn: BattleSpriteScene._slot()'s answer for a fighter. */
export interface Slot { x: number; gx: number; footY: number; bodyY: number; bodyH: number; k: number; depth: number }

type Range = { min: number; max: number };
interface BurstConfig { lifespan: number | Range; speedX?: Range; speedY?: Range; gravityY?: number; [key: string]: unknown }

/** The generated textures, by key. Sizes are the canvas each is drawn on. */
export const FX_TEXTURES: Record<string, number> = {
  fx_soft: 32,   // a soft round spark
  fx_glow: 128,  // a wide soft glow
  fx_arrow: 32,  // an arrow pointing UP
  fx_sym_axe: 48,    // a buff's symbols (spellLooks.ts BUFF_SYMBOLS): an axe,
  fx_sym_fist: 48,   // a fist,
  fx_sym_cannon: 48, // a cannon and its ball,
  fx_sym_shield: 48, // a kite shield,
  fx_sym_sword: 48,  // a sword, point up
  fx_sym_boneshield: 48, // a round shield (the bone golem's ward: buff_boneshield painted)
  fx_chevron: 32, // a slim arrow pointing UP: a wide head on a thin shaft - a buff's
  fx_ring: 128,  // a thin ring
  fx_flame: 32,  // a flame tongue, pointing up
  fx_bubble: 24, // a bubble: a ring with a glint
  fx_drop: 24,   // a drop, round end down
  fx_star: 24,   // a five-pointed star
  fx_streak: 96, // a long thin blade mark, pointing +x
  fx_shard: 16,  // a splinter, pointing +x
  fx_ball: 32,   // a cannonball, lit from the top left
  fx_crescent: 64, // a crescent of air, bowing towards +x
  fx_beam: 256,  // a beam of light standing up: bright down the middle, soft at the sides and the top (64 wide)
  fx_halo_front: 128, // the FRONT half of a ring of light (its lower half on screen), drawn before a fighter
  fx_halo_back: 128,  // its BACK half (the upper), drawn behind - together a ring round the body
};

/**
 * THE CUTS AND THE RUNE, drawn (2026-10-08): two Leonardo rounds could not paint
 * white light alone on a transparent ground - they gave swords, knives and
 * dark discs - so the cut a blade leaves (elementFx.ts cut) and a caster's rune
 * are drawn here, white for an element's tint: a curved blade of light, thick
 * in its middle and fine at its tips, under a wider and a widest softer copy
 * of itself. The canvas each is drawn on, w x h. slash_diag runs from the top
 * left to the bottom right, slash_flat from left to right, bowing up a little.
 */
export const FX_CUTS: Record<string, [number, number]> = {
  fx_slash_diag: [256, 256],
  fx_slash_flat: [384, 144],
  fx_slash_cross: [256, 256],
  fx_rune: [192, 192],
};

/** A quadratic curve's point at t. */
const bez = (a: number[], c: number[], b: number[], t: number) =>
  [(1 - t) ** 2 * a[0]! + 2 * (1 - t) * t * c[0]! + t * t * b[0]!, (1 - t) ** 2 * a[1]! + 2 * (1 - t) * t * c[1]! + t * t * b[1]!];

/** A blade of light along a quadratic curve: three passes, each tapering from `maxW` in its middle to nothing at its tips. */
function blade(g: GameObject, a: number[], c: number[], b: number[], maxW: number) {
  const N = 48;
  for (const [wf, alpha] of [[3.4, 0.1], [2.0, 0.28], [1.0, 1]] as const) {
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N, tm = (t0 + t1) / 2;
      const w = Math.max(0.6, maxW * wf * Math.sin(Math.PI * tm) ** 0.75);
      const p0 = bez(a, c, b, t0), p1 = bez(a, c, b, t1);
      g.lineStyle(w, 0xffffff, alpha);
      g.lineBetween(p0[0], p0[1], p1[0], p1[1]);
    }
  }
}

/** The beam's own width - it is drawn on a 64 x 256 canvas. */
export const BEAM_W = 64;

/**
 * GRAYET 3's wavy line: this many pieces along it, its waves
 * WAVE_LINE_AMP of a fighter's height high, WAVE_LINE_CYCLES of them from
 * him to past the far end of the line; it has run out by WAVE_LINE_RUN of
 * the cast's time.
 */
export const WAVE_LINE_POINTS = 40;
/** Where a painted band is opaque along its length (alpha over 30 % of its peak, measured on the files 2026-10-11):
 *  a band bent along a whole path (Grayet 3's wave) is laid so this part covers the path. */
export const BAND_OPAQUE: Readonly<Record<string, readonly [number, number]>> = { water: [0.21, 0.78], ice: [0.2, 0.8], wind: [0.31, 0.7], lightning: [0.27, 0.73] };
export const BAND_OPAQUE_ANY = [0.06, 0.94] as const;
/** How far off the screen's edges Grayet 3's wave starts and ends, in body heights (2026-10-11: edge to edge). */
export const GRAYET_WAVE_OFF = 0.3;
/** Memfis 2's wave holds and fades this long (1x) once it has crossed the line - gone inside his take. */
export const AIR_SWEEP_TAIL_MS = 280;
/** Memfis 2's wave from his cut (airWave, 2026-10-11): its stream `thick` (a beam's width), its burst across the line
 *  reaching `over` a body height past each end in `burstMs` (1x). */
export const AIR_WAVE = { over: 0.5, thick: 3.0, burstMs: 180 } as const;
/** A charge at the bow, as a share of the size it had before 2026-10-08 ("the charge's ring smaller"). */
export const CHARGE_SIZE = 0.6;
export const WAVE_LINE_AMP = 0.18;
export const WAVE_LINE_CYCLES = 3;
// 2026-10-08, the developer: "the wave starts on the left a little earlier than on the right - a smaller
// difference than now": it runs out over a quarter of the cast (was 0.55), always from the left
export const WAVE_LINE_RUN = 0.25;

/** Mohan 3: the share of the time to the columns' fall over which his celestial body opens. */
export const CELESTIAL_OPEN = 0.35;

/** Memfis 2: the streaks of wind that sweep the enemy line as his air wave opens. */
export const AIR_STREAKS = 5;

/**
 * Ryass 3's wave: how far past the enemy line it rolls on, in fighter heights,
 * how long that takes at 1x, and how many glows its band is made of.
 */
/**
 * RYASS 3's TWO WALLS (2026-10-08, round 5, spellFx.ts pinch): the wave in and
 * the far bigger wave out, as shares of the tallest enemy's body height - how
 * tall and how broad each wall stands, and how many glows it is stacked from.
 */
export const PINCH_WALL = { in: { tall: 1.6, wide: 0.5, glows: 3 }, out: { tall: 3.2, wide: 1.3, glows: 5 } };
/** Ryass 3's wind tornado (round 8): how tall against the wall it stands for, where its foot is in its picture (a share of
 *  its height from the top), how far it leans as it sways and how many times it sways over its run. */
export const PINCH_TORNADO = { tall: 0.85, foot: 0.97, lean: 0.12, sways: 2 };
/** Ryass 3's formless wave (spellFx.ts pinch/_billow, 2026-10-11): a puff every `step` of the wall's breadth moved,
 *  each `size` of its height across (the small wave's, the big's), swelling `swell` times over `life` ms (1x);
 *  `burst` puffs thrown out of the middle as his hands fly out. */
// (thinner after the first live capture: at 0.42/0.5 and alpha 0.85/0.95 the big wave stood as a wall of smoke over the enemies)
export const PINCH_BILLOW = { step: 0.2, size: [0.36, 0.42], swell: 1.7, life: [380, 520], burst: 12, alpha: [0.7, 0.8] } as const;
/**
 * MOHAN 3's BODY ROCKS, IT DOES NOT TURN (2026-10-08, round 5, the developer):
 * to and fro `hz` times a second by up to `rad` either way, a fine tremble of
 * `tremble` on top; flashes pop on it every CELESTIAL_FLASH_MS (1x).
 */
export const CELESTIAL_SWAY = { hz: 0.9, rad: 0.12, tremble: 0.012 };
export const CELESTIAL_FLASH_MS = 130;
export const TIDE_OVER = 1.6;
export const TIDE_ROLL_MS = 420;
export const TIDE_BLOBS = 9;

/** Ryass 2's stream: how far its drops spread either side (degrees), how long it pours on once it arrives (1x). */
export const STREAM_SPREAD = 7;
export const STREAM_HOLD_MS = 260;
/** Ryass 2's stream (round 5): how wide it pours at k = 1, and how many of its element's bands lie side by side across it. */
export const STREAM_WIDTH = 46;
/** Lightning's stream (2026-10-11): bolts struck down it at these shares of its pour, the last `big` times the size. */
export const STREAM_STORM = { strikes: [0.3, 0.55, 0.8, 1], big: 1.4 } as const;
export const STREAM_BANDS = 3;
/** Ryass 1's orb (round 5): it weaves either side of its way this many times, this far at k = 1. */
export const ORB_WEAVE = { turns: 1.5, px: 14 };

/** A point a shot flies from or to: spellVfx.js muzzleOf() / aimAt(). */
type Point = { x: number; y: number; k: number; depth: number };

/** How much of its picture the painted cannonball fills (round 9): it is drawn as big as the drawn one was. */
/** How many painted puffs close in on a charge in each of its three waves (round 9). */
export const CHARGE_PUFFS = 7;
export const CANNONBALL_FILL = 0.62;
/** How many painted souls rise from the death knight's rune when he heals (round 9). */
export const DK_HEAL_SOULS = 4;
/** A cannonball's iron and the smoke it drags. */
export const CANNON_TINT = { ball: 0x7a746c, smoke: 0xa8a29a };
/**
 * The cannonball's size at k = 1, by Hanca's skill (2026-10-08, the developer:
 * "Cannon Shot a smaller ball; Heavy Blast a much bigger one"): both were 0.85.
 */
export const CANNON_BALL: Readonly<Record<string, number>> = { "hanca.cannon-shot": 0.6, "hanca.heavy-blast": 1.35 };
/** How high the cannonball's arc rises, as a share of the way (round 8, the developer: "the ball flies too big an arc;
 *  keep a small arc, but smaller" - it was 0.12). */
export const CANNON_ARC = 0.05;
/**
 * A blow's after-splash, stronger or weaker than its kind's: Heavy Blast's
 * "bigger flames, water, light..." (2026-10-08); Feekin's fists "a little
 * smaller" (2026-10-08, round 5) - a middle splash instead of a fist's large
 * one (afterSplash's sizes), a crit's not past the middle either.
 */
export const SPLASH_MORE: Readonly<Record<string, number>> = { "hanca.heavy-blast": 1.45, "feekin.iron-fist": 0.7, "feekin.fist-flurry": 0.7 };

/**
 * How tall the old white column stood over a fighter (spellVfx.js columnAt:
 * the 386 px `column` frame at 0.85 of k, k = 1 for a 150 px body). A heal's
 * and a buff's pillar of light stand at least this tall - the developer's bar
 * for "as visible as the columns were" (2026-10-06).
 */
export const OLD_COLUMN_PX = 386 * 0.85;

/**
 * A buff's arrows (2026-10-07, the developer: "smaller, more of them"): this
 * many per stat raised, each about BUFF_ARROW_PX tall at k = 1, rising from
 * different heights one after another, each with a soft glow of its stat.
 */
export const BUFF_ARROWS = 4;
export const BUFF_ARROW_PX = 16;
/**
 * The arrows' colour (round 5, the developer: "green is a buff, red a debuff,
 * whatever the stat - drop the colour by stat"): every buff's arrows green,
 * every debuff's red - and the ring at the feet too ("like the arrows"). A
 * buff without its giver's symbols keeps its pillar in the stat's colour.
 */
export const BUFF_ARROW_TINT = 0x4be36a;
export const DEBUFF_ARROW_TINT = 0xec3b33;
/** A debuff's falling arrows: this many per stat, at this scale of the arrow at k = 1 (round 5: were 3 at 1.15). */
export const DEBUFF_ARROWS = 4;
export const DEBUFF_ARROW_SCALE = 0.5;
/**
 * THE ARROWS ARE ONE SMALL WAVE (round 5, the developer: "minimal - at the
 * start one small wave of a few arrows, then nothing; unobtrusive, only so it
 * reads as a buff or a debuff"): side by side across the chest, one after the
 * next ARROW_WAVE_STAGGER_MS apart, each moving ARROW_WAVE_TRAVEL of a body
 * height - up for a buff, down for a debuff - and fading out over
 * ARROW_WAVE_MS, at most ARROW_WAVE_ALPHA. No glow.
 */
export const ARROW_WAVE_STAGGER_MS = 35;
export const ARROW_WAVE_TRAVEL = 0.3;
export const ARROW_WAVE_MS = 420;
export const ARROW_WAVE_ALPHA = 0.9;
/**
 * THE PAINTED ARROWS (round 9, the developer: "they start a bit higher - over
 * the head - only 3, a little bigger, placed irregularly, not in a row"):
 * PAINTED_ARROWS of buff_arrow / debuff_arrow, PAINTED_ARROW_PX tall at k = 1
 * (a painted arrow is slender: at 30 it read smaller than the drawn chevron),
 * each at its own place off the middle (PAINTED_ARROW_SPOTS: across, up, as
 * parts of a body height) and its own delay, moving PAINTED_ARROW_TRAVEL of a
 * body height. The HP bar stands over the head, over the canvas, and hid
 * arrows behind it: a buff's start just over the head (PAINTED_ARROW_START)
 * and rise past the bar, a debuff's start over the bar
 * (PAINTED_DEBUFF_START) and fall to the head. No ring at the feet.
 */
export const PAINTED_ARROWS = 3;
export const PAINTED_ARROW_PX = 64;
export const PAINTED_ARROW_START = 1.15;
export const PAINTED_DEBUFF_START = 1.6;
export const PAINTED_ARROW_TRAVEL = 0.45;
export const PAINTED_ARROW_SPOTS: readonly { x: number; y: number; ms: number }[] = [
  { x: -0.24, y: 0.04, ms: 0 }, { x: 0.05, y: -0.1, ms: 70 }, { x: 0.27, y: 0.09, ms: 30 },
];

/**
 * A buff whose giver sends its symbols (spellLooks.ts BUFF_SYMBOLS; round 3):
 * BUFF_SYMBOLS_N of them circle the fighter for BUFF_ORBIT_MS at 1x, each
 * BUFF_SYMBOL_PX tall at k = 1, and the stat's arrows go on under them,
 * smaller - BUFF_ARROW_PX_UNDER. No pillar. Round 5, the developer: "smaller,
 * more at once - every buff symbol": six on the ring, 24 px (were four, 34).
 */
export const BUFF_SYMBOLS_N = 6;
export const BUFF_ORBIT_MS = 1200;
export const BUFF_SYMBOL_PX = 24;
export const BUFF_ARROW_PX_UNDER = 14;

/**
 * THE HOLY HEAL (round 3, after the developer's NosTale reference): this many
 * white rings rise round a healed fighter, one after another, and this many
 * motes wind up the body in each of its two strands.
 */
export const HEAL_RINGS = 3;
/** Lena's holy heal (holyHeal): its rings, one after another HOLY_RING_STAGGER_MS apart, each rising over HOLY_RING_MS (1x). */
// round 8, the developer: "in Lena's heal give many more of them than now" - 3, 150 ms apart; ten, 30 ms apart, done
// within the same time as the rune circle under them
// 2026-10-11, the developer: "Lena 2's rings much thinner, more of them and closer together, less artificial, more
// 3D" - a thin painted ring of light (heal_ring, round 11), sixteen of them 18 ms apart (were ten, 30 ms) - the last risen as the rune fades
export const HOLY_RINGS = 16;
export const HOLY_RING_STAGGER_MS = 18;
/** Each ring its own (HOLY_RING_LOOK): its width over the body (w0 rising to w0 * grow), a slight tilt (rad),
 *  the far half's light against the near half's - the far side of a ring of light is the dimmer one, which is
 *  what reads as depth - and how far a ring's rise is drawn out of line. */
export const HOLY_RING_LOOK = { w0: [0.82, 1.02], grow: 1.22, tilt: 0.07, far: 0.5, wander: 0.05 } as const;
export const HOLY_RING_MS = 620;
/** Its drawn stand-ins' gold, and the warm glow on the healed body. */
export const HOLY_TINT = { gold: 0xffd27a, glow: 0xffe9b0 };
export const HEAL_SPIRAL = 6;

/** How a stun's stars circle: three of them, one turn per STUN_TURN_MS at 1x. */
export const STUN_STARS = 3;
/**
 * The painted stars (round 9, the developer: "new painted stars, a little
 * smaller and a few more; the circling stays"): STUN_STARS_PAINTED of
 * stun_star, STUN_STAR_PX across at k = 1 (the drawn star stood about 26),
 * in their own colours. The drawn stars only without the file.
 */
export const STUN_STARS_PAINTED = 5;
export const STUN_STAR_PX = 18;
/** A bleed tick's painted blood, px across at k = 1 (round 9: 20 read too small on the captures). */
export const BLEED_PX = 28;
/** Feekin's stamp (round 9): this many painted earth puffs run out over the floor in place of the drawn ring. */
export const STAMP_PUFFS = 10;
export const STUN_TURN_MS = 900;
/**
 * How long the stars circle once a fighter is stunned, at 1x (the developer,
 * 2026-10-07: "about 2 s, then gone" - the stun's pill keeps saying it).
 * Shorter at a faster battle, as everything here.
 */
export const STUN_SHOW_MS = 2000;

/** Draw a soft radial blob: concentric discs, each fainter than the last. */
function softDisc(g: GameObject, c: number, r: number, steps: number, peak: number) {
  for (let i = steps; i >= 1; i--) {
    g.fillStyle(0xffffff, peak * (1 - (i - 1) / steps) ** 1.6 / steps * 2.2);
    g.fillCircle(c, c, (r * i) / steps);
  }
}

/** Generate every shape once per game (the texture manager outlives a scene). */
export function ensureFxTextures(scene: Scene) {
  const make = (key: string, size: number, draw: (g: GameObject, size: number) => void) => {
    if (scene.textures.exists(key)) return;
    const g = scene.add.graphics();
    draw(g, size);
    g.generateTexture(key, size, size);
    g.destroy();
  };
  make("fx_soft", FX_TEXTURES.fx_soft!, (g, s) => softDisc(g, s / 2, s / 2 - 1, 8, 1));
  make("fx_glow", FX_TEXTURES.fx_glow!, (g, s) => softDisc(g, s / 2, s / 2 - 2, 16, 0.9));
  make("fx_arrow", FX_TEXTURES.fx_arrow!, (g, s) => {
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(s / 2, 2, 4, 14, s - 4, 14); // head, pointing up
    g.fillRect(s / 2 - 4, 14, 8, s - 18);      // shaft
  });
  // a buff's symbols: white shapes with a fainter inner line, coloured by SYMBOL_TINT
  make("fx_sym_axe", FX_TEXTURES.fx_sym_axe!, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillRect(22, 8, 4, 38);                                                                  // the handle
    g.fillPoints([{ x: 26, y: 5 }, { x: 40, y: 2 }, { x: 46, y: 13 }, { x: 41, y: 27 }, { x: 26, y: 22 }], true); // the blade
    g.fillTriangle(22, 9, 13, 14, 22, 19);                                                     // the back spike
    g.fillStyle(0xffffff, 0.5);
    g.fillRect(29, 6, 2, 15);                                                                  // the edge's bevel
  });
  make("fx_sym_fist", FX_TEXTURES.fx_sym_fist!, (g) => {
    g.fillStyle(0xffffff, 1);
    for (const x of [13, 21, 29, 37]) g.fillCircle(x, 15, 5);                                   // the knuckles
    g.fillRect(8, 15, 34, 19);                                                                 // the fingers folded
    g.fillEllipse(11, 30, 10, 14);                                                             // the thumb
    g.fillRect(16, 33, 20, 12);                                                                // the wrist
    g.fillStyle(0xffffff, 0.5);
    for (const x of [17, 25, 33]) g.fillRect(x, 13, 1, 12);                                    // between the fingers
  });
  make("fx_sym_cannon", FX_TEXTURES.fx_sym_cannon!, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillPoints([{ x: 5, y: 24 }, { x: 37, y: 13 }, { x: 40, y: 22 }, { x: 8, y: 32 }], true);  // the barrel, raised
    g.fillCircle(39, 17, 5);                                                                   // the muzzle
    g.fillCircle(16, 35, 9);                                                                   // the wheel
    g.fillCircle(44, 6, 4);                                                                    // the ball leaving it
    g.fillStyle(0xffffff, 0.5);
    g.fillCircle(16, 35, 4);                                                                   // the hub
  });
  make("fx_sym_shield", FX_TEXTURES.fx_sym_shield!, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillPoints([{ x: 24, y: 3 }, { x: 42, y: 9 }, { x: 40, y: 28 }, { x: 24, y: 45 }, { x: 8, y: 28 }, { x: 6, y: 9 }], true);
    g.fillStyle(0xffffff, 0.55);
    g.fillRect(23, 8, 2, 32);                                                                  // the cross
    g.fillRect(11, 17, 26, 2);
    g.fillCircle(24, 18, 4);                                                                   // the boss
  });
  make("fx_sym_sword", FX_TEXTURES.fx_sym_sword!, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillPoints([{ x: 24, y: 1 }, { x: 28, y: 7 }, { x: 28, y: 32 }, { x: 20, y: 32 }, { x: 20, y: 7 }], true); // the blade
    g.fillRect(12, 32, 24, 4);                                                                 // the guard
    g.fillRect(22, 36, 4, 8);                                                                  // the grip
    g.fillCircle(24, 45, 3);                                                                   // the pommel
    g.fillStyle(0xffffff, 0.5);
    g.fillRect(23, 6, 2, 25);                                                                  // the fuller
  });
  make("fx_sym_boneshield", FX_TEXTURES.fx_sym_boneshield!, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(24, 24, 20);                                                                  // the round shield
    g.fillStyle(0xffffff, 0.5);
    g.fillRect(23, 6, 2, 36);                                                                  // its bands
    g.fillRect(6, 23, 36, 2);
    g.fillCircle(24, 24, 6);                                                                   // the boss
  });
  make("fx_chevron", FX_TEXTURES.fx_chevron!, (g, s) => {
    g.fillStyle(0xffffff, 0.45);
    g.fillTriangle(s / 2, 0, 2, 15, s - 2, 15);   // a soft rim round the head
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(s / 2, 3, 6, 14, s - 6, 14);   // the head
    g.fillRect(s / 2 - 2, 13, 4, s - 15);         // a thin shaft
  });
  make("fx_flame", FX_TEXTURES.fx_flame!, (g, s) => {
    g.fillStyle(0xffffff, 0.55);
    g.fillEllipse(s / 2, s * 0.68, s * 0.62, s * 0.56);
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(s / 2, 1, s * 0.24, s * 0.66, s * 0.76, s * 0.66);
    g.fillCircle(s / 2, s * 0.7, s * 0.24);
  });
  make("fx_bubble", FX_TEXTURES.fx_bubble!, (g, s) => {
    g.lineStyle(3, 0xffffff, 1);
    g.strokeCircle(s / 2, s / 2, s / 2 - 3);
    g.fillStyle(0xffffff, 0.35);
    g.fillCircle(s / 2, s / 2, s / 2 - 4);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(s * 0.36, s * 0.34, 2.5);
  });
  make("fx_drop", FX_TEXTURES.fx_drop!, (g, s) => {
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(s / 2, 1, s * 0.22, s * 0.6, s * 0.78, s * 0.6);
    g.fillCircle(s / 2, s * 0.64, s * 0.3);
  });
  make("fx_star", FX_TEXTURES.fx_star!, (g, s) => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? s / 2 - 1 : s * 0.2;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      pts.push({ x: s / 2 + r * Math.cos(a), y: s / 2 + r * Math.sin(a) });
    }
    g.fillStyle(0xffffff, 1);
    g.fillPoints(pts, true);
  });
  make("fx_streak", FX_TEXTURES.fx_streak!, (g, s) => {
    g.fillStyle(0xffffff, 0.45);
    g.fillTriangle(2, s / 2, s * 0.5, s / 2 - 5, s - 2, s / 2);
    g.fillTriangle(2, s / 2, s * 0.5, s / 2 + 5, s - 2, s / 2);
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(6, s / 2, s * 0.5, s / 2 - 2, s - 6, s / 2);
    g.fillTriangle(6, s / 2, s * 0.5, s / 2 + 2, s - 6, s / 2);
  });
  make("fx_shard", FX_TEXTURES.fx_shard!, (g, s) => {
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(1, s / 2 - 2, s - 1, s / 2, 1, s / 2 + 2);
  });
  make("fx_ball", FX_TEXTURES.fx_ball!, (g, s) => {
    g.fillStyle(0xffffff, 1);
    g.fillStyle(0xb0b0b0, 1);
    g.fillCircle(s / 2, s / 2, s / 2 - 2);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(s * 0.38, s * 0.36, s * 0.12); // the highlight stays the brightest part once tinted
  });
  make("fx_crescent", FX_TEXTURES.fx_crescent!, (g, s) => {
    g.lineStyle(9, 0xffffff, 1);
    g.beginPath();
    g.arc(s * 0.2, s / 2, s * 0.42, -1.15, 1.15);
    g.strokePath();
    g.lineStyle(4, 0xffffff, 0.5);
    g.beginPath();
    g.arc(s * 0.12, s / 2, s * 0.42, -1.0, 1.0);
    g.strokePath();
  });
  if (!scene.textures.exists("fx_beam")) {
    // layered rectangles, each narrower and starting lower than the last: the
    // light piles up down the middle and towards the ground
    const g = scene.add.graphics();
    const H = FX_TEXTURES.fx_beam!, W = BEAM_W, n = 14;
    for (let i = 0; i < n; i++) {
      const w = W * (1 - (i / n) * 0.9), top = H * 0.03 + (H * 0.22 * i) / n;
      g.fillStyle(0xffffff, 0.16);
      g.fillRect((W - w) / 2, top, w, H - top);
    }
    g.generateTexture("fx_beam", W, H);
    g.destroy();
  }
  // a ring of light in two halves, so one can pass before a fighter and the
  // other behind it: soft wide stroke under a bright thin one
  const halo = (key: string, from: number, to: number, peak: number) => make(key, FX_TEXTURES[key]!, (g, s) => {
    for (const [w, a] of [[16, 0.18 * peak], [9, 0.45 * peak], [4, peak]] as const) {
      g.lineStyle(w, 0xffffff, a);
      g.beginPath();
      g.arc(s / 2, s / 2, s / 2 - 10, from, to);
      g.strokePath();
    }
  });
  halo("fx_halo_front", 0, Math.PI, 1);
  halo("fx_halo_back", Math.PI, Math.PI * 2, 0.7);
  const makeWH = (key: string, draw: (g: GameObject, w: number, h: number) => void) => {
    if (scene.textures.exists(key)) return;
    const [w, h] = FX_CUTS[key]!;
    const g = scene.add.graphics();
    draw(g, w, h);
    g.generateTexture(key, w, h);
    g.destroy();
  };
  makeWH("fx_slash_diag", (g, w, h) => blade(g, [w * 0.1, h * 0.1], [w * 0.78, h * 0.22], [w * 0.9, h * 0.9], 9));
  makeWH("fx_slash_flat", (g, w, h) => blade(g, [w * 0.04, h * 0.62], [w * 0.5, h * 0.22], [w * 0.96, h * 0.62], 10));
  makeWH("fx_slash_cross", (g, w, h) => {
    blade(g, [w * 0.12, h * 0.12], [w * 0.72, h * 0.28], [w * 0.88, h * 0.88], 8);
    blade(g, [w * 0.88, h * 0.12], [w * 0.28, h * 0.28], [w * 0.12, h * 0.88], 8);
    softDisc(g, w / 2, w * 0.16, 10, 1);
  });
  makeWH("fx_rune", (g, w) => {
    const c = w / 2;
    for (const [r, lw, a] of [[c - 6, 5, 0.35], [c - 6, 2, 1], [c - 24, 2, 0.9]] as const) { g.lineStyle(lw, 0xffffff, a); g.strokeCircle(c, c, r); }
    // the glyphs round its rim: short ticks and dots, every ninth a long one
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2, r0 = c - 22, r1 = i % 9 === 0 ? c - 9 : c - 15;
      g.lineStyle(2, 0xffffff, 0.95);
      g.lineBetween(c + Math.cos(ang) * r0, c + Math.sin(ang) * r0, c + Math.cos(ang) * r1, c + Math.sin(ang) * r1);
    }
    // a six-pointed star inside, two triangles
    for (const off of [-Math.PI / 2, Math.PI / 2]) {
      const pts = [0, 1, 2].map((i) => ({ x: c + Math.cos(off + (i * 2 * Math.PI) / 3) * (c - 30), y: c + Math.sin(off + (i * 2 * Math.PI) / 3) * (c - 30) }));
      g.lineStyle(2.5, 0xffffff, 1);
      g.strokePoints(pts, true);
    }
    softDisc(g, c, c * 0.32, 10, 1);
  });
  make("fx_ring", FX_TEXTURES.fx_ring!, (g, s) => {
    g.lineStyle(7, 0xffffff, 1);
    g.strokeCircle(s / 2, s / 2, s / 2 - 6);
    g.lineStyle(3, 0xffffff, 0.45);
    g.strokeCircle(s / 2, s / 2, s / 2 - 14);
  });
}

export class SpellFx {
  scene: Scene;
  blend: number;
  pace: number;

  /** `blend` is the scene's one additive blend (spellVfx.js's header). */
  /** The stun indicator on each stunned fighter, by unit id - see syncStuns().
   *  `shown` is how long its stars have circled (paced); past STUN_SHOW_MS they
   *  are gone, and the entry stays, starless, until the stun does. */
  stuns = new Map<string, { stars: GameObject[]; turn: number; last: number; shown: number; unit: number }>();

  /** The element set every fighter shares (elementFx.ts): painted hits, motes, cuts and beams. */
  el: ElementFx;
  /** The monsters' own dark set (monsterFx.ts). */
  mon: MonsterFx;

  constructor(scene: Scene, blend: number) {
    this.scene = scene;
    this.blend = blend;
    /** The battle's speed for what is being drawn - see this file's header. */
    this.pace = 1;
    ensureFxTextures(scene);
    this.el = new ElementFx(this);
    this.mon = new MonsterFx(this);
  }

  /** A tinted image, additive unless `solid` - a solid shape keeps its own
   *  colour where two overlap, where additive ones sum towards white. */
  _image(key: string, x: number, y: number, depth: number, tint: number, solid = false): GameObject {
    const s = this.scene.add.image(x, y, key);
    s.setTint(tint);
    if (!solid) s.setBlendMode(this.blend);
    s.setDepth(depth);
    return s;
  }

  /** A one-off burst of particles, destroyed once the last one has died. */
  _burst(x: number, y: number, key: string, depth: number, config: BurstConfig, count: number, solid = false): GameObject {
    const p = this.pace;
    const life = config.lifespan;
    const paced: Record<string, unknown> = { ...config, emitting: false };
    if (!solid) paced.blendMode = this.blend;
    paced.lifespan = typeof life === "number" ? life / p : { min: life.min / p, max: life.max / p };
    for (const axis of ["speedX", "speedY"] as const) {
      const r = config[axis];
      if (r) paced[axis] = { min: r.min * p, max: r.max * p };
    }
    paced.gravityY = (config.gravityY ?? 0) * p * p;
    const sp = this.scene.add.particles(x, y, key, paced).setDepth(depth);
    sp.explode(count);
    const longest = typeof life === "number" ? life : life.max;
    this.scene.time.delayedCall(longest / p + 50, () => sp.destroy());
    return sp;
  }

  /**
   * A BURST OF A PAINTED PICTURE (round 9, the developer: "every shape drawn in code - stars, flamelets, drops,
   * sparks as geometric shapes, rings, lines - painted instead, formless, by element"): `n` of `name` flung as
   * `conf` says, each `px` across as it starts (its picture's long side) and `end` of that as it dies, in its own
   * colours, turning at random. False when the file is not there - the caller draws its own then.
   */
  _painted(name: PaintedName, x: number, y: number, depth: number, px: number, conf: BurstConfig, n: number, end = 0.4): boolean {
    const art = paintedArt(this.scene, name);
    if (!art) return false;
    const sc = px / Math.max(art.frameW, art.frameH);
    this._burst(x, y, art.key, depth, { rotate: { min: 0, max: 360 }, ...conf, scale: { start: sc, end: sc * end } } as BurstConfig, n, true);
    return true;
  }

  /**
   * A HEAL - the holy heal (the developer, round 3, after NosTale's): a blue
   * glowing circle under the feet, white rings rising round the fighter one
   * after another with white motes winding up the body in two strands, then
   * a light-violet pillar of light flaring up for a moment - and all of it
   * gone in under a second. Drawn only on a fighter the heal actually healed
   * (spellLooks.ts fxItemsFor: more than nothing, never on the dead).
   */
  heal(slot: Slot, deathKnight = false) {
    const p = this.pace, k = slot.k, S = FX_TEXTURES.fx_halo_front!, squash = 0.32;
    // round 9, the death knight's heal (`deathKnight`; everyone else's stays as it is): his painted rune on the
    // floor, painted souls and dark puffs rising from it - no drawn rings, halos, motes or pillar. The drawn heal
    // below without the files.
    const rune = deathKnight ? paintedArt(this.scene, "dk_rune") : null, soul = deathKnight ? paintedArt(this.scene, "dk_soul") : null;
    if (rune && soul) {
      const floor = this.scene.add.image(slot.gx, slot.footY, rune.key).setDepth(slot.depth - 1);
      const fs = (slot.bodyH * 1.5) / Math.max(rune.frameW, rune.frameH);
      floor.setScale(fs, fs * squash);
      floor.setAlpha(0);
      this.scene.tweens.add({ targets: floor, alpha: { from: 0, to: 1 }, duration: 140 / p, ease: "Sine.Out", yoyo: true, hold: 420 / p, onComplete: () => floor.destroy() });
      for (let i = 0; i < DK_HEAL_SOULS; i++) {
        const o = this.scene.add.image(slot.gx + (i / (DK_HEAL_SOULS - 1) - 0.5) * slot.bodyH * 0.6, slot.footY, soul.key).setDepth(slot.depth + 6);
        const s0 = (slot.bodyH * 0.4) / Math.max(soul.frameW, soul.frameH);
        o.setScale(s0);
        o.setAlpha(0);
        this.scene.tweens.add({
          targets: o, y: slot.footY - slot.bodyH * 1.1, alpha: { from: 0.95, to: 0 }, scale: s0 * 0.7,
          delay: (i * 110) / p, duration: 560 / p, ease: "Sine.Out", onComplete: () => o.destroy(),
        });
      }
      const r = slot.bodyH * 0.5;
      // 2026-10-11, the developer: "the death knight's little cloud too visible - formless and blending in": the dark
      // rising off him is the impact's smoke (impactVariety.ts), a different piece each, half seen; puff_dark without it
      const smoke = paintedArt(this.scene, "imp_smoke");
      if (smoke) {
        this._painted("imp_smoke", slot.gx, slot.footY - slot.bodyH * 0.1, slot.depth + 1, slot.bodyH * 0.45,
          { x: { min: -r, max: r }, lifespan: { min: 420, max: 680 }, speedY: { min: -130 * k, max: -50 * k }, alpha: { start: DK_SMOKE_ALPHA, end: 0 },
            frame: Array.from({ length: smoke.frames }, (_, i) => i) } as BurstConfig, 9, 1.2);
      } else {
        this._painted("puff_dark", slot.gx, slot.footY, slot.depth + 1, 22 * k,
          { x: { min: -r, max: r }, lifespan: { min: 380, max: 620 }, speedY: { min: -160 * k, max: -60 * k }, alpha: { start: 1, end: 0 } }, 14, 0.2);
      }
      return;
    }
    // the circle under the feet: a blue glow and two rings of light
    const disc = this._image("fx_glow", slot.gx, slot.footY, slot.depth - 1, HEAL_TINT.circle);
    disc.setScale((slot.bodyH * 1.4) / FX_TEXTURES.fx_glow!, (slot.bodyH * 1.4 * squash) / FX_TEXTURES.fx_glow!);
    const floor = [disc, ...[1.2, 0.8].map((f) => {
      const r = this._image("fx_ring", slot.gx, slot.footY, slot.depth - 1, HEAL_TINT.ring);
      const sc = (slot.bodyH * f) / FX_TEXTURES.fx_ring!;
      r.setScale(sc, sc * squash);
      return r;
    })];
    for (const o of floor) o.setAlpha(0);
    this.scene.tweens.add({
      targets: floor, alpha: 1, duration: 140 / p, ease: "Sine.Out",
      onComplete: () => this.scene.tweens.add({
        targets: floor, alpha: 0, delay: 420 / p, duration: 260 / p, ease: "Quad.In",
        onComplete: () => floor.forEach((o) => o.destroy()),
      }),
    });
    // white rings rising round the body, one after another: the far half behind it, the near half before it
    const w = (slot.bodyH * 0.95) / S;
    for (let i = 0; i < HEAL_RINGS; i++) {
      const halves = [
        this._image("fx_halo_back", slot.gx, slot.footY, slot.depth - 0.5, HEAL_TINT.spiral),
        this._image("fx_halo_front", slot.gx, slot.footY, slot.depth + 6, HEAL_TINT.spiral),
      ];
      for (const h of halves) { h.setScale(w, w * squash); h.setAlpha(0); }
      this.scene.tweens.add({
        targets: halves, y: slot.footY - slot.bodyH * 1.15, scaleX: w * 0.7, scaleY: w * 0.7 * squash,
        alpha: { from: 0.95, to: 0 }, delay: (i * 110) / p, duration: 520 / p, ease: "Sine.InOut",
        onComplete: () => halves.forEach((h) => h.destroy()),
      });
    }
    // white motes winding up the body in two strands - before it on the near side, behind it on the far
    const rx = slot.bodyH * 0.42, ry = rx * squash;
    for (let strand = 0; strand < 2; strand++) {
      for (let j = 0; j < HEAL_SPIRAL; j++) {
        const m = this._image("fx_soft", slot.gx, slot.footY, slot.depth + 6, HEAL_TINT.spiral);
        m.setScale(0.9 * k);
        m.setAlpha(0);
        this.scene.tweens.addCounter({
          from: 0, to: 1, delay: (j * 45) / p, duration: 600 / p, ease: "Sine.Out",
          onUpdate: (tw: GameObject) => {
            const v = tw.getValue();
            const ang = v * Math.PI * 3 + strand * Math.PI + j * 0.35;
            m.setPosition(slot.gx + rx * Math.cos(ang), slot.footY - v * slot.bodyH * 1.15 + ry * Math.sin(ang));
            m.setDepth(Math.sin(ang) > 0 ? slot.depth + 6 : slot.depth - 0.5);
            m.setAlpha(Math.sin(v * Math.PI));
          },
          onComplete: () => m.destroy(),
        });
      }
    }
    // a few blue motes off the circle
    const r = slot.bodyH * 0.5;
    this._burst(slot.gx, slot.footY, "fx_soft", slot.depth + 1, {
      x: { min: -r, max: r },
      lifespan: { min: 380, max: 620 },
      speedY: { min: -160 * k, max: -60 * k },
      scale: { start: 1.0 * k, end: 0.1 * k }, alpha: { start: 1, end: 0 },
      tint: [HEAL_TINT.ring, 0xffffff],
    }, 14);
    // then the light-violet pillar flares up for a moment
    this.pillar(slot, HEAL_TINT.pillar, 0.85, 0.8, 260 / p);
  }

  /**
   * LENA'S HOLY HEAL (spellLooks.ts HOLY_HEALERS, 2026-10-08, round 5, the
   * developer: "the column gone altogether; round every healed ally bold, thick
   * rings - the holy heal - in images of their own"): a rune circle of light
   * opening on the floor under the fighter, HOLY_RINGS bold rings of holy
   * light (the painted `heal_ring`, in its own colours) rising round the body
   * one after another - the far half behind it, the near half before it,
   * each widening a little as it climbs and fading over the head - a warm
   * glow on the body and golden sparkles rising. No pillar. Without the
   * painted rings, the drawn halos, thicker.
   */
  holyHeal(slot: Slot) {
    const p = this.pace, k = slot.k, squash = 0.3;
    const parts: GameObject[] = [];
    // the rune circle on the floor (painted heal_rune), else a gold ring of light
    const rune = paintedArt(this.scene, "heal_rune");
    const floor = rune ? this.scene.add.image(slot.gx, slot.footY, rune.key).setDepth(slot.depth - 1) : this._image("fx_ring", slot.gx, slot.footY, slot.depth - 1, HOLY_TINT.gold);
    const fs = (slot.bodyH * 1.35) / (rune ? Math.max(rune.frameW, rune.frameH) : FX_TEXTURES.fx_ring!);
    floor.setScale(fs * 0.6, fs * 0.6 * squash);
    floor.setAlpha(0);
    this.scene.tweens.add({ targets: floor, alpha: 1, scaleX: fs, scaleY: fs * squash, duration: 200 / p, ease: "Quad.Out" });
    this.scene.tweens.add({ targets: floor, alpha: 0, delay: 620 / p, duration: 280 / p, ease: "Quad.In", onComplete: () => floor.destroy() });
    // the rings, rising round the body: the far half behind it, the near half before it - each ring its own
    // width, tilt and turn of the picture (HOLY_RING_LOOK), the far half dimmer than the near: depth, not a stack
    const ring = paintedArt(this.scene, "heal_ring");
    const L = HOLY_RING_LOOK;
    for (let i = 0; i < HOLY_RINGS; i++) {
      const w0 = slot.bodyH * (L.w0[0] + Math.random() * (L.w0[1] - L.w0[0])), w1 = w0 * L.grow;
      const tilt = (Math.random() - 0.5) * 2 * L.tilt, flip = Math.random() < 0.5, lift = (Math.random() - 0.5) * L.wander * slot.bodyH;
      const halves = [true, false].map((back) => {
        if (ring) {
          const o = this.scene.add.image(slot.gx, slot.footY, ring.key).setDepth(back ? slot.depth - 0.5 : slot.depth + 6);
          // lit (round 8: "more yellow to white"): the ring's white-gold light added to what is under it, a glow
          o.setBlendMode(this.blend);
          // the top half of the picture is the ring's far side, the bottom its near side; a ring turned over
          // (flipX: another stretch of the brush in front) is still cut the same way
          o.setCrop(0, back ? 0 : ring.frameH / 2, ring.frameW, ring.frameH / 2);
          o.setFlipX(flip);
          o.setRotation(tilt);
          return { o, size: Math.max(ring.frameW, ring.frameH), a: back ? L.far : 1 };
        }
        const o = this._image(back ? "fx_halo_back" : "fx_halo_front", slot.gx, slot.footY, back ? slot.depth - 0.5 : slot.depth + 6, HOLY_TINT.gold);
        return { o, size: FX_TEXTURES.fx_halo_front! * 0.8, a: back ? L.far : 1 };
      });
      for (const { o, size } of halves) { o.setScale(w0 / size, (w0 / size) * squash); o.setAlpha(0); parts.push(o); }
      this.scene.tweens.addCounter({
        from: 0, to: 1, delay: (i * HOLY_RING_STAGGER_MS) / p, duration: HOLY_RING_MS / p, ease: "Sine.InOut",
        onUpdate: (tw: GameObject) => {
          const v = tw.getValue(), w = w0 + (w1 - w0) * v;
          for (const { o, size, a } of halves) {
            o.setPosition(slot.gx, slot.footY - v * slot.bodyH * 1.05 + lift);
            o.setScale(w / size, (w / size) * squash);
            o.setAlpha(a * (v < 0.15 ? v / 0.15 : v > 0.7 ? (1 - v) / 0.3 : 1));
          }
        },
        onComplete: () => halves.forEach(({ o }) => o.destroy()),
      });
    }
    // a warm glow on the body, and golden sparkles rising round it
    const glow = this._image("fx_glow", slot.x, slot.bodyY, slot.depth + 5, HOLY_TINT.glow);
    glow.setScale((slot.bodyH * 0.9) / FX_TEXTURES.fx_glow!, (slot.bodyH * 1.3) / FX_TEXTURES.fx_glow!);
    this.scene.tweens.add({ targets: glow, alpha: { from: 0.55, to: 0 }, duration: 700 / p, ease: "Sine.Out", onComplete: () => glow.destroy() });
    // round 9: the sparkles are painted light puffs; the drawn stars only without the file
    const r = slot.bodyH * 0.45;
    const rise = { x: { min: -r, max: r }, lifespan: { min: 500, max: 800 }, speedY: { min: -170 * k, max: -70 * k }, alpha: { start: 1, end: 0 } };
    if (!this._painted("puff_light", slot.gx, slot.footY, slot.depth + 6, 20 * k, rise, 16, 0.2)) {
      this._burst(slot.gx, slot.footY, "fx_star", slot.depth + 6, {
        ...rise, scale: { start: 0.9 * k, end: 0.1 * k }, rotate: { min: 0, max: 360 },
        tint: [0xffffff, HOLY_TINT.gold, HOLY_TINT.glow],
      }, 16);
    }
  }

  /**
   * A PILLAR of light standing on a fighter's feet and rising past its head -
   * the stretched glow, at least OLD_COLUMN_PX tall (times k), growing up
   * from the ground and fading. `widthFrac` narrows it for a second stat.
   */
  pillar(slot: Slot, tint: number, alpha: number, widthFrac: number, delay = 0) {
    const p = this.pace;
    const h = Math.max(OLD_COLUMN_PX * slot.k, slot.bodyH * 2.2) * 1.05;
    const sy = h / FX_TEXTURES.fx_beam!;
    // the coloured beam, and a thinner near-white core inside it
    const layers: [number, number, number][] = [[tint, 0.75 * widthFrac, alpha], [0xffffff, 0.3 * widthFrac, alpha * 0.8]];
    const beams = layers.map(([t, wf, a]) => {
      const b = this._image("fx_beam", slot.gx, slot.footY, slot.depth + 3, t);
      b.setOrigin(0.5, 1);
      b.setScale((slot.bodyH * wf) / BEAM_W, sy * 0.2);
      b.setAlpha(delay ? 0 : a);
      return b;
    });
    this.scene.tweens.add({
      targets: beams, scaleY: sy, duration: 160 / p, ease: "Quad.Out", delay,
      onStart: () => beams.forEach((b, i) => b.setAlpha(layers[i]![2])),
      onComplete: () => this.scene.tweens.add({
        targets: beams, alpha: 0, delay: 140 / p, duration: 320 / p, ease: "Quad.In",
        onComplete: () => beams.forEach((b) => b.destroy()),
      }),
    });
    return beams[0];
  }

  /**
   * A BUFF: a short ring opening at the feet and one small wave of arrows
   * rising past the body, both green whatever the stat (BUFF_ARROW_TINT,
   * round 5) - not the caster's element, so a buff reads the same from
   * anyone; only a pillar (a buff without its giver's symbols) keeps the
   * stat's colour (STAT_TINT). `nth` of `of` is this stat's place among the
   * stats raised on the same fighter at once: their arrows stand side by
   * side and their rings open to different widths.
   */
  buff(slot: Slot, stat: Stat, nth = 0, of = 1, symbols: readonly string[] | null = null, symbolCount = BUFF_SYMBOLS_N) {
    const p = this.pace, k = slot.k;
    const tint = STAT_TINT[stat] ?? 0xffffff;
    // the giver's symbols circling the fighter, once for all the stats it raised;
    // without symbols, a pillar of the stat's light, as tall as the old column - a second stat's narrower
    if (symbols?.length) { if (nth === 0) this.buffSymbols(slot, symbols, symbolCount); }
    else this.pillar(slot, tint, 0.75, 1 - 0.3 * nth);
    // round 9: the painted arrows over the head, no ring at the feet; the drawn ring and chevrons only without the file
    if (this._paintedArrows(slot, "buff_arrow", -1, nth)) return;
    const ring = this._image("fx_ring", slot.gx, slot.footY, slot.depth - 1, BUFF_ARROW_TINT);
    // a second stat's ring opens wider, so two rings never lie on one line
    const r0 = (slot.bodyH * 0.35) / FX_TEXTURES.fx_ring!, r1 = (slot.bodyH * (1.1 + 0.25 * nth)) / FX_TEXTURES.fx_ring!;
    ring.setScale(r0, r0 * 0.375);
    this.scene.tweens.add({
      targets: ring, scaleX: r1, scaleY: r1 * 0.375, alpha: { from: 0.95, to: 0 },
      duration: 360 / p, ease: "Quad.Out", onComplete: () => ring.destroy(),
    });
    // one small wave of BUFF_ARROWS green arrows (ARROW_WAVE_*), up across
    // the chest; a second stat's arrows stand between the first's
    const per = BUFF_ARROWS, of_ = Math.max(1, of), n = per * of_;
    const width = slot.bodyH * 0.6;
    const scale = ((symbols?.length ? BUFF_ARROW_PX_UNDER : BUFF_ARROW_PX) / FX_TEXTURES.fx_chevron!) * k;
    const y0 = slot.footY - slot.bodyH * 0.5;
    for (let j = 0; j < per; j++) {
      const at = (j * of_ + nth + 0.5) / n - 0.5;
      const a = this._image("fx_chevron", slot.x + at * width, y0, slot.depth + 6, BUFF_ARROW_TINT, true);
      a.setScale(scale);
      a.setAlpha(0);
      this.scene.tweens.add({
        targets: a,
        y: y0 - slot.bodyH * ARROW_WAVE_TRAVEL,
        alpha: { from: ARROW_WAVE_ALPHA, to: 0 },
        delay: (j * ARROW_WAVE_STAGGER_MS) / p,
        duration: ARROW_WAVE_MS / p,
        ease: "Quad.Out",
        onStart: () => a.setAlpha(ARROW_WAVE_ALPHA),
        onComplete: () => a.destroy(),
      });
    }
  }

  /**
   * A buff's or a debuff's PAINTED ARROWS (round 9): PAINTED_ARROWS of `name`
   * in their own colours, each at its spot over the head (PAINTED_ARROW_SPOTS),
   * moving PAINTED_ARROW_TRAVEL of a body height - `dir` -1 up, 1 down - and
   * fading out; a second stat's (`nth`) a little aside and later. False
   * without the file.
   */
  _paintedArrows(slot: Slot, name: "buff_arrow" | "debuff_arrow", dir: -1 | 1, nth: number): boolean {
    const art = paintedArt(this.scene, name);
    if (!art) return false;
    const p = this.pace, h = slot.bodyH;
    const sc = (PAINTED_ARROW_PX * slot.k) / art.frameH;
    for (const spot of PAINTED_ARROW_SPOTS.slice(0, PAINTED_ARROWS)) {
      const start = dir < 0 ? PAINTED_ARROW_START : PAINTED_DEBUFF_START;
      const x = slot.x + (spot.x + 0.12 * nth) * h, y = slot.footY - (start + spot.y) * h;
      const a = this.scene.add.image(x, y, art.key).setDepth(slot.depth + 6);
      a.setScale(sc);
      a.setAlpha(0);
      this.scene.tweens.add({
        targets: a, y: y + dir * h * PAINTED_ARROW_TRAVEL, alpha: { from: ARROW_WAVE_ALPHA, to: 0 },
        delay: (spot.ms + 60 * nth) / p, duration: ARROW_WAVE_MS / p, ease: dir < 0 ? "Quad.Out" : "Quad.In",
        onStart: () => a.setAlpha(ARROW_WAVE_ALPHA), onComplete: () => a.destroy(),
      });
    }
    return true;
  }

  /**
   * A BUFF'S SYMBOLS (spellLooks.ts BUFF_SYMBOLS): BUFF_SYMBOLS_N of `keys`,
   * taken in turn, circling the fighter's waist on a flat ring - before it on
   * the near side, behind it on the far - each over a soft glow, rocking as it
   * goes; they fade in, go round about one and a quarter times in
   * BUFF_ORBIT_MS (paced) and fade out.
   */
  buffSymbols(slot: Slot, keys: readonly string[], n = BUFF_SYMBOLS_N) {
    const p = this.pace, k = slot.k;
    const cy = slot.footY - slot.bodyH * 0.55, rx = slot.bodyH * 0.55, ry = rx * 0.35;
    for (let i = 0; i < n; i++) {
      const key = keys[i % keys.length]!;
      const glow = this._image("fx_soft", slot.gx, cy, slot.depth + 5, 0xffe9a8);
      glow.setScale(1.9 * k);
      // a painted symbol when its file is there (paintedVfx.ts): its own colours, as big as the drawn one
      const name = buffArtOf(key);
      const art = name ? paintedArt(this.scene, name) : null;
      const sym = art
        ? this._image(art.key, slot.gx, cy, slot.depth + 6, 0xffffff, true)
        : this._image(key, slot.gx, cy, slot.depth + 6, SYMBOL_TINT[key] ?? 0xffffff, true);
      sym.setScale(art ? (BUFF_SYMBOL_PX * k) / Math.max(art.frameW, art.frameH) : (BUFF_SYMBOL_PX / FX_TEXTURES[key]!) * k);
      glow.setAlpha(0);
      sym.setAlpha(0);
      this.scene.tweens.addCounter({
        from: 0, to: 1, duration: BUFF_ORBIT_MS / p, ease: "Linear",
        onUpdate: (tw: GameObject) => {
          const v = tw.getValue();
          const a = (i / n + v * 1.25) * Math.PI * 2;
          const x = slot.gx + rx * Math.cos(a), y = cy + ry * Math.sin(a);
          const near = Math.sin(a) > 0;
          const alpha = v < 0.15 ? v / 0.15 : v > 0.75 ? (1 - v) / 0.25 : 1;
          sym.setPosition(x, y);
          glow.setPosition(x, y);
          sym.setDepth(near ? slot.depth + 6 : slot.depth - 0.5);
          glow.setDepth(near ? slot.depth + 5 : slot.depth - 0.6);
          sym.setRotation(Math.sin(a * 2) * 0.25);
          sym.setAlpha(alpha);
          glow.setAlpha(alpha * 0.6);
        },
        onComplete: () => { sym.destroy(); glow.destroy(); },
      });
    }
  }

  /**
   * A DEBUFF: the mirror of a buff - a ring closing in at the feet and one
   * small wave of arrows falling across the chest, both red whatever the stat
   * (DEBUFF_ARROW_TINT, round 5). Drawn solid, not additive: it takes light
   * away rather than adding it. `nth` of `of` as for buff().
   */
  debuff(slot: Slot, _stat: Stat, nth = 0, of = 1) {
    // `_stat`: every debuff looks alike now - red - whatever it lowers (round 5)
    const p = this.pace, k = slot.k;
    // round 9: the painted arrows (red, pointing down) falling from over the head, no ring at the feet
    if (this._paintedArrows(slot, "debuff_arrow", 1, nth)) return;
    const ring = this._image("fx_ring", slot.gx, slot.footY, slot.depth - 1, DEBUFF_ARROW_TINT, true);
    const r0 = (slot.bodyH * (0.85 + 0.22 * nth)) / FX_TEXTURES.fx_ring!, r1 = (slot.bodyH * 0.22) / FX_TEXTURES.fx_ring!;
    ring.setScale(r0, r0 * 0.375);
    ring.setAlpha(0.9);
    this.scene.tweens.add({
      targets: ring, scaleX: r1, scaleY: r1 * 0.375, alpha: { from: 0.9, to: 0 },
      duration: 380 / p, ease: "Quad.In", onComplete: () => ring.destroy(),
    });
    // one small wave of DEBUFF_ARROWS red arrows (ARROW_WAVE_*), down across the chest
    const n = DEBUFF_ARROWS * Math.max(1, of), width = slot.bodyH * 0.6;
    const y0 = slot.footY - slot.bodyH * 0.7;
    for (let j = 0; j < DEBUFF_ARROWS; j++) {
      const at = (j * Math.max(1, of) + nth + 0.5) / n - 0.5;
      const a = this._image("fx_arrow", slot.x + at * width, y0, slot.depth + 6, DEBUFF_ARROW_TINT, true);
      a.setScale(DEBUFF_ARROW_SCALE * k);
      a.setFlipY(true); // pointing down
      a.setAlpha(0);
      this.scene.tweens.add({
        targets: a,
        y: y0 + slot.bodyH * ARROW_WAVE_TRAVEL,
        alpha: { from: ARROW_WAVE_ALPHA, to: 0 },
        delay: (j * ARROW_WAVE_STAGGER_MS) / p,
        duration: ARROW_WAVE_MS / p,
        ease: "Quad.In",
        onStart: () => a.setAlpha(ARROW_WAVE_ALPHA),
        onComplete: () => a.destroy(),
      });
    }
  }

  /**
   * A DAMAGE-OVER-TIME TICK, drawn with its number: a burn is flame tongues
   * licking up the body, a poison green bubbles rising off it, a bleed drops
   * falling from it. Short - a tick is a beat of its own.
   */
  tick(slot: Slot, tick: Tick) {
    const k = slot.k;
    const look = TICK_LOOK[tick];
    const w = slot.bodyH * 0.26;
    // round 9: each tick painted - a burn painted flame tongues (upright) and fire puffs, a poison the monsters'
    // painted poison, a bleed the painted blood; the drawn flames, bubbles and drops only without the files
    if (look.shape === "flame") {
      const lick = { x: { min: -w, max: w }, y: { min: -slot.bodyH * 0.25, max: slot.bodyH * 0.1 }, lifespan: { min: 260, max: 420 },
        speedY: { min: -150 * k, max: -80 * k }, speedX: { min: -10 * k, max: 10 * k }, alpha: { start: 1, end: 0 } };
      if (this._painted("flame_lick", slot.x, slot.footY - slot.bodyH * 0.25, slot.depth + 6, 34 * k, { ...lick, rotate: 0 }, 6, 0.3)) {
        this._painted("puff_fire", slot.x, slot.footY - slot.bodyH * 0.25, slot.depth + 5, 22 * k, lick, 5, 0.3);
      } else {
        this._burst(slot.x, slot.footY - slot.bodyH * 0.25, "fx_flame", slot.depth + 6, { ...lick, scale: { start: 0.95 * k, end: 0.2 * k }, tint: look.tint }, 9);
      }
    } else if (look.shape === "bubble") {
      const rise = { x: { min: -w, max: w }, y: { min: -slot.bodyH * 0.2, max: slot.bodyH * 0.2 }, lifespan: { min: 320, max: 520 },
        speedY: { min: -90 * k, max: -40 * k }, speedX: { min: -12 * k, max: 12 * k }, alpha: { start: 1, end: 0 } };
      if (!this._painted("mon_poison", slot.x, slot.bodyY + slot.bodyH * 0.1, slot.depth + 6, 22 * k, rise, 8, 1.4)) {
        this._burst(slot.x, slot.bodyY + slot.bodyH * 0.1, "fx_bubble", slot.depth + 6, { ...rise, scale: { start: 0.5 * k, end: 1.0 * k }, tint: look.tint }, 10);
      }
    } else {
      // blood is drawn solid: additive red on a dark floor reads as a light
      const drip = { x: { min: -w * 0.8, max: w * 0.8 }, y: { min: -slot.bodyH * 0.15, max: slot.bodyH * 0.1 }, lifespan: { min: 300, max: 460 },
        speedY: { min: 10 * k, max: 60 * k }, speedX: { min: -30 * k, max: 30 * k }, gravityY: 700 * k, alpha: { start: 1, end: 0.2 } };
      // the painted blood tinted its tick's red: small, its pale splash rims read tan on a dark body (round 9's captures)
      if (!this._painted("bleed", slot.x, slot.bodyY - slot.bodyH * 0.05, slot.depth + 6, BLEED_PX * k, { ...drip, rotate: 0, tint: look.tint }, 8, 0.6)) {
        this._burst(slot.x, slot.bodyY - slot.bodyH * 0.05, "fx_drop", slot.depth + 6, { ...drip, scale: { start: 0.75 * k, end: 0.45 * k }, tint: look.tint }, 9, true);
      }
    }
  }

  /**
   * THE STUN INDICATOR: stars circling the head of every fighter shown
   * stunned, for as long as it is - added when its stun pill appears, gone
   * with the pill or the fighter. Called every frame with the scene's units
   * (`stunned` comes from what the battle shows, Battle.svelte spriteUnits);
   * `slotOf` answers where a fighter is now. The stars turn once per
   * STUN_TURN_MS at 1x, faster at a faster battle, and pass in front of the
   * head and behind it. They circle for STUN_SHOW_MS and are gone; the stun's
   * pill says the rest. A new stun, once this one is over, brings them back.
   */
  syncStuns(units: readonly { id: string; dead?: boolean; stunned?: boolean }[], slotOf: (id: string) => Slot | null, now: number) {
    const want = new Map<string, Slot>();
    for (const u of units) {
      if (!u.stunned || u.dead) continue;
      const slot = slotOf(u.id);
      if (slot) want.set(u.id, slot);
    }
    for (const [id, st] of this.stuns) {
      if (want.has(id)) continue;
      for (const s of st.stars) s.destroy();
      this.stuns.delete(id);
    }
    for (const [id, slot] of want) {
      let st = this.stuns.get(id);
      if (!st) {
        const stars = [];
        const art = paintedArt(this.scene, "stun_star");
        for (let i = 0; i < (art ? STUN_STARS_PAINTED : STUN_STARS); i++) {
          stars.push(art ? this.scene.add.image(slot.x, slot.bodyY, art.key).setDepth(slot.depth + 7) : this._image("fx_star", slot.x, slot.bodyY, slot.depth + 7, STUN_TINT));
        }
        st = { stars, turn: 0, last: now, shown: 0, unit: art ? STUN_STAR_PX / Math.max(art.frameW, art.frameH) : 1 };
        this.stuns.set(id, st);
      }
      st.turn += ((now - st.last) * this.pace) / STUN_TURN_MS;
      st.shown += (now - st.last) * this.pace;
      st.last = now;
      if (st.shown >= STUN_SHOW_MS) {
        for (const s of st.stars) s.destroy();
        st.stars = [];
        continue;
      }
      // round the head itself: just above it is where the HP bar sits, over the canvas
      const cx = slot.x, cy = slot.bodyY - slot.bodyH * 0.4;
      const rx = slot.bodyH * 0.22, ry = rx * 0.35;
      st.stars.forEach((s, i) => {
        const a = (st!.turn + i / st!.stars.length) * Math.PI * 2;
        const front = Math.sin(a) > 0;
        s.setPosition(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
        s.setScale((front ? 1.1 : 0.85) * slot.k * st!.unit);
        s.setRotation(a * 1.5);
        s.setDepth(front ? slot.depth + 7 : slot.depth - 0.5);
      });
    }
  }

  // --- how a blow lands, by what struck it (spellLooks.ts IMPACT_KIND) ----

  /**
   * THE AFTER-SPLASH (spellLooks.ts AFTER_SPLASH, SPLASH_LOOK): a short burst
   * of the attacker's `element` off the struck body, `power` strong (0..1.3:
   * how many pieces, how big, how far), away from the side the blow came
   * from. Nothing for an element with no look or no power.
   */
  afterSplash(slot: Slot, element: string | null, tint: number, power: number, fromLeft = true, own: OwnHit | null = null) {
    if (power <= 0) return;
    // the painted element set when its file is there (elementFx.ts, 2026-10-08): an arrow's small,
    // a blade's middle, a fist's large - or the striker's own (round 8: Hanca's cannonball)
    const size: FxSize = power >= 0.95 ? "l" : power >= 0.6 ? "m" : "s";
    if (this.el.hit(slot, element, size, fromLeft, power, own)) return;
    const look = element ? SPLASH_LOOK[element] : undefined;
    if (!look) return;
    const p = this.pace, k = slot.k * (0.6 + 0.4 * Math.min(1.3, power)), dir = fromLeft ? 1 : -1;
    const n = (base: number) => Math.max(2, Math.round(base * power));
    const x = slot.x + dir * slot.bodyH * 0.08, y = slot.bodyY;
    const out = { min: dir > 0 ? -60 * k : -260 * k, max: dir > 0 ? 260 * k : 60 * k };
    if (look === "sparks") {
      this._burst(x, y, "fx_soft", slot.depth + 7, {
        lifespan: { min: 220, max: 420 }, speedX: out, speedY: { min: -240 * k, max: 40 * k }, gravityY: 300 * k,
        scale: { start: 0.8 * k, end: 0 }, alpha: { start: 1, end: 0 }, tint: [0xfff0a0, tint],
      }, n(16));
      this._burst(x, y, "fx_flame", slot.depth + 7, {
        x: { min: -slot.bodyH * 0.15, max: slot.bodyH * 0.15 },
        lifespan: { min: 260, max: 420 }, speedY: { min: -150 * k, max: -70 * k },
        scale: { start: 1.1 * k, end: 0.2 * k }, alpha: { start: 1, end: 0 }, tint,
      }, n(6));
    } else if (look === "drops") {
      this._burst(x, y, "fx_drop", slot.depth + 7, {
        lifespan: { min: 300, max: 480 }, speedX: out, speedY: { min: -260 * k, max: -60 * k }, gravityY: 900 * k,
        scale: { start: 1.2 * k, end: 0.5 * k }, alpha: { start: 1, end: 0 }, tint: [0xffffff, tint],
      }, n(14));
    } else if (look === "shards") {
      this._burst(x, y, "fx_shard", slot.depth + 7, {
        lifespan: { min: 240, max: 400 }, speedX: { min: -280 * k, max: 280 * k }, speedY: { min: -260 * k, max: 120 * k },
        scale: { start: 1.6 * k, end: 0.4 * k }, alpha: { start: 1, end: 0 }, rotate: { min: 0, max: 360 }, tint: [0xffffff, tint],
      }, n(12));
    } else if (look === "whirl") {
      for (let i = 0; i < n(2); i++) {
        const c = this._image("fx_crescent", x, y, slot.depth + 7, tint);
        c.setScale(0.7 * k, 1.0 * k);
        c.setRotation(i * Math.PI);
        this.scene.tweens.add({
          targets: c, rotation: i * Math.PI + dir * Math.PI * 2.5, scaleX: 1.2 * k, scaleY: 1.6 * k, alpha: { from: 0.9, to: 0 },
          duration: 380 / p, ease: "Quad.Out", onComplete: () => c.destroy(),
        });
      }
      this._burst(x, y, "fx_soft", slot.depth + 6, {
        lifespan: { min: 260, max: 400 }, speedX: out, speedY: { min: -120 * k, max: 60 * k },
        scale: { start: 0.9 * k, end: 0 }, alpha: { start: 0.8, end: 0 }, tint,
      }, n(8));
    } else if (look === "stones") {
      this._burst(x, y, "fx_ball", slot.depth + 7, {
        lifespan: { min: 320, max: 500 }, speedX: out, speedY: { min: -240 * k, max: -80 * k }, gravityY: 1000 * k,
        scale: { start: 0.45 * k, end: 0.35 * k }, alpha: { start: 1, end: 0.6 }, tint: darken(tint, 0.8),
      }, n(9), true);
      this._burst(slot.gx, slot.footY - 2, "fx_soft", slot.depth + 1, {
        x: { min: -slot.bodyH * 0.2, max: slot.bodyH * 0.2 },
        lifespan: { min: 340, max: 520 }, speedX: { min: -120 * k, max: 120 * k }, speedY: { min: -50 * k, max: -10 * k },
        scale: { start: 1.3 * k, end: 2.3 * k }, alpha: { start: 0.7, end: 0 }, tint: 0xb8a586,
      }, n(10), true);
    } else if (look === "discharge") {
      for (let i = 0; i < n(4); i++) {
        const z = this._image("fx_streak", x, y, slot.depth + 7, i % 2 ? 0xffffff : tint);
        z.setOrigin(0, 0.5);
        z.setRotation((i * 2.4) % (Math.PI * 2));
        z.setScale(0.55 * k, 0.6 * k);
        this.scene.tweens.add({
          targets: z, alpha: { from: 1, to: 0 }, scaleX: 0.9 * k, duration: 160 / p, delay: (i * 30) / p, repeat: 1, yoyo: true,
          ease: "Stepped", onComplete: () => z.destroy(),
        });
      }
    } else if (look === "flare") {
      const g = this._image("fx_glow", x, y, slot.depth + 7, tint);
      g.setScale((slot.bodyH * 0.9 * k) / FX_TEXTURES.fx_glow!);
      this.scene.tweens.add({ targets: g, alpha: { from: 1, to: 0 }, duration: 260 / p, ease: "Quad.Out", onComplete: () => g.destroy() });
      for (let i = 0; i < n(6); i++) {
        const r = this._image("fx_streak", x, y, slot.depth + 7, 0xffffff);
        r.setOrigin(0, 0.5);
        r.setRotation((i / n(6)) * Math.PI * 2);
        r.setScale(0.2 * k, 0.5 * k);
        this.scene.tweens.add({ targets: r, scaleX: 0.8 * k, alpha: { from: 1, to: 0 }, duration: 280 / p, ease: "Quad.Out", onComplete: () => r.destroy() });
      }
    } else {
      this._burst(x, y, "fx_soft", slot.depth + 7, {
        lifespan: { min: 360, max: 560 }, speedX: out, speedY: { min: -90 * k, max: 50 * k },
        scale: { start: 1.6 * k, end: 2.4 * k }, alpha: { start: 0.85, end: 0 }, tint: darken(tint, 0.35),
      }, n(12), true);
    }
  }

  /**
   * BLUNT: a short squashed flash where it struck and dust kicked up along
   * the ground at the feet - no flame, no ring: nothing burned.
   */
  blunt(slot: Slot, tint: number, crit = false) {
    const p = this.pace, k = slot.k * (crit ? 1.35 : 1);
    const flash = this._image("fx_glow", slot.x, slot.bodyY, slot.depth + 6, tint);
    flash.setScale((slot.bodyH * 0.8 * (crit ? 1.35 : 1)) / FX_TEXTURES.fx_glow!, (slot.bodyH * 0.55) / FX_TEXTURES.fx_glow!);
    this.scene.tweens.add({ targets: flash, alpha: { from: 1, to: 0 }, duration: 240 / p, ease: "Quad.Out", onComplete: () => flash.destroy() });
    const core = this._image("fx_soft", slot.x, slot.bodyY, slot.depth + 7, 0xffffff);
    core.setScale(1.6 * k);
    this.scene.tweens.add({ targets: core, alpha: { from: 1, to: 0 }, scale: 2.6 * k, duration: 160 / p, onComplete: () => core.destroy() });
    const w = slot.bodyH * 0.2;
    // the dust (round 9): painted dust clouds kicked up, growing as they settle; drawn dots only without the file
    const dust = { x: { min: -w, max: w }, lifespan: { min: 340, max: 520 }, speedX: { min: -150 * k, max: 150 * k }, speedY: { min: -55 * k, max: -12 * k }, gravityY: 110 * k, alpha: { start: 0.8, end: 0 } };
    if (this._painted("puff_earth", slot.gx, slot.footY - 2, slot.depth + 1, slot.bodyH * 0.16 * k, dust, crit ? 14 : 10, 1.8)) return;
    this._burst(slot.gx, slot.footY - 2, "fx_soft", slot.depth + 1, {
      ...dust,
      scale: { start: 1.2 * k, end: 2.2 * k },
      tint: 0xc2ad8a,
    }, crit ? 20 : 14, true);
  }

  /**
   * PIERCE: a small bright puncture and splinters out the FAR side - the
   * point went through, away from the one who loosed it.
   */
  pierce(slot: Slot, fromLeft: boolean, tint: number, crit = false, element: string | null = null) {
    const p = this.pace, k = slot.k * (crit ? 1.35 : 1);
    const hole = this._image("fx_soft", slot.x, slot.bodyY, slot.depth + 6, 0xffffff);
    hole.setScale(2.2 * k);
    this.scene.tweens.add({ targets: hole, alpha: { from: 1, to: 0 }, scale: 0.6 * k, duration: 240 / p, onComplete: () => hole.destroy() });
    const dir = fromLeft ? 1 : -1;
    // out the far side (round 9): the shooter's element in painted puffs, not drawn splinters
    const out = { lifespan: { min: 220, max: 340 }, speedX: { min: dir > 0 ? 180 * k : -380 * k, max: dir > 0 ? 380 * k : -180 * k }, speedY: { min: -90 * k, max: 90 * k }, alpha: { start: 1, end: 0 } };
    const puff = `puff_${element && element in ELEMENT_BITS ? element : "light"}` as PaintedName;
    if (this._painted(puff, slot.x, slot.bodyY, slot.depth + 6, slot.bodyH * 0.14 * k, out, crit ? 9 : 6)) return;
    return this._burst(slot.x, slot.bodyY, "fx_shard", slot.depth + 6, {
      ...out,
      scale: { start: 1.5 * k, end: 0.4 * k },
      rotate: dir > 0 ? 0 : 180,
      tint,
    }, crit ? 12 : 8);
  }

  /**
   * A CHARGE at the bow (spellLooks.ts CHARGE_SKILLS): a glow of the element
   * swelling at `at`, rings closing in on it one after another and a bright
   * core, for as long as the take winds up. Returns its release: the shot has
   * left - a flash, and it is gone. Gone on its own after `maxMs` (paced) if
   * the shot never comes.
   */
  charge(at: { x: number; y: number; k: number; depth: number }, tint: number, maxMs = 1600, element: string | null = null): { release: () => void } {
    const p = this.pace, k = at.k, d = at.depth + 7;
    // smaller (2026-10-08, the developer: "the charge's ring smaller"): CHARGE_SIZE of what it was
    const c = CHARGE_SIZE;
    const glow = this._image("fx_glow", at.x, at.y, d, tint);
    glow.setScale(0.15 * k * c);
    const core = this._image("fx_soft", at.x, at.y, d + 1, 0xffffff);
    core.setScale(0.6 * k * c);
    const parts: GameObject[] = [glow, core];
    this.scene.tweens.add({ targets: glow, scale: 0.75 * k * c, duration: 700 / p, ease: "Sine.Out" });
    this.scene.tweens.add({ targets: core, scale: 1.6 * k * c, alpha: { from: 0.6, to: 1 }, duration: 700 / p, ease: "Sine.In" });
    // closing in on it (round 9: painted puffs of the element drawn in from round it, three waves, in place of the
    // drawn rings); the drawn rings only without the file
    const puff = paintedArt(this.scene, `puff_${element && element in ELEMENT_BITS ? element : "light"}` as PaintedName);
    for (let i = 0; i < 3; i++) {
      if (puff) {
        for (let j = 0; j < CHARGE_PUFFS; j++) {
          const a = (j / CHARGE_PUFFS) * Math.PI * 2 + i * 0.4, r = 46 * k * c;
          const o = this.scene.add.image(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r, puff.key).setDepth(d);
          const s0 = (16 * k * c) / Math.max(puff.frameW, puff.frameH);
          o.setScale(s0);
          o.setRotation(Math.random() * Math.PI * 2);
          o.setAlpha(0);
          parts.push(o);
          this.scene.tweens.add({
            targets: o, x: at.x, y: at.y, scale: s0 * 0.4, alpha: { from: 0.95, to: 0.2 }, delay: (i * 200) / p, duration: 360 / p,
            ease: "Quad.In", repeat: 2, onStart: () => o.setAlpha(0.95), onRepeat: () => { o.setPosition(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r); o.setScale(s0); },
          });
        }
        continue;
      }
      const ring = this._image("fx_ring", at.x, at.y, d, tint);
      ring.setScale(0.9 * k * c);
      ring.setAlpha(0);
      parts.push(ring);
      this.scene.tweens.add({
        targets: ring, scale: 0.12 * k * c, alpha: { from: 0.95, to: 0.2 }, delay: (i * 200) / p, duration: 360 / p,
        ease: "Quad.In", repeat: 2, onStart: () => ring.setAlpha(0.95),
      });
    }
    let done = false;
    const release = () => {
      if (done) return;
      done = true;
      for (const o of parts) o.destroy();
      const flash = this._image("fx_glow", at.x, at.y, d, tint);
      flash.setScale(0.5 * k);
      this.scene.tweens.add({ targets: flash, scale: 1.3 * k, alpha: { from: 1, to: 0 }, duration: 160 / p, ease: "Quad.Out", onComplete: () => flash.destroy() });
    };
    this.scene.time.delayedCall(maxMs / p, () => { if (!done) { done = true; for (const o of parts) o.destroy(); } });
    return { release };
  }

  /**
   * HANCA'S CANNONBALL: a puff of smoke at the muzzle, a dark iron ball on a
   * low arc and a smoke trail behind it, over `duration` ms (already paced -
   * the same fixed flight time a spell's shot takes, so an AoE lands as one).
   * Solid, not additive: iron and smoke do not glow. `trailTint`, for an
   * elemental variant's shot (2026-10-07): the trail it drags is its
   * element's, and glows - the ball stays iron, the muzzle smoke grey.
   * `element` (2026-10-08): its painted motes for a trail when the file is
   * there, for every shot (elementFx.ts); `ballScale` its size at k = 1.
   */
  cannonball(from: { x: number; y: number; k: number; depth: number }, to: { x: number; y: number; k: number; depth: number },
    duration: number, onArrive: () => void, trailTint: number | null = null, trailElement: string | null = null, ballScale = 0.85) {
    const k = from.k;
    // the shot's smoke at the muzzle and the ball itself painted (round 9: mon_smoke, cannonball); drawn only without the files
    const muzzle = { lifespan: { min: 260, max: 420 }, speedX: { min: -40 * k, max: 40 * k }, speedY: { min: -60 * k, max: -10 * k }, alpha: { start: 0.7, end: 0 } };
    if (!this._painted("mon_smoke", from.x, from.y, from.depth + 5, 34 * k, muzzle, 6, 1.9)) {
      this._burst(from.x, from.y, "fx_soft", from.depth + 5, { ...muzzle, scale: { start: 1.4 * k, end: 2.6 * k }, tint: CANNON_TINT.smoke }, 8, true);
    }
    const iron = paintedArt(this.scene, "cannonball");
    const ball = iron ? this.scene.add.image(from.x, from.y, iron.key).setDepth(from.depth + 6) : this._image("fx_ball", from.x, from.y, from.depth + 6, CANNON_TINT.ball, true);
    // as big as the drawn ball was (FX_TEXTURES.fx_ball px at ballScale), the painted one's ball filling most of its picture
    const ballUnit = iron ? (FX_TEXTURES.fx_ball! / (Math.max(iron.frameW, iron.frameH) * CANNONBALL_FILL)) : 1;
    ball.setScale(ballScale * k * ballUnit);
    // ITS WAKE (2026-10-11, the developer: "a formless, irregular trail of the element behind the shot"): its
    // element's puffs and wisps left on the air along the way (elementFx.ts wake) - no motes, no streak
    const wake = trailElement && paintedArt(this.scene, `puff_${trailElement}` as PaintedName)
      ? this.el.wake(from.x, from.y, trailElement, { k, depth: from.depth + 4, width: 34 * k * ballScale }) : null;
    // the trail without it: its element's painted motes when there are (elementFx.ts, 2026-10-08, the developer: "a
    // trail of the element instead of plain smoke"), else smoke - an elemental variant's tinted
    const painted = wake ? null : this.el.trail(ball, trailElement, k, from.depth + 5, ballScale > 1 ? "l" : "m");
    const smoke = wake ? null : painted ?? this.scene.add.particles(0, 0, "fx_soft", {
      lifespan: 300 / this.pace, frequency: 18 / this.pace,
      scale: { start: 1.3 * k, end: 2.4 * k }, alpha: { start: 0.75, end: 0 },
      tint: trailTint ?? CANNON_TINT.smoke,
      ...(trailTint != null ? { blendMode: this.blend } : {}),
    }).setDepth(from.depth + 5);
    if (smoke && !painted) smoke.startFollow(ball);
    // and its element's streak behind it (round 5, elementFx.ts streak) - every shot's, as its painted motes are; the wake in its place
    const streak = wake ?? (trailElement ? this.el.streak(from.x, from.y, trailElement, { k, depth: from.depth + 4, len: 120 * k, width: 30 * k * ballScale }) : null);
    let bx = from.x, by = from.y;
    const dx = to.x - from.x, dy = to.y - from.y, arc = Math.hypot(dx, dy) * CANNON_ARC;
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Sine.InOut",
      onUpdate: (tw: GameObject) => {
        const t = tw.getValue();
        ball.setPosition(from.x + dx * t, from.y + dy * t - Math.sin(t * Math.PI) * arc);
        ball.setScale(ballScale * (k + (to.k - k) * t) * ballUnit);
        if (ball.x !== bx || ball.y !== by) streak?.move(ball.x, ball.y, Math.atan2(ball.y - by, ball.x - bx));
        bx = ball.x; by = ball.y;
      },
      onComplete: () => {
        smoke?.stop();
        if (smoke) this.scene.time.delayedCall(320 / this.pace, () => smoke.destroy());
        streak?.end();
        ball.destroy();
        onArrive();
      },
    });
  }

  // --- the shots with a flight of their own (spellLooks.ts FLIGHT_LOOK) ----

  /**
   * RYASS 1's ORB (2026-10-08, round 5, the developer: "less like a cannonball,
   * more like a magic spell"): no solid white ball any more - a small bright
   * heart inside a breathing glow of his element, his rune turning round it
   * and a ring of it turning the other way, short arcs of his element
   * crackling round it, his element's bits shed off it and its streak behind
   * it (elementFx.ts streak). It flies on a shallow arc, weaving a little
   * either side of its way as a cast thing does (ORB_WEAVE), in `duration`
   * (paced); `onArrive` as it gets there.
   */
  orb(from: Point, to: Point, tint: number, duration: number, onArrive: () => void, element: string | null = null) {
    const p = this.pace, k = from.k, d = Math.max(from.depth, to.depth);
    // round 9: his rune painted (rune_orb, white, in his tint); no drawn ring and no drawn arcs round it any more -
    // his element's painted puffs shed off it carry it. The drawn rune only without the file.
    const runeArt = paintedArt(this.scene, "rune_orb");
    const rune = runeArt ? this.scene.add.image(from.x, from.y, runeArt.key).setDepth(d + 5).setTint(tint).setBlendMode(this.blend)
      : this.scene.textures.exists("fx_rune") ? this._image("fx_rune", from.x, from.y, d + 5, tint) : null;
    const runePx = runeArt ? Math.max(runeArt.frameW, runeArt.frameH) * 0.8 : FX_CUTS.fx_rune![0];
    const glow = this._image("fx_glow", from.x, from.y, d + 5, tint);
    const heart = this._image("fx_glow", from.x, from.y, d + 6, 0xffffff);
    const bits = this.el.shed(from.x, from.y, element, null, { k, depth: d + 4, rate: 60, px: 14, life: 360, speed: 50 });
    const streak = this.el.streak(from.x, from.y, element, { k, depth: d + 3, len: 130 * k, width: 30 * k });
    const dx = to.x - from.x, dy = to.y - from.y, dist = Math.hypot(dx, dy) || 1, arc = dist * 0.08;
    const nx = -dy / dist, ny = dx / dist;
    let px = from.x, py = from.y;
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Sine.InOut",
      onUpdate: (tw: GameObject) => {
        const t = tw.getValue(), kk = k + (to.k - k) * t;
        const weave = Math.sin(t * Math.PI * 2 * ORB_WEAVE.turns) * ORB_WEAVE.px * kk * Math.sin(t * Math.PI);
        const x = from.x + dx * t + nx * weave, y = from.y + dy * t - Math.sin(t * Math.PI) * arc + ny * weave;
        const pulse = 1 + 0.22 * Math.sin(t * Math.PI * 14);
        if (rune) {
          rune.setPosition(x, y);
          rune.setRotation(t * Math.PI * 4);
          rune.setScale(((66 * kk) / runePx) * (1 + 0.1 * Math.sin(t * Math.PI * 10)));
        }
        glow.setPosition(x, y);
        glow.setScale(0.7 * kk * pulse);
        heart.setPosition(x, y);
        heart.setScale(0.2 * kk * (1 + 0.3 * Math.sin(t * Math.PI * 22)));
        bits.setPosition(x, y);
        if (x !== px || y !== py) streak.move(x, y, Math.atan2(y - py, x - px));
        px = x; py = y;
      },
      onComplete: () => {
        bits.stop();
        this.scene.time.delayedCall(400 / p, () => bits.destroy());
        streak.end();
        for (const o of [glow, heart]) o.destroy();
        rune?.destroy();
        onArrive();
      },
    });
  }

  /**
   * RYASS 2's STREAM: his element poured from `from` onto `to`, its front
   * reaching the target in `duration` (paced) - `onArrive` - then pouring on
   * for STREAM_HOLD_MS (paced) while the blow lands, and fading.
   *
   * THE ELEMENT THROUGH ITS WHOLE LENGTH AND WIDTH (2026-10-08, round 5, the
   * developer: "the effect over the whole length and width of the beam - wind
   * looks like a plain line now; let it be seen as wind, and the other
   * elements likewise"): a beam of his element in its own way down the middle
   * (elementFx.ts beam: wind's wave, lightning's zigzag, fire's burning...),
   * his element's painted band laid along it STREAM_BANDS times side by side
   * across its width, and his element's bits thrown from all of it, carried on
   * the flow - wind's gusts curling, water's drops, ice's shards - over a broad
   * glow of his colour. As wide as STREAM_WIDTH.
   */
  stream(from: Point, to: Point, tint: number, duration: number, onArrive: () => void, element: string | null = null) {
    const p = this.pace, k = from.k, d = Math.max(from.depth, to.depth);
    const dx = to.x - from.x, dy = to.y - from.y;
    const dist = Math.hypot(dx, dy) || 1, angle = Math.atan2(dy, dx);
    const ux = dx / dist, uy = dy / dist, nx = -uy, ny = ux;
    const w = STREAM_WIDTH * k;
    // under it a soft glow of his element (round 9: a plain glow, no longer a drawn lozenge stretched as one)
    const glow = this._image("fx_glow", from.x, from.y, d + 3, tint);
    glow.setOrigin(0, 0.5);
    glow.setRotation(angle);
    glow.setScale(0.02, (w * 1.6) / FX_TEXTURES.fx_glow!);
    // its element's own beam down the middle (elementFx.ts beam), growing with the front
    this.el.beam(from, to, element, { k, depth: d + 5, growMs: duration * p, holdMs: STREAM_HOLD_MS, fadeMs: 220, thick: 1.8 });
    // LIGHTNING STORMS DOWN IT (2026-10-11, the developer: "lightning Ryass's spell 2 more striking, more epic"): real
    // branched bolts (elementShot.ts, the painted stream_lightning) struck down the stream again and again as it
    // pours - each its own, flipped at random - the last one, as it lands, the biggest; a flash at his hands each time
    if (element === "lightning") {
      const t1x = duration * p;
      STREAM_STORM.strikes.forEach((at, i) => {
        const last = i === STREAM_STORM.strikes.length - 1;
        elementShot(this.el, from, to, "lightning", {
          k: k * (last ? STREAM_STORM.big : 1), depth: d + 7, delay: 0, growMs: Math.max(1, t1x * at), holdMs: last ? STREAM_HOLD_MS : 60, fadeMs: last ? 260 : 140,
        });
        this.scene.time.delayedCall((t1x * at) / p, () => {
          const f = this._image("fx_glow", from.x, from.y, d + 7, 0xffffff);
          f.setScale(0.6 * k);
          this.scene.tweens.add({ targets: f, alpha: { from: 1, to: 0 }, scale: 1.3 * k, duration: 150 / p, ease: "Quad.Out", onComplete: () => f.destroy() });
        });
      });
    }
    // its element's band, STREAM_BANDS of it side by side across the width
    const band = element ? paintedArt(this.scene, `band_${element}` as PaintedName) : null;
    const bands = band ? Array.from({ length: STREAM_BANDS }, (_, i) => {
      const off = (i / (STREAM_BANDS - 1) - 0.5) * w * 0.9;
      const b = this.scene.add.image(from.x + nx * off, from.y + ny * off, band.key).setDepth(d + 4);
      b.setOrigin(0, 0.5);
      b.setRotation(angle);
      b.setScale(0.001, (w * (i === (STREAM_BANDS - 1) / 2 ? 0.9 : 0.6)) / band.frameH);
      b.setAlpha(i === (STREAM_BANDS - 1) / 2 ? 1 : 0.75);
      return b;
    }) : [];
    const head = this._image("fx_glow", from.x, from.y, d + 6, tint);
    head.setScale(0.5 * k);
    // its bits from the whole of what has poured so far, across its width, carried on the flow
    let reach = 0;
    const body = { getRandomPoint: (pt: { x: number; y: number }) => {
      const f = Math.random() * reach, across = (Math.random() - 0.5) * w;
      pt.x = dx * f + nx * across; pt.y = dy * f + ny * across;
      return pt;
    } };
    const flowSpeed = (dist / duration) * 1000 * 0.35 / p;
    const bits = this.el.shed(from.x, from.y, element, body, { k, depth: d + 6, rate: 220, px: 16, life: 420, speed: 45, drift: { x: (ux * flowSpeed) / k, y: (uy * flowSpeed) / k } });
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Linear",
      onUpdate: (tw: GameObject) => {
        const t = tw.getValue();
        reach = t;
        glow.setScale((dist * t) / FX_TEXTURES.fx_glow!, ((w * 1.6) / FX_TEXTURES.fx_glow!) * (1 + 0.15 * Math.sin(t * Math.PI * 10)));
        for (const b of bands) b.setScale((dist * t) / band!.frameW, b.scaleY);
        head.setPosition(from.x + dx * t, from.y + dy * t);
      },
      onComplete: () => {
        onArrive();
        const hold = STREAM_HOLD_MS / p;
        this.scene.time.delayedCall(hold, () => {
          bits.stop();
          this.scene.time.delayedCall(460 / p, () => bits.destroy());
          head.destroy();
        });
        this.scene.tweens.add({
          targets: [glow, ...bands], alpha: 0, delay: hold, duration: 220 / p, ease: "Quad.In",
          onComplete: () => { glow.destroy(); bands.forEach((b) => b.destroy()); },
        });
      },
    });
  }

  // --- the spells with a look of their own (spellLooks.ts SPECIAL_LOOK) ----

  /** The middle of a row of fighters, and how wide it is. */
  _row(slots: readonly Slot[]) {
    const xs = slots.map((s) => s.x);
    const cx = xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);
    const cy = slots.reduce((a, s) => a + s.bodyY, 0) / Math.max(1, slots.length);
    const fy = slots.reduce((a, s) => a + s.footY, 0) / Math.max(1, slots.length);
    const width = xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
    const depth = slots.reduce((a, s) => Math.max(a, s.depth), 0);
    return { cx, cy, fy, width, depth };
  }

  /**
   * A BATTLE CRY'S STAMP (spellLooks.ts CRY_STAMP, 2026-10-08): a heavy foot
   * at the caster's feet - a flat flash, dust thrown up round him and a ring of
   * dust running out over the floor. Blunt, nothing that cuts.
   */
  stamp(slot: Slot) {
    const p = this.pace, k = slot.k;
    const flash = this._image("fx_glow", slot.gx, slot.footY, slot.depth - 1, 0xffe0b0);
    flash.setScale((slot.bodyH * 1.2) / FX_TEXTURES.fx_glow!, (slot.bodyH * 0.4) / FX_TEXTURES.fx_glow!);
    this.scene.tweens.add({ targets: flash, alpha: { from: 0.9, to: 0 }, duration: 260 / p, ease: "Quad.Out", onComplete: () => flash.destroy() });
    // round 9: the ring of dust is STAMP_PUFFS painted earth puffs running out over the floor, the dust thrown up
    // painted earth puffs too; the drawn ring and dots only without the file
    const dust = paintedArt(this.scene, "puff_earth");
    if (dust) {
      const s0 = (slot.bodyH * 0.22) / Math.max(dust.frameW, dust.frameH);
      for (let i = 0; i < STAMP_PUFFS; i++) {
        const a = (i / STAMP_PUFFS) * Math.PI * 2, rx = slot.bodyH * 0.95, ry = rx * 0.33;
        const o = this.scene.add.image(slot.gx + Math.cos(a) * rx * 0.15, slot.footY + Math.sin(a) * ry * 0.15, dust.key).setDepth(slot.depth - 1);
        o.setScale(s0);
        o.setRotation(Math.random() * Math.PI * 2);
        this.scene.tweens.add({ targets: o, x: slot.gx + Math.cos(a) * rx, y: slot.footY + Math.sin(a) * ry, scale: s0 * 1.6, alpha: { from: 0.85, to: 0 }, duration: 420 / p, ease: "Quad.Out", onComplete: () => o.destroy() });
      }
    } else {
      const ring = this._image("fx_ring", slot.gx, slot.footY, slot.depth - 1, 0xc2ad8a, true);
      const r0 = (slot.bodyH * 0.3) / FX_TEXTURES.fx_ring!, r1 = (slot.bodyH * 1.9) / FX_TEXTURES.fx_ring!;
      ring.setScale(r0, r0 * 0.33);
      this.scene.tweens.add({ targets: ring, scaleX: r1, scaleY: r1 * 0.33, alpha: { from: 0.85, to: 0 }, duration: 420 / p, ease: "Quad.Out", onComplete: () => ring.destroy() });
    }
    const w = slot.bodyH * 0.35;
    const thrown = { x: { min: -w, max: w }, lifespan: { min: 360, max: 600 },
      speedX: { min: -180 * k, max: 180 * k }, speedY: { min: -90 * k, max: -20 * k }, gravityY: 140 * k, alpha: { start: 0.8, end: 0 } };
    if (!this._painted("puff_earth", slot.gx, slot.footY - 2, slot.depth + 1, 26 * k, thrown, 14, 1.6)) {
      this._burst(slot.gx, slot.footY - 2, "fx_soft", slot.depth + 1, { ...thrown, scale: { start: 1.4 * k, end: 2.6 * k }, tint: 0xc2ad8a }, 18, true);
    }
  }

  /**
   * RYASS 3 BY HIS HANDS (spellLooks.ts PINCH, 2026-10-08): over `far`, the
   * enemy line, a wave of his element from BOTH ENDS to the middle while his
   * hands come in (`inMs`: from, to - paced, from now) - his first hit - then
   * a far bigger one from the middle out to both ends as they fly out
   * (`outMs`) - his second (round 5, the developer: "both parts more massive,
   * with a bigger difference between them").
   *
   * Each front is a WALL of his element standing on the floor (PINCH_WALL:
   * glows stacked up from the feet, a white heart standing in them), a band
   * of it laid over the floor behind the front from where it set off, his
   * element's bits thrown off the whole height of the wall (elementFx.ts
   * shed), and his element's painted burst riding its crest - the big wave's
   * twice as tall as the small one's.
   * The hands flying out burst in the middle first.
   */
  pinch(far: readonly Slot[], element: string | null, tint: number, inMs: [number, number], outMs: [number, number]) {
    if (!far.length) return;
    const p = this.pace, row = this._row(far);
    const byX = [...far].sort((a, b) => a.x - b.x);
    const l = byX[0]!, r = byX[byX.length - 1]!, h = Math.max(...far.map((s) => s.bodyH)), k = Math.max(...far.map((s) => s.k));
    const left = l.x - h * 0.6, right = r.x + h * 0.6, mid = (left + right) / 2;
    const footAt = (x: number) => (r.x === l.x ? l.footY : l.footY + ((r.footY - l.footY) * (x - l.x)) / (r.x - l.x));
    const depth = row.depth + 6;
    const front = (from: number, to: number, startMs: number, endMs: number, big: boolean) => {
      const w = big ? PINCH_WALL.out : PINCH_WALL.in;
      const tall = h * w.tall, wide = h * w.wide;
      const parts: GameObject[] = [];
      // WIND (round 8, the developer: "Ryass 3, wind: instead of the waves generate a tornado, and with it a texture of
      // wind - not round, a flow, a breeze - that drives the tornado"): the front is a painted tornado standing on the
      // floor, swaying as it goes, driven by the painted breeze streaming along the floor behind it - no wall of
      // glows, no crest. Without the pictures, the wall as for every other element.
      const tornado = element === "wind" ? paintedArt(this.scene, "tornado") : null;
      const breeze = tornado ? paintedArt(this.scene, "wind_flow") : null;
      const twister = tornado ? this.scene.add.image(from, footAt(from), tornado.key).setDepth(depth + 1) : null;
      // FORMLESS (2026-10-11, the developer: "Ryass 3's elemental waves formless, like a wave of colour"): every other
      // element's front is its painted puffs billowing up off the floor as it passes (_billow) - no stacked glows
      // standing as a wall, no picture riding its crest. The wall only without the puff's file.
      const puffArt = !tornado && element ? paintedArt(this.scene, `puff_${element}` as PaintedName) : null;
      const ts = tornado ? (tall * PINCH_TORNADO.tall) / tornado.frameH : 1;
      if (twister) { twister.setOrigin(0.5, PINCH_TORNADO.foot); twister.setScale(ts); parts.push(twister); }
      // the wall: glows stacked from the feet up, the lower ones brighter
      const wall = Array.from({ length: tornado || puffArt ? 0 : w.glows }, (_, i) => {
        const g = this._image("fx_glow", from, footAt(from), depth, tint);
        g.setScale((wide * 2) / FX_TEXTURES.fx_glow!, ((tall / w.glows) * 2.1) / FX_TEXTURES.fx_glow!);
        parts.push(g);
        return { g, up: (tall * (i + 0.5)) / w.glows, a: 1 - (0.45 * i) / w.glows };
      });
      // its white heart, standing up the middle of the wall: a soft narrow glow, no hard edge
      const heart = this._image("fx_glow", from, footAt(from) - tall / 2, depth + 1, 0xffffff);
      heart.setScale((wide * 0.6) / FX_TEXTURES.fx_glow!, (tall * 1.1) / FX_TEXTURES.fx_glow!);
      if (tornado || puffArt) heart.setVisible(false);
      parts.push(heart);
      // the band over the floor behind it, from where it set off - for the tornado, the breeze driving it
      const band = breeze ? this.scene.add.image(from, footAt(from), breeze.key).setDepth(depth - 1) : this._image("fx_glow", from, footAt(from), depth - 1, tint);
      if (breeze) { band.setOrigin(0, 0.5); band.setFlipX(to < from); if (to < from) band.setOrigin(1, 0.5); }
      parts.push(band);
      // its crest: his element's painted burst riding it - the big wave's twice the size of the small one's
      const art = element && !tornado && !puffArt ? paintedArt(this.scene, `hit_${element}` as PaintedName) : null;
      const crest = art ? this.scene.add.image(from, footAt(from) - tall * 0.45, art.key).setDepth(depth + 2) : null;
      if (crest) { crest.setScale((tall * (big ? 0.75 : 0.62)) / Math.max(art!.frameW, art!.frameH)); parts.push(crest); }
      for (const o of parts) o.setAlpha(0);
      // his element's bits off the whole height of the wall
      const wallSrc = { getRandomPoint: (pt: { x: number; y: number }) => { pt.x = (Math.random() - 0.5) * wide; pt.y = -Math.random() * tall; return pt; } };
      const dir = Math.sign(to - from) || 1;
      const bits = this.el.shed(from, footAt(from), element, wallSrc, {
        k, depth: depth + 2, rate: big ? 160 : 70, px: big ? 22 : 16, life: big ? 520 : 380, speed: big ? 90 : 50, drift: { x: dir * (big ? 160 : 80), y: -30 },
      });
      bits.stop();
      const dur = Math.max(1, endMs - startMs);
      let lastX = from;
      this.scene.time.delayedCall(startMs, () => {
        bits.start();
        this.scene.tweens.addCounter({
          from: 0, to: 1, duration: dur, ease: big ? "Quad.Out" : "Sine.In",
          onUpdate: (tw: GameObject) => {
            const t = tw.getValue(), x = from + (to - from) * t, fy = footAt(x);
            const a = t < 0.12 ? t / 0.12 : 1;
            for (const { g, up, a: a0 } of wall) { g.setPosition(x, fy - up); g.setAlpha(Math.min(1, a * a0 * 1.2)); }
            heart.setPosition(x, fy - tall / 2);
            heart.setAlpha(a * (big ? 0.95 : 0.7));
            if (twister) {
              // the tornado: on the floor at the front, swaying and breathing as it spins along
              const sway = Math.sin(t * Math.PI * 2 * PINCH_TORNADO.sways);
              twister.setPosition(x, fy);
              twister.setRotation(sway * PINCH_TORNADO.lean);
              twister.setScale(ts * (1 + 0.06 * Math.sin(t * Math.PI * 2 * PINCH_TORNADO.sways * 2.3)), ts);
              twister.setAlpha(a);
            }
            if (breeze) {
              // the breeze along the floor from where it set off to the front, low, streaming the tornado's way
              band.setPosition(from, fy - h * 0.18);
              band.setScale(Math.max(0.001, Math.abs(x - from) + wide * 0.5) / breeze.frameW, (h * (big ? 0.9 : 0.6)) / breeze.frameH);
              band.setAlpha(a * (big ? 0.85 : 0.65));
            } else {
              // the band from where it set off to the front, low over the floor
              band.setPosition((from + x) / 2, fy - h * 0.12);
              band.setScale((Math.abs(x - from) + wide) / FX_TEXTURES.fx_glow! * 1.3, (h * (big ? 0.55 : 0.32)) / FX_TEXTURES.fx_glow!);
              band.setAlpha(a * (big ? 0.75 : 0.5));
            }
            if (crest) { crest.setPosition(x, fy - tall * 0.45); crest.setAlpha(a * (big ? 1 : 0.85)); crest.setRotation(dir * t * 1.2); }
            if (puffArt) {
              // a puff every PINCH_BILLOW.step of the wall's breadth it has moved, anywhere up its height
              const step = wide * PINCH_BILLOW.step;
              for (; Math.abs(x - lastX) >= step; lastX += dir * step) this._billow(puffArt, lastX, footAt(lastX), dir, tall, wide, depth, big);
            }
            bits.setPosition(x, fy);
          },
          onComplete: () => {
            bits.stop();
            this.scene.time.delayedCall(560 / p, () => bits.destroy());
            this.scene.tweens.add({ targets: parts, alpha: 0, duration: (big ? 300 : 200) / p, onComplete: () => parts.forEach((o) => o.destroy()) });
          },
        });
      });
    };
    front(left, mid, inMs[0], inMs[1], false);
    front(right, mid, inMs[0], inMs[1], false);
    // his hands fly out: a burst in the middle, then the two big fronts
    const burstPuff = element && element !== "wind" ? paintedArt(this.scene, `puff_${element}` as PaintedName) : null;
    this.scene.time.delayedCall(outMs[0], () => {
      const fy = footAt(mid) - h * 0.5;
      if (burstPuff) {
        // formless (2026-10-11): his element's puffs thrown out of the middle every way, and a soft flash - no picture
        const flash0 = this._image("fx_glow", mid, fy, depth + 3, 0xffffff);
        flash0.setScale((h * 1.2) / FX_TEXTURES.fx_glow!);
        this.scene.tweens.add({ targets: flash0, alpha: { from: 0.9, to: 0 }, scale: (h * 2) / FX_TEXTURES.fx_glow!, duration: 240 / p, ease: "Quad.Out", onComplete: () => flash0.destroy() });
        for (let i = 0; i < PINCH_BILLOW.burst; i++) {
          const ang = (i / PINCH_BILLOW.burst) * Math.PI * 2 + Math.random() * 0.5;
          const o = this.scene.add.image(mid, fy, burstPuff.key).setDepth(depth + 3);
          const sc = (h * (0.35 + Math.random() * 0.25)) / burstPuff.frameW;
          o.setScale(sc * 0.5).setRotation(Math.random() * Math.PI * 2).setAlpha(0.95);
          const r = h * (0.7 + Math.random() * 0.5);
          this.scene.tweens.add({ targets: o, x: mid + Math.cos(ang) * r, y: fy + Math.sin(ang) * r * 0.45, scale: sc * 1.6, alpha: 0, rotation: o.rotation + (Math.random() - 0.5) * 2,
            duration: (380 + Math.random() * 160) / p, ease: "Quad.Out", onComplete: () => o.destroy() });
        }
        return;
      }
      const flash = this._image("fx_glow", mid, fy, depth + 3, 0xffffff);
      // round 9: his element's painted burst opening there (hit_<element>), the drawn ring only without it
      const burst = element ? paintedArt(this.scene, `hit_${element}` as PaintedName) : null;
      const ring = burst ? this.scene.add.image(mid, fy, burst.key).setDepth(depth + 3) : this._image("fx_ring", mid, fy, depth + 3, tint);
      const ringPx = burst ? Math.max(burst.frameW, burst.frameH) : FX_TEXTURES.fx_ring!;
      flash.setScale((h * 1.4) / FX_TEXTURES.fx_glow!);
      ring.setScale((h * 0.4) / ringPx);
      this.scene.tweens.add({ targets: flash, alpha: { from: 1, to: 0 }, scale: (h * 2.2) / FX_TEXTURES.fx_glow!, duration: 260 / p, ease: "Quad.Out", onComplete: () => flash.destroy() });
      this.scene.tweens.add({ targets: ring, alpha: { from: 1, to: 0 }, scale: (h * 2.6) / ringPx, duration: 320 / p, ease: "Quad.Out", onComplete: () => ring.destroy() });
    });
    front(mid, left, outMs[0], outMs[1], true);
    front(mid, right, outMs[0], outMs[1], true);
  }

  /**
   * ONE PUFF OF A FORMLESS WAVE (pinch, 2026-10-11): `art` (an element's painted puff) born at the front, anywhere
   * up its `tall` height (more of them low, where a wave is thickest) and its `wide` breadth, at its own size and
   * turn; it swells, rolls on the wave's way (`dir`), rises a little and thins out. Every other one is added on, so
   * the wave glows through its own body. The big wave's puffs bigger and longer-lived.
   */
  _billow(art: { key: string; frameW: number }, x: number, fy: number, dir: number, tall: number, wide: number, depth: number, big: boolean) {
    const p = this.pace, B = PINCH_BILLOW;
    const up = Math.pow(Math.random(), 1.6) * tall * 0.9;
    const o = this.scene.add.image(x + (Math.random() - 0.5) * wide, fy - up, art.key).setDepth(depth + (up > tall * 0.5 ? 1 : 0));
    const sc = (tall * (big ? B.size[1] : B.size[0]) * (0.7 + Math.random() * 0.6)) / art.frameW;
    o.setScale(sc * 0.6).setRotation(Math.random() * Math.PI * 2).setAlpha(big ? B.alpha[1] : B.alpha[0]);
    if (Math.random() < 0.5) o.setBlendMode(this.blend);
    const life = ((big ? B.life[1] : B.life[0]) * (0.75 + Math.random() * 0.5)) / p;
    this.scene.tweens.add({
      targets: o, scale: sc * B.swell, alpha: 0, x: o.x + dir * wide * (0.6 + Math.random()), y: o.y - tall * 0.12 * Math.random(),
      rotation: o.rotation + (Math.random() - 0.5) * 1.6, duration: life, ease: "Sine.Out", onComplete: () => o.destroy(),
    });
  }

  /**
   * MEMFIS 2's AIR WAVE (2026-10-08, spellLooks.ts AIR_SWEEP): ONE huge
   * unbroken wave of air from the leftmost of `far` to the rightmost, across
   * the gaps between them, in `duration` (paced) - a tall crescent of air at
   * its front riding along the line with gusts torn off it, and behind it a
   * broad ribbon of wind (elementFx.ts beam, the wind's wavy way) laid along
   * the whole line as the front passes, then fading. No small waves.
   */
  airSweep(far: readonly Slot[], duration: number, from: Point | null = null) {
    if (!far.length) return;
    if (from) { this.airWave(from, far, duration); return; }
    const p = this.pace, row = this._row(far);
    const byX = [...far].sort((a, b) => a.x - b.x);
    const l = byX[0]!, r = byX[byX.length - 1]!;
    const h = Math.max(...far.map((s) => s.bodyH)), k = Math.max(...far.map((s) => s.k));
    const x0 = l.x - h * 0.55, x1 = r.x + h * 0.55;
    const yAt = (x: number) => (r.x === l.x ? l.bodyY : l.bodyY + ((r.bodyY - l.bodyY) * (x - l.x)) / (r.x - l.x));
    const depth = row.depth + 6;
    this.el.beam({ x: x0, y: yAt(x0) }, { x: x1, y: yAt(x1) }, "wind", { k, depth, growMs: duration * p, holdMs: AIR_SWEEP_TAIL_MS * 0.3, fadeMs: AIR_SWEEP_TAIL_MS * 0.7, thick: 3.4 });
    // its front (round 9: the painted breeze, wind_flow, standing across the line; the drawn crescent without it),
    // and gusts torn off it (painted wind puffs)
    const breeze = paintedArt(this.scene, "wind_flow");
    const front = breeze ? this.scene.add.image(x0, yAt(x0), breeze.key).setDepth(depth + 1) : this._image("fx_crescent", x0, yAt(x0), depth + 1, WIND_TINT);
    if (breeze) { front.setOrigin(1, 0.5); front.setScale((h * 1.4) / breeze.frameW, (h * 1.7) / breeze.frameH); } else front.setScale(1.5 * k, (h * 1.7) / FX_TEXTURES.fx_crescent!);
    const puff = paintedArt(this.scene, "puff_wind");
    const gust = this.scene.add.particles(0, 0, puff ? puff.key : "fx_soft", {
      lifespan: 300 / p, frequency: 14 / p, speedX: { min: -120 * k * p, max: -20 * k * p }, speedY: { min: -60 * k * p, max: 60 * k * p },
      ...(puff ? { scale: { start: (30 * k) / puff.frameW, end: (12 * k) / puff.frameW }, rotate: { min: 0, max: 360 } } : { scale: { start: 1.2 * k, end: 0 }, tint: WIND_TINT, blendMode: this.blend }),
      alpha: { start: 0.8, end: 0 },
    }).setDepth(depth);
    gust.startFollow(front);
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Linear",
      onUpdate: (tw: GameObject) => { const x = x0 + (x1 - x0) * tw.getValue(); front.setPosition(x, yAt(x)); },
      onComplete: () => {
        gust.stop();
        this.scene.time.delayedCall(320 / p, () => gust.destroy());
        this.scene.tweens.add({ targets: front, alpha: 0, scaleX: front.scaleX * 1.4, duration: 220 / p, ease: "Quad.Out", onComplete: () => front.destroy() });
      },
    });
  }

  /**
   * MEMFIS 2's WAVE FROM HIS CUT (2026-10-11, the developer: "the wave comes out of the very point where he cuts the
   * air with his sword and flies straight at the enemies"): from `from` - his blade as the cut begins (bowDraw.ts
   * launchAt, memfis spell2) - a stream of wind (elementFx.ts beam, the wind's wavy way) flies straight at the
   * middle of the enemy line in `duration` (paced), gusts of painted wind torn off its head; as it reaches the line
   * it bursts across it both ways - the painted breeze (wind_flow) opening from where it struck out past each end
   * (AIR_WAVE.over a body height) - and is gone. Every blow lands as it has (hitTiming.ts, f45). The first cut laid
   * the breeze ACROSS the flight as a front: on screen a thin streak cutting the stage on a slant (live capture).
   */
  airWave(from: Point, far: readonly Slot[], duration: number) {
    const p = this.pace, row = this._row(far);
    const byX = [...far].sort((a, b) => a.x - b.x);
    const l = byX[0]!, r = byX[byX.length - 1]!;
    const h = Math.max(...far.map((s) => s.bodyH)), k = Math.max(...far.map((s) => s.k));
    const to = { x: (l.x + r.x) / 2, y: (l.bodyY + r.bodyY) / 2 };
    const depth = row.depth + 6;
    this.el.beam(from, to, "wind", { k, depth, growMs: duration * p, holdMs: AIR_SWEEP_TAIL_MS * 0.3, fadeMs: AIR_SWEEP_TAIL_MS * 0.7, thick: AIR_WAVE.thick });
    // the gusts torn off its head as it flies
    const puff = paintedArt(this.scene, "puff_wind");
    const head = { x: from.x, y: from.y };
    const gust = this.scene.add.particles(from.x, from.y, puff ? puff.key : "fx_soft", {
      lifespan: 300 / p, frequency: 12 / p, speedX: { min: -60 * k * p, max: 60 * k * p }, speedY: { min: -60 * k * p, max: 60 * k * p },
      ...(puff ? { scale: { start: (30 * k) / puff.frameW, end: (10 * k) / puff.frameW }, rotate: { min: 0, max: 360 } } : { scale: { start: 1.2 * k, end: 0 }, tint: WIND_TINT, blendMode: this.blend }),
      alpha: { start: 0.85, end: 0 },
    }).setDepth(depth + 1);
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Linear",
      onUpdate: (tw: GameObject) => { const t = tw.getValue(); head.x = from.x + (to.x - from.x) * t; head.y = from.y + (to.y - from.y) * t; gust.setPosition(head.x, head.y); },
      onComplete: () => {
        gust.stop();
        this.scene.time.delayedCall(340 / p, () => gust.destroy());
        // the burst across the line, both ways from where it struck
        const breeze = paintedArt(this.scene, "wind_flow");
        const yAt = (x: number) => (r.x === l.x ? l.bodyY : l.bodyY + ((r.bodyY - l.bodyY) * (x - l.x)) / (r.x - l.x));
        const ends = [l.x - h * AIR_WAVE.over, r.x + h * AIR_WAVE.over];
        for (const end of ends) {
          const len = Math.abs(end - to.x), dir = Math.sign(end - to.x) || 1;
          const o = breeze ? this.scene.add.image(to.x, to.y, breeze.key) : this._image("fx_crescent", to.x, to.y, depth + 1, WIND_TINT);
          o.setDepth(depth + 1);
          o.setOrigin(0, 0.5);
          o.setRotation(Math.atan2(yAt(end) - to.y, end - to.x) + (dir < 0 ? Math.PI : 0));
          if (dir < 0) o.setFlipY(true);
          const fw = breeze ? breeze.frameW : FX_TEXTURES.fx_crescent!, fh = breeze ? breeze.frameH : FX_TEXTURES.fx_crescent!;
          const sy = (h * 0.9) / fh;
          o.setScale(0.001, sy);
          this.scene.tweens.add({ targets: o, scaleX: len / fw, duration: AIR_WAVE.burstMs / p, ease: "Quad.Out" });
          this.scene.tweens.add({ targets: o, alpha: 0, scaleY: sy * 1.5, delay: (AIR_WAVE.burstMs * 0.6) / p, duration: (AIR_SWEEP_TAIL_MS + 120) / p, ease: "Quad.In", onComplete: () => o.destroy() });
        }
      },
    });
  }

  /**
   * GRAYET 3, the arcane wave (the developer, 2026-10-07: "a horizontal wavy
   * line across the enemies, more epic"): a ribbon of his element's light
   * run straight across the whole enemy line, level with their bodies, from
   * the end nearer him to past the far end - a travelling wave, white at its
   * heart, a thinner twin wave crossing it, over a broad glow, sparks thrown
   * off its front. It runs out over the first WAVE_LINE_RUN of `duration`
   * (paced: the cast's castMs + travelMs), holds, and is gone by the end of
   * it. Each of its WAVE_LINE_POINTS pieces is a stretched streak from one
   * point of the wave to the next, so the line is unbroken.
   */
  elementWave(from: Slot, far: readonly Slot[], tint: number, duration: number, element: string | null = null) {
    if (!far.length) return;
    const row = this._row(far);
    const k = from.k, n = WAVE_LINE_POINTS, h = from.bodyH;
    const byX = [...far].sort((p, q) => p.x - q.x);
    const fromLeft = true; // from the left, wherever he stands (2026-10-08)
    // FROM EDGE TO EDGE (2026-10-11, the developer: "Grayet 3's wave over the whole width, from one edge to the
    // other"): from just off the screen's left edge to just off its right, at the enemies' height - it ran from a
    // little before the first enemy to a little past the last. A scene with no size (a test) keeps the old ends.
    const W = this.scene.scale?.width as number | undefined;
    const ends = W ? [-h * GRAYET_WAVE_OFF, W + h * GRAYET_WAVE_OFF]
      : fromLeft ? [byX[0]!.x - h * 0.6, byX[byX.length - 1]!.x + h * 0.9] : [byX[byX.length - 1]!.x + h * 0.6, byX[0]!.x - h * 0.9];
    const [startX, endX] = ends as [number, number];
    const amp = h * WAVE_LINE_AMP;
    const depth = row.depth + 6;
    const xAt = (i: number) => startX + ((endX - startX) * i) / n;
    // level with the enemies: their bodies' height, followed from one to the next
    const baseY = (x: number) => {
      if (x <= byX[0]!.x) return byX[0]!.bodyY;
      for (let j = 1; j < byX.length; j++) {
        const l = byX[j - 1]!, r = byX[j]!;
        if (x <= r.x) return l.bodyY + ((r.bodyY - l.bodyY) * (x - l.x)) / (r.x - l.x || 1);
      }
      return byX[byX.length - 1]!.bodyY;
    };
    const glow = Array.from({ length: 8 }, (_, i) => {
      const x = startX + ((endX - startX) * (i + 0.5)) / 8;
      const g = this._image("fx_glow", x, baseY(x), depth - 1, tint);
      g.setScale((Math.abs(endX - startX) / 8 * 2.2) / FX_TEXTURES.fx_glow!, (amp * 3.4) / FX_TEXTURES.fx_glow!);
      g.setAlpha(0);
      return g;
    });
    // round 9: the ribbon is his element's painted band bent along the wave (a Rope through its points), and its
    // thinner twin another; no drawn heart line. The drawn streaks only without the band.
    const band = element ? paintedArt(this.scene, `band_${element}` as PaintedName) : null;
    // the band's own soft ends (BAND_OPAQUE): its rope runs past both ends by them, so the band's opaque part - not
    // its fading tips - lies from startX to endX (2026-10-11: water's band is opaque only from 0.21 to 0.78 of its
    // length, and the wave stopped a fifth short of each screen edge)
    const [oa, ob] = BAND_OPAQUE[element ?? ""] ?? BAND_OPAQUE_ANY;
    const span = (endX - startX) / (ob - oa), ropeX0 = startX - span * oa;
    const ropeX = (i: number) => ropeX0 + (span * i) / n;
    const ropeOf = (thickPx: number, depthOf: number) => {
      const sc = thickPx / (band!.frameH * 0.45);
      const r = this.scene.add.rope(0, 0, band!.key, undefined, Array.from({ length: n + 1 }, (_, i) => ({ x: ropeX(i) / sc, y: baseY(ropeX(i)) / sc })), true);
      r.setScale(sc).setDepth(depthOf);
      r.setAlphas(Array.from({ length: n + 1 }, () => 0));
      return { r, sc };
    };
    const ropes = band ? [{ ...ropeOf(34 * k, depth), phase: 1, shift: 0, scale: 1, a: 1 }, { ...ropeOf(16 * k, depth), phase: 1.3, shift: Math.PI, scale: 0.7, a: 0.85 }] : [];
    const layer = (t: number, thick: number, depthOf: number) => Array.from({ length: band ? 0 : n }, () => {
      const seg = this._image("fx_streak", startX, baseY(startX), depthOf, t);
      seg.setOrigin(0, 0.5);
      seg.setScale(0.01, thick * k);
      seg.setAlpha(0);
      return seg;
    });
    const outer = layer(tint, 3.2, depth);
    const heart = layer(0xffffff, 0.9, depth + 1);
    const twin = layer(tint, 1.4, depth);
    const front = this._image("fx_glow", startX, baseY(startX), depth + 2, tint);
    front.setScale(0.7 * k);
    const sparkPuff = paintedArt(this.scene, `puff_${element && element in ELEMENT_BITS ? element : "light"}` as PaintedName);
    const sparks = this.scene.add.particles(0, 0, sparkPuff && band ? sparkPuff.key : "fx_shard", {
      lifespan: 320 / this.pace, frequency: 10 / this.pace,
      speedX: { min: Math.sign(endX - startX) * 60 * this.pace, max: Math.sign(endX - startX) * 280 * this.pace },
      speedY: { min: -170 * this.pace, max: 170 * this.pace },
      ...(sparkPuff && band ? { scale: { start: (26 * k) / sparkPuff.frameW, end: (8 * k) / sparkPuff.frameW }, rotate: { min: 0, max: 360 } }
        : { scale: { start: 1.4 * k, end: 0.2 * k }, tint: [0xffffff, tint], blendMode: this.blend }),
      alpha: { start: 1, end: 0 },
    }).setDepth(depth + 2);
    sparks.startFollow(front);
    const run = WAVE_LINE_RUN, fade = 0.25;
    const yOf = (i: number, phase: number, shift: number, scale: number) => {
      const f = i / n;
      return baseY(xAt(i)) + Math.sin(f * Math.PI * 2 * WAVE_LINE_CYCLES - phase + shift) * amp * scale * Math.min(1, f * 6);
    };
    const lay = (segs: GameObject[], thick: number, phase: number, shift: number, scale: number, reach: number, alpha: number) => {
      segs.forEach((seg, i) => {
        const x0 = xAt(i), y0 = yOf(i, phase, shift, scale), x1 = xAt(i + 1), y1 = yOf(i + 1, phase, shift, scale);
        seg.setPosition(x0, y0);
        seg.setRotation(Math.atan2(y1 - y0, x1 - x0));
        seg.setScale((Math.hypot(x1 - x0, y1 - y0) * 1.08) / FX_TEXTURES.fx_streak!, thick * k);
        seg.setAlpha((i + 1) / n <= reach ? alpha : 0);
      });
    };
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Linear",
      onUpdate: (tw: GameObject) => {
        const t = tw.getValue();
        const reach = Math.min(1, t / run);
        const alpha = t < 1 - fade ? 1 : (1 - t) / fade;
        const phase = t * Math.PI * 2 * 3;
        lay(outer, 3.2, phase, 0, 1, reach, alpha);
        lay(heart, 0.9, phase, 0, 1, reach, alpha);
        lay(twin, 1.4, phase * 1.3, Math.PI, 0.7, reach, alpha * 0.85);
        for (const rp of ropes) {
          const reachX = startX + (endX - startX) * reach;
          rp.r.points.forEach((pt: { x: number; y: number }, i: number) => { pt.y = (yOf(i, phase * rp.phase, rp.shift, rp.scale) - baseY(xAt(i)) + baseY(ropeX(i))) / rp.sc; });
          rp.r.dirty = true;
          rp.r.setAlphas(rp.r.points.map((_: unknown, i: number) => ((ropeX(i) - reachX) * Math.sign(endX - startX) <= 0 ? alpha * rp.a : 0)));
        }
        glow.forEach((g, i) => g.setAlpha(((i + 0.5) / 8 <= reach ? 0.8 : 0) * alpha));
        const fx = startX + (endX - startX) * reach;
        front.setPosition(fx, baseY(fx));
        front.setAlpha(reach < 1 ? 1 : alpha * 0.6);
        if (reach >= 1) sparks.stop();
      },
      onComplete: () => {
        sparks.stop();
        this.scene.time.delayedCall(340 / this.pace, () => sparks.destroy());
        for (const o of [...glow, ...outer, ...heart, ...twin, front, ...ropes.map((rp) => rp.r)]) o.destroy();
      },
    });
  }

  /**
   * MOHAN 3's CELESTIAL BODY (spellLooks.ts ECLIPSE_SKILLS): at `at` - the
   * middle of the map, between the two sides - a body of the element opens
   * over the first CELESTIAL_OPEN of `landMs`: for light and dark a moon in
   * eclipse (a dark disc sliding into a ring of the element's corona), for
   * any other element an orb of it (a white core in its glow, its motes
   * round it, CELESTIAL_MOTE) - or, when its file is there, the painted body
   * (paintedVfx.ts). From the body a ray falls on each of `far`,
   * reaching it at `landMs` (paced, when the columns fall). All of it is gone
   * by the end of `duration` (paced).
   */
  celestial(at: { x: number; y: number }, far: readonly Slot[], element: string | null, tint: number, landMs: number, duration: number) {
    if (!far.length) return;
    const p = this.pace;
    const row = this._row(far);
    const h = far.reduce((a, s) => Math.max(a, s.bodyH), 0), k = far[0]!.k;
    const size = h * 1.1, depth = row.depth + 6;
    const open = landMs * CELESTIAL_OPEN, gone = duration * 0.3;
    const parts: GameObject[] = [];
    const emitters: GameObject[] = []; // an emitter has no alpha of its own: it stops, and is gone with its last mote
    const corona = this._image("fx_glow", at.x, at.y, depth, tint);
    corona.setScale((size * 2.1) / FX_TEXTURES.fx_glow!);
    parts.push(corona);
    let motes: GameObject[] = [];
    let spin: ((t: number) => void) | null = null;
    const art = paintedArt(this.scene, celestialArtOf(element));
    if (art) {
      // painted (paintedVfx.ts): in its own colours, never tinted, over the corona as drawn
      const img = art.anim ? this.scene.add.sprite(at.x, at.y, art.key) : this.scene.add.image(at.x, at.y, art.key);
      img.setDepth(depth + 1);
      const s0 = (size * 1.3) / art.frameW;
      img.setScale(s0);
      if (art.anim) { img.play(art.anim); if (img.anims) img.anims.timeScale = p; }
      // round 7, fire: "the ball glows more" - the painted ball warm, its heat pulsing round it (celestialLife.ts)
      if (element === "fire") img.setTint(FIRE_GLOW.tint);
      parts.push(img);
      // ALIVE (2026-10-08, the developer: "the ball comes alive"; round 5: "it does not turn round, it sways
      // a little left and right - a tremble - with a glow and living details: a pulse, sparks, flashes by
      // element"): it rocks to and fro (CELESTIAL_SWAY) with a fine tremble on top, breathes and bobs, a
      // glow of its element pulses over it, its element's bits fly off its rim and flashes pop on it
      // the glow pulses BEHIND it, a halo - over it, it washed the painted body out to a white disc
      const glowOver = this._image("fx_glow", at.x, at.y, depth, tint);
      glowOver.setScale((size * 1.7) / FX_TEXTURES.fx_glow!);
      parts.push(glowOver);
      spin = (t: number) => {
        const sec = (t * duration * p) / 1000;
        img.setRotation(Math.sin(sec * Math.PI * 2 * CELESTIAL_SWAY.hz) * CELESTIAL_SWAY.rad + Math.sin(sec * Math.PI * 2 * 11) * CELESTIAL_SWAY.tremble);
        img.setScale(s0 * (1 + 0.05 * Math.sin(sec * Math.PI * 2 * 1.6)));
        img.setY(at.y + Math.sin(sec * Math.PI * 2 * 0.8) * size * 0.04);
        img.setX(at.x + Math.sin(sec * Math.PI * 2 * 9) * size * 0.006);
        glowOver.setY(img.y);
        glowOver.setAlpha(Math.min(1, img.alpha) * (0.35 + 0.2 * (1 + Math.sin(sec * Math.PI * 2 * 2.2))));
      };
      // round 6 (the developer: "away with the general picture of the element lying on the ball today; the ball
      // should live by its element, realistically"): no painted motes on it, no generic sparks off its rim - its
      // element's own life round its swaying centre (celestialLife.ts) - round 7: gone with the body, never after it
      celestialLife(this.el, element, () => ({ x: img.x, y: img.y }), size, k, depth + 1, open, duration - gone, duration);
      // flashes popping on its face, now here, now there, through its whole time - only on a body whose element
      // has no life of its own (lightning flashes by itself; on water, ice, fire and dark a flash is not the element)
      const gap = CELESTIAL_FLASH_MS / p;
      for (let tt = open; tt < duration - gone && !LIVING.has(element ?? ""); tt += gap) {
        this.scene.time.delayedCall(tt, () => {
          const a = Math.random() * Math.PI * 2, rr = Math.random() * size * 0.45;
          const f = this._image("fx_glow", at.x + Math.cos(a) * rr, at.y + Math.sin(a) * rr, depth + 3, Math.random() < 0.5 ? 0xffffff : tint);
          f.setScale((size * 0.2) / FX_TEXTURES.fx_glow!);
          this.scene.tweens.add({ targets: f, alpha: { from: 0.8, to: 0 }, scale: (size * 0.36) / FX_TEXTURES.fx_glow!, duration: 160 / p, ease: "Quad.Out", onComplete: () => f.destroy() });
        });
      }
    } else if (celestialOf(element) === "moon") {
      const rim = this._image("fx_ring", at.x, at.y, depth + 1, tint);
      rim.setScale((size * 1.05) / FX_TEXTURES.fx_ring!);
      const disc = this._image("fx_glow", at.x + size * 0.6, at.y, depth + 2, darken(tint, 0.12), true);
      disc.setScale((size * 1.15) / FX_TEXTURES.fx_glow!);
      parts.push(rim, disc);
      this.scene.tweens.add({ targets: disc, x: at.x, duration: open, ease: "Sine.Out" });
    } else {
      const look = CELESTIAL_MOTE[element!]!;
      const core = this._image("fx_glow", at.x, at.y, depth + 1, 0xffffff);
      core.setScale((size * 0.45) / FX_TEXTURES.fx_glow!);
      const body = this._image("fx_glow", at.x, at.y, depth + 1, tint);
      body.setScale((size * 1.8) / FX_TEXTURES.fx_glow!);
      // the body itself: a lit sphere of the element under its glow, so the orb reads as a body and not a mere glow
      const sphere = this._image("fx_ball", at.x, at.y, depth + 1, tint, true);
      sphere.setScale((size * 0.75) / FX_TEXTURES.fx_ball!);
      core.setDepth(depth + 2);
      parts.push(sphere);
      parts.push(body, core);
      if (look.motion === "rise" || look.motion === "fall") {
        const up = look.motion === "rise";
        const em = this.scene.add.particles(at.x, at.y, look.key, {
          x: { min: -size * 0.35, max: size * 0.35 }, y: { min: -size * 0.2, max: size * 0.2 },
          lifespan: 520 / p, frequency: 26 / p,
          speedY: up ? { min: -150 * k * p, max: -60 * k * p } : { min: 40 * k * p, max: 120 * k * p },
          gravityY: up ? 0 : 260 * k * p * p,
          scale: { start: 1.5 * k, end: 0.3 * k }, alpha: { start: 1, end: 0 },
          tint: [0xffffff, tint], blendMode: this.blend,
        }).setDepth(depth + 2);
        emitters.push(em);
      } else {
        const n = look.motion === "flicker" ? 6 : 8;
        motes = Array.from({ length: n }, (_, i) => {
          const m = this._image(look.key, at.x, at.y, depth + 2, look.solid ? darken(tint, 0.7) : tint, !!look.solid);
          m.setScale((look.motion === "flicker" ? 0.7 : 1.3) * k);
          if (look.motion === "flicker") m.setRotation((i * Math.PI) / 3);
          return m;
        });
        parts.push(...motes);
        const r = size * (look.motion === "swirl" ? 0.75 : 0.62);
        const turns = look.motion === "swirl" ? 3 : 1.5;
        spin = (t: number) => motes.forEach((m, i) => {
          if (look.motion === "flicker") { m.setAlpha((Math.floor(t * 24) + i) % 3 === 0 ? 1 : 0.1); return; }
          const a = t * Math.PI * 2 * turns + (i * Math.PI * 2) / n;
          m.setPosition(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r * 0.55);
        });
      }
    }
    for (const o of parts) o.setAlpha(0);
    this.scene.tweens.add({ targets: parts, alpha: 1, duration: open, ease: "Sine.Out" });
    this.scene.tweens.addCounter({
      from: 0, to: 1, duration, ease: "Linear",
      onUpdate: (tw: GameObject) => {
        const t = tw.getValue();
        corona.setScale((size * (2.1 + 0.25 * Math.sin(t * Math.PI * 6))) / FX_TEXTURES.fx_glow!);
        spin?.(t);
      },
    });
    this.scene.tweens.add({
      targets: parts, alpha: 0, delay: duration - gone, duration: gone, ease: "Quad.In",
      onComplete: () => { for (const o of parts) o.destroy(); },
    });
    // round 7 (the developer: "the effects on the ball must end before it or with it - today they linger after it"):
    // its emitters stop and fade with it, and their last motes are gone when it is, not 540 ms after
    this.scene.time.delayedCall(duration - gone, () => {
      for (const e of emitters) e.stop();
      if (emitters.length) this.scene.tweens.add({ targets: emitters, alpha: 0, duration: gone, ease: "Quad.In" });
    });
    this.scene.time.delayedCall(duration, () => { for (const e of emitters) { e.killAll?.(); e.destroy(); } });
    // from the body, a SHOT of his element onto each of them, reaching it as their columns fall. Round 6 (the
    // developer: "instead of today's zigzag hook ... the element as a stream, not a line"): lightning strikes as
    // a real bolt, dark rushes as a wraith, the rest pour as a stream (elementShot.ts). Under the body (round
    // 5): it starts hidden behind it. `landMs` is paced; a shot paces its own times, so they go in at 1x.
    const rayAt = landMs * 0.55;
    for (const s of far) {
      elementShot(this.el, at, { x: s.x, y: s.bodyY }, element, {
        k, depth: depth - 1, delay: rayAt * p, growMs: (landMs - rayAt) * p, holdMs: 120, fadeMs: 220,
      });
    }
  }

  /**
   * MOHAN 3 / WITCH 3: the column stands in a pool of dark at the feet, with
   * dark motes rising out of it. The pool is solid - it takes light away.
   */
  darkPool(slot: Slot, tint: number) {
    const p = this.pace, k = slot.k;
    const pool = this._image("fx_glow", slot.gx, slot.footY, slot.depth - 1, darken(tint, 0.3), true);
    // round 9: no drawn rim round the pool; the motes rising out of it are painted dark puffs (drawn without the file)
    pool.setScale((slot.bodyH * 1.0) / FX_TEXTURES.fx_glow!, (slot.bodyH * 0.32) / FX_TEXTURES.fx_glow!);
    this.scene.tweens.add({ targets: pool, alpha: { from: 0.9, to: 0 }, duration: 560 / p, ease: "Quad.In", onComplete: () => pool.destroy() });
    const w = slot.bodyH * 0.3;
    const rise = { x: { min: -w, max: w }, lifespan: { min: 380, max: 560 }, speedY: { min: -140 * k, max: -70 * k }, alpha: { start: 1, end: 0 } };
    if (!this._painted("puff_dark", slot.gx, slot.footY - 4, slot.depth + 5, 22 * k, rise, 12, 0.3)) {
      this._burst(slot.gx, slot.footY - 4, "fx_soft", slot.depth + 5, { ...rise, scale: { start: 1.0 * k, end: 0 }, tint: darken(tint, 0.85) }, 12);
    }
  }

  /**
   * A CRIT's extra: a white flash over the blow and a ring bursting off it,
   * on top of the kind's own draw at crit size (_landAt) - bigger and
   * brighter. Nothing moves the camera.
   */
  critFlash(slot: Slot, tint: number) {
    const p = this.pace;
    const flash = this._image("fx_glow", slot.x, slot.bodyY, slot.depth + 8, 0xffffff);
    flash.setScale((slot.bodyH * 1.1) / FX_TEXTURES.fx_glow!);
    this.scene.tweens.add({ targets: flash, alpha: { from: 1, to: 0 }, duration: 180 / p, ease: "Quad.Out", onComplete: () => flash.destroy() });
    // a burst of white-gold light off it (round 9: painted, crit_burst), a ring of the tint only without the file
    const art = paintedArt(this.scene, "crit_burst");
    const ring = art ? this.scene.add.image(slot.x, slot.bodyY, art.key).setDepth(slot.depth + 8) : this._image("fx_ring", slot.x, slot.bodyY, slot.depth + 8, tint);
    const size = art ? Math.max(art.frameW, art.frameH) : FX_TEXTURES.fx_ring!;
    const r0 = (slot.bodyH * 0.3) / size, r1 = (slot.bodyH * 1.1) / size;
    ring.setScale(r0);
    this.scene.tweens.add({ targets: ring, scale: r1, alpha: { from: 1, to: 0 }, duration: 240 / p, ease: "Quad.Out", onComplete: () => ring.destroy() });
  }
}
