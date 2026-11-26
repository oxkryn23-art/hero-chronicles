/**
 * What the spell window says, built from the kit's own data (the server's
 * `skillView`, src/server/skillView.ts) - so a changed spell changes its
 * window without anyone touching this file. The only authored text is the
 * one-sentence lore line (`skillLore.ts`, placeholders) and the spell icon
 * (`skillIcons.ts`).
 *
 * The developer's spec (2026-10-09): the name; AoE or single target with the
 * cooldown; the buff or debuff in ONE line ("Attack, Defense buff", "Small
 * chance to stun" - under 50 % is small, 50 % and over is big; no effect, no
 * line); a short lore line.
 */
import type { SkillRef, SkillEffectRef } from "./api";

/** "AoE" for anything that reaches a whole side (and the revive, which
 *  raises every fallen ally), "Single target" for one, "Self" for the caster. */
export function skillReach(skill: SkillRef): string {
  if (skill.revivePct != null) return "AoE";
  const t = skill.targetType ?? "";
  if (t.startsWith("all-")) return "AoE";
  if (t === "self") return "Self";
  return "Single target";
}

export function skillCooldown(skill: SkillRef): string {
  const c = skill.cooldown ?? 0;
  return c ? `Cooldown ${c} turn${c === 1 ? "" : "s"}` : "No cooldown";
}

const BUFF_NAME: Record<string, string> = {
  "atk-up": "Attack", "def-up": "Defense", "spd-up": "Speed", heal: "Heal",
};
const DEBUFF_VERB: Record<string, string> = {
  stun: "stun", "dot-poison": "poison", "dot-burn": "burn", "dot-bleed": "bleed",
  "atk-down": "lower Attack", "def-down": "lower Defense", "spd-down": "lower Speed",
};
const ATTR: Record<string, string> = {
  "atk-down": "Attack", "def-down": "Defense", "spd-down": "Speed",
};

/** Under 50 % is small, 50 % and over is big (the developer's rule). */
export const chanceWord = (chance: number) => (chance < 50 ? "small" : "big");

const list = (xs: string[], last = "and") =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} ${last} ${xs[xs.length - 1]}`;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function debuffPhrase(e: SkillEffectRef): string {
  // A drawn effect (light/dark's bare debuff): one of the candidates per cast.
  if (e.oneOf && e.oneOf.length > 1) {
    const attrs = e.oneOf.map((t) => ATTR[t]);
    if (attrs.every(Boolean)) return `lower ${list(attrs as string[], "or")}`;
    return list(e.oneOf.map((t) => DEBUFF_VERB[t] ?? t), "or");
  }
  return DEBUFF_VERB[e.type] ?? e.type;
}

/** "poison and stun"; the stat drops folded into one "lower Defense and
 *  Speed", set off by a comma so the line never says "and" twice in a row. */
function phrases(g: string[]): string {
  const lowers = g.filter((p) => p.startsWith("lower ") && !/ or /.test(p)).map((p) => p.slice(6));
  const rest = g.filter((p) => !(p.startsWith("lower ") && !/ or /.test(p)));
  if (!lowers.length) return list(rest);
  return [...rest, `lower ${list(lowers)}`].join(", ");
}

/**
 * The buff / debuff line, or null for a spell with no effect. Buffs read
 * "Attack, Defense buff"; debuffs "Big chance to poison, lower Defense and
 * lower Speed", grouped by small / big; an on-crit debuff says so.
 */
export function skillEffectLine(skill: SkillRef): string | null {
  const effects = skill.effects ?? [];
  const buffs: string[] = [];
  const groups = new Map<string, string[]>(); // "big" / "small" / "... on a crit" -> phrases
  for (const e of effects) {
    if (BUFF_NAME[e.type]) {
      const n = BUFF_NAME[e.type]!;
      if (!buffs.includes(n)) buffs.push(n);
      continue;
    }
    const key = `${chanceWord(e.chance)}${e.onCrit ? " crit" : ""}`;
    const g = groups.get(key) ?? [];
    const p = debuffPhrase(e);
    if (!g.includes(p)) g.push(p);
    groups.set(key, g);
  }
  const parts: string[] = [];
  if (buffs.length) parts.push(`${buffs.join(", ")} buff`);
  for (const key of ["big", "small", "big crit", "small crit"]) {
    const g = groups.get(key);
    if (!g) continue;
    const [size, crit] = key.split(" ");
    parts.push(`${size} chance to ${phrases(g)}${crit ? " on a crit" : ""}`);
  }
  if (!parts.length) return null;
  return cap(parts.join("; "));
}
