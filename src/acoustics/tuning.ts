import type { Bands } from './types.ts';

/** Game speed of sound in m/s. Real water is ~1500; slowed so travel can be perceived. */
export const SOUND_SPEED = 30;
/** Amplitude loss per metre, per band. */
export const ABSORPTION: Bands = [0.006, 0.02, 0.05];
/** Amplitude loss exponent per radian bent around an edge, per band. */
export const DIFFRACTION: Bands = [0.45, 1.4, 4.0];
/** Fraction of amplitude rock returns, per band. */
export const ROCK_REFLECTION: Bands = [0.62, 0.72, 0.8];
/** How much of an echo is direction-independent. Long waves scatter broadly, short ones glint. */
export const DIFFUSE: Bands = [0.8, 0.5, 0.2];
/** Distance in metres over which spreading halves amplitude. Gentler than 1/r, so distant rock is visible. */
export const SPREAD_DISTANCE = 14;
/** Path length beyond which propagation stops, in metres. */
export const MAX_PATH = 140;

export function bandAmplitude(band: number, distance: number, bend: number): number {
  return Math.exp(-ABSORPTION[band]! * distance - DIFFRACTION[band]! * bend) / (1 + distance / SPREAD_DISTANCE);
}
