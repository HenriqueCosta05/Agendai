import { inject, vi } from 'vitest';

// ConfigModule reads the environment when AppModule is imported, so this runs first.
vi.stubEnv('DATABASE_URL', inject('databaseUrl'));
