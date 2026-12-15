import { z } from 'zod';
import { assertCron } from '../utils/cron.js';
import { parseDurationMs } from '../utils/duration.js';

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const required = (name: string) =>
  z.preprocess(emptyToUndefined, z.string({ error: `${name} is required` }));

const optionalString = () => z.preprocess(emptyToUndefined, z.string().optional());

const boolean = (fallback: boolean) =>
  z.preprocess(
    (value) => {
      const cleaned = emptyToUndefined(value);
      return typeof cleaned === 'string' ? cleaned.trim().toLowerCase() : cleaned;
    },
    z
      .enum(['true', 'false'], { error: 'must be "true" or "false"' })
      .default(fallback ? 'true' : 'false')
      .transform((value) => value === 'true'),
  );

const integer = (fallback: number, min: number, max: number) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce
      .number({ error: 'must be a number' })
      .int({ error: 'must be a whole number' })
      .min(min, { error: `must be at least ${min}` })
      .max(max, { error: `must be at most ${max}` })
      .default(fallback),
  );

const cronExpression = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .superRefine((value, ctx) => {
      try {
        assertCron(value);
      } catch {
        ctx.addIssue({ code: 'custom', message: 'must be a valid cron expression with 5 fields' });
      }
    })
    .default('* * * * *'),
);

export const envSchema = z
  .object({
    NODE_ENV: z.preprocess(
      emptyToUndefined,
      z.enum(['development', 'production', 'test']).default('development'),
    ),
    DATABASE_URL: required('DATABASE_URL'),
    ACCESS_TOKEN: required('ACCESS_TOKEN'),
    ACCESS_EXPIRES: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .refine((value) => parseDurationMs(value) !== null, {
          error: 'must be a duration such as "3600", "12h" or "7d"',
        })
        .default('7d'),
    ),
    COOKIE_SAME_SITE: z.preprocess(
      (value) => {
        const cleaned = emptyToUndefined(value);
        return typeof cleaned === 'string' ? cleaned.trim().toLowerCase() : cleaned;
      },
      z.enum(['lax', 'strict', 'none'], { error: 'must be "lax", "strict" or "none"' }).optional(),
    ),
    CORS_ORIGINS: required('CORS_ORIGINS'),
    FRONT_END_URL: required('FRONT_END_URL'),

    ADMIN_EMAIL: optionalString(),
    ADMIN_PASSWORD: optionalString(),

    MONITOR_ENABLED: boolean(true),
    MONITOR_CRON: cronExpression,
    MONITOR_CONCURRENCY: integer(10, 1, 100),
    MONITOR_DEFAULT_TIMEOUT_MS: integer(10000, 1000, 30000),
    MONITOR_MAX_REDIRECTS: integer(3, 0, 10),
    MONITOR_USER_AGENT: z.preprocess(emptyToUndefined, z.string().default('URL-Monitor/1.0')),
    MANUAL_CHECK_COOLDOWN_SEC: integer(30, 0, 3600),
    CHECK_RETENTION_DAYS: integer(90, 1, 3650),
    FAILURE_THRESHOLD: integer(3, 1, 100),
    SSRF_ALLOW_PRIVATE: boolean(false),

    // Notifications (Phase 2). Both optional: the app starts without them.
    NOTIFICATIONS_ENABLED: boolean(true),
    TELEGRAM_BOT_TOKEN: optionalString(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;

    if (env.SSRF_ALLOW_PRIVATE) {
      ctx.addIssue({
        code: 'custom',
        path: ['SSRF_ALLOW_PRIVATE'],
        message: 'must be "false" in production',
      });
    }

    if (env.ACCESS_TOKEN.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['ACCESS_TOKEN'],
        message: 'must be at least 32 characters in production',
      });
    }
  });

export type TEnv = z.infer<typeof envSchema>;

export type TEnvResult = { success: true; data: TEnv } | { success: false; errors: string[] };

export const parseEnv = (source: NodeJS.ProcessEnv): TEnvResult => {
  const result = envSchema.safeParse(source);
  if (result.success) return { success: true, data: result.data };

  const errors = result.error.issues.map((issue) => {
    const name = issue.path.join('.') || 'environment';
    const message = issue.message.startsWith(name)
      ? issue.message.slice(name.length).trim()
      : issue.message;
    return `${name}: ${message}`;
  });

  return { success: false, errors };
};

export class EnvValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super(
      `Invalid environment configuration:\n${errors.map((error) => `  - ${error}`).join('\n')}`,
    );
    this.name = 'EnvValidationError';
  }
}

export const loadEnv = (source: NodeJS.ProcessEnv = process.env): TEnv => {
  const result = parseEnv(source);
  if (!result.success) throw new EnvValidationError(result.errors);
  return result.data;
};
