import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: { port: 5173, strictPort: true },
  // The audio worklet must be a real file: worklets cannot load inlined data URLs everywhere.
  build: { target: 'es2023', assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
  worker: { format: 'es' },
  test: { include: ['tests/*.test.ts'] },
});
