/**
 * A tileable smooth noise, size x size, values 0..255: random values on a coarse lattice that wraps, interpolated
 * with a cubic. Seeded, so every visit draws the same mist.
 */
export function tileNoise(size = 256, cells = 32, seed = 0x5eed): Uint8Array {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const lat = new Float32Array(cells * cells);
  for (let i = 0; i < lat.length; i++) lat[i] = rnd();
  const at = (x: number, y: number) => lat[((y + cells) % cells) * cells + ((x + cells) % cells)]!;
  // Catmull-Rom between lattice values
  const cr = (a: number, b: number, c: number, d: number, t: number) =>
    b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const out = new Uint8Array(size * size);
  const step = cells / size;
  let lo = Infinity, hi = -Infinity;
  const raw = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = y * step, iy = Math.floor(fy), ty = fy - iy;
    for (let x = 0; x < size; x++) {
      const fx = x * step, ix = Math.floor(fx), tx = fx - ix;
      const row = (j: number) => cr(at(ix - 1, j), at(ix, j), at(ix + 1, j), at(ix + 2, j), tx);
      const v = cr(row(iy - 1), row(iy), row(iy + 1), row(iy + 2), ty);
      raw[y * size + x] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  for (let i = 0; i < raw.length; i++) out[i] = Math.round(((raw[i]! - lo) / (hi - lo)) * 255);
  return out;
}
