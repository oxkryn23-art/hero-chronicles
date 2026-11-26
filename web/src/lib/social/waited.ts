/**
 * How long something has been waiting, in the coarsest unit that is still
 * true. A player needs "is this stale?", not a stopwatch.
 *
 * Shared by the guild join queue and the friend inbox: both show an age
 * computed on the CLIENT from a SERVER timestamp, so both have to read a
 * negative age (a skewed device clock) as "just now" rather than the future.
 */
export function waitedLabel(waitedMs: number): string {
  const minutes = Math.floor(waitedMs / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} d ago`;
}
