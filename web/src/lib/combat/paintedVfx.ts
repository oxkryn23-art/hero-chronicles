/**
 * PAINTED VFX (round 4, the developer: "prepare the code to load these files:
 * when a file exists it is used, otherwise today's drawing stays").
 *
 * A few effects can be a painted image instead of the shapes drawn today:
 * Mohan 3's celestial body for each element and the moon, the arrow in
 * flight, the arrow in Longbo's rain, a buff's symbols. Put the file in
 * web/src/assets/vfx/painted/ under its name in PAINTED (`<name>.png`) and
 * the effect shows it; without the file nothing changes. Each file's size
 * and frames are its entry in PAINTED.
 *
 * The files are found at BUILD time (import.meta.glob), never probed at run
 * time: a file that is not there is never requested - no 404, and no dev
 * server answering a missing file with its own HTML for a 200, which Phaser
 * turns into a 2x2 placeholder (BattleSpriteScene._buildSpell's note). Vite
 * picks up a new file by itself; :8787 needs a rebuild.
 *
 * Every file: a transparent PNG in its own full colours. It is shown as it
 * is - never tinted, never added onto the scene - so it is painted in the
 * colours it should have, not white for a tint. An animation is ONE ROW of
 * equal frames, left to right, looping: its frame count is PAINTED's
 * `frames` and the frame width is the file's width over that. A file of
 * another size than PAINTED's `w` x `h` still works - every effect sizes it
 * by its own pixels - the sizes are what it was designed for.
 *
 * A STILL IN PLACE OF A STRIP (round 4: a generator paints no looping strip,
 * so the celestial bodies came as stills): a file whose width over height is
 * under half a strip's is one frame - shown as it is, never cut into slivers.
 */

