import type { AcousticEvent, EchoTap, Reverb, Vec3 } from '../acoustics/types.ts';
import { rng } from '../world/noise.ts';

/** Everything the player hears. Echo times, filtering and direction all come from the simulation. */
export class SoundOut {
  readonly #ctx: AudioContext;
  readonly #master: GainNode;
  readonly #echoes: GainNode;
  readonly #reverbSend: GainNode;
  readonly #meter: AnalyserNode;
  readonly #meterData = new Float32Array(1024);
  readonly #calls = new Map<string, AudioBuffer>();
  readonly #noise: AudioBuffer;
  #reverb: ConvolverNode;
  #rt60 = 0;

  constructor(ctx: AudioContext) {
    this.#ctx = ctx;
    this.#master = new GainNode(ctx, { gain: 0.8 });
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -10, knee: 6, ratio: 20, attack: 0.002, release: 0.15 });
    this.#meter = new AnalyserNode(ctx, { fftSize: 1024 });
    this.#master.connect(limiter).connect(this.#meter).connect(ctx.destination);
    this.#echoes = new GainNode(ctx, { gain: 1 });
    this.#echoes.connect(this.#master);
    this.#reverbSend = new GainNode(ctx, { gain: 0.5 });
    this.#echoes.connect(this.#reverbSend);

    const random = rng(1);
    this.#noise = ctx.createBuffer(2, ctx.sampleRate * 6, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = this.#noise.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = random() * 2 - 1;
    }
    this.#reverb = this.#buildReverb(4);
    this.#ambience();
  }

  /** RMS of the last ~20 ms of output, used to stop the game hearing itself. */
  get level(): number {
    this.#meter.getFloatTimeDomainData(this.#meterData);
    let s = 0;
    for (const v of this.#meterData) s += v * v;
    return Math.sqrt(s / this.#meterData.length);
  }

  face(yaw: number, pitch: number): void {
    const l = this.#ctx.listener, cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
    if (!l.forwardX) return void l.setOrientation(-sy * cp, sp, -cy * cp, sy * sp, cp, cy * sp);
    const t = this.#ctx.currentTime;
    const set = (p: AudioParam, v: number) => p.setTargetAtTime(v, t, 0.02);
    set(l.forwardX, -sy * cp);
    set(l.forwardY, sp);
    set(l.forwardZ, -cy * cp);
    set(l.upX, sy * sp);
    set(l.upY, cp);
    set(l.upZ, cy * sp);
  }

  /** The call itself, for players making sound by key rather than by voice. */
  playCall(event: AcousticEvent): void {
    const src = new AudioBufferSourceNode(this.#ctx, { buffer: this.#call(event) });
    const g = new GainNode(this.#ctx, { gain: 0.1 + 0.25 * event.intensity });
    src.connect(g).connect(this.#master);
    src.start();
    src.onended = () => g.disconnect();
  }

  /** Schedule the echoes of a pulse that began `elapsed` seconds ago. */
  playEchoes(event: AcousticEvent, taps: EchoTap[], reverb: Reverb, elapsed: number): void {
    const ctx = this.#ctx;
    if (Math.abs(reverb.rt60 - this.#rt60) > 0.25 * this.#rt60) this.#reverb = this.#buildReverb(reverb.rt60);
    const buffer = this.#call(event);
    for (const tap of taps) {
      const [low, mid, high] = tap.gains;
      const total = low + mid + high;
      if (total < 0.004) continue;
      const src = new AudioBufferSourceNode(ctx, { buffer });
      const filter = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.3, frequency: 260 + 9000 * (high / total) + 1800 * (mid / total) });
      const gain = new GainNode(ctx, { gain: Math.min(0.5, total * 0.6) });
      const pan = new PannerNode(ctx, { panningModel: 'HRTF', rolloffFactor: 0, ...position(tap.direction) });
      src.connect(filter).connect(gain).connect(pan).connect(this.#echoes);
      src.start(ctx.currentTime + Math.max(0, tap.delay - elapsed));
      src.onended = () => pan.disconnect();
    }
  }

  /** A synthetic stand-in for the sound the player made. Built from pitch and length only, never recorded. */
  #call(e: AcousticEvent): AudioBuffer {
    const pitch = e.pitch || (e.kind === 'clap' ? 0 : 160 + 1400 * e.bands[2]);
    // Quantise so that near-identical calls share a buffer.
    const semitone = pitch ? Math.round(12 * Math.log2(pitch / 55)) : -1;
    const seconds = Math.ceil(Math.min(1.2, Math.max(0.12, e.duration)) * 10) / 10 + 0.12;
    const key = `${e.kind}:${semitone}:${seconds}`;
    const cached = this.#calls.get(key);
    if (cached) return cached;
    const rate = this.#ctx.sampleRate;
    const buffer = this.#ctx.createBuffer(1, Math.ceil(seconds * rate), rate);
    const d = buffer.getChannelData(0);
    const f = 55 * 2 ** (semitone / 12);
    const noise = this.#noise.getChannelData(0);
    const partials = e.kind === 'whistle' ? [1] : e.kind === 'hum' ? [1, 0.4, 0.16] : [1, 0.6, 0.45, 0.25, 0.12];
    const scale = 0.7 / partials.reduce((a, b) => a + b);
    for (let i = 0; i < d.length; i++) {
      const t = i / rate;
      if (e.kind === 'clap') {
        d[i] = noise[i]! * Math.exp(-t / 0.018) * 0.9;
        continue;
      }
      const env = Math.min(1, t / 0.02) * Math.min(1, (seconds - t) / 0.1);
      const phase = 2 * Math.PI * f * t + 0.12 * Math.sin(2 * Math.PI * 4.7 * t);
      let s = 0;
      for (let k = 0; k < partials.length; k++) s += partials[k]! * Math.sin(phase * (k + 1));
      d[i] = s * scale * env;
    }
    if (this.#calls.size > 48) this.#calls.delete(this.#calls.keys().next().value!);
    this.#calls.set(key, buffer);
    return buffer;
  }

  #buildReverb(rt60: number): ConvolverNode {
    const ctx = this.#ctx, rate = ctx.sampleRate;
    const n = Math.floor(Math.min(6, rt60 * 0.9) * rate);
    const ir = ctx.createBuffer(2, n, rate);
    for (let c = 0; c < 2; c++) {
      const out = ir.getChannelData(c), noise = this.#noise.getChannelData(c);
      let smooth = 0;
      for (let i = 0; i < n; i++) {
        const t = i / rate;
        // Water and rock swallow the top end first, so the tail darkens as it decays.
        smooth += (noise[i]! - smooth) * (0.05 + 0.4 * Math.exp((-t * 3) / rt60));
        out[i] = smooth * Math.min(1, t / 0.08) * 10 ** ((-3 * t) / rt60);
      }
    }
    const next = new ConvolverNode(ctx, { buffer: ir });
    const old = this.#reverb;
    this.#reverbSend.connect(next).connect(this.#master);
    if (old) {
      this.#reverbSend.disconnect(old);
      // Let the old tail ring out instead of cutting it.
      setTimeout(() => old.disconnect(), 6000);
    }
    this.#rt60 = rt60;
    return next;
  }

  #ambience(): void {
    const ctx = this.#ctx;
    const src = new AudioBufferSourceNode(ctx, { buffer: this.#noise, loop: true });
    const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 130, Q: 0.8 });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setTargetAtTime(0.16, ctx.currentTime, 3);
    const swell = new OscillatorNode(ctx, { frequency: 0.06 });
    const depth = new GainNode(ctx, { gain: 45 });
    swell.connect(depth).connect(low.frequency);
    src.connect(low).connect(gain).connect(this.#master);
    src.start();
    swell.start();
  }

  /** Short rising tone used in calibration to find out whether the mic can hear the speakers. */
  probe(): void {
    const t = this.#ctx.currentTime;
    const o = new OscillatorNode(this.#ctx, { frequency: 500 });
    o.frequency.exponentialRampToValueAtTime(1500, t + 0.6);
    const g = new GainNode(this.#ctx, { gain: 0 });
    g.gain.setTargetAtTime(0.25, t, 0.03);
    g.gain.setTargetAtTime(0, t + 0.5, 0.03);
    o.connect(g).connect(this.#master);
    o.start();
    o.stop(t + 0.7);
    o.onended = () => g.disconnect();
  }
}

const position = ([x, y, z]: Vec3) => ({ positionX: x, positionY: y, positionZ: z });
