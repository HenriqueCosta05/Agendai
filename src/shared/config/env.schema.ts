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
  TENANT_RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .default(1200)
    .describe('Authenticated requests per minute of all users of one tenant together. Counted per instance.'),
  METRICS_TOKEN: z
    .string()
    .refine((value) => value === '' || value.length >= 32, 'Use at least 32 characters')
    .optional()
    .describe('Bearer token for GET /metrics. Unset, the route is open outside production and absent in it.'),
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
  SENTRY_DSN: z
    .string()
    .refine((value) => value === '' || URL.canParse(value), 'Expected a URL')
    .optional()
    .describe('Sentry project DSN. Without it no error is reported.'),
  APP_RELEASE: z
    .string()
    .default('dev')
    .describe('Version of the running code, such as the commit. Sentry and traces carry it.'),
  WORKER_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .describe('Runs the outbox worker inside this process. It delivers reminders and expires waitlist offers.'),
  DRAIN_AUDIENCE: z
    .string()
    .optional()
    .describe('Audience of the scheduler token for POST /internal/outbox/drain: the URL it calls. Unset, no route.'),
  DRAIN_SERVICE_ACCOUNT: z
    .string()
    .optional()
    .describe('E-mail of the only service account that may call the drain route.'),
  DRAIN_BUDGET_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .max(240)
    .default(120)
    .describe('How long one drain request keeps taking events. Keep it under the scheduler and platform timeouts.'),
  WEBHOOK_HMAC_SECRET: z
    .string()
    .refine((value) => value === '' || value.length >= 32, 'Use at least 32 characters')
    .optional()
    .describe('Secret shared with the payment provider. Unset, POST /webhooks/payments answers 404.'),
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
  MAIL_LIMIT_GLOBAL_PER_DAY: z.coerce
    .number()
    .int()
    .min(0)
    .default(100)
    .describe('Notifications of all tenants together in 24 hours. Sign-up does not verify e-mail; 0 sends none.'),
});

export type Env = z.infer<typeof envSchema>;

const sendsMail = ({ WORKER_ENABLED, DRAIN_AUDIENCE }: Env) => WORKER_ENABLED === 'true' || Boolean(DRAIN_AUDIENCE);

const needsSmtp = (env: Env) => env.NODE_ENV === 'production' && sendsMail(env) && !env.SMTP_URL;

export const validateEnv = (config: Record<string, unknown>): Env => {
  const env = envSchema.parse(config);
  if (needsSmtp(env)) {
    throw new Error('SMTP_URL is required in production while the worker or the drain route is enabled');
  }
  if (Boolean(env.DRAIN_AUDIENCE) !== Boolean(env.DRAIN_SERVICE_ACCOUNT)) {
    throw new Error('Set DRAIN_AUDIENCE and DRAIN_SERVICE_ACCOUNT together');
  }
  return env;
};
