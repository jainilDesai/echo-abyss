import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 3,
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4173',
    // The Chrome already on this Mac, in a real window: headless WebGPU is not representative.
    channel: 'chrome',
    headless: false,
    viewport: { width: 1280, height: 800 },
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] },
  },
  // The soak measures frame times, so it waits until it has the GPU to itself.
  projects: [
    { name: 'game', testMatch: 'game.spec.ts' },
    { name: 'soak', testMatch: 'soak.spec.ts', dependencies: ['game'] },
  ],
  webServer: { command: 'npm run build && npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: false },
});
