import { expect, test } from 'vitest';
import { Simulation, type Controls } from '../src/sim/simulation.ts';
import { rng } from '../src/world/noise.ts';
import { prototypeCave } from '../src/world/cave.ts';
import type { Vec3 } from '../src/acoustics/types.ts';

const cave = prototypeCave(1);
const still: Controls = { forward: 0, right: 0, up: 0, yaw: 0, pitch: 0 };
const create = () => new Simulation(cave.grid, cave.spawn, cave.goal);

test('spawn is in open water', () => expect(cave.grid.sample(...cave.spawn)).toBeGreaterThan(1.5));

test('the same inputs always give the same path', () => {
  const run = () => {
    const sim = create(), random = rng(5);
    for (let i = 0; i < 3000; i++) sim.step({ ...still, forward: random(), yaw: random() * 6, pitch: random() - 0.5 });
    return sim.position;
  };
  expect(run()).toEqual(run());
});

test('swimming hard in every direction never escapes into rock', () => {
  const random = rng(9), sim = create();
  let c = still;
  for (let i = 0; i < 60_000; i++) {
    if (i % 90 === 0) c = { forward: 1, right: random() * 2 - 1, up: random() * 2 - 1, yaw: random() * 7, pitch: random() * 3 - 1.5 };
    sim.step(c);
    expect(cave.grid.sample(...sim.position)).toBeGreaterThan(0.2);
  }
});

test('the hidden chamber can be reached by swimming the passage', () => {
  const sim = create();
  const route: Vec3[] = [[27, 15, 24], [31, 14, 19.5], [38, 13.5, 20], [57, 14, 20.5], [58, 14.5, 40], [58, 15.5, 56], cave.goal];
  for (const target of route) {
    let left = 60 * 25;
    while (Math.hypot(...sim.position.map((v, i) => v - target[i]!)) > 1.5 && left--) {
      const [dx, dy, dz] = target.map((v, i) => v - sim.position[i]!) as Vec3;
      sim.step({ ...still, forward: 1, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) });
    }
    expect(left, `stuck at ${sim.position} heading for ${target}`).toBeGreaterThan(0);
  }
  expect(sim.foundGoalAt).not.toBeNull();
});
