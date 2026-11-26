/**
 * Where each spell icon's art lies on its file (web/public/skills/<kit>/<spell>.png):
 * [centre x, centre y, side] of its lit square, in percent of the file. The art
 * stops 4-10 % short of the file's edge, a different amount in each, so one
 * zoom would leave a rim on some and cut others (the developer, 2026-11-01: the
 * icon fills the tile up to its frame). `tools/spell_icon_fit/measure.cjs` prints
 * this table; spellIconFit.test.ts reads the files again.
 */
export const SPELL_ICON_FIT: Readonly<Record<string, readonly [number, number, number]>> = {
  "banshee/death-veil": [50.6, 51.2, 80.9],
  "banshee/keening-wave": [50.2, 49.6, 84],
  "banshee/soul-shriek": [49.8, 50.6, 83.2],
  "bonegolem/bone-maul": [50.8, 50, 84.4],
  "bonegolem/grave-quake": [49, 50.2, 84.8],
  "bonegolem/ossuary-ward": [49.8, 49.8, 80.1],
  "deathknight/death-strike": [52.9, 48.8, 82.8],
  "deathknight/doom-blade": [49, 49.4, 82.4],
  "deathknight/soul-harvest": [49.8, 50.4, 82.4],
  "gargoyle/stone-fist": [49.8, 49.6, 81.6],
  "gargoyle/stone-pummel": [50, 48, 86.7],
  "gargoyle/twin-slam": [49.8, 49.8, 84],
  "gravedigger/grave-slam": [49.4, 51.2, 84],
  "gravedigger/grave-strike": [49.2, 49.4, 82.4],
  "gravedigger/shovel-swing": [50.8, 50, 82.8],
  "hero/air-slash": [50.2, 51, 84.8],
  "hero/arcane-bolt": [51.4, 49.6, 82.4],
  "hero/arcane-wave": [49.6, 50.2, 84.4],
  "hero/arrow-rain": [49.6, 48.4, 85.2],
  "hero/axe-swing": [48.6, 49.6, 82.4],
  "hero/blade-strike": [50.2, 49.6, 83.2],
  "hero/blessing": [50.4, 47.9, 85.5],
  "hero/bolt-barrage": [47.9, 49.4, 79.3],
  "hero/cannon-shot": [51.6, 48.6, 82.8],
  "hero/charged-arrow": [49.6, 50, 91.4],
  "hero/crushing-slash": [49.4, 49.6, 82],
  "hero/eclipse": [48.6, 49.4, 86.3],
  "hero/elbow-smash": [49.8, 49.2, 87.1],
  "hero/fist-flurry": [47.9, 50.2, 82.4],
  "hero/frost-lance": [49, 51.8, 87.1],
  "hero/frost-spark": [50, 49.8, 80.5],
  "hero/glacial-burst": [49, 50, 84.8],
  "hero/healing-light": [50, 50.2, 80.1],
  "hero/heavy-blast": [48.4, 50, 83.6],
  "hero/iron-fist": [50.6, 50, 81.6],
  "hero/longshot": [50, 49.2, 86.7],
  "hero/lunar-strike": [48.2, 49.6, 81.6],
  "hero/moon-slash": [49.4, 52.5, 81.6],
  "hero/piercing-shot": [49, 48.8, 84.8],
  "hero/quick-shot": [50.4, 47.5, 83.6],
  "hero/rally-cry": [50, 50, 79.7],
  "hero/rending-cleave": [50.4, 50, 82.8],
  "hero/shadow-rend": [50.4, 50, 84.4],
  "hero/smite": [50.6, 47.3, 85.9],
  "hero/split-arrow": [50.8, 49.2, 83.6],
  "hero/twin-fangs": [48.8, 49.8, 79.7],
  "hero/war-cry": [50, 50, 84.4],
  "hero/war-roar": [49.4, 48, 84],
  "lich/plague-nova": [49.2, 49.8, 79.7],
  "lich/raise-the-fallen": [49.2, 50, 83.6],
  "lich/soul-bolt": [50, 49.6, 79.7],
  "skeleton/bone-crush": [49.8, 50.6, 83.2],
  "skeleton/bone-fist": [52.5, 50.2, 80.9],
  "skeleton/skull-bash": [51.8, 48.8, 81.3],
  "witch/dark-curse": [50, 50.2, 83.2],
  "witch/hex-bolt": [49.6, 49.4, 78.9],
  "witch/plague-wave": [49.8, 49.6, 87.1],
  "zombie/feral-lunge": [49.6, 49.8, 82.8],
  "zombie/rotten-claw": [50.8, 50.6, 77.3],
  "zombie/rotting-bite": [50.2, 51.6, 79.3],
};

/** A file not in the table: the whole file, a little in from the edge. */
const WHOLE_FILE: readonly [number, number, number] = [50, 50, 97];

/**
 * The picture's box in the tile, in percent of the tile: the file blown up and
 * moved so that its lit square is the tile. `src` is the icon's url (skillIcons.ts).
 */
export function spellIconBox(src: string): { left: number; top: number; size: number } {
  const key = src.match(/\/skills\/([^?]+)\.png/)?.[1];
  const [cx, cy, side] = (key && SPELL_ICON_FIT[key]) || WHOLE_FILE;
  const size = 10000 / side;
  return { left: 50 - (cx / 100) * size, top: 50 - (cy / 100) * size, size };
}
