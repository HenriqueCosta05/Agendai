import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development')
    .describe('Runtime mode: development, test or production.'),
  PORT: z.coerce.number().int().default(3000).describe('TCP port the HTTP server listens on.'),
  DATABASE_URL: z.url().describe('PostgreSQL login of the API. In production a member of agendai_api only.'),
  WORKER_DATABASE_URL: z
    .string()
    .refine((value) => value === '' || URL.canParse(value), 'Expected a URL')
    .optional()
    .describe('PostgreSQL login of the worker, a member of agendai_worker only. Required in production.'),
  JWT_SECRET: z.string().min(32).describe('Secret that signs access tokens. Use at least 32 characters.'),
  OBSERVE_APP_KEY: z.string().optional().describe('NestJS Observe application key. Without it no telemetry is sent.'),
  OBSERVE_APP_SECRET: z
    .string()
    .optional()
    .describe('NestJS Observe application secret, paired with OBSERVE_APP_KEY.'),
  RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .default(300)
    .describe('Requests per minute one IP may send to each route. Counted in memory, so per instance.'),
  AUTH_RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .default(20)
    .describe('The same limit for each route under /auth.'),
  TRUST_PROXY_HOPS: z.coerce
    .number()
    .int()
    .min(0)
    .default(0)
    .describe('Reverse proxies in front of the API. Without it, clients behind a proxy share one rate limit.'),
  API_DOCS: z
    .enum(['true', 'false'])
    .optional()
    .describe('Serves /docs and /docs-json. Unset, they are served outside production only.'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z
    .string()
    .refine((value) => value === '' || URL.canParse(value), 'Expected a URL')
    .optional()
    .describe('Base URL of an OTLP/HTTP collector, such as http://localhost:4318. Without it no span is exported.'),
  WORKER_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .describe('Runs the outbox worker inside this process. It delivers reminders and expires waitlist offers.'),
  SMTP_URL: z
    .string()
    .refine((value) => value === '' || URL.canParse(value), 'Expected a URL')
    .optional()
    .describe('SMTP server for e-mail, such as smtp://127.0.0.1:1025 (Mailpit). Required in production.'),
  SMTP_STARTTLS: z
    .enum(['required', 'opportunistic', 'never'])
    .optional()
    .describe('STARTTLS policy. Unset, it is required except for a server on localhost.'),
  MAIL_FROM: z.string().default('Agendai <no-reply@agendai.test>').describe('Sender of every e-mail.'),
  MAIL_LIMIT_PER_TENANT_PER_HOUR: z.coerce
    .number()
    .int()
    .min(1)
    .default(200)
    .describe('Notifications one tenant may send in an hour. Above it they wait, because sign-up is open.'),
});

export type Env = z.infer<typeof envSchema>;

const needsSmtp = ({ NODE_ENV, WORKER_ENABLED, SMTP_URL }: Env) =>
  NODE_ENV === 'production' && WORKER_ENABLED === 'true' && !SMTP_URL;

export const validateEnv = (config: Record<string, unknown>): Env => {
  const env = envSchema.parse(config);
  if (needsSmtp(env)) {
    throw new Error('SMTP_URL is required in production while WORKER_ENABLED is true');
  }
  return env;
};
