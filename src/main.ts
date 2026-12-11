import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module.js';
import type { Env } from './shared/config/env.schema.js';
import { ObserveInstrument } from './shared/observe/observe.js';
import { configureHttp } from './shared/http/configure-http.js';
import type { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  // The bytes as received: a webhook signature covers them, not the parsed object.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
    rawBody: true,
  });
  app.enableShutdownHooks();
  configureHttp(app);
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  await app.listen(config.get('PORT', { infer: true }));
}
await bootstrap();
