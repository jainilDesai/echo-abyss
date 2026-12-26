import { prototypeCave } from '../world/cave.ts';
import { meshCave } from '../world/mesher.ts';
import { rng } from '../world/noise.ts';
import type { SdfGrid } from '../world/sdf-grid.ts';
import { lightPoints, traceEchoes } from './echoes.ts';
import type { Opening } from './openings.ts';
import { PropagationField } from './propagation.ts';
import type { AcousticEvent, EchoTap, Reverb, Vec3 } from './types.ts';

export type ToAcoustics =
  | { type: 'init'; seed: number; particles: number }
  | { type: 'pulse'; event: AcousticEvent; listener: Vec3 }
  | { type: 'recycle'; light: Float32Array };

export interface WorldMessage {
  type: 'world';
  grid: { nx: number; ny: number; nz: number; cell: number; data: Float32Array<ArrayBuffer> };
  spawn: Vec3;
  goal: Vec3;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** Drifting motes. They catch sound too, so their light follows the mesh's in each pulse result. */
  particles: Float32Array;
}

export interface PulseMessage {
  type: 'pulse';
  event: AcousticEvent;
  light: Float32Array;
  openings: Opening[];
  taps: EchoTap[];
  reverb: Reverb;
  computeMs: number;
}

const send = (m: WorldMessage | PulseMessage, transfer: Transferable[]) => postMessage(m, { transfer });
let grid: SdfGrid, outward: PropagationField, back: PropagationField;
let points: Float32Array, normals: Float32Array;
const pool: Float32Array[] = [];

function init(seed: number, count: number): void {
  const cave = prototypeCave(seed);
  grid = cave.grid;
  outward = new PropagationField(grid);
  back = new PropagationField(grid);
  const mesh = meshCave(grid);

  const random = rng(seed + 2);
  const particles = new Float32Array(count * 3);
  for (let i = 0; i < count; ) {
    const p: Vec3 = [random() * grid.nx * grid.cell, random() * grid.ny * grid.cell, random() * grid.nz * grid.cell];
    if (grid.sample(...p) < 0.3) continue;
    particles.set(p, i++ * 3);
  }
  points = new Float32Array(mesh.positions.length + particles.length);
  points.set(mesh.positions);
  points.set(particles, mesh.positions.length);
  normals = new Float32Array(points.length);
  normals.set(mesh.normals);
  send(
    {
      type: 'world', spawn: cave.spawn, goal: cave.goal, particles, ...mesh,
      grid: { nx: grid.nx, ny: grid.ny, nz: grid.nz, cell: grid.cell, data: grid.data.slice() },
    },
    [],
  );
}

onmessage = ({ data }: MessageEvent<ToAcoustics>) => {
  if (data.type === 'init') init(data.seed, data.particles);
  else if (data.type === 'recycle') pool.push(data.light);
  else {
    const start = performance.now();
    const { event, listener } = data;
    outward.compute(event.position);
    const same = event.position.every((v, i) => Math.abs(v - listener[i]!) < 0.01);
    if (!same) back.compute(listener);
    const home = same ? outward : back;
    const light = pool.pop() ?? new Float32Array((points.length / 3) * 4);
    const openings = lightPoints(event, outward, home, points, normals, light);
    const { taps, reverb } = traceEchoes(event, grid, home);
    send({ type: 'pulse', event, light, openings, taps, reverb, computeMs: performance.now() - start }, [light.buffer]);
  }
};
