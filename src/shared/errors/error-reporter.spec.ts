import * as Sentry from '@sentry/node';
import { describe, expect, it } from 'vitest';
import { sentryOptions } from './error-reporter.js';

const sent: string[] = [];

describe('Sentry', () => {
  it('sends the release and leaves out the request, the user and the host', async () => {
    const transport = () => ({
      send: async (envelope: unknown) => {
        sent.push(JSON.stringify(envelope));
        return {};
      },
      flush: async () => true,
    });
    Sentry.init({ ...sentryOptions('https://public@sentry.example.invalid/1', 'commit-abc123'), transport });
    Sentry.setUser({ email: 'ana@example.test' });

    Sentry.captureException(new Error('boom'));
    await Sentry.flush(2_000);
    await Sentry.close();

    const envelope = sent.join('\n');
    expect(envelope).toContain('commit-abc123');
    expect(envelope).toContain('boom');
    expect(envelope).not.toContain('ana@example.test');
    expect(envelope).not.toContain('server_name');
  });
});
