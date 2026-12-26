import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { writeMicWav } from './make-wav.ts';
import { brightness, problems, pulses, watch } from './helpers.ts';

for (const [name, query, backend] of [['WebGPU', '', 'WebGPU'], ['the WebGL2 fallback', '&webgl', 'WebGL2']] as const)
  test(`keyboard play on ${name}: silence is dark, a call lights the cave, memory fades`, async ({ page }) => {
    watch(page);
    await page.goto(`/?test${query}`);
    await page.click('#with-keys');
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => window.echo.stats.backend)).toBe(backend);
    const dark = await brightness(page);
    await page.keyboard.press('KeyC');
    await page.waitForTimeout(1800);
    const lit = await brightness(page);
    await page.waitForTimeout(16_000);
    const faded = await brightness(page);
    expect(dark).toBeLessThan(6);
    expect(lit).toBeGreaterThan(dark + 8);
    expect(faded).toBeLessThan(dark + 2);
    expect(problems).toEqual([]);
  });

test('swimming moves the player and holding a call makes a slow train of pulses', async ({ page }) => {
  watch(page);
  await page.goto('/?test');
  await page.click('#with-keys');
  const before = await page.evaluate(() => [...window.echo.sim.position]);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('Space');
  await page.waitForTimeout(3000);
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyW');
  const after = await page.evaluate(() => [...window.echo.sim.position]);
  expect(Math.hypot(...after.map((v, i) => v - before[i]!))).toBeGreaterThan(4);
  await page.waitForTimeout(400);
  const n = await pulses(page);
  expect(n).toBeGreaterThanOrEqual(4);
  expect(n).toBeLessThanOrEqual(6);
  expect(problems).toEqual([]);
});

test('a refused microphone explains itself and leaves keyboard play available', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await page.goto('/?test');
  await page.click('#with-mic');
  await expect(page.locator('#status')).toContainText('refused');
  await page.click('#with-keys');
  await page.keyboard.press('Space');
  await expect.poll(() => pulses(page)).toBe(1);
});

test('a missing microphone is named as such', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotFoundError'));
  });
  await page.goto('/?test');
  await page.click('#with-mic');
  await expect(page.locator('#status')).toContainText('No microphone');
});

test('real microphone capture: hum, whistle and clap are each heard and become pulses', async ({ baseURL }) => {
  const wav = join(tmpdir(), 'echo-abyss-mic.wav');
  writeMicWav(wav);
  const browser = await chromium.launch({
    channel: 'chrome', headless: false,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`, '--mute-audio'],
  });
  try {
    const page = await browser.newPage();
    watch(page);
    await page.goto(`${baseURL}/?test`);
    await page.click('#with-mic');
    const heard: string[] = [];
    const latency: number[] = [];
    const deadline = Date.now() + 14_000;
    while (Date.now() < deadline && !heard.some((h) => h.includes('clap'))) {
      const text = (await page.textContent('#heard')) ?? '';
      if (text.startsWith('heard') && text !== heard.at(-1)) {
        heard.push(text);
        latency.push(await page.evaluate(() => window.echo.stats.micToEmitMs));
      }
      await page.waitForTimeout(40);
    }
    console.log(heard, 'onset to emit, ms:', latency.map(Math.round));
    expect(heard.some((h) => /a hum near 1[45]\d/.test(h))).toBe(true);
    expect(heard.some((h) => /a whistle near 1[67]\d\d/.test(h))).toBe(true);
    expect(heard.some((h) => h.includes('a clap'))).toBe(true);
    expect(await pulses(page)).toBeLessThanOrEqual(6);
    expect(Math.max(...latency)).toBeLessThan(85);
    expect(problems).toEqual([]);
  } finally {
    await browser.close();
  }
});

test('a call is heard at once and its echoes follow after it ends', async ({ page }) => {
  watch(page);
  await page.goto('/?test');
  await page.click('#with-keys');
  await page.waitForTimeout(1500);
  const levels = await page.evaluate(async () => {
    const loudest = async (ms: number) => {
      let top = 0;
      const end = performance.now() + ms;
      while (performance.now() < end) {
        top = Math.max(top, window.echo.soundLevel());
        await new Promise((r) => setTimeout(r, 15));
      }
      return top;
    };
    const ambience = await loudest(500);
    dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC' }));
    dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyC' }));
    const call = await loudest(150);
    await loudest(150);
    const echoes = await loudest(900);
    await loudest(8000);
    return { ambience, call, echoes, after: await loudest(500) };
  });
  console.log(levels);
  expect(levels.call).toBeGreaterThan(levels.ambience * 2);
  expect(levels.echoes).toBeGreaterThan(levels.ambience * 1.3);
  expect(levels.after).toBeLessThan(levels.echoes);
  expect(problems).toEqual([]);
});
