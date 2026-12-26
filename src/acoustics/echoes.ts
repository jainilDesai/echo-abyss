import type { SdfGrid } from '../world/sdf-grid.ts';
import { OpeningFinder, type Opening } from './openings.ts';
import { newArrival, type PropagationField } from './propagation.ts';
import { DIFFUSE, ROCK_REFLECTION, SOUND_SPEED, SPREAD_DISTANCE, ABSORPTION, bandAmplitude } from './tuning.ts';
import type { AcousticEvent, Bands, EchoTap, Reverb, Vec3 } from './types.ts';

const RAYS = 256;
const BOUNCES = 3;
const MAX_TAPS = 10;
/** Echoes closer together than this fuse in the ear, so they share one tap. */
const TAP_WINDOW = 0.045;

/** The echo of `event` off each surface point, as (delay s, low, mid, high) per point. Returns the openings found. */
export function lightPoints(
  event: AcousticEvent,
  outward: PropagationField,
  back: PropagationField,
  positions: Float32Array,
  normals: Float32Array,
  out: Float32Array,
): Opening[] {
  const openings = new OpeningFinder();
  const a = newArrival();
  const b = newArrival();
  for (let i = 0; i < positions.length / 3; i++) {
    const nx = normals[i * 3]!, ny = normals[i * 3 + 1]!, nz = normals[i * 3 + 2]!;
    // Points in open water have no normal; surface points are tested from just off the rock.
    const isRock = nx !== 0 || ny !== 0 || nz !== 0;
    let x = 0, y = 0, z = 0;
    // In a hollow, 0.3 m out can still be cut off from every node; look again from further into the water.
    for (const off of [0.3, 0.8, 1.3]) {
      x = positions[i * 3]! + nx * off;
      y = positions[i * 3 + 1]! + ny * off;
      z = positions[i * 3 + 2]! + nz * off;
      outward.arrival(x, y, z, a);
      if (a.distance !== Infinity || !isRock) break;
    }
    if (a.distance === Infinity) {
      out.fill(0, i * 4, i * 4 + 4);
      continue;
    }
    const r = back === outward ? a : back.arrival(x, y, z, b);
    if (r.distance === Infinity) {
      out.fill(0, i * 4, i * 4 + 4);
      continue;
    }
    if (isRock) openings.add(back, r);
    let facing = 1;
    if (isRock) {
      const dx = a.from[0] - x, dy = a.from[1] - y, dz = a.from[2] - z;
      facing = Math.max(0, (dx * nx + dy * ny + dz * nz) / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1));
    }
    out[i * 4] = (a.distance + r.distance) / SOUND_SPEED;
    for (let band = 0; band < 3; band++) {
      const reflect = isRock ? ROCK_REFLECTION[band]! * (DIFFUSE[band]! + (1 - DIFFUSE[band]!) * facing) : 0.5;
      out[i * 4 + 1 + band] =
        event.intensity * event.bands[band]! * reflect *
        bandAmplitude(band, a.distance, a.bend) * bandAmplitude(band, r.distance, r.bend);
    }
  }
  return openings.finish(back, event);
}

/** Bounce rays around the cave to find the discrete echoes and the reverberation a listener hears. */
export function traceEchoes(
  event: AcousticEvent,
  grid: SdfGrid,
  back: PropagationField,
): { taps: EchoTap[]; reverb: Reverb } {
  const bins = new Map<number, { energy: number; gains: Bands; weight: number; delay: number; dir: Vec3 }>();
  const arrival = newArrival();
  const listener = back.source;
  let free = 0, hits = 0;

  for (let i = 0; i < RAYS; i++) {
    const y0 = 1 - (2 * (i + 0.5)) / RAYS;
    const ring = Math.sqrt(1 - y0 * y0), phi = i * 2.399963;
    let dx = Math.cos(phi) * ring, dy = y0, dz = Math.sin(phi) * ring;
    let [x, y, z] = event.position;
    let travelled = 0;
    const kept: Bands = [1, 1, 1];
    for (let bounce = 0; bounce < BOUNCES; bounce++) {
      const t = grid.raycast(x, y, z, dx, dy, dz, 90);
      if (t >= 90) break;
      travelled += t;
      free += t;
      hits++;
      x += dx * t;
      y += dy * t;
      z += dz * t;
      const n = grid.normal(x, y, z);
      x += n[0] * 0.4;
      y += n[1] * 0.4;
      z += n[2] * 0.4;
      back.arrival(x, y, z, arrival);
      if (arrival.distance === Infinity) break;
      const facing = Math.abs(dx * n[0] + dy * n[1] + dz * n[2]);
      const path = travelled + arrival.distance;
      const delay = path / SOUND_SPEED;
      const gains = [0, 0, 0] as Bands;
      let energy = 0;
      for (let b = 0; b < 3; b++) {
        kept[b]! *= ROCK_REFLECTION[b]!;
        gains[b] = event.intensity * event.bands[b]! * kept[b]! * (DIFFUSE[b]! + (1 - DIFFUSE[b]!) * facing) *
          bandAmplitude(b, 0, arrival.bend) * Math.exp(-ABSORPTION[b]! * path) / (1 + path / SPREAD_DISTANCE);
        energy += gains[b]! ** 2;
      }
      const key = Math.floor(delay / TAP_WINDOW);
      const fx = arrival.from === listener ? x : arrival.from[0];
      const fy = arrival.from === listener ? y : arrival.from[1];
      const fz = arrival.from === listener ? z : arrival.from[2];
      const bin = bins.get(key) ?? { energy: 0, gains: [0, 0, 0] as Bands, weight: 0, delay: 0, dir: [0, 0, 0] as Vec3 };
      bin.energy += energy;
      bin.weight += energy;
      bin.delay += delay * energy;
      const l = Math.hypot(fx - listener[0], fy - listener[1], fz - listener[2]) || 1;
      bin.dir[0] += ((fx - listener[0]) / l) * energy;
      bin.dir[1] += ((fy - listener[1]) / l) * energy;
      bin.dir[2] += ((fz - listener[2]) / l) * energy;
      for (let b = 0; b < 3; b++) bin.gains[b]! += gains[b]! ** 2;
      bins.set(key, bin);
      const k = 2 * (dx * n[0] + dy * n[1] + dz * n[2]);
      dx -= k * n[0];
      dy -= k * n[1];
      dz -= k * n[2];
    }
  }

  const taps = [...bins.values()]
    .filter((b) => b.energy > 0)
    .sort((p, q) => q.energy - p.energy)
    .slice(0, MAX_TAPS)
    .map((b): EchoTap => {
      const l = Math.hypot(...b.dir) || 1;
      return {
        delay: b.delay / b.weight,
        gains: b.gains.map((g) => Math.sqrt(g / RAYS) * 4) as Bands,
        direction: [b.dir[0] / l, b.dir[1] / l, b.dir[2] / l],
      };
    })
    .sort((p, q) => p.delay - q.delay);

  const meanFreePath = hits ? free / hits : 1;
  // Sabine-style decay at the game's sound speed, clamped to what stays pleasant to listen to.
  const perBounce = -Math.log(ROCK_REFLECTION[1]);
  const rt60 = Math.min(7, Math.max(0.6, (6.9 * meanFreePath) / (SOUND_SPEED * perBounce)));
  return { taps, reverb: { rt60, meanFreePath } };
}
