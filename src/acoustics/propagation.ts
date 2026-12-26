import type { SdfGrid } from '../world/sdf-grid.ts';
import { MinHeap } from './heap.ts';
import { MAX_PATH } from './tuning.ts';
import type { Vec3 } from './types.ts';

const SOURCE = -1;
/** Nodes closer to rock than this are skipped, which also keeps paths from grazing walls. */
const MIN_CLEARANCE = 0.25;

export const newArrival = (): Arrival => ({ distance: 0, bend: 0, from: [0, 0, 0], gate: SOURCE, gateDistance: 0 });

/** How sound got from the source to a point. */
export interface Arrival {
  /** Path length through water in metres; Infinity when unreachable. */
  distance: number;
  /** Total angle bent around edges, in radians. */
  bend: number;
  /** Where the sound seems to come from: the source, or the last edge it bent around. */
  from: Vec3;
  /** Grid node of the first edge the path bent around, and the distance to it; -1 when it came straight. */
  gate: number;
  gateDistance: number;
}

/**
 * Shortest sound paths from one source to everywhere in the water.
 *
 * A Dijkstra wavefront over a coarse grid in which each node remembers the last edge its path bent
 * around (lazy Theta*). Straight runs keep exact Euclidean length instead of grid-stepped length, and
 * the angle at each edge gives a physical handle on diffraction loss.
 */
export class PropagationField {
  readonly grid: SdfGrid;
  readonly step: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly distance: Float32Array;
  /** Total bend accumulated on arrival at a node, before turning there. */
  readonly #bend: Float32Array;
  readonly #parent: Int32Array;
  readonly #open: Uint8Array;
  readonly #done: Uint8Array;
  readonly #heap = new MinHeap();
  readonly #offsets: { d: number; dx: number; dy: number; dz: number; len: number }[] = [];
  source: Vec3 = [0, 0, 0];

  constructor(grid: SdfGrid, step = 1) {
    this.grid = grid;
    this.step = step;
    this.nx = Math.floor(((grid.nx - 1) * grid.cell) / step) + 1;
    this.ny = Math.floor(((grid.ny - 1) * grid.cell) / step) + 1;
    this.nz = Math.floor(((grid.nz - 1) * grid.cell) / step) + 1;
    const n = this.nx * this.ny * this.nz;
    this.distance = new Float32Array(n);
    this.#bend = new Float32Array(n);
    this.#parent = new Int32Array(n);
    this.#open = new Uint8Array(n);
    this.#done = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = this.position(i);
      this.#open[i] = grid.sample(x, y, z) > MIN_CLEARANCE ? 1 : 0;
    }
    for (let dz = -1; dz <= 1; dz++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (dx || dy || dz)
            this.#offsets.push({ d: dx + this.nx * (dy + this.ny * dz), dx, dy, dz, len: Math.hypot(dx, dy, dz) * step });
  }

  position(i: number): Vec3 {
    if (i === SOURCE) return this.source;
    const x = i % this.nx;
    const yz = (i / this.nx) | 0;
    return [x * this.step, (yz % this.ny) * this.step, ((yz / this.ny) | 0) * this.step];
  }