export type PaintedName =
  | "celestial_fire" | "celestial_water" | "celestial_ice" | "celestial_wind" | "celestial_earth" | "celestial_lightning"
  | "celestial_moon_light" | "celestial_moon_dark"
  | "arrow" | "arrow_rain"
  | "buff_axe" | "buff_fist" | "buff_cannon" | "buff_shield" | "buff_sword"
  // the element set (2026-10-08, elementFx.ts): a blow's after-splash and the motes a shot drags, per element
  | `hit_${Element8}` | `mote_${Element8}`
  // the cuts (2026-10-08): white, the one painted set tinted - by the striker's element (elementFx.ts)
  | "slash_diag" | "slash_flat" | "slash_cross"
  // the monsters' own dark set (2026-10-08)
  | "mon_smoke" | "mon_flame" | "mon_bones" | "mon_skull" | "mon_poison" | "mon_plague" | "mon_hit" | "mon_dirt" | "mon_stun"
  | "dk_hit" | "dk_slash" | "dk_rune" | "dk_soul"
  // a caster's rune (2026-10-08): white, tinted by the element
  | "rune_orb"
  // round 5 (2026-10-08): an element's band - laid along a cut on both sides, behind a shot, through a stream -
  // in its own colours, running from left to right (elementFx.ts)
  | `band_${Element8}`
  // round 5: the holy heal's bold ring and its rune circle on the floor (spellFx.ts heal)
  | "heal_ring" | "heal_rune"
  // round 6 (2026-10-08, the developer: "the element pictures mostly formless - flows, veils, mist, flames, glows;
  // for water and fire more kinds by use"): a shot poured as its element (elementShot.ts), the wake behind a
  // flying shot (elementFx.ts streak), and the pieces Mohan 3's ball lives by (celestialLife.ts)
  | `stream_${Element8}` | `trail_${Element8}`
  | "flame_tongue" | "water_strand" | "frost_mist" | "smoke_wisp"
  // round 7 (the developer: "painted pictures, not shapes drawn in code; no emoji-like flamelets or stars"): an
  // element's formless puff, the bits every cut, streak and stream sheds (elementFx.ts shed), and the fire and
  // water Mohan 3's ball lives by (celestialLife.ts)
  | `puff_${Element8}` | "flame_lick" | "water_flow"
  // round 8: Hanca's own impacts, one per element (spellLooks.ts OWN_HITS); Ryass 3's wind as a tornado driven by
  // a flowing breeze (spellFx.ts pinch)
  | `hanca_hit_${Element8}` | "tornado" | "wind_flow"
  // the banshee's own (2026-10-08, monsterFx.ts): her scream's wave, the veils, the mist band, a wisp, her
  // blow's burst and her wailing face - pale spectral mist and violet
  | "bsh_wave" | "bsh_veil" | "bsh_mist" | "bsh_wisp" | "bsh_hit" | "bsh_wail"
  // round 9 (the developer: "every shape drawn in code in a spell, hit, status or buff - painted instead"): a crit's
  // burst, Hanca's cannonball, the buff and debuff arrows, a bleed's spatter and the stun's stars
  | "crit_burst" | "cannonball" | "buff_arrow" | "debuff_arrow" | "bleed" | "stun_star"
  // the bone golem's own (2026-10-08, monsterFx.ts): his blow's burst of bone and earth, its dust, the slam's crater,
  // the earth he gathers for it, one bone plate of his ward's shell, and his ward's symbol - bone and soil, amber
  | "bgl_hit" | "bgl_dust" | "bgl_quake" | "bgl_charge" | "bgl_plate" | "buff_boneshield"
  // the lich's own (2026-10-09, monsterFx.ts): his soul bolt and its burst, his plague nova's rolling wave and its
  // cloud over each one it reaches, and his raising - the sigil under him, the column of souls the fallen rise in,
  // one soul - necrotic teal and violet
  | "lch_bolt" | "lch_hit" | "lch_nova" | "lch_miasma" | "lch_sigil" | "lch_pillar" | "lch_soul"
  // 2026-10-11 (the developer's night list): the monsters' new impact - one strip of differently cut dark smoke, a
  // frame drawn per hit (impactVariety.ts; cut by tools/vfx/cut_variants.py from generated smoke) - the lich's bone
  // hands rising at his scythe's target and the black column a raised one stands up in, the witch's skull seen from
  // the side (it looks where it flies) and the bone golem's rib for his ward's shell
  | "imp_smoke" | "lch_hand" | "lch_column" | "wch_skull" | "bgl_rib"
  // the heroes' varied impacts (2026-10-11, the developer: "use the monsters' varied impact for the heroes"): per element
  // one strip of 16 pieces cut by tools/vfx/cut_variants.py out of its own painted hit_ and puff_ pictures, drawn a
  // different piece each hit (impactVariety.ts) - elementFx.ts hit
  | `imp_${Element8}`;

/** The eight elements a painted set covers. */
export type Element8 = "fire" | "water" | "ice" | "wind" | "earth" | "lightning" | "light" | "dark";
export const ELEMENTS8: readonly Element8[] = ["fire", "water", "ice", "wind", "earth", "lightning", "light", "dark"];

/** One painted file: its frame size in px, its frames (1 = a still image) and their speed at 1x. */
export type PaintedSpec = { w: number; h: number; frames: number; fps: number };

