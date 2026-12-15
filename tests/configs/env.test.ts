import { describe, expect, it } from 'vitest';
import { EnvValidationError, loadEnv, parseEnv } from '../../src/app/configs/env.js';

const LONG_SECRET = 'a-very-long-access-token-secret-for-production-use';

const validEnv = (overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv => ({
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
  ACCESS_TOKEN: 'access-secret',
  CORS_ORIGINS: 'http://localhost:5173',
  FRONT_END_URL: 'http://localhost:5173',
  ...overrides,
});

const errorsOf = (env: NodeJS.ProcessEnv): string[] => {
  const result = parseEnv(env);
  return result.success ? [] : result.errors;
};

describe('parseEnv', () => {
  it('accepts a minimal valid environment and applies the documented defaults', () => {
    const result = parseEnv(validEnv());

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data).toMatchObject({
      MONITOR_ENABLED: true,
      MONITOR_CRON: '* * * * *',
      MONITOR_CONCURRENCY: 10,
      MONITOR_DEFAULT_TIMEOUT_MS: 10000,
      MONITOR_MAX_REDIRECTS: 3,
      MONITOR_USER_AGENT: 'URL-Monitor/1.0',
      MANUAL_CHECK_COOLDOWN_SEC: 30,
      CHECK_RETENTION_DAYS: 90,
      FAILURE_THRESHOLD: 3,
      SSRF_ALLOW_PRIVATE: false,
    });
    expect(result.data.ADMIN_EMAIL).toBeUndefined();
    expect(result.data.ADMIN_PASSWORD).toBeUndefined();
  });

  it('treats empty strings as unset and falls back to defaults', () => {
    const result = parseEnv(validEnv({ MONITOR_CONCURRENCY: '', SSRF_ALLOW_PRIVATE: '' }));

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.MONITOR_CONCURRENCY).toBe(10);
    expect(result.data.SSRF_ALLOW_PRIVATE).toBe(false);
  });

  it('parses provided numbers and booleans', () => {
    const result = parseEnv(
      validEnv({ MONITOR_CONCURRENCY: '4', MONITOR_ENABLED: 'FALSE', SSRF_ALLOW_PRIVATE: 'true' }),
    );

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.MONITOR_CONCURRENCY).toBe(4);
    expect(result.data.MONITOR_ENABLED).toBe(false);
    expect(result.data.SSRF_ALLOW_PRIVATE).toBe(true);
  });

  it('lists every missing required variable by name', () => {
    const errors = errorsOf(
      validEnv({ DATABASE_URL: undefined, ACCESS_TOKEN: '', CORS_ORIGINS: undefined }),
    );

    expect(errors).toHaveLength(3);
    expect(errors.some((error) => error.startsWith('DATABASE_URL:'))).toBe(true);
    expect(errors.some((error) => error.startsWith('ACCESS_TOKEN:'))).toBe(true);
    expect(errors.some((error) => error.startsWith('CORS_ORIGINS:'))).toBe(true);
  });

  it('rejects invalid numbers and booleans', () => {
    const errors = errorsOf(
      validEnv({
        MONITOR_CONCURRENCY: 'ten',
        MONITOR_DEFAULT_TIMEOUT_MS: '500',
        MONITOR_ENABLED: 'yes',
        MONITOR_CRON: '99 * * * *',
      }),
    );

    expect(errors.map((error) => error.split(':')[0]).sort()).toEqual([
      'MONITOR_CONCURRENCY',
      'MONITOR_CRON',
      'MONITOR_DEFAULT_TIMEOUT_MS',
      'MONITOR_ENABLED',
    ]);
  });

  it('defaults ACCESS_EXPIRES to 7d and leaves COOKIE_SAME_SITE unset', () => {
    const result = parseEnv(validEnv());

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.ACCESS_EXPIRES).toBe('7d');
    expect(result.data.COOKIE_SAME_SITE).toBeUndefined();
  });

  it('accepts a valid COOKIE_SAME_SITE in any case', () => {
    const result = parseEnv(validEnv({ COOKIE_SAME_SITE: 'None' }));

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.COOKIE_SAME_SITE).toBe('none');
  });

  it('rejects an invalid ACCESS_EXPIRES or COOKIE_SAME_SITE', () => {
    const errors = errorsOf(validEnv({ ACCESS_EXPIRES: 'forever', COOKIE_SAME_SITE: 'loose' }));

    expect(errors.map((error) => error.split(':')[0]).sort()).toEqual([
      'ACCESS_EXPIRES',
      'COOKIE_SAME_SITE',
    ]);
  });

  it.each(['every minute', '* * * *', '*/20 * * * * *'])(
    'rejects the cron expression %j',
    (cron) => {
      expect(errorsOf(validEnv({ MONITOR_CRON: cron }))).toEqual([
        'MONITOR_CRON: must be a valid cron expression with 5 fields',
      ]);
    },
  );

  it('rejects MONITOR_CONCURRENCY=abc', () => {
    expect(errorsOf(validEnv({ MONITOR_CONCURRENCY: 'abc' }))).toEqual([
      'MONITOR_CONCURRENCY: must be a number',
    ]);
  });

  it('does not require the admin seed variables', () => {
    expect(errorsOf(validEnv({ ADMIN_EMAIL: undefined, ADMIN_PASSWORD: undefined }))).toEqual([]);
  });

  describe('in production', () => {
    it('fails when SSRF_ALLOW_PRIVATE is true', () => {
      const errors = errorsOf(
        validEnv({ NODE_ENV: 'production', ACCESS_TOKEN: LONG_SECRET, SSRF_ALLOW_PRIVATE: 'true' }),
      );

      expect(errors).toEqual(['SSRF_ALLOW_PRIVATE: must be "false" in production']);
    });

    it('fails when ACCESS_TOKEN is shorter than 32 characters', () => {
      const errors = errorsOf(validEnv({ NODE_ENV: 'production', ACCESS_TOKEN: 'short' }));

      expect(errors).toEqual(['ACCESS_TOKEN: must be at least 32 characters in production']);
    });

    it('accepts a strong ACCESS_TOKEN with private targets blocked', () => {
      expect(errorsOf(validEnv({ NODE_ENV: 'production', ACCESS_TOKEN: LONG_SECRET }))).toEqual([]);
    });
  });
});

describe('loadEnv', () => {
  it('throws an EnvValidationError that never contains secret values', () => {
    const secret = 'super-secret-value-that-must-not-leak';
    const env = validEnv({
      NODE_ENV: 'production',
      ACCESS_TOKEN: 'short',
      DATABASE_URL: undefined,
      ADMIN_PASSWORD: secret,
    });

    let caught: unknown;
    try {
      loadEnv(env);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvValidationError);
    const { message } = caught as EnvValidationError;
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain(secret);
  });

  it('does not echo a rejected secret value', () => {
    const weakToken = 'weak-token-value';

    const errors = errorsOf(validEnv({ NODE_ENV: 'production', ACCESS_TOKEN: weakToken }));

    expect(errors.join('\n')).toContain('ACCESS_TOKEN');
    expect(errors.join('\n')).not.toContain(weakToken);
  });
});
