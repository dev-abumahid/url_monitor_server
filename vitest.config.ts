import { parse } from 'dotenv';
import { existsSync, readFileSync } from 'node:fs';
import { configDefaults, defineConfig } from 'vitest/config';

/**
 * The unit suite must never touch the real Postgres or SMTP, so the values
 * below only have to be well formed. Anything the app reads at import time has
 * to be set here: `dotenv` does not override existing keys, which also stops a
 * developer's own `.env` from changing the results.
 */
const env = {
  NODE_ENV: 'test',
  PORT: '5000',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/test_db?sslmode=disable',
  CORS_ORIGINS: 'http://localhost:3000,http://localhost:5173',
  ACCESS_TOKEN: 'test-access-token-secret',
  ACCESS_EXPIRES: '7d',
  FRONT_END_URL: 'http://localhost:5173',
  COOKIE_SAME_SITE: '',
  ADMIN_EMAIL: '',
  ADMIN_PASSWORD: '',
  SSRF_ALLOW_PRIVATE: 'false',
  // Tests describe the 20-minute tick; the app default is every minute.
  MONITOR_CRON: '*/20 * * * *',
  RATE_LIMIT_ENABLED: 'false',
};

/**
 * Integration tests need a real, disposable Postgres. Only `TEST_DATABASE_URL`
 * is read (from the shell or `.env`), never `DATABASE_URL`, so they can not run
 * against the development database by accident.
 */
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ||
  (existsSync('.env') ? parse(readFileSync('.env')).TEST_DATABASE_URL : undefined) ||
  '';

// The global setup runs in this process, not with the project `env` below.
if (testDatabaseUrl) process.env.TEST_DATABASE_URL = testDatabaseUrl;

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reportsDirectory: 'coverage',
      reporter: ['text', 'html'],
      include: ['src/app/modules/**', 'src/app/middlewares/**', 'src/routes.ts', 'src/app.ts'],
    },
    projects: [
      {
        test: {
          name: 'unit',
          // Route tests drive the express app in-process through supertest, so
          // the default node environment is all that is needed.
          environment: 'node',
          include: ['tests/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'tests/integration/**'],
          setupFiles: ['tests/setup/setup.ts'],
          // Every file gets a fresh module registry, so rate limiter counters
          // never leak between files.
          isolate: true,
          restoreMocks: true,
          // bcrypt hashing with the production cost factor is deliberately slow.
          testTimeout: 20_000,
          env,
        },
      },
      {
        test: {
          name: 'integration',
          environment: 'node',
          include: ['tests/integration/**/*.test.ts'],
          setupFiles: ['tests/integration/setup.ts'],
          globalSetup: ['tests/integration/global-setup.ts'],
          // One shared database: files run one after another.
          fileParallelism: false,
          restoreMocks: true,
          testTimeout: 20_000,
          env: {
            ...env,
            // A well formed placeholder keeps the app importable when the suite is skipped.
            DATABASE_URL: testDatabaseUrl || env.DATABASE_URL,
            TEST_DATABASE_URL: testDatabaseUrl,
          },
        },
      },
    ],
  },
});
