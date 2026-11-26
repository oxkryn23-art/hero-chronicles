/**
 * A tap on a hero in the ranked pick: a picked hero leaves the team, an
 * unpicked one joins it while there is room. Returns the SAME array when
 * nothing changes (a full team), so the caller sends nothing.
 */
export function togglePick(chosen: readonly string[], instanceId: string, size: number): string[] {
  if (chosen.includes(instanceId)) return chosen.filter((id) => id !== instanceId);
  if (chosen.length >= size) return chosen as string[];
  return [...chosen, instanceId];
}
