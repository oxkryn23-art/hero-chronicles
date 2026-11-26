/**
 * The spell window's one-sentence lore line. Placeholders, every one:
 * plain, nothing epic, until the real ones are written. The mechanics are never here - the window builds
 * those from the kit (`skillCard.ts`).
 *
 * Looked up by the full skill id first, then by its part after the dot: an
 * elemental variant's spells carry their base's suffix under the variant's
 * own prefix (`emberflen.quick-shot`), so one line serves the base and its
 * eight variants. A spell with no line shows none.
 */
const BY_ID: Record<string, string> = {
  // Monsters
  "skeleton.bone-fist": "A bony punch, thrown without a second thought.",
  "skeleton.bone-crush": "Old bones swung hard enough to crack new ones.",
  "skeleton.skull-bash": "A head-butt from a skull that feels nothing.",
  "gargoyle.stone-fist": "A fist of stone, heavy as a church wall.",
  "gargoyle.stone-pummel": "Stone beats on flesh until it gives.",
  "gargoyle.twin-slam": "Two stone fists, one after the other.",
  "witch.hex-bolt": "A muttered hex flung at everyone in reach.",
  "witch.plague-wave": "A sick green wind from the witch's cauldron.",
  "witch.dark-curse": "An old curse that rots, breaks and slows.",
  "banshee.soul-shriek": "A scream that chills one soul to the bone.",
  "banshee.keening-wave": "Her wailing rolls over the whole field.",
  "banshee.death-veil": "A grave shroud thrown over one victim.",
  "bonegolem.bone-maul": "A plain blow from a fist of bound bones.",
  "bonegolem.ossuary-ward": "Bone plates close round every ally.",
  "bonegolem.grave-quake": "He leaps and lands with the weight of a crypt.",
  "deathknight.death-strike": "A cold, practised cut of the black blade.",
  "deathknight.doom-blade": "One heavy swing meant to end the fight.",
  "deathknight.soul-harvest": "He reaps the living and keeps what he takes.",
  "lich.soul-bolt": "A bolt of stolen soul fire.",
  "lich.plague-nova": "Plague bursts out of him in every direction.",
  "lich.raise-the-fallen": "The dead of his court stand up again.",
  "zombie.rotten-claw": "A swipe of filthy, rotting nails.",
  "zombie.rotting-bite": "A bite nobody wants to remember.",
  "zombie.feral-lunge": "It throws itself at the weakest it can smell.",
  "gravedigger.shovel-swing": "Basic swing by an expert.",
  "gravedigger.grave-strike": "The shovel comes down like on fresh earth.",
  "gravedigger.grave-slam": "A full-strength slam, the kind that fills graves.",
  // Dohan renames Mohan's spells.
  "nightveil.moon-slash": "A thin cut that leaves a shadow behind.",
  "nightveil.lunar-strike": "A lunge under a fading moon.",
  "nightveil.eclipse": "Darkness falls over every enemy.",
};

const BY_SUFFIX: Record<string, string> = {
  // Heroes (one line for the base and its variants)
  "quick-shot": "A fast arrow, drawn and loosed in one breath.",
  "charged-arrow": "An arrow held a moment longer before it flies.",
  "split-arrow": "One arrow that splits over every enemy.",
  "blade-strike": "A plain, honest cut.",
  "air-slash": "A swing fast enough to cut the air.",
  "crushing-slash": "A heavy blow that leaves the target reeling.",
  smite: "A small flash of light at one enemy.",
  "healing-light": "Warm light that closes wounds.",
  blessing: "A short prayer that steadies the whole team.",
  "frost-spark": "A spark of cold at one enemy.",
  "frost-lance": "A spear of ice thrown straight.",
  "glacial-burst": "Cold bursts over every enemy.",
  "arcane-bolt": "A simple bolt of raw magic.",
  "bolt-barrage": "Several bolts, sent all at once.",
  "arcane-wave": "A wave of magic over the whole field.",
  "twin-fangs": "Two quick cuts, one from each blade.",
  "elbow-smash": "An elbow where it hurts most.",
  "shadow-rend": "A cut from the shadows.",
  longshot: "A careful shot from far away.",
  "arrow-rain": "Arrows fall on every enemy.",
  "piercing-shot": "A shot that does not stop at armour.",
  "cannon-shot": "One loud shot from the cannon.",
  "rally-cry": "A shout that lifts the team's spirits.",
  "heavy-blast": "A double charge of powder.",
  "axe-swing": "A wide swing of the axe.",
  "war-roar": "A roar that makes him hit harder.",
  "rending-cleave": "Two heavy cuts that bleed.",
  "moon-slash": "A quick cut in the moonlight.",
  "lunar-strike": "A lunge with the whole weight behind it.",
  eclipse: "Light dims over every enemy.",
  "iron-fist": "A straight punch with a hard fist.",
  "war-cry": "A shout that gets everyone moving.",
  "fist-flurry": "Four fast punches.",
};

export function skillLore(id: string | null | undefined): string | null {
  if (!id) return null;
  if (BY_ID[id]) return BY_ID[id]!;
  const suffix = id.slice(id.indexOf(".") + 1);
  return BY_SUFFIX[suffix] ?? null;
}

/** For the test: every authored line, by key. */
export const LORE_KEYS = { byId: Object.keys(BY_ID), bySuffix: Object.keys(BY_SUFFIX) };