const ORB = { w: 512, h: 512, frames: 12, fps: 12 };
const STILL_ORB = { w: 512, h: 512, frames: 1, fps: 0 };
const STILL_HIT = { w: 512, h: 512, frames: 1, fps: 0 };
const STILL_MOTE = { w: 256, h: 256, frames: 1, fps: 0 };
const BAND = { w: 1024, h: 256, frames: 1, fps: 0 };
/** The heroes' varied impacts (imp_<element>): a strip of 16 cut pieces, one drawn per hit (impactVariety.ts). */
const IMP_STRIP = { w: 256, h: 256, frames: 16, fps: 0 };
export const PAINTED: Readonly<Record<PaintedName, PaintedSpec>> = {
  celestial_fire: ORB,
  celestial_water: ORB,
  celestial_ice: STILL_ORB,
  celestial_wind: ORB,
  celestial_earth: STILL_ORB,
  celestial_lightning: ORB,
  celestial_moon_light: STILL_ORB,
  celestial_moon_dark: STILL_ORB,
  arrow: { w: 512, h: 128, frames: 1, fps: 0 },
  arrow_rain: { w: 512, h: 160, frames: 1, fps: 0 },
  buff_axe: { w: 256, h: 256, frames: 1, fps: 0 },
  buff_fist: { w: 256, h: 256, frames: 1, fps: 0 },
  buff_cannon: { w: 256, h: 256, frames: 1, fps: 0 },
  buff_shield: { w: 256, h: 256, frames: 1, fps: 0 },
  buff_sword: { w: 256, h: 256, frames: 1, fps: 0 },
  buff_boneshield: { w: 256, h: 256, frames: 1, fps: 0 },
  hit_fire: STILL_HIT,
  hit_water: STILL_HIT,
  hit_ice: STILL_HIT,
  hit_wind: STILL_HIT,
  hit_earth: STILL_HIT,
  hit_lightning: STILL_HIT,
  hit_light: STILL_HIT,
  hit_dark: STILL_HIT,
  mote_fire: STILL_MOTE,
  mote_water: STILL_MOTE,
  mote_ice: STILL_MOTE,
  mote_wind: STILL_MOTE,
  mote_earth: STILL_MOTE,
  mote_lightning: STILL_MOTE,
  mote_light: STILL_MOTE,
  mote_dark: STILL_MOTE,
  slash_diag: STILL_HIT,
  slash_flat: { w: 512, h: 192, frames: 1, fps: 0 },
  slash_cross: STILL_HIT,
  mon_smoke: STILL_MOTE,
  mon_flame: STILL_MOTE,
  mon_bones: STILL_MOTE,
  mon_skull: STILL_MOTE,
  mon_poison: STILL_MOTE,
  mon_plague: STILL_HIT,
  mon_hit: STILL_HIT,
  mon_dirt: STILL_MOTE,
  mon_stun: STILL_MOTE,
  dk_hit: STILL_HIT,
  dk_slash: STILL_HIT,
  dk_rune: STILL_HIT,
  dk_soul: STILL_MOTE,
  rune_orb: STILL_HIT,
  band_fire: BAND,
  band_water: BAND,
  band_ice: BAND,
  band_wind: BAND,
  band_earth: BAND,
  band_lightning: BAND,
  band_light: BAND,
  band_dark: BAND,
  heal_ring: STILL_HIT,
  heal_rune: STILL_HIT,
  stream_fire: BAND,
  stream_water: BAND,
  stream_ice: BAND,
  stream_wind: BAND,
  stream_earth: BAND,
  stream_lightning: BAND,
  stream_light: BAND,
  stream_dark: BAND,
  trail_fire: BAND,
  trail_water: BAND,
  trail_ice: BAND,
  trail_wind: BAND,
  trail_earth: BAND,
  trail_lightning: BAND,
  trail_light: BAND,
  trail_dark: BAND,
  flame_tongue: { w: 256, h: 512, frames: 1, fps: 0 },
  water_strand: { w: 128, h: 512, frames: 1, fps: 0 },
  frost_mist: { w: 512, h: 256, frames: 1, fps: 0 },
  smoke_wisp: STILL_HIT,
  puff_fire: STILL_MOTE,
  puff_water: STILL_MOTE,
  puff_ice: STILL_MOTE,
  puff_wind: STILL_MOTE,
  puff_earth: STILL_MOTE,
  puff_lightning: STILL_MOTE,
  puff_light: STILL_MOTE,
  puff_dark: STILL_MOTE,
  flame_lick: { w: 256, h: 512, frames: 1, fps: 0 },
  water_flow: { w: 256, h: 512, frames: 1, fps: 0 },
  hanca_hit_fire: STILL_HIT,
  hanca_hit_water: STILL_HIT,
  hanca_hit_ice: STILL_HIT,
  hanca_hit_wind: STILL_HIT,
  hanca_hit_earth: STILL_HIT,
  hanca_hit_lightning: STILL_HIT,
  hanca_hit_light: STILL_HIT,
  hanca_hit_dark: STILL_HIT,
  tornado: { w: 512, h: 1024, frames: 1, fps: 0 },
  wind_flow: BAND,
  bsh_wave: { w: 512, h: 256, frames: 1, fps: 0 },
  bsh_veil: STILL_HIT,
  bsh_mist: STILL_HIT,
  bsh_wisp: STILL_MOTE,
  bsh_hit: STILL_HIT,
  bsh_wail: STILL_HIT,
  crit_burst: STILL_HIT,
  cannonball: STILL_MOTE,
  buff_arrow: { w: 256, h: 512, frames: 1, fps: 0 },
  debuff_arrow: { w: 256, h: 512, frames: 1, fps: 0 },
  bleed: STILL_MOTE,
  stun_star: STILL_MOTE,
  bgl_hit: STILL_HIT,
  bgl_dust: STILL_MOTE,
  bgl_quake: STILL_HIT,
  bgl_charge: STILL_HIT,
  bgl_plate: STILL_MOTE,
  lch_bolt: { w: 512, h: 256, frames: 1, fps: 0 },
  lch_hit: STILL_HIT,
  lch_nova: { w: 512, h: 256, frames: 1, fps: 0 },
  lch_miasma: STILL_HIT,
  lch_sigil: { w: 512, h: 256, frames: 1, fps: 0 },
  lch_pillar: { w: 256, h: 512, frames: 1, fps: 0 },
  lch_soul: STILL_MOTE,
  // a strip of IMP_SMOKE_FRAMES cuts, never played as an animation: one frame is picked per hit
  imp_smoke: { w: 256, h: 256, frames: 16, fps: 0 },
  imp_fire: IMP_STRIP, imp_water: IMP_STRIP, imp_ice: IMP_STRIP, imp_wind: IMP_STRIP, imp_earth: IMP_STRIP, imp_lightning: IMP_STRIP, imp_light: IMP_STRIP, imp_dark: IMP_STRIP,
  // three different hands in one strip, a frame per hand (never played)
  lch_hand: { w: 256, h: 512, frames: 3, fps: 0 },
  lch_column: { w: 256, h: 512, frames: 1, fps: 0 },
  wch_skull: STILL_MOTE,
  bgl_rib: STILL_MOTE,
};

