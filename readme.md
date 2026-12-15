# URL Monitor — Server

Express 5 + TypeScript API for URL Monitor: admin authentication, project
management, scheduled health checks and monitoring history. Requirements are in
[`docs/requirement.md`](../docs/requirement.md).

## Stack

| Concern         | Choice                                               |
| --------------- | ---------------------------------------------------- |
| HTTP            | Express 5                                            |
| Database        | PostgreSQL 16 + Prisma 7 (`@prisma/adapter-pg`)      |
| Background jobs | [pg-boss](https://pgboss.io) — jobs live in Postgres |
| Validation      | Zod 4                                                |
| Auth            | JWT access token (httpOnly cookie + `Authorization`) |
| Docs            | Swagger UI at `/docs`                                |
| Tests           | Vitest + Supertest                                   |

## Prerequisites

- Node.js **22.12 or newer**
- Docker (for the local Postgres)

## Getting started

```bash
cp .env.example .env              # then fill in the required secrets (see below)
docker compose up -d postgres     # Postgres 16 on localhost:5432
npm install
npm run prisma:generate
npm run prisma:migrate
npm run seed:admin                # creates the admin from ADMIN_EMAIL / ADMIN_PASSWORD
npm run dev                       # http://localhost:5000, Swagger at /docs
```

With the compose defaults, set in `.env`:

```env
DATABASE_URL="postgresql://postgres:postgres123@localhost:5432/server_db?sslmode=disable"
```

The server validates its configuration on startup and exits with a list of
every missing or invalid variable.

## Environment variables

Full list with defaults: [`.env.example`](.env.example) and
[`docs/requirement.md` §11.1](../docs/requirement.md#11-configuration-and-environment).

| Variable                     | Required | Default                               | Notes                                                   |
| ---------------------------- | :------: | ------------------------------------- | ------------------------------------------------------- |
| `DATABASE_URL`               |    ✅    | —                                     | PostgreSQL connection string                            |
| `ACCESS_TOKEN`               |    ✅    | —                                     | JWT secret, ≥ 32 chars in production                    |
| `CORS_ORIGINS`               |    ✅    | —                                     | Comma-separated allowed origins                         |
| `FRONT_END_URL`              |    ✅    | —                                     | Frontend base URL                                       |
| `ACCESS_EXPIRES`             |          | `7d`                                  | Token and cookie lifetime (`3600`, `12h`, `7d`)         |
| `COOKIE_SAME_SITE`           |          | `none` in production, `lax` otherwise | `none` always adds `Secure`                             |
| `PORT`                       |          | `5000`                                |                                                         |
| `ADMIN_EMAIL`                |          | —                                     | Used by the admin seed script only                      |
| `ADMIN_PASSWORD`             |          | —                                     | Used by the admin seed script only                      |
| `MONITOR_ENABLED`            |          | `true`                                | Run the scheduler in this process                       |
| `MONITOR_CRON`               |          | `* * * * *`                           | Scheduler tick (projects run every `intervalMinutes`)   |
| `MONITOR_CONCURRENCY`        |          | `10`                                  | 1–100                                                   |
| `MONITOR_DEFAULT_TIMEOUT_MS` |          | `10000`                               | 1000–30000                                              |
| `MONITOR_MAX_REDIRECTS`      |          | `3`                                   | 0–10                                                    |
| `MONITOR_USER_AGENT`         |          | `URL-Monitor/1.0`                     |                                                         |
| `MANUAL_CHECK_COOLDOWN_SEC`  |          | `30`                                  |                                                         |
| `CHECK_RETENTION_DAYS`       |          | `90`                                  |                                                         |
| `FAILURE_THRESHOLD`          |          | `3`                                   | Phase 2                                                 |
| `SSRF_ALLOW_PRIVATE`         |          | `false`                               | Development only; startup fails if `true` in production |

The email (`APP_*`, `SMTP_*`) settings are not used in Phase 1 and may stay empty.

## Admin account

URL Monitor has a single admin and no public sign-up. Create it once per
database:

```bash
npm run seed:admin                   # safe to run again, never duplicates
npm run seed:admin -- --reset-password   # also replace the password
```

In the production image use `npm run seed:admin:prod`. The script exits with a
non-zero code when `ADMIN_EMAIL` or `ADMIN_PASSWORD` is missing or the
password is shorter than 8 characters.

## API

| Method | Path                        | Auth  | Notes                                                          |
| ------ | --------------------------- | ----- | -------------------------------------------------------------- |
| GET    | `/api/health`               | —     | API, database and scheduler status; `503` when the DB is down  |
| POST   | `/api/auth/sign-in`         | —     | Sets the httpOnly `access_token` cookie                        |
| POST   | `/api/auth/sign-out`        | —     | Clears the cookie                                              |
| GET    | `/api/auth/me`              | Admin | Cookie or `Authorization: Bearer <token>`                      |
| PUT    | `/api/auth/change-password` | Admin |                                                                |
| GET    | `/api/projects`             | Admin | Search `q`, filters, sort, pagination (`meta`)                 |
| POST   | `/api/projects`             | Admin | `422` when a URL resolves to a private address                 |
| GET    | `/api/projects/:id`         | Admin |                                                                |
| PATCH  | `/api/projects/:id`         | Admin | Target changes reset the status to `UNKNOWN`                   |
| DELETE | `/api/projects/:id`         | Admin | Also deletes the check history                                 |
| POST   | `/api/projects/:id/check`   | Admin | Check now; one manual check per 30 s per project               |
| GET    | `/api/projects/:id/checks`  | Admin | History, newest first; `page`, `limit`, `status`, `from`, `to` |
| GET    | `/api/projects/:id/stats`   | Admin | Last 24 hours: counts and average response time                |
| GET    | `/api/dashboard/summary`    | Admin | Counts by status, paused, average response time, last tick     |

Every monitored URL must be `http`/`https`, have no credentials, and resolve
only to public addresses (SSRF protection, `src/app/utils/ssrf.ts`). Set
`SSRF_ALLOW_PRIVATE=true` only for local development against private targets.

State-changing requests from a browser origin outside `CORS_ORIGINS` are
rejected with `403`, and request bodies must be JSON (`415` otherwise).

## Scripts

| Script                             | What it does                                                  |
| ---------------------------------- | ------------------------------------------------------------- |
| `npm run dev`                      | Watch mode via `tsx`                                          |
| `npm run build`                    | Compile to `dist/`                                            |
| `npm run check`                    | Type check `src`                                              |
| `npm run check:tests`              | Type check `src` and `tests`                                  |
| `npm run lint`                     | ESLint (`lint:fix` to autofix)                                |
| `npm run format`                   | Prettier                                                      |
| `npm test`                         | Test suite (Vitest)                                           |
| `npm run prisma:generate`          | Generate the Prisma client                                    |
| `npm run prisma:migrate`           | Apply migrations (`migrate deploy`)                           |
| `npm run check:url -- <projectId>` | Run one health check for a project and print the result       |
| `npm run seed:perf`                | Development only: 200 paused projects with 90 days of history |
| `npm run openapi:export`           | Write the OpenAPI spec to `docs/api/openapi.json`             |

## Docker and production

`Dockerfile` builds a production image. Its entrypoint runs
`prisma migrate deploy` before the server starts and stops the container if a
migration fails. Seed the admin once with
`docker exec <container> node dist/scripts/seed-admin.js`. Give the container
a stop timeout of at least 30 s so checks in progress finish on `SIGTERM`.

The root `docker-compose.yml` runs Postgres, the API and the dashboard
together. Deployment, backups, logs and troubleshooting are in
[`docs/operations.md`](../docs/operations.md).

## Notifications

When a project becomes DOWN or recovers, every enabled notification channel of
the admin that subscribes to that event gets one message (queue
`notification-send`, 3 attempts with backoff, never twice per event and channel).
Channels are managed in the dashboard under **Settings → Notifications**.
`NOTIFICATIONS_ENABLED=false` turns all sending off.

- **Email** uses the SMTP settings (`APP_USER_EMAIL`, `APP_PASSWORD`,
  `APP_MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`).
- **Telegram**:
  1. Talk to [@BotFather](https://t.me/BotFather), send `/newbot` and copy the
     token.
  2. Set it as `TELEGRAM_BOT_TOKEN` on the server (a secret: never commit it) and
     restart.
  3. Send any message to your bot (or add it to a group), then open
     `https://api.telegram.org/bot<token>/getUpdates` and copy `chat.id`
     (group ids start with `-`).
  4. Add a Telegram channel with that chat id and press **Send test**.

## Monitoring and process roles

Health checks run on pg-boss, entirely in Postgres:

- **Tick** (`monitor-tick`, `MONITOR_CRON`, default every minute, UTC): finds
  active projects whose `nextCheckAt` has passed and enqueues one check per
  project. Each project is checked every `intervalMinutes` (1, 5, 10, 20, 30
  or 60) and, when `monitorLiveUrl` is on, its live URL too. The schedule is stored in Postgres and each slot fires once across
  all instances. After downtime one catch-up tick runs.
- **Check** (`monitor-check`): runs up to `MONITOR_CONCURRENCY` checks in
  parallel per instance. A project with a job already waiting or running is not
  enqueued again. Unexpected errors are retried once; a retry never records a
  second row.
- **Cleanup** (`monitor-cleanup`, daily at 03:00 UTC): deletes check history
  older than `CHECK_RETENTION_DAYS`.

Two flags decide what an instance does:

| Flag                  | `true` (default)                                       | `false`                                  |
| --------------------- | ------------------------------------------------------ | ---------------------------------------- |
| `MONITOR_ENABLED`     | Registers the schedules and runs tick and cleanup jobs | No schedules, no tick or cleanup handler |
| `PG_BOSS_RUN_WORKERS` | Processes jobs (checks, and tick/cleanup if enabled)   | API only, processes no jobs              |

Recommended setups:

- **One instance** (default): both flags `true`.
- **Separate roles**: API instances with both flags `false`, and one or more
  worker instances with both flags `true`. Extra worker instances only add check
  capacity; ticks still fire once per slot.

The last tick time is stored in the database and reported by `GET /api/health`
(`status: "degraded"` once two slots were missed). On `SIGTERM` the server stops
taking requests and new jobs, lets running checks finish (grace period of at
least 15 seconds), then exits.

## Testing

There are two Vitest projects:

- **unit** — `supertest` drives the real express app in-process with Prisma
  mocked. No port is opened and no Postgres or SMTP server is needed.
- **integration** (`tests/integration/`) — runs the health-check engine against
  a real Postgres at `TEST_DATABASE_URL`. The database is created and migrated
  automatically, and its name must contain `test`. Without `TEST_DATABASE_URL`
  these tests are skipped.

```bash
npm test               # run every route test once
npm run test:watch     # re-run on change
npm run test:coverage  # coverage report in coverage/
npm run check:tests    # type check src + tests
npx vitest run --project unit          # unit tests only
npx vitest run --project integration   # integration tests only
```

The suite is **route level**: every test sends a real HTTP request and asserts
the status code, the response envelope and the side effects. Each request runs
through the actual router, rate limiters, validators, auth middleware,
controller, service and error handler. Only the outside world is replaced
(`tests/mocks/`): Prisma, pg-boss and the logger.

```
tests/
  setup/setup.ts     # global vi.mock wiring + per test mock reset
  mocks/             # prisma and logger doubles
  helpers/app.ts     # supertest entry points (api(), loadFreshApp())
  helpers/factories.ts  # account/profile builders and token signing
  routes/*.test.ts   # one file per route
  integration/       # real database, local HTTP servers
  configs/, scripts/, utils/  # unit tests
```

Writing a new route test:

```ts
import { api } from '../helpers/app.js';
import { bearer, buildAccount, signAccessToken } from '../helpers/factories.js';
import { prismaMock } from '../mocks/prisma.mock.js';

it('returns the account', async () => {
  prismaMock.account.findUnique.mockResolvedValue(buildAccount());

  const res = await api()
    .get('/api/auth/me')
    .set(...bearer(signAccessToken()));

  expect(res.status).toBe(200);
});
```

Notes:

- Mocks are reset before every test, and `account.findUnique` defaults to
  `null`, so a test opts in to an existing row.
- Rate limiting is off under `NODE_ENV=test` and covered on its own in
  `tests/routes/rate_limit.route.test.ts`, which re-imports the app with tiny
  limits via `loadFreshApp()`. Use the same helper for anything else that is
  read from the env at import time (`NODE_ENV`, feature flags).

## Background jobs

Queues are declared with `defineQueue`, which keeps the payload type, the
retry policy and the handler in one place:

```ts
export const exampleQueue = defineQueue<TExamplePayload>({
  name: QUEUE_NAMES.EXAMPLE,
  queueOptions: { retryLimit: 3, retryDelay: 10, retryBackoff: true },
  handler: exampleProcessor,
});

await exampleQueue.send({ id });
```

Register new queues in `src/app/queues/workers.ts`. pg-boss creates its own
schema (`PG_BOSS_SCHEMA`, default `pgboss`) on boot, so no extra migration is
needed. Set `PG_BOSS_RUN_WORKERS=false` on instances that should only enqueue.
