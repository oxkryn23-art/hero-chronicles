/**
 * WHICH PAINTED FILES A BATTLE LOADS BEFORE IT STARTS (2026-11-02).
 *
 * Every battle used to load all 129 painted files (25 MB) whatever its fighters could cast. Now it loads
 * the files its fighters' effects can draw - every wave's, and anyone a wave can raise - and nothing else;
 * a file an effect asks for that the plan did not hold is loaded the moment it is asked for (paintedArt's
 * `_wantPainted`), drawn as before until it is in.
 *
 * NEEDS is generated, never written by hand: `paintedPlan.test.ts` plays every skill of every fighter in
 * the config through the battle scene's own effect hooks (paintedAsks.ts) and fails when any of them asks
 * for a file its row does not hold. `UPDATE_PAINTED_NEEDS=1 npx vitest run src/lib/combat/paintedPlan.test.ts`
 * (in web/) writes the table again - after a new fighter, a new skill or an effect that draws a new file.
 */
import NEEDS from "./paintedNeeds.json";
import { paintedFiles, type PaintedName } from "./paintedVfx";

/** Drawn by no skill but by a state any fighter can be in: a stun's stars (spellFx.ts syncStuns). */
export const PAINTED_ALWAYS: readonly PaintedName[] = ["stun_star"];

const TABLE = NEEDS as Record<string, PaintedName[]>;

/** The painted files a battle with these fighters (config ids) can draw. An id the table has no row for: all. */
export function paintedNeedsOf(chars: Iterable<string>): Set<PaintedName> {
  const out = new Set<PaintedName>(PAINTED_ALWAYS);
  for (const c of chars) {
    const row = TABLE[c];
    if (!row) return new Set(paintedFiles().map((f) => f.name));
    for (const n of row) out.add(n);
  }
  return out;
}

/** test-only: the table as it is */
export const _NEEDS = TABLE;
