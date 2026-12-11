import { randomBytes } from 'node:crypto';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    // These need Docker; `npm run test:integration` runs them.
    exclude: [...configDefaults.exclude, 'test/integration/**'],
    env: {
      NODE_ENV: 'test',
      WORKER_ENABLED: 'false',
      JWT_SECRET: randomBytes(32).toString('base64'),
      DATABASE_URL: 'postgres://127.0.0.1:1/agendai_test',
    },
  },
});
