import type { Account, Profile, Project } from '@prisma/client';
import bcrypt from 'bcrypt';
import { configs } from '../../src/app/configs/index.js';
import { jwtHelpers } from '../../src/app/utils/JWT.js';

export const TEST_PASSWORD = 'Password123!';
export const TEST_EMAIL = 'admin@example.com';

/**
 * Hashed once with a low cost factor: the routes only ever call
 * `bcrypt.compare`, which does not care how expensive the hash was, and the
 * production cost factor would add ~300ms to every test that signs in.
 */
export const TEST_PASSWORD_HASH = bcrypt.hashSync(TEST_PASSWORD, 4);

export const buildAccount = (overrides: Partial<Account> = {}): Account => ({
  id: 'account-1',
  email: TEST_EMAIL,
  password: TEST_PASSWORD_HASH,
  role: 'ADMIN',
  isDeleted: false,
  isAccountVerified: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

export const buildProfile = (overrides: Partial<Profile> = {}): Profile => ({
  id: 'profile-1',
  accountId: 'account-1',
  fullName: 'Admin',
  ...overrides,
});

/** The `select` used by `GET /me`, so responses match production. */
export const buildMeRow = (accountOverrides: Partial<Account> = {}) => {
  const account = buildAccount(accountOverrides);
  return {
    id: account.id,
    email: account.email,
    role: account.role,
    isDeleted: account.isDeleted,
    createdAt: account.createdAt,
    profile: { fullName: 'Admin' },
  };
};

type TTokenOptions = {
  accountId?: string;
  email?: string | null;
  role?: string;
  expiresIn?: string;
};

export const signAccessToken = ({
  accountId = 'account-1',
  email = TEST_EMAIL,
  role = 'ADMIN',
  expiresIn = '7d',
}: TTokenOptions = {}): string =>
  jwtHelpers.generateToken({ accountId, email, role }, configs.jwt.access_token, expiresIn);

export const PROJECT_ID = '6f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f';

export const buildProject = (overrides: Partial<Project> = {}): Project => ({
  id: PROJECT_ID,
  ownerId: 'account-1',
  name: 'TechZaa API',
  liveUrl: 'https://techzaa.tech',
  healthCheckUrl: 'https://api.techzaa.tech/health',
  method: 'GET',
  expectedStatusCode: 200,
  intervalMinutes: 20,
  timeoutMs: 10000,
  expectedResponseField: null,
  expectedResponseValue: null,
  status: 'UP',
  lastStatusCode: 200,
  responseTimeMs: 245,
  lastErrorMessage: null,
  lastCheckedAt: new Date('2026-09-28T19:40:00.000Z'),
  nextCheckAt: new Date('2026-09-28T20:00:00.000Z'),
  lastUpAt: new Date('2026-09-28T19:40:00.000Z'),
  lastDownAt: null,
  consecutiveFailures: 0,
  totalChecks: 10,
  successfulChecks: 10,
  failedChecks: 0,
  isActive: true,
  createdAt: new Date('2026-09-20T10:00:00.000Z'),
  updatedAt: new Date('2026-09-28T19:40:00.000Z'),
  ...overrides,
});

/** The project as the API returns it (no owner, no phase 2 fields). */
export const publicProject = (project: Project) => {
  const {
    ownerId: _ownerId,
    expectedResponseField: _field,
    expectedResponseValue: _value,
    ...rest
  } = project;
  return rest;
};

export const bearer = (token: string): [string, string] => ['Authorization', `Bearer ${token}`];
