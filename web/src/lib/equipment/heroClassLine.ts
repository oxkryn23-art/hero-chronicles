/**
 * The class line under a hero's name in the PC Heroes window: "Class: Hunter".
 * The class is the one the server sends (HeroView.class, the hero's config
 * `class`) - the one equipGear checks gear against - never a guess from the
 * hero's role or art.
 *
 * A hero with no class in the config wears rings alone. The monsters (the
 * eight dark ones and the Bone Golem: monsterArt.ts, the one list of them)
 * read "Class: Monster" (the developer, 2026-11-02). "Class: None" is for a
 * classless hero that is not a monster - none since Memfis's line became
 * warriors the same day; heroClassLine.test.ts fails if one appears.
 */
import { isMonsterAvatar } from "../monsterArt";

export const NO_CLASS = "None";
export const MONSTER_CLASS = "Monster";

export function heroClassLine(heroClass: string | null | undefined, heroId: string): string {
  if (heroClass) return `Class: ${heroClass.charAt(0).toUpperCase()}${heroClass.slice(1)}`;
  return `Class: ${isMonsterAvatar(heroId) ? MONSTER_CLASS : NO_CLASS}`;
}
