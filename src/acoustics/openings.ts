import type { Arrival, PropagationField } from './propagation.ts';
import { bandAmplitude, SOUND_SPEED } from './tuning.ts';
import type { AcousticEvent, Bands, Vec3 } from './types.ts';

export const MAX_OPENINGS = 6;
/** Edges this close together are one opening. */
const MERGE = 4;
/** Hidden space must run at least this far past an edge, or every pillar would count as a doorway. */
const MIN_DEPTH = 6;
const MIN_BEND = 0.35;
/** Amplitude scale: a passage opening ~25 m away answers a full-strength low call at about 0.5. */
const GAIN = 0.1;

/** A place echoes come back through from space the listener cannot see. */
export interface Opening {
  position: Vec3;
  /** Seconds after the event's startTime. */
  delay: number;
  gains: Bands;
}

/**
 * Echoes from hidden rock seem to come from the edge they last bent around on their way back. Summing them
 * there shows the player a way onward without showing what lies beyond. Low sound bends best, so it finds most.
 */
export class OpeningFinder {
  readonly #bins = new Map<number, { node: number; best: number; energy: Bands; total: number }>();

  add(field: PropagationField, back: Arrival): void {
    const depth = back.distance - back.gateDistance;
    if (back.gate < 0 || depth < MIN_DEPTH || back.bend < MIN_BEND) return;
    const p = field.position(back.gate);
    const key = Math.round(p[0] / MERGE) + 1024 * (Math.round(p[1] / MERGE) + 1024 * Math.round(p[2] / MERGE));
    let bin = this.#bins.get(key);
    if (!bin) this.#bins.set(key, (bin = { node: back.gate, best: 0, energy: [0, 0, 0], total: 0 }));
    // Deep space counts for more than the shadow behind a column.
    const weight = Math.min(1.5, depth / 20);
    for (let b = 0; b < 3; b++) bin.energy[b]! += weight * bandAmplitude(b, back.distance, back.bend) ** 2;
    if (bin.energy[0] - bin.total > bin.best) {
      bin.best = bin.energy[0] - bin.total;
      bin.node = back.gate;
    }
    bin.total = bin.energy[0];
  }

  finish(field: PropagationField, event: AcousticEvent): Opening[] {
    const found = [...this.#bins.values()].sort((a, b) => b.total - a.total).slice(0, MAX_OPENINGS);
    return found
      .filter((f) => f.total > found[0]!.total * 0.12)
      .map((f) => ({
        position: field.position(f.node),
        delay: (2 * field.distance[f.node]! + MIN_DEPTH) / SOUND_SPEED,
        gains: f.energy.map((e, b) => Math.min(1, GAIN * Math.sqrt(e) * event.bands[b]! * event.intensity)) as Bands,
      }));
  }
}
