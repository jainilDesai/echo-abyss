import type { AcousticEvent, Bands, SoundKind, Vec3 } from '../acoustics/types.ts';
import type { SdfGrid } from '../world/sdf-grid.ts';

export const STEP = 1 / 60;
const BODY_RADIUS = 0.55;
const SWIM_ACCELERATION = 11;
const DRAG = 2.6;

export interface Controls {
  /** -1..1 along the view, to the right, and straight up. */
  forward: number;
  right: number;
  up: number;
  yaw: number;
  pitch: number;
}

export interface SoundRequest {
  kind: SoundKind;
  intensity: number;
  bands: Bands;
  pitch: number;
  duration: number;
}

/** The deterministic game state. Knows nothing of rendering, audio devices or wall-clock time. */
export class Simulation {
  readonly grid: SdfGrid;
  readonly goal: Vec3;
  readonly position: Vec3;
  readonly velocity: Vec3 = [0, 0, 0];
  tick = 0;
  foundGoalAt: number | null = null;
  #nextId = 1;

  constructor(grid: SdfGrid, spawn: Vec3, goal: Vec3) {
    this.grid = grid;
    this.position = [...spawn];
    this.goal = goal;
  }

  get time(): number {
    return this.tick * STEP;
  }

  /** The player makes a sound here and now. */
  emit(sound: SoundRequest): AcousticEvent {
    return { id: this.#nextId++, source: 'player', position: [...this.position], startTime: this.time, ...sound };
  }

  step(c: Controls): void {
    this.tick++;
    const p = this.position, v = this.velocity;
    const cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    const push: Vec3 = [
      -sy * cp * c.forward + cy * c.right,
      sp * c.forward + c.up,
      -cy * cp * c.forward - sy * c.right,
    ];
    const l = Math.max(1, Math.hypot(...push));
    for (let i = 0; i < 3; i++) {
      v[i]! += (push[i]! / l) * SWIM_ACCELERATION * STEP;
      v[i]! *= Math.exp(-DRAG * STEP);
      p[i]! += v[i]! * STEP;
    }
    // Slide along rock: push out along the normal and drop the velocity heading into it.
    for (let i = 0; i < 4; i++) {
      const depth = BODY_RADIUS - this.grid.sample(...p);
      if (depth <= 0) break;
      const n = this.grid.normal(...p);
      const into = Math.min(0, v[0] * n[0] + v[1] * n[1] + v[2] * n[2]);
      for (let k = 0; k < 3; k++) {
        p[k]! += n[k]! * depth;
        v[k]! -= n[k]! * into;
      }
    }
    if (this.foundGoalAt === null && Math.hypot(p[0] - this.goal[0], p[1] - this.goal[1], p[2] - this.goal[2]) < 9)
      this.foundGoalAt = this.time;
  }
}
