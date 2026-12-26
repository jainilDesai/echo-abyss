import { newArrival, PropagationField } from '../src/acoustics/propagation.ts';
import { bandAmplitude } from '../src/acoustics/tuning.ts';
import { prototypeCave } from '../src/world/cave.ts';
import { meshCave } from '../src/world/mesher.ts';
import type { Vec3 } from '../src/acoustics/types.ts';
const cave = prototypeCave(1), mesh = meshCave(cave.grid), f = new PropagationField(cave.grid);
for (const at of [[9, 13, 24], [24, 14, 30], [26, 14, 14], [29, 14, 20], [48, 13.7, 20], [58, 14.5, 38]] as Vec3[]) {
  f.compute(at);
  const a = newArrival();
  const bins = new Map<string, { e: number[]; n: number; far: number }>();
  for (let i = 0; i < mesh.positions.length / 3; i++) {
    const p = [0, 1, 2].map((k) => mesh.positions[i * 3 + k]! + mesh.normals[i * 3 + k]! * 0.5) as Vec3;
    f.arrival(...p, a);
    if (a.gate < 0 || a.distance === Infinity || a.distance - a.gateDistance < 6 || a.bend < 0.35) continue;
    const g = f.position(a.gate), key = g.map((v) => Math.round(v / 4) * 4).join();
    const b = bins.get(key) ?? { e: [0, 0, 0], n: 0, far: 0 };
    for (let k = 0; k < 3; k++) b.e[k]! += bandAmplitude(k, a.distance, a.bend) ** 2;
    b.n++;
    b.far = Math.max(b.far, a.distance - a.gateDistance);
    bins.set(key, b);
  }
  console.log(at.join(), [...bins].sort((p, q) => q[1].e[0]! - p[1].e[0]!).slice(0, 6).map(([k, b]) => `\n   gate ${k}  low ${b.e[0]!.toFixed(1)} mid ${b.e[1]!.toFixed(2)} high ${b.e[2]!.toFixed(3)} n ${b.n} depth ${b.far.toFixed(0)}`).join(''));
}
