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
      // Tests run the worker by hand, one pass at a time, on the test clock.
      WORKER_ENABLED: 'false',
      JWT_SECRET: randomBytes(32).toString('base64'),
      // High enough for the load tests; rate-limit.spec.ts lowers it to observe the refusal.
      RATE_LIMIT_PER_MINUTE: '100000',
      // High for the other specs; drain.spec.ts lowers it to observe the cap.
      MAIL_LIMIT_GLOBAL_PER_DAY: '100000',
      OBSERVE_APP_KEY: '',
      OBSERVE_APP_SECRET: '',
      OTEL_EXPORTER_OTLP_ENDPOINT: '',
    },
  },
});
