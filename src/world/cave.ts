import type { Vec3 } from '../acoustics/types.ts';
import { rng, valueNoise } from './noise.ts';
import { SdfGrid } from './sdf-grid.ts';

const SIZE: Vec3 = [80, 36, 84];
const CELL = 0.5;

export interface Cave {
  grid: SdfGrid;
  spawn: Vec3;
  /** Heart of the hidden chamber. */
  goal: Vec3;
}

const smoothMax = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};

function ellipsoid(x: number, y: number, z: number, c: Vec3, r: Vec3): number {
  const px = x - c[0], py = y - c[1], pz = z - c[2];
  const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
  return k1 < 1e-6 ? Math.min(...r) : (k0 * (1 - k0)) / k1;
}

function capsule(x: number, y: number, z: number, a: Vec3, b: Vec3, r: number): number {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return r - Math.hypot(px - bx * t, py - by * t, pz - bz * t);
}

/** Noise can pinch off islands of rock. Flood from the solid border and turn anything unconnected to water. */
function dropFloatingRock(grid: SdfGrid): void {
  const { nx, ny, nz, data } = grid;
  const held = new Uint8Array(data.length);
  const stack = [0];
  held[0] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0;
    const visit = (n: number, inside: boolean) => {
      if (!inside || held[n] || data[n]! > 0) return;
      held[n] = 1;
      stack.push(n);
    };
    visit(i - 1, x > 0);
    visit(i + 1, x < nx - 1);
    visit(i - nx, y > 0);
    visit(i + nx, y < ny - 1);
    visit(i - nx * ny, z > 0);
    visit(i + nx * ny, z < nz - 1);
  }
  for (let i = 0; i < data.length; i++) if (data[i]! <= 0 && !held[i]) data[i] = grid.cell;
}

/** The prototype cave: one chamber, a passage that turns a right angle, and a chamber hidden beyond it. */
export function prototypeCave(seed: number): Cave {
  const noise = valueNoise(seed);
  const random = rng(seed + 1);
  const hall: Vec3 = [23, 18, 27];
  const hidden: Vec3 = [58, 17, 65];

  // Rock columns and hanging spikes, kept clear of the spawn point and the passage mouth.
  const spikes: { x: number; z: number; r: number; fromTop: boolean; len: number }[] = [];
  while (spikes.length < 16) {
    const angle = random() * Math.PI * 2, d = 6 + random() * 9;
    const x = hall[0] + Math.cos(angle) * d, z = hall[2] + Math.sin(angle) * d;
    if (x > 32 && Math.abs(z - 20) < 5) continue;
    spikes.push({ x, z, r: 0.9 + random() * 1.3, fromTop: random() < 0.55, len: 7 + random() * 8 });
  }

  const water = (x: number, y: number, z: number) => {
    let d = ellipsoid(x, y, z, hall, [18, 12, 17]);
    d = smoothMax(d, ellipsoid(x, y, z, [13, 13, 41], [7, 5, 8]), 4);
    d = smoothMax(d, capsule(x, y, z, [34, 13, 20], [58, 14, 20], 2.7), 2);
    d = smoothMax(d, capsule(x, y, z, [58, 14, 20], [58, 15, 56], 2.7), 1.5);
    d = smoothMax(d, ellipsoid(x, y, z, hidden, [14, 11, 13]), 3);
    if (d < -3) return d;
    // A buttress in front of the passage mouth, so it cannot be seen straight from the spawn point.
    const buttress = Math.hypot(x - 33.5, z - 25) - (2.8 + Math.sin(y * 0.4) * 0.5);
    d = Math.min(d, buttress);
    for (const s of spikes) {
      const h = s.fromTop ? 31 - y : y - 5;
      if (h < s.len) d = Math.min(d, Math.hypot(x - s.x, z - s.z) - s.r * (1 - h / s.len) * 1.4);
    }
    return d + noise(x * 0.16, y * 0.2, z * 0.16) * 1.3 + noise(x * 0.42, y * 0.6, z * 0.42) * 0.75 +
      noise(x * 1.0, y * 1.3, z * 1.0) * 0.25;
  };

  const grid = SdfGrid.from(water, SIZE, CELL);
  dropFloatingRock(grid);
  return { grid, spawn: [9, 13, 24], goal: hidden };
}
