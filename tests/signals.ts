import { rng } from '../src/world/noise.ts';

export const RATE = 48000;
type Wave = (t: number) => number;
const envelope = (t: number, dur: number, edge = 0.015) =>
  t < 0 || t > dur ? 0 : Math.min(1, t / edge, (dur - t) / edge);

/** Render waves on top of room noise. */
export function render(seconds: number, parts: { at: number; wave: Wave }[], noise = 0.0008): Float32Array {
  const random = rng(3);
  return Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => {
    const t = i / RATE;
    return parts.reduce((s, p) => s + p.wave(t - p.at), (random() * 2 - 1) * noise);
  });
}

export const hum = (f: number, dur: number, amp = 0.1): Wave => (t) =>
  envelope(t, dur) * amp * [1, 0.45, 0.2, 0.08].reduce((s, a, k) => s + a * Math.sin(2 * Math.PI * f * (k + 1) * t), 0);

export const whistle = (f: number, dur: number, amp = 0.08): Wave => (t) =>
  envelope(t, dur) * amp * Math.sin(2 * Math.PI * f * t + 0.6 * Math.sin(2 * Math.PI * 5.5 * t));

export function clap(amp = 0.7): Wave {
  const random = rng(11);
  return (t) => (t < 0 || t > 0.12 ? 0 : amp * (random() * 2 - 1) * Math.exp(-t / 0.012));
}

/** Vowel-like: harmonics of a gliding pitch shaped by two formants. */
export const speech = (dur: number, amp = 0.12): Wave => (t) => {
  const e = envelope(t, dur, 0.03);
  if (!e) return 0;
  const phase = 2 * Math.PI * (130 * t + 15 * t * t);
  let s = 0;
  for (let k = 1; k <= 24; k++) {
    const f = 130 * k;
    s += (Math.exp(-(((f - 700) / 180) ** 2)) + 0.7 * Math.exp(-(((f - 1400) / 250) ** 2)) + 0.1) * Math.sin(k * phase);
  }
  return e * amp * 0.35 * s;
};
