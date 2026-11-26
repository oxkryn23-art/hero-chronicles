/**
 * A skill as the client shows it. Carries the REAL mechanical numbers off the
 * engine's own `Skill` — there is no authored prose description anywhere in
 * this project, so the client builds its explanation from these instead of
 * inventing flavour text.
 *
 * A bare "debuff" (`elementDefault`) is resolved here to the hero's OWN
 * element's, with the same engine table the battle uses, so a variant's spell
 * window names its own debuff, not its base's. Light and dark's come out as a
 * `oneOf` — the candidates, since the battle draws one per cast.
 */

import { withElementDefault } from "../engine/elementEffects";
import type { Element, Skill } from "../types/entities";

export const skillView = (t: { skills: Skill[]; element?: Element }, count: number) =>
  t.skills.slice(0, Math.max(0, count)).map((s) => ({
    id: s.id,
    name: s.name,
    cooldown: s.cooldown,
    targetType: s.targetType,
    // With a split, its length is the (non-crit) hit count.
    hits: s.hitSplit?.length ?? s.hits ?? 1,
    damageMultiplier: s.damageMultiplier ?? null,
    hitSplit: s.hitSplit ?? null,
    critHitSplit: s.critHitSplit ?? null,
    drainPct: s.drainPct ?? null,
    revivePct: s.revivePct ?? null,
    healMultiplier: s.healMultiplier ?? null,
    effects: (s.effects ?? []).map((listed) => {
      const e = withElementDefault(t.element, listed);
      return {
        type: e.type, duration: e.duration, chance: e.chance,
        value: e.value ?? null, apply: e.apply,
        oneOf: e.oneOf ?? null,
        onCrit: e.onCrit ?? false,
      };
    }),
  }));
