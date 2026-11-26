/**
 * What a skill does, in one or two sentences - the PC battle's skill card,
 * shown while the pointer is on the skill's button (the developer, 2026-10-18).
 * Placeholders, every line: written from each skill's data, until the real
 * copy is written.
 *
 * The first sentence is written per skill NAME, the part of the id after the
 * dot: a base and its elemental variants share it, and every variant of a
 * name has the same targets, damage, hits and written effects
 * (skillDescription.test.ts holds that over the registry). The second is
 * built here from the variant's own data - the debuff its element makes of a
 * bare "debuff" (engine/elementEffects.ts), the one part that differs between
 * variants. Words, not numbers: light, normal, strong, heavy and massive damage
 * name bands of the damage multiplier (the test holds each line to its band),
 * small and big chance are under and from 50 % (`chanceWord`, the developer's
 * rule), and a sure effect has no chance word.
 *
 * Cooldown and reach are not here: the card shows them on their own line.
 */
import { DEFAULT_CONFIG } from "../../../src/game/config";
import { withElementDefault } from "../../../src/engine/elementEffects";
import type { Skill, SkillEffect } from "../../../src/types/entities";
import { chanceWord } from "./skillCard";

export const DESCRIPTION_BY_NAME: Record<string, string> = {
  // Heroes (one line for the base and its variants)
  "air-slash": "Hits every enemy for strong damage.",
  "arcane-bolt": "Hits one enemy for light damage.",
  "arcane-wave": "Hits every enemy for strong damage.",
  "arrow-rain": "Hits every enemy for strong damage, with a big chance to lower their Speed.",
  "axe-swing": "Hits one enemy for normal damage; a crit lands in two hits.",
  "blade-strike": "Hits one enemy for normal damage.",
  blessing: "Raises the Attack and Defense of every ally.",
  "bolt-barrage": "Hits every enemy for normal damage.",
  "cannon-shot": "Hits one enemy for normal damage, with a small chance to lower its Defense.",
  "charged-arrow": "Hits one enemy for strong damage.",
  "crushing-slash": "Hits one enemy for strong damage, then stuns it and makes it bleed.",
  eclipse: "Hits every enemy for heavy damage and lowers their Attack, Defense and Speed.",
  "elbow-smash": "Hits one enemy for strong damage, with a big chance to stun it.",
  "fist-flurry": "Hits one enemy four times for heavy damage, with a big chance to stun it; a crit lands as one blow.",
  "frost-lance": "Hits one enemy for strong damage.",
  "frost-spark": "Hits one enemy for light damage.",
  "glacial-burst": "Hits every enemy twice for strong damage.",
  "healing-light": "Heals every ally.",
  "heavy-blast": "Hits one enemy for heavy damage, with a big chance to lower its Defense.",
  "iron-fist": "Hits one enemy for normal damage, with a small chance to stun it.",
  longshot: "Hits one enemy for normal damage.",
  "lunar-strike": "Hits one enemy for heavy damage.",
  "moon-slash": "Hits one enemy for normal damage, with a big chance to make it bleed and, on a crit, a small chance to stun it.",
  "piercing-shot": "Hits one enemy for heavy damage, with a big chance to lower its Defense.",
  "quick-shot": "Hits one enemy for normal damage.",
  "rally-cry": "Raises the Attack of every ally.",
  "rending-cleave": "Hits one enemy twice for heavy damage, with a big chance to make it bleed; a crit lands in three hits.",
  "shadow-rend": "Hits one enemy twice for heavy damage, with a big chance to make it bleed.",
  smite: "Hits one enemy for light damage.",
  "split-arrow": "Hits every enemy for strong damage.",
  "twin-fangs": "Hits one enemy twice for normal damage, with a big chance to make it bleed.",
  "war-cry": "Raises the Attack and Speed of every ally.",
  "war-roar": "Raises the caster's own Attack and Speed.",
  // Monsters
  "bone-crush": "Hits one enemy for strong damage, with a big chance to poison it.",
  "bone-fist": "Hits one enemy for normal damage, with a small chance to poison it.",
  "bone-maul": "Hits one enemy for normal damage.",
  "dark-curse": "Hits every enemy for strong damage, with a big chance to poison them and lower their Defense and Speed.",
  "death-strike": "Hits one enemy for strong damage.",
  "death-veil": "Hits one enemy for strong damage, with a big chance to poison it and lower its Defense and Speed.",
  "doom-blade": "Hits one enemy for massive damage.",
  "feral-lunge": "Hits one enemy for strong damage, with a big chance to poison it and a big chance to stun it.",
  "grave-quake": "Hits one enemy for massive damage, with a big chance to stun it.",
  "grave-slam": "Hits one enemy for heavy damage, with a big chance to poison it and a big chance to stun it.",
  "grave-strike": "Hits one enemy for strong damage, with a big chance to poison it.",
  "hex-bolt": "Hits every enemy for light damage, with a big chance to poison them.",
  "keening-wave": "Hits every enemy for normal damage, with a big chance to poison them.",
  "ossuary-ward": "Raises the Defense of every ally.",
  "plague-nova": "Hits every enemy for strong damage, with a big chance to poison them.",
  "plague-wave": "Hits every enemy for normal damage, with a big chance to poison them.",
  "raise-the-fallen": "Brings every fallen ally back to life with part of their HP.",
  "rotten-claw": "Hits one enemy for normal damage, with a small chance to poison it.",
  "rotting-bite": "Hits one enemy for strong damage, with a big chance to poison it.",
  "shovel-swing": "Hits one enemy for normal damage, with a small chance to poison it.",
  "skull-bash": "Hits one enemy for strong damage, with a big chance to stun and poison it.",
  "soul-bolt": "Hits one enemy for normal damage.",
  "soul-harvest": "Hits every enemy for heavy damage and heals the caster for half the damage dealt.",
  "soul-shriek": "Hits one enemy for light damage, with a big chance to poison it.",
  "stone-fist": "Hits one enemy for normal damage.",
  "stone-pummel": "Hits one enemy for strong damage, with a big chance to poison it.",
  "twin-slam": "Hits one enemy twice for massive damage and poisons it.",
};

