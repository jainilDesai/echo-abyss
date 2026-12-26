import type { Bands, SoundKind } from '../acoustics/types.ts';

export const HOP = 512;
const HISTORY = 2048;
/** Samples compared at each lag. Short, so a pitch is known within ~30 ms of onset. */
const YIN_WINDOW = 768;
const LOWEST_PITCH = 68;
/** Hops of sound gathered before naming it. */
const DECIDE_HOPS = 3;
/** Quiet hops required before a sound counts as finished. */
const RELEASE_HOPS = 6;
const SEGMENT_SECONDS = 0.7;

export interface HeardSound {
  type: 'start' | 'sustain' | 'end';
  kind: SoundKind;
  /** 0..1 after mapping loudness to the player's range. */
  strength: number;
  pitch: number;
  bands: Bands;
  /** Audio-clock time in seconds at which the sound began. */
  onset: number;
}

export interface MicFrame {
  /** 0..1 loudness for the activity meter. */
  level: number;
  active: boolean;
  /** Level a sound must pass to be noticed, on the same scale. */
  threshold: number;
  sound: HeardSound | null;
}

const toDb = (rms: number) => 20 * Math.log10(Math.max(rms, 1e-7));

/** Share of each band for a pitch, blending smoothly on a musical scale. */
export function pitchToBands(pitch: number): Bands {
  const octave = Math.log2(pitch / 520);
  const low = Math.min(1, Math.max(0, -octave / 1.4));
  const high = Math.min(1, Math.max(0, octave / 1.4));
  return [low, 1 - low - high, high];
}

/** Turns a stream of microphone samples into game sounds. Pure and headless: the live mic and tests share it. */
export class Analyzer {
  readonly #rate: number;
  readonly #history = new Float32Array(HISTORY);
  readonly #yin: Float32Array;
  #floor = 0.002;
  /** Loudness range mapped onto strength 0..1. The top adapts to louder players. */
  #quietDb = -48;
  #loudDb = -18;
  #outputLevel = 0;
  /** How much of the game's own output leaks back into the mic. 0 with headphones. */
  coupling = 0;

  #hops = 0;
  #quiet = 0;
  #peak = 0;
  #recent = 0;
  #onset = 0;
  #announced = false;
  #lastSegment = 0;
  #kind: SoundKind = 'voice';
  #pitch = 0;
  #clarity = 0;

  constructor(sampleRate: number) {
    this.#rate = sampleRate;
    this.#yin = new Float32Array(Math.floor(sampleRate / LOWEST_PITCH) + 2);
  }

  /** Current RMS of what the game is playing, for ignoring its own echoes. */
  set outputLevel(rms: number) {
    this.#outputLevel = rms;
  }

  set noiseFloor(rms: number) {
    this.#floor = Math.max(rms, 1e-5);
    this.#quietDb = Math.max(-56, toDb(this.#floor * 3));
    this.#loudDb = Math.max(this.#quietDb + 24, -18);
  }

