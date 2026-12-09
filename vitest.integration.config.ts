import { randomBytes } from 'node:crypto';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/integration/**/*.spec.ts'],
    globalSetup: ['test/integration/support/global-setup.ts'],
    setupFiles: ['test/integration/support/env.ts'],
    // The files share one database, and the latency measurement needs the machine to itself.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: 'test',
      JWT_SECRET: randomBytes(32).toString('base64'),
      OBSERVE_APP_KEY: '',
      OBSERVE_APP_SECRET: '',
      OTEL_EXPORTER_OTLP_ENDPOINT: '',
    },
  },
});
