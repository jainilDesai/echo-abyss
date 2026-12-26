import type { Controls, SoundRequest } from '../sim/simulation.ts';
import type { Bands, SoundKind } from '../acoustics/types.ts';

export const VOICES: { name: string; kind: SoundKind; pitch: number; bands: Bands }[] = [
  { name: 'low hum', kind: 'hum', pitch: 110, bands: [1, 0, 0] },
  { name: 'mid call', kind: 'voice', pitch: 440, bands: [0.1, 0.8, 0.1] },
  { name: 'high whistle', kind: 'whistle', pitch: 1760, bands: [0, 0.1, 0.9] },
];
const HOLD_SEGMENT = 0.7;

/** Movement, look, and every acoustic action without a microphone. */
export class Keyboard {
  readonly #held = new Set<string>();
  #yaw = -Math.PI / 2;
  #pitch = 0;
  /** Seconds until a held call needs its next pulse. */
  #nextCall = 0;
  voice = 1;
  strength = 0.6;
  onSound: (s: SoundRequest) => void = () => {};
  onKey: (code: string) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    addEventListener('keydown', (e) => {
      if (e.repeat || e.metaKey || e.ctrlKey) return;
      if (e.target instanceof HTMLButtonElement) return;
      if (e.code === 'Space') e.preventDefault();
      this.#held.add(e.code);
      this.#press(e.code);
    });
    addEventListener('keyup', (e) => this.#held.delete(e.code));
    addEventListener('blur', () => this.#held.clear());
    canvas.addEventListener('mousemove', (e) => {
      const dragging = e.buttons & 1;
      if (document.pointerLockElement !== canvas && !dragging) return;
      this.#yaw -= e.movementX * 0.0022;
      this.#pitch = Math.max(-1.5, Math.min(1.5, this.#pitch - e.movementY * 0.0022));
    });
    canvas.addEventListener('wheel', (e) => this.#adjust(-Math.sign(e.deltaY) * 0.05), { passive: true });
  }

  look(yaw: number, pitch: number): void {
    this.#yaw = yaw;
    this.#pitch = pitch;
  }

  #adjust(by: number): void {
    this.strength = Math.min(1, Math.max(0.15, this.strength + by));
  }

  #press(code: string): void {
    if (code === 'Digit1' || code === 'Digit2' || code === 'Digit3') this.voice = Number(code[5]) - 1;
    else if (code === 'KeyR') this.#adjust(0.15);
    else if (code === 'KeyF') this.#adjust(-0.15);
    else if (code === 'KeyC')
      this.onSound({ kind: 'clap', intensity: this.strength, bands: [0.45, 0.8, 1], pitch: 0, duration: 0.06 });
    else if (code === 'Space') this.#call(0.35);
    this.onKey(code);
  }

  #call(duration: number): void {
    const v = VOICES[this.voice]!;
    this.#nextCall = duration;
    this.onSound({ kind: v.kind, intensity: this.strength, bands: v.bands, pitch: v.pitch, duration });
  }

  /** Call once per simulation step: a held key becomes a slow train of joined pulses. */
  step(dt: number): Controls {
    this.#nextCall -= dt;
    if (this.#held.has('Space') && this.#nextCall <= 0) this.#call(HOLD_SEGMENT);
    const turn = 1.7 * dt;
    this.#yaw += (this.#axis('ArrowLeft') - this.#axis('ArrowRight')) * turn;
    this.#pitch = Math.max(-1.5, Math.min(1.5, this.#pitch + (this.#axis('ArrowUp') - this.#axis('ArrowDown')) * turn));
    return {
      forward: this.#axis('KeyW') - this.#axis('KeyS'),
      right: this.#axis('KeyD') - this.#axis('KeyA'),
      up: this.#axis('KeyE') - this.#axis('KeyQ'),
      yaw: this.#yaw,
      pitch: this.#pitch,
    };
  }

  #axis(code: string): number {
    return this.#held.has(code) ? 1 : 0;
  }
}
