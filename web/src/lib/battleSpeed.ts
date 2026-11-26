/**
 * The battle speed the player picked (1x / 2x / 3x), remembered per kind of
 * fight: PvE and the Arena each have their own (2026-10-17). The Arena starts
 * at 2x - the developer's call - and a dungeon keeps 1x; a change in one never
 * reaches the other.
 *
 * Client only: the speed paces the replay of what the server already decided.
 * The server's turn clock allows for the Arena's default
 * (`config.pvp.live.turnAllowance.atSpeed`), and a test holds the two together.
 */

/** A fresh profile's speed in a dungeon and the Tower. */
export const PVE_DEFAULT_SPEED = 1;
/** A fresh profile's speed in every Arena mode: ranked, casual and the event. */
export const PVP_DEFAULT_SPEED = 2;

export const SPEED_KEY = { pve: "hc_speed", pvp: "hc_speed_pvp" } as const;
export type SpeedKind = keyof typeof SPEED_KEY;

const SPEEDS = new Set([1, 2, 3]);

/** The stored speed of `kind`, else its default. */
export function readSpeed(kind: SpeedKind): number {
  const fallback = kind === "pvp" ? PVP_DEFAULT_SPEED : PVE_DEFAULT_SPEED;
  try {
    const v = Number(localStorage.getItem(SPEED_KEY[kind]));
    return SPEEDS.has(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

/** Remember `n` as the speed of `kind`, and only of `kind`. */
export function writeSpeed(kind: SpeedKind, n: number): void {
  try {
    localStorage.setItem(SPEED_KEY[kind], String(n));
  } catch {
    /* private mode: the speed lasts this session */
  }
}
