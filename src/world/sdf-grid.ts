import type { Vec3 } from '../acoustics/types.ts';

/** Sampled clearance field. Positive in water (metres to rock, roughly), negative inside rock. */
export class SdfGrid {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly cell: number;
  readonly data: Float32Array<ArrayBuffer>;

  constructor(nx: number, ny: number, nz: number, cell: number, data = new Float32Array(nx * ny * nz)) {
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;
    this.cell = cell;
    this.data = data;
  }

  /** Sample `fn` over a box of `size` metres. The outermost layer is always rock, so nothing leaks out. */
  static from(fn: (x: number, y: number, z: number) => number, size: Vec3, cell: number): SdfGrid {
    const [nx, ny, nz] = size.map((s) => Math.round(s / cell) + 1) as Vec3;
    const g = new SdfGrid(nx, ny, nz, cell);
    let i = 0;
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const edge = Math.min(x, y, z, nx - 1 - x, ny - 1 - y, nz - 1 - z) * cell - cell;
          g.data[i++] = Math.min(fn(x * cell, y * cell, z * cell), edge);
        }
    return g;
  }

  /** Trilinear clearance at a point; outside the grid is rock. */
  sample(x: number, y: number, z: number): number {
    const { nx, ny, nz, cell, data } = this;
    x /= cell;
    y /= cell;
    z /= cell;
    if (!(x >= 0 && y >= 0 && z >= 0 && x < nx - 1 && y < ny - 1 && z < nz - 1)) return -1;
    const ix = x | 0, iy = y | 0, iz = z | 0;
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const i = ix + nx * (iy + ny * iz);
    const j = i + nx * ny;
    const a = data[i]! + (data[i + 1]! - data[i]!) * fx;
    const b = data[i + nx]! + (data[i + nx + 1]! - data[i + nx]!) * fx;
    const c = data[j]! + (data[j + 1]! - data[j]!) * fx;
    const d = data[j + nx]! + (data[j + nx + 1]! - data[j + nx]!) * fx;
    const e = a + (b - a) * fy;
    return e + (c + (d - c) * fy - e) * fz;
  }

  /** Unit normal pointing into the water. */
  normal(x: number, y: number, z: number): Vec3 {
    const h = this.cell * 0.75;
    const gx = this.sample(x + h, y, z) - this.sample(x - h, y, z);
    const gy = this.sample(x, y + h, z) - this.sample(x, y - h, z);
    const gz = this.sample(x, y, z + h) - this.sample(x, y, z - h);
    const l = Math.hypot(gx, gy, gz) || 1;
    return [gx / l, gy / l, gz / l];
  }

  /** March along a unit direction. Returns distance to rock, or `max` if none was met. */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
    let t = 0;
    while (t < max) {
      const d = this.sample(ox + dx * t, oy + dy * t, oz + dz * t);
      if (d <= 0) return t;
      // Displaced distances overestimate clearance, so step short of the reported value.
      t += Math.max(this.cell * 0.35, d * 0.7);
    }
    return max;
  }

  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return l < 1e-6 || this.raycast(ax, ay, az, dx / l, dy / l, dz / l, l) >= l;
  }
}
