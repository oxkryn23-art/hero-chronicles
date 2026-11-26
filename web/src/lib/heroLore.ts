/**
 * The Heroes screen's INFO tab: a short story for every hero and a line on
 * what its class does in a fight. Placeholders, every one,
 * until the real ones are written.
 *
 * ONE STORY PER FAMILY. A base and its eight elemental variants play the same
 * character in another element (src/game/variants.ts), so they share one
 * story, told with each one's own name and element. A variant is the same sex
 * as its base, so the pronouns are the
 * family's. A hero with no family here (a monster) gets the plain fallback.
 *
 * THE ROLE LINES FOLLOW `CLASS_MODS` (src/game/config.ts): a mage +20 % ATK
 * and -15 % HP, a warrior +20 % DEF and -15 % ATK, and so on. Change a class's
 * numbers and its line here says something untrue.
 */
import { variantBaseOf } from "../../../src/game/variants";

/** How each element colours a story: where the hero comes from, what they wield. */
const ELEMENT_WORDS: Record<string, { home: string; power: string }> = {
  fire: { home: "the ash fields of the south", power: "fire" },
  water: { home: "a fishing town on the grey coast", power: "the tide" },
  wind: { home: "the cliff villages above the clouds", power: "the wind" },
  earth: { home: "the deep valleys of the old forest", power: "the earth" },
  ice: { home: "the frozen north", power: "frost" },
  lightning: { home: "the storm peaks", power: "lightning" },
  light: { home: "a temple city of white stone", power: "light" },
  dark: { home: "the shadowed marshes", power: "shadow" },
};

type Words = { name: string; home: string; power: string };

/** By BASE id: the story its whole family tells. */
const FAMILY: Record<string, (w: Words) => string> = {
  longbo: ({ name, home, power }) =>
    `${name} grew up in ${home}, where a hunter who misses goes hungry. He carries a longbow taller than himself and arrows fletched with ${power}. He rarely speaks, but he never misses twice.`,
  flena: ({ name, home, power }) =>
    `${name} is an elf scout from ${home} who learned to shoot before she learned to read. Her arrows carry ${power}, and she likes to loose a whole volley at once. She is the first to spot an ambush and the first to laugh about it afterwards.`,
  hanca: ({ name, home, power }) =>
    `${name} is a flintlock duellist from ${home} who settles every argument at twenty paces. She loads her pistol with powder touched by ${power}, and the bang is louder than it should be. She has never lost a duel, and she keeps count.`,
  dagerna: ({ name, home, power }) =>
    `${name} is a dagger rogue from ${home} who works best where nobody is looking. Her blades are quick and dipped in ${power}, and the cuts keep bleeding. She owes money in three cities and has a friend in every one of them.`,
  memfis: ({ name, home, power }) =>
    `${name} was a caravan guard on the roads out of ${home} until the caravans stopped coming back. He swings a heavy blade with ${power} behind it and stands in front so that others do not have to. He is not clever, he knows it, and he is fine with that.`,
  mesna: ({ name, home, power }) =>
    `${name} is a giant axeman from ${home}, older than he looks and stronger than he lets on. His axe falls with the weight of ${power}, and his battle cry has scattered whole warbands. He fights for whoever feeds him well, and stays loyal for exactly as long.`,
  feekin: ({ name, home, power }) =>
    `${name} is a bare-fisted brawler from ${home} who never saw the point of a weapon. His punches land with the force of ${power}, and his war cry wakes up the whole team. He has broken more tables than jaws, but not by much.`,
  mohan: ({ name, home, power }) =>
    `${name} is a pale duellist from ${home} with a thin blade and far too much hair. He fights with the grace of ${power} and finishes with a kick nobody sees coming. He claims noble blood, and nobody has yet dared to ask for proof.`,
  lena: ({ name, home, power }) =>
    `${name} is a healer raised in ${home}, where every wound is treated as a prayer. She calls on ${power} to close cuts and steady shaking hands. She would rather keep a friend alive than win a fight, but she knows the two often go together.`,
  ryass: ({ name, home, power }) =>
    `${name} is a young mage from ${home} who learned his spells from books he was not meant to read. He shapes ${power} into bolts and storms, and he is still a little surprised every time it works. His teachers called him reckless; his enemies call him worse.`,
  grayet: ({ name, home, power }) =>
    `${name} is an old mage from ${home} who has outlived most of his students and all of his rivals. His crystal staff holds ${power}, and he can bring it down on a whole battlefield at once. He walks slowly, speaks slowly, and is never late.`,
};

/** The hero's story: its family's, in its own name and element. */
export function heroStory(heroId: string, name: string, element: string | null): string {
  const family = FAMILY[variantBaseOf(heroId) ?? heroId];
  const words = element ? ELEMENT_WORDS[element] : undefined;
  if (!family || !words) return `No story has been written for ${name} yet.`;
  return family({ name, ...words });
}

/** What each class does in a fight, in plain words (see the header). */
const ROLE: Record<string, string> = {
  mage: "High damage and the hardest critical hits, but fragile: low HP, defence and resistance. Keep them behind a sturdy front line.",
  warrior: "The front line: high HP, defence and resistance, but slow and low on damage. Takes the hits so the rest of the team does not have to.",
  hunter: "Fast and steady damage: acts more often than most, with solid attack and average durability. Its critical hits are a little softer.",
  cleric: "Support: quick to act, with strong holy power for healing and protecting allies, and good resistance - but low HP and defence.",
};

/** The class's role line, or null for a class this file does not know. */
export function classRole(heroClass: string | null | undefined): string | null {
  return (heroClass && ROLE[heroClass]) || null;
}
