import 'dotenv/config';
import { parseDurationMs } from '../utils/duration.js';
import { loadEnv } from './env.js';

const toBool = (value: string | undefined, fallback = false): boolean => {
  if (value === undefined || value === '') return fallback;
  return value.trim().toLowerCase() === 'true';
};

const toNumber = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toList = (value: string | undefined, fallback: string[]): string[] => {
  if (!value) return fallback;
  const list = value
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return list.length ? list : fallback;
};

const env = loadEnv();

const isDevEnv = env.NODE_ENV === 'development';
const isProduction = env.NODE_ENV === 'production';

// The frontend and the API run on different sites in production (decision D-3),
// so the auth cookie has to be sent cross site there.
const cookieSameSite = env.COOKIE_SAME_SITE ?? (isProduction ? 'none' : 'lax');

export const configs = {
  port: toNumber(process.env.PORT, 5000),
  env: env.NODE_ENV,
  db_url: env.DATABASE_URL,
  cors_origins: toList(env.CORS_ORIGINS, ['http://localhost:5173']),
  body_limit: '100kb',
  rate_limit: {
    // Turned off under `NODE_ENV=test` so a test suite firing dozens of requests
    // from one ip cannot trip the limiter. A test that asserts the 429 response
    // sets RATE_LIMIT_ENABLED=true itself.
    enabled: toBool(process.env.RATE_LIMIT_ENABLED, process.env.NODE_ENV !== 'test'),
    window_ms: toNumber(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
    // Development gets generous limits so a reloading frontend is never blocked.
    auth_limit: toNumber(process.env.RATE_LIMIT_AUTH, isDevEnv ? 1000 : 100),
    credential_limit: toNumber(process.env.RATE_LIMIT_CREDENTIAL, isDevEnv ? 1000 : 15),
  },
  jwt: {
    access_token: env.ACCESS_TOKEN,
    access_expires: env.ACCESS_EXPIRES,
    access_expires_ms: parseDurationMs(env.ACCESS_EXPIRES) as number,
    front_end_url: env.FRONT_END_URL,
  },
  cookie: {
    same_site: cookieSameSite,
    // Browsers drop `SameSite=None` cookies that are not `Secure`.
    secure: isProduction || cookieSameSite === 'none',
  },
  email: {
    app_email: process.env.APP_USER_EMAIL,
    app_password: process.env.APP_PASSWORD,
    from: process.env.APP_MAIL_FROM ?? process.env.APP_USER_EMAIL,
    smtp_host: process.env.SMTP_HOST ?? 'smtp.gmail.com',
    smtp_port: toNumber(process.env.SMTP_PORT, 465),
  },
  swagger_config: {
    development_base_url: process.env.DEVELOPMENT_BASE_URL,
    production_base_url: process.env.PRODUCTION_BASE_URL,
  },
  // Background jobs are handled by pg-boss, which stores everything in Postgres.
  queue: {
    schema: process.env.PG_BOSS_SCHEMA ?? 'pgboss',
    max_connections: toNumber(process.env.PG_BOSS_MAX_CONNECTIONS, 4),
    // Workers can be disabled when the process only enqueues jobs (e.g. an API-only replica).
    run_workers: toBool(process.env.PG_BOSS_RUN_WORKERS, true),
  },
  admin: {
    email: env.ADMIN_EMAIL,
    password: env.ADMIN_PASSWORD,
  },
  monitor: {
    enabled: env.MONITOR_ENABLED,
    cron: env.MONITOR_CRON,
    concurrency: env.MONITOR_CONCURRENCY,
    default_timeout_ms: env.MONITOR_DEFAULT_TIMEOUT_MS,
    max_redirects: env.MONITOR_MAX_REDIRECTS,
    user_agent: env.MONITOR_USER_AGENT,
    manual_check_cooldown_sec: env.MANUAL_CHECK_COOLDOWN_SEC,
    check_retention_days: env.CHECK_RETENTION_DAYS,
    failure_threshold: env.FAILURE_THRESHOLD,
  },
  ssrf: {
    allow_private: env.SSRF_ALLOW_PRIVATE,
  },
  notifications: {
    enabled: env.NOTIFICATIONS_ENABLED,
    // Secret: never logged, never returned by the API, never put in job payloads.
    telegram_bot_token: env.TELEGRAM_BOT_TOKEN,
  },
};
