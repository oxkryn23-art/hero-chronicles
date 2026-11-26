/**
 * THE KILLCAM (2026-10-09, the developer's pick of three prototypes: "B -
 * hit-stop") - a short finishing moment on the LAST kill of a wave or of the
 * battle, and on nothing else.
 *
 * The whole scene stops on the blow that lands it, the victim flashes white
 * and a ring goes out from it, its number lands big; then time eases back.
 * The stage itself never moves (a crit or a kill never moves the whole
 * stage) - the prototype's punch zoom of the stage is left
 * out for that reason.
 *
 * ONE clock for both sides: Battle.svelte's walk reads warpAt() as the
 * Phaser scene's clips, tweens and timers do, from the same `startedAt`.
 *
 * SPEED: the look runs at the battle's speed, but never faster than
 * KILLCAM_PACE_MAX: at 3x the plain division left a 73 ms freeze, too short
 * to read. 900 ms at 1x, 450 ms at 2x and 3x.
 *
 * ALWAYS ON. It had a switch in Settings from 2026-10-09 until 2026-10-11,
 * when the developer took it out: Settings keeps only what must be there.
 */
type Ev = { type: string } & Record<string, unknown>;

/**
 * THE RULE - the one place it is decided. A killcam plays for a beat when,
 * and only when:
 *   - the beat kills someone, and
 *   - the NEXT beat starts with `wave-start` or `battle-end`.
 * The engine checks the outcome at the top of its loop, before the next turn
 * can log anything (src/engine/index.ts, manual.ts), so a kill that ends a
 * wave is ALWAYS followed directly by the next wave's `wave-start` or by
 * `battle-end`, inside the same response - and an ordinary kill never is.
 */
export function killcamFor(beat: readonly Ev[], next: Ev | undefined): boolean {
  return beat.some((e) => e.type === "unit-defeated")
    && (next?.type === "wave-start" || next?.type === "battle-end");
}

/**
 * The beat's LAST death - the killcam fires with the hit that carries it,
 * never earlier: a multi-hit cast can kill one enemy on its first hit and the
 * wave's last on its third. Compared by identity, so the caller asks
 * `segment.includes(lastDeathOf(beat))`.
 */
export function lastDeathOf(beat: readonly Ev[]): Ev | undefined {
  for (let i = beat.length - 1; i >= 0; i--) if (beat[i]!.type === "unit-defeated") return beat[i];
  return undefined;
}

/** The look's length at 1x, from the moment its blow lands. */
export const KILLCAM_MS = 900;
/** The hit-stop: the scene frozen, from the blow, at 1x. */
export const KILLCAM_STOP_MS = 220;
/** The look never runs faster than this - see SPEED above. */
export const KILLCAM_PACE_MAX = 2;

/** The look's own pace at a battle speed: the speed, up to KILLCAM_PACE_MAX. */
export function killcamPace(speed: number): number {
  return Math.min(Math.max(1, speed), KILLCAM_PACE_MAX);
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };

/**
 * The scene's time scale `t` look-ms after the blow (0 = frozen, 1 = normal):
 * frozen through the hit-stop, a slow 0.35 for 200 ms, then easing back.
 * Before 0 and from the look's end on it is 1.
 */
export function warpAt(t: number): number {
  if (t < 0 || t >= KILLCAM_MS) return 1;
  if (t < KILLCAM_STOP_MS) return 0;
  if (t < 420) return 0.35;
  return 0.35 + 0.65 * smooth((t - 420) / 480);
}

/**
 * The time the look takes out of the replay, in look-ms (divide by the pace
 * for real ms): what the scene lost to its stopped and slowed clock. The beat
 * waits this much longer, so a death clip held by the look still ends, and
 * fades, before the next wave arrives.
 */
export function killcamDebtMs(): number {
  let lost = 0;
  for (let t = 0; t < KILLCAM_MS; t += 5) lost += (1 - warpAt(t)) * 5;
  return Math.round(lost);
}
