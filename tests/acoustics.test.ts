import { describe, expect, test } from 'vitest';
import { lightPoints, traceEchoes } from '../src/acoustics/echoes.ts';
import { newArrival, PropagationField } from '../src/acoustics/propagation.ts';
import { bandAmplitude, SOUND_SPEED } from '../src/acoustics/tuning.ts';
import type { AcousticEvent, Vec3 } from '../src/acoustics/types.ts';
import { prototypeCave } from '../src/world/cave.ts';
import { meshCave } from '../src/world/mesher.ts';
import { SdfGrid } from '../src/world/sdf-grid.ts';

const box = (p: Vec3, c: Vec3, h: Vec3) => Math.min(...p.map((v, i) => h[i]! - Math.abs(v - c[i]!)));
const field = (grid: SdfGrid, source: Vec3) => {
  const f = new PropagationField(grid);
  f.compute(source);
  return (p: Vec3) => f.arrival(...p, newArrival());
};
const event = (position: Vec3): AcousticEvent => ({
  id: 1, source: 'test', kind: 'voice', position, startTime: 0, duration: 0.2, intensity: 1, bands: [1, 1, 1], pitch: 0,
});

const room = SdfGrid.from((x, y, z) => box([x, y, z], [20, 6, 10], [18, 4, 8]), [40, 12, 20], 0.5);
const walled = SdfGrid.from(
  (x, y, z) => Math.min(box([x, y, z], [20, 6, 10], [18, 4, 8]), Math.abs(x - 20) - 1), [40, 12, 20], 0.5);
const lTunnel = SdfGrid.from((x, y, z) => Math.max(
  box([x, y, z], [14, 4, 4], [12, 2, 2]), box([x, y, z], [24, 4, 14], [2, 2, 12])), [32, 8, 32], 0.5);

describe('propagation', () => {
  test('arrival time grows with path length and is exact in open water', () => {
    const at = field(room, [4, 6, 10]);
    let previous = 0;
    for (let x = 6; x <= 36; x += 3) {
      const a = at([x, 6, 10]);
      expect(a.distance).toBeCloseTo(x - 4, 4);
      expect(a.distance).toBeGreaterThan(previous);
      previous = a.distance;
    }
  });

  test('a sealed wall blocks sound completely', () => {
    const at = field(walled, [8, 6, 10]);
    expect(at([16, 6, 10]).distance).toBeLessThan(9);
    expect(at([24, 6, 10]).distance).toBe(Infinity);
  });

  test('an L-shaped tunnel delays and weakens sound compared with a straight line', () => {
    const a = field(lTunnel, [4, 4, 4])([24, 4, 24]);
    const straight = Math.hypot(20, 20);
    const shortest = 2 * Math.hypot(18, 2);
    expect(a.distance).toBeGreaterThan(straight * 1.2);
    expect(a.distance).toBeGreaterThanOrEqual(shortest - 0.01);
    expect(a.distance).toBeLessThan(shortest * 1.05);
    for (const band of [0, 1, 2])
      expect(bandAmplitude(band, a.distance, a.bend)).toBeLessThan(bandAmplitude(band, straight, 0));
  });

  test('sound around a corner seems to come from the corner, not the source', () => {
    const a = field(lTunnel, [4, 4, 4])([24, 4, 24]);
    expect(Math.hypot(a.from[0] - 22, a.from[2] - 6)).toBeLessThan(3);
  });

  test('low bands keep more of their strength around an edge than high bands', () => {
    const a = field(lTunnel, [4, 4, 4])([24, 4, 24]);
    const kept = [0, 1, 2].map((b) => bandAmplitude(b, a.distance, a.bend) / bandAmplitude(b, a.distance, 0));
    expect(kept[0]).toBeGreaterThan(kept[1]! * 2);
    expect(kept[1]).toBeGreaterThan(kept[2]! * 2);
  });
});

describe('echoes', () => {
  test('a surface lights after the full trip from source to surface to listener', () => {
    const f = new PropagationField(room), back = new PropagationField(room);
    f.compute([10, 6, 10]);
    back.compute([16, 6, 10]);
    const out = new Float32Array(4);
    lightPoints(event([10, 6, 10]), f, back, new Float32Array([2, 6, 10]), new Float32Array([1, 0, 0]), out);
    expect(out[0]).toBeCloseTo((8 + 14 - 0.6) / SOUND_SPEED, 1);
    expect(out[1]).toBeGreaterThan(0);
  });

  test('surfaces behind a sealed wall stay dark', () => {
    const f = new PropagationField(walled);
    f.compute([8, 6, 10]);
    const out = new Float32Array(4).fill(9);
    lightPoints(event([8, 6, 10]), f, f, new Float32Array([38, 6, 10]), new Float32Array([-1, 0, 0]), out);
    expect([...out]).toEqual([0, 0, 0, 0]);
  });

  test('the first audible echo matches the nearest wall', () => {
    const f = new PropagationField(room);
    f.compute([20, 6, 10]);
    const { taps } = traceEchoes(event([20, 6, 10]), room, f);
    expect(taps[0]!.delay).toBeGreaterThan((2 * 3.4) / SOUND_SPEED);
    expect(taps[0]!.delay).toBeLessThan((2 * 4.6) / SOUND_SPEED + 0.05);
  });

  test('a big chamber reverberates longer than a small one', () => {
    const small = SdfGrid.from((x, y, z) => box([x, y, z], [5, 5, 5], [3, 3, 3]), [10, 10, 10], 0.5);
    const rt = (g: SdfGrid, p: Vec3) => {
      const f = new PropagationField(g);
      f.compute(p);
      return traceEchoes(event(p), g, f).reverb.rt60;
    };
    expect(rt(room, [20, 6, 10])).toBeGreaterThan(rt(small, [5, 5, 5]) * 1.3);
  });
});

