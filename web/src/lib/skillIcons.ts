/**
 * A spell's icon: the art on a black square (web/public/skills/<kit>/<spell>.png,
 * 256 px), no frame - every screen sets it inside its own frame. Generated
 * with Leonardo (2026-10-09), replaced by the icon pack the developer approved
 * on 2026-10-28.
 *
 * A monster's icon is its kit's own (`skills/<kit>/<spell>.png`). A hero's is
 * shared by the base and its elemental variants: a variant carries its
 * base's spells under its own prefix (`emberbo.longshot` is Longbo's
 * `longshot`), so the hero icons are looked up by the part after the dot
 * (`skills/hero/<spell>.png`, the same pack). A spell with no icon gets null;
 * every screen then fills its square with the socket alone (SpellIconArt).
 *
 * `?v=` is the files' version: the pack overwrote the Leonardo icons at the
 * same names, and a browser holding the old bytes would keep showing them.
 * Bump it with every new set.
 */
export const SKILL_ICON_IDS = [
  "skeleton.bone-fist", "skeleton.bone-crush", "skeleton.skull-bash",
  "gargoyle.stone-fist", "gargoyle.stone-pummel", "gargoyle.twin-slam",
  "witch.hex-bolt", "witch.plague-wave", "witch.dark-curse",
  "banshee.soul-shriek", "banshee.keening-wave", "banshee.death-veil",
  "bonegolem.bone-maul", "bonegolem.ossuary-ward", "bonegolem.grave-quake",
  "deathknight.death-strike", "deathknight.doom-blade", "deathknight.soul-harvest",
  "lich.soul-bolt", "lich.plague-nova", "lich.raise-the-fallen",
  "zombie.rotten-claw", "zombie.rotting-bite", "zombie.feral-lunge",
  "gravedigger.shovel-swing", "gravedigger.grave-strike", "gravedigger.grave-slam",
] as const;

/** The heroes' spells by their part after the dot - all 33 base spells. */
export const HERO_SPELL_ICONS = [
  "quick-shot", "charged-arrow", "split-arrow",
  "blade-strike", "air-slash", "crushing-slash",
  "smite", "healing-light", "blessing",
  "frost-spark", "frost-lance", "glacial-burst",
  "arcane-bolt", "bolt-barrage", "arcane-wave",
  "twin-fangs", "elbow-smash", "shadow-rend",
  "longshot", "arrow-rain", "piercing-shot",
  "cannon-shot", "rally-cry", "heavy-blast",
  "axe-swing", "war-roar", "rending-cleave",
  "moon-slash", "lunar-strike", "eclipse",
  "iron-fist", "war-cry", "fist-flurry",
] as const;

/** The icon files' version (see above). */
export const SKILL_ICON_VERSION = 2;

const HAS_ICON = new Set<string>(SKILL_ICON_IDS);
const HAS_HERO_ICON = new Set<string>(HERO_SPELL_ICONS);

export function skillIconUrl(id: string | null | undefined): string | null {
  if (!id) return null;
  const [kit, spell] = id.split(".");
  if (HAS_ICON.has(id)) return `/skills/${kit}/${spell}.png?v=${SKILL_ICON_VERSION}`;
  if (spell && HAS_HERO_ICON.has(spell)) return `/skills/hero/${spell}.png?v=${SKILL_ICON_VERSION}`;
  return null;
}
