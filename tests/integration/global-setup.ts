import { execSync } from 'node:child_process';
import pg from 'pg';

/**
 * Prepares the integration database: creates it when missing and applies every
 * migration. Without `TEST_DATABASE_URL` the integration tests skip themselves.
 */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    // eslint-disable-next-line no-console -- vitest shows this once, before any test runs
    console.warn('[integration] TEST_DATABASE_URL is not set, integration tests are skipped');
    return;
  }

  const target = new URL(url);
  const database = decodeURIComponent(target.pathname.slice(1));
  if (!/test/i.test(database)) {
    throw new Error(
      `Refusing to run integration tests against "${database}": the database name must contain "test"`,
    );
  }

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (!exists.rowCount) {
      await client.query(`CREATE DATABASE "${database.replace(/"/g, '""')}"`);
    }
  } finally {
    await client.end();
  }

  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
