// Dev helper: teleports, calls and saves screenshots. Needs `npm run dev`.
// Usage: node tests/e2e/look.mjs outDir "name x y z yaw pitch voice|clap ms[,ms...]" ...
import { chromium } from '@playwright/test';
const [out, ...shots] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ...(process.env.RETINA && { viewport: { width: 1440, height: 830 }, deviceScaleFactor: 2 }) });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 600)));
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:5173/?test' + (process.env.WEBGL ? '&webgl' : ''));
await page.click('#with-keys', { timeout: 30000 });
for (const shot of shots) {
  const [name, x, y, z, yaw, pitch, voice, times] = shot.split(' ');
  await page.waitForTimeout(7000);
  await page.evaluate(([x, y, z, yaw, pitch]) => {
    window.echo.sim.position.splice(0, 3, x, y, z);
    window.echo.keys.look(yaw, pitch);
  }, [x, y, z, yaw, pitch].map(Number));
  await page.waitForTimeout(200);
  if (voice === 'clap') await page.keyboard.press('KeyC');
  else if (voice !== '0') {
    await page.keyboard.press(`Digit${voice}`);
    await page.keyboard.press('Space');
  }
  let last = 0;
  for (const t of times.split(',').map(Number)) {
    await page.waitForTimeout(t - last);
    last = t;
    await page.screenshot({ path: `${out}/${name}-${t}.png` });
  }
}
await page.keyboard.press('Backquote');
await page.waitForTimeout(300);
console.log(await page.textContent('#debug'));
await browser.close();
