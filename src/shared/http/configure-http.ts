import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Env } from '../config/env.schema.js';
import { setupOpenApi } from '../openapi/setup-openapi.js';

/** What the application needs set on its HTTP server before it starts. */
export const configureHttp = (app: NestExpressApplication) => {
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  app.set('trust proxy', config.get('TRUST_PROXY_HOPS', { infer: true }));
  const docs = config.get('API_DOCS', { infer: true });
  if (docs === 'true' || (docs !== 'false' && config.get('NODE_ENV', { infer: true }) !== 'production')) {
    setupOpenApi(app);
  }
};
