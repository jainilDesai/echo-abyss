import { expect, test } from '@playwright/test';
import { problems, watch } from './helpers.ts';

test('a minute of constant calling stays smooth and does not leak', async ({ page }) => {
  test.setTimeout(100_000);
  watch(page);
  await page.goto('/?test');
  await page.click('#with-keys');
  const heap = async () => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('HeapProfiler.collectGarbage');
    const { metrics } = (await cdp.send('Performance.enable'), await cdp.send('Performance.getMetrics'));
    return metrics.find((m) => m.name === 'JSHeapUsedSize')!.value / 1e6;
  };
  await page.keyboard.down('Space');
  await page.waitForTimeout(12_000);
  const early = await heap();
  await page.waitForTimeout(45_000);
  await page.keyboard.up('Space');
  await page.waitForTimeout(3000);
  const late = await heap();
  const s = await page.evaluate(() => {
    const f = [...window.echo.stats.frames].sort((a, b) => a - b);
    return { p50: f[f.length >> 1]!, p99: f[Math.floor(f.length * 0.99)]!, ...window.echo.stats, frames: undefined };
  });
  console.log({ early, late, ...s });
  expect(late - early).toBeLessThan(15);
  expect(s.p99).toBeLessThan(34);
  expect(problems).toEqual([]);
});
