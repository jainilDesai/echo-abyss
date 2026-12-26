/** Small seeded generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded smooth value noise in -1..1. */
export function valueNoise(seed: number): (x: number, y: number, z: number) => number {
  const random = rng(seed);
  const table = Float32Array.from({ length: 4096 }, () => random() * 2 - 1);
  const at = (x: number, y: number, z: number) =>
    table[(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & 4095]!;
  return (x, y, z) => {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let u = x - ix, v = y - iy, w = z - iz;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    w = w * w * (3 - 2 * w);
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    return mix(
      mix(mix(at(ix, iy, iz), at(ix + 1, iy, iz), u), mix(at(ix, iy + 1, iz), at(ix + 1, iy + 1, iz), u), v),
      mix(mix(at(ix, iy, iz + 1), at(ix + 1, iy, iz + 1), u), mix(at(ix, iy + 1, iz + 1), at(ix + 1, iy + 1, iz + 1), u), v),
      w,
    );
  };
}
