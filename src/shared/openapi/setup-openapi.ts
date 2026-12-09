import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Serves the API description at /docs and its JSON at /docs-json. */
export const setupOpenApi = (app: INestApplication) => {
  const config = new DocumentBuilder().setTitle('Agendaí API').setVersion('1').addBearerAuth().build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, config));
};
