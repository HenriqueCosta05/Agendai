import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApi, type Api } from './support/api.js';

let api: Api;

beforeAll(async () => {
  api = await startApi();
});

afterAll(() => api.close());

const document = () => SwaggerModule.createDocument(api.app, new DocumentBuilder().build());

describe('OpenAPI', () => {
  it('describes each Sprint 2 operation with success and error examples', () => {
    const { paths } = document();
    const operations = [
      paths['/units/{id}/availability'].get,
      paths['/bookings'].post,
      paths['/bookings'].get,
      paths['/bookings/{id}'].get,
      paths['/bookings/{id}/reschedule'].patch,
    ];

    for (const operation of operations) {
      const statuses = Object.keys(operation!.responses);
      expect(statuses.some((status) => status.startsWith('2'))).toBe(true);
      expect(statuses).toContain('401');
      expect(statuses).toContain('429');
    }
    expect(JSON.stringify(paths['/bookings'].post)).toContain('IDEMPOTENCY_MISMATCH');
    expect(JSON.stringify(paths['/bookings'].get)).toContain('MISSING_CREDENTIALS');
  });

  it('takes the request body and query from the validation schemas', () => {
    const { paths } = document();

    expect(JSON.stringify(paths['/bookings'].post!.requestBody)).toContain('professionalId');
    for (const name of ['"from"', '"limit"', '"offset"']) {
      expect(JSON.stringify(paths['/bookings'].get!.parameters)).toContain(name);
    }
  });

  it('is served at /docs', async () => {
    const server = api.app.getHttpServer();

    await request(server).get('/docs').expect(200);
    await request(server).get('/docs-json').expect(200);
  });
});
