/** Relative energy in the low, mid and high bands. */
export type Bands = [low: number, mid: number, high: number];
export type Vec3 = [x: number, y: number, z: number];

export type SoundKind = 'hum' | 'whistle' | 'clap' | 'voice';

/** Every sound in the game, whoever makes it, is one of these. */
export interface AcousticEvent {
  id: number;
  source: string;
  kind: SoundKind;
  position: Vec3;
  /** Simulation time in seconds at which emission begins. */
  startTime: number;
  duration: number;
  /** 0..1 */
  intensity: number;
  bands: Bands;
  /** Dominant pitch in Hz, 0 when the sound has none. */
  pitch: number;
}

/** One discrete echo as it reaches the listener. */
export interface EchoTap {
  /** Seconds after the event's startTime. */
  delay: number;
  gains: Bands;
  /** Unit vector from the listener toward where the echo seems to come from. */
  direction: Vec3;
}

export interface Reverb {
  /** Seconds to decay by 60 dB. */
  rt60: number;
  /** Mean distance between reflections in metres; a proxy for chamber size. */
  meanFreePath: number;
}
