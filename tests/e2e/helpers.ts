import type { Page } from '@playwright/test';

declare global {
  interface Window {
    // The shape main.ts exposes under ?test.
    echo: {
      sim: { position: number[]; time: number; foundGoalAt: number | null };
      soundLevel(): number;
      stats: { pulses: number; frames: number[]; micToEmitMs: number; emitToLightMs: number; computeMs: number; backend: string };
      keys: { look(yaw: number, pitch: number): void };
    };
  }
}

export const problems: string[] = [];
export const watch = (page: Page) => {
  problems.length = 0;
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
};
export const pulses = (page: Page) => page.evaluate(() => window.echo.stats.pulses);

/** Brightness of the canvas as actually shown on screen, 0..255. */
export async function brightness(page: Page): Promise<number> {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const c = new OffscreenCanvas(160, 100).getContext('2d')!;
    c.drawImage(image, 0, 0, 160, 100);
    const d = c.getImageData(0, 0, 160, 85).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i]! + d[i + 1]! + d[i + 2]!;
    return s / (d.length / 4) / 3;
  }, png);
}