const STAT: Record<string, string> = { "atk-down": "Attack", "def-down": "Defense", "spd-down": "Speed" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const orList = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`);

/** The sentence for a debuff the caster's element made of a bare "debuff", or null for one this cannot name. */
function elementSentence(e: SkillEffect): string | null {
  const all = e.apply === "all-enemies";
  const stats = (e.oneOf ?? [e.type]).map((t) => STAT[t]);
  let verb: [string, string]; // [after "chance to", sure]
  if (stats.every(Boolean)) {
    const what = `${all ? "every enemy's" : "the target's"} ${orList(stats as string[])}`;
    verb = [`lower ${what}`, `Lowers ${what}`];
  } else if (e.type === "dot-burn" && !e.oneOf) {
    const whom = all ? "every enemy" : "the target";
    verb = [`burn ${whom}`, `Burns ${whom}`];
  } else return null;
  const turns = ` for ${e.duration} turn${e.duration === 1 ? "" : "s"}.`;
  return e.chance >= 100 ? `${verb[1]}${turns}` : `${cap(chanceWord(e.chance))} chance to ${verb[0]}${turns}`;
}

let index: Map<string, { skill: Skill; element: Parameters<typeof withElementDefault>[0] }> | null = null;
function lookup(skillId: string) {
  if (!index) {
    index = new Map();
    for (const t of Object.values(DEFAULT_CONFIG.heroes)) {
      for (const skill of t.skills) if (!index.has(skill.id)) index.set(skill.id, { skill, element: t.element });
    }
  }
  return index.get(skillId) ?? null;
}

/** The name's part of a skill id: `emberflen.quick-shot` -> `quick-shot`. */
export const skillNameKey = (skillId: string) => skillId.slice(skillId.lastIndexOf(".") + 1);

/** What the skill does, for its card; null for a skill with no line written. */
export function skillDescription(skillId: string): string | null {
  const line = DESCRIPTION_BY_NAME[skillNameKey(skillId)];
  if (!line) return null;
  const found = lookup(skillId);
  const extra = (found?.skill.effects ?? [])
    .filter((e) => e.elementDefault)
    .map((e) => elementSentence(withElementDefault(found!.element, e)))
    .filter((s): s is string => !!s);
  return [line, ...extra].join(" ");
}