/** The texture key a painted file loads under. */
export const paintedKey = (name: PaintedName) => `painted_${name}`;

const FOUND = import.meta.glob("../../assets/vfx/painted/*.png", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
/**
 * The folder's README, through the same relative path: found only when the
 * pattern above points at the real folder - a glob of a wrong path finds
 * nothing and says nothing (it did, once: one `../` too many).
 */
const README = import.meta.glob("../../assets/vfx/painted/README.md", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
export const PAINTED_DIR_FOUND = Object.keys(README).length === 1;

/**
 * The painted files there are, by name: `found` is import.meta.glob's map of
 * path -> URL. A file whose name is not in PAINTED is left out - and said, so
 * a misspelt file does not just quietly do nothing.
 */
export function paintedFiles(found: Record<string, string> = FOUND): { name: PaintedName; key: string; url: string }[] {
  const out: { name: PaintedName; key: string; url: string }[] = [];
  for (const [path, url] of Object.entries(found)) {
    const name = path.split("/").pop()!.replace(/\.png$/i, "");
    if (!(name in PAINTED)) {
      console.warn(`[paintedVfx] ${path}: no effect is called "${name}" - the names are in PAINTED (paintedVfx.ts)`);
      continue;
    }
    out.push({ name: name as PaintedName, key: paintedKey(name as PaintedName), url });
  }
  return out;
}

/** The names of the painted files the folder has. */
const FOUND_NAMES: ReadonlySet<string> = new Set(paintedFiles().map((f) => f.name));

/** A painted file once loaded: its key, frame size, frames and the looping animation of a strip. */
export type PaintedArt = { key: string; frameW: number; frameH: number; frames: number; anim: string | null };
const loaded = new Map<string, PaintedArt>();

type TextureLike = { getSourceImage(): { width: number; height: number }; add(name: number, source: number, x: number, y: number, w: number, h: number): unknown };
type SceneLike = {
  textures: { exists(key: string): boolean; get?(key: string): TextureLike };
  anims?: { exists(key: string): boolean; create(cfg: Record<string, unknown>): unknown };
  /** The battle scene fetches a file it was asked for and does not have (BattleSpriteScene._wantPainted). */
  _wantPainted?(name: PaintedName): void;
};

/**
 * Make each loaded painted file ready to draw: a strip cut into its frames,
 * with a looping animation at its fps. Called once the files are in.
 */
export function registerPainted(scene: SceneLike, files = paintedFiles()): void {
  for (const f of files) {
    if (!scene.textures.exists(f.key) || !scene.textures.get) continue;
    const spec = PAINTED[f.name];
    const tex = scene.textures.get(f.key);
    const img = tex.getSourceImage();
    // a still where a strip was meant: by its shape, under half a strip's width over height
    const still = spec.frames > 1 && img.width / img.height < (spec.frames * spec.w) / spec.h / 2;
    const frames = still ? 1 : Math.max(1, spec.frames);
    const frameW = Math.floor(img.width / frames), frameH = img.height;
    let anim: string | null = null;
    if (frames > 1) {
      for (let i = 0; i < frames; i++) tex.add(i, 0, i * frameW, 0, frameW, frameH);
      anim = `${f.key}@loop`;
      if (scene.anims && !scene.anims.exists(anim)) {
        scene.anims.create({ key: anim, frames: Array.from({ length: frames }, (_, i) => ({ key: f.key, frame: i })), frameRate: spec.fps, repeat: -1 });
      }
    }
    loaded.set(f.key, { key: f.key, frameW, frameH, frames, anim });
  }
}

/** The painted art for `name` when its file was there and has loaded, else null: draw as before. */
export function paintedArt(scene: SceneLike, name: PaintedName): PaintedArt | null {
  const key = paintedKey(name);
  if (scene.textures.exists(key)) return loaded.get(key) ?? null;
  // not loaded (2026-11-02, paintedPlan.ts): a battle loads only what its fighters can draw - one that is
  // there to load is fetched now, for the next time
  if (scene._wantPainted && FOUND_NAMES.has(name)) scene._wantPainted(name);
  return null;
}

/** test-only: forget what was registered */
export function _resetPainted(): void {
  loaded.clear();
}

/** Mohan 3's body for `element`: its orb, or for light, dark and an element with none, the moon. */
export function celestialArtOf(element: string | null | undefined): PaintedName {
  const orbs = ["fire", "water", "ice", "wind", "earth", "lightning"];
  if (element && orbs.includes(element)) return `celestial_${element}` as PaintedName;
  return element === "dark" ? "celestial_moon_dark" : "celestial_moon_light";
}

/** A buff symbol's painted name (spellLooks.ts BUFF_SYMBOLS keys `fx_sym_<x>`). */
export function buffArtOf(symbolKey: string): PaintedName | null {
  const name = `buff_${symbolKey.replace(/^fx_sym_/, "")}`;
  return name in PAINTED ? (name as PaintedName) : null;
}

/** The arrow's drawing is 128 px long (BattleSpriteScene._ensureArrowTexture): a painted one is shown as long. */
export const ARROW_DRAWN_W = 128;

/** The painted arrow for a shot, or for the rain (its own, else the shot's), else null: the drawn one. */
export function arrowArt(scene: SceneLike, rain: boolean): PaintedArt | null {
  return (rain ? paintedArt(scene, "arrow_rain") : null) ?? paintedArt(scene, "arrow");
}
