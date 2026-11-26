/**
 * The client's half of the server's latency measure (src/game/minigame.ts
 * LatencyTracker): every Arena response carries the server's clock
 * (`serverNow`); the next request hands it back with how long this client
 * held it. The server takes the difference as the round trip - it never asks
 * the client what its latency is. Holding time reported too LONG only makes
 * the trip look shorter, so a lie here buys nothing.
 */
let last: { serverNow: number; at: number } | null = null;

/** A response's `serverNow`, as it arrives. */
export function rememberServerNow(serverNow: unknown): void {
  if (typeof serverNow === "number" && Number.isFinite(serverNow)) last = { serverNow, at: performance.now() };
}

/** The query that hands the last one back, or "" with none. */
export function echoQuery(): string {
  if (!last) return "";
  const held = Math.max(0, Math.round(performance.now() - last.at));
  return `?echo=${last.serverNow}&held=${held}`;
}