  compute(source: Vec3): void {
    const { nx, ny, nz, step, distance, grid } = this;
    const parent = this.#parent, done = this.#done, open = this.#open, heap = this.#heap;
    this.source = [...source];
    distance.fill(Infinity);
    done.fill(0);
    heap.clear();

    // Seed every node the source can see nearby, with exact distances.
    const r = 2;
    const cx = Math.round(source[0] / step), cy = Math.round(source[1] / step), cz = Math.round(source[2] / step);
    for (let z = Math.max(0, cz - r); z <= Math.min(nz - 1, cz + r); z++)
      for (let y = Math.max(0, cy - r); y <= Math.min(ny - 1, cy + r); y++)
        for (let x = Math.max(0, cx - r); x <= Math.min(nx - 1, cx + r); x++) {
          const i = x + nx * (y + ny * z);
          const px = x * step, py = y * step, pz = z * step;
          if (!open[i] || !grid.clear(source[0], source[1], source[2], px, py, pz)) continue;
          distance[i] = Math.hypot(px - source[0], py - source[1], pz - source[2]);
          parent[i] = SOURCE;
          heap.push(i, distance[i]!);
        }

    while (heap.size) {
      const s = heap.pop();
      if (done[s]) continue;
      done[s] = 1;
      const sx = s % nx, syz = (s / nx) | 0, sy = syz % ny, sz = (syz / ny) | 0;
      const px = sx * step, py = sy * step, pz = sz * step;

      // The route was assumed straight from the parent's edge. If rock is in the way, bend at a neighbour.
      let p = parent[s]!;
      const pp = this.position(p);
      if (!grid.clear(pp[0], pp[1], pp[2], px, py, pz)) {
        let best = Infinity;
        for (const o of this.#offsets) {
          const n = s + o.d;
          if (!done[n] || n === s) continue;
          const d = distance[n]! + o.len;
          if (d < best) {
            best = d;
            p = n;
          }
        }
        if (best === Infinity) {
          distance[s] = Infinity;
          done[s] = 0;
          continue;
        }
        distance[s] = best;
        parent[s] = p;
      }
      this.#bend[s] = this.#bendVia(p, px, py, pz);
      if (distance[s]! > MAX_PATH) continue;

      const base = p === SOURCE ? 0 : distance[p]!;
      const [ex, ey, ez] = this.position(p);
      for (const o of this.#offsets) {
        const n = s + o.d;
        if (!open[n] || done[n]) continue;
        const dx = (sx + o.dx) * step - ex, dy = (sy + o.dy) * step - ey, dz = (sz + o.dz) * step - ez;
        const d = base + Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < distance[n]! - 1e-5) {
          distance[n] = d;
          parent[n] = p;
          heap.push(n, d);
        }
      }
    }
  }

  /** Bend on reaching (x, y, z) in a straight line from edge `p`. */
  #bendVia(p: number, x: number, y: number, z: number): number {
    if (p === SOURCE) return 0;
    const e = this.position(p);
    const g = this.position(this.#parent[p]!);
    const ax = e[0] - g[0], ay = e[1] - g[1], az = e[2] - g[2];
    const bx = x - e[0], by = y - e[1], bz = z - e[2];
    const l = Math.sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz));
    if (l < 1e-6) return this.#bend[p]!;
    return this.#bend[p]! + Math.acos(Math.min(1, Math.max(-1, (ax * bx + ay * by + az * bz) / l)));
  }

  /** The edge, within sight of the source, that a path arriving via edge `p` bent around first. SOURCE if none. */
  #firstEdge(p: number): number {
    if (p === SOURCE) return SOURCE;
    while (this.#parent[p]! !== SOURCE) p = this.#parent[p]!;
    return p;
  }

  /** How sound arrives at any point in or right beside the water. `out` is reused to avoid garbage. */
  arrival(x: number, y: number, z: number, out: Arrival): Arrival {
    const { step, nx, ny, nz, distance, source } = this;
    const direct = Math.hypot(x - source[0], y - source[1], z - source[2]);
    const ix = Math.floor(x / step), iy = Math.floor(y / step), iz = Math.floor(z / step);
    let best = Infinity, node = -2, known = 0, lit = 0;
    for (let k = 0; k < 8; k++) {
      const jx = ix + (k & 1), jy = iy + ((k >> 1) & 1), jz = iz + (k >> 2);
      if (jx < 0 || jy < 0 || jz < 0 || jx >= nx || jy >= ny || jz >= nz) continue;
      const n = jx + nx * (jy + ny * jz);
      if (!this.#done[n]) continue;
      known++;
      if (this.#parent[n] === SOURCE) lit++;
      const px = jx * step, py = jy * step, pz = jz * step;
      const d = distance[n]! + Math.hypot(px - x, py - y, pz - z);
      if (d < best && this.grid.clear(px, py, pz, x, y, z)) {
        best = d;
        node = n;
      }
    }
    // Skip the long ray when neighbouring nodes were reached but none of them sees the source.
    if ((lit || !known || direct < 2 * step) && this.grid.clear(source[0], source[1], source[2], x, y, z)) {
      out.distance = direct;
      out.bend = 0;
      out.from = source;
      out.gate = SOURCE;
      return out;
    }
    if (node === -2) {
      out.distance = Infinity;
      out.bend = 0;
      out.from = source;
      out.gate = SOURCE;
      return out;
    }
    // Continue straight from the edge that lit the nearest node; if that is the source itself, this
    // point is in its shadow, so the node is the edge.
    let edge = this.#parent[node]!;
    if (edge === SOURCE) edge = node;
    const e = this.position(edge);
    out.distance = Math.max(direct, distance[edge]! + Math.hypot(x - e[0], y - e[1], z - e[2]));
    out.bend = this.#bendVia(edge, x, y, z);
    out.from = e;
    out.gate = this.#firstEdge(edge);
    out.gateDistance = distance[out.gate]!;
    return out;
  }
}
