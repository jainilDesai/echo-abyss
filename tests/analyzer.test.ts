import { expect, test } from 'vitest';
import { Analyzer, HOP, pitchToBands, type HeardSound } from '../src/mic/analyzer.ts';
import { clap, hum, RATE, render, speech, whistle } from './signals.ts';

function hear(samples: Float32Array, setup?: (a: Analyzer) => void) {
  const analyzer = new Analyzer(RATE);
  setup?.(analyzer);
  const heard: (HeardSound & { at: number })[] = [];
  for (let i = 0; i + HOP <= samples.length; i += HOP) {
    const at = (i + HOP) / RATE;
    const { sound } = analyzer.push(samples.subarray(i, i + HOP), at);
    if (sound) heard.push({ ...sound, at });
  }
  return heard;
}
const starts = (h: ReturnType<typeof hear>) => h.filter((s) => s.type === 'start');

test.each([90, 140, 220, 330])('a %i Hz hum is a low hum at the right pitch', (f) => {
  const [s, ...rest] = starts(hear(render(1.5, [{ at: 0.5, wave: hum(f, 0.8) }])));
  expect(rest).toEqual([]);
  expect(s!.kind).toBe('hum');
  expect(Math.abs(1200 * Math.log2(s!.pitch / f))).toBeLessThan(50);
  expect(s!.bands[0]).toBeGreaterThan(s!.bands[2]);
});

test.each([900, 1500, 2600, 3500])('a %i Hz whistle is a whistle', (f) => {
  const [s, ...rest] = starts(hear(render(1.5, [{ at: 0.5, wave: whistle(f, 0.7) }])));
  expect(rest).toEqual([]);
  expect(s!.kind).toBe('whistle');
  expect(Math.abs(1200 * Math.log2(s!.pitch / f))).toBeLessThan(80);
  expect(s!.bands[2]).toBeGreaterThan(s!.bands[0]);
});

test('claps are claps, counted once each', () => {
  const s = starts(hear(render(2, [{ at: 0.5, wave: clap() }, { at: 0.8, wave: clap() }, { at: 1.4, wave: clap(0.3) }])));
  expect(s.map((x) => x.kind)).toEqual(['clap', 'clap', 'clap']);
});

test('speech is general sound', () => {
  expect(starts(hear(render(1.5, [{ at: 0.5, wave: speech(0.6) }])))[0]!.kind).toBe('voice');
});

test('room noise alone triggers nothing', () => {
  expect(hear(render(10, [], 0.003), (a) => (a.noiseFloor = 0.0017))).toEqual([]);
});

test('sounds are announced within 50 ms of onset', () => {
  for (const wave of [hum(150, 0.6), whistle(1800, 0.6), clap(), speech(0.6)]) {
    const [s] = starts(hear(render(1.5, [{ at: 0.5, wave }])));
    expect(s!.at - 0.5).toBeLessThan(0.05);
    expect(Math.abs(s!.onset - 0.5)).toBeLessThan(0.02);
  }
});

test('a long hum sustains with a few segments, not a flood', () => {
  const h = hear(render(6, [{ at: 0.5, wave: hum(160, 5) }]));
  expect(starts(h)).toHaveLength(1);
  const sustains = h.filter((s) => s.type === 'sustain');
  expect(sustains.length).toBeGreaterThanOrEqual(5);
  expect(sustains.length).toBeLessThanOrEqual(8);
  expect(h.at(-1)!.type).toBe('end');
});

test('louder is stronger', () => {
  const at = (amp: number) => starts(hear(render(1.2, [{ at: 0.4, wave: hum(160, 0.5, amp) }])))[0]!.strength;
  expect(at(0.02)).toBeLessThan(at(0.06));
  expect(at(0.06)).toBeLessThan(at(0.15));
});

test('the game ignores its own leaked output but still hears the player over it', () => {
  const setup = (a: Analyzer) => {
    a.coupling = 0.2;
    a.outputLevel = 0.1;
  };
  expect(hear(render(1.5, [{ at: 0.4, wave: whistle(1500, 0.8, 0.028) }]), setup)).toEqual([]);
  expect(starts(hear(render(1.5, [{ at: 0.4, wave: hum(160, 0.6, 0.15) }]), setup))).toHaveLength(1);
});

test('band weights always sum to one', () => {
  for (const f of [70, 200, 520, 900, 4000]) {
    const b = pitchToBands(f);
    expect(b[0] + b[1] + b[2]).toBeCloseTo(1);
    expect(Math.min(...b)).toBeGreaterThanOrEqual(0);
  }
});
