import { writeFileSync } from 'node:fs';
import { clap, hum, RATE, render, whistle } from '../signals.ts';

/** Quiet room for calibration, then a hum, a whistle and a clap. Chrome plays this as the microphone. */
export const HUM_AT = 4.5;
export function writeMicWav(path: string): void {
  const s = render(9, [
    { at: HUM_AT, wave: hum(150, 0.8) }, { at: 6.2, wave: whistle(1700, 0.6) }, { at: 7.6, wave: clap() },
  ]);
  const b = Buffer.alloc(44 + s.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + s.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(s.length * 2, 40);
  s.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  writeFileSync(path, b);
}
