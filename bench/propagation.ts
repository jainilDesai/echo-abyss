// Compares candidate propagation methods on the prototype cave. Run: npm run bench
import { MinHeap } from '../src/acoustics/heap.ts';
import { lightPoints, traceEchoes } from '../src/acoustics/echoes.ts';
import { PropagationField } from '../src/acoustics/propagation.ts';
import type { AcousticEvent, Vec3 } from '../src/acoustics/types.ts';
import { prototypeCave } from '../src/world/cave.ts';
import { meshCave } from '../src/world/mesher.ts';
import { SdfGrid } from '../src/world/sdf-grid.ts';

const time = (name: string, fn: () => void, runs = 9) => {
  const t: number[] = [];
  for (let i = 0; i < runs; i++) {
    const a = performance.now();
    fn();
    t.push(performance.now() - a);
  }
  t.sort((a, b) => a - b);
  console.log(`${name.padEnd(46)} median ${t[runs >> 1]!.toFixed(1)} ms  worst ${t.at(-1)!.toFixed(1)} ms`);
};

/** Reference solvers: first-order fast marching, or 26-neighbour Dijkstra. Distances only. */
function solve(grid: SdfGrid, step: number, src: Vec3, method: 'fmm' | 'dijkstra') {
  const nx = Math.floor(((grid.nx - 1) * grid.cell) / step) + 1;
  const ny = Math.floor(((grid.ny - 1) * grid.cell) / step) + 1;
  const nz = Math.floor(((grid.nz - 1) * grid.cell) / step) + 1;
  const T = new Float32Array(nx * ny * nz).fill(Infinity), done = new Uint8Array(T.length);
  const heap = new MinHeap();
  const id = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  const s = id(Math.round(src[0] / step), Math.round(src[1] / step), Math.round(src[2] / step));
  T[s] = 0;
  heap.push(s, 0);
  const strides = [1, nx, nx * ny];
  while (heap.size) {
    const i = heap.pop();
    if (done[i]) continue;
    done[i] = 1;
    const x = i % nx, y = ((i / nx) | 0) % ny, z = (i / (nx * ny)) | 0;
    const relax = (n: number, t: number) => {
      if (t < T[n]!) {
        T[n] = t;
        heap.push(n, t);
      }
    };
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const m = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
      if (!m || (method === 'fmm' && m > 1)) continue;
      const n = id(x + dx, y + dy, z + dz);
      if (done[n] || grid.sample((x + dx) * step, (y + dy) * step, (z + dz) * step) <= 0.25) continue;
      if (method === 'dijkstra') {
        relax(n, T[i]! + Math.sqrt(m) * step);
        continue;
      }
      const a = strides.map((k) => Math.min(T[n - k]!, T[n + k]!)).filter(Number.isFinite).sort((p, q) => p - q);
      let t = Infinity;
      for (let k = a.length; k > 0; k--) {
        const sum = a.slice(0, k).reduce((p, q) => p + q, 0), sq = a.slice(0, k).reduce((p, q) => p + q * q, 0);
        const disc = sum * sum - k * (sq - step * step);
        if (disc >= 0 && (t = (sum + Math.sqrt(disc)) / k) >= a[k - 1]!) break;
      }
      relax(n, t);
    }
  }
  return (p: Vec3) => T[id(Math.round(p[0] / step), Math.round(p[1] / step), Math.round(p[2] / step))]!;
}

// Accuracy: an L of 20 m + 20 m with 4 m wide passages; the true shortest path hugs the inner corner.
const L = SdfGrid.from((x, y, z) => {
  const box = (cx: number, cz: number, hx: number, hz: number) =>
    Math.min(hx - Math.abs(x - cx), 2 - Math.abs(y - 4), hz - Math.abs(z - cz));
  return Math.max(box(14, 4, 12, 2), box(24, 14, 2, 12));
}, [32, 8, 32], 0.5);
const from: Vec3 = [4, 4, 4], to: Vec3 = [24, 4, 24];
const truth = Math.hypot(18, 2) + Math.hypot(2, 18);
const field = new PropagationField(L);
field.compute(from);
const a = field.arrival(...to, { distance: 0, bend: 0, from: [0, 0, 0] });
console.log(`L-tunnel path length, truth ${truth.toFixed(2)} m`);
console.log(`  any-angle ${a.distance.toFixed(2)}  bend ${((a.bend * 180) / Math.PI).toFixed(0)} deg`);
console.log(`  fmm       ${solve(L, 1, from, 'fmm')(to).toFixed(2)}`);
console.log(`  dijkstra  ${solve(L, 1, from, 'dijkstra')(to).toFixed(2)}`);

const cave = prototypeCave(1);
let mesh = meshCave(cave.grid);
console.log(`\nprototype cave: ${mesh.positions.length / 3} surface points`);
const f = new PropagationField(cave.grid);
const event: AcousticEvent = {
  id: 0, source: 'player', kind: 'voice', position: cave.spawn, startTime: 0, duration: 0.3, intensity: 1,
  bands: [1, 1, 1], pitch: 0,
};
time('generate cave', () => prototypeCave(1), 3);
time('mesh cave', () => (mesh = meshCave(cave.grid)), 3);
time('any-angle, 1 m', () => f.compute(cave.spawn));
time('fmm, 1 m', () => solve(cave.grid, 1, cave.spawn, 'fmm'));
time('dijkstra, 1 m', () => solve(cave.grid, 1, cave.spawn, 'dijkstra'));
const out = new Float32Array((mesh.positions.length / 3) * 4);
time('light all surface points', () => lightPoints(event, f, f, mesh.positions, mesh.normals, out));
time('trace echoes', () => traceEchoes(event, cave.grid, f));
const e = traceEchoes(event, cave.grid, f);
console.log(e.taps.map((t) => `${t.delay.toFixed(2)}s ${t.gains.map((g) => g.toFixed(3))}`).join('\n'), e.reverb);