describe('openings', () => {
  const lookIn = (grid: SdfGrid, from: Vec3, bands: [number, number, number]) => {
    const f = new PropagationField(grid), mesh = meshCave(grid);
    f.compute(from);
    return lightPoints({ ...event(from), bands }, f, f, mesh.positions, mesh.normals, new Float32Array((mesh.positions.length / 3) * 4));
  };

  test('a plain room has none', () => expect(lookIn(room, [20, 6, 10], [1, 0, 0])).toEqual([]));

  test('the corner of an L-tunnel is one, and a low sound finds it far better than a high one', () => {
    const strongest = (bands: [number, number, number]) => lookIn(lTunnel, [4, 4, 4], bands)[0]!;
    const low = strongest([1, 0, 0]);
    expect(Math.hypot(low.position[0] - 22, low.position[2] - 6)).toBeLessThan(4);
    expect(low.delay).toBeGreaterThan((2 * 16) / SOUND_SPEED);
    expect(low.gains[0]).toBeGreaterThan(strongest([0, 0, 1]).gains[2] * 5);
  });

  test('from the first chamber the strongest is the hidden passage', () => {
    const { grid, spawn } = prototypeCave(1);
    const [x, , z] = lookIn(grid, spawn, [1, 0, 0])[0]!.position;
    expect(x).toBeGreaterThan(33);
    expect(Math.abs(z - 20)).toBeLessThan(4);
  });
});

describe('prototype cave', () => {
  const run = (seed: number) => {
    const cave = prototypeCave(seed);
    const mesh = meshCave(cave.grid);
    const f = new PropagationField(cave.grid);
    f.compute(cave.spawn);
    const out = new Float32Array((mesh.positions.length / 3) * 4);
    lightPoints(event(cave.spawn), f, f, mesh.positions, mesh.normals, out);
    return { cave, mesh, f, out };
  };
  const one = run(7);

  test('identical seeds give identical results, different seeds do not', () => {
    const again = run(7);
    expect(Buffer.from(again.out.buffer).equals(Buffer.from(one.out.buffer))).toBe(true);
    expect(again.mesh.indices).toEqual(one.mesh.indices);
    expect(Buffer.from(run(8).out.buffer).equals(Buffer.from(one.out.buffer))).toBe(false);
  });

  test('the hidden chamber is reachable but bent out of sight', () => {
    const a = one.f.arrival(...one.cave.goal, newArrival());
    expect(a.distance).toBeLessThan(120);
    expect(a.bend).toBeGreaterThan(1);
  });

  test('sound leaves no false holes in rock beside open water', () => {
    let holes = 0, beside = 0;
    for (let i = 0; i < one.out.length / 4; i++) {
      const [x, y, z] = [0, 1, 2].map((k) => one.mesh.positions[i * 3 + k]! + one.mesh.normals[i * 3 + k]! * 1.5) as Vec3;
      if (one.cave.grid.sample(x, y, z) < 0.8) continue;
      if (one.f.arrival(x, y, z, newArrival()).distance === Infinity) continue;
      beside++;
      if (one.out[i * 4 + 1] === 0) holes++;
    }
    expect(beside).toBeGreaterThan(10_000);
    expect(holes / beside).toBeLessThan(0.001);
  });

  test('a low sound lights far more of the passage around the corner than a high one', () => {
    let low = 0, high = 0;
    for (let i = 0; i < one.out.length / 4; i++) {
      const x = one.mesh.positions[i * 3]!, z = one.mesh.positions[i * 3 + 2]!;
      if (x < 53 || z < 26 || z > 50) continue;
      low += one.out[i * 4 + 1]!;
      high += one.out[i * 4 + 3]!;
    }
    expect(low).toBeGreaterThan(high * 5);
  });

  test('mesh triangles face the water', () => {
    const { positions: p, normals: n, indices } = one.mesh;
    let agree = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3];
      const u = [0, 1, 2].map((k) => p[b + k]! - p[a + k]!), v = [0, 1, 2].map((k) => p[c + k]! - p[a + k]!);
      const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      if (cross[0]! * n[a]! + cross[1]! * n[a + 1]! + cross[2]! * n[a + 2]! > 0) agree++;
    }
    expect(agree / (indices.length / 3)).toBeGreaterThan(0.97);
  });
});
