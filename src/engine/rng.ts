/**
 * Seeded, deterministic PRNG for combat.
 *
 * Uses sfc32 (32-bit, fast, good distribution) seeded via cyrb128. The full
 * generator state is four 32-bit integers, so it is trivially serializable —
 * a battle can be paused mid-resolution, its RNG state persisted, and resumed
 * with an identical continuation. NEVER use Math.random anywhere in the engine.
 */

export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
}

/** Hash an arbitrary string into four 32-bit seed integers (cyrb128). */
function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [
    (h1 ^ h2 ^ h3 ^ h4) >>> 0,
    (h2 ^ h1) >>> 0,
    (h3 ^ h1) >>> 0,
    (h4 ^ h1) >>> 0,
  ];
}

export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: string | number) {
    const [a, b, c, d] = cyrb128(typeof seed === "number" ? `n:${seed}` : seed);
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
  }

  /** Reconstruct a generator from a previously serialized state. */
  static fromState(state: RngState): Rng {
    const rng: Rng = Object.create(Rng.prototype);
    rng.a = state.a | 0;
    rng.b = state.b | 0;
    rng.c = state.c | 0;
    rng.d = state.d | 0;
    return rng;
  }

  /** Snapshot the current generator state (serializable). */
  getState(): RngState {
    return { a: this.a, b: this.b, c: this.c, d: this.d };
  }

  /** Next unsigned 32-bit integer. */
  nextUint32(): number {
    this.a |= 0;
    this.b |= 0;
    this.c |= 0;
    this.d |= 0;
    const t = ((this.a + this.b) | 0) + this.d | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Float in [0, 1). */
  nextFloat(): number {
    return this.nextUint32() / 4294967296;
  }

  /** Integer in [0, maxExclusive). */
  int(maxExclusive: number): number {
    if (maxExclusive <= 0) return 0;
    return this.nextUint32() % maxExclusive;
  }

  /**
   * Roll a percent chance. `percent` may be fractional; resolved at 0.01%
   * granularity. <=0 is always false, >=100 always true (no RNG draw consumed
   * in those edge cases — important: keep draw counts stable across calls).
   */
  chance(percent: number): boolean {
    if (percent <= 0) return false;
    if (percent >= 100) return true;
    return this.int(10000) < Math.round(percent * 100);
  }
}
