import { Analyzer, type MicFrame } from './analyzer.ts';

export type ToAnalysis =
  | { type: 'init'; port: MessagePort; sampleRate: number }
  | { type: 'output'; level: number }
  | { type: 'measure' }
  | { type: 'tune'; noiseFloor?: number; coupling?: number };

export type FromAnalysis = ({ type: 'frame' } & MicFrame) | { type: 'measured'; rms: number };

let analyzer: Analyzer;
let measured: number[] | null = null;
const send = (m: FromAnalysis) => postMessage(m);

onmessage = ({ data }: MessageEvent<ToAnalysis>) => {
  if (data.type === 'init') {
    analyzer = new Analyzer(data.sampleRate);
    const { port } = data;
    port.onmessage = ({ data: { samples, time } }: MessageEvent<{ samples: Float32Array; time: number }>) => {
      if (measured) measured.push(Math.sqrt(samples.reduce((s, v) => s + v * v, 0) / samples.length));
      const frame = analyzer.push(samples, time);
      port.postMessage(samples, [samples.buffer]);
      send({ type: 'frame', ...frame });
    };
  } else if (data.type === 'output') analyzer.outputLevel = data.level;
  else if (data.type === 'tune') {
    if (data.noiseFloor !== undefined) analyzer.noiseFloor = data.noiseFloor;
    if (data.coupling !== undefined) analyzer.coupling = data.coupling;
  } else {
    // First call starts a measurement, second returns its 80th-percentile loudness.
    if (measured) {
      measured.sort((a, b) => a - b);
      send({ type: 'measured', rms: measured[Math.floor(measured.length * 0.8)] ?? 0 });
      measured = null;
    } else measured = [];
  }
};
