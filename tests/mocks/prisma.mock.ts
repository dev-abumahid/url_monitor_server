import { vi, type Mock } from 'vitest';

/**
 * Hand written stub of the only prisma calls the routes make. Route tests are
 * about status codes, payload shapes and middleware order, so the database is
 * replaced instead of being spun up: the suite runs anywhere, including CI,
 * without a Postgres instance.
 *
 * Add a delegate here the day a route needs one.
 */
export type TPrismaMock = {
  account: {
    findUnique: Mock;
    findFirst: Mock;
    create: Mock;
    update: Mock;
    upsert: Mock;
  };
  profile: {
    findUnique: Mock;
    update: Mock;
    upsert: Mock;
  };
  project: {
    findUnique: Mock;
    findFirst: Mock;
    findMany: Mock;
    count: Mock;
    create: Mock;
    update: Mock;
    delete: Mock;
  };
  monitoringCheck: {
    findUnique: Mock;
    findFirst: Mock;
    groupBy: Mock;
  };
  systemState: {
    findUnique: Mock;
    upsert: Mock;
  };
  $transaction: Mock;
  $executeRaw: Mock;
  $queryRaw: Mock;
  $connect: Mock;
  $disconnect: Mock;
};

const createPrismaMock = (): TPrismaMock => ({
  account: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
  },
  profile: {
    findUnique: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
  },
  project: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  monitoringCheck: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    groupBy: vi.fn(),
  },
  systemState: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
  $transaction: vi.fn(),
  $executeRaw: vi.fn(),
  $queryRaw: vi.fn(),
  $connect: vi.fn(),
  $disconnect: vi.fn(),
});

/**
 * Cached on `globalThis` so the instance survives `vi.resetModules()`, which a
 * few test files call to re-import the app with different env vars. Without it
 * the app would end up holding a different mock than the test configures.
 */
const globalRef = globalThis as typeof globalThis & { __prismaMock?: TPrismaMock };
export const prismaMock: TPrismaMock = (globalRef.__prismaMock ??= createPrismaMock());

/** Fresh mock state plus the defaults every test can rely on. */
export const resetPrismaMock = (): void => {
  for (const delegate of [
    prismaMock.account,
    prismaMock.profile,
    prismaMock.project,
    prismaMock.monitoringCheck,
    prismaMock.systemState,
  ]) {
    for (const fn of Object.values(delegate)) fn.mockReset();
  }
  prismaMock.$executeRaw.mockReset().mockResolvedValue(0);
  prismaMock.$queryRaw.mockReset().mockResolvedValue([{ '?column?': 1 }]);
  prismaMock.$connect.mockReset().mockResolvedValue(undefined);
  prismaMock.$disconnect.mockReset().mockResolvedValue(undefined);

  // Interactive transactions just run the callback against the same mock, so a
  // service can be tested without caring whether a query is inside one.
  prismaMock.$transaction
    .mockReset()
    .mockImplementation((arg: unknown) =>
      typeof arg === 'function'
        ? (arg as (tx: TPrismaMock) => unknown)(prismaMock)
        : Promise.all(arg as unknown[]),
    );

  // Nothing found is the safest default: a test opts in to an existing row.
  prismaMock.account.findUnique.mockResolvedValue(null);
  prismaMock.account.findFirst.mockResolvedValue(null);
  prismaMock.profile.findUnique.mockResolvedValue(null);
  prismaMock.project.findUnique.mockResolvedValue(null);
  prismaMock.project.findFirst.mockResolvedValue(null);
  prismaMock.project.findMany.mockResolvedValue([]);
  prismaMock.project.count.mockResolvedValue(0);
  prismaMock.monitoringCheck.findUnique.mockResolvedValue(null);
  prismaMock.monitoringCheck.findFirst.mockResolvedValue(null);
  prismaMock.monitoringCheck.groupBy.mockResolvedValue([]);
  // A scheduler that just ticked, so health reports "ok" by default.
  prismaMock.systemState.findUnique.mockImplementation(async () => ({ value: new Date() }));
  prismaMock.systemState.upsert.mockResolvedValue({});
};
