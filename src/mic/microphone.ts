import workletUrl from './capture.worklet.js?url&no-inline';
import type { FromAnalysis, ToAnalysis } from './analysis.worker.ts';
import type { MicFrame } from './analyzer.ts';

const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false } as const;

/** Live capture. Samples go from the audio thread to a worker, become features, and are discarded. */
export class Microphone {
  readonly #ctx: AudioContext;
  readonly #worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
  #node!: AudioWorkletNode;
  #stream: MediaStream | null = null;
  #source: MediaStreamAudioSourceNode | null = null;
  #measured: ((rms: number) => void) | null = null;
  onFrame: (f: MicFrame) => void = () => {};
  onLost: () => void = () => {};
  /** Processing the browser refused to turn off, if any. */
  warnings: string[] = [];

  private constructor(ctx: AudioContext) {
    this.#ctx = ctx;
    this.#worker.onmessage = ({ data }: MessageEvent<FromAnalysis>) => {
      if (data.type === 'frame') this.onFrame(data);
      else this.#measured?.(data.rms);
    };
  }

  static async create(ctx: AudioContext): Promise<Microphone> {
    const mic = new Microphone(ctx);
    await ctx.audioWorklet.addModule(workletUrl);
    mic.#node = new AudioWorkletNode(ctx, 'capture', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    // A silent route to the output keeps the graph pulling samples.
    mic.#node.connect(new GainNode(ctx, { gain: 0 })).connect(ctx.destination);
    const channel = new MessageChannel();
    mic.#node.port.postMessage(channel.port1, [channel.port1]);
    mic.#send({ type: 'init', port: channel.port2, sampleRate: ctx.sampleRate }, [channel.port2]);
    return mic;
  }

  #send(m: ToAnalysis, transfer: Transferable[] = []): void {
    this.#worker.postMessage(m, transfer);
  }

  /** Ask for the microphone. Throws the browser's own error when refused or missing. */
  async open(): Promise<void> {
    this.close();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...RAW, channelCount: 1 } });
    this.#stream = stream;
    const track = stream.getAudioTracks()[0]!;
    const applied = track.getSettings();
    this.warnings = (Object.keys(RAW) as (keyof typeof RAW)[]).filter((k) => applied[k]);
    track.onended = () => this.onLost();
    this.#source = this.#ctx.createMediaStreamSource(stream);
    this.attach(this.#source);
  }

  /** Feed any audio node through the same path as the live mic. */
  attach(node: AudioNode): void {
    node.connect(this.#node);
  }

  close(): void {
    this.#source?.disconnect();
    this.#stream?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.#source = this.#stream = null;
  }

  set outputLevel(level: number) {
    this.#send({ type: 'output', level });
  }

  async #measure(ms: number): Promise<number> {
    this.#send({ type: 'measure' });
    await new Promise((r) => setTimeout(r, ms));
    return new Promise((resolve) => {
      this.#measured = resolve;
      this.#send({ type: 'measure' });
    });
  }

  /** Learn the room's noise, then play a tone to see how strongly the mic hears our own output. */
  async calibrate(probe: () => void, outputLevel: () => number): Promise<{ noiseFloor: number; coupling: number }> {
    const noiseFloor = await this.#measure(1200);
    let loudest = 0;
    const watch = setInterval(() => (loudest = Math.max(loudest, outputLevel())), 20);
    probe();
    const heard = await this.#measure(700);
    clearInterval(watch);
    const leak = Math.sqrt(Math.max(0, heard ** 2 - noiseFloor ** 2));
    const coupling = heard > noiseFloor * 2 && loudest > 0 ? leak / loudest : 0;
    this.#send({ type: 'tune', noiseFloor, coupling });
    return { noiseFloor, coupling };
  }
}