  /** Analyse one hop of samples ending at audio-clock time `now`. */
  push(samples: Float32Array, now: number): MicFrame {
    const h = this.#history;
    h.copyWithin(0, HOP);
    h.set(samples, HISTORY - HOP);
    let mean = 0;
    for (let i = HISTORY - HOP; i < HISTORY; i++) mean += h[i]!;
    mean /= HOP;
    let energy = 0, slope = 0;
    for (let i = HISTORY - HOP; i < HISTORY; i++) {
      const v = h[i]! - mean, d = h[i]! - h[i - 1]!;
      energy += v * v;
      slope += d * d;
    }
    const rms = Math.sqrt(energy / HOP);
    // Energy-weighted mean frequency, from the ratio of slope to amplitude.
    const brightness = energy > 0 ? (this.#rate / (2 * Math.PI)) * Math.sqrt(slope / energy) : 0;

    const own = this.#outputLevel * this.coupling * 1.6;
    const open = Math.max(this.#floor * 3.2, 0.0025) + own;
    const close = Math.max(this.#floor * 1.9, 0.0016) + own;
    let sound: HeardSound | null = null;

    if (this.#hops === 0) {
      if (rms > open) this.#begin(now);
      else this.#floor += (rms - this.#floor) * (rms < this.#floor ? 0.1 : 0.004);
    } else if (this.#announced && rms > open * 1.5 && rms > this.#recent * 2.6) {
      // A fresh attack on top of a dying one, such as a second clap.
      this.#begin(now);
    }

    if (this.#hops > 0) {
      this.#peak = Math.max(this.#peak, rms);
      this.#quiet = rms < Math.max(close, this.#peak * 0.06) ? this.#quiet + 1 : 0;
      this.#detectPitch();
      if (!this.#announced && this.#hops >= DECIDE_HOPS) {
        this.#announced = true;
        this.#lastSegment = now;
        this.#kind = this.#classify(rms, brightness);
        sound = this.#describe('start', this.#peak, brightness);
      } else if (this.#announced && this.#quiet >= RELEASE_HOPS) {
        sound = this.#describe('end', rms, brightness);
        this.#hops = 0;
      } else if (this.#announced && this.#quiet === 0 && now - this.#lastSegment >= SEGMENT_SECONDS) {
        this.#lastSegment = now;
        this.#kind = this.#classify(rms, brightness);
        sound = this.#describe('sustain', rms, brightness);
      }
      if (this.#hops > 0) this.#hops++;
    }
    this.#recent = this.#recent * 0.6 + rms * 0.4;
    return { level: this.#strength(rms), threshold: this.#strength(open), active: this.#hops > 0, sound };
  }

  #begin(now: number): void {
    this.#hops = 1;
    this.#quiet = 0;
    this.#peak = 0;
    this.#announced = false;
    this.#pitch = 0;
    this.#clarity = 0;
    this.#onset = now - HOP / this.#rate;
  }

  #strength(rms: number): number {
    return Math.min(1, Math.max(0, (toDb(rms) - this.#quietDb) / (this.#loudDb - this.#quietDb)));
  }

  #describe(type: HeardSound['type'], rms: number, brightness: number): HeardSound {
    if (type === 'start') this.#loudDb = Math.min(-3, Math.max(this.#loudDb, toDb(rms)));
    const pitched = this.#clarity > 0.75;
    let bands: Bands;
    if (this.#kind === 'clap') bands = [0.45, 0.8, 1];
    else if (this.#kind === 'voice') {
      const p = pitchToBands(Math.max(120, pitched ? this.#pitch : brightness));
      bands = [p[0] * 0.6 + 0.15, p[1] * 0.6 + 0.3, p[2] * 0.6 + 0.15];
    } else bands = pitchToBands(this.#pitch);
    return {
      type, kind: this.#kind, strength: Math.max(0.12, this.#strength(rms)),
      pitch: pitched ? this.#pitch : 0, bands, onset: this.#onset,
    };
  }

  #classify(rms: number, brightness: number): SoundKind {
    if (this.#clarity > 0.8) {
      // A whistle is nearly a pure tone, so its mean frequency sits on its pitch.
      if (this.#pitch > 550 && brightness < this.#pitch * 1.6) return 'whistle';
      if (this.#pitch < 450 && brightness < Math.max(700, this.#pitch * 3.5)) return 'hum';
      return 'voice';
    }
    return brightness > 900 && rms < this.#peak * 0.75 ? 'clap' : 'voice';
  }

  /** YIN: the lag at which the wave best repeats, normalised so that small lags are not favoured. */
  #detectPitch(): void {
    const h = this.#history, d = this.#yin, maxLag = d.length - 1;
    const from = HISTORY - YIN_WINDOW;
    let sum = 0;
    d[0] = 1;
    for (let lag = 1; lag <= maxLag; lag++) {
      let diff = 0;
      for (let i = from; i < HISTORY; i++) {
        const v = h[i]! - h[i - lag]!;
        diff += v * v;
      }
      sum += diff;
      d[lag] = sum > 0 ? (diff * lag) / sum : 1;
    }
    let lag = 8;
    while (lag < maxLag && d[lag]! >= 0.15) lag++;
    if (lag >= maxLag) {
      this.#clarity *= 0.6;
      return;
    }
    while (lag + 1 < maxLag && d[lag + 1]! < d[lag]!) lag++;
    const a = d[lag - 1]!, b = d[lag]!, c = d[lag + 1]!;
    const bend = a - 2 * b + c;
    this.#pitch = this.#rate / (lag + (bend > 0 ? (a - c) / (2 * bend) : 0));
    this.#clarity = 1 - b;
  }
}
