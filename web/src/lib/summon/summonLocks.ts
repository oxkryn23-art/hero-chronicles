/**
 * Why a SUMMON button cannot be pressed (lib/ui/lockHint.ts), or null. The
 * same counts the server refuses on (src/game/summon.ts: "no summon
 * scrolls", "no premium summon scrolls", "need 10 scrolls, have N"); the
 * server still checks them.
 */
export interface SummonStock {
  freeRollReady: boolean;
  scrolls: number;
  premiumScrolls: number;
}

export function summonLock(kind: "basic" | "premium", w: SummonStock): string | null {
  if (kind === "basic") return w.freeRollReady || w.scrolls >= 1 ? null : "No summon scrolls left";
  return w.premiumScrolls >= 1 ? null : "No premium summon scrolls left";
}

export function summonX10Lock(kind: "basic" | "premium", w: SummonStock): string | null {
  const have = kind === "basic" ? w.scrolls : w.premiumScrolls;
  const what = kind === "basic" ? "summon scrolls" : "premium summon scrolls";
  return have >= 10 ? null : `Needs 10 ${what} (you have ${have})`;
}
