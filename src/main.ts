import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module.js';
import type { Env } from './shared/config/env.schema.js';
import { ObserveInstrument } from './shared/observe/observe.js';
import { setupOpenApi } from './shared/openapi/setup-openapi.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { instrument: ObserveInstrument });
  app.enableShutdownHooks();
  setupOpenApi(app);
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
