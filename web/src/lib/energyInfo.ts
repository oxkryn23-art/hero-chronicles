/**
 * What the energy "+" tells the player (the developer, 2026-10-11): when energy
 * comes back and how much it holds, in place of a shop tab with nothing on it.
 * Display only - the server regenerates energy and owns its clock; this reads
 * the account's energy and cap and the config's regeneration step.
 *
 * "About": the account does not say how far into the current step it is, so
 * the time to full counts whole steps.
 */
export interface EnergyRefillInfo {
  /** "+1 every 10 min" */
  rate: string;
  /** "Max 120" */
  max: string;
  /** "Full in about 3 h 20 min", "Full", or above the max. */
  full: string;
}

/** 10 min, 3 h 20 min, 20 h. Rounded up to a whole minute. */
export function formatDuration(ms: number): string {
  const totalMin = Math.max(0, Math.ceil(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function energyRefillInfo(energy: number, cap: number, regenMs: number): EnergyRefillInfo {
  const full = energy > cap
    ? `Above the max - it refills again below ${cap}`
    : energy === cap
      ? "Full"
      : `Full in about ${formatDuration((cap - energy) * regenMs)}`;
  return { rate: `+1 every ${formatDuration(regenMs)}`, max: `Max ${cap}`, full };
}

/**
 * The one line the HUD's energy bolt shows under the pointer (the developer,
 * 2026-10-12: "+1 every 20 minutes", nothing else): the config's
 * regeneration step, so a changed step changes the line.
 */
export function energyRegenHint(regenMs: number): string {
  const min = Math.max(1, Math.round(regenMs / 60000));
  if (min % 60 === 0) {
    const h = min / 60;
    return `+1 every ${h === 1 ? "hour" : `${h} hours`}`;
  }
  return `+1 every ${min} minute${min === 1 ? "" : "s"}`;
}
